const router = require('express').Router();
const auth = require('../middleware/auth');
const requireRole = require('../middleware/requireRole');
const asyncHandler = require('../lib/asyncHandler');
const c = require('../controllers/userController');
const availability = require('../controllers/availabilityController');

// Every route here: must be logged in AND be an admin or manager (employees get 403).
// What each role may do exactly is checked inside the controller.
router.use(auth, requireRole('admin', 'manager'));

router.get('/', asyncHandler(c.list));
// Before '/:id' — otherwise "availability" would be read as a user id
router.get('/availability', asyncHandler(availability.availability)); // who has no unfinished tasks
router.get('/:id', asyncHandler(c.getOne));
router.post('/', asyncHandler(c.create));
router.patch('/:id', asyncHandler(c.update));
router.post('/:id/reset-password', asyncHandler(c.resetPassword));
router.get('/:id/deactivation-check', asyncHandler(c.deactivationCheck)); // warning before deactivating
router.post('/:id/reassign-tasks', asyncHandler(c.reassignTasks));        // move open tasks to someone else
router.post('/:id/approve', requireRole('admin'), asyncHandler(c.approve)); // employee added by a manager
router.post('/:id/reject', requireRole('admin'), asyncHandler(c.reject));

module.exports = router;
