// API test: npm run test:api (the server must be running: npm run dev)
// Employees added by a manager wait for the admin's approval before they can log in.
// Uses temporary users (…@test.local); the real admin account is never touched.
const path = require('path');
const serverDir = process.argv[2] || path.join(__dirname, '..');
require(path.join(serverDir, 'node_modules/dotenv')).config({ path: path.join(serverDir, '.env') });
const bcrypt = require(path.join(serverDir, 'node_modules/bcryptjs'));
const prisma = require(path.join(serverDir, 'src/lib/prisma'));

const BASE = 'http://localhost:5000/api';
const P = 'Appr@Test1';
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
  await prisma.notification.deleteMany({ where: { message: { contains: 'TAp ' } } }); // also the copies the real admin got
  await prisma.task.deleteMany({ where: { OR: [{ assignedTo: { email: t } }, { assignedBy: { email: t } }] } });
  await prisma.session.deleteMany({ where: { user: { email: t } } });
  await prisma.user.updateMany({ where: { email: t }, data: { reportsToId: null, createdById: null } });
  return prisma.user.deleteMany({ where: { email: t } });
};
const login = async (email) => (await call('POST', '/auth/login', null, { email, password: P })).body.token;
const bell = (userId) => prisma.notification.findMany({ where: { recipientId: userId, type: 'user_approval' }, orderBy: { id: 'asc' } });

(async () => {
  try {
    await cleanup();
    const hash = await bcrypt.hash(P, 10);
    const admin = await prisma.user.create({ data: { name: 'TAp Admin', email: 'ap.admin@test.local', role: 'admin', passwordHash: hash } });
    const mgr = await prisma.user.create({ data: { name: 'TAp Manager', email: 'ap.mgr@test.local', role: 'manager', passwordHash: hash } });
    const other = await prisma.user.create({ data: { name: 'TAp Other Mgr', email: 'ap.other@test.local', role: 'manager', passwordHash: hash } });
    const a = await login(admin.email), m = await login(mgr.email), o = await login(other.email);

    // Manager adds an employee → waiting
    let r = await call('POST', '/users', m, { name: 'TAp Priya', email: 'ap.priya@test.local', password: P, position: 'Developer' });
    const priya = r.body.user;
    check('manager adds an employee → saved, waiting for approval', r, 201,
      priya?.isApproved === false && priya.isActive === false && priya.reportsToId === mgr.id && /approval/.test(r.body.message));
    let n = await bell(admin.id);
    check('admin gets an approval request in the bell', r, 201, n.length === 1 && n[0].message.includes('TAp Manager asked to add TAp Priya (Developer)'));
    r = await call('POST', '/auth/login', null, { email: 'ap.priya@test.local', password: P });
    check("waiting employee can't log in, and is told why", r, 403, /waiting for the admin's approval/.test(r.body.message));
    r = await call('GET', '/users', m);
    check("manager sees them in their team list as waiting", r, 200, r.body.users?.some((u) => u.id === priya.id && u.isApproved === false));
    r = await call('GET', '/users?pending=true', a);
    check('admin: ?pending=true lists the waiting requests', r, 200, r.body.users?.some((u) => u.id === priya.id) && r.body.users.every((u) => u.isApproved === false));
    r = await call('GET', '/users?active=false', a);
    check('…and the Deactivated list leaves them out', r, 200, !r.body.users?.some((u) => u.id === priya.id));
    r = await call('POST', '/tasks', m, { title: 'Too early', deadline: new Date(Date.now() + 86400000).toISOString(), assignedToId: priya.id });
    check("tasks can't be given to someone not yet approved", r, 400);
    r = await call('PATCH', `/users/${priya.id}`, m, { isActive: true });
    check("manager can't switch them on themselves", r, 400);
    r = await call('PATCH', `/users/${priya.id}`, a, { isActive: true });
    check('…nor can the admin by "activating" (must approve)', r, 400);
    r = await call('PATCH', `/users/${priya.id}`, m, { position: 'Senior Developer' });
    check('manager can still fix their job title while waiting', r, 200, r.body.user?.position === 'Senior Developer');
    r = await call('POST', `/users/${priya.id}/approve`, m);
    check("managers can't approve", r, 403);
    r = await call('POST', `/users/${priya.id}/approve`, o);
    check("another manager can't approve either", r, 403);
    r = await call('GET', '/dashboard', a);
    check('admin dashboard counts waiting requests (not as deactivated)', r, 200, r.body.people?.pendingApproval >= 1);
    r = await call('GET', '/reports/tasks?from=2026-12-01&to=2026-12-31', a);
    check("waiting people don't appear in reports", r, 200, !r.body.users?.some((x) => x.user.id === priya.id));

    // Admin approves
    r = await call('POST', `/users/${priya.id}/approve`, a);
    check('admin approves → active', r, 200, r.body.user?.isApproved === true && r.body.user.isActive === true);
    n = await bell(mgr.id);
    check('manager is told it was approved', r, 200, n.some((x) => x.message.includes('approved TAp Priya')));
    r = await call('POST', '/auth/login', null, { email: 'ap.priya@test.local', password: P });
    check('approved employee can log in', r, 200, !!r.body.token);
    r = await call('POST', `/users/${priya.id}/approve`, a);
    check('approving twice → 400', r, 400);
    r = await call('POST', '/tasks', m, { title: 'TAp first task', deadline: new Date(Date.now() + 86400000).toISOString(), assignedToId: priya.id });
    check('manager can give them tasks now', r, 201);

    // Admin declines another request
    r = await call('POST', '/users', m, { name: 'TAp Arjun', email: 'ap.arjun@test.local', password: P });
    const arjun = r.body.user;
    r = await call('POST', `/users/${arjun.id}/reject`, a);
    check('admin declines → removed', r, 200, !(await prisma.user.findUnique({ where: { id: arjun.id } })));
    n = await bell(mgr.id);
    check('manager is told it was declined', r, 200, n.some((x) => x.message.includes('declined adding TAp Arjun')));
    r = await call('POST', '/users', m, { name: 'TAp Arjun', email: 'ap.arjun@test.local', password: P });
    check('the same email can be requested again after a decline', r, 201);
    r = await call('POST', `/users/${priya.id}/reject`, a);
    check("an approved person can't be 'declined'", r, 400);

    // Admin-added people need no approval
    r = await call('POST', '/users', a, { name: 'TAp Sneha', email: 'ap.sneha@test.local', password: P, reportsToId: mgr.id });
    check('admin adds an employee → approved straight away', r, 201, r.body.user?.isApproved === true && r.body.user.isActive === true && !r.body.message);
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    const del = await cleanup();
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${del.count} test users.`);
    await prisma.$disconnect();
  }
})();
