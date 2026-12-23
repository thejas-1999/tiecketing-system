# Ticketing System — Project Progress

*A project at myG Institute of Technology (MIT). App name: **MIT Office Tasks** (set in `client/src/lib/credits.ts`).*

> Read this file first in any new session. Update it after each step.
> Last updated: 2026-12-22

## What we are building
An office task-ticketing web app that runs on the **local network** (no cloud, completely free).

**Roles**
- **Admin** (one, the owner): manages everything — adds managers and employees, sees all tasks and attendance.
- **Manager**: adds employees to their team, creates and assigns tasks with a deadline date + time.
- **Employee**: sees only their own tasks and changes status: Pending → In Progress → Completed.

**Key features**
- Login / logout time tracking (attendance), with auto-logout if the browser is closed
- Task deadlines; when a deadline passes and the task is not completed:
  alert to the manager + admin, and a red "Deadline passed" badge for the employee

## Decisions (already agreed — don't change without asking)
- Stack: **Node + Express + Prisma + MySQL**, React + Vite + TypeScript + Tailwind (frontend)
- **No .NET, no MongoDB, no cloud** — local MySQL on one office PC, everyone opens it in a browser on the same Wi-Fi/LAN
- Plain JavaScript (CommonJS) on the backend
- Times stored in UTC, shown in IST on the frontend
- Learning mode: build **one file at a time**, explain each file, test before moving on

## Environment
- Project folder: `D:\ticketing` (backend in `D:\ticketing\server`)
- MySQL Server 8.0.46 + Workbench, service `MySQL80`, port 3306, database `ticketing`
- Node v25.8.1 (use LTS on the office server PC later)
- Admin login (dev only): `admin@company.local` / `ChangeMe@123` — change before real use
- API testing: REST Client extension, requests in `server/test.http`
- Automated tests: `cd server` → `npm run test:api` (server must be running). 278 checks in `server/tests/`, test users end in `@test.local` and are deleted afterwards. **Run after every change.**
- Run API: `cd server` → `npm run dev` → http://localhost:5000/api/health
- Run frontend: `cd client` → `npm run dev` → http://localhost:5173 (if 5173 is busy — e.g. another project — Vite picks 5174 and prints it)
- Frontend tests: `cd client` → `npm test` (no server needed, API is faked)

## Database (4 tables, in `server/prisma/schema.prisma`)
- `users` — name, email, password_hash, role (admin/manager/employee), position, is_active, reports_to, created_by
- `sessions` — user_id, login_at, logout_at, last_seen_at, logout_type (manual/auto)
- `tasks` — title, description, priority, status, deadline, assigned_to, assigned_by, started_at, completed_at, overdue_notified
- `notifications` — recipient_id, task_id, type, message (up to 500 chars), is_read
- Migrations: `init`, `notification_types_and_longer_messages` (added task_updated, task_unassigned)

## Modules & status
Build order: 7 → 1 → 2 → 3 → 5 → 4 → 6

| # | Module | Status |
|---|---|---|
| 7 | System setup (MySQL, Express, Prisma schema, admin seed, health check) | ✅ Done |
| 1 | Authentication | ✅ Done |
| 2 | User Management (admin adds managers/employees, positions, teams) | ✅ Done |
| 3 | Task Management (assign, deadline, status changes) | ✅ Done |
| 5 | Notifications & Deadline Alerts (overdue cron, bell, badges) | ✅ Done |
| 4 | Attendance (login/logout report, online status, hours) | ✅ Done |
| 6 | Dashboard & Reports | ✅ Done |
| — | Frontend (React) | ✅ Done — F1–F6 (office-ready) |

