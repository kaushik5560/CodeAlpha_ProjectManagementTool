# CodeAlpha_ProjectManagementTool — TaskFlow

A collaborative Trello/Asana-inspired Project Management Tool built for **CodeAlpha Full Stack Development Internship — Task 3** (including the **WebSockets real-time bonus**).

## Features
- **Group Projects:** Create multiple project boards and invite team members by email
- **Kanban Board & Drag-and-Drop:** Organize task cards across `Backlog`, `To Do`, `In Progress`, and `Done`
- **Task Management:** Priority badges (`low`, `medium`, `high`), assignees, due dates, descriptions, edit & delete
- **Task Comments:** Threaded team communication inside every task modal
- **Bonus — Real-Time WebSockets & Notifications:** Powered by **Socket.IO** — updates, moves, comments, and notifications sync live across connected clients

## Tech Stack
- **Frontend:** HTML, CSS, JavaScript
- **Backend:** Node.js, Express.js, Socket.IO
- **Database:** SQLite (`node:sqlite`) — tables for `users`, `projects`, `project_members`, `tasks`, `comments`, and `notifications`

## Getting Started
```bash
npm install
npm start
```
Open **http://localhost:3003** in your browser.

### Team Demo Accounts (Password: `demo123`)
- `demo@codealpha.tech` (Aarav Verma)
- `priya@codealpha.tech` (Priya Nair)
- `rohan@codealpha.tech` (Rohan Mehta)

Tip: Log in as **Aarav** in one browser window and **Priya** in an incognito window to see live WebSocket sync and real-time notifications!

## API Endpoints
| Method | Route | Description |
|--------|-------|-------------|
| POST | `/api/auth/register` | Create account |
| POST | `/api/auth/login` | Log in |
| GET / POST | `/api/projects` | List / create group projects |
| GET | `/api/projects/:id` | Get board, members, and tasks |
| POST | `/api/projects/:id/members` | Invite team member by email |
| POST | `/api/projects/:id/tasks` | Create task card |
| GET / PUT / DELETE | `/api/tasks/:id` | View / update / move / delete task |
| POST | `/api/tasks/:id/comments` | Add task comment |
| GET | `/api/notifications` | Fetch notifications |
| POST | `/api/notifications/read-all` | Mark all read |
