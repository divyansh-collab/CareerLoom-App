import {
  Post,
  Profile,
  Company,
  Group,
  Newsletter,
  Connection,
  Follow,
  Reaction,
  SavedItem,
  User,
} from '../models/index.js';
import { encodeCursor, decodeCursor, toObjectId } from '../utils/pagination.js';

/**
 * Returns Set of userIds blocked in either direction relative to viewerId,
 * plus mutedUserIds muted by viewerId.
 */
export async function getRelationshipFilters(viewerId) {
  if (!viewerId) {
    return { blockedIds: new Set(), mutedIds: new Set(), connectionIds: new Set(), followedUserIds: new Set(), followedCompanyIds: new Set(), followedTags: new Set() };
  }
  const [viewer, blockers, connections, follows] = await Promise.all([
    User.findById(viewerId).select('blockedUsers mutedUsers').lean(),
    User.find({ blockedUsers: viewerId }).select('_id').lean(),
    Connection.find({
      status: 'accepted',
      $or: [{ requester: viewerId }, { recipient: viewerId }],
    })
      .select('requester recipient')
      .lean(),
    Follow.find({ follower: viewerId }).select('targetType targetId targetTag').lean(),
  ]);

  const blockedIds = new Set([
    ...(viewer?.blockedUsers || []).map(String),
    ...blockers.map((u) => String(u._id)),
  ]);
  const mutedIds = new Set((viewer?.mutedUsers || []).map(String));
  const connectionIds = new Set();
  for (const c of connections) {
    const other = String(c.requester) === String(viewerId) ? String(c.recipient) : String(c.requester);
    if (!blockedIds.has(other)) connectionIds.add(other);
  }
  const followedUserIds = new Set();
  const followedCompanyIds = new Set();
  const followedTags = new Set();
  for (const f of follows) {
    if (f.targetType === 'user' && f.targetId) followedUserIds.add(String(f.targetId));
    if (f.targetType === 'company' && f.targetId) followedCompanyIds.add(String(f.targetId));
    if (f.targetType === 'hashtag' && f.targetTag) followedTags.add(f.targetTag);
  }
  return { blockedIds, mutedIds, connectionIds, followedUserIds, followedCompanyIds, followedTags };
}

/**
 * Batch-enriches raw Post docs with author profile, company, group, newsletter,
 * original reposted post, viewer's reaction, bookmark status, and poll vote choice.
 * Avoids N+1 queries completely.
 */
