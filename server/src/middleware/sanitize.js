const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function sanitizeValue(value, depth = 0) {
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeValue(item, depth + 1));
  }
  const clean = {};
  for (const [key, val] of Object.entries(value)) {
    // Strip MongoDB operators ($gt, $ne, $where, etc.), dotted keys, and prototype-pollution keys
    if (FORBIDDEN_KEYS.has(key) || key.startsWith('$') || key.includes('.')) {
      continue;
    }
    clean[key] = sanitizeValue(val, depth + 1);
  }
  return clean;
}

export function mongoSanitize(req, res, next) {
  if (req.body && typeof req.body === 'object') req.body = sanitizeValue(req.body);
  if (req.query && typeof req.query === 'object') req.query = sanitizeValue(req.query);
  if (req.params && typeof req.params === 'object') req.params = sanitizeValue(req.params);
  next();
}
