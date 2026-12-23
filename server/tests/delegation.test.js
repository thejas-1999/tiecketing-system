// API test: npm run test:api (the server must be running: npm run dev)
// A manager passes a task the admin gave them on to a team member (and can move it or take it back).
// Uses temporary users (…@test.local); the real admin account is never touched.
const path = require('path');
const serverDir = process.argv[2] || path.join(__dirname, '..');
require(path.join(serverDir, 'node_modules/dotenv')).config({ path: path.join(serverDir, '.env') });
const bcrypt = require(path.join(serverDir, 'node_modules/bcryptjs'));
const prisma = require(path.join(serverDir, 'src/lib/prisma'));

const BASE = 'http://localhost:5000/api';
const P = 'Dele@Test1';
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
const cleanup = async () => {
  const t = { endsWith: '@test.local' };
  await prisma.notification.deleteMany({ where: { message: { contains: 'TDl ' } } });
  await prisma.task.deleteMany({ where: { OR: [{ assignedTo: { email: t } }, { assignedBy: { email: t } }] } });
  await prisma.session.deleteMany({ where: { user: { email: t } } });
  await prisma.user.updateMany({ where: { email: t }, data: { reportsToId: null } });
  return prisma.user.deleteMany({ where: { email: t } });
};
const login = async (email) => (await call('POST', '/auth/login', null, { email, password: P })).body.token;
const lastNote = async (userId) => (await prisma.notification.findFirst({ where: { recipientId: userId }, orderBy: { id: 'desc' } }))?.message || '';
const due = () => new Date(Date.now() + 2 * 86400000).toISOString();

(async () => {
  try {
    await cleanup();
    const hash = await bcrypt.hash(P, 10);
    const mk = (name, email, role, reportsToId = null) => prisma.user.create({ data: { name, email, role, reportsToId, passwordHash: hash } });
    const admin = await mk('TDl Admin', 'dl.admin@test.local', 'admin');
    const mgr = await mk('TDl Ravi', 'dl.ravi@test.local', 'manager');
    const mgr2 = await mk('TDl Anita', 'dl.anita@test.local', 'manager');
    const priya = await mk('TDl Priya', 'dl.priya@test.local', 'employee', mgr.id);
    const arjun = await mk('TDl Arjun', 'dl.arjun@test.local', 'employee', mgr.id);
    const rahul = await mk('TDl Rahul', 'dl.rahul@test.local', 'employee', mgr2.id);
    const a = await login(admin.email), m = await login(mgr.email), m2 = await login(mgr2.email);
    const p = await login(priya.email);

    // Admin gives Ravi (manager) a task
    let r = await call('POST', '/tasks', a, { title: 'TDl Monthly report', priority: 'high', deadline: due(), assignedToId: mgr.id });
    const task = r.body.task;
    check('admin gives the manager a task', r, 201, task?.assignedTo.id === mgr.id && task.delegatedBy === null);

    // Rules
    check("an employee can't pass tasks on", await call('POST', `/tasks/${task.id}/delegate`, p, { assignedToId: arjun.id }), 403);
    check("another manager can't touch it", await call('POST', `/tasks/${task.id}/delegate`, m2, { assignedToId: rahul.id }), 404);
    check("only to your own team (not another team's employee)", await call('POST', `/tasks/${task.id}/delegate`, m, { assignedToId: rahul.id }), 403);
    check('assignedToId is required', await call('POST', `/tasks/${task.id}/delegate`, m, {}), 400);

    // Pass it to Priya
    r = await call('POST', `/tasks/${task.id}/delegate`, m, { assignedToId: priya.id });
    check('manager passes it to Priya; the admin stays the assigner', r, 200,
      r.body.task?.assignedTo.id === priya.id && r.body.task.assignedBy.id === admin.id && r.body.task.delegatedBy?.id === mgr.id);
    check('Priya is told who passed it and who it is from', r, 200, (await lastNote(priya.id)).includes('TDl Ravi passed you "TDl Monthly report" from TDl Admin'));
    check('the admin is told it was passed on', r, 200, (await lastNote(admin.id)).includes('TDl Ravi passed "TDl Monthly report" to TDl Priya'));
    r = await call('GET', `/tasks/${task.id}`, m);
    check('the manager still sees it', r, 200, r.body.task?.delegatedBy?.id === mgr.id);
    r = await call('GET', '/tasks', p);
    check('Priya sees it in her list', r, 200, r.body.tasks?.some((t) => t.id === task.id));

    // Move it to Arjun
    r = await call('POST', `/tasks/${task.id}/delegate`, m, { assignedToId: arjun.id });
    check('manager moves it from Priya to Arjun', r, 200, r.body.task?.assignedTo.id === arjun.id);
    check('Priya is told it was moved away', r, 200, (await lastNote(priya.id)).includes('moved "TDl Monthly report" from you to TDl Arjun'));
    check("Priya can't change its status any more", await call('PATCH', `/tasks/${task.id}/status`, p, { status: 'in_progress' }), 404);
    check('passing to the person who already has it → 400', await call('POST', `/tasks/${task.id}/delegate`, m, { assignedToId: arjun.id }), 400);

    // Take it back, then pass again
    r = await call('POST', `/tasks/${task.id}/delegate`, m, { assignedToId: mgr.id });
    check('manager takes it back', r, 200, r.body.task?.assignedTo.id === mgr.id && r.body.task.delegatedBy === null);
    check('the admin is told', r, 200, (await lastNote(admin.id)).includes('took back "TDl Monthly report"'));
    r = await call('POST', `/tasks/${task.id}/delegate`, m, { assignedToId: priya.id });
    check('…and passes it again', r, 200, r.body.task?.assignedTo.id === priya.id);

    // Priya completes → admin AND manager hear about it
    await call('PATCH', `/tasks/${task.id}/status`, p, { status: 'in_progress' });
    r = await call('PATCH', `/tasks/${task.id}/status`, p, { status: 'completed' });
    check('Priya completes it', r, 200, r.body.task?.status === 'completed');
    check('the admin (who gave it) is told', r, 200, (await lastNote(admin.id)).includes('TDl Priya completed "TDl Monthly report"'));
    check('the manager (who passed it) is told', r, 200, (await lastNote(mgr.id)).includes('TDl Priya completed "TDl Monthly report"'));
    check("a completed task can't be passed on", await call('POST', `/tasks/${task.id}/delegate`, m, { assignedToId: arjun.id }), 400);

    // Tasks the manager created themselves are edited normally, not "passed on"
    r = await call('POST', '/tasks', m, { title: 'TDl Own task', deadline: due(), assignedToId: priya.id });
    check("the manager's own tasks aren't 'passed on' (use Edit)", await call('POST', `/tasks/${r.body.task.id}/delegate`, m, { assignedToId: arjun.id }), 403);

    // When the admin reassigns, the hand-over ends
    r = await call('POST', '/tasks', a, { title: 'TDl Second', deadline: due(), assignedToId: mgr.id });
    const t2 = r.body.task;
    await call('POST', `/tasks/${t2.id}/delegate`, m, { assignedToId: priya.id });
    r = await call('PATCH', `/tasks/${t2.id}`, a, { assignedToId: rahul.id });
    check('admin reassigns it elsewhere → no longer "passed on by" the manager', r, 200, r.body.task?.delegatedBy === null);
    check('…and the manager can no longer move it', await call('POST', `/tasks/${t2.id}/delegate`, m, { assignedToId: arjun.id }), 404);
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    const del = await cleanup();
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${del.count} test users.`);
    await prisma.$disconnect();
  }
})();
