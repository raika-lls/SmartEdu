"""Smoke tests for registration, persisted sessions, roles, and SQLite links."""
import time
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
        self.original_ai=server.ai
        if self._testMethodName=='test_orders_of_work_are_saved_for_each_user_and_fk_enforced':
            server.ai=lambda *args,**kwargs:''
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
        server.ai=self.original_ai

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

    def login_teacher(self,client='teacher'):
        return self.call(client,'/api/login',{'role':'teacher','email':server.TEACHER_EMAIL,
                                               'password':server.TEACHER_PASSWORD})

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
            self.assertEqual(c.execute('SELECT COUNT(*) FROM accounts').fetchone()[0],2)

    def test_fixed_teacher_login_is_seeded_once_and_teacher_signup_is_closed(self):
        self.assertEqual(self.login_teacher()[0],200)
        self.assertEqual(self.register('attacker','someone@school.edu','teacher','Another teacher')[0],403)
        server.init()
        self.assertEqual(self.login_teacher('teacher-after-restart')[0],200)
        with server.db() as c:
            row=c.execute('SELECT email,role FROM accounts WHERE email=?',(server.TEACHER_EMAIL,)).fetchone()
            self.assertEqual((row['email'],row['role']),(server.TEACHER_EMAIL,'teacher'))

    def test_study_chat_uses_openai_compatible_free_router(self):
        old_urlopen=server.urllib.request.urlopen
        old_openai=server.OpenAI
        names=('OPENROUTER_API_KEY','LLM_API_KEY','LLM_BASE_URL','LLM_MODEL','SMARTEDU_MODEL_URL','SMARTEDU_MODEL')
        old_env={name:os.environ.get(name) for name in names}
        class Reply:
            def __init__(self,payload):self.payload=json.dumps(payload).encode('utf-8')
            def __enter__(self):return self
            def __exit__(self,*args):return False
            def read(self,*args):return self.payload
        def fake_urlopen(request,timeout=0):
            if request.full_url.endswith('/models'):
                self.assertEqual(request.get_header('Authorization'),'Bearer test-key')
                return Reply({'data':[{'id':'free-model'}]})
            body=json.loads(request.data.decode('utf-8'))
            self.assertEqual(body['model'],'openrouter/free')
            self.assertEqual(request.get_header('Authorization'),'Bearer test-key')
            return Reply({'choices':[{'message':{'content':'Қысқаша түсіндірме.'}}]})
        try:
            os.environ.pop('LLM_API_KEY',None);os.environ.pop('LLM_MODEL',None)
            os.environ['OPENROUTER_API_KEY']='test-key'
            os.environ['LLM_BASE_URL']='https://openrouter.ai/api/v1'
            server.OpenAI=None
            server.urllib.request.urlopen=fake_urlopen
            self.assertEqual(server.ai('Клиент пен серверді түсіндір.'),'Қысқаша түсіндірме.')
        finally:
            server.urllib.request.urlopen=old_urlopen
            server.OpenAI=old_openai
            for name,value in old_env.items():
                if value is None:os.environ.pop(name,None)
                else:os.environ[name]=value

    def test_student_can_generate_video_scenes_for_local_webm_renderer(self):
        self.assertEqual(self.register('video-student','video@student.edu')[0],201)
        old_ai,old_web=server.ai,server.web_materials
        scenes={'scenes':[{'title':f'Көрініс {i+1}','text':f'{i+1}-кезең: клиент серверге сұрау жібереді. Сервер сұрауды тексеріп, өңдейді. Мысал үшін браузерде веб-сайтты ашып, нәтижесінде жауапты экранда көреміз. Осы әрекеттің мақсатын және әр қадамның рөлін түсіндіріңіз.','visual':'Сұрау сызбасы'} for i in range(6)]}
        server.ai=lambda *args,**kwargs:json.dumps(scenes,ensure_ascii=False)
        server.web_materials=lambda *args:[]
        try:
            status,result=self.call('video-student','/api/video-storyboard',{
                'topic':'Клиент пен сервер','subject':'Информатика','goal':'Сұраудың жолын түсіну.',
                'language':'Қазақша','source':'all'})
            self.assertEqual(status,200)
            self.assertEqual(len(result['scenes']),6)
            self.assertEqual(result['mode'],'ai')
            self.assertEqual(result['scenes'][0]['title'],'Көрініс 1')
        finally:
            server.ai=old_ai
            server.web_materials=old_web

    def test_russian_and_mixed_language_video_fallbacks_are_readable(self):
        old_ai,old_web=server.ai,server.web_materials
        server.ai=lambda *args,**kwargs:''
        server.web_materials=lambda *args:[]
        try:
            with server.db() as c:
                russian=server.video_storyboard(c,{'topic':'Как работает клиент и сервер?','subject':'Информатика',
                    'goal':'Понять путь запроса.','language':'Русский','source':'all'})
                mixed=server.video_storyboard(c,{'topic':'Клиент пен сервер как работают?','subject':'Информатика',
                    'goal':'Понять путь запроса / сұрау жолын түсіну','language':'Русский и казахский','source':'all'})
            self.assertEqual(len(russian['scenes']),6)
            self.assertIn('Сегодня разберём',russian['scenes'][0]['text'])
            self.assertIn('Тема урока',russian['scenes'][0]['title'])
            self.assertIn('Бүгін',mixed['scenes'][0]['text'])
            self.assertEqual(len({scene['text'] for scene in russian['scenes']}),6)
        finally:
            server.ai=old_ai
            server.web_materials=old_web

    def test_search_connects_common_russian_and_kazakh_terms(self):
        self.assertTrue(server.terms('запрос') & server.terms('сұраныс'))
        self.assertTrue(server.terms('ответ') & server.terms('жауап'))

    def test_video_prompt_includes_selected_uploaded_file_and_returns_its_source(self):
        account=self.register('material-student','material@student.edu')
        self.assertEqual(account[0],201)
        with server.db() as c:
            account_id=c.execute('SELECT id FROM accounts WHERE email=?',('material@student.edu',)).fetchone()['id']
            page='Учебный факт: квантовый профиль ZXQ передаёт данные только после проверки контрольной суммы. Это специальная строка для проверки чтения загруженного файла.'
            c.execute('INSERT INTO files(id,title,kind,filename,pages,body,mime,owner_id) VALUES(?,?,?,?,?,?,?,?)',
              ('file-proof','Тестовый материал','Лекция','proof.txt',json.dumps([page],ensure_ascii=False),page.encode(),'text/plain',account_id))
        old_ai,old_web=server.ai,server.web_materials
        captured={}
        scenes={'scenes':[{'title':f'Сцена {i+1}','text':('Подробное объяснение с примером. '*8).strip(),'visual':'Проверка данных'} for i in range(6)]}
        def fake_ai(prompt,*args,**kwargs):captured['prompt']=prompt;return json.dumps(scenes,ensure_ascii=False)
        server.ai=fake_ai;server.web_materials=lambda *args:[{'kind':'web','title':'Длинная публичная статья','text':'Публичная статья содержит общий учебный текст. '*300,'url':'https://ru.wikipedia.org/wiki/Test'}]
        try:
            with server.db() as c:
                result=server.video_storyboard(c,{'topic':'квантовый профиль ZXQ','goal':'Проверить контрольную сумму','source':'file-proof','language':'Орысша'})
            self.assertIn('специальная строка для проверки чтения загруженного файла',captured['prompt'])
            web_prompt=captured['prompt'].split('Public web reference extracts (maximum 1800 characters):\n',1)[1]
            self.assertEqual(len(web_prompt),1800)
            self.assertEqual(result['sources'][0]['title'],'Тестовый материал')
            self.assertEqual(result['library_matches'],1)
        finally:
            server.ai,server.web_materials=old_ai,old_web

    def test_orders_of_work_are_saved_for_each_user_and_fk_enforced(self):
        self.assertEqual(self.login_teacher()[0],200)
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
        self.assertEqual(self.login_teacher()[0],200)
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

    def test_teacher_can_schedule_start_and_cancel_meetings(self):
        self.assertEqual(self.login_teacher()[0],200)
        later=time.time()+3*3600
        self.assertEqual(self.call('teacher','/api/meeting/open',{'title':'Planned','minutes':40,'prompt':'Example?','starts_at':later})[0],200)
        self.assertEqual(self.call('teacher','/api/meeting/open',{'title':'Past','minutes':40,'prompt':'Example?','starts_at':time.time()-3600})[0],400)
        self.assertEqual(self.register('student','planned@school.edu','student','Student')[0],201)
        meeting=self.call('student','/api/state')[1]['meetings'][0]
        self.assertTrue(meeting['scheduled'])
        self.assertEqual(self.call('student','/api/meeting/pulse',{'id':meeting['id']})[0],400)
        self.assertEqual(self.call('student','/api/meeting/start',{'id':meeting['id']})[0],400)
        self.assertEqual(self.call('teacher','/api/meeting/start',{'id':meeting['id']})[0],200)
        self.assertFalse(self.call('student','/api/state')[1]['meetings'][0]['scheduled'])
        self.assertEqual(self.call('student','/api/meeting/pulse',{'id':meeting['id']})[0],200)
        self.assertEqual(self.call('teacher','/api/meeting/cancel',{'id':meeting['id']})[0],400)
        self.assertEqual(self.call('teacher','/api/meeting/open',{'title':'Spare','minutes':40,'prompt':'Q?','starts_at':later})[0],200)
        spare=[m for m in self.call('teacher','/api/state')[1]['meetings'] if m['title']=='Spare'][0]
        self.assertEqual(self.call('teacher','/api/meeting/cancel',{'id':spare['id']})[0],200)
        self.assertNotIn('password_hash',self.call('teacher','/api/state')[1]['user'])

    def test_video_request_is_saved_to_account_and_can_be_polled(self):
        self.assertEqual(self.register('video-student','video@student.edu')[0],201)
        old_ai,old_request=server.ai,server.openrouter_request
        server.ai=lambda *args:'A short educational animation about client and server requests.'
        def fake_request(url,method='GET',payload=None,timeout=90):
            if method=='POST':
                self.assertEqual(payload['model'],'google/veo-3.1-lite:free')
                self.assertEqual(payload['duration'],8)
                return {'id':'gen-vid-1789493115-a1B2c3D4e5F6g7H8i9J0',
                        'polling_url':'https://eu.openrouter.ai/api/v1/videos/gen-vid-1789493115-a1B2c3D4e5F6g7H8i9J0',
                        'status':'pending'}
            return {'status':'completed','progress':100,'urls':['https://openrouter.ai/generated/video.mp4?sig=test']}
        server.openrouter_request=fake_request
        try:
            status,job=self.call('video-student','/api/video-create',{
                'topic':'Клиент пен сервер','subject':'Желілік бағдарламалау','audience':'Студенттер',
                'goal':'Сұрау мен жауаптың бағытын түсіндіру','style':'Оқу анимациясы',
                'language':'Қазақша','source':'all','duration':8})
            self.assertEqual(status,202)
            status,job_state=self.call('video-student','/api/video-job/'+job['id'])
            self.assertEqual(status,200)
            self.assertEqual(job_state['status'],'completed')
            self.assertEqual(job_state['download_url'],'/api/video-file/'+job['id'])
            self.assertEqual(self.register('another','another@student.edu')[0],201)
            self.assertEqual(self.call('another','/api/video-job/'+job['id'])[0],404)
            with server.db() as c:
                row=c.execute('SELECT account_id,status FROM video_jobs WHERE id=?',(job['id'],)).fetchone()
                self.assertEqual(row['status'],'completed')
                self.assertIsNotNone(c.execute('PRAGMA foreign_key_list(video_jobs)').fetchone())
        finally:
            server.ai,server.openrouter_request=old_ai,old_request

    def test_video_questionnaire_asset_is_served(self):
        with urllib.request.urlopen(self.base+'/video-ui.js',timeout=5) as response:
            self.assertEqual(response.status,200)
            source=response.read().decode('utf-8')
        self.assertIn('window.videoStudio',source)
        self.assertIn('Видео жасау',source)
        self.assertIn('drawPerson',source)
        with urllib.request.urlopen(self.base+'/i18n.js',timeout=5) as response:
            self.assertIn('Создать видео',response.read().decode('utf-8'))

    def test_video_creator_explains_missing_private_api_key(self):
        self.assertEqual(self.register('video-student','video@student.edu')[0],201)
        old_ai=server.ai;names=('VIDEO_API_KEY','OPENROUTER_API_KEY','LLM_API_KEY')
        old_env={name:os.environ.get(name) for name in names}
        server.ai=lambda *args:'A short educational video prompt.'
        for name in names:os.environ.pop(name,None)
        try:
            status,result=self.call('video-student','/api/video-create',{
                'topic':'Client and server','subject':'Networking','audience':'Students',
                'goal':'Understand the request flow','style':'Simple animation',
                'language':'English','source':'all','duration':8})
            self.assertEqual(status,502)
            self.assertIn('SmartEdu/.env',result['error'])
        finally:
            server.ai=old_ai
            for name,value in old_env.items():
                if value is None:os.environ.pop(name,None)
                else:os.environ[name]=value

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
