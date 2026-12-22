// Allow only certain roles to use a route. Always put it AFTER the auth middleware:
//   router.post('/users', auth, requireRole('admin', 'manager'), asyncHandler(c.create));
module.exports = (...allowedRoles) => (req, res, next) => {
  if (!req.user) return res.status(401).json({ message: 'Not logged in' });
  if (!allowedRoles.includes(req.user.role)) {
    return res.status(403).json({ message: 'You do not have permission to do this' });
  }
  next();
};