export async function enrichPosts(posts, viewerId = null) {
  if (!posts.length) return [];

  const postIds = posts.map((p) => p._id);
  const originalIds = [...new Set(posts.map((p) => p.originalPostId).filter(Boolean).map(String))];

  const originalPosts = originalIds.length
    ? await Post.find({ _id: { $in: originalIds }, isDeleted: false }).lean()
    : [];
  const originalMap = new Map(originalPosts.map((p) => [String(p._id), p]));

  const allPosts = [...posts, ...originalPosts];
  const authorIds = [...new Set(allPosts.map((p) => String(p.authorId)))];
  const companyIds = [...new Set(allPosts.map((p) => p.companyId).filter(Boolean).map(String))];
  const groupIds = [...new Set(allPosts.map((p) => p.groupId).filter(Boolean).map(String))];
  const newsletterIds = [...new Set(allPosts.map((p) => p.newsletterId).filter(Boolean).map(String))];

  const [profiles, companies, groups, newsletters, viewerReactions, viewerSaves] = await Promise.all([
    Profile.find({ userId: { $in: authorIds } })
      .select('userId firstName lastName fullName slug avatarUrl headline openToWork openToHire creatorMode followersCount')
      .lean(),
    companyIds.length
      ? Company.find({ _id: { $in: companyIds } }).select('name slug logoUrl industry verified followersCount').lean()
      : [],
    groupIds.length
      ? Group.find({ _id: { $in: groupIds } }).select('name slug privacy coverUrl').lean()
      : [],
    newsletterIds.length
      ? Newsletter.find({ _id: { $in: newsletterIds } }).select('title slug cadence').lean()
      : [],
    viewerId
      ? Reaction.find({ targetType: 'post', targetId: { $in: postIds }, userId: viewerId }).select('targetId type').lean()
      : [],
    viewerId
      ? SavedItem.find({ itemType: 'post', itemId: { $in: postIds }, userId: viewerId }).select('itemId').lean()
      : [],
  ]);

  const profileMap = new Map(profiles.map((p) => [String(p.userId), p]));
  const companyMap = new Map(companies.map((c) => [String(c._id), c]));
  const groupMap = new Map(groups.map((g) => [String(g._id), g]));
  const newsletterMap = new Map(newsletters.map((n) => [String(n._id), n]));
  const reactionMap = new Map(viewerReactions.map((r) => [String(r.targetId), r.type]));
  const savedSet = new Set(viewerSaves.map((s) => String(s.itemId)));

  const formatOne = (p) => {
    const myVote =
      viewerId && p.poll?.voters
        ? p.poll.voters.find((v) => String(v.userId) === String(viewerId))?.optionId || null
        : null;
    const poll =
      p.poll && p.poll.options?.length
        ? {
            question: p.poll.question,
            expiresAt: p.poll.expiresAt,
            options: p.poll.options,
            totalVotes: p.poll.options.reduce((sum, o) => sum + (o.votesCount || 0), 0),
            myVote: myVote ? String(myVote) : null,
          }
        : null;

    const { poll: _omitPoll, ...rest } = p;
    return {
      ...rest,
      poll,
      author: profileMap.get(String(p.authorId)) || null,
      company: p.companyId ? companyMap.get(String(p.companyId)) || null : null,
      group: p.groupId ? groupMap.get(String(p.groupId)) || null : null,
      newsletter: p.newsletterId ? newsletterMap.get(String(p.newsletterId)) || null : null,
      myReaction: reactionMap.get(String(p._id)) || null,
      isSaved: savedSet.has(String(p._id)),
    };
  };

  return posts.map((p) => {
    const enriched = formatOne(p);
    if (p.originalPostId) {
      const orig = originalMap.get(String(p.originalPostId));
      enriched.originalPost = orig ? formatOne(orig) : null;
    }
    return enriched;
  });
}

/**
 * Fetches home feed using MongoDB aggregation with transparent ranking score:
 * score = affinityBoost (connection=8, following=5, own=4)
 *       + engagementBoost (reactions*1.5 + comments*3 + reposts*2.5)
 *       + recencyDecay (freshness within 14 days via exponential-like formula)
 */