### Module 1 — Authentication (detail) ✅
- [x] `src/lib/asyncHandler.js` — catches errors in async routes
- [x] `src/lib/httpError.js` — errors with a status code
- [x] `src/controllers/authController.js` → `login` (tested: 200 with token, 401 on wrong password, session row saved)
- [x] `src/routes/auth.js` + mounted in `server.js` as `/api/auth`
- [x] `src/middleware/auth.js` — verifies JWT, checks user active + session not logged out
- [x] `logout` and `me` — tested: me 200 → logout 200 → me 401 "Session ended"; `logout_at` filled, `logout_type = manual`
- [x] `heartbeat` — `POST /api/auth/heartbeat` updates `last_seen_at` (tested)
- [x] `src/middleware/requireRole.js` — `requireRole('admin','manager')` after `auth`; 403 if role not allowed (tested)
- [x] `src/jobs/sessionCloser.js` — every minute + once at startup; closes sessions with no heartbeat for
      `SESSION_TIMEOUT_MINUTES` (default 10). Sets `logout_at = last_seen_at`, `logout_type = auto` (tested)
- [x] `change-password` — `POST /api/auth/change-password` `{ currentPassword, newPassword }`, min 8 chars (tested)

**Auth API summary**
| Method | Path | Auth | Notes |
|---|---|---|---|
| POST | `/api/auth/login` | public | `{ email, password }` → `{ token, user }` |
| POST | `/api/auth/logout` | token | ends session (manual) |
| GET | `/api/auth/me` | token | current user |
| POST | `/api/auth/heartbeat` | token | frontend calls every 60 s |
| POST | `/api/auth/change-password` | token | `{ currentPassword, newPassword }` |

**Frontend must (later):** send `Authorization: Bearer <token>` on every request; call heartbeat every 60 s
while logged in; on any 401 → clear token and go to the login page.

### Module 2 — User Management (detail) ✅
- [x] `src/controllers/userController.js` — list, getOne, create, update, resetPassword
- [x] `src/routes/users.js` — all routes need `auth` + `requireRole('admin','manager')`; mounted as `/api/users`
- [x] `server.js` error handler — duplicate unique value (Prisma P2002) → 409; 500 errors no longer leak internal messages
- [x] Tested with 36 automated checks (all pass), requests U1–U13 in `test.http`

**Rules**
- Admin: creates managers + employees, sees/edits everyone, moves employees between teams, deactivates, resets passwords
- Manager: creates employees only (always into own team), sees/edits only own team (name, position, isActive), resets their passwords
- Employee: no access to `/api/users` (403)
- Only one admin: nobody can be created as / changed to admin; admin's own role + active status are locked
- Users are never deleted — deactivate instead (keeps task + attendance history). Deactivating ends their open sessions at once
- A manager with team members can't be deactivated or demoted → move the team first
- Employee can only report to an **active manager**; promoting to manager clears reportsTo
- Users outside what you may see → 404 (not 403), so managers can't discover other users

**Users API**
| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/users` | admin, manager | filters: `?role= ?active=true\|false ?search= ?managerId=` (managerId admin only) |
| GET | `/api/users/:id` | admin, manager | manager: self + own team |
| POST | `/api/users` | admin, manager | `{ name, email, password, position?, role?, reportsToId? }` → 201 |
| PATCH | `/api/users/:id` | admin, manager | admin: name, email, position, role, reportsToId, isActive · manager: name, position, isActive |
| POST | `/api/users/:id/reset-password` | admin, manager | `{ newPassword }` (not for yourself → use change-password) |

### Module 3 — Task Management (detail) ✅
- [x] `src/controllers/taskController.js` — list, getOne, create, update, updateStatus, remove
- [x] `src/routes/tasks.js` — all need `auth`; create/edit/delete also `requireRole('admin','manager')`; mounted as `/api/tasks`
- [x] Tested with 50 automated checks (all pass), requests T1–T12 in `test.http`

**Rules**
- Assign: admin → any active manager/employee (not admin); manager → active employees of own team only; employee → can't create
- See: admin all · manager = tasks they created + tasks assigned to them + all tasks of their team · employee = own only (others → 404)
- Status: assignee moves ONE step forward only (pending → in_progress → completed); assigner/admin may set any status (reopen)
- `started_at` / `completed_at` set automatically (cleared when reopened to pending)
- Edit/delete: admin any task; manager only tasks they created. Status is changed only via `/status`
- Deadline: must include a timezone (`...+05:30` or `...Z`) and be in the future; changing it resets `overdue_notified`
- Every task in a response has `isOverdue` (deadline passed and not completed) → red badge in the frontend
- Tasks are hard-deleted (their notifications go too). Users with tasks are never deleted (only deactivated)

**Tasks API**
| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/tasks` | all | filters: `?status= ?priority= ?assignedToId= ?overdue=true ?search=`; sorted by deadline |
| GET | `/api/tasks/:id` | all | only if visible |
| POST | `/api/tasks` | admin, manager | `{ title, description?, priority?, deadline, assignedToId }` → 201 |
| PATCH | `/api/tasks/:id` | admin, assigner | title, description, priority, deadline, assignedToId |
| PATCH | `/api/tasks/:id/status` | all (rules above) | `{ status }` |
| DELETE | `/api/tasks/:id` | admin, assigner | |

