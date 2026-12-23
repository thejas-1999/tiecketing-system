# MIT Office Tasks — Handover & Installation Guide

> Printable versions: `docs/MIT-Office-Tasks-Installation-Guide.pdf` and `docs/MIT-Office-Tasks-User-Guide.pdf` (employees & managers).

*A project at myG Institute of Technology (MIT).*

This guide installs MIT Office Tasks at a client office. One PC (the **server PC**) runs the app and the database;
everyone else just opens a web address in Chrome or Edge. Everything stays inside the office network — no cloud, no monthly cost.

Time needed: about **1–2 hours** the first time.

---

## 0. Before the visit (you, the developer)

1. On your PC, double-click **`make-handover.bat`**. It creates
   `MIT-Office-Tasks-handover\MIT-Office-Tasks.zip` next to the project folder — the code only, **no passwords, no installed packages**.
2. Copy the zip to a USB stick. Also download the installers (if their PC may not have internet):
   - **Node.js LTS** (Windows Installer .msi) — https://nodejs.org
   - **MySQL Installer 8.0** (Community, "mysql-installer-community") — https://dev.mysql.com/downloads/installer/
3. Agree with the client:
   - Which PC will be the server (see requirements below).
   - Who will be the **admin** (name + email). The admin later adds managers and employees.

> The server PC needs **internet during installation** (step 5 downloads packages). After that, no internet is needed.

