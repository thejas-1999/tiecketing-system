<div align="center">

# MIT Office Tasks

**A task ticketing system for a single office: assign work, track deadlines and see who's in, all on the office network.**

*A project at **myG Institute of Technology (MIT)**.*

![Node.js](https://img.shields.io/badge/Node.js-Express-339933?logo=nodedotjs&logoColor=white)
![MySQL](https://img.shields.io/badge/MySQL-8-4479A1?logo=mysql&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-6-2D3748?logo=prisma&logoColor=white)
![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-Vite-3178C6?logo=typescript&logoColor=white)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)

<img src="docs/guide/img/10-mgr-dashboard.png" alt="Manager dashboard" width="900">

</div>

---

## Contents

- [Why](#why)
- [Features](#features)
- [Screenshots](#screenshots)
- [Roles](#roles)
- [Tech stack](#tech-stack)
- [Quick start (development)](#quick-start-development)
- [Office installation](#office-installation)
- [Tests](#tests)
- [Project structure](#project-structure)
- [Configuration](#configuration)
- [Documentation](#documentation)

## Why

Small offices often track work on WhatsApp groups and spreadsheets: tasks get lost, deadlines pass quietly, and nobody knows who is free.
**MIT Office Tasks** gives every task an owner and a deadline, alerts the right people automatically, and keeps the admin in control of who joins each team.
It is free to run, needs no cloud, and the data never leaves the office: one PC runs it, and everyone else uses a browser.

## Features

| | |
|---|---|
| **Tasks** | Create, assign and track tasks with a priority and a deadline. Pending → In Progress → Completed, with filters, search and links straight to a task. |
| **One task, several people** | Tick any number of people (up to 50) when creating a task. Each gets their own copy with its own status, so reports stay correct per person; one edit can update everyone who hasn't finished. |
| **Overdue alerts** | A background job flags tasks past their deadline and notifies the assigner, the manager and the admin, once per task. |
| **Notifications** | A bell with an unread count for new, changed, reassigned, completed and overdue tasks. Click a notification to open the task. |
| **"No tasks" view** | Shows who is free, for how long, and how much of that time they were logged in, with one click to **Give a task**. |
| **Idle alerts** | If an employee is logged in for more than 2 hours with no task, their manager is alerted every hour. Only logged-in time counts. |
| **Levels of managers** | Managers can report to other managers, with any number of levels (e.g. Operations Head → Manager → Team Lead → Employee). Each sees and assigns to everyone below them, and an **Organisation** tab shows the tree. |
| **Your own role names** | The admin names the roles (System Head, Team Lead, Accountant…) and picks what each may do: *does tasks*, *leads a team*, or *leads a team and manages people*. Renaming or changing a role applies to everyone who has it. |
| **Passing tasks on** | A manager can pass a task they were given to anyone below them, move it, or take it back. The next manager can pass it on again; every step is shown, and the assigner stays informed. |
| **User management** | Add people, reset passwords and deactivate safely: a warning lists open tasks and offers to **move them to someone else** first. |
| **Admin approval** | Employees a manager adds wait for the admin's approval before they can log in. The admin approves or declines from the People page. |
| **Dashboards** | Separate views for admin, manager and employee: open, overdue, due today, completed, who's online and workload. |
| **Performance over time** | A daily, weekly, monthly or yearly chart of tasks on time, late, overdue and not due yet, compared with the period before. Click a column to see that period in the whole report. |
| **Reports** | On-time rate, average time to finish and per-person performance for any date range. |
| **Excel export** | CSV downloads (with a UTF-8 BOM, protected against formula injection) for performance and the task list. |
| **Responsive** | Tables on desktop, cards on phones. Works on any device on the office Wi-Fi. |
| **Secure by default** | bcrypt passwords, JWT sessions, login rate limiting, role checks on every API route, CSP and other security headers. Refuses to start in production with a weak secret. |
| **Office-ready** | One port serves both the website and the API. Includes start, update and backup scripts, plus a step-by-step installation guide. |

## Screenshots

> The screenshots show sample data.

<table>
  <tr>
    <td width="50%"><img src="docs/guide/img/01-login.png" alt="Login"><br><sub><b>Login</b></sub></td>
    <td width="50%"><img src="docs/guide/img/02-emp-dashboard.png" alt="Employee dashboard"><br><sub><b>Employee dashboard:</b> overdue banner, deadlines</sub></td>
  </tr>
  <tr>
    <td><img src="docs/guide/img/03-emp-tasks.png" alt="My tasks"><br><sub><b>My tasks:</b> Start → Mark complete, overdue in red</sub></td>
    <td><img src="docs/guide/img/11-mgr-tasks.png" alt="Team tasks"><br><sub><b>Team tasks</b> with filters by status, priority and person</sub></td>
  </tr>
  <tr>
    <td><img src="docs/guide/img/12-mgr-new-task.png" alt="New task"><br><sub><b>Giving a task:</b> deadline in IST, priority, one or more people</sub></td>
    <td><img src="docs/guide/img/14-mgr-bell.png" alt="Notifications"><br><sub><b>Notifications:</b> idle alert, deadline passed, completed</sub></td>
  </tr>
  <tr>
    <td><img src="docs/guide/img/16-mgr-free.png" alt="No tasks view"><br><sub><b>"No tasks":</b> who is free and for how long</sub></td>
    <td><img src="docs/guide/img/19-mgr-deactivate.png" alt="Deactivate warning"><br><sub><b>Safe deactivation:</b> move open tasks first</sub></td>
  </tr>
  <tr>
    <td><img src="docs/guide/img/22-mgr-pass-on.png" alt="Passing on a task"><br><sub><b>Passing tasks on:</b> a manager hands a task they were given to a team member</sub></td>
    <td><img src="docs/guide/img/39-adm-approve.png" alt="Approving a new employee"><br><sub><b>Admin approval:</b> people a manager adds wait for Approve / Decline</sub></td>
  </tr>
  <tr>
    <td><img src="docs/guide/img/40-adm-tree.png" alt="Organisation tree"><br><sub><b>Organisation:</b> managers under managers, any number of levels</sub></td>
    <td><img src="docs/guide/img/42-adm-roles.png" alt="Roles"><br><sub><b>Roles:</b> your own names, each with what it can do</sub></td>
  </tr>
  <tr>
    <td><img src="docs/guide/img/30-adm-dashboard.png" alt="Admin dashboard"><br><sub><b>Admin dashboard:</b> the whole office, with requests waiting for approval</sub></td>
    <td><img src="docs/guide/img/21-mgr-reports.png" alt="Reports"><br><sub><b>Reports:</b> performance over time, on-time rate, per person, CSV</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/guide/img/09-emp-phone.png" alt="Phone view" width="260"><br>
  <sub><b>On a phone</b></sub>
</p>

## Roles

The admin makes the role names in **Users → Roles**. Each role has one of three kinds of access:

| Access | What they can do | For example |
|---|---|---|
| **Does tasks** | Get tasks, start and complete them | Developer, Accountant |
| **Leads a team** | Also give tasks to the people below them and see their reports | Team Lead |
| **Leads a team and manages people** | Also add, edit and deactivate people, and reset passwords | System Head, Manager |

In the table below, *employee* means a role that does tasks and *manager* a role that leads a team.

| | Employee | Manager | Admin |
|---|:---:|:---:|:---:|
| See tasks | own | everyone below them + own | all |
| Start / complete own tasks | ✔ | ✔ | — |
| Create & assign tasks | — | to anyone below them | to anyone |
| Edit, reassign, reopen, delete | — | tasks they gave | any task |
| Pass on a task they were given | — | to anyone below them | — |
| Add people | — | own team, after admin approval * | everyone |
| Approve or decline people managers add | — | — | ✔ |
| Edit people, reset passwords, deactivate | — | everyone below them * | everyone |
| Give someone a role | — | roles that do tasks, for employees below them * | any role |
| Make, rename and delete roles; change emails and reporting lines | — | — | ✔ |
| Reports | own | own + everyone below them | everyone |
| "No tasks" view | — | everyone below them | managers & employees |
| Idle alerts | — | employees reporting directly to them | employees reporting directly to the admin |

\* Only with the access **Leads a team and manages people**.

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Node.js, Express 4, Prisma 6, MySQL 8, JWT (jsonwebtoken), bcryptjs, node-cron |
| Frontend | React 19, React Router, TypeScript, Vite, Tailwind CSS 4 |
| Tests | Vitest + Testing Library (frontend); API test suites against a running server (backend) |
| Lint | oxlint |

Times are stored in UTC and shown in **IST**.

## Quick start (development)

**Requirements:** Node.js LTS and MySQL 8.

```bash
# 1. Database (in MySQL Workbench or the mysql client)
CREATE DATABASE ticketing;

# 2. Backend
cd server
npm install
cp .env.example .env        # then edit DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, ADMIN_PASSWORD
npm run db:migrate          # create the tables
npm run db:seed             # create the admin account
npm run dev                 # http://localhost:5000/api/health

# 3. Frontend (second terminal)
cd client
npm install
npm run dev                 # open the address it prints (proxies /api to :5000)
```

Log in with the `ADMIN_EMAIL` / `ADMIN_PASSWORD` from `.env`, then change the password with the key icon next to your name.

## Office installation

One PC runs everything; the others open `http://<that-pc>:5000` in a browser.

```bat
update-office.bat     :: install packages, update database tables, build the website
start-office.bat      :: start in production mode on port 5000 (prints the LAN address)
backup-db.bat         :: daily MySQL backup, keeps 30 days
make-handover.bat     :: clean zip for a client, without secrets or node_modules
```

**Online (free cloud):** see **[DEPLOY.md](DEPLOY.md)**: Render + TiDB Cloud, deployed from this repo with `render.yaml`.

The full guide covers the firewall rule, start-up with Task Scheduler, backups, updates and troubleshooting:
**[HANDOVER.md](HANDOVER.md)**, also available as a PDF: [Installation Guide](docs/MIT-Office-Tasks-Installation-Guide.pdf).

## Tests

```bash
# Backend: 434 checks across 15 suites (the server must be running: npm run dev)
cd server && npm run test:api

# Frontend: 154 tests, no server needed
cd client && npm test
cd client && npx oxlint src && npm run build
```

The backend suites cover users, tasks, one task for several people, notifications, admin approval, passing tasks on, the manager hierarchy, custom roles, deactivation, edge cases (concurrency, limits, rate limiting), dashboards, reports, availability, idle alerts, the admin's own account and serving the website.
They create and delete their own `@test.local` users, so **don't run them on a live office database.**

## Project structure

```
ticketing/
├── server/                    Express API + serves the built website
│   ├── prisma/                schema.prisma, migrations, seed.js
│   ├── src/
│   │   ├── controllers/       auth, users, roles, tasks, notifications, dashboard, reports, availability
│   │   ├── routes/            one router per area, role checks
│   │   ├── jobs/              overdue checker, idle checker, session closer, cleanup (node-cron)
│   │   ├── lib/               hierarchy (who is below whom), job roles, visibility rules, login-time maths, CSV, IST dates, validation, web app serving
│   │   ├── middleware/        auth, requireRole, login rate limiter
│   │   └── server.js
│   ├── scripts/               reset-admin-password.js
│   └── tests/                 API test suites + run-all.js
├── client/                    React + Vite + TypeScript + Tailwind
│   └── src/
│       ├── pages/             Dashboard, tasks/, users/, Reports, Login
│       ├── components/        Layout, Modal, NotificationBell, DateRangeBar, ui kit, icons
│       ├── auth/              AuthContext (login, heartbeat, session end)
│       └── lib/               api client, rules, dates, formatting, downloads
├── docs/                      User Guide + Installation Guide (PDF), sources and screenshots
├── *.bat                      office start / update / backup / handover scripts
├── HANDOVER.md                client installation guide
└── PROGRESS.md                build log, decisions and lessons learned
```

## Configuration

`server/.env` (copy from `server/.env.example`):

| Variable | Default | Meaning |
|---|---|---|
| `DATABASE_URL` | — | `mysql://user:password@localhost:3306/ticketing` (avoid `@ # : / ? %` in the password) |
| `JWT_SECRET` | — | Long random string. **Production refuses the example value.** |
| `JWT_EXPIRES_IN` | `12h` | Login token lifetime |
| `PORT` | `5000` | Port for the website and the API |
| `SESSION_TIMEOUT_MINUTES` | `10` | Auto-logout after the browser closes |
| `IDLE_ALERT_AFTER_MINUTES` | `120` | Logged-in time without tasks before a manager is alerted |
| `IDLE_ALERT_REPEAT_MINUTES` | `60` | How often the alert repeats |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Dev server allowed by CORS |
| `ADMIN_NAME` / `ADMIN_EMAIL` / `ADMIN_PASSWORD` | — | First admin account (`npm run db:seed`); also used by `npm run admin:reset-password` |

Generate a secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

## Documentation

| Document | For |
|---|---|
| [User Guide (PDF)](docs/MIT-Office-Tasks-User-Guide.pdf) | Employees, managers and the admin: every screen, plus the admin's duties and responsibilities (32 pages, with screenshots) |
| [Installation Guide (PDF)](docs/MIT-Office-Tasks-Installation-Guide.pdf) | Installing on the office server PC, step by step |
| [HANDOVER.md](HANDOVER.md) | Handing the project over to a client, with a checklist |
| [DEPLOY.md](DEPLOY.md) | Putting it online for free (Render + TiDB Cloud) |
| [PROGRESS.md](PROGRESS.md) | Build log: modules, decisions, lessons learned |

---

<div align="center">
<sub>MIT Office Tasks · A project at myG Institute of Technology (MIT)</sub>
</div>
