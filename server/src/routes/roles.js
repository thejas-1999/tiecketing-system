const router = require('express').Router();
const auth = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const asyncHandler = require('../lib/asyncHandler');
const c = require('../controllers/roleController');

router.use(auth);

router.get('/', requireRole('admin', 'manager'), asyncHandler(c.list));
router.post('/', requireRole('admin'), asyncHandler(c.create));
router.patch('/:id', requireRole('admin'), asyncHandler(c.update));
router.delete('/:id', requireRole('admin'), asyncHandler(c.remove));

module.exports = router;
