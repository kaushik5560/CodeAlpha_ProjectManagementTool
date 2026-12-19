const path = require('node:path');
const http = require('node:http');
const express = require('express');
const { Server } = require('socket.io');
const db = require('./db');
const { hashPassword, verifyPassword, signToken, verifyToken, requireAuth } = require('./auth');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3003;
const VALID_STATUSES = ['backlog', 'todo', 'in_progress', 'done'];
const VALID_PRIORITIES = ['low', 'medium', 'high'];
const COLORS = ['#4f46e5', '#0ea5e9', '#ec4899', '#059669', '#f59e0b', '#7c3aed'];

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// --- Socket.IO Real-Time Auth & Rooms ---
io.use((socket, next) => {
  const token = socket.handshake.auth?.token;
  const user = verifyToken(token);
  if (!user) return next(new Error('Unauthorized'));
  socket.user = user;
  next();
});

io.on('connection', (socket) => {
  socket.join(`user:${socket.user.id}`);

  socket.on('project:join', (projectId) => {
    const id = Number(projectId);
    if (!Number.isInteger(id)) return;
    const membership = db
      .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
      .get(id, socket.user.id);
    if (membership) {
      socket.join(`project:${id}`);
    }
  });

  socket.on('project:leave', (projectId) => {
    socket.leave(`project:${Number(projectId)}`);
  });
});

function isMember(projectId, userId) {
  return Boolean(
    db
      .prepare('SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ?')
      .get(projectId, userId)
  );
}

function notifyProjectMembers(projectId, actorId, message) {
  const members = db
    .prepare('SELECT user_id FROM project_members WHERE project_id = ?')
    .all(projectId);
  const insert = db.prepare(
    'INSERT INTO notifications (user_id, message, project_id) VALUES (?, ?, ?)'
  );
  for (const m of members) {
    if (m.user_id === actorId) continue;
    const info = insert.run(m.user_id, message, projectId);
    const notif = db.prepare('SELECT * FROM notifications WHERE id = ?').get(Number(info.lastInsertRowid));
    io.to(`user:${m.user_id}`).emit('notification:new', notif);
  }
}

function getTaskFull(taskId) {
  const task = db
    .prepare(
      `SELECT t.*, u.name AS assignee_name, u.avatar_color AS assignee_color,
              (SELECT COUNT(*) FROM comments c WHERE c.task_id = t.id) AS comments_count
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.id = ?`
    )
    .get(taskId);
  if (!task) return null;
  const comments = db
    .prepare(
      `SELECT c.*, u.name AS user_name, u.avatar_color AS user_color
       FROM comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.task_id = ?
       ORDER BY c.id ASC`
    )
    .all(taskId);
  return { ...task, comments };
}

// --- Auth ---

app.post('/api/auth/register', (req, res) => {
  const name = String(req.body.name || '').trim();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  if (name.length < 2) return res.status(400).json({ error: 'Enter your full name.' });
  if (!email.includes('@')) return res.status(400).json({ error: 'Enter a valid email.' });
  if (password.length < 6) return res.status(400).json({ error: 'Password min 6 characters.' });

  if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) {
    return res.status(409).json({ error: 'Email already registered.' });
  }
  const color = COLORS[Math.floor(Math.random() * COLORS.length)];
  const info = db
    .prepare('INSERT INTO users (name, email, password_hash, avatar_color) VALUES (?, ?, ?, ?)')
    .run(name, email, hashPassword(password), color);
  const user = { id: Number(info.lastInsertRowid), name, email, avatarColor: color };

  // Create a starter workspace project for the new user
  const proj = db
    .prepare('INSERT INTO projects (name, description, accent, owner_id) VALUES (?, ?, ?, ?)')
    .run('My First Board', 'Organize your tasks and invite teammates here.', '#4f46e5', user.id);
  db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(
    Number(proj.lastInsertRowid),
    user.id,
    'owner'
  );

  return res.status(201).json({ user, token: signToken(user) });
});

app.post('/api/auth/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!row || !verifyPassword(password, row.password_hash)) {
    return res.status(401).json({ error: 'Invalid email or password.' });
  }
  const user = { id: row.id, name: row.name, email: row.email, avatarColor: row.avatar_color };
  return res.json({ user, token: signToken(user) });
});

app.get('/api/users', requireAuth, (_req, res) => {
  const users = db
    .prepare('SELECT id, name, email, avatar_color FROM users ORDER BY name ASC')
    .all();
  res.json({ users });
});

