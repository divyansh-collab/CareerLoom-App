import mongoose from 'mongoose';
import {
  Profile,
  User,
  Connection,
  Follow,
  Endorsement,
  Recommendation,
  ProfileView,
  Post,
  Comment,
} from '../models/index.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { saveUploadedFile } from '../services/storageService.js';
import { createNotification } from '../services/notificationService.js';
import { getMutualConnections } from '../services/networkService.js';
import { getFeed } from '../services/feedService.js';
import { toObjectId } from '../utils/pagination.js';
import { isSafeUrl, pickFields, asStringArray } from '../utils/security.js';

const SECTION_ALLOWED_FIELDS = {
  experience: ['title', 'company', 'companyId', 'employmentType', 'location', 'workplaceType', 'startDate', 'endDate', 'isCurrent', 'description', 'skills'],
  education: ['school', 'degree', 'fieldOfStudy', 'startYear', 'endYear', 'grade', 'activities', 'description'],
  certifications: ['name', 'issuer', 'issueDate', 'expirationDate', 'credentialId', 'credentialUrl'],
  projects: ['name', 'description', 'url', 'repoUrl', 'startDate', 'endDate', 'skills'],
  languages: ['name', 'proficiency'],
  featured: ['type', 'title', 'description', 'url', 'postId', 'thumbnailUrl'],
  skills: ['name'],
};

const SECTION_URL_FIELDS = ['url', 'repoUrl', 'credentialUrl', 'thumbnailUrl'];

function sanitizeSectionInput(section, rawBody) {
  const allowed = SECTION_ALLOWED_FIELDS[section];
  if (!allowed) throw new AppError('Invalid profile section.', 400);
  const clean = pickFields(rawBody, allowed);

  for (const field of SECTION_URL_FIELDS) {
    if (clean[field] && !isSafeUrl(clean[field], { allowRelativeUpload: field === 'thumbnailUrl' })) {
      throw new AppError(`Invalid URL for field "${field}". Only http(s) URLs are allowed.`, 400, 'INVALID_URL');
    }
  }
  if (clean.skills !== undefined) {
    clean.skills = asStringArray(clean.skills).slice(0, 20);
  }
  if (clean.companyId && !mongoose.Types.ObjectId.isValid(clean.companyId)) {
    delete clean.companyId;
  }
  if (clean.postId && !mongoose.Types.ObjectId.isValid(clean.postId)) {
    delete clean.postId;
  }
  return clean;
}

async function findProfileBySlugOrId(slugOrId) {
  if (mongoose.Types.ObjectId.isValid(slugOrId)) {
    const byUser = await Profile.findOne({ userId: slugOrId });
    if (byUser) return byUser;
    const byId = await Profile.findById(slugOrId);
    if (byId) return byId;
  }
  return Profile.findOne({ slug: String(slugOrId).toLowerCase() });
}

async function checkBlocked(userA, userB) {
  if (!userA || !userB || String(userA) === String(userB)) return false;
  const hit = await User.exists({
    $or: [
      { _id: userA, blockedUsers: userB },
      { _id: userB, blockedUsers: userA },
    ],
  });
  return Boolean(hit);
}

export const getMyProfile = asyncHandler(async (req, res) => {
  const profile = await Profile.findOne({ userId: req.user._id }).lean();
  res.json({ success: true, profile });
});

