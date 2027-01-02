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

