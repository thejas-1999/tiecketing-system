// Serve the built React app (client/dist) from this same server, so the office needs only ONE
// program running and everyone opens http://<office-pc-ip>:5000 — no separate frontend server.
const fs = require('fs');
const path = require('path');
const express = require('express');

const DEFAULT_DIST = path.join(__dirname, '..', '..', '..', 'client', 'dist');

function serveWebApp(app, distDir = process.env.CLIENT_DIST || DEFAULT_DIST) {
  const indexFile = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexFile)) return false; // not built yet (development uses Vite on :5173)

  // Files in assets/ have a content hash in their name (index-4f8a2c.js) → safe to cache for a year.
  // index.html must never be cached, so a new version reaches everyone on their next refresh.
  app.use(express.static(distDir, {
    index: false,
    setHeaders(res, filePath) {
      if (filePath.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      else res.setHeader('Cache-Control', 'no-cache');
    },
  }));

  // Any other page address (/tasks, /users?show=free …) is a screen of the app → send index.html.
  // /api stays JSON (its 404 is handled separately).
  app.get(/^\/(?!api(\/|$)).*/, (req, res, next) => {
    if (!req.accepts('html')) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexFile);
  });
  return true;
}

module.exports = { serveWebApp, DEFAULT_DIST };