export const getProfile = asyncHandler(async (req, res) => {
  const profile = await findProfileBySlugOrId(req.params.slugOrId);
  if (!profile) throw new AppError('Profile not found.', 404, 'PROFILE_NOT_FOUND');

  const owner = await User.findById(profile.userId)
    .select('email isVerified premiumTier settings blockedUsers lastSeen')
    .lean();
  if (!owner) throw new AppError('Account not found.', 404, 'USER_NOT_FOUND');

  const viewerId = req.user?._id;
  const isOwner = Boolean(viewerId && String(viewerId) === String(profile.userId));

  if (viewerId && !isOwner) {
    const blockedByOwner = owner.blockedUsers?.some((id) => String(id) === String(viewerId));
    const blockedByViewer = req.user.blockedUsers?.some((id) => String(id) === String(profile.userId));
    if (blockedByOwner || blockedByViewer) {
      throw new AppError('This profile is unavailable.', 403, 'PROFILE_BLOCKED');
    }
  }

  let connectionStatus = null;
  let isFollowing = false;
  let mutuals = { count: 0, profiles: [] };

  if (viewerId && !isOwner) {
    const [conn, followDoc, mutualData] = await Promise.all([
      Connection.findOne({
        $or: [
          { requester: viewerId, recipient: profile.userId },
          { requester: profile.userId, recipient: viewerId },
        ],
      }).lean(),
      Follow.findOne({ follower: viewerId, targetType: 'user', targetId: profile.userId }).lean(),
      getMutualConnections(viewerId, profile.userId),
    ]);
    if (conn) {
      connectionStatus = {
        connectionId: conn._id,
        status: conn.status,
        direction: String(conn.requester) === String(viewerId) ? 'sent' : 'received',
        note: conn.note,
      };
    }
    isFollowing = Boolean(followDoc);
    mutuals = mutualData;
  }

  const isConnected = connectionStatus?.status === 'accepted';
  const visibility = owner.settings?.privacy?.profileVisibility || 'public';
  if (!isOwner && visibility === 'private') {
    throw new AppError('This profile is private.', 403, 'PROFILE_PRIVATE');
  }
  if (!isOwner && visibility === 'connections' && !isConnected) {
    return res.json({
      success: true,
      restricted: true,
      profile: {
        userId: profile.userId,
        fullName: profile.fullName,
        slug: profile.slug,
        avatarUrl: profile.avatarUrl,
        headline: profile.headline,
        location: profile.location,
        connectionsCount: profile.connectionsCount,
      },
      isOwner: false,
      connectionStatus,
      isFollowing,
      mutuals,
      myEndorsedSkills: [],
      recommendations: [],
    });
  }

  if (viewerId && !isOwner) {
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    const recentView = await ProfileView.findOne({
      profileOwnerId: profile.userId,
      viewerId,
      viewedAt: { $gt: oneHourAgo },
    }).lean();
    if (!recentView) {
      const isAnon = Boolean(req.user.settings?.privacy?.allowAnonymousViews);
      await ProfileView.create({
        profileOwnerId: profile.userId,
        viewerId: isAnon ? null : viewerId,
        isAnonymous: isAnon,
      });
      await Profile.updateOne({ _id: profile._id }, { $inc: { profileViewsCount: 1 } });
      if (!isAnon) {
        const viewerProf = await Profile.findOne({ userId: viewerId }).select('fullName slug').lean();
        await createNotification({
          recipientId: profile.userId,
          actorId: viewerId,
          type: 'profile_view',
          entityType: 'profile',
          entityId: viewerId,
          message: `${viewerProf?.fullName || 'Someone'} viewed your profile`,
          link: viewerProf ? `/in/${viewerProf.slug}` : '/analytics',
        });
      }
    }
  }

  const showEmail =
    isOwner ||
    owner.settings?.privacy?.showEmail === 'everyone' ||
    (owner.settings?.privacy?.showEmail === 'connections' && isConnected);

  const [recommendations, myEndorsements] = await Promise.all([
    Recommendation.find({
      recipientId: profile.userId,
      ...(isOwner ? {} : { status: 'accepted' }),
    })
      .sort({ createdAt: -1 })
      .lean(),
    viewerId
      ? Endorsement.find({ profileUserId: profile.userId, endorserId: viewerId }).select('skillName').lean()
      : [],
  ]);

  const recAuthorIds = recommendations.map((r) => r.authorId);
  const recProfiles = recAuthorIds.length
    ? await Profile.find({ userId: { $in: recAuthorIds } })
        .select('userId fullName slug avatarUrl headline')
        .lean()
    : [];
  const recMap = new Map(recProfiles.map((p) => [String(p.userId), p]));

  res.json({
    success: true,
    profile: {
      ...profile.toObject(),
      email: showEmail ? owner.email : null,
      isVerified: owner.isVerified,
      premiumTier: owner.premiumTier,
      lastSeen: owner.lastSeen,
    },
    isOwner,
    connectionStatus,
    isFollowing,
    mutuals,
    myEndorsedSkills: myEndorsements.map((e) => e.skillName),
    recommendations: recommendations.map((r) => ({
      ...r,
      author: recMap.get(String(r.authorId)) || null,
    })),
  });
});

