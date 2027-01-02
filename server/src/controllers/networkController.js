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

export const getPendingInvitations = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const [received, sent] = await Promise.all([
    Connection.find({ recipient: userId, status: 'pending' }).sort({ createdAt: -1 }).lean(),
    Connection.find({ requester: userId, status: 'pending' }).sort({ createdAt: -1 }).lean(),
  ]);

  const userIds = [
    ...received.map((c) => c.requester),
    ...sent.map((c) => c.recipient),
  ];
  const profiles = userIds.length
    ? await Profile.find({ userId: { $in: userIds } })
        .select('userId fullName slug avatarUrl headline location')
        .lean()
    : [];
  const profileMap = new Map(profiles.map((p) => [String(p.userId), p]));

  const enrich = async (list, key) =>
    Promise.all(
      list.map(async (c) => {
        const mutuals = await getMutualConnections(userId, c[key]);
        return {
          ...c,
          user: profileMap.get(String(c[key])) || null,
          mutualCount: mutuals.count,
        };
      })
    );

  res.json({
    success: true,
    received: await enrich(received, 'requester'),
    sent: await enrich(sent, 'recipient'),
  });
});

export const sendConnectionRequest = asyncHandler(async (req, res) => {
  const recipientId = req.params.userId;
  if (!mongoose.Types.ObjectId.isValid(recipientId)) throw new AppError('Invalid user ID.', 400);
  const note = asString(req.body.note).trim().slice(0, 300);
  if (String(recipientId) === String(req.user._id)) {
    throw new AppError('You cannot connect with yourself.', 400);
  }
  if (await isBlockedBetween(req.user._id, recipientId)) {
    throw new AppError('Cannot send connection request to this user.', 403, 'FORBIDDEN');
  }
  const targetProfile = await Profile.findOne({ userId: recipientId }).select('fullName').lean();
  if (!targetProfile) throw new AppError('User not found.', 404);

  const existing = await Connection.findOne({
    $or: [
      { requester: req.user._id, recipient: recipientId },
      { requester: recipientId, recipient: req.user._id },
    ],
  });
  if (existing) {
    if (existing.status === 'accepted') throw new AppError('Already connected.', 409);
    if (existing.status === 'pending') throw new AppError('Connection request already pending.', 409);
    existing.requester = req.user._id;
    existing.recipient = recipientId;
    existing.status = 'pending';
    existing.note = note;
    await existing.save();
    return res.json({ success: true, connection: existing });
  }

  const connection = await Connection.create({
    requester: req.user._id,
    recipient: recipientId,
    note,
    status: 'pending',
  });

  const actorProf = await Profile.findOne({ userId: req.user._id }).select('fullName').lean();
  await createNotification({
    recipientId,
    actorId: req.user._id,
    type: 'connection_request',
    entityType: 'connection',
    entityId: connection._id,
    message: `${actorProf?.fullName || 'Someone'} sent you a connection request${note ? `: "${note.slice(0, 60)}"` : ''}`,
    link: '/network',
  });

  res.status(201).json({ success: true, connection });
});

export const respondToRequest = asyncHandler(async (req, res) => {
  const { action } = req.body;
  const conn = await Connection.findOne({
    _id: req.params.connectionId,
    recipient: req.user._id,
    status: 'pending',
  });
  if (!conn) throw new AppError('Invitation not found.', 404);

  if (action === 'accept') {
    conn.status = 'accepted';
    conn.acceptedAt = new Date();
    await conn.save();
    await syncConnectionCounts(conn.requester, conn.recipient);

    await Promise.all([
      Follow.updateOne(
        { follower: conn.requester, targetType: 'user', targetId: conn.recipient, targetTag: null },
        { $setOnInsert: { follower: conn.requester, targetType: 'user', targetId: conn.recipient, targetTag: null } },
        { upsert: true }
      ),
      Follow.updateOne(
        { follower: conn.recipient, targetType: 'user', targetId: conn.requester, targetTag: null },
        { $setOnInsert: { follower: conn.recipient, targetType: 'user', targetId: conn.requester, targetTag: null } },
        { upsert: true }
      ),
    ]);
    await Promise.all([
      Profile.updateOne({ userId: conn.requester }, { followersCount: await Follow.countDocuments({ targetType: 'user', targetId: conn.requester }) }),
      Profile.updateOne({ userId: conn.recipient }, { followersCount: await Follow.countDocuments({ targetType: 'user', targetId: conn.recipient }) }),
    ]);

    const actorProf = await Profile.findOne({ userId: req.user._id }).select('fullName slug').lean();
    await createNotification({
      recipientId: conn.requester,
      actorId: req.user._id,
      type: 'connection_accepted',
      entityType: 'profile',
      entityId: req.user._id,
      message: `${actorProf?.fullName || 'Someone'} accepted your connection request`,
      link: actorProf ? `/in/${actorProf.slug}` : '/network',
    });
  } else {
    conn.status = 'ignored';
    await conn.save();
  }

  res.json({ success: true, connection: conn });
});

export const removeConnection = asyncHandler(async (req, res) => {
  const conn = await Connection.findOne({
    _id: req.params.connectionId,
    $or: [{ requester: req.user._id }, { recipient: req.user._id }],
  });
  if (!conn) throw new AppError('Connection not found.', 404);
  const { requester, recipient, status } = conn;
  await conn.deleteOne();
  if (status === 'accepted') {
    await syncConnectionCounts(requester, recipient);
  }
  res.json({ success: true, message: 'Connection removed.' });
});

