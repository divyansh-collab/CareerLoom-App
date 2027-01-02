import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { User, Profile, Session, AuditLog } from '../models/index.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import {
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken,
  hashOpaqueToken,
  generateOpaqueToken,
  parseDurationMs,
  REFRESH_COOKIE_NAME,
  getRefreshCookieOptions,
} from '../utils/tokens.js';
import { generateUniqueSlug } from '../utils/slug.js';
import { sendMail } from '../services/mailService.js';
import { env } from '../config/env.js';

async function issueSessionTokens(user, req, res) {
  const accessToken = signAccessToken({ sub: String(user._id), role: user.role });
  const refreshToken = signRefreshToken({ sub: String(user._id), role: user.role });
  const tokenHash = hashOpaqueToken(refreshToken);

  await Session.create({
    userId: user._id,
    tokenHash,
    userAgent: String(req.headers['user-agent'] || 'Web Client').slice(0, 200),
    ip: String(req.ip || '').slice(0, 64),
    expiresAt: new Date(Date.now() + parseDurationMs(env.JWT_REFRESH_EXPIRES_IN)),
  });

  res.cookie(REFRESH_COOKIE_NAME, refreshToken, getRefreshCookieOptions());
  return { accessToken };
}

export async function formatAuthUser(user) {
  const profile = await Profile.findOne({ userId: user._id }).lean();
  const safeUser = user.toObject ? user.toObject() : { ...user };
  delete safeUser.passwordHash;
  delete safeUser.verifyTokenHash;
  delete safeUser.verifyTokenExpiresAt;
  delete safeUser.resetTokenHash;
  delete safeUser.resetTokenExpiresAt;
  return { user: safeUser, profile };
}

export const register = asyncHandler(async (req, res) => {
  const { firstName, lastName, email, password, headline, location, industry } = req.body;
  const normalizedEmail = email.toLowerCase().trim();
  const existing = await User.findOne({ email: normalizedEmail }).select('_id').lean();
  if (existing) {
    throw new AppError('An account with this email already exists.', 409, 'EMAIL_TAKEN');
  }

  const passwordHash = await bcrypt.hash(password, 12);
  const verifyToken = generateOpaqueToken(32);

  const user = await User.create({
    email: normalizedEmail,
    passwordHash,
    role: 'user', // Never accept role from request body
    isVerified: false,
    verifyTokenHash: hashOpaqueToken(verifyToken),
    verifyTokenExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
  });

  const slug = await generateUniqueSlug(Profile, `${firstName} ${lastName}`);
  await Profile.create({
    userId: user._id,
    firstName: firstName.trim(),
    lastName: lastName.trim(),
    fullName: `${firstName.trim()} ${lastName.trim()}`,
    slug,
    headline: headline?.trim() || 'Member at CareerLoom',
    location: location?.trim() || '',
    industry: industry?.trim() || 'Technology',
  });

  const verifyUrl = `${env.CLIENT_URL}/verify-email?token=${verifyToken}`;
  await sendMail({
    to: normalizedEmail,
    subject: `Verify your ${env.APP_NAME} account`,
    text: `Welcome to ${env.APP_NAME}! Confirm your email address using the link below.`,
    url: verifyUrl,
  });

  const { accessToken } = await issueSessionTokens(user, req, res);
  const payload = await formatAuthUser(user);

  res.status(201).json({
    success: true,
    accessToken,
    ...payload,
    ...(!env.isProd ? { devVerifyToken: verifyToken } : {}),
  });
});

