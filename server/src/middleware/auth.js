const jwt = require('jsonwebtoken');
const prisma = require('../lib/prisma');

module.exports = async function auth(req, res, next) {
  try {
    // 1. Read the token from the header:  Authorization: Bearer <token>
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ message: 'Not logged in' });

    // 2. Check the token is real and not expired
    let payload;
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET);
    } catch {
      return res.status(401).json({ message: 'Session expired, please log in again' });
    }

    // 3. Load the user and their session from the database
    const user = await prisma.user.findUnique({ where: { id: payload.id } });
    const session = await prisma.session.findUnique({ where: { id: payload.sid } });

    if (!user || !user.isActive) {
      return res.status(401).json({ message: 'Account not found or deactivated' });
    }
    if (!session || session.logoutAt) {
      return res.status(401).json({ message: 'Session ended, please log in again' });
    }

    // 4. Save the user on the request so controllers can use it
    req.user = { id: user.id, name: user.name, role: user.role, canManagePeople: user.canManagePeople, sessionId: session.id };

    next(); // all good, continue to the controller
  } catch (err) {
    next(err);
  }
};