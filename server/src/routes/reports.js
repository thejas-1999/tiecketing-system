const router = require('express').Router();
const auth = require('../middleware/auth');
const asyncHandler = require('../lib/asyncHandler');
const c = require('../controllers/reportController');

// All roles: admin → everyone · manager → self + team · employee → self.  Add ?format=csv for Excel.
router.use(auth);

router.get('/tasks', asyncHandler(c.taskSummary));
router.get('/task-list', asyncHandler(c.taskList));
router.get('/trend', asyncHandler(c.trend));

module.exports = router;
