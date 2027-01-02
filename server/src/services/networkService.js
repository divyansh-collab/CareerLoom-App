import { Connection, Profile, Follow, User } from '../models/index.js';
import { toObjectId } from '../utils/pagination.js';

export async function getAcceptedConnectionIds(userId) {
  const conns = await Connection.find({
    status: 'accepted',
    $or: [{ requester: userId }, { recipient: userId }],
  })
    .select('requester recipient')
    .lean();
  return conns.map((c) =>
    String(c.requester) === String(userId) ? String(c.recipient) : String(c.requester)
  );
}

export async function getConnectionStatusMap(viewerId, targetUserIds) {
  const map = new Map();
  if (!viewerId || !targetUserIds.length) return map;
  const conns = await Connection.find({
    $or: [
      { requester: viewerId, recipient: { $in: targetUserIds } },
      { recipient: viewerId, requester: { $in: targetUserIds } },
    ],
  }).lean();
  for (const c of conns) {
    const isRequester = String(c.requester) === String(viewerId);
    const otherId = isRequester ? String(c.recipient) : String(c.requester);
    map.set(otherId, {
      connectionId: c._id,
      status: c.status,
      direction: isRequester ? 'sent' : 'received',
      note: c.note,
    });
  }
  return map;
}

export async function getMutualConnections(userA, userB) {
  const [idsA, idsB] = await Promise.all([
    getAcceptedConnectionIds(userA),
    getAcceptedConnectionIds(userB),
  ]);
  const setB = new Set(idsB);
  const mutualIds = idsA.filter((id) => setB.has(id) && id !== String(userA) && id !== String(userB));
  if (!mutualIds.length) return { count: 0, profiles: [] };
  const profiles = await Profile.find({ userId: { $in: mutualIds.slice(0, 12) } })
    .select('userId fullName slug avatarUrl headline')
    .lean();
  return { count: mutualIds.length, profiles };
}

/**
 * People You May Know (PYMK) recommendation service.
 * Combines 2nd-degree graph traversal (mutual connections), shared skills,
 * shared industry, and shared education/companies to rank suggestions.
 */