export const updateProfile = asyncHandler(async (req, res) => {
  const profile = await Profile.findOne({ userId: req.user._id });
  if (!profile) throw new AppError('Profile not found.', 404);

  const fields = pickFields(req.body, [
    'firstName',
    'lastName',
    'pronouns',
    'headline',
    'about',
    'location',
    'industry',
    'website',
    'phone',
    'birthday',
    'openToWork',
    'openToHire',
    'creatorMode',
    'creatorTopics',
  ]);
  for (const [key, value] of Object.entries(fields)) {
    profile[key] = value;
  }
  await profile.save();
  res.json({ success: true, profile });
});

export const uploadProfileMedia = asyncHandler(async (req, res) => {
  const kind = req.params.kind;
  if (!['avatar', 'banner'].includes(kind)) {
    throw new AppError('Invalid media slot.', 400);
  }
  if (!req.file) throw new AppError('No file uploaded.', 400);
  const saved = await saveUploadedFile(req.file);
  const profile = await Profile.findOne({ userId: req.user._id });
  if (kind === 'avatar') profile.avatarUrl = saved.url;
  else profile.bannerUrl = saved.url;
  await profile.save();
  res.json({ success: true, url: saved.url, profile });
});

export const addSectionItem = asyncHandler(async (req, res) => {
  const { section } = req.params;
  const clean = sanitizeSectionInput(section, req.body);

  const profile = await Profile.findOne({ userId: req.user._id });
  if (section === 'skills') {
    const skillName = String(clean.name || '').trim();
    if (!skillName || skillName.length > 60) throw new AppError('Valid skill name is required.', 400);
    const exists = profile.skills.some((s) => s.name.toLowerCase() === skillName.toLowerCase());
    if (exists) throw new AppError('Skill already added.', 409);
    profile.skills.push({ name: skillName, endorsementsCount: 0 });
  } else {
    profile[section].unshift(clean);
  }
  await profile.save();
  res.status(201).json({ success: true, profile });
});

export const updateSectionItem = asyncHandler(async (req, res) => {
  const { section, itemId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(itemId)) throw new AppError('Invalid item ID.', 400);
  const clean = sanitizeSectionInput(section, req.body);

  const profile = await Profile.findOne({ userId: req.user._id });
  const item = profile[section].id(itemId);
  if (!item) throw new AppError('Section item not found.', 404);
  if (section === 'skills') delete clean.endorsementsCount;
  Object.assign(item, clean);
  await profile.save();
  res.json({ success: true, profile });
});

export const deleteSectionItem = asyncHandler(async (req, res) => {
  const { section, itemId } = req.params;
  if (!SECTION_ALLOWED_FIELDS[section]) throw new AppError('Invalid profile section.', 400);

  const profile = await Profile.findOne({ userId: req.user._id });
  profile[section] = profile[section].filter((item) => String(item._id) !== String(itemId));
  await profile.save();
  res.json({ success: true, profile });
});

export const toggleEndorsement = asyncHandler(async (req, res) => {
  const targetUserId = req.params.userId;
  if (!mongoose.Types.ObjectId.isValid(targetUserId)) throw new AppError('Invalid user ID.', 400);
  const skillName = String(req.body.skillName || '').trim().slice(0, 60);
  if (!skillName) throw new AppError('Skill name is required.', 400);
  if (String(targetUserId) === String(req.user._id)) {
    throw new AppError('You cannot endorse your own skill.', 400);
  }
  if (await checkBlocked(req.user._id, targetUserId)) {
    throw new AppError('Cannot interact with this profile.', 403, 'PROFILE_BLOCKED');
  }

  const profile = await Profile.findOne({ userId: targetUserId });
  if (!profile) throw new AppError('Profile not found.', 404);
  const skill = profile.skills.find((s) => s.name.toLowerCase() === skillName.toLowerCase());
  if (!skill) throw new AppError('Skill not found on profile.', 404);

  const normalized = skill.name.toLowerCase();
  const existing = await Endorsement.findOne({
    profileUserId: targetUserId,
    skillName: normalized,
    endorserId: req.user._id,
  });

  let endorsed;
  if (existing) {
    await existing.deleteOne();
    skill.endorsementsCount = Math.max(0, (skill.endorsementsCount || 0) - 1);
    endorsed = false;
  } else {
    await Endorsement.create({
      profileUserId: targetUserId,
      skillName: normalized,
      endorserId: req.user._id,
    });
    skill.endorsementsCount = (skill.endorsementsCount || 0) + 1;
    endorsed = true;

    const actorProf = await Profile.findOne({ userId: req.user._id }).select('fullName').lean();
    await createNotification({
      recipientId: targetUserId,
      actorId: req.user._id,
      type: 'endorsement',
      entityType: 'profile',
      entityId: req.user._id,
      message: `${actorProf?.fullName || 'Someone'} endorsed your skill "${skill.name}"`,
      link: `/in/${profile.slug}`,
    });
  }

  await profile.save();
  res.json({ success: true, endorsed, endorsementsCount: skill.endorsementsCount });
});

