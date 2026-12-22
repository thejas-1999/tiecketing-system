// CSV export that opens cleanly in Excel
const httpError = require('./httpError');
const { formatISTDateTime } = require('./istTime');

const BOM = '\uFEFF'; // tells Excel the file is UTF-8 (so names like "José" or "₹" show correctly)

function cell(value) {
  if (value === null || value === undefined) return '';
  let text = value instanceof Date ? formatISTDateTime(value) : String(value);
  // Formula safety: a cell starting with = + - @ would run as a formula in Excel
  // (e.g. a task titled =HYPERLINK(...)). A leading ' makes Excel show it as plain text.
  if (typeof value === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  // Quote cells containing commas, quotes or line breaks
  if (/[",\r\n]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

// columns: [{ label: 'Name', value: 'name' | (row) => ... }]
function toCsv(columns, rows) {
  const header = columns.map((c) => cell(c.label)).join(',');
  const lines = rows.map((row) =>
    columns.map((c) => cell(typeof c.value === 'function' ? c.value(row) : row[c.value])).join(','));
  return `${BOM}${[header, ...lines].join('\r\n')}\r\n`;
}

function sendCsv(res, filename, columns, rows) {
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(toCsv(columns, rows));
}

// ?format=csv → true · ?format=json or nothing → false · anything else → 400
function wantsCsv(req) {
  const format = req.query.format || 'json';
  if (!['json', 'csv'].includes(format)) throw httpError(400, 'format must be json or csv');
  return format === 'csv';
}

module.exports = { toCsv, sendCsv, wantsCsv };
