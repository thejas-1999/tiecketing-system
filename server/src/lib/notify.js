// Helpers for creating notifications (the bell 🔔)
const prisma = require('./prisma');

const MAX_MESSAGE = 500; // matches the notifications.message column

// Send the same notification to several people.
// - removes duplicates and empty ids (e.g. manager and assigner are the same person)
// - skips deactivated users (nobody would ever read it)
// - pass `db` = a transaction (tx) so the notification is saved together with the task change
async function notify(recipientIds, { type, message, taskId = null }, db = prisma) {
  const unique = [...new Set(recipientIds.filter(Boolean))];
  if (unique.length === 0) return 0;

  const active = await db.user.findMany({
    where: { id: { in: unique }, isActive: true },
    select: { id: true },
  });
  if (active.length === 0) return 0;

  const text = message.length > MAX_MESSAGE ? `${message.slice(0, MAX_MESSAGE - 1)}…` : message;
  const result = await db.notification.createMany({
    data: active.map(({ id }) => ({ recipientId: id, type, message: text, taskId })),
  });
  return result.count;
}

// Ids of the active admin(s) — the fallback recipient when nobody else is responsible
async function adminIds(db = prisma) {
  const admins = await db.user.findMany({ where: { role: 'admin', isActive: true }, select: { id: true } });
  return admins.map((a) => a.id);
}

// Dates in notification text are shown in IST, e.g. "31 Dec 2026, 6:00 pm"
function formatIST(date) {
  return new Date(date).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

module.exports = { notify, adminIds, formatIST };
