-- SmartEdu local SQLite schema. Enable FK checks on every connection.
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL COLLATE NOCASE UNIQUE,
    password_hash TEXT NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('teacher', 'student')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires);

CREATE TABLE IF NOT EXISTS files (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    kind TEXT NOT NULL,
    filename TEXT NOT NULL,
    pages TEXT NOT NULL,
    body BLOB NOT NULL,
    mime TEXT NOT NULL,
    owner_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    kind TEXT NOT NULL,
    source TEXT NOT NULL,
    options TEXT NOT NULL,
    correct INTEGER NOT NULL,
    owner_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS tasks_owner ON tasks(owner_id, id);

CREATE TABLE IF NOT EXISTS work (
    id INTEGER PRIMARY KEY,
    task INTEGER NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    answer TEXT NOT NULL,
    declared INTEGER,
    scores TEXT,
    note TEXT NOT NULL DEFAULT '',
    approved INTEGER NOT NULL DEFAULT 0,
    account_id INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
    UNIQUE(task, account_id)
);
CREATE INDEX IF NOT EXISTS work_student ON work(account_id, task);

CREATE TABLE IF NOT EXISTS meetings (
    id INTEGER PRIMARY KEY,
    title TEXT NOT NULL,
    room TEXT NOT NULL UNIQUE,
    minutes INTEGER NOT NULL,
    prompt TEXT NOT NULL,
    active INTEGER NOT NULL DEFAULT 1,
    seconds REAL NOT NULL DEFAULT 0,
    last REAL NOT NULL DEFAULT 0,
    response TEXT NOT NULL DEFAULT '',
    score INTEGER,
    note TEXT NOT NULL DEFAULT '',
    owner_id INTEGER REFERENCES accounts(id) ON DELETE SET NULL,
    starts_at REAL -- scheduled start (Unix time); NULL = open now
);
CREATE INDEX IF NOT EXISTS meetings_owner ON meetings(owner_id, id);

CREATE TABLE IF NOT EXISTS meeting_participants (
    meeting_id INTEGER NOT NULL REFERENCES meetings(id) ON DELETE CASCADE,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    seconds REAL NOT NULL DEFAULT 0,
    last REAL NOT NULL DEFAULT 0,
    response TEXT NOT NULL DEFAULT '',
    score INTEGER,
    note TEXT NOT NULL DEFAULT '',
    PRIMARY KEY (meeting_id, account_id)
);
CREATE INDEX IF NOT EXISTS meeting_participants_account ON meeting_participants(account_id, meeting_id);

-- Each generated educational video belongs to its student account.
CREATE TABLE IF NOT EXISTS video_jobs (
    id TEXT PRIMARY KEY,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    provider_job_id TEXT NOT NULL UNIQUE,
    polling_url TEXT NOT NULL,
    topic TEXT NOT NULL,
    prompt TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'in_progress', 'completed', 'failed', 'cancelled', 'expired')),
    progress REAL,
    result_url TEXT,
    error TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS video_jobs_owner ON video_jobs(account_id, created_at DESC);
