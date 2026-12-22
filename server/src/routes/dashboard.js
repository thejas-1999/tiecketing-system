const router = require('express').Router();
const auth = require('../middleware/auth');
const asyncHandler = require('../lib/asyncHandler');
const c = require('../controllers/dashboardController');

// All roles — the content adapts to who is asking
router.get('/', auth, asyncHandler(c.get));

module.exports = router;
