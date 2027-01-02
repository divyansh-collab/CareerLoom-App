import mongoose from 'mongoose';
import { User, Connection, Follow, Profile, Hashtag, Company, Group, Event, Newsletter } from '../models/index.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { createNotification } from '../services/notificationService.js';
import {
  getAcceptedConnectionIds,
  getMutualConnections,
  getSuggestions,
  syncConnectionCounts,
} from '../services/networkService.js';
import { asString } from '../utils/security.js';

async function isBlockedBetween(userA, userB) {
  const hit = await User.exists({
    $or: [
      { _id: userA, blockedUsers: userB },
      { _id: userB, blockedUsers: userA },
    ],
  });
  return Boolean(hit);
}

export const getNetworkStats = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const [connectionsCount, pendingReceived, pendingSent, followingCount, followersCount, groupsCount, eventsCount, newslettersCount] =
    await Promise.all([
      Connection.countDocuments({ status: 'accepted', $or: [{ requester: userId }, { recipient: userId }] }),
      Connection.countDocuments({ recipient: userId, status: 'pending' }),
      Connection.countDocuments({ requester: userId, status: 'pending' }),
      Follow.countDocuments({ follower: userId }),
      Follow.countDocuments({ targetType: 'user', targetId: userId }),
      Group.countDocuments({ 'members.userId': userId }),
      Event.countDocuments({ 'attendees.userId': userId }),
      Newsletter.countDocuments({ subscribers: userId }),
    ]);

  res.json({
    success: true,
    stats: {
      connectionsCount,
      pendingReceived,
      pendingSent,
      followingCount,
      followersCount,
      groupsCount,
      eventsCount,
      newslettersCount,
    },
  });
});

export const getConnections = asyncHandler(async (req, res) => {
  const targetUserId = req.params.userId || req.user._id;
  if (!mongoose.Types.ObjectId.isValid(targetUserId)) throw new AppError('Invalid user ID.', 400);

  const isOwner = String(targetUserId) === String(req.user._id);
  if (!isOwner && req.user.role !== 'admin') {
    if (await isBlockedBetween(req.user._id, targetUserId)) {
      throw new AppError('Connections unavailable.', 403, 'FORBIDDEN');
    }
    const owner = await User.findById(targetUserId).select('settings.privacy.showConnections').lean();
    if (!owner) throw new AppError('User not found.', 404);
    const vis = owner.settings?.privacy?.showConnections || 'everyone';
    if (vis === 'only_me') return res.json({ success: true, connections: [] });
    if (vis === 'connections') {
      const connected = await Connection.exists({
        status: 'accepted',
        $or: [
          { requester: req.user._id, recipient: targetUserId },
          { requester: targetUserId, recipient: req.user._id },
        ],
      });
      if (!connected) return res.json({ success: true, connections: [] });
    }
  }

  const connIds = await getAcceptedConnectionIds(targetUserId);
  const profiles = connIds.length
    ? await Profile.find({ userId: { $in: connIds } })
        .select('userId fullName slug avatarUrl headline location industry birthday experience')
        .sort({ fullName: 1 })
        .lean()
    : [];
  res.json({ success: true, connections: profiles });
});

