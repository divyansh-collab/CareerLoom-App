import { User } from '../models/index.js';
import { AppError } from '../utils/errors.js';
import { verifyAccessToken } from '../utils/tokens.js';

export async function protect(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    if (!token) {
      return next(new AppError('Authentication required.', 401, 'AUTH_REQUIRED'));
    }

    let decoded;
    try {
      decoded = verifyAccessToken(token);
    } catch {
      return next(new AppError('Invalid or expired access token.', 401, 'TOKEN_EXPIRED'));
    }

    const user = await User.findById(decoded.sub);
    if (!user) {
      return next(new AppError('Account no longer exists.', 401, 'USER_NOT_FOUND'));
    }
    if (user.status === 'suspended') {
      return next(
        new AppError(
          `Your account is suspended${user.suspensionReason ? `: ${user.suspensionReason}` : '.'}`,
          403,
          'ACCOUNT_SUSPENDED'
        )
      );
    }

    req.user = user;
    return next();
  } catch (err) {
    return next(err);
  }
}

export async function optionalAuth(req, res, next) {
  try {
    const authHeader = req.headers.authorization || '';
    const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
    if (!token) return next();
    const decoded = verifyAccessToken(token);
    const user = await User.findById(decoded.sub);
    if (user && user.status !== 'suspended') {
      req.user = user;
    }
  } catch {
    // Ignore invalid optional token
  }
  return next();
}

export function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return next(new AppError('Administrator access required.', 403, 'FORBIDDEN'));
  }
  return next();
}
