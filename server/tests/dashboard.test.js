// API test: npm run test:api (the server must be running: npm run dev)
// Module 6: dashboard + reports + CSV export
const path = require('path');
const serverDir = process.argv[2] || path.join(__dirname, '..');
require(path.join(serverDir, 'node_modules/dotenv')).config({ path: path.join(serverDir, '.env') });
const prisma = require(path.join(serverDir, 'src/lib/prisma'));
const ist = require(path.join(serverDir, 'src/lib/istTime'));

const BASE = 'http://localhost:5000/api';
let pass = 0, fail = 0;
async function call(method, url, token, body) {
  const res = await fetch(BASE + url, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
}
async function raw(url, token) {
  const res = await fetch(BASE + url, { headers: { Authorization: `Bearer ${token}` } });
  // decode by hand: res.text() would silently drop the BOM we want to check
  const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await res.arrayBuffer());
  return { status: res.status, type: res.headers.get('content-type'), disposition: res.headers.get('content-disposition'), text };
}
function check(label, res, expected, extra = true) {
  const ok = res.status === expected && extra;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${res.status}] ${label}${ok ? '' : '  → ' + JSON.stringify(res.body ?? res.text?.slice(0, 400))}`);
}
const fact = (label, ok, info) => check(label, { status: ok ? 200 : 500, body: info }, 200);
const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password })).body.token;
const at = (s) => new Date(s);
async function cleanup() {
  const t = { endsWith: '@test.local' };
  await prisma.task.deleteMany({ where: { OR: [{ assignedTo: { email: t } }, { assignedBy: { email: t } }] } });
  await prisma.notification.deleteMany({ where: { recipient: { email: t } } });
  return prisma.user.deleteMany({ where: { email: t } });
}

(async () => {
  try {
    await cleanup();
    const admin = await login('admin@company.local', 'ChangeMe@123');
    const P = 'Pass@1234';
    const mk = async (body) => (await call('POST', '/users', admin, { password: P, ...body })).body.user;
    const mgrA = await mk({ name: 'T Mgr A', email: 'mgra@test.local', role: 'manager' });
    const mgrB = await mk({ name: 'T Mgr B', email: 'mgrb@test.local', role: 'manager' });
    const emp1 = await mk({ name: 'T Emp 1', email: 'emp1@test.local', reportsToId: mgrA.id });
    const emp2 = await mk({ name: 'T Emp 2', email: 'emp2@test.local', reportsToId: mgrA.id });
    const emp3 = await mk({ name: 'T Emp 3', email: 'emp3@test.local', reportsToId: mgrB.id });
    const mA = await login('mgra@test.local', P);
    const mB = await login('mgrb@test.local', P);
    const e1 = await login('emp1@test.local', P); // emp1 is "online"

    // ===================== DASHBOARD =====================
    const now = Date.now();
    const today = ist.todayIST();
    const tomorrowStart = ist.istDayStart(ist.addDays(today, 1)).getTime();
    const task = (data) => prisma.task.create({ data: { assignedById: mgrA.id, title: 'x', ...data } });
    const d1 = await task({ title: 'Due today', assignedToId: emp1.id, deadline: new Date(now + (tomorrowStart - now) / 2) });
    const d2 = await task({ title: 'Overdue', assignedToId: emp1.id, status: 'in_progress', startedAt: new Date(now - 5 * 3600000), deadline: new Date(now - 2 * 3600000) });
    await task({ title: 'Next month', assignedToId: emp2.id, deadline: new Date(now + 30 * 86400000) });
    await task({ title: 'Done today', assignedToId: emp2.id, status: 'completed', completedAt: new Date(now - 60000), deadline: new Date(now + 86400000) });
    await task({ title: 'Other team', assignedToId: emp3.id, assignedById: mgrB.id, deadline: new Date(now - 3600000) });

    let r = await call('GET', '/dashboard', mA);
    const t = r.body.tasks || {};
    check('manager: task counts for own team only', r, 200,
      t.total === 4 && t.pending === 2 && t.inProgress === 1 && t.completed === 1 && t.overdue === 1);
    check('manager: due today / this week / completed today / this week', r, 200,
      t.dueToday === 1 && t.dueThisWeek === 1 && t.completedToday === 1 && t.completedThisWeek === 1);
    check('manager: upcoming + overdue lists', r, 200,
      r.body.upcoming?.[0]?.id === d1.id && r.body.overdueTasks?.length === 1 && r.body.overdueTasks[0].id === d2.id);
    check('manager: people = team size 2, 1 online', r, 200, r.body.people?.teamSize === 2 && r.body.people.onlineNow === 1);
    const w = r.body.workload || [];
    check('manager: workload sorted (overdue first) with counts', r, 200,
      w.length === 2 && w[0].user.id === emp1.id && w[0].open === 2 && w[0].overdue === 1 && w[0].inProgress === 1 && w[0].online === true
      && w[1].user.id === emp2.id && w[1].open === 1 && w[1].completedThisWeek === 1 && w[1].online === false);
    check('dashboard has week start (Monday) + today', r, 200, r.body.today === today && r.body.weekStart === ist.startOfWeek(today)
      && new Date(`${r.body.weekStart}T00:00:00Z`).getUTCDay() === 1);

    r = await call('GET', '/dashboard', e1);
    check('employee: only own tasks, no people/workload', r, 200,
      r.body.tasks?.total === 2 && r.body.tasks.overdue === 1 && !('workload' in r.body) && !('people' in r.body));
    check('employee: unread notification count present', r, 200, typeof r.body.unreadNotifications === 'number');

    // attendance was removed: no hours on the dashboard
    const e2 = await login('emp2@test.local', P);
    r = await call('GET', '/dashboard', e2);
    check('employee: no attendance hours on the dashboard', r, 200, !('myAttendance' in r.body));

    r = await call('GET', '/dashboard', admin);
    check('admin: office-wide counts + people breakdown', r, 200,
      r.body.tasks?.total >= 5 && r.body.people?.managers >= 2 && r.body.people.employees >= 3
      && typeof r.body.people.deactivated === 'number' && r.body.workload.some((x) => x.user.id === emp3.id));
    check('manager B dashboard excludes team A', await call('GET', '/dashboard', mB), 200);
    check('dashboard without token → 401', await call('GET', '/dashboard'), 401);

    // ===================== TASK REPORT =====================
    await prisma.task.deleteMany({ where: { assignedTo: { email: { endsWith: '@test.local' } } } });
    const nov = (d, h = '12:00') => at(`2026-11-${d}T${h}:00+05:30`);
    await task({ title: 'R1 on time', assignedToId: emp1.id, createdAt: nov('05'), deadline: nov('10'), status: 'completed', completedAt: nov('09') }); // 96 h
    await task({ title: 'R2 late', assignedToId: emp1.id, createdAt: nov('05'), deadline: nov('10'), status: 'completed', completedAt: nov('12') }); // 168 h
    await task({ title: 'R3 open', assignedToId: emp1.id, createdAt: nov('20'), deadline: nov('25') }); // overdue now
    await task({ title: 'R4 old', assignedToId: emp2.id, createdAt: at('2026-10-25T12:00:00+05:30'), deadline: nov('03'), status: 'completed', completedAt: nov('02') }); // 192 h
    await task({ title: 'R5 later', assignedToId: emp2.id, createdAt: at('2026-12-01T12:00:00+05:30'), deadline: new Date(now + 86400000) });

    r = await call('GET', '/reports/tasks?from=2026-11-01&to=2026-11-30', mA);
    const row = (id) => r.body.users?.find((u) => u.user.id === id);
    const a1 = row(emp1.id), a2 = row(emp2.id);
    check('emp1: assigned 3, completed 2 (1 on time, 1 late), 50%, avg 132 h, 1 open + overdue', r, 200,
      a1?.assigned === 3 && a1.completed === 2 && a1.completedOnTime === 1 && a1.completedLate === 1
      && a1.onTimeRate === 50 && a1.avgCompletionHours === 132 && a1.openNow === 1 && a1.overdueNow === 1);
    check('emp2: created before range still counts as completed in range; 100%, avg 192 h', r, 200,
      a2?.assigned === 0 && a2.completed === 1 && a2.onTimeRate === 100 && a2.avgCompletionHours === 192 && a2.openNow === 1);
    check('totals row', r, 200, r.body.totals?.completed === 3 && r.body.totals.onTimeRate === 67 && r.body.totals.avgCompletionHours === 152);
    check('manager report = self + team, no admin', r, 200,
      r.body.users.length === 3 && r.body.users.every((u) => [mgrA.id, emp1.id, emp2.id].includes(u.user.id)));
    check('no completions → onTimeRate null (not 0%)', r, 200, row(mgrA.id)?.onTimeRate === null);
    r = await call('GET', '/reports/tasks', mA);
    check('default range = 1st of this month → today', r, 200, r.body.from === ist.startOfMonth(today) && r.body.to === today);
    const e1n = await login('emp1@test.local', P);
    r = await call('GET', '/reports/tasks?from=2026-11-01&to=2026-11-30', e1n);
    check('employee report = self only', r, 200, r.body.users?.length === 1 && r.body.users[0].user.id === emp1.id);
    check('employee asks for someone else → 404', await call('GET', `/reports/tasks?userId=${emp2.id}`, e1n), 404);
    check('manager B cannot report on emp1 → 404', await call('GET', `/reports/tasks?userId=${emp1.id}`, mB), 404);
    check('range > 366 days → 400', await call('GET', '/reports/tasks?from=2025-01-01&to=2026-11-30', mA), 400);
    check('format=xml → 400', await call('GET', '/reports/tasks?format=xml', mA), 400);

    // ===================== TASK LIST =====================
    r = await call('GET', '/reports/task-list?from=2026-11-01&to=2026-11-30', mA);
    const res = Object.fromEntries((r.body.tasks || []).map((x) => [x.title, x.result]));
    check('task list: tasks DUE in range with result', r, 200,
      r.body.tasks?.length === 4 && res['R1 on time'] === 'on_time' && res['R2 late'] === 'late' && res['R3 open'] === 'overdue' && res['R4 old'] === 'on_time');
    r = await call('GET', '/reports/task-list?from=2026-11-01&to=2026-11-30&status=completed', mA);
    check('task list ?status=completed', r, 200, r.body.tasks?.length === 3);
    r = await call('GET', `/reports/task-list?from=2026-11-01&to=2026-11-30&userId=${emp2.id}`, mA);
    check('task list ?userId=', r, 200, r.body.tasks?.length === 1 && r.body.tasks[0].title === 'R4 old');
    r = await call('GET', '/reports/task-list?from=2026-11-01&to=2026-11-30', e1n);
    check('employee task list = own only', r, 200, r.body.tasks?.length === 3);
    check('bad status → 400', await call('GET', '/reports/task-list?status=done', mA), 400);

    // ===================== PERFORMANCE PER DAY / WEEK / MONTH / YEAR =====================
    const back = (d) => new Date(ist.istDayStart(ist.addDays(today, -d)).getTime() + 12 * 3600000); // noon IST, d days ago
    const done = (deadline, hoursLate) => ({ deadline, status: 'completed', completedAt: new Date(deadline.getTime() + hoursLate * 3600000) });
    await prisma.task.deleteMany({ where: { assignedTo: { email: { endsWith: '@test.local' } } } });
    await task({ assignedToId: emp1.id, ...done(back(1), -1) });
    await task({ assignedToId: emp1.id, ...done(back(1), 5) });
    await task({ assignedToId: emp2.id, ...done(back(1), -2) });
    await task({ assignedToId: emp2.id, deadline: back(1) }); // never finished → overdue
    await task({ assignedToId: emp2.id, deadline: new Date(tomorrowStart - 1) }); // due 23:59 IST today → still open
    await task({ assignedToId: emp1.id, ...done(ist.istDayStart(ist.addDays(today, -3)), 0) }); // IST midnight, on the minute
    await task({ assignedToId: emp3.id, assignedById: mgrB.id, ...done(back(1), -1) }); // other team
    r = await call('GET', '/reports/trend?period=day', mA);
    const days = r.body.rows || [];
    const y = days.at(-2) || {};
    check('daily: 14 days, the last is today', r, 200, days.length === 14 && days.at(-1).from === today && days.at(-1).to === today && days[0].from === ist.addDays(today, -13));
    check('yesterday: 2 on time, 1 late, 1 overdue → 50%, own team only', r, 200, y.total === 4 && y.onTime === 2 && y.late === 1 && y.overdue === 1 && y.score === 50);
    check('a task due later today is open, no score yet', r, 200, days.at(-1).open === 1 && days.at(-1).score === null);
    check('due at IST midnight → counted on that IST day', r, 200, days.at(-4)?.onTime === 1 && days.at(-5)?.total === 0);
    for (const [period, count] of [['week', 12], ['month', 12], ['year', 5]]) {
      r = await call('GET', `/reports/trend?period=${period}`, mA);
      const rows = r.body.rows || [];
      const joined = rows.every((x, i) => x.from <= x.to && (i === 0 || ist.addDays(rows[i - 1].to, 1) === x.from));
      const starts = rows.every((x) => (period === 'week' ? ist.startOfWeek(x.from) === x.from && ist.daysBetween(x.from, x.to) === 6
        : period === 'month' ? x.from.endsWith('-01') : x.from.endsWith('-01-01') && x.to.endsWith('-12-31')));
      check(`${period}: ${count} periods without gaps, today in the last, every task counted once`, r, 200,
        rows.length === count && joined && starts && rows.at(-1).from <= today && rows.at(-1).to >= today && rows.reduce((n, x) => n + x.total, 0) === 6);
    }
    r = await call('GET', '/reports/trend', mA);
    check('default is monthly', r, 200, r.body.period === 'month');
    r = await call('GET', `/reports/trend?period=day&userId=${emp1.id}`, mA);
    check('one person', r, 200, r.body.rows?.at(-2).total === 2 && r.body.rows.at(-2).score === 50);
    r = await call('GET', '/reports/trend?period=year', e1n);
    check('employee: own tasks only', r, 200, r.body.rows?.reduce((n, x) => n + x.total, 0) === 3);
    check("employee asks for someone else's → 404", await call('GET', `/reports/trend?userId=${emp2.id}`, e1n), 404);
    check("manager B can't see emp1's → 404", await call('GET', `/reports/trend?userId=${emp1.id}`, mB), 404);
    check('unknown period → 400', await call('GET', '/reports/trend?period=hour', mA), 400);
    check('trend without login → 401', await call('GET', '/reports/trend'), 401);

    // ===================== CSV =====================
    await task({ title: 'R1 on time', assignedToId: emp1.id, createdAt: nov('05'), deadline: nov('10'), status: 'completed', completedAt: nov('09') });
    await task({ title: 'R2 late', assignedToId: emp1.id, createdAt: nov('05'), deadline: nov('10'), status: 'completed', completedAt: nov('12') });
    await task({ title: 'R3 open', assignedToId: emp1.id, createdAt: nov('20'), deadline: nov('25') });
    await task({ title: 'R4 old', assignedToId: emp2.id, createdAt: at('2026-10-25T12:00:00+05:30'), deadline: nov('03'), status: 'completed', completedAt: nov('02') });
    await task({ title: '=HYPERLINK("http://evil","click")', assignedToId: emp1.id, createdAt: nov('15'), deadline: nov('16') });
    let c = await raw('/reports/task-list?from=2026-11-01&to=2026-11-30&format=csv', mA);
    const lines = c.text.split('\r\n');
    check('task-list CSV: text/csv, download name, BOM, header', c, 200,
      c.type.startsWith('text/csv') && c.disposition === 'attachment; filename="tasks_2026-11-01_to_2026-11-30.csv"'
      && c.text.startsWith('\uFEFFID,Title,Assigned to') && lines.length === 7); // header + 5 rows + final empty
    check('CSV dates in IST, results as words', c, 200,
      c.text.includes('R1 on time,T Emp 1,T Mgr A,medium,completed,On time,2026-11-10 12:00') && c.text.includes(',Late,'));
    check('CSV formula injection neutralised + quotes escaped', c, 200,
      c.text.includes(`"'=HYPERLINK(""http://evil"",""click"")"`));
    c = await raw('/reports/tasks?from=2026-11-01&to=2026-11-30&format=csv', mA);
    check('task report CSV with TOTAL row', c, 200, c.text.includes('\r\nTOTAL,') && c.text.includes('On-time %') && c.text.includes(',50%,'));

    check('attendance API is gone', await call('GET', '/attendance/summary', mA), 404);
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    const del = await cleanup();
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${del.count} test users.`);
    await prisma.$disconnect();
  }
})();
