// API test: npm run test:api (the server must be running: npm run dev)
// The built website served from the same server (F6): page addresses, caching, security headers.
// Skipped (not failed) when the website hasn't been built yet: npm run build:client
const fs = require('fs');
const path = require('path');

const BASE = 'http://localhost:5000';
const dist = path.join(__dirname, '..', '..', 'client', 'dist');
let pass = 0, fail = 0;
function check(label, ok, info = '') {
  ok ? pass++ : fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${ok ? '' : '  → ' + info}`);
}
const get = (url, accept = 'text/html') => fetch(BASE + url, { headers: { Accept: accept } });

(async () => {
  try {
    if (!fs.existsSync(path.join(dist, 'index.html'))) {
      console.log('SKIP  website not built (npm run build:client)');
      return;
    }
    let r = await get('/');
    const html = await r.text();
    check('/ → the app (index.html), never cached', r.status === 200 && html.includes('<div id="root">') && r.headers.get('cache-control') === 'no-cache');

    for (const page of ['/tasks?task=12', '/users?show=free', '/attendance', '/some/deep/link']) {
      r = await get(page);
      check(`${page} → the app too (so links and refresh work)`, r.status === 200 && (await r.text()).includes('<div id="root">'));
    }

    const asset = fs.readdirSync(path.join(dist, 'assets')).find((f) => f.endsWith('.js'));
    r = await get(`/assets/${asset}`, '*/*');
    check('hashed asset files are cached for a year', r.status === 200 && /max-age=31536000/.test(r.headers.get('cache-control')));

    r = await get('/api/does-not-exist', 'application/json');
    check('unknown /api route is still a JSON 404', r.status === 404 && (await r.json()).message === 'Route not found');
    r = await get('/api/does-not-exist');
    check('…even when a browser asks for HTML', r.status === 404 && /json/.test(r.headers.get('content-type')));

    r = await get('/api/health', 'application/json');
    check('API still works', r.status === 200 && (await r.json()).status === 'ok');

    r = await get('/');
    const csp = r.headers.get('content-security-policy') || '';
    check('security headers: CSP, no framing, no sniffing, no "Express" banner',
      csp.includes("default-src 'self'") && csp.includes("frame-ancestors 'none'")
      && r.headers.get('x-frame-options') === 'DENY' && r.headers.get('x-content-type-options') === 'nosniff'
      && !r.headers.get('x-powered-by'));

    r = await get('/../server/.env');
    const body = await r.text();
    check("files outside the website folder can't be read (e.g. .env)", !body.includes('DATABASE_URL') && !body.includes('JWT_SECRET'));
  } catch (err) {
    fail++;
    console.error('CRASH', err);
  } finally {
    console.log(`\n${pass} passed, ${fail} failed.`);
  }
})();
