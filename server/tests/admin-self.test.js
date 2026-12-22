// API test: npm run test:api (the server must be running: npm run dev)
// The admin manages their OWN account: name, email, job title, password — and what stays locked.
// Uses a temporary second admin (…@test.local), so the real admin account is never touched.
const path = require('path');
const serverDir = process.argv[2] || path.join(__dirname, '..');
require(path.join(serverDir, 'node_modules/dotenv')).config({ path: path.join(serverDir, '.env') });
const bcrypt = require(path.join(serverDir, 'node_modules/bcryptjs'));
const prisma = require(path.join(serverDir, 'src/lib/prisma'));

const BASE = 'http://localhost:5000/api';
const P = 'Admin@Test1', P2 = 'Admin@Test2';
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
  await prisma.session.deleteMany({ where: { user: { email: t } } });
  return prisma.user.deleteMany({ where: { email: t } });
};

(async () => {
  try {
    await cleanup();
    const me = await prisma.user.create({
      data: { name: 'Temp Admin', email: 'self.admin@test.local', role: 'admin', passwordHash: await bcrypt.hash(P, 10) },
    });
    const first = (await call('POST', '/auth/login', null, { email: me.email, password: P })).body.token;
    const second = (await call('POST', '/auth/login', null, { email: me.email, password: P })).body.token; // "another PC"

    // Details
    let r = await call('PATCH', `/users/${me.id}`, first, { name: 'Principal Office', position: 'Head of Admin', email: 'Principal.Self@TEST.local' });
    check('admin edits own name, job title and email', r, 200,
      r.body.user?.name === 'Principal Office' && r.body.user?.position === 'Head of Admin' && r.body.user?.email === 'principal.self@test.local');
    r = await call('GET', '/auth/me', first);
    check('…and /auth/me (the menu) shows the new details', r, 200, r.body.user?.name === 'Principal Office');
    r = await call('PATCH', `/users/${me.id}`, first, { role: 'employee' });
    check("own role can't be changed (the admin stays admin)", r, 400);
    r = await call('PATCH', `/users/${me.id}`, first, { isActive: false });
    check("own account can't be deactivated", r, 400);
    r = await call('PATCH', `/users/${me.id}`, first, { name: '   ' });
    check('empty name refused', r, 400);

    // Password
    r = await call('POST', '/auth/change-password', first, { currentPassword: 'wrong-one', newPassword: P2 });
    check('wrong current password refused', r, 400);
    r = await call('POST', '/auth/change-password', first, { currentPassword: P, newPassword: 'short' });
    check('too-short new password refused', r, 400);
    r = await call('POST', '/auth/change-password', first, { currentPassword: P, newPassword: P2 });
    check('admin changes own password', r, 200);
    r = await call('GET', '/auth/me', first);
    check('…this PC stays logged in', r, 200);
    r = await call('GET', '/auth/me', second);
    check('…the other PC is logged out', r, 401);
    r = await call('POST', '/auth/login', null, { email: 'principal.self@test.local', password: P });
    check('old password no longer works', r, 401);
    r = await call('POST', '/auth/login', null, { email: 'principal.self@test.local', password: P2 });
    check('new password + new email log in', r, 200, !!r.body.token);
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    const { count } = await cleanup();
    console.log(`\n${pass} passed, ${fail} failed. Cleaned up ${count} test user(s).`);
    await prisma.$disconnect();
  }
})();
