require('dotenv').config();
const os = require('os');
const express = require('express');
const cors = require('cors');
const prisma = require('./lib/prisma');
const { startSessionCloser } = require('./jobs/sessionCloser');
const { startOverdueChecker } = require('./jobs/overdueChecker');
const { startCleanup } = require('./jobs/cleanup');
const { startIdleChecker } = require('./jobs/idleChecker');
const { serveWebApp } = require('./lib/webApp');

// ---- Check required settings before anything else ----
const secret = process.env.JWT_SECRET || '';
if (!secret) {
  console.error('❌ JWT_SECRET is missing in .env — the server cannot sign login tokens. Add it and restart.');
  process.exit(1);
}
const production = process.env.NODE_ENV === 'production';
if (secret.length < 32 || secret.startsWith('change-this')) {
  const how = "   Generate one with:  node -e \"console.log(require('crypto').randomBytes(48).toString('hex'))\"";
  if (production) {
    // Anyone who knows the example secret could make their own admin login token — refuse to run
    console.error('❌ JWT_SECRET is weak or still the example value. Set a long random one in .env, then start again.');
    console.error(how);
    process.exit(1);
  }
  console.warn('⚠️  JWT_SECRET is weak or still the example value. Set a long random one in .env before real use.');
  console.warn(how);
}

const app = express();
const PORT = process.env.PORT || 5000;
const HOST = '0.0.0.0'; // listen on the office network, not just localhost

app.disable('x-powered-by'); // don't advertise "Express" in every response
// Behind a cloud proxy (e.g. Render): use the visitor's real address for the login limiter
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY) || 1);

// Browser security headers: only load our own files, never be shown inside another site's frame
// (stops "clickjacking"), and don't guess file types.
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "img-src 'self' data:",
    "connect-src 'self'", "font-src 'self'", "object-src 'none'", "base-uri 'self'", "frame-ancestors 'none'", "form-action 'self'",
  ].join('; '));
  next();
});
app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(',') || true, credentials: true }));
app.use(express.json({ limit: '100kb' }));

// ---- Routes ----
app.use('/api/health', require('./routes/health'));
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/notifications', require('./routes/notifications'));
app.use('/api/attendance', require('./routes/attendance'));
app.use('/api/dashboard', require('./routes/dashboard'));
app.use('/api/reports', require('./routes/reports'));

// ---- 404 for unknown API routes ----
app.use('/api', (req, res) => res.status(404).json({ message: 'Route not found' }));

// ---- The website itself (client/dist), if it has been built ----
const webAppServed = serveWebApp(app);

// ---- Error handler ----
app.use((err, req, res, next) => {
  // Body is not valid JSON (e.g. a missing quote or comma)
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({ message: 'Request body is not valid JSON' });
  }
  if (err.type === 'entity.too.large') {
    return res.status(413).json({ message: 'Request body is too large' });
  }
  // Duplicate value in a unique column (e.g. two requests with the same email at once)
  if (err.code === 'P2002') return res.status(409).json({ message: 'That value is already in use' });
  // A value longer than its database column (safety net — controllers check lengths first)
  if (err.code === 'P2000') return res.status(400).json({ message: 'One of the values is too long' });

  const status = err.status || err.statusCode || 500;
  // Our own errors (httpError) have safe messages; for unexpected crashes don't leak internals
  if (status >= 500) {
    console.error(err);
    return res.status(status).json({ message: 'Server error' });
  }
  res.status(status).json({ message: err.message, ...err.details });
});

// ---- Start / stop ----
let server;

async function start() {
  try {
    await prisma.$connect();
    console.log('✅ Database connected');
    startSessionCloser();
    startOverdueChecker();
    startCleanup();
    startIdleChecker();
    server = app.listen(PORT, HOST, () => {
      console.log(`🚀 ${webAppServed ? 'App' : 'API'} running on http://localhost:${PORT}`);
      // The addresses colleagues type in their browser (this PC's network addresses)
      const lan = Object.values(os.networkInterfaces()).flat()
        .filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
      for (const ip of lan) console.log(`   On the network:  http://${ip}:${PORT}`);
      if (!webAppServed) console.log('   (Website not built — run "npm run build:client" to serve it from here too.)');
    });
  } catch (err) {
    console.error('❌ Could not connect to the database:', err.message);
    process.exit(1);
  }
}

// Ctrl+C / service stop: finish open requests, close the DB connection, then exit
async function shutdown(signal) {
  console.log(`\n${signal} received — shutting down...`);
  const force = setTimeout(() => process.exit(1), 10000).unref(); // give up after 10 s
  if (server) await new Promise((resolve) => server.close(resolve));
  await prisma.$disconnect();
  clearTimeout(force);
  process.exit(0);
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// Log anything that slipped through instead of dying silently
process.on('unhandledRejection', (err) => console.error('Unhandled promise rejection:', err));

start();
