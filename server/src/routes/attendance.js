const router = require('express').Router();
const auth = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const asyncHandler = require('../lib/asyncHandler');
const c = require('../controllers/attendanceController');

// All need a login. Whose attendance you see is decided in the controller:
// admin → everyone, manager → self + team, employee → self only.
router.use(auth);

router.get('/online', requireRole('admin', 'manager'), asyncHandler(c.online));
router.get('/summary', asyncHandler(c.summary));
router.get('/sessions', asyncHandler(c.sessions));

module.exports = router;
