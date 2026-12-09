"""Meeting records with separate, account-linked attendance for every student."""
import json
import secrets
import time

# Students may enter a scheduled lesson this many seconds before it starts.
EARLY_JOIN=10*60


def install(c):
    c.execute("""CREATE TABLE IF NOT EXISTS meetings(
        id INTEGER PRIMARY KEY,title TEXT NOT NULL,room TEXT UNIQUE NOT NULL,minutes INTEGER NOT NULL,
        prompt TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,seconds REAL NOT NULL DEFAULT 0,
        last REAL NOT NULL DEFAULT 0,response TEXT NOT NULL DEFAULT '',score INTEGER,note TEXT NOT NULL DEFAULT '',
        owner_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL)""")
    columns={row['name'] for row in c.execute('PRAGMA table_info(meetings)')}
    if 'owner_id' not in columns:
        c.execute('ALTER TABLE meetings ADD COLUMN owner_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL')
    if 'starts_at' not in columns:
        c.execute('ALTER TABLE meetings ADD COLUMN starts_at REAL')
    c.execute('CREATE INDEX IF NOT EXISTS meetings_owner ON meetings(owner_id,id)')
    c.execute("""CREATE TABLE IF NOT EXISTS meeting_participants(
        meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
        account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
        seconds REAL NOT NULL DEFAULT 0,last REAL NOT NULL DEFAULT 0,response TEXT NOT NULL DEFAULT '',
        score INTEGER,note TEXT NOT NULL DEFAULT '',PRIMARY KEY(meeting_id,account_id))""")
    c.execute('CREATE INDEX IF NOT EXISTS meeting_participants_account ON meeting_participants(account_id,meeting_id)')


def snapshot(c,account_id=None,role='student'):
    if role=='teacher':
        meetings=c.execute('SELECT * FROM meetings WHERE owner_id IS NULL OR owner_id=? ORDER BY id DESC',(account_id,)).fetchall()
    else:
        meetings=c.execute('''SELECT m.*,p.response AS own_response,p.score AS own_score,p.note AS own_note
            FROM meetings m LEFT JOIN meeting_participants p ON p.meeting_id=m.id AND p.account_id=?
            ORDER BY m.id DESC''',(account_id,)).fetchall()
    result=[]
    now=time.time()
    for row in meetings:
        item=dict(row)
        item['scheduled']=bool(item['active'] and item.get('starts_at') and item['starts_at']-now>EARLY_JOIN)
        if role=='teacher':
            item['visits']=[dict(v) for v in c.execute('''SELECT p.account_id AS student,a.name,p.seconds,p.response,p.score,p.note
                FROM meeting_participants p JOIN accounts a ON a.id=p.account_id
                WHERE p.meeting_id=? ORDER BY a.name''',(item['id'],))]
        else:
            item['response']=item.pop('own_response','') or ''
            item['score']=item.pop('own_score',None)
            item['note']=item.pop('own_note','') or ''
        result.append(item)
    return result


