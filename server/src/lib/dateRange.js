// ?from=YYYY-MM-DD&to=YYYY-MM-DD → a range of IST days (both included), validated
const httpError = require('./httpError');
const ist = require('./istTime');

// defaultFrom: a function (to) => from, e.g. ist.startOfMonth. Without it, the default is one day.
function parseRange(query, { defaultFrom, maxDays = 92 } = {}) {
  const to = query.to || ist.todayIST();
  const from = query.from || (defaultFrom ? defaultFrom(to) : to);
  if (!ist.isValidDate(from) || !ist.isValidDate(to)) {
    throw httpError(400, 'Dates must be real dates in the form YYYY-MM-DD');
  }
  if (from > to) throw httpError(400, '"from" must be on or before "to"');
  if (ist.daysBetween(from, to) + 1 > maxDays) {
    throw httpError(400, `Date range can be at most ${maxDays} days`);
  }
  return {
    from,
    to,
    start: ist.istDayStart(from), // first moment of "from" (IST)
    end: ist.istDayStart(ist.addDays(to, 1)), // first moment AFTER "to" (IST)
  };
}

module.exports = { parseRange };
