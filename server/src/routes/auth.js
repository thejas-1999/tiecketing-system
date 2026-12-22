const router = require('express').Router();
const auth = require('../middleware/auth');
const asyncHandler = require('../lib/asyncHandler');
const c = require('../controllers/authController');
const { loginLimiter } = require('../middleware/loginLimiter');

router.post('/login', loginLimiter, asyncHandler(c.login));                // public (brute-force limited)
router.post('/logout', auth, asyncHandler(c.logout));                      // needs token
router.get('/me', auth, asyncHandler(c.me));                               // needs token
router.post('/heartbeat', auth, asyncHandler(c.heartbeat));                // needs token
router.post('/change-password', auth, asyncHandler(c.changePassword));     // needs token

module.exports = router;