// --- Projects ---

app.get('/api/projects', requireAuth, (req, res) => {
  const projects = db
    .prepare(
      `SELECT p.*,
              (SELECT COUNT(*) FROM tasks t WHERE t.project_id = p.id) AS tasks_count,
              (SELECT COUNT(*) FROM project_members pm2 WHERE pm2.project_id = p.id) AS members_count
       FROM projects p
       JOIN project_members pm ON pm.project_id = p.id
       WHERE pm.user_id = ?
       ORDER BY p.id ASC`
    )
    .all(req.user.id);
  res.json({ projects });
});

app.post('/api/projects', requireAuth, (req, res) => {
  const name = String(req.body.name || '').trim();
  const description = String(req.body.description || '').trim();
  const accent = String(req.body.accent || '#4f46e5');
  if (name.length < 2) return res.status(400).json({ error: 'Project name is required.' });

  const info = db
    .prepare('INSERT INTO projects (name, description, accent, owner_id) VALUES (?, ?, ?, ?)')
    .run(name, description, accent, req.user.id);
  const projectId = Number(info.lastInsertRowid);
  db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(
    projectId,
    req.user.id,
    'owner'
  );
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  res.status(201).json({ project });
});

app.get('/api/projects/:id', requireAuth, (req, res) => {
  const projectId = Number(req.params.id);
  if (!isMember(projectId, req.user.id)) {
    return res.status(403).json({ error: 'You do not have access to this project.' });
  }
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  const members = db
    .prepare(
      `SELECT u.id, u.name, u.email, u.avatar_color, pm.role
       FROM project_members pm
       JOIN users u ON u.id = pm.user_id
       WHERE pm.project_id = ?
       ORDER BY pm.role DESC, u.name ASC`
    )
    .all(projectId);
  const tasks = db
    .prepare(
      `SELECT t.*, u.name AS assignee_name, u.avatar_color AS assignee_color,
              (SELECT COUNT(*) FROM comments c WHERE c.task_id = t.id) AS comments_count
       FROM tasks t
       LEFT JOIN users u ON u.id = t.assignee_id
       WHERE t.project_id = ?
       ORDER BY t.id DESC`
    )
    .all(projectId);
  res.json({ project, members, tasks });
});

app.post('/api/projects/:id/members', requireAuth, (req, res) => {
  const projectId = Number(req.params.id);
  if (!isMember(projectId, req.user.id)) {
    return res.status(403).json({ error: 'Not a project member.' });
  }
  const email = String(req.body.email || '').trim().toLowerCase();
  const target = db.prepare('SELECT id, name, email, avatar_color FROM users WHERE email = ?').get(email);
  if (!target) return res.status(404).json({ error: 'No user found with that email.' });

  if (isMember(projectId, target.id)) {
    return res.status(409).json({ error: 'User is already a member of this project.' });
  }

  db.prepare('INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, ?)').run(
    projectId,
    target.id,
    'member'
  );
  const project = db.prepare('SELECT name FROM projects WHERE id = ?').get(projectId);
  const notifInfo = db
    .prepare('INSERT INTO notifications (user_id, message, project_id) VALUES (?, ?, ?)')
    .run(target.id, `${req.user.name} added you to project "${project.name}"`, projectId);
  io.to(`user:${target.id}`).emit(
    'notification:new',
    db.prepare('SELECT * FROM notifications WHERE id = ?').get(Number(notifInfo.lastInsertRowid))
  );
  io.to(`project:${projectId}`).emit('project:updated', { projectId });
  res.status(201).json({ member: { ...target, role: 'member' } });
});

// --- Tasks ---

