"""Smoke tests for registration, persisted sessions, roles, and SQLite links."""
import http.cookiejar
import http.client
import json
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

sys.path.insert(0,str(Path(__file__).resolve().parent))
_test_root=tempfile.TemporaryDirectory(prefix='smartedu-tests-')
os.environ['SMARTEDU_DATA']=_test_root.name
import server


class SmartEduSmokeTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix='smartedu-case-')
        server.DATA=Path(self.temp.name)
        server.init()
        self.http=server.ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
        self.thread=threading.Thread(target=self.http.serve_forever,daemon=True)
        self.thread.start()
        self.base=f'http://127.0.0.1:{self.http.server_port}'
        self.clients={}

    def tearDown(self):
        self.http.shutdown();self.http.server_close();self.thread.join(timeout=2);self.temp.cleanup()

    def call(self,client,path,body=None,method=None):
        opener=self.clients.setdefault(client,urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())))
        data=None if body is None else json.dumps(body).encode('utf-8')
        request=urllib.request.Request(self.base+path,data=data,method=method or ('POST' if data is not None else 'GET'),
                                       headers={'Content-Type':'application/json'} if data is not None else {})
        try:
            with opener.open(request,timeout=5) as response:
                raw=response.read();status=response.status
        except urllib.error.HTTPError as error:
            try:raw=error.read();status=error.code
            finally:error.close()
        return status,json.loads(raw.decode('utf-8') or '{}')

    def register(self,client,email,role='student',name='Student'):
        return self.call(client,'/api/register',{'email':email,'password':'Testing12345','role':role,'name':name})

    def test_email_format_duplicate_and_login(self):
        for email in ('di@jajagsjk','letters only','random@@mail.com','a@localhost','a@domain.1','a@-bad.com'):
            with self.subTest(email=email):
                self.assertEqual(self.register('bad-'+email,email)[0],400)
        self.assertEqual(self.register('student','raika-lls@mail.com')[0],201)
        self.assertEqual(self.register('duplicate','RAIKA-LLS@MAIL.COM')[0],409)
        self.assertEqual(self.call('student','/api/status')[1]['role'],'student')
        self.assertEqual(self.call('login','/api/login',{'role':'student','email':'RAIKA-LLS@MAIL.COM','password':'Testing12345'})[0],200)
        self.assertEqual(self.call('wrong-role','/api/login',{'role':'teacher','email':'raika-lls@mail.com','password':'Testing12345'})[0],401)
        with server.db() as c:
            self.assertEqual(c.execute('SELECT COUNT(*) FROM accounts').fetchone()[0],1)

    def test_orders_of_work_are_saved_for_each_user_and_fk_enforced(self):
        self.assertEqual(self.register('teacher','teacher@school.edu','teacher','Teacher')[0],201)
        self.assertEqual(self.register('one','one@student.edu','student','One')[0],201)
        task={'source':'lec','title':'Client and server','body':'Explain the request flow.','kind':'Жазба жұмысы','options':[],'correct':0}
        self.assertEqual(self.call('teacher','/api/task',task)[0],200)
        task_id=self.call('one','/api/state')[1]['tasks'][0]['id']
        self.assertEqual(self.call('one','/api/submit',{'task':task_id,'answer':'The client sends a request to the server.'})[0],200)
        self.assertEqual(self.register('two','two@student.edu','student','Two')[0],201)
        self.assertEqual(self.call('two','/api/submit',{'task':task_id,'answer':'The server returns a response to the client.'})[0],200)
        with server.db() as c:
            rows=c.execute('SELECT task,account_id FROM work ORDER BY account_id').fetchall()
            self.assertEqual(len(rows),2)
            self.assertEqual(len({row['account_id'] for row in rows}),2)
            self.assertEqual(c.execute('PRAGMA foreign_key_check').fetchall(),[])
            with self.assertRaises(sqlite3.IntegrityError):
                c.execute("INSERT INTO work(task,answer,account_id) VALUES(99999,'bad',99999)")
        teacher_state=self.call('teacher','/api/state')[1]
        self.assertEqual({work['name'] for work in teacher_state['works']},{'One','Two'})

    def test_logout_revokes_persisted_session_and_protected_api(self):
        self.assertEqual(self.register('student','exit@student.edu')[0],201)
        self.assertEqual(self.call('student','/api/state')[0],200)
        self.assertEqual(self.call('student','/api/logout',{})[0],200)
        self.assertEqual(self.call('student','/api/status')[1]['role'],'')
        self.assertEqual(self.call('student','/api/state')[0],401)
        with server.db() as c:
            self.assertEqual(c.execute('SELECT COUNT(*) FROM sessions').fetchone()[0],0)

    def test_meeting_participation_is_per_student_and_joined_to_accounts(self):
        self.assertEqual(self.register('teacher','teacher@school.edu','teacher','Teacher')[0],201)
        self.assertEqual(self.call('teacher','/api/meeting/open',{'title':'Study session','minutes':1,'prompt':'Give an example.'})[0],200)
        self.assertEqual(self.register('student','student@school.edu','student','Student')[0],201)
        meeting=self.call('student','/api/state')[1]['meetings'][0]
        self.assertEqual(self.call('student','/api/meeting/pulse',{'id':meeting['id']})[0],200)
        self.assertEqual(self.call('student','/api/meeting/answer',{'id':meeting['id'],'answer':'A browser sends a request.'})[0],200)
        with server.db() as c:
            participants=c.execute('SELECT meeting_id,account_id,response FROM meeting_participants').fetchall()
            self.assertEqual(len(participants),1)
            self.assertEqual(participants[0]['response'],'A browser sends a request.')
            self.assertEqual({row['table'] for row in c.execute('PRAGMA foreign_key_list(meeting_participants)')},{'meetings','accounts'})

    def test_video_script_always_returns_seven_scenes(self):
        old_ai=server.ai;server.ai=lambda *args:''
        try:
            with server.db() as c:
                result=server.video_story(c,{'topic':'SmartEdu','duration':2,'author':'Student'})
            self.assertEqual(len(result['scenes']),7)
            self.assertEqual(result['duration'],2)
            self.assertTrue(all(scene['narration'] for scene in result['scenes']))
        finally:
            server.ai=old_ai

    def test_schema_initialization_is_repeatable(self):
        server.init()
        server.init()
        with server.db() as c:
            self.assertEqual(c.execute('PRAGMA foreign_keys').fetchone()[0],1)
            self.assertEqual(c.execute('PRAGMA foreign_key_check').fetchall(),[])
            self.assertEqual(c.execute("SELECT COUNT(*) FROM tasks WHERE id=1").fetchone()[0],1)

    def test_standalone_sql_schema_executes(self):
        schema=Path(__file__).with_name('schema.sql').read_text('utf-8')
        connection=sqlite3.connect(':memory:')
        connection.execute('PRAGMA foreign_keys=ON')
        connection.executescript(schema)
        tables={row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        self.assertTrue({'accounts','sessions','files','tasks','work','meetings','meeting_participants'}<=tables)
        self.assertEqual(connection.execute('PRAGMA foreign_keys').fetchone()[0],1)
        connection.close()

    def test_legacy_schema_migration_preserves_work(self):
        original_data=server.DATA
        with tempfile.TemporaryDirectory(prefix='smartedu-legacy-') as legacy_dir:
            server.DATA=Path(legacy_dir)
            old=sqlite3.connect(server.DATA/'course.sqlite')
            old.executescript("""
                CREATE TABLE files(id TEXT PRIMARY KEY,title TEXT,kind TEXT,filename TEXT,pages TEXT,body BLOB,mime TEXT);
                CREATE TABLE tasks(id INTEGER PRIMARY KEY,title TEXT,body TEXT,kind TEXT,source TEXT,options TEXT,correct INTEGER);
                CREATE TABLE work(id INTEGER PRIMARY KEY,task INTEGER UNIQUE,answer TEXT,declared INTEGER,scores TEXT,note TEXT,approved INTEGER DEFAULT 0);
                CREATE TABLE meetings(id INTEGER PRIMARY KEY,title TEXT,room TEXT,minutes INTEGER,prompt TEXT,active INTEGER,seconds REAL DEFAULT 0,last REAL DEFAULT 0,response TEXT DEFAULT '',score INTEGER,note TEXT DEFAULT '');
                INSERT INTO tasks VALUES(9,'Old task','Old body','Жазба жұмысы','lec','[]',0);
                INSERT INTO work VALUES(17,9,'Old submitted answer',10,'[4,5,6]','Old note',1);
                INSERT INTO meetings(id,title,room,minutes,prompt,active) VALUES(4,'Old meeting','OldRoom',45,'Old question',0);
            """)
            old.close()
            try:
                server.init()
                with server.db() as c:
                    preserved=c.execute('SELECT id,task,answer FROM work WHERE id=17').fetchone()
                    self.assertEqual(tuple(preserved),(17,9,'Old submitted answer'))
                    self.assertEqual(c.execute('SELECT title FROM meetings WHERE id=4').fetchone()[0],'Old meeting')
                    self.assertEqual(c.execute('PRAGMA foreign_key_check').fetchall(),[])
                    self.assertIn('account_id',{row['name'] for row in c.execute('PRAGMA table_info(work)')})
            finally:
                server.DATA=original_data


if __name__=='__main__':
    unittest.main()