Deactivating a user with open tasks → see "Deactivation warning + reassigning tasks" below.

### Module 5 — Notifications & Deadline Alerts (detail) ✅
- [x] `src/lib/notify.js` — `notify(recipientIds, { type, message, taskId }, tx)` (dedupes ids) + `formatIST(date)`
- [x] `taskController.js` — notifications saved in the SAME transaction as the task change
- [x] `src/jobs/overdueChecker.js` — every minute + at startup; claims each task with `overdue_notified` so it alerts only once
- [x] `src/controllers/notificationController.js` + `src/routes/notifications.js` — mounted as `/api/notifications`
- [x] Tested: 27 automated checks + Module 3 re-run (50) all pass; live cron verified; requests N1–N5 in `test.http`

**Who gets what**
| Event | Type | Recipient |
|---|---|---|
| Task created | task_assigned | assignee |
| Task reassigned | task_assigned | new assignee |
| Task completed | task_completed | assigner (unless they completed it themselves) |
| Deadline passed, not completed | task_overdue | assigner + assignee's manager + admin (deduped, never the assignee) |
- Employee sees overdue via the red badge (`isOverdue` on tasks), not a notification
- Changing a deadline resets `overdue_notified` → alerts again if the new deadline also passes
- Message text has dates in IST, e.g. "due 31 Dec 2026, 6:00 pm"