export const toggleFollow = asyncHandler(async (req, res) => {
  const { targetType, targetId = null, targetTag = null } = req.body;
  if (!['user', 'company', 'hashtag'].includes(targetType)) {
    throw new AppError('Invalid follow target.', 400);
  }

  if (targetType === 'user') {
    if (!targetId || !mongoose.Types.ObjectId.isValid(targetId)) throw new AppError('Invalid user ID.', 400);
    if (String(targetId) === String(req.user._id)) throw new AppError('Cannot follow yourself.', 400);
    if (await isBlockedBetween(req.user._id, targetId)) {
      throw new AppError('Cannot follow this user.', 403, 'FORBIDDEN');
    }
    const exists = await User.exists({ _id: targetId });
    if (!exists) throw new AppError('User not found.', 404);
  }

  if (targetType === 'company') {
    if (!targetId || !mongoose.Types.ObjectId.isValid(targetId)) throw new AppError('Invalid company ID.', 400);
    const exists = await Company.exists({ _id: targetId });
    if (!exists) throw new AppError('Company not found.', 404);
  }

  const normalizedTag =
    targetType === 'hashtag'
      ? asString(targetTag).toLowerCase().replace(/^#/, '').replace(/[^a-z0-9_]/g, '').slice(0, 50)
      : null;
  if (targetType === 'hashtag' && !normalizedTag) {
    throw new AppError('Invalid hashtag.', 400);
  }

  const filter = {
    follower: req.user._id,
    targetType,
    targetId: targetType === 'hashtag' ? null : targetId,
    targetTag: normalizedTag,
  };

  const existing = await Follow.findOne(filter);
  let isFollowing;
  if (existing) {
    await existing.deleteOne();
    isFollowing = false;
  } else {
    await Follow.create(filter);
    isFollowing = true;
  }

  if (targetType === 'user' && targetId) {
    const count = await Follow.countDocuments({ targetType: 'user', targetId });
    await Profile.updateOne({ userId: targetId }, { followersCount: count });
    if (isFollowing) {
      const actorProf = await Profile.findOne({ userId: req.user._id }).select('fullName').lean();
      await createNotification({
        recipientId: targetId,
        actorId: req.user._id,
        type: 'follow',
        entityType: 'profile',
        entityId: req.user._id,
        message: `${actorProf?.fullName || 'Someone'} started following you`,
        link: '/network',
      });
    }
  } else if (targetType === 'company' && targetId) {
    const count = await Follow.countDocuments({ targetType: 'company', targetId });
    await Company.updateOne({ _id: targetId }, { followersCount: count });
  } else if (targetType === 'hashtag' && normalizedTag) {
    const count = await Follow.countDocuments({ targetType: 'hashtag', targetTag: normalizedTag });
    await Hashtag.findOneAndUpdate(
      { tag: normalizedTag },
      { $set: { followersCount: count } },
      { upsert: true }
    );
  }

  res.json({ success: true, isFollowing });
});

export const getFollowingAndFollowers = asyncHandler(async (req, res) => {
  const userId = req.user._id;
  const [followingDocs, followerDocs] = await Promise.all([
    Follow.find({ follower: userId }).lean(),
    Follow.find({ targetType: 'user', targetId: userId }).lean(),
  ]);

  const followingUserIds = followingDocs.filter((f) => f.targetType === 'user').map((f) => f.targetId);
  const followingCompanyIds = followingDocs.filter((f) => f.targetType === 'company').map((f) => f.targetId);
  const followingTags = followingDocs.filter((f) => f.targetType === 'hashtag').map((f) => f.targetTag);
  const followerUserIds = followerDocs.map((f) => f.follower);

  const [followingUsers, followingCompanies, followers] = await Promise.all([
    Profile.find({ userId: { $in: followingUserIds } }).select('userId fullName slug avatarUrl headline').lean(),
    Company.find({ _id: { $in: followingCompanyIds } }).select('name slug logoUrl industry followersCount').lean(),
    Profile.find({ userId: { $in: followerUserIds } }).select('userId fullName slug avatarUrl headline').lean(),
  ]);

  res.json({
    success: true,
    followingUsers,
    followingCompanies,
    followingTags,
    followers,
  });
});

export const getPeopleSuggestions = asyncHandler(async (req, res) => {
  const limit = Math.min(24, Number(req.query.limit) || 12);
  const suggestions = await getSuggestions(req.user._id, limit);
  res.json({ success: true, suggestions });
});

export const getCatchUps = asyncHandler(async (req, res) => {
  const connIds = await getAcceptedConnectionIds(req.user._id);
  const profiles = connIds.length
    ? await Profile.find({ userId: { $in: connIds } })
        .select('userId fullName slug avatarUrl headline experience birthday')
        .lean()
    : [];

  const monthNow = String(new Date().getMonth() + 1).padStart(2, '0');
  const catchUps = [];
  for (const p of profiles) {
    if (p.birthday && p.birthday.startsWith(`${monthNow}-`)) {
      catchUps.push({
        type: 'birthday',
        user: { userId: p.userId, fullName: p.fullName, slug: p.slug, avatarUrl: p.avatarUrl, headline: p.headline },
        message: `Wish ${p.fullName} a happy birthday!`,
      });
    }
    const currentRole = p.experience?.find((e) => e.isCurrent);
    if (currentRole?.startDate?.endsWith(`-${monthNow}`)) {
      catchUps.push({
        type: 'anniversary',
        user: { userId: p.userId, fullName: p.fullName, slug: p.slug, avatarUrl: p.avatarUrl, headline: p.headline },
        message: `Congratulate ${p.fullName} on their work anniversary at ${currentRole.company}!`,
      });
    }
  }
  res.json({ success: true, catchUps: catchUps.slice(0, 12) });
});