export async function getFeed({
  viewerId,
  sort = 'top',
  cursor = null,
  limit = 10,
  hashtag = null,
  authorId = null,
  companyId = null,
  groupId = null,
  newsletterId = null,
  onlySaved = false,
}) {
  const safeLimit = Math.min(30, Math.max(1, Number(limit) || 10));
  const rel = await getRelationshipFilters(viewerId);
  const excludedAuthorIds = [...rel.blockedIds, ...rel.mutedIds].map(toObjectId).filter(Boolean);

  const match = { isDeleted: false };

  if (onlySaved && viewerId) {
    const saved = await SavedItem.find({ userId: viewerId, itemType: 'post' })
      .sort({ createdAt: -1 })
      .select('itemId')
      .lean();
    match._id = { $in: saved.map((s) => s.itemId) };
  }

  if (hashtag) match.hashtags = String(hashtag).toLowerCase().replace(/^#/, '');
  if (authorId) match.authorId = toObjectId(authorId);
  if (companyId) match.companyId = toObjectId(companyId);
  if (groupId) match.groupId = toObjectId(groupId);
  if (newsletterId) match.newsletterId = toObjectId(newsletterId);

  // Exclude blocked/muted on general feed (allow viewing explicit authorId if not blocked)
  if (!authorId && !onlySaved && excludedAuthorIds.length) {
    match.authorId = { $nin: excludedAuthorIds };
  } else if (authorId && rel.blockedIds.has(String(authorId))) {
    return { items: [], nextCursor: null, hasMore: false };
  }

  // Visibility filter: public OR own OR connected author
  const visibleConnectionIds = [...rel.connectionIds].map(toObjectId).filter(Boolean);
  if (viewerId) {
    const viewerOid = toObjectId(viewerId);
    match.$or = [
      { visibility: 'anyone' },
      { authorId: viewerOid },
      ...(visibleConnectionIds.length ? [{ visibility: 'connections', authorId: { $in: visibleConnectionIds } }] : []),
    ];
  } else {
    match.visibility = 'anyone';
  }

  // Hide private-group posts from home feed unless browsing that group directly
  if (!groupId && !authorId && !companyId && !newsletterId && !onlySaved) {
    match.groupId = null;
  }

  const decoded = decodeCursor(cursor);

  if (sort === 'recent') {
    if (decoded?.createdAt && decoded?.id) {
      const cDate = new Date(decoded.createdAt);
      const cId = toObjectId(decoded.id);
      match.$and = [
        ...(match.$and || []),
        {
          $or: [
            { createdAt: { $lt: cDate } },
            { createdAt: cDate, _id: { $lt: cId } },
          ],
        },
      ];
    }

    const docs = await Post.find(match)
      .sort({ createdAt: -1, _id: -1 })
      .limit(safeLimit + 1)
      .lean();

    const hasMore = docs.length > safeLimit;
    const pageDocs = hasMore ? docs.slice(0, safeLimit) : docs;
    const items = await enrichPosts(pageDocs, viewerId);
    const last = pageDocs[pageDocs.length - 1];
    const nextCursor = hasMore && last ? encodeCursor({ createdAt: last.createdAt, id: last._id }) : null;
    return { items, nextCursor, hasMore };
  }

  // Ranked "Top" feed aggregation pipeline
  const connOids = visibleConnectionIds;
  const followUserOids = [...rel.followedUserIds].map(toObjectId).filter(Boolean);
  const followCompanyOids = [...rel.followedCompanyIds].map(toObjectId).filter(Boolean);
  const viewerOid = viewerId ? toObjectId(viewerId) : null;
  const now = new Date();

  const pipeline = [
    { $match: match },
    {
      $addFields: {
        ageHours: {
          $max: [0.5, { $divide: [{ $subtract: [now, '$createdAt'] }, 3600000] }],
        },
        affinityBoost: {
          $add: [
            viewerOid ? { $cond: [{ $eq: ['$authorId', viewerOid] }, 4, 0] } : 0,
            connOids.length ? { $cond: [{ $in: ['$authorId', connOids] }, 8, 0] } : 0,
            followUserOids.length ? { $cond: [{ $in: ['$authorId', followUserOids] }, 5, 0] } : 0,
            followCompanyOids.length ? { $cond: [{ $in: ['$companyId', followCompanyOids] }, 4, 0] } : 0,
          ],
        },
        engagementScore: {
          $add: [
            { $multiply: [{ $ifNull: ['$reactionsTotal', 0] }, 1.5] },
            { $multiply: [{ $ifNull: ['$commentsCount', 0] }, 3] },
            { $multiply: [{ $ifNull: ['$repostsCount', 0] }, 2.5] },
          ],
        },
      },
    },
    {
      $addFields: {
        rankScore: {
          $divide: [
            { $add: [5, '$affinityBoost', '$engagementScore'] },
            { $pow: [{ $add: [1, { $divide: ['$ageHours', 24] }] }, 0.8] },
          ],
        },
      },
    },
  ];

  // Keyset pagination on offset-free cursor (simple score+id or skip fallback for stable Top feed)
  const skip = decoded?.skip ? Number(decoded.skip) : 0;
  pipeline.push(
    { $sort: { rankScore: -1, createdAt: -1, _id: -1 } },
    { $skip: skip },
    { $limit: safeLimit + 1 }
  );

  const docs = await Post.aggregate(pipeline);
  const hasMore = docs.length > safeLimit;
  const pageDocs = hasMore ? docs.slice(0, safeLimit) : docs;
  const items = await enrichPosts(pageDocs, viewerId);
  const nextCursor = hasMore ? encodeCursor({ skip: skip + safeLimit }) : null;
  return { items, nextCursor, hasMore };
}