**Notifications API** (all roles, own notifications only)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/notifications` | newest first, with task info; `?unread=true ?limit=` (default 50, max 100); returns `unreadCount` |
| GET | `/api/notifications/unread-count` | for the bell, poll every 60 s |
| PATCH | `/api/notifications/:id/read` | someone else's → 404 |
| PATCH | `/api/notifications/read-all` | |

### Module 4 — Attendance (detail) ✅
- [x] `src/lib/istTime.js` — IST calendar-day helpers (IST = UTC+5:30, no daylight saving)
- [x] `src/controllers/attendanceController.js` + `src/routes/attendance.js` — mounted as `/api/attendance`
- [x] `sessionCloser.js` exports `TIMEOUT_MINUTES` so the report uses the same "browser closed" rule
- [x] Tested: 20 checks (`tests/attendance.test.js`), requests A1–A5 in `test.http`

**How hours are counted**
- Overlapping sessions (two tabs/PCs) are MERGED — 09–13 + 12–18 = 9 h, not 10
- Days are IST midnight→midnight; a 22:00→02:00 session counts 2 h on each day
- Open session: counts up to now if heartbeats are coming, otherwise only up to the last heartbeat
- Still online today → `lastLogout: null`. Days with no attendance are left out (frontend can show them as absent)
- Deactivated users are hidden from the report unless they have attendance in the range

**Attendance API** (admin: everyone · manager: self + team · employee: self)
| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `/api/attendance/online` | admin, manager | online now, `onlineSince`, `lastActiveAt`; online people first |
| GET | `/api/attendance/summary` | all | `?from= ?to= ?userId=` → per user: online, daysPresent, totalMinutes, days[] |
| GET | `/api/attendance/sessions` | all | raw sessions with `durationMinutes`, `online`, `logoutType` (max 500) |

### Deactivation warning + reassigning tasks ✅ (added with Module 4)
- [x] `src/lib/assignable.js` — shared "who can receive a task" rule (used by tasks + users)
- [x] `httpError(status, message, details)` — details are added to the JSON response (used for the 409 below)
- [x] Tested: 30 checks (`tests/deactivation.test.js`), requests D1–D5 in `test.http`

**Rules**
- Deactivating someone with unfinished tasks → **409 `OPEN_TASKS`** with the task list. Must resend with ONE of:
  `reassignTasksTo: <userId>` (move all open tasks, then deactivate — one transaction) or `keepTasks: true`
- `GET /api/users/:id/deactivation-check` → `canDeactivate`, `blockers`, `openTasks`, `warning`, `reassignOptions` (same team first) — for the frontend warning dialog
- `POST /api/users/:id/reassign-tasks` `{ toUserId, taskIds? }` → move open tasks any time (leave, or leftovers of a deactivated user)
- Completed tasks are never moved. Each moved task keeps its original assigner. New assignee gets a "reassigned" notification per task
- Manager may move a team member's open tasks (even admin-assigned ones) to another member of the SAME team; across teams = admin only

### Module 6 — Dashboard & Reports (detail) ✅
- [x] Shared libs (refactor, no behaviour change — verified by the full suite):
  `lib/visibility.js` (who sees which tasks/people), `lib/dateRange.js` (?from/?to parsing),
  `lib/attendanceCalc.js` (session → worked time maths), `lib/csv.js` (Excel CSV), `istTime` + startOfWeek/startOfMonth/formatISTDateTime
- [x] `controllers/dashboardController.js` + `routes/dashboard.js` → `/api/dashboard`
- [x] `controllers/reportController.js` + `routes/reports.js` → `/api/reports`
- [x] `?format=csv` on reports + attendance summary/sessions
- [x] Tested: `tests/dashboard.test.js` (35 checks), requests R1–R9 in `test.http`

**Dashboard** (`GET /api/dashboard`, one call, adapts to role)
- Everyone: `tasks` {total, pending, inProgress, completed, overdue, dueToday, dueThisWeek, completedToday, completedThisWeek},
  `upcoming` (next 5 deadlines), `overdueTasks` (5 most overdue), `unreadNotifications`, `myAttendance` {todayMinutes, weekMinutes, daysPresentThisWeek}
- Admin also: `people` {managers, employees, deactivated, onlineNow} + `workload` · Manager also: `people` {teamSize, onlineNow} + `workload`
- `workload` = per person {open, inProgress, overdue, completedThisWeek, online}, sorted overdue first, then most open
- Weeks start Monday; days are IST

**Reports** (admin: everyone · manager: self + team · employee: self; default range = this month, max 366 days)
| Method | Path | Notes |
|---|---|---|
| GET | `/api/reports/tasks` | per person: assigned (created in range), completed (in range), on time / late, onTimeRate % (null if none), avgCompletionHours, openNow, overdueNow + `totals` |
| GET | `/api/reports/task-list` | tasks DUE in range with `result`: on_time / late / overdue / open; `?userId= ?status=` |
| GET | `/api/attendance/summary?format=csv` | one row per person per day |
| GET | `/api/attendance/sessions?format=csv` | raw logins |
- CSV: UTF-8 with BOM (Excel shows ₹ / accents), dates as `YYYY-MM-DD HH:mm` IST, cells starting with = + - @ get a leading ' (formula-injection safe)

### Edge cases & hardening ✅ (after Module 4)
- [x] Login: 10 failed attempts per email+computer in 15 min → 429 (`src/middleware/loginLimiter.js`); unknown email takes as long as a wrong password
- [x] Change password → other sessions logged out; admin reset → user logged out everywhere; passwords max 72 bytes (bcrypt limit)
- [x] `src/lib/validate.js` — shared length limits: name/position 100, email/title 191, description 5000
- [x] Broken JSON → 400, body > 100 kb → 413, too-long DB value (P2000) → 400; deadline max 5 years ahead
- [x] **Bug fixed:** long task title made the notification message too long → task create failed (500). Message column now 500 chars + safe truncation
- [x] Status change is conditional (`updateMany where status = old`) → two changes at once: one wins, the other gets 409 "refresh"
- [x] New notifications: `task_updated` (deadline/title/priority/description changed, or status changed by assigner/admin e.g. reopened) and `task_unassigned` (task moved away or deleted). Same value saved again → nothing sent
- [x] `notify()` skips deactivated users. Completed task whose assigner is deactivated → employee's manager + admin instead
- [x] Overdue alert for a deactivated employee's task says "deactivated, please reassign"
- [x] A demoted manager can no longer manage tasks they created (`canManage` needs role manager/admin)
- [x] `src/jobs/cleanup.js` — daily 03:00 IST: delete READ notifications older than 90 days (unread kept, sessions never deleted)
- [x] `server.js`: refuses to start without JWT_SECRET (warns if weak), clean shutdown on Ctrl+C, `x-powered-by` off
- [x] Tested: `tests/edge-cases.test.js` (30 checks) — full suite 193/193 pass
- Decided (intentional): when an employee moves to another team, their open tasks still belong to the manager who assigned them; the new manager sees them; admin/old manager can reassign

**Before real use (office server PC):** set a long random `JWT_SECRET` in `.env` (the startup warning shows how) and change the admin password.

## Frontend (`D:\ticketing\client`)
React 19 + Vite 8 + TypeScript 7 + Tailwind 4 + React Router 8. Tests: Vitest 5 + React Testing Library (jsdom).

| Stage | What | Status |
|---|---|---|
| F1 | Setup, login, layout (responsive), auth/heartbeat, dashboard | ✅ Done |
| F2 | Tasks: list, filters, create/edit, status buttons, overdue badge | ✅ Done |
| F3 | Notification bell | ✅ Done |
| F4 | Users (incl. deactivation warning dialog + reassign) + "No tasks" view + idle alerts | ✅ Done |
| F5 | Attendance + reports with Excel (CSV) download | ✅ Done |
| F6 | Office deployment: Express serves `client/dist` on :5000 | ✅ Done |

### F1 detail ✅
- [x] `vite.config.ts` — Tailwind plugin + dev proxy `/api` → :5000 (relative URLs everywhere, no CORS)
- [x] `src/types.ts` — API data shapes · `src/lib/api.ts` — fetch wrapper (token, ApiError with details, 401 → session-ended event)
- [x] `src/lib/format.ts` — IST display, minutes → "7h 45m", datetime-local ↔ `+05:30` · `src/lib/styles.ts` — cx + badge tones
- [x] `src/lib/useApi.ts` — load data (loading/error/reload, optional auto-refresh; ignores out-of-date responses)
- [x] `src/auth/useAuth.ts` (context + hook) · `src/auth/AuthContext.tsx` (provider: restore via /auth/me, heartbeat every 60 s, logout)
- [x] `src/components/ui.tsx` — Button, Field, Card, Badge, StatCard, Alert, Spinner, PageLoader, EmptyState, PageHeader · `icons.tsx`
- [x] `src/components/Layout.tsx` — sidebar on desktop (lg+), slide-out menu on phones, menu items by role
- [x] `src/pages/LoginPage.tsx`, `DashboardPage.tsx` (auto-refresh every minute), `ComingSoonPage.tsx` (placeholders)
- [x] `src/App.tsx` — routes + `RequireAuth` (login required; /users only admin + manager)
- [x] Tests: 32 (format, api client, login/session/heartbeat/logout, dashboard, layout/menu by role) — `npm test`
- [x] Checked in a real browser against the real API: desktop + 390 px phone (menu drawer), no console errors

### F2 detail ✅
- [x] `src/lib/taskRules.ts` — who may create / manage / step a task (mirror of the server rules, decides which buttons show)
- [x] `src/components/Modal.tsx` — dialog (Esc / ✕ / backdrop closes; bottom sheet on phones) + `ConfirmDialog`
- [x] `src/lib/toast.ts` + `src/components/ToastProvider.tsx` — pop-up messages after actions
- [x] `ui.tsx` — added `SelectField`, `TextAreaField`
- [x] `src/pages/tasks/TasksPage.tsx` — tabs (All / Pending / In Progress / Completed / Overdue), search (waits 300 ms), priority + assignee filters, all kept in the URL; table on md+, cards on phones
- [x] `TaskDetailModal.tsx` — full details, on time / late, Start / Mark complete for the assignee, any-status dropdown + Edit/Delete for the assigner/admin
- [x] `TaskFormModal.tsx` — create/edit with field checks; deadline in IST; **edit sends only changed fields** (so an overdue task's title can be fixed without re-sending the past deadline)
- [x] `useTaskActions.ts` — status change + delete with toasts; on 409/404 reloads the list
- [x] Tests: +24 (rules 5, Tasks page 19) → 56 frontend tests
- [x] Checked in a real browser against the real API (create as manager; mark complete as employee on a phone-width screen; recorded as "late"), demo data removed afterwards

### F3 detail ✅
- [x] `src/lib/useUnreadCount.ts` — bell number, checks every 30 s **only while the tab is visible**, refreshes when you come back
- [x] `src/components/NotificationBell.tsx` — badge (99+), panel with latest 20 (icon + colour per type, unread highlighted, "5 minutes ago"), click → mark read + open task, Mark all read (undone if the server fails), Esc / outside click closes, full-width on phones
- [x] Top bar now shows on every screen size (bell on the right)
- [x] Tasks page: open task is in the URL (`/tasks?task=12`) — fetched separately if not in the current list; a task you can't see any more → "no longer available" message
- [x] `task_unassigned` notifications don't link (the task is someone else's now)
- [x] Tests: +15 (bell 11, task links 4) → 71 frontend tests
- [x] Checked in a real browser with real server-made notifications (desktop + phone width), demo data removed

### F4 detail ✅
- [x] `src/lib/userRules.ts` — who may edit / reset / move tasks / (de)activate whom; email + password checks (8+ chars, ≤72 bytes); strong password generator (no look-alike characters)
- [x] `src/pages/users/UsersPage.tsx` — tabs Active / No tasks / Deactivated / All, search, role + team filters (admin), all in the URL; table on md+, cards on phones
- [x] `UserDetailModal.tsx` — details + unfinished/overdue task count, only the allowed actions
- [x] `UserFormModal.tsx` — add/edit; admin: role + "reports to"; manager: name + job title only; edit sends only changes
- [x] `DeactivateModal.tsx` — uses `/deactivation-check`: blockers explained; open tasks listed with "move to …" (default) or "keep"; 409 OPEN_TASKS (task arrived meanwhile) → list refreshed, asked again
- [x] `MoveTasksModal.tsx` (tick tasks, choose person) · `ResetPasswordModal.tsx` (Show / Generate) · Reactivate confirm
- [x] Dialogs focus form fields only (never a button — Enter can't deactivate/delete by accident)

### "No tasks" view + idle alerts ✅ (user request)
- [x] **API** `GET /api/users/availability` (`?free=true`, admin: `?role=`, `?managerId=`) — admin: active managers + employees · manager: own employees · employee: 403
  - free = no unfinished tasks · **free since** = later of last completed task / account created · **online while free** = logged-in time since then (attendance maths, max 92 days) · last finished task
  - shared logic in `src/lib/availability.js`
- [x] **Job** `src/jobs/idleChecker.js` (every 5 min): employee is free, **logged in right now**, and 2 h+ logged in since becoming free → notification `employee_idle` to their manager (no/inactive manager → admin); repeats every hour while it lasts; stops when they get a task / log out. `users.idle_alerted_at` + claim pattern → never duplicated.
  - settings: `IDLE_ALERT_AFTER_MINUTES=120`, `IDLE_ALERT_REPEAT_MINUTES=60` (.env)
  - migration `employee_idle_alerts` (enum value + column)
- [x] **Frontend** Users → "No tasks" tab (free for, logged in meanwhile, online now, last task, **Give a task** → `/tasks?new=1&assignTo=ID` opens the form with them chosen); bell shows the alert (amber clock) → opens the No tasks tab
- [x] Tests: API +16 (availability), job +11 (idle alerts) → **255** backend checks · frontend +30 (rules 8, Users 26, Modal 3, bell 1…) → **109** frontend tests
- [x] Checked in a real browser (deactivate with task move; No tasks list; Give a task) — demo data removed afterwards

### F5 detail ✅
- [x] `src/lib/dates.ts` — IST calendar days, Monday weeks, quick ranges · `src/lib/download.ts` + `DownloadButton` (CSV with the login token, server's file name)
- [x] `components/DateRangeBar.tsx` — Today / This week / This month / Last 30 days + From/To; too-long or reversed ranges explained, not sent
- [x] `pages/AttendancePage.tsx` — Online now (admin/manager), people present / total / average, per-person rows → day list (first login, last logout, bar), employee = own page; downloads: Daily report, Login sessions
- [x] `pages/ReportsPage.tsx` — totals (assigned, completed on time/late, on-time %, avg time to finish, overdue now), By person (click = narrow to them), tasks due with result tabs; downloads: Performance, Task list
- [x] Placeholder page removed — every menu item is a real page

### F6 detail ✅ (office deployment)
- [x] `server/src/lib/webApp.js` — serves `client/dist`: any non-/api page → index.html (links + refresh work), hashed assets cached 1 year, index.html never cached
- [x] Security headers on every response (CSP self-only, no framing, nosniff, same-origin referrer)
- [x] Start-up prints this PC's real network addresses · production (`NODE_ENV=production`) **refuses the example JWT_SECRET**
- [x] `start-office.bat` (checks .env + build, runs in production) · `update-office.bat` (install, migrate deploy, generate, build website) · scripts `build:client`, `db:deploy`
- [x] README: office setup, firewall rule, auto-start with Task Scheduler, updating, backups
- [x] **Change your own password** (key icon next to your name) — needed to change the admin's dev password
- [x] Dialogs render at the end of <body> (portal) so nothing can clip them
- [x] Credit line "A project at myG Institute of Technology (MIT)" on the login page, the menu and the README
- [x] Admin edits own name / job title / **email** (role stays locked); menu updates at once (`refreshUser`)
- [x] Tests: backend +11 (`webapp.test.js`) +12 (`admin-self.test.js`) → **278** checks · frontend → **130** tests

**Design system:** slate + indigo accent, white cards with soft ring, rose = overdue/danger, amber = due soon, emerald = done, sky = in progress.
Responsive rules: stat tiles 2 → 4 columns, tables become stacked cards below `md`, sidebar becomes a drawer below `lg`.

## Lessons / gotchas so far
- `require('../...')` paths are relative to the file they're written in. `server.js` is in `src/`, so use `./lib/...` there, not `../lib/...`
- Thunder Client now needs an account — use the REST Client extension instead
- Avoid `@ # : / ? %` in the MySQL password (it goes inside DATABASE_URL)
- Auto-logout sets logout time to the **last heartbeat**, not when the job ran — keeps attendance hours honest
- A user can have more than one open session (two tabs/PCs) — each is closed separately. Keep in mind for the attendance report (Module 4)
- In REST Client, "7. Logout" kills {{token}} — run "1. Login" again before testing later requests
- Deadlines sent without a timezone are rejected on purpose: "18:00" alone could mean IST or UTC
- Background jobs use a "claim" (updateMany ... where overdueNotified=false) so two runs at once can never alert twice
- Attendance must merge overlapping sessions, or people with two tabs open get double hours
- Windows: `prisma generate` fails with EPERM while the server runs (engine DLL is locked) → stop the server (Ctrl+C), run `npx prisma generate`, start again
- Some source files use CRLF line endings — scripted find/replace must handle \r\n (or use the editor)
- fetch().text() silently strips a UTF-8 BOM — check raw bytes when testing CSV downloads
- Login token is in localStorage (multiple tabs work); closing the browser stops heartbeats → server auto-logs out after 10 min
- `npm run dev` watches only `src/` — editing a test file used to restart the server in the middle of a test run
- Frontend lint: `npx oxlint src` — keep non-component exports (constants, hooks) out of component files so hot reload works
- Drive C: was almost full (0.26 GB free) on 2026-12-22 — temp files go there; a full C: can make commands and tests fail
- `X-Frame-Options: DENY` means the app on :5000 can't be shown inside an iframe (use the Vite dev server for phone-width checks)

