// Emergency: the admin forgot their password.
//   1. Put a new temporary password in ADMIN_PASSWORD in .env (ADMIN_EMAIL = the admin's login email)
//   2. npm run admin:reset-password
// Sets that password on the admin account, logs it out everywhere. Change it again after logging in.
require('dotenv').config();
const bcrypt = require('bcryptjs');
const prisma = require('../src/lib/prisma');

(async () => {
  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || '');
  if (!email || password.length < 8) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD (8+ characters) in .env first.');
  const admin = await prisma.user.findUnique({ where: { email } });
  if (!admin || admin.role !== 'admin') throw new Error(`No admin account with the email ${email}.`);
  await prisma.$transaction([
    prisma.user.update({ where: { id: admin.id }, data: { passwordHash: await bcrypt.hash(password, 10), isActive: true } }),
    prisma.session.updateMany({ where: { userId: admin.id, logoutAt: null }, data: { logoutAt: new Date(), logoutType: 'auto' } }),
  ]);
  console.log(`✅ Password reset for ${email}. Log in with the password from .env, then change it (key icon).`);
})()
  .catch((err) => { console.error('❌', err.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
