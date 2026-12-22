// An error with an HTTP status code. Optional `details` are added to the JSON response,
// e.g. httpError(409, 'User has open tasks', { code: 'OPEN_TASKS', openTasks: [...] })
module.exports = (status, message, details) => {
  const err = new Error(message);
  err.status = status;
  if (details) err.details = details;
  return err;
};