## Handover & guides (2026-12-22) ✅
- [x] `HANDOVER.md` — client installation guide + checklist · `make-handover.bat` (clean zip, no secrets) · `backup-db.bat` (daily mysqldump, keeps 30 days)
- [x] `docs/MIT-Office-Tasks-User-Guide.pdf` (19 pages, 21 real screenshots: employees + managers) · `docs/MIT-Office-Tasks-Installation-Guide.pdf` (11 pages)
  - sources: `docs/guide/*.html` + `style.css` + `img/`; regenerate with the scripts in `D:\ticketing-guide-tools` (demo.js seed → shoot.js → pdf.js → demo.js clean)
- [x] `npm run admin:reset-password` (server) — recovery when the admin forgets their password (uses ADMIN_EMAIL / ADMIN_PASSWORD from .env)
- [x] Sidebar: full names no longer cut off next to the key + logout icons

## Cloud deployment (2026-12-22)
- Live at https://mit-office-tasks.onrender.com: the full app (no demo mode), Render free web service + TiDB Cloud Starter (Singapore, $0 spending limit).
- Files: `render.yaml` (blueprint), `start:cloud` script (migrate deploy → seed admin → start), `TRUST_PROXY`, `DEPLOY.md` guide.
- Every push to main auto-redeploys. The office LAN version is unchanged and separate.
- Still to do (user): change the admin password after the first login, then add sample managers, employees and tasks for showcasing.

## Changes requested 2026-12-23
- **Attendance removed**: page, API (/api/attendance), CSV exports and dashboard hours are gone. Login sessions stay (logout, "online now", idle alerts); finished sessions older than 30 days are deleted nightly.
- **Admin approval**: employees a manager adds are saved as waiting (isApproved=false, can't log in). Admin approves/declines (POST /users/:id/approve | /reject), managers are notified. People page has a "Waiting for approval" tab + banner; dashboard shows the count.
- **Passing tasks on**: POST /tasks/:id/delegate. A manager passes a task they were given (e.g. by the admin) to a team member, moves it or takes it back. Task.delegatedById; the admin stays the assigner; admin + manager are told on completion.
- Migration 20261223090000_approval_and_delegation. Tests: backend 305 checks (new approval + delegation suites), frontend 134.
- Pushed (e5f4ecb) and deployed to the live site. User Guide PDF regenerated (27 pages): attendance removed, new B8 (passing on tasks), approval in B6 and D2; screenshots retaken.
