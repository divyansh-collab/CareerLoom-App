import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';

/**
 * Defense-in-depth CSRF protection for cookie-authenticated endpoints (/refresh, /logout).
 * Ensures cross-site requests from untrusted origins cannot silently rotate/revoke cookies.
 */
export function verifyTrustedOrigin(req, res, next) {
  const origin = req.headers.origin;
  if (!origin) {
    // Non-browser clients (curl, server-to-server, supertest) don't send Origin;
    // Referer check below handles edge cases if present.
    const referer = req.headers.referer;
    if (referer) {
      try {
        const refOrigin = new URL(referer).origin;
        if (!env.ALLOWED_ORIGINS.includes(refOrigin)) {
          return next(new AppError('Untrusted request origin.', 403, 'CSRF_ORIGIN_DENIED'));
        }
      } catch {
        return next(new AppError('Invalid referer header.', 403, 'CSRF_ORIGIN_DENIED'));
      }
    }
    return next();
  }

  if (!env.ALLOWED_ORIGINS.includes(origin)) {
    return next(new AppError('Untrusted request origin.', 403, 'CSRF_ORIGIN_DENIED'));
  }
  return next();
}
