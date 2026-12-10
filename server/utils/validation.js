const { z } = require('zod');

const panRegex = /^[A-Z]{5}[0-9]{4}[A-Z]$/;
const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

function parseBody(schema, body) {
  const result = schema.safeParse(body);
  if (!result.success) {
    const issues = result.error.issues.map((i) => `${i.path.join('.') || 'field'}: ${i.message}`);
    const err = new Error(issues.join('; '));
    err.status = 400;
    err.details = issues;
    throw err;
  }
  return result.data;
}

module.exports = {
  z,
  panRegex,
  isoDateRegex,
  parseBody
};
