# MIT Office Tasks — Ticketing System

*A project at **myG Institute of Technology (MIT)**.*

Admin / Manager / Employee task ticketing for one office, running only on the office network (no cloud, free).
Node + Express + Prisma + MySQL backend, React + Vite + TypeScript + Tailwind frontend. Times are stored in UTC and shown in IST.

What it does: tasks with deadlines and overdue alerts, a notification bell, user management (with a warning + task hand-over before deactivating someone), automatic attendance from login time, a "No tasks" view with hourly alerts to managers, dashboards, and reports with Excel (CSV) downloads.

---

**Installing at a client's office? Follow [HANDOVER.md](HANDOVER.md)** — full step-by-step guide, backups and a handover checklist.

## A. Office setup (the real thing — one PC runs it, everyone uses a browser)

**On the office PC (do once):**
1. Install **Node.js LTS** and **MySQL Community Server 8** (+ MySQL Workbench).
2. In MySQL Workbench run: `CREATE DATABASE ticketing;`
3. Copy `server\.env.example` to `server\.env` and fill it in:
   - `DATABASE_URL` — your MySQL user/password (avoid `@ # : / ? %` in the password).
   - `JWT_SECRET` — **a long random value**. Make one with:
     `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
     (In office mode the server refuses to start with the example value.)
   - `ADMIN_EMAIL`, `ADMIN_PASSWORD` — the first admin login.
4. Double-click **`update-office.bat`** — installs everything, sets up the database tables and builds the website.
5. Once only: `cd server` → `npm run db:seed` (creates the admin account).
6. Double-click **`start-office.bat`**. It prints the address(es) to use, e.g. `http://192.168.1.20:5000`.
7. Log in as the admin, click the **key icon** next to your name and **change the admin password**.

**Let other PCs reach it (Windows Firewall)** — in a PowerShell opened *as Administrator*:
```
New-NetFirewallRule -DisplayName "MIT Office Tasks (port 5000)" -Direction Inbound -Protocol TCP -LocalPort 5000 -Action Allow -Profile Private
```
(Only on the office/private network. Give the office PC a fixed IP in your router so the address doesn't change.)

**Start automatically when the PC turns on** — Task Scheduler → *Create Task*:
- Trigger: *At startup* · Action: *Start a program* → `D:\ticketing\start-office.bat` · tick *Run whether user is logged on or not*.

**Everyone else:** open the printed address (e.g. `http://192.168.1.20:5000`) in Chrome/Edge on the same Wi-Fi/LAN. Nothing to install.

**Updating after code changes:** stop the server (close its window), run `update-office.bat`, then `start-office.bat`.

**Backups:** in MySQL Workbench → *Server → Data Export* → database `ticketing` (do it weekly; keep a copy off the PC).

---

## B. Development

**Backend**
1. `cd server` → `npm install`
2. Copy `.env.example` to `.env` (see above)
3. `npm run db:migrate` → creates/updates the tables · `npm run db:seed` → the admin account
4. `npm run dev` → http://localhost:5000/api/health (restarts by itself when files in `src/` change)
5. Tests (server running): `npm run test:api` in another terminal

Optional: `npm run db:studio` → browse tables in the browser.

**Frontend**
1. `cd client` → `npm install`
2. `npm run dev` → open the address it prints (http://localhost:5173 — or 5174 if 5173 is busy). The backend must be running too.
3. `npm test` → frontend tests (no server needed) · `npx oxlint src` → lint · `npm run build` → production build

Settings worth knowing (`server/.env`): `SESSION_TIMEOUT_MINUTES` (auto-logout after the browser closes, default 10),
`IDLE_ALERT_AFTER_MINUTES` / `IDLE_ALERT_REPEAT_MINUTES` ("no tasks" alerts, default 120 / 60).
