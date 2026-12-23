const router = require('express').Router();
const auth = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const asyncHandler = require('../lib/asyncHandler');
const c = require('../controllers/taskController');

// Everyone must be logged in. Which tasks each role sees / changes is checked in the controller.
router.use(auth);

router.get('/', asyncHandler(c.list));                                       // all roles
router.get('/:id', asyncHandler(c.getOne));                                  // all roles
router.patch('/:id/status', asyncHandler(c.updateStatus));                   // all roles
router.post('/', requireRole('admin', 'manager'), asyncHandler(c.create));
router.post('/:id/delegate', requireRole('manager'), asyncHandler(c.delegate)); // pass a given task to the team
router.patch('/:id', requireRole('admin', 'manager'), asyncHandler(c.update));
router.delete('/:id', requireRole('admin', 'manager'), asyncHandler(c.remove));

module.exports = router;
