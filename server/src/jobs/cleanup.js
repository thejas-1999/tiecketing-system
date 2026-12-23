// Daily housekeeping at 03:00 IST, so tables don't grow forever:
// - READ notifications older than 90 days (unread ones are always kept)
// - finished login sessions older than 30 days (only recent ones are needed)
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

const KEEP_SESSION_DAYS = 30;
async function cleanupOldSessions() {
  const cutoff = new Date(Date.now() - KEEP_SESSION_DAYS * 24 * 60 * 60 * 1000);
  const { count } = await prisma.session.deleteMany({ where: { logoutAt: { not: null, lt: cutoff } } });
  if (count > 0) console.log(`🧹 Deleted ${count} finished login session(s) older than ${KEEP_SESSION_DAYS} days`);
  return count;
}

function startCleanup() {
  cron.schedule('0 3 * * *', () => {
    cleanupOldNotifications().catch((err) => console.error('Cleanup failed:', err.message));
    cleanupOldSessions().catch((err) => console.error('Session cleanup failed:', err.message));
  }, { timezone: 'Asia/Kolkata' });
  console.log('🧹 Daily cleanup scheduled (03:00 IST)');
}

module.exports = { startCleanup, cleanupOldNotifications, cleanupOldSessions };
