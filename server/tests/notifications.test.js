// API test: npm run test:api (the server must be running: npm run dev)
const path = require('path');
const serverDir = process.argv[2] || path.join(__dirname, '..');
require(path.join(serverDir, 'node_modules/dotenv')).config({ path: path.join(serverDir, '.env') });
const prisma = require(path.join(serverDir, 'src/lib/prisma'));
const { checkOverdueTasks } = require(path.join(serverDir, 'src/jobs/overdueChecker'));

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
function check(label, res, expected, extra = true) {
  const ok = res.status === expected && extra;
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  [${res.status}] ${label}${ok ? '' : '  → ' + JSON.stringify(res.body)}`);
}
const fact = (label, ok, info) => check(label, { status: ok ? 200 : 500, body: info }, 200);
const login = async (email, password) => (await call('POST', '/auth/login', null, { email, password })).body.token;
const inDays = (d) => new Date(Date.now() + d * 86400000).toISOString();
const notes = (where) => prisma.notification.findMany({ where, orderBy: { id: 'asc' } });

async function cleanup() {
  const t = { endsWith: '@test.local' };
  // deleting the tasks also deletes their notifications (incl. the admin's)
  await prisma.task.deleteMany({ where: { OR: [{ assignedTo: { email: t } }, { assignedBy: { email: t } }] } });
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
    const [mA, e1, e2] = await Promise.all(['mgra', 'emp1', 'emp2'].map((n) => login(`${n}@test.local`, P)));

    // --- task_assigned
    let r = await call('POST', '/tasks', mA, { title: 'Write docs', deadline: '2030-01-15T18:00:00+05:30', assignedToId: emp1.id });
    const T1 = r.body.task;
    let n = await notes({ taskId: T1.id });
    fact('create → 1 task_assigned for emp1 (IST date in text)', n.length === 1 && n[0].recipientId === emp1.id && n[0].type === 'task_assigned'
      && n[0].message === 'T Mgr A assigned you "Write docs" (due 15 Jan 2030, 6:00 pm)', n);

    // --- reassign
    await call('PATCH', `/tasks/${T1.id}`, mA, { assignedToId: emp2.id });
    n = await notes({ taskId: T1.id, recipientId: emp2.id });
    fact('reassign → task_assigned for emp2', n.length === 1 && n[0].type === 'task_assigned', n);
    await call('PATCH', `/tasks/${T1.id}`, mA, { title: 'Write docs v2' });
    n = await notes({ taskId: T1.id });
    fact('reassign → task_unassigned for emp1; title edit → task_updated for emp2', n.length === 4 && n.some((x) => x.recipientId === emp1.id && x.type === 'task_unassigned') && n[3].type === 'task_updated' && n[3].recipientId === emp2.id, n);

    // --- task_completed
    await call('PATCH', `/tasks/${T1.id}/status`, e2, { status: 'in_progress' });
    n = await notes({ taskId: T1.id });
    fact('employee moves own task to in_progress → no notification', n.length === 4, n);
    await call('PATCH', `/tasks/${T1.id}/status`, e2, { status: 'completed' });
    n = await notes({ taskId: T1.id, type: 'task_completed' });
    fact('employee completes → task_completed for manager A', n.length === 1 && n[0].recipientId === mgrA.id && n[0].message === 'T Emp 2 completed "Write docs v2"', n);
    await call('PATCH', `/tasks/${T1.id}/status`, mA, { status: 'pending' });
    await call('PATCH', `/tasks/${T1.id}/status`, mA, { status: 'completed' });
    n = await notes({ taskId: T1.id, type: 'task_completed' });
    fact('assigner completes it themselves → no extra notification', n.length === 1, n);

    // --- task_overdue
    const past = new Date(Date.now() - 3600000);
    // admin-assigned task to emp1 → recipients: admin (assigner) + manager A (emp1's manager)
    const L1 = await prisma.task.create({ data: { title: 'Late A', deadline: past, assignedToId: emp1.id, assignedById: 1 } });
    // manager-assigned → recipients: manager A + admin (deduped)
    const L2 = await prisma.task.create({ data: { title: 'Late B', deadline: past, assignedToId: emp1.id, assignedById: mgrA.id } });
    // admin-assigned to a manager → recipients: admin only (manager is the assignee)
    const L3 = await prisma.task.create({ data: { title: 'Late C', deadline: past, assignedToId: mgrB.id, assignedById: 1 } });
    // completed late task → no alert
    const L4 = await prisma.task.create({ data: { title: 'Late but done', deadline: past, status: 'completed', completedAt: past, assignedToId: emp1.id, assignedById: mgrA.id } });

    await checkOverdueTasks();
    await checkOverdueTasks(); // second run must not duplicate (the live server's cron may run too)
    const rec = async (task) => (await notes({ taskId: task.id, type: 'task_overdue' })).map((x) => x.recipientId).sort((a, b) => a - b);
    let ids = await rec(L1);
    fact('admin-assigned overdue → admin + emp\'s manager, once each', JSON.stringify(ids) === JSON.stringify([1, mgrA.id].sort((a, b) => a - b)), ids);
    ids = await rec(L2);
    fact('manager-assigned overdue → manager + admin (no duplicates)', JSON.stringify(ids) === JSON.stringify([1, mgrA.id].sort((a, b) => a - b)), ids);
    ids = await rec(L3);
    fact('task of a manager overdue → admin only', JSON.stringify(ids) === '[1]', ids);
    ids = await rec(L4);
    fact('completed late task → no alert', ids.length === 0, ids);
    const emp1Overdue = await notes({ recipientId: emp1.id, type: 'task_overdue' });
    fact('employee gets no overdue notification (badge instead)', emp1Overdue.length === 0, emp1Overdue);
    const flags = await prisma.task.findMany({ where: { id: { in: [L1.id, L2.id, L3.id] } }, select: { overdueNotified: true } });
    fact('overdue_notified = true on alerted tasks', flags.every((f) => f.overdueNotified), flags);
    const msg = (await notes({ taskId: L1.id, type: 'task_overdue' }))[0].message;
    fact('overdue message text', msg.startsWith('Deadline passed: "Late A" (assigned to T Emp 1) was due '), msg);

    // new deadline then passes again → alerts again
    await call('PATCH', `/tasks/${L2.id}`, mA, { deadline: inDays(1) });
    await prisma.task.update({ where: { id: L2.id }, data: { deadline: past } }); // simulate time passing
    await checkOverdueTasks();
    ids = await rec(L2);
    fact('deadline moved + passed again → alerted again', ids.length === 4, ids);

    // --- Bell API
    r = await call('GET', '/notifications', mA);
    const mANotes = r.body.notifications;
    check('manager A lists own notifications (newest first, with task)', r, 200,
      mANotes?.length > 0 && mANotes.every((x) => x.recipientId === mgrA.id) && mANotes[0].id > mANotes[mANotes.length - 1].id && !!mANotes[0].task?.title && r.body.unreadCount === mANotes.length);
    r = await call('GET', '/notifications/unread-count', mA);
    check('unread-count', r, 200, r.body.unreadCount === mANotes.length);
    check('mark one read', await call('PATCH', `/notifications/${mANotes[0].id}/read`, mA), 200);
    r = await call('GET', '/notifications/unread-count', mA);
    check('unread-count drops by 1', r, 200, r.body.unreadCount === mANotes.length - 1);
    r = await call('GET', '/notifications?unread=true', mA);
    check('?unread=true excludes read one', r, 200, r.body.notifications.every((x) => !x.isRead) && r.body.notifications.length === mANotes.length - 1);
    r = await call('GET', '/notifications?limit=2', mA);
    check('?limit=2', r, 200, r.body.notifications.length === 2);
    check("emp1 marks manager's notification → 404", await call('PATCH', `/notifications/${mANotes[1].id}/read`, e1), 404);
    check('invalid id → 400', await call('PATCH', '/notifications/abc/read', mA), 400);
    r = await call('GET', '/notifications', e1);
    check('emp1 sees only own', r, 200, r.body.notifications.every((x) => x.recipientId === emp1.id));
    r = await call('PATCH', '/notifications/read-all', mA);
    check('read-all', r, 200);
    r = await call('GET', '/notifications/unread-count', mA);
    check('unread-count = 0 after read-all', r, 200, r.body.unreadCount === 0);
    check('no token → 401', await call('GET', '/notifications'), 401);

    // --- deleting a task removes its notifications
    await call('DELETE', `/tasks/${T1.id}`, mA);
    n = await notes({ taskId: T1.id });
    fact('task deleted → its notifications deleted', n.length === 0, n);
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    const del = await cleanup();
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${del.count} test users, their tasks and notifications.`);
    await prisma.$disconnect();
  }
})();