def activity(c,action,b,role,ai,account_id=None):
    if action in ('open','end','edit','cancel','start') and role!='teacher':
        raise ValueError('Бұл әрекет оқытушыға қолжетімді.')
    if action in ('pulse','answer','leave') and role!='student':
        raise ValueError('Бұл әрекет студентке қолжетімді.')
    if action=='open':
        title=str(b.get('title','')).strip()[:120]
        prompt=str(b.get('prompt','')).strip()[:500]
        minutes=int(b.get('minutes',0))
        if not title or not prompt or not 1<=minutes<=180:
            raise ValueError('Сабақ атауын, ұзақтығын және сұрақты енгізіңіз.')
        starts_at=b.get('starts_at')
        if starts_at in (None,''):
            starts_at=None
        else:
            if type(starts_at) not in (int,float):
                raise ValueError('Сабақ уақытын тексеріңіз.')
            starts_at=float(starts_at)
            if starts_at<time.time()-5*60 or starts_at>time.time()+366*24*3600:
                raise ValueError('Сабақ уақыты өткен немесе тым алыс.')
        c.execute('INSERT INTO meetings(title,room,minutes,prompt,active,owner_id,starts_at) VALUES(?,?,?,?,1,?,?)',
                  (title,'SmartEdu'+secrets.token_hex(16),minutes,prompt,account_id,starts_at))
        return
    m=c.execute('SELECT * FROM meetings WHERE id=?',(b.get('id'),)).fetchone()
    if not m:
        raise ValueError('Сабақ табылмады.')
    if role=='teacher' and m['owner_id'] not in (None,account_id):
        raise ValueError('Бұл сабақты басқа оқытушы ашқан.')
    if action=='edit':
        student=b.get('student')
        score=b.get('score')
        if type(score) is not int or not 0<=score<=10 or type(student) is not int:
            raise ValueError('Қатысушы мен 0–10 аралығындағы балды таңдаңыз.')
        c.execute('UPDATE meeting_participants SET score=?,note=? WHERE meeting_id=? AND account_id=?',
                  (score,'Оқытушы түзетті.',m['id'],student))
        if c.rowcount!=1:
            raise ValueError('Қатысушы табылмады.')
        return
    if not m['active']:
        raise ValueError('Сабақ аяқталды.')
    now=time.time()
    if action=='cancel':
        if c.execute('SELECT 1 FROM meeting_participants WHERE meeting_id=?',(m['id'],)).fetchone():
            raise ValueError('Қатысушылар бар сабақты өшіруге болмайды. Сабақты аяқтаңыз.')
        c.execute('DELETE FROM meetings WHERE id=?',(m['id'],))
        return
    if action=='start':
        c.execute('UPDATE meetings SET starts_at=NULL WHERE id=?',(m['id'],))
        return
    if action=='pulse' and m['starts_at'] and m['starts_at']-now>EARLY_JOIN:
        raise ValueError('Сабақ әлі басталған жоқ. Белгіленген уақытта кіріңіз.')
    if action in ('pulse','leave'):
        participant=c.execute('SELECT * FROM meeting_participants WHERE meeting_id=? AND account_id=?',
                              (m['id'],account_id)).fetchone()
        if not participant:
            if action=='leave':
                return
            c.execute('INSERT INTO meeting_participants(meeting_id,account_id,last) VALUES(?,?,?)',
                      (m['id'],account_id,now))
            return
        elapsed=now-participant['last']
        delta=elapsed if participant['last'] and 0<elapsed<=35 else 0
        c.execute('UPDATE meeting_participants SET seconds=seconds+?,last=? WHERE meeting_id=? AND account_id=?',
                  (delta,now if action=='pulse' else 0,m['id'],account_id))
    elif action=='answer':
        participant=c.execute('SELECT * FROM meeting_participants WHERE meeting_id=? AND account_id=?',
                              (m['id'],account_id)).fetchone()
        if not participant or not participant['last'] or now-participant['last']>35:
            raise ValueError('Алдымен конференцияға кіріңіз.')
        response=str(b.get('answer','')).strip()[:2000]
        if not response:
            raise ValueError('Жауап енгізіңіз.')
        c.execute('UPDATE meeting_participants SET response=? WHERE meeting_id=? AND account_id=?',
                  (response,m['id'],account_id))
    elif action=='end':
        participants=c.execute('SELECT * FROM meeting_participants WHERE meeting_id=?',(m['id'],)).fetchall()
        for participant in participants:
            elapsed=now-participant['last']
            delta=elapsed if participant['last'] and 0<elapsed<=35 else 0
            seconds=participant['seconds']+delta
            presence=min(6,round(6*seconds/(m['minutes']*60)))
            points=0;reason='Жауап тіркелмеді.'
            if participant['response']:
                raw=ai('Сабақ сұрағы: '+m['prompt']+'\nСтудент жауабы: '+participant['response']+
                       '\nЖауаптың сұраққа қатысы мен толықтығын 0–4 баллмен бағала. Тек JSON бер: {"points":2,"reason":"бір сөйлем"}')
                try:
                    result=json.loads(raw[raw.index('{'):raw.rindex('}')+1])
                    points=result['points']
                    if type(points) is not int or not 0<=points<=4:
                        raise ValueError()
                    reason='Ұсыныс бойынша: '+str(result.get('reason',''))[:400]
                except (ValueError,KeyError,TypeError):
                    points=1
                    reason='Жауап тіркелді; мазмұнын оқытушы тексереді.'
            note=f'Қатысу уақыты: {int(seconds)//60} мин {int(seconds)%60} сек · {presence}/6. Сұраққа жауап: {points}/4. '+reason
            c.execute('UPDATE meeting_participants SET seconds=?,last=0,score=?,note=? WHERE meeting_id=? AND account_id=?',
                      (seconds,presence+points,note,m['id'],participant['account_id']))
        c.execute('UPDATE meetings SET active=0,last=0 WHERE id=? AND active=1',(m['id'],))
    else:
        raise ValueError()
