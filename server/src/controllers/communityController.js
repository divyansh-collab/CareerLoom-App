import mongoose from 'mongoose';
import { Group, Event, Newsletter, Profile, Company } from '../models/index.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { generateUniqueSlug } from '../utils/slug.js';
import { getFeed } from '../services/feedService.js';
import { createNotification } from '../services/notificationService.js';
import { isSafeUrl, asString } from '../utils/security.js';

// ---------- GROUPS ----------
export const listGroups = asyncHandler(async (req, res) => {
  const groups = await Group.find().sort({ membersCount: -1, createdAt: -1 }).lean();
  const uid = req.user ? String(req.user._id) : null;
  res.json({
    success: true,
    groups: groups.map((g) => ({
      _id: g._id,
      name: g.name,
      slug: g.slug,
      description: g.description,
      coverUrl: g.coverUrl,
      privacy: g.privacy,
      category: g.category,
      membersCount: g.membersCount,
      createdAt: g.createdAt,
      // Never leak raw members/pendingRequests IDs in public group listings
      isMember: uid ? g.members.some((m) => String(m.userId) === uid) : false,
      isPending: uid ? g.pendingRequests.some((p) => String(p.userId) === uid) : false,
      myRole: uid ? g.members.find((m) => String(m.userId) === uid)?.role || null : null,
    })),
  });
});

export const createGroup = asyncHandler(async (req, res) => {
  const { name, description = '', category = 'Technology', privacy = 'public', rules = [] } = req.body;
  const slug = await generateUniqueSlug(Group, name);
  const group = await Group.create({
    name,
    slug,
    description,
    category,
    privacy,
    rules,
    ownerId: req.user._id,
    members: [{ userId: req.user._id, role: 'owner' }],
    membersCount: 1,
  });
  res.status(201).json({ success: true, group });
});

export const getGroup = asyncHandler(async (req, res) => {
  const query = mongoose.Types.ObjectId.isValid(req.params.slugOrId)
    ? { _id: req.params.slugOrId }
    : { slug: String(req.params.slugOrId).toLowerCase() };
  const group = await Group.findOne(query).lean();
  if (!group) throw new AppError('Group not found.', 404);

  const uid = req.user ? String(req.user._id) : null;
  const memberEntry = uid ? group.members.find((m) => String(m.userId) === uid) : null;
  const isMember = Boolean(memberEntry);
  const isGroupAdmin = Boolean(memberEntry && ['owner', 'admin'].includes(memberEntry.role)) || req.user?.role === 'admin';
  const isPending = uid ? group.pendingRequests.some((p) => String(p.userId) === uid) : false;

  const canViewPrivateData = group.privacy === 'public' || isMember || req.user?.role === 'admin';
  const visibleMembers = canViewPrivateData ? group.members : [];
  const visibleRequests = isGroupAdmin ? group.pendingRequests : [];

  const profileUserIds = [...visibleMembers.map((m) => m.userId), ...visibleRequests.map((p) => p.userId)];
  const profiles = profileUserIds.length
    ? await Profile.find({ userId: { $in: profileUserIds } }).select('userId fullName slug avatarUrl headline').lean()
    : [];
  const profileMap = new Map(profiles.map((p) => [String(p.userId), p]));

  const feed = canViewPrivateData
    ? await getFeed({ viewerId: req.user?._id, groupId: group._id, sort: 'recent', limit: 20 })
    : { items: [] };

  res.json({
    success: true,
    group: {
      ...group,
      members: visibleMembers.map((m) => ({ ...m, profile: profileMap.get(String(m.userId)) || null })),
      pendingRequests: visibleRequests.map((p) => ({ ...p, profile: profileMap.get(String(p.userId)) || null })),
      isMember,
      isPending,
      myRole: memberEntry?.role || null,
    },
    posts: feed.items,
  });
});

