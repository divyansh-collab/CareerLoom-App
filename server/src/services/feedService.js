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
