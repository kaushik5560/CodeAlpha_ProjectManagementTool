const COLUMNS = [
  { key: 'backlog', label: 'Backlog' },
  { key: 'todo', label: 'To Do' },
  { key: 'in_progress', label: 'In Progress' },
  { key: 'done', label: 'Done' }
];

const token = localStorage.getItem('tf_token');
const user = (() => {
  try { return JSON.parse(localStorage.getItem('tf_user') || 'null'); } catch { return null; }
})();

if (!token || !user) {
  window.location.href = 'auth.html';
}

let projects = [];
let activeProjectId = null;
let activeMembers = [];
let activeTasks = [];
let openTaskId = null;
let socket = null;

function esc(v) {
  return String(v ?? '')
    .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;').replaceAll("'", '&#39;');
}

function avatar(name, color) {
  return `<span class="avatar" title="${esc(name)}" style="background:${esc(color || '#4f46e5')};">${esc((name || '?')[0].toUpperCase())}</span>`;
}

function toast(msg, type = 'info') {
  const stack = document.getElementById('toast-stack');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = msg;
  stack.appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

async function api(url, opts = {}) {
  const res = await fetch(url, {
    ...opts,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...(opts.headers || {}) }
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    localStorage.removeItem('tf_token');
    localStorage.removeItem('tf_user');
    window.location.href = 'auth.html';
    throw new Error('Session expired');
  }
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

function openModal(id) { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

function renderProjectList() {
  const list = document.getElementById('project-list');
  list.innerHTML = projects
    .map(
      (p) => `
      <button class="project-item ${p.id === activeProjectId ? 'active' : ''}" type="button" data-proj-id="${p.id}">
        <span class="proj-dot" style="background:${esc(p.accent || '#4f46e5')};"></span>
        <span style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(p.name)}</span>
      </button>`
    )
    .join('');

  list.querySelectorAll('[data-proj-id]').forEach((btn) => {
    btn.addEventListener('click', () => selectProject(Number(btn.dataset.projId)));
  });
}

function renderMembers() {
  document.getElementById('member-stack').innerHTML = activeMembers
    .map((m) => avatar(m.name, m.avatar_color))
    .join('');
  const select = document.getElementById('t-assignee');
  select.innerHTML = `<option value="">Unassigned</option>` +
    activeMembers.map((m) => `<option value="${m.id}">${esc(m.name)}</option>`).join('');
}

function renderBoard() {
  const board = document.getElementById('kanban-board');
  board.innerHTML = COLUMNS.map((col) => {
    const colTasks = activeTasks.filter((t) => t.status === col.key);
    return `
      <div class="kanban-col" data-status="${col.key}">
        <div class="col-head">
          <div class="col-title">${col.label} <span class="col-count">${colTasks.length}</span></div>
        </div>
        ${colTasks
          .map(
            (t) => `
            <article class="task-card" draggable="true" data-task-id="${t.id}">
              <span class="priority-pill p-${esc(t.priority)}">${esc(t.priority)}</span>
              <div class="task-title">${esc(t.title)}</div>
              ${t.description ? `<div class="task-desc">${esc(t.description)}</div>` : ''}
              <div class="task-foot">
                <div style="display:flex; align-items:center; gap:6px;">
                  ${t.assignee_name ? avatar(t.assignee_name, t.assignee_color) : '<span style="font-size:0.75rem;">Unassigned</span>'}
                  ${t.due_date ? `<span>📅 ${esc(t.due_date)}</span>` : ''}
                </div>
                <span>💬 ${t.comments_count || 0}</span>
              </div>
            </article>`
          )
          .join('')}
      </div>`;
  }).join('');

  board.querySelectorAll('.task-card').forEach((card) => {
    const taskId = Number(card.dataset.taskId);
    card.addEventListener('click', () => openTaskDetail(taskId));
    card.addEventListener('dragstart', (e) => {
      card.classList.add('dragging');
      e.dataTransfer.setData('text/plain', String(taskId));
    });
    card.addEventListener('dragend', () => card.classList.remove('dragging'));
  });

  board.querySelectorAll('.kanban-col').forEach((col) => {
    col.addEventListener('dragover', (e) => {
      e.preventDefault();
      col.classList.add('drag-over');
    });
    col.addEventListener('dragleave', () => col.classList.remove('drag-over'));
    col.addEventListener('drop', async (e) => {
      e.preventDefault();
      col.classList.remove('drag-over');
      const taskId = Number(e.dataTransfer.getData('text/plain'));
      const newStatus = col.dataset.status;
      const task = activeTasks.find((t) => t.id === taskId);
      if (!task || task.status === newStatus) return;
      try {
        await api(`/api/tasks/${taskId}`, {
          method: 'PUT',
          body: JSON.stringify({ status: newStatus })
        });
      } catch (err) {
        toast(err.message, 'error');
      }
    });
  });
}

async function openTaskDetail(taskId) {
  openTaskId = taskId;
  try {
    const { task } = await api(`/api/tasks/${taskId}`);
    const body = document.getElementById('detail-modal-body');
    body.innerHTML = `
      <div class="modal-head">
        <span class="priority-pill p-${esc(task.priority)}">${esc(task.priority)} priority</span>
        <div style="display:flex; gap:8px;">
          <button class="btn btn-danger btn-sm" id="delete-task-btn" type="button">Delete</button>
          <button class="btn btn-secondary btn-sm" id="close-detail-btn" type="button">✕</button>
        </div>
      </div>
      <h2 style="font-size:1.25rem; margin-bottom:6px;">${esc(task.title)}</h2>
      <p style="color:var(--muted); font-size:0.9rem; margin-bottom:14px;">${esc(task.description || 'No description provided.')}</p>
      <div class="grid-2" style="margin-bottom:16px;">
        <div class="field">
          <label>Status</label>
          <select class="select" id="d-status">
            ${COLUMNS.map((c) => `<option value="${c.key}" ${task.status === c.key ? 'selected' : ''}>${c.label}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>Assignee</label>
          <select class="select" id="d-assignee">
            <option value="">Unassigned</option>
            ${activeMembers.map((m) => `<option value="${m.id}" ${task.assignee_id === m.id ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
          </select>
        </div>
      </div>
      <div style="border-top:1px solid var(--border); padding-top:14px;">
        <h3 style="font-size:0.95rem; margin-bottom:8px;">Comments</h3>
        <div id="detail-comments">
          ${
            task.comments.length === 0
              ? '<div style="color:var(--muted); font-size:0.84rem;">No comments yet.</div>'
              : task.comments
                  .map(
                    (c) => `
                  <div class="comment-item">
                    ${avatar(c.user_name, c.user_color)}
                    <div>
                      <div style="font-size:0.84rem;"><strong>${esc(c.user_name)}</strong> <span style="color:var(--muted); font-size:0.75rem;">${esc(c.created_at)}</span></div>
                      <div style="font-size:0.88rem;">${esc(c.content)}</div>
                    </div>
                  </div>`
                  )
                  .join('')
          }
        </div>
        <form id="comment-form" style="display:flex; gap:8px; margin-top:12px;">
          <input class="input" id="comment-input" required placeholder="Add a comment for your team..." />
          <button class="btn btn-primary btn-sm" type="submit">Send</button>
        </form>
      </div>
    `;
    openModal('detail-modal');

    document.getElementById('close-detail-btn').addEventListener('click', () => {
      openTaskId = null;
      closeModal('detail-modal');
    });
    document.getElementById('d-status').addEventListener('change', (e) =>
      api(`/api/tasks/${taskId}`, { method: 'PUT', body: JSON.stringify({ status: e.target.value }) })
    );
    document.getElementById('d-assignee').addEventListener('change', (e) =>
      api(`/api/tasks/${taskId}`, { method: 'PUT', body: JSON.stringify({ assigneeId: e.target.value || null }) })
    );
    document.getElementById('delete-task-btn').addEventListener('click', async () => {
      await api(`/api/tasks/${taskId}`, { method: 'DELETE' });
      openTaskId = null;
      closeModal('detail-modal');
      toast('Task deleted');
    });
    document.getElementById('comment-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const input = document.getElementById('comment-input');
      const content = input.value.trim();
      if (!content) return;
      await api(`/api/tasks/${taskId}/comments`, {
        method: 'POST',
        body: JSON.stringify({ content })
      });
      input.value = '';
    });
  } catch (err) {
    toast(err.message, 'error');
  }
}

async function selectProject(projectId) {
  if (activeProjectId && socket) socket.emit('project:leave', activeProjectId);
  activeProjectId = projectId;
  renderProjectList();
  const data = await api(`/api/projects/${projectId}`);
  document.getElementById('board-title').textContent = data.project.name;
  document.getElementById('board-desc').textContent = data.project.description || '';
  activeMembers = data.members;
  activeTasks = data.tasks;
  renderMembers();
  renderBoard();
  if (socket) socket.emit('project:join', projectId);
}

async function loadProjects() {
  const data = await api('/api/projects');
  projects = data.projects;
  renderProjectList();
  if (projects.length > 0 && !activeProjectId) {
    await selectProject(projects[0].id);
  }
}

async function loadNotifications() {
  const { notifications } = await api('/api/notifications');
  const unread = notifications.filter((n) => !n.is_read).length;
  const badge = document.getElementById('notif-count');
  badge.style.display = unread > 0 ? 'grid' : 'none';
  badge.textContent = String(unread);
  const list = document.getElementById('notif-list');
  list.innerHTML = notifications.length
    ? notifications
        .map(
          (n) => `<div class="notif-item ${n.is_read ? '' : 'unread'}">${esc(n.message)}<div style="font-size:0.74rem; color:var(--muted); margin-top:2px;">${esc(n.created_at)}</div></div>`
        )
        .join('')
    : '<div class="notif-item" style="color:var(--muted);">No notifications yet.</div>';
}

function initSocket() {
  socket = io({ auth: { token } });
  const live = document.getElementById('live-status');
  socket.on('connect', () => {
    live.innerHTML = '<span class="live-dot"></span>Live Sync';
    if (activeProjectId) socket.emit('project:join', activeProjectId);
  });
  socket.on('disconnect', () => {
    live.textContent = 'Offline';
  });
  socket.on('task:created', (task) => {
    if (task.project_id === activeProjectId && !activeTasks.some((t) => t.id === task.id)) {
      activeTasks.unshift(task);
      renderBoard();
    }
  });
  socket.on('task:updated', (task) => {
    if (task.project_id === activeProjectId) {
      const idx = activeTasks.findIndex((t) => t.id === task.id);
      if (idx >= 0) activeTasks[idx] = task;
      else activeTasks.unshift(task);
      renderBoard();
    }
  });
  socket.on('task:deleted', ({ id }) => {
    activeTasks = activeTasks.filter((t) => t.id !== id);
    renderBoard();
  });
  socket.on('comment:created', ({ taskId, comment }) => {
    const t = activeTasks.find((x) => x.id === taskId);
    if (t) {
      t.comments_count = Number(t.comments_count || 0) + 1;
      renderBoard();
    }
    if (openTaskId === taskId) {
      const box = document.getElementById('detail-comments');
      if (box) {
        if (box.textContent.includes('No comments yet.')) box.innerHTML = '';
        box.insertAdjacentHTML(
          'beforeend',
          `<div class="comment-item">${avatar(comment.user_name, comment.user_color)}<div><div style="font-size:0.84rem;"><strong>${esc(comment.user_name)}</strong></div><div style="font-size:0.88rem;">${esc(comment.content)}</div></div></div>`
        );
      }
    }
  });
  socket.on('project:updated', () => {
    if (activeProjectId) selectProject(activeProjectId);
  });
  socket.on('notification:new', (notif) => {
    toast(notif.message, 'success');
    loadNotifications();
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  document.getElementById('current-user-box').innerHTML = `${avatar(user.name, user.avatarColor)}<div><div style="font-weight:700; color:#fff;">${esc(user.name)}</div><div style="font-size:0.74rem; color:#94a3b8;">${esc(user.email)}</div></div>`;
  document.getElementById('logout-btn').addEventListener('click', () => {
    localStorage.removeItem('tf_token');
    localStorage.removeItem('tf_user');
    window.location.href = 'auth.html';
  });

  document.querySelectorAll('[data-close]').forEach((btn) =>
    btn.addEventListener('click', () => closeModal(btn.dataset.close))
  );
  document.getElementById('new-project-btn').addEventListener('click', () => openModal('project-modal'));
  document.getElementById('invite-btn').addEventListener('click', () => openModal('invite-modal'));
  document.getElementById('new-task-btn').addEventListener('click', () => openModal('task-modal'));

  const notifDrawer = document.getElementById('notif-drawer');
  document.getElementById('notif-toggle-btn').addEventListener('click', () => {
    notifDrawer.classList.toggle('open');
  });
  document.getElementById('read-all-btn').addEventListener('click', async () => {
    await api('/api/notifications/read-all', { method: 'POST' });
    loadNotifications();
  });

  document.getElementById('project-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const { project } = await api('/api/projects', {
        method: 'POST',
        body: JSON.stringify({
          name: document.getElementById('proj-name').value.trim(),
          description: document.getElementById('proj-desc').value.trim(),
          accent: document.getElementById('proj-accent').value
        })
      });
      closeModal('project-modal');
      e.target.reset();
      await loadProjects();
      await selectProject(project.id);
      toast('Project created!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  document.getElementById('invite-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/projects/${activeProjectId}/members`, {
        method: 'POST',
        body: JSON.stringify({ email: document.getElementById('invite-email').value.trim() })
      });
      closeModal('invite-modal');
      e.target.reset();
      await selectProject(activeProjectId);
      toast('Member added!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  document.getElementById('task-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api(`/api/projects/${activeProjectId}/tasks`, {
        method: 'POST',
        body: JSON.stringify({
          title: document.getElementById('t-title').value.trim(),
          description: document.getElementById('t-desc').value.trim(),
          status: document.getElementById('t-status').value,
          priority: document.getElementById('t-priority').value,
          assigneeId: document.getElementById('t-assignee').value || null,
          dueDate: document.getElementById('t-due').value || null
        })
      });
      closeModal('task-modal');
      e.target.reset();
      toast('Task created!', 'success');
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  initSocket();
  await Promise.all([loadProjects(), loadNotifications()]);
});
