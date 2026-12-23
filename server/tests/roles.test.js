// API test: npm run test:api (the server must be running: npm run dev)
// Roles the admin names (System Head, Team Lead, …) and what each may do.
// Uses temporary users (…@test.local) and roles ("TRo …"); the real admin account is never touched.
const path = require('path');
const serverDir = process.argv[2] || path.join(__dirname, '..');
require(path.join(serverDir, 'node_modules/dotenv')).config({ path: path.join(serverDir, '.env') });
const bcrypt = require(path.join(serverDir, 'node_modules/bcryptjs'));
const prisma = require(path.join(serverDir, 'src/lib/prisma'));

const BASE = 'http://localhost:5000/api';
const P = 'Role@Test1';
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
  await prisma.notification.deleteMany({ where: { message: { contains: 'TRo ' } } }); // also the copies the real admin got
  await prisma.session.deleteMany({ where: { user: { email: t } } });
  await prisma.user.updateMany({ where: { email: t }, data: { reportsToId: null, createdById: null } });
  const del = await prisma.user.deleteMany({ where: { email: t } });
  await prisma.jobRole.deleteMany({ where: { name: { startsWith: 'TRo ' } } });
  return del;
};
const login = async (email) => (await call('POST', '/auth/login', null, { email, password: P })).body.token;

