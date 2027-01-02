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

export const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body;
  const user = await User.findOne({ email: email.toLowerCase().trim() }).select('+passwordHash');
  const valid = user ? await bcrypt.compare(password, user.passwordHash) : false;
  if (!user || !valid) {
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }
  if (user.status === 'suspended') {
    throw new AppError(
      `Account suspended${user.suspensionReason ? `: ${user.suspensionReason}` : '.'}`,
      403,
      'ACCOUNT_SUSPENDED'
    );
  }

  user.lastSeen = new Date();
  await user.save();

  const { accessToken } = await issueSessionTokens(user, req, res);
  const payload = await formatAuthUser(user);

  res.json({ success: true, accessToken, ...payload });
});

export const refresh = asyncHandler(async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE_NAME];
  if (!token || typeof token !== 'string') {
    throw new AppError('Refresh token missing.', 401, 'NO_REFRESH_TOKEN');
  }

  let decoded;
  try {
    decoded = verifyRefreshToken(token);
  } catch {
    res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
    throw new AppError('Refresh token expired or invalid.', 401, 'INVALID_REFRESH_TOKEN');
  }

  const tokenHash = hashOpaqueToken(token);
  // Atomic rotation: only ONE request can revoke an active session token
  const rotatedSession = await Session.findOneAndUpdate(
    { tokenHash, revokedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { revokedAt: new Date() } },
    { new: true }
  );

  if (!rotatedSession) {
    // Reuse detection: if a previously revoked token is replayed, revoke ALL sessions for this user
    await Session.updateMany({ userId: decoded.sub, revokedAt: null }, { $set: { revokedAt: new Date() } });
    res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
    throw new AppError('Session revoked. Please sign in again.', 401, 'SESSION_REVOKED');
  }

  const user = await User.findById(decoded.sub);
  if (!user || user.status === 'suspended') {
    res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
    throw new AppError('Account unavailable.', 401, 'UNAUTHORIZED');
  }

  const { accessToken } = await issueSessionTokens(user, req, res);
  const payload = await formatAuthUser(user);
  res.json({ success: true, accessToken, ...payload });
});

export const logout = asyncHandler(async (req, res) => {
  const token = req.cookies?.[REFRESH_COOKIE_NAME];
  if (token && typeof token === 'string') {
    await Session.updateOne({ tokenHash: hashOpaqueToken(token) }, { $set: { revokedAt: new Date() } });
  }
  res.clearCookie(REFRESH_COOKIE_NAME, { path: '/api/auth' });
  res.json({ success: true, message: 'Signed out successfully.' });
});

export const me = asyncHandler(async (req, res) => {
  const payload = await formatAuthUser(req.user);
  res.json({ success: true, ...payload });
});

export const verifyEmail = asyncHandler(async (req, res) => {
  const { token } = req.body;
  const user = await User.findOne({
    verifyTokenHash: hashOpaqueToken(token),
    verifyTokenExpiresAt: { $gt: new Date() },
  }).select('+verifyTokenHash +verifyTokenExpiresAt');

  if (!user) {
    throw new AppError('Verification link is invalid or expired.', 400, 'INVALID_TOKEN');
  }

  user.isVerified = true;
  user.verifyTokenHash = undefined;
  user.verifyTokenExpiresAt = undefined;
  await user.save();

  res.json({ success: true, message: 'Email verified successfully.' });
});

export const forgotPassword = asyncHandler(async (req, res) => {
  const email = req.body.email.toLowerCase().trim();
  const user = await User.findOne({ email });
  let devResetToken;
  if (user) {
    const rawToken = generateOpaqueToken(32);
    user.resetTokenHash = hashOpaqueToken(rawToken);
    user.resetTokenExpiresAt = new Date(Date.now() + 60 * 60 * 1000);
    await user.save();
    devResetToken = rawToken;
    await sendMail({
      to: email,
      subject: `Reset your ${env.APP_NAME} password`,
      text: 'Use this link within 1 hour to reset your password.',
      url: `${env.CLIENT_URL}/reset-password?token=${rawToken}`,
    });
  }
  res.json({
    success: true,
    message: 'If an account matches that email, a reset link has been sent.',
    ...(!env.isProd && devResetToken ? { devResetToken } : {}),
  });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const { token, newPassword } = req.body;
  const user = await User.findOne({
    resetTokenHash: hashOpaqueToken(token),
    resetTokenExpiresAt: { $gt: new Date() },
  }).select('+resetTokenHash +resetTokenExpiresAt');

  if (!user) {
    throw new AppError('Reset link is invalid or expired.', 400, 'INVALID_TOKEN');
  }

  user.passwordHash = await bcrypt.hash(newPassword, 12);
  user.resetTokenHash = undefined;
  user.resetTokenExpiresAt = undefined;
  await user.save();

  await Session.updateMany({ userId: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });

  res.json({ success: true, message: 'Password updated. Please sign in.' });
});