**Server PC requirements**
- Windows 10 or 11, stays **switched on during office hours** (it's the only machine that must be on).
- 4 GB RAM or more, 10 GB free disk.
- Connected to the office network by cable or Wi-Fi, ideally with a **fixed IP address** (step 8).
- Sleep turned off: Settings → System → Power → Sleep → **Never** (when plugged in).

---

## 1. Install Node.js

Run the Node.js installer → Next → accept → Next … Finish (defaults are fine).
Check: open **Command Prompt** and run `node -v` → shows a version like `v22.x`.

## 2. Install MySQL

Run the MySQL Installer → choose **Server only** (or "Custom": *MySQL Server 8.0* + *MySQL Workbench*).
- Config type: **Development Computer** is fine; port **3306**.
- Set a strong **root password** and give it to the client's IT person / owner (write it down safely, not in the app).
- Tick **Start MySQL Server at System Startup**.

## 3. Create the database and its own user

Open **MySQL Workbench** → connect as root → paste and run (choose your own password —
**avoid `@ # : / ? %`** in it):

```sql
CREATE DATABASE ticketing CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
CREATE USER 'ticketing'@'localhost' IDENTIFIED BY 'Choose-A-Strong-DB-Password1';
GRANT ALL PRIVILEGES ON ticketing.* TO 'ticketing'@'localhost';
FLUSH PRIVILEGES;
```

(The app uses this `ticketing` user, not root — so it can only touch its own database.)

## 4. Copy the app

Unzip `MIT-Office-Tasks.zip` to a simple folder, e.g. **`C:\MITOfficeTasks`** (avoid Desktop/Downloads — they can be cleaned up or synced).

## 5. Settings file (`server\.env`)

1. In `C:\MITOfficeTasks\server`, copy **`.env.example`** → rename the copy to **`.env`**.
2. Open `.env` in Notepad and set:

| Setting | What to put |
|---|---|
| `DATABASE_URL` | `mysql://ticketing:YOUR-DB-PASSWORD@localhost:3306/ticketing` |
| `JWT_SECRET` | A long random value. In Command Prompt run: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` and paste the result between the quotes. **The app refuses to start without a real one.** |
| `ADMIN_NAME` / `ADMIN_EMAIL` | The client's admin, e.g. `"Office Admin"` / `"admin@clientname.local"` |
| `ADMIN_PASSWORD` | A **temporary** password — the admin changes it at first login (step 10) |
| `CLIENT_ORIGIN` | Leave as is (only used while developing) |
| Optional | `SESSION_TIMEOUT_MINUTES` (auto-logout, 10) · `IDLE_ALERT_AFTER_MINUTES` / `IDLE_ALERT_REPEAT_MINUTES` ("no tasks" alerts, 120 / 60) |

3. Save. **Never send this file by email/WhatsApp** — it contains the passwords.

## 6. Install and build

1. Double-click **`update-office.bat`** (takes a few minutes; needs internet). It installs packages, creates the database tables and builds the website. It must end with **"Done"**.
2. Create the admin account: open Command Prompt and run
   ```
   cd /d C:\MITOfficeTasks\server
   npm run db:seed
   ```

## 7. Start it

Double-click **`start-office.bat`**. The window shows the addresses, e.g.
```
App/API running:  http://localhost:5000
On the office network:  http://192.168.1.20:5000
```
Keep that window open (closing it stops the app). Open `http://localhost:5000` on the server PC to check that the login page appears.

## 8. Let the other PCs reach it

1. **Firewall** — on the server PC open **PowerShell as Administrator** and run:
   ```
   New-NetFirewallRule -DisplayName "MIT Office Tasks (port 5000)" -Direction Inbound -Protocol TCP -LocalPort 5000 -Action Allow -Profile Private
   ```
   Make sure the office network is set to **Private**: Settings → Network → (your network) → Network profile → **Private**.
2. **Fixed address** — in the office router, reserve the server PC's IP (called *DHCP reservation* / *Address reservation*),
   so the address doesn't change after a restart.
3. On another PC (same network) open `http://<server-IP>:5000` → the login page should appear.
   Tip: create a **desktop shortcut / browser bookmark** "MIT Office Tasks" on every PC.

## 9. Make it automatic

**Start when the PC turns on** — Task Scheduler → *Create Task…*
- General: name `MIT Office Tasks`, tick **Run whether user is logged on or not** and **Run with highest privileges**.
- Triggers: **At startup**.
- Actions: Start a program → `C:\MITOfficeTasks\start-office.bat`.
- Settings: untick "Stop the task if it runs longer than…".
- Restart the PC once and check `http://<server-IP>:5000` works without anyone logging in.

**Daily backup**
1. In `C:\MITOfficeTasks\server` create a file **`backup.cnf`** (Notepad) with:
   ```
   [client]
   user=ticketing
   password="YOUR-DB-PASSWORD"
   host=localhost
   port=3306
   ```
2. Double-click **`backup-db.bat`** once → it prints `Backup saved: …\backups\ticketing-<date>.sql`.
3. Task Scheduler → *Create Task…* → trigger **Daily** (e.g. 7 pm) → action `C:\MITOfficeTasks\backup-db.bat`.
4. It keeps the last 30 days in `C:\MITOfficeTasks\backups`. **Copy that folder to a USB drive or another PC weekly** —
   a backup on the same PC doesn't help if its disk fails.

To restore a backup (only if needed): MySQL Workbench → *Server → Data Import* → *Import from Self-Contained File* → choose the `.sql` file.

## 10. First login and setting up people

1. Log in with the admin email and the temporary password.
2. Click the **key icon** next to your name → **change the password**.
3. **Users** page → click **Roles** and add the client's own role names, then add people from the top down with their role and who they report to. Check the tree on the **Organisation** tab.
   Use *Generate* for a starting password and give it to each person **in person**; they change it with the key icon.
4. Create a test task, check the bell notification arrives, then delete the test task.

---

## Handover checklist

- [ ] Login page opens from at least two other PCs
- [ ] Admin password changed; temporary password no longer works
- [ ] App starts by itself after a restart (Task Scheduler)
- [ ] `backup-db.bat` ran once successfully, daily task created
- [ ] Client knows: the server PC must stay on; where the backups are; who to call
- [ ] Root password, DB password and `.env` stay with the client's owner/IT only (not in chat or email)
- [ ] Short demo given to the admin and the managers (below)

## What to show each role (5-minute demo)

- **Admin:** Users (add, edit, reset password, deactivate with task hand-over), approve or decline people managers add, the Organisation tree, their own role names, all tasks, Reports with performance per day, week, month and year + Excel downloads, the "No tasks" tab.
- **Manager:** create and assign tasks to one or more people in their team, pass on tasks they are given, add team members (the admin approves), the bell, My Team → "No tasks" (and the hourly alerts), team reports.
- **Employee:** My tasks → Start → Complete, the bell, their own report. Log out at the end of the day (or just close the browser — they're logged out after 10 minutes).

---

## Day-to-day care

| Situation | What to do |
|---|---|
| App doesn't open on other PCs | Is the server PC on? Is the `start-office.bat` window / task running? Same network? Try `http://localhost:5000` on the server PC itself. |
| "Can't reach database" | MySQL service stopped: Windows search → **Services** → *MySQL80* → Start (and set to Automatic). |
| Someone forgot their password | Their manager or the admin → Users → the person → **Reset password**. |
| The admin forgot the admin password | Put a new temporary password in `ADMIN_PASSWORD` in `server\.env`, run `npm run admin:reset-password` in the `server` folder, log in, change it with the key icon. |
| Someone leaves | Users → **Deactivate** → move their open tasks to someone else. Their history is kept. |
| Installing a new version | Stop the app (close the window / end the task), replace the files **except `server\.env` and `server\backup.cnf`**, run `update-office.bat`, start again. Take a backup first. |
| Server PC is replaced | Install steps 1–8 on the new PC, copy `server\.env`, restore the latest backup (step 9), start. |

**Do not** run `npm run test:api` on the client's server — the tests create and delete demo users and are meant for development only.
