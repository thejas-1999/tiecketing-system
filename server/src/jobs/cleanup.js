// Daily housekeeping at 03:00 IST: delete READ notifications older than 90 days,
// so the notifications table doesn't grow forever. Unread ones are always kept.
// (Sessions are never deleted — they are the attendance history.)
const cron = require('node-cron');
const prisma = require('../lib/prisma');

const KEEP_READ_DAYS = 90;

async function cleanupOldNotifications() {
  const cutoff = new Date(Date.now() - KEEP_READ_DAYS * 24 * 60 * 60 * 1000);
  const { count } = await prisma.notification.deleteMany({
    where: { isRead: true, createdAt: { lt: cutoff } },
  });
  if (count > 0) console.log(`🧹 Deleted ${count} read notification(s) older than ${KEEP_READ_DAYS} days`);
  return count;
}

function startCleanup() {
  cron.schedule('0 3 * * *', () => {
    cleanupOldNotifications().catch((err) => console.error('Cleanup failed:', err.message));
  }, { timezone: 'Asia/Kolkata' });
  console.log('🧹 Daily cleanup scheduled (03:00 IST)');
}

module.exports = { startCleanup, cleanupOldNotifications };