export const createRecommendation = asyncHandler(async (req, res) => {
  const recipientId = req.params.userId;
  if (!mongoose.Types.ObjectId.isValid(recipientId)) throw new AppError('Invalid user ID.', 400);
  if (String(recipientId) === String(req.user._id)) {
    throw new AppError('You cannot recommend yourself.', 400);
  }
  if (await checkBlocked(req.user._id, recipientId)) {
    throw new AppError('Cannot interact with this profile.', 403, 'PROFILE_BLOCKED');
  }
  const { relationship, positionAtTime, text } = req.body;
  const recipientProfile = await Profile.findOne({ userId: recipientId }).select('slug').lean();
  if (!recipientProfile) throw new AppError('Profile not found.', 404);

  const rec = await Recommendation.create({
    recipientId,
    authorId: req.user._id,
    relationship,
    positionAtTime: positionAtTime || '',
    text,
    status: 'pending',
  });

  const actorProf = await Profile.findOne({ userId: req.user._id }).select('fullName').lean();
  await createNotification({
    recipientId,
    actorId: req.user._id,
    type: 'recommendation',
    entityType: 'recommendation',
    entityId: rec._id,
    message: `${actorProf?.fullName || 'Someone'} wrote a recommendation for you`,
    link: `/in/${recipientProfile.slug}`,
  });

  res.status(201).json({ success: true, recommendation: rec });
});

export const updateRecommendationStatus = asyncHandler(async (req, res) => {
  const { status } = req.body;
  const rec = await Recommendation.findOne({ _id: req.params.id, recipientId: req.user._id });
  if (!rec) throw new AppError('Recommendation not found.', 404);
  rec.status = status;
  await rec.save();
  res.json({ success: true, recommendation: rec });
});

export const getProfileActivity = asyncHandler(async (req, res) => {
  const profile = await findProfileBySlugOrId(req.params.slugOrId);
  if (!profile) throw new AppError('Profile not found.', 404);

  const viewerId = req.user?._id;
  const isOwner = Boolean(viewerId && String(viewerId) === String(profile.userId));
  if (!isOwner) {
    if (await checkBlocked(viewerId, profile.userId)) {
      throw new AppError('Activity unavailable.', 403, 'PROFILE_BLOCKED');
    }
    const owner = await User.findById(profile.userId).select('settings.privacy.profileVisibility').lean();
    const vis = owner?.settings?.privacy?.profileVisibility || 'public';
    if (vis === 'private') return res.json({ success: true, tab: req.query.tab || 'posts', items: [] });
    if (vis === 'connections') {
      const conn = viewerId
        ? await Connection.exists({
            status: 'accepted',
            $or: [
              { requester: viewerId, recipient: profile.userId },
              { requester: profile.userId, recipient: viewerId },
            ],
          })
        : null;
      if (!conn) return res.json({ success: true, tab: req.query.tab || 'posts', items: [] });
    }
  }

  const tab = req.query.tab || 'posts';

  if (tab === 'comments') {
    const comments = await Comment.find({ authorId: profile.userId, isDeleted: false })
      .sort({ createdAt: -1 })
      .limit(20)
      .populate({
        path: 'postId',
        match: { visibility: 'anyone', groupId: null, isDeleted: false },
        select: 'content type authorId createdAt',
      })
      .lean();
    return res.json({ success: true, tab, items: comments.filter((c) => c.postId) });
  }

  const feed = await getFeed({
    viewerId,
    sort: 'recent',
    authorId: profile.userId,
    limit: 15,
  });
  return res.json({ success: true, tab: 'posts', ...feed });
});