(async () => {
  try {
    await cleanup();
    const hash = await bcrypt.hash(P, 10);
    const admin = await prisma.user.create({ data: { name: 'TRo Admin', email: 'ro.admin@test.local', role: 'admin', position: 'Administrator', passwordHash: hash } });
    const a = await login(admin.email);

    // ===== Making roles
    const mkRole = async (name, access) => (await call('POST', '/roles', a, { name: `TRo ${name}`, access })).body.role;
    let r = await call('POST', '/roles', a, { name: 'TRo System Head', access: 'head' });
    const head = r.body.role;
    check('admin makes a role "System Head"', r, 201, head?.name === 'TRo System Head' && head.access === 'head');
    const lead = await mkRole('Team Lead', 'lead'), dev = await mkRole('Developer', 'staff'), tester = await mkRole('Tester', 'staff');
    check('the same name again (other capitals) → 409', await call('POST', '/roles', a, { name: 'tro system head', access: 'staff' }), 409);
    check('a role needs a name → 400', await call('POST', '/roles', a, { name: ' ', access: 'staff' }), 400);
    check('unknown access → 400', await call('POST', '/roles', a, { name: 'TRo X', access: 'admin' }), 400);

    // ===== Giving roles to people
    const add = (token, name, body) => call('POST', '/users', token, { name: `TRo ${name}`, email: `ro.${name.toLowerCase()}@test.local`, password: P, ...body });
    r = await add(a, 'Asha', { jobRoleId: head.id });
    const asha = r.body.user;
    check('System Head: leads a team and manages people; the name shows', r, 201, asha?.role === 'manager' && asha.canManagePeople === true && asha.position === 'TRo System Head' && asha.jobRoleId === head.id);
    r = await add(a, 'Vik', { jobRoleId: lead.id, reportsToId: asha.id });
    const vik = r.body.user;
    check('Team Lead: leads a team, no managing people', r, 201, vik?.role === 'manager' && vik.canManagePeople === false);
    r = await add(a, 'Dev', { jobRoleId: dev.id, reportsToId: vik.id });
    const devUser = r.body.user;
    check('Developer: does tasks', r, 201, devUser?.role === 'employee' && devUser.position === 'TRo Developer');
    check('a role that does not exist → 400', await add(a, 'Bad', { jobRoleId: 99999999 }), 400);
    check('role name and old fields together → 400', await add(a, 'Bad', { jobRoleId: dev.id, role: 'manager' }), 400);
    r = await call('GET', `/users?jobRoleId=${dev.id}`, a);
    check('filter people by role', r, 200, r.body.users?.length === 1 && r.body.users[0].id === devUser.id);
    r = await call('GET', `/users/availability?jobRoleId=${dev.id}`, a);
    check('…also on "No tasks"', r, 200, r.body.people?.length === 1);

    // ===== Managers
    const s = await login(asha.email), l = await login(vik.email), d = await login(devUser.email);
    r = await call('GET', '/roles', s);
    check('managers can read the list, without head counts', r, 200, r.body.roles?.some((x) => x.id === dev.id) && r.body.roles.every((x) => x.people === undefined));
    check("employees can't → 403", await call('GET', '/roles', d), 403);
    check("managers can't make roles → 403", await call('POST', '/roles', s, { name: 'TRo Y', access: 'staff' }), 403);
    check("managers can't rename roles → 403", await call('PATCH', `/roles/${dev.id}`, s, { name: 'TRo Y' }), 403);
    check("managers can't delete roles → 403", await call('DELETE', `/roles/${tester.id}`, s), 403);
    r = await add(s, 'New', { jobRoleId: tester.id });
    const pending = r.body.user;
    check('a manager adds someone with a "does tasks" role', r, 201, pending?.position === 'TRo Tester' && pending.isApproved === false && pending.role === 'employee');
    check("…but can't hand out a leading role → 403", await add(s, 'Bad', { jobRoleId: head.id }), 403);
    r = await call('PATCH', `/users/${pending.id}`, a, { jobRoleId: dev.id });
    check('the admin can correct the role before approving', r, 200, r.body.user?.position === 'TRo Developer' && r.body.user.isApproved === false);
    r = await call('PATCH', `/users/${devUser.id}`, s, { jobRoleId: tester.id });
    check('a manager changes an employee to another "does tasks" role', r, 200, r.body.user?.position === 'TRo Tester' && r.body.user.role === 'employee');
    check("a manager can't promote → 403", await call('PATCH', `/users/${devUser.id}`, s, { jobRoleId: lead.id }), 403);
    check("a manager can't change the role of a Team Lead below them → 403", await call('PATCH', `/users/${vik.id}`, s, { jobRoleId: dev.id }), 403);
    check("a Team Lead can't change people → 403", await call('PATCH', `/users/${devUser.id}`, l, { jobRoleId: dev.id }), 403);
    check("the admin's own role can't be changed → 400", await call('PATCH', `/users/${admin.id}`, a, { jobRoleId: head.id }), 400);

    // ===== Changing a role changes everyone who has it
    r = await call('PATCH', `/roles/${head.id}`, a, { name: 'TRo Operations Head' });
    let u = await prisma.user.findUnique({ where: { id: asha.id } });
    check('rename → everyone with the role shows the new name', r, 200, u.position === 'TRo Operations Head');
    r = await call('PATCH', `/roles/${lead.id}`, a, { access: 'head' });
    check('Team Leads may now manage people…', r, 200, (await prisma.user.findUnique({ where: { id: vik.id } })).canManagePeople === true);
    check('…at once, without a new login', await call('PATCH', `/users/${devUser.id}`, l, { jobRoleId: dev.id }), 200);
    r = await call('PATCH', `/roles/${lead.id}`, a, { access: 'staff' });
    check('a role whose people lead a team can\'t become "does tasks" → 400, says who', r, 400, r.body.message.includes('TRo Vik'));
    u = await prisma.user.findUnique({ where: { id: vik.id } });
    check('…and nothing changed', r, 400, u.role === 'manager' && (await prisma.jobRole.findUnique({ where: { id: lead.id } })).access === 'head');
    check('someone with a team can\'t get a "does tasks" role → 400', await call('PATCH', `/users/${vik.id}`, a, { jobRoleId: dev.id }), 400);
    r = await call('PATCH', `/users/${devUser.id}`, a, { jobRoleId: lead.id });
    check('admin promotes: new role, same boss', r, 200, r.body.user?.role === 'manager' && r.body.user.reportsToId === vik.id);

    // ===== Deleting
    check('a role in use can\'t be deleted → 400', await call('DELETE', `/roles/${head.id}`, a), 400);
    check('an unused role can', await call('DELETE', `/roles/${tester.id}`, a), 200);
    check('unknown role → 404', await call('DELETE', `/roles/${tester.id}`, a), 404);
    r = await call('GET', '/roles', a);
    check('admin sees how many people have each role', r, 200, r.body.roles.find((x) => x.id === head.id)?.people === 1);
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    const del = await cleanup();
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${del.count} test users.`);
    await prisma.$disconnect();
  }
})();
