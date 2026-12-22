// Shared input checks, so every controller applies the same rules
const httpError = require('./httpError');

// Lengths match the database columns (VARCHAR(191) by default in Prisma + MySQL)
const LIMITS = { name: 100, email: 191, position: 100, title: 191, description: 5000 };

// Trimmed text with a maximum length. `required` → empty is an error; otherwise empty → null
function text(value, field, { required = false, max = LIMITS[field] || 191 } = {}) {
  const str = String(value ?? '').trim();
  if (!str) {
    if (required) throw httpError(400, `${capitalize(field)} is required`);
    return null;
  }
  if (str.length > max) throw httpError(400, `${capitalize(field)} must be ${max} characters or less`);
  return str;
}

// bcrypt only uses the first 72 bytes of a password — anything longer would be silently cut off
function password(value, field = 'Password') {
  const pw = String(value ?? '');
  if (pw.length < 8) throw httpError(400, `${field} must be at least 8 characters`);
  if (Buffer.byteLength(pw, 'utf8') > 72) throw httpError(400, `${field} is too long (max 72 characters)`);
  return pw;
}

const capitalize = (s) => s.charAt(0).toUpperCase() + s.slice(1);

module.exports = { text, password, LIMITS };