export const getMyProfileViews = asyncHandler(async (req, res) => {
  const views = await ProfileView.find({ profileOwnerId: req.user._id })
    .sort({ viewedAt: -1 })
    .limit(40)
    .lean();

  const viewerIds = [...new Set(views.map((v) => v.viewerId).filter(Boolean).map(String))];
  const viewerProfiles = viewerIds.length
    ? await Profile.find({ userId: { $in: viewerIds } })
        .select('userId fullName slug avatarUrl headline industry')
        .lean()
    : [];
  const profileMap = new Map(viewerProfiles.map((p) => [String(p.userId), p]));
  const isPremium = req.user.premiumTier !== 'free' || req.user.role === 'admin';

  const items = views.map((v, idx) => {
    const reveal = !v.isAnonymous && (isPremium || idx < 3);
    return {
      _id: v._id,
      viewedAt: v.viewedAt,
      isAnonymous: v.isAnonymous,
      locked: !v.isAnonymous && !reveal,
      viewer: reveal && v.viewerId ? profileMap.get(String(v.viewerId)) || null : null,
    };
  });

  res.json({ success: true, total: views.length, isPremium, items });
});

export const getMyAnalytics = asyncHandler(async (req, res) => {
  const userId = toObjectId(req.user._id);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [profile, postAgg, topPosts, viewTrend, postTrend] = await Promise.all([
    Profile.findOne({ userId }).select('followersCount connectionsCount profileViewsCount profileStrength').lean(),
    Post.aggregate([
      { $match: { authorId: userId, isDeleted: false } },
      {
        $group: {
          _id: null,
          totalPosts: { $sum: 1 },
          totalImpressions: { $sum: '$impressionsCount' },
          totalReactions: { $sum: '$reactionsTotal' },
          totalComments: { $sum: '$commentsCount' },
          totalReposts: { $sum: '$repostsCount' },
        },
      },
    ]),
    Post.find({ authorId: userId, isDeleted: false })
      .sort({ impressionsCount: -1, reactionsTotal: -1 })
      .limit(5)
      .select('content type title impressionsCount reactionsTotal commentsCount repostsCount createdAt')
      .lean(),
    ProfileView.aggregate([
      { $match: { profileOwnerId: userId, viewedAt: { $gte: thirtyDaysAgo } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$viewedAt' } },
          views: { $sum: 1 },
        },
      },
      { $sort: { _id: 1 } },
    ]),
    Post.aggregate([
      { $match: { authorId: userId, isDeleted: false, createdAt: { $gte: thirtyDaysAgo } } },
      {
        $group: {
          _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
          impressions: { $sum: '$impressionsCount' },
          engagements: {
            $sum: { $add: ['$reactionsTotal', '$commentsCount', '$repostsCount'] },
          },
        },
      },
      { $sort: { _id: 1 } },
    ]),
  ]);

  const summary = postAgg[0] || {
    totalPosts: 0,
    totalImpressions: 0,
    totalReactions: 0,
    totalComments: 0,
    totalReposts: 0,
  };
  const totalEngagements = summary.totalReactions + summary.totalComments + summary.totalReposts;
  const engagementRate =
    summary.totalImpressions > 0
      ? Number(((totalEngagements / summary.totalImpressions) * 100).toFixed(2))
      : 0;

  res.json({
    success: true,
    overview: {
      ...summary,
      totalEngagements,
      engagementRate,
      followersCount: profile?.followersCount || 0,
      connectionsCount: profile?.connectionsCount || 0,
      profileViewsCount: profile?.profileViewsCount || 0,
      profileStrength: profile?.profileStrength || 0,
    },
    topPosts,
    viewTrend: viewTrend.map((d) => ({ date: d._id, views: d.views })),
    postTrend: postTrend.map((d) => ({
      date: d._id,
      impressions: d.impressions,
      engagements: d.engagements,
    })),
  });
});
