import { Notification, Profile } from '../models/index.js';
import { AppError, asyncHandler } from '../utils/errors.js';

export const listNotifications = asyncHandler(async (req, res) => {
  const category = req.query.category || 'all';
  const filter = { recipientId: req.user._id };
  if (category === 'my_posts' || category === 'mentions') {
    filter.category = category;
  }

  const [items, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1 }).limit(50).lean(),
    Notification.countDocuments({ recipientId: req.user._id, isRead: false }),
  ]);

  const actorIds = [...new Set(items.map((n) => n.actorId).filter(Boolean).map(String))];
  const profiles = actorIds.length
    ? await Profile.find({ userId: { $in: actorIds } })
        .select('userId fullName slug avatarUrl headline')
        .lean()
    : [];
  const profileMap = new Map(profiles.map((p) => [String(p.userId), p]));

  res.json({
    success: true,
    unreadCount,
    notifications: items.map((n) => ({
      ...n,
      actor: n.actorId ? profileMap.get(String(n.actorId)) || null : null,
    })),
  });
});

export const getUnreadCount = asyncHandler(async (req, res) => {
  const unreadCount = await Notification.countDocuments({
    recipientId: req.user._id,
    isRead: false,
  });
  res.json({ success: true, unreadCount });
});

export const markRead = asyncHandler(async (req, res) => {
  const notif = await Notification.findOneAndUpdate(
    { _id: req.params.id, recipientId: req.user._id },
    { isRead: req.body.isRead !== undefined ? Boolean(req.body.isRead) : true },
    { new: true }
  );
  if (!notif) throw new AppError('Notification not found.', 404);
  res.json({ success: true, notification: notif });
});

export const markAllRead = asyncHandler(async (req, res) => {
  await Notification.updateMany({ recipientId: req.user._id, isRead: false }, { isRead: true });
  res.json({ success: true, unreadCount: 0 });
});

export const deleteNotification = asyncHandler(async (req, res) => {
  await Notification.deleteOne({ _id: req.params.id, recipientId: req.user._id });
  res.json({ success: true });
});
