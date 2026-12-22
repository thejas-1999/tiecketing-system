// Creates (or updates) the first Admin account from values in .env
require('dotenv').config();
const bcrypt = require('bcryptjs');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

async function main() {
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;

  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD in .env before seeding.');
  }

  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 10);

  const admin = await prisma.user.upsert({
    where: { email: ADMIN_EMAIL.toLowerCase() },
    update: { role: 'admin', isActive: true },
    create: {
      name: ADMIN_NAME || 'Admin',
      email: ADMIN_EMAIL.toLowerCase(),
      passwordHash,
      role: 'admin',
      position: 'Administrator',
    },
  });

  console.log(`✅ Admin ready: ${admin.email} (id ${admin.id})`);
}

main()
  .catch((err) => {
    console.error('❌ Seed failed:', err.message);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
