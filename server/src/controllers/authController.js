const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');
const httpError = require('../lib/httpError');
const validate = require('../lib/validate');
const { recordFailure, clearFailures } = require('../middleware/loginLimiter');

// Used when the email doesn't exist, so a wrong email takes as long as a wrong password
// (otherwise the response time would reveal which emails are real)
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

exports.login = async (req, res) => {
  // 1. Read email + password from the request body
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!email || !password) throw httpError(400, 'Email and password are required');

  // 2. Find the user in the database
  const user = await prisma.user.findUnique({ where: { email } });

  // 3. Check the password against the stored hash (always run bcrypt — same timing either way)
  const passwordOk = await bcrypt.compare(password, user ? user.passwordHash : DUMMY_HASH);
  if (!user || !passwordOk) {
    recordFailure(req); // counts towards the brute-force limit
    throw httpError(401, 'Invalid email or password');
  }
  clearFailures(req);
  if (!user.isApproved) throw httpError(403, "Your account is waiting for the admin's approval. Try again once it's approved.");
  if (!user.isActive) throw httpError(403, 'Your account has been deactivated');

  // 4. Start a login session (logout, "online now" and idle alerts use it)
  const session = await prisma.session.create({ data: { userId: user.id } });

  // 5. Create the login token
  const token = jwt.sign(
    { id: user.id, sid: session.id },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '12h' }
  );

  // 6. Send back the token + user (without the password hash)
  const { passwordHash, ...safeUser } = user;
  res.json({ token, user: safeUser });
};

// POST /api/auth/logout → save the LOGOUT TIME
exports.logout = async (req, res) => {
  await prisma.session.update({
    where: { id: req.user.sessionId },
    data: { logoutAt: new Date(), logoutType: 'manual' },
  });
  res.json({ message: 'Logged out' });
};

// GET /api/auth/me → who is logged in right now
exports.me = async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  const { passwordHash, ...safeUser } = user;
  res.json({ user: safeUser });
};

// POST /api/auth/heartbeat → "I'm still here" (frontend calls this every 60 s)
// If the pings stop (browser closed), the session closer job logs the user out.
exports.heartbeat = async (req, res) => {
  await prisma.session.update({
    where: { id: req.user.sessionId },
    data: { lastSeenAt: new Date() },
  });
  res.json({ ok: true });
};

// POST /api/auth/change-password → { currentPassword, newPassword }
exports.changePassword = async (req, res) => {
  const currentPassword = String(req.body.currentPassword || '');
  const newPassword = String(req.body.newPassword || '');
  if (!currentPassword || !newPassword) {
    throw httpError(400, 'Current password and new password are required');
  }
  validate.password(newPassword, 'New password');
  if (newPassword === currentPassword) {
    throw httpError(400, 'New password must be different from the current one');
  }

  const user = await prisma.user.findUnique({ where: { id: req.user.id } });
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw httpError(400, 'Current password is incorrect');
  }

  // Save the new password and log out every OTHER session (other PCs / tabs) — this one stays
  const passwordHash = await bcrypt.hash(newPassword, 10);
  await prisma.$transaction([
    prisma.user.update({ where: { id: user.id }, data: { passwordHash } }),
    prisma.session.updateMany({
      where: { userId: user.id, logoutAt: null, id: { not: req.user.sessionId } },
      data: { logoutAt: new Date(), logoutType: 'auto' },
    }),
  ]);
  res.json({ message: 'Password changed. You were logged out on your other devices.' });
};