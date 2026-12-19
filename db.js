const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('./auth');

const db = new DatabaseSync(path.join(__dirname, 'taskflow.db'));
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    avatar_color TEXT NOT NULL DEFAULT '#4f46e5',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS projects (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    accent TEXT NOT NULL DEFAULT '#4f46e5',
    owner_id INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS project_members (
    project_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    role TEXT NOT NULL DEFAULT 'member',
    PRIMARY KEY (project_id, user_id),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    project_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'todo',
    priority TEXT NOT NULL DEFAULT 'medium',
    assignee_id INTEGER,
    due_date TEXT,
    created_by INTEGER NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
    FOREIGN KEY (assignee_id) REFERENCES users(id) ON DELETE SET NULL,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    task_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS notifications (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    message TEXT NOT NULL,
    project_id INTEGER,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );
`);

function seed() {
  const count = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
  if (count > 0) return;

  const insertUser = db.prepare(
    'INSERT INTO users (name, email, password_hash, avatar_color) VALUES (?, ?, ?, ?)'
  );
  const aaravId = Number(
    insertUser.run('Aarav Verma', 'demo@codealpha.tech', hashPassword('demo123'), '#4f46e5')
      .lastInsertRowid
  );
  const priyaId = Number(
    insertUser.run('Priya Nair', 'priya@codealpha.tech', hashPassword('demo123'), '#ec4899')
      .lastInsertRowid
  );
  const rohanId = Number(
    insertUser.run('Rohan Mehta', 'rohan@codealpha.tech', hashPassword('demo123'), '#0ea5e9')
      .lastInsertRowid
  );

  const insertProject = db.prepare(
    'INSERT INTO projects (name, description, accent, owner_id) VALUES (?, ?, ?, ?)'
  );
  const p1 = Number(
    insertProject.run(
      'CodeAlpha Internship Launch',
      'End-to-end sprint board for building, testing, and submitting full-stack internship tasks.',
      '#4f46e5',
      aaravId
    ).lastInsertRowid
  );
  const p2 = Number(
    insertProject.run(
      'Product Redesign v2',
      'Refreshing landing page typography, mobile responsiveness, and API response times.',
      '#059669',
      aaravId
    ).lastInsertRowid
  );

  const addMember = db.prepare(
    'INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)'
  );
  addMember.run(p1, aaravId, 'owner');
  addMember.run(p1, priyaId, 'member');
  addMember.run(p1, rohanId, 'member');
  addMember.run(p2, aaravId, 'owner');
  addMember.run(p2, priyaId, 'member');

  const insertTask = db.prepare(`
    INSERT INTO tasks (project_id, title, description, status, priority, assignee_id, due_date, created_by)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const t1 = Number(
    insertTask.run(
      p1,
      'Build REST API & SQLite schema',
      'Design normalized tables for users, projects, tasks, comments, and notifications.',
      'done',
      'high',
      rohanId,
      '2026-12-18',
      aaravId
    ).lastInsertRowid
  );
  const t2 = Number(
    insertTask.run(
      p1,
      'Implement drag-and-drop Kanban board',
      'Allow cards to be moved between Backlog, To Do, In Progress, and Done with instant DB sync.',
      'in_progress',
      'high',
      aaravId,
      '2026-12-20',
      aaravId
    ).lastInsertRowid
  );
  insertTask.run(
    p1,
    'Add real-time Socket.IO notifications',
    'Broadcast board mutations to every connected teammate and update the bell notification count.',
    'todo',
    'medium',
    rohanId,
    '2026-12-21',
    priyaId
  );
  insertTask.run(
    p1,
    'Record LinkedIn demo explanation video',
    'Walk through the architecture, live WebSocket sync, and GitHub repo setup.',
    'backlog',
    'low',
    priyaId,
    '2026-12-23',
    aaravId
  );
  insertTask.run(
    p2,
    'Audit mobile breakpoints & spacing',
    'Ensure all Kanban columns scroll cleanly on small viewports.',
    'todo',
    'medium',
    priyaId,
    '2026-12-22',
    aaravId
  );

  const insertComment = db.prepare(
    'INSERT INTO comments (task_id, user_id, content) VALUES (?, ?, ?)'
  );
  insertComment.run(t1, aaravId, 'Schema looks super clean — foreign keys and cascades are verified.');
  insertComment.run(t2, priyaId, 'Make sure cards also have quick move dropdowns for touchscreens!');

  db.prepare(
    'INSERT INTO notifications (user_id, message, project_id) VALUES (?, ?, ?)'
  ).run(aaravId, 'Priya Nair commented on "Implement drag-and-drop Kanban board"', p1);
  db.prepare(
    'INSERT INTO notifications (user_id, message, project_id) VALUES (?, ?, ?)'
  ).run(aaravId, 'Rohan Mehta moved "Build REST API & SQLite schema" to Done', p1);
}

seed();

module.exports = db;
