const prisma = require('../lib/prisma');
const httpError = require('../lib/httpError');

// Everyone only ever sees THEIR OWN notifications (recipientId = me)

// GET /api/notifications  → newest first.  ?unread=true  ?limit=50 (max 100)
exports.list = async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 100);
  const where = { recipientId: req.user.id };
  if (req.query.unread === 'true') where.isRead = false;

  const [notifications, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where,
      include: { task: { select: { id: true, title: true, status: true, deadline: true } } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit,
    }),
    prisma.notification.count({ where: { recipientId: req.user.id, isRead: false } }),
  ]);
  res.json({ notifications, unreadCount });
};

// GET /api/notifications/unread-count → small + fast, the frontend bell polls this every minute
exports.unreadCount = async (req, res) => {
  const unreadCount = await prisma.notification.count({
    where: { recipientId: req.user.id, isRead: false },
  });
  res.json({ unreadCount });
};

// PATCH /api/notifications/:id/read → mark one as read
exports.markRead = async (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'Invalid id');

  // updateMany with recipientId → you can't mark someone else's notification
  const result = await prisma.notification.updateMany({
    where: { id, recipientId: req.user.id },
    data: { isRead: true },
  });
  if (result.count === 0) throw httpError(404, 'Notification not found');
  res.json({ message: 'Marked as read' });
};

// PATCH /api/notifications/read-all → mark all of mine as read
exports.markAllRead = async (req, res) => {
  const result = await prisma.notification.updateMany({
    where: { recipientId: req.user.id, isRead: false },
    data: { isRead: true },
  });
  res.json({ message: `Marked ${result.count} notification(s) as read` });
};
