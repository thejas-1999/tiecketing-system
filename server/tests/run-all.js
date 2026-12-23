// Runs every API test file in this folder, one after another.
// The server must be running (npm run dev). Test users end in @test.local and are deleted afterwards.
const { execFileSync } = require('child_process');
const path = require('path');

const files = ['users', 'tasks', 'multi-assign', 'notifications', 'deactivation', 'approval', 'delegation', 'hierarchy', 'roles', 'edge-cases', 'dashboard', 'availability', 'idle-alerts', 'admin-self', 'webapp'];
let failed = false;
for (const name of files) {
  console.log(`\n===== ${name} =====`);
  try {
    const out = execFileSync(process.execPath, [path.join(__dirname, `${name}.test.js`)], { encoding: 'utf8' });
    process.stdout.write(out);
    // Read only the summary line, e.g. '30 passed, 0 failed.'
    const summary = out.match(/^(\d+) passed, (\d+) failed/m);
    if (!summary || summary[2] !== '0') failed = true;
  } catch (err) {
    process.stdout.write(err.stdout || '');
    console.error(err.stderr || err.message);
    failed = true;
  }
}
console.log(failed ? '\n❌ Some tests failed' : '\n✅ All API tests passed');
process.exit(failed ? 1 : 0);
