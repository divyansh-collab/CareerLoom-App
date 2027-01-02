import { Report, AuditLog, User, Session, Profile, Post, Job, Company, Group, Comment } from '../models/index.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { disconnectUserSockets } from '../socket/index.js';

export const submitReport = asyncHandler(async (req, res) => {
  const { targetType, targetId, reason, details = '' } = req.body;
  const report = await Report.create({
    reporterId: req.user._id,
    targetType,
    targetId,
    reason,
    details,
  });
  res.status(201).json({ success: true, report, message: 'Report submitted for review.' });
});

export const getAdminOverview = asyncHandler(async (req, res) => {
  const [usersCount, postsCount, jobsCount, companiesCount, groupsCount, openReportsCount] =
    await Promise.all([
      User.countDocuments(),
      Post.countDocuments({ isDeleted: false }),
      Job.countDocuments(),
      Company.countDocuments(),
      Group.countDocuments(),
      Report.countDocuments({ status: 'open' }),
    ]);

  res.json({
    success: true,
    metrics: { usersCount, postsCount, jobsCount, companiesCount, groupsCount, openReportsCount },
  });
});

export const listReports = asyncHandler(async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const filter = ['open', 'reviewed', 'dismissed', 'action_taken'].includes(status) ? { status } : {};
  const reports = await Report.find(filter).sort({ createdAt: -1 }).limit(100).lean();
  const reporterIds = [...new Set(reports.map((r) => String(r.reporterId)))];
  const profiles = reporterIds.length
    ? await Profile.find({ userId: { $in: reporterIds } }).select('userId fullName slug avatarUrl').lean()
    : [];
  const pMap = new Map(profiles.map((p) => [String(p.userId), p]));

  res.json({
    success: true,
    reports: reports.map((r) => ({ ...r, reporter: pMap.get(String(r.reporterId)) || null })),
  });
});

export const resolveReport = asyncHandler(async (req, res) => {
  const { status, resolutionNote = '', removeTarget = false } = req.body;
  const report = await Report.findById(req.params.id);
  if (!report) throw new AppError('Report not found.', 404);

  report.status = status;
  report.resolutionNote = resolutionNote;
  report.resolvedBy = req.user._id;
  report.resolvedAt = new Date();
  await report.save();

  if (removeTarget) {
    if (report.targetType === 'post') await Post.updateOne({ _id: report.targetId }, { $set: { isDeleted: true } });
    if (report.targetType === 'comment') await Comment.updateOne({ _id: report.targetId }, { $set: { isDeleted: true } });
    if (report.targetType === 'job') await Job.updateOne({ _id: report.targetId }, { $set: { status: 'closed' } });
    if (report.targetType === 'user' && String(report.targetId) !== String(req.user._id)) {
      await User.updateOne(
        { _id: report.targetId },
        { $set: { status: 'suspended', suspensionReason: resolutionNote || 'Policy violation' } }
      );
      await Session.updateMany({ userId: report.targetId, revokedAt: null }, { $set: { revokedAt: new Date() } });
      disconnectUserSockets(report.targetId);
    }
  }

  await AuditLog.create({
    actorId: req.user._id,
    action: `report_${status}`,
    targetType: report.targetType,
    targetId: report.targetId,
    meta: { reportId: report._id, removeTarget, resolutionNote },
  });

  res.json({ success: true, report });
});

export const listAdminUsers = asyncHandler(async (req, res) => {
  const users = await User.find()
    .sort({ createdAt: -1 })
    .select('email role status premiumTier isVerified suspensionReason createdAt lastSeen')
    .limit(100)
    .lean();
  const profiles = await Profile.find({ userId: { $in: users.map((u) => u._id) } })
    .select('userId fullName slug avatarUrl headline')
    .lean();
  const pMap = new Map(profiles.map((p) => [String(p.userId), p]));
  res.json({
    success: true,
    users: users.map((u) => ({ ...u, profile: pMap.get(String(u._id)) || null })),
  });
});

export const updateUserModeration = asyncHandler(async (req, res) => {
  const { status, role, suspensionReason } = req.body;
  const user = await User.findById(req.params.userId);
  if (!user) throw new AppError('User not found.', 404);

  // Prevent accidental self-lockout
  if (String(user._id) === String(req.user._id) && (status === 'suspended' || role === 'user')) {
    throw new AppError('You cannot suspend or demote your own admin account.', 400, 'SELF_LOCKOUT_PREVENTED');
  }

  if (status) user.status = status;
  if (role) user.role = role;
  if (suspensionReason !== undefined) user.suspensionReason = suspensionReason;
  await user.save();

  // Immediately revoke sessions & terminate WebSockets on suspension
  if (status === 'suspended') {
    await Session.updateMany({ userId: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } });
    disconnectUserSockets(user._id);
  }

  await AuditLog.create({
    actorId: req.user._id,
    action: 'user_moderation_updated',
    targetType: 'user',
    targetId: user._id,
    meta: { status, role, suspensionReason },
  });

  res.json({ success: true, user });
});

export const listAuditLogs = asyncHandler(async (req, res) => {
  const logs = await AuditLog.find().sort({ createdAt: -1 }).limit(100).lean();
  const actorIds = [...new Set(logs.map((l) => String(l.actorId)))];
  const profiles = actorIds.length
    ? await Profile.find({ userId: { $in: actorIds } }).select('userId fullName slug').lean()
    : [];
  const pMap = new Map(profiles.map((p) => [String(p.userId), p]));
  res.json({
    success: true,
    logs: logs.map((l) => ({ ...l, actor: pMap.get(String(l.actorId)) || null })),
  });
});