app.post('/api/projects/:id/tasks', requireAuth, (req, res) => {
  const projectId = Number(req.params.id);
  if (!isMember(projectId, req.user.id)) {
    return res.status(403).json({ error: 'Not a project member.' });
  }
  const title = String(req.body.title || '').trim();
  const description = String(req.body.description || '').trim();
  const status = VALID_STATUSES.includes(req.body.status) ? req.body.status : 'todo';
  const priority = VALID_PRIORITIES.includes(req.body.priority) ? req.body.priority : 'medium';
  const assigneeId = req.body.assigneeId ? Number(req.body.assigneeId) : null;
  const dueDate = req.body.dueDate ? String(req.body.dueDate) : null;

  if (title.length < 2) return res.status(400).json({ error: 'Task title is required.' });

  const info = db
    .prepare(
      `INSERT INTO tasks (project_id, title, description, status, priority, assignee_id, due_date, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(projectId, title, description, status, priority, assigneeId, dueDate, req.user.id);

  const task = getTaskFull(Number(info.lastInsertRowid));
  io.to(`project:${projectId}`).emit('task:created', task);
  notifyProjectMembers(projectId, req.user.id, `${req.user.name} created task "${title}"`);
  res.status(201).json({ task });
});

app.get('/api/tasks/:id', requireAuth, (req, res) => {
  const taskId = Number(req.params.id);
  const task = getTaskFull(taskId);
  if (!task) return res.status(404).json({ error: 'Task not found.' });
  if (!isMember(task.project_id, req.user.id)) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  res.json({ task });
});

app.put('/api/tasks/:id', requireAuth, (req, res) => {
  const taskId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!existing) return res.status(404).json({ error: 'Task not found.' });
  if (!isMember(existing.project_id, req.user.id)) {
    return res.status(403).json({ error: 'Access denied.' });
  }

  const title = req.body.title !== undefined ? String(req.body.title).trim() : existing.title;
  const description =
    req.body.description !== undefined ? String(req.body.description).trim() : existing.description;
  const status = VALID_STATUSES.includes(req.body.status) ? req.body.status : existing.status;
  const priority = VALID_PRIORITIES.includes(req.body.priority)
    ? req.body.priority
    : existing.priority;
  const assigneeId =
    req.body.assigneeId !== undefined
      ? req.body.assigneeId
        ? Number(req.body.assigneeId)
        : null
      : existing.assignee_id;
  const dueDate = req.body.dueDate !== undefined ? req.body.dueDate || null : existing.due_date;

  db.prepare(
    `UPDATE tasks
     SET title = ?, description = ?, status = ?, priority = ?, assignee_id = ?, due_date = ?, updated_at = datetime('now')
     WHERE id = ?`
  ).run(title, description, status, priority, assigneeId, dueDate, taskId);

  const task = getTaskFull(taskId);
  io.to(`project:${existing.project_id}`).emit('task:updated', task);
  if (status !== existing.status) {
    notifyProjectMembers(
      existing.project_id,
      req.user.id,
      `${req.user.name} moved "${title}" to ${status.replace('_', ' ')}`
    );
  }
  res.json({ task });
});

app.delete('/api/tasks/:id', requireAuth, (req, res) => {
  const taskId = Number(req.params.id);
  const existing = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!existing) return res.status(404).json({ error: 'Task not found.' });
  if (!isMember(existing.project_id, req.user.id)) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  db.prepare('DELETE FROM tasks WHERE id = ?').run(taskId);
  io.to(`project:${existing.project_id}`).emit('task:deleted', {
    id: taskId,
    projectId: existing.project_id
  });
  res.json({ deleted: true });
});

app.post('/api/tasks/:id/comments', requireAuth, (req, res) => {
  const taskId = Number(req.params.id);
  const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(taskId);
  if (!task) return res.status(404).json({ error: 'Task not found.' });
  if (!isMember(task.project_id, req.user.id)) {
    return res.status(403).json({ error: 'Access denied.' });
  }
  const content = String(req.body.content || '').trim();
  if (!content) return res.status(400).json({ error: 'Comment cannot be empty.' });

  const info = db
    .prepare('INSERT INTO comments (task_id, user_id, content) VALUES (?, ?, ?)')
    .run(taskId, req.user.id, content);
  const comment = db
    .prepare(
      `SELECT c.*, u.name AS user_name, u.avatar_color AS user_color
       FROM comments c
       JOIN users u ON u.id = c.user_id
       WHERE c.id = ?`
    )
    .get(Number(info.lastInsertRowid));

  io.to(`project:${task.project_id}`).emit('comment:created', { taskId, comment });
  notifyProjectMembers(
    task.project_id,
    req.user.id,
    `${req.user.name} commented on "${task.title}"`
  );
  res.status(201).json({ comment });
});

// --- Notifications ---

app.get('/api/notifications', requireAuth, (req, res) => {
  const notifications = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 20')
    .all(req.user.id);
  res.json({ notifications });
});

app.post('/api/notifications/read-all', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'CodeAlpha_ProjectManagementTool' });
});

server.listen(PORT, () => {
  console.log(`TaskFlow Project Management Tool running at http://localhost:${PORT}`);
});
