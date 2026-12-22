const router = require('express').Router();
const auth = require('../middleware/auth');
const asyncHandler = require('../lib/asyncHandler');
const c = require('../controllers/notificationController');

// All roles; everyone sees only their own notifications
router.use(auth);

router.get('/', asyncHandler(c.list));
router.get('/unread-count', asyncHandler(c.unreadCount));
router.patch('/read-all', asyncHandler(c.markAllRead));
router.patch('/:id/read', asyncHandler(c.markRead));

module.exports = router;