export const changePassword = asyncHandler(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const user = await User.findById(req.user._id).select('+passwordHash');
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) {
    throw new AppError('Current password is incorrect.', 400, 'INVALID_PASSWORD');
  }
  user.passwordHash = await bcrypt.hash(newPassword, 12);
  await user.save();

  // Revoke all existing sessions and issue a fresh cookie for this device
  await Session.updateMany({ userId: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
  const { accessToken } = await issueSessionTokens(user, req, res);

  res.json({ success: true, accessToken, message: 'Password changed. Other devices have been signed out.' });
});

export const updateSettings = asyncHandler(async (req, res) => {
  const { privacy, notifications, theme } = req.body;
  const user = await User.findById(req.user._id);
  if (privacy) user.settings.privacy = { ...user.settings.privacy.toObject(), ...privacy };
  if (notifications) user.settings.notifications = { ...user.settings.notifications.toObject(), ...notifications };
  if (theme) user.settings.theme = theme;
  await user.save();
  const payload = await formatAuthUser(user);
  res.json({ success: true, ...payload });
});

export const toggleBlockUser = asyncHandler(async (req, res) => {
  const targetId = req.params.userId;
  if (!mongoose.Types.ObjectId.isValid(targetId)) {
    throw new AppError('Invalid user identifier.', 400, 'INVALID_ID');
  }
  if (String(targetId) === String(req.user._id)) {
    throw new AppError('You cannot block yourself.', 400, 'INVALID_ACTION');
  }
  const targetExists = await User.exists({ _id: targetId });
  if (!targetExists) throw new AppError('User not found.', 404);

  const user = await User.findById(req.user._id);
  const exists = user.blockedUsers.some((id) => String(id) === String(targetId));
  if (exists) {
    user.blockedUsers = user.blockedUsers.filter((id) => String(id) !== String(targetId));
  } else {
    user.blockedUsers.push(targetId);
  }
  await user.save();
  res.json({ success: true, blocked: !exists, blockedUsers: user.blockedUsers });
});

export const toggleMuteUser = asyncHandler(async (req, res) => {
  const targetId = req.params.userId;
  if (!mongoose.Types.ObjectId.isValid(targetId)) {
    throw new AppError('Invalid user identifier.', 400, 'INVALID_ID');
  }
  if (String(targetId) === String(req.user._id)) {
    throw new AppError('You cannot mute yourself.', 400, 'INVALID_ACTION');
  }
  const targetExists = await User.exists({ _id: targetId });
  if (!targetExists) throw new AppError('User not found.', 404);

  const user = await User.findById(req.user._id);
  const exists = user.mutedUsers.some((id) => String(id) === String(targetId));
  if (exists) {
    user.mutedUsers = user.mutedUsers.filter((id) => String(id) !== String(targetId));
  } else {
    user.mutedUsers.push(targetId);
  }
  await user.save();
  res.json({ success: true, muted: !exists, mutedUsers: user.mutedUsers });
});

export const getBlockedAndMuted = asyncHandler(async (req, res) => {
  const [blockedProfiles, mutedProfiles] = await Promise.all([
    Profile.find({ userId: { $in: req.user.blockedUsers || [] } })
      .select('userId fullName slug avatarUrl headline')
      .lean(),
    Profile.find({ userId: { $in: req.user.mutedUsers || [] } })
      .select('userId fullName slug avatarUrl headline')
      .lean(),
  ]);
  res.json({ success: true, blocked: blockedProfiles, muted: mutedProfiles });
});

export const listSessions = asyncHandler(async (req, res) => {
  const sessions = await Session.find({
    userId: req.user._id,
    revokedAt: null,
    expiresAt: { $gt: new Date() },
  })
    .sort({ createdAt: -1 })
    .select('userAgent ip createdAt expiresAt')
    .lean();
  res.json({ success: true, sessions });
});

export const revokeSession = asyncHandler(async (req, res) => {
  const { sessionId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(sessionId)) {
    throw new AppError('Invalid session identifier.', 400, 'INVALID_ID');
  }
  await Session.updateOne(
    { _id: sessionId, userId: req.user._id },
    { $set: { revokedAt: new Date() } }
  );
  res.json({ success: true, message: 'Session revoked.' });
});

export const upgradePremium = asyncHandler(async (req, res) => {
  // Block unpaid self-upgrades in production unless explicitly enabled for demos
  if (!env.ALLOW_DEMO_PREMIUM) {
    throw new AppError(
      'Plan upgrades require verified billing in production.',
      403,
      'BILLING_REQUIRED'
    );
  }
  const { tier } = req.body;
  const user = await User.findById(req.user._id);
  user.premiumTier = tier;
  user.inMailCredits = tier === 'recruiter' ? 50 : tier === 'pro' ? 15 : 3;
  await user.save();
  await AuditLog.create({
    actorId: user._id,
    action: 'premium_tier_changed',
    targetType: 'user',
    targetId: user._id,
    meta: { tier },
  });
  const payload = await formatAuthUser(user);
  res.json({ success: true, ...payload, message: `Switched to CareerLoom ${tier.toUpperCase()} (demo mode).` });
});
