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
export async function getSuggestions(viewerId, limit = 10) {
  const viewerOid = toObjectId(viewerId);
  const [viewerProfile, viewerUser, existingConns, following] = await Promise.all([
    Profile.findOne({ userId: viewerOid }).lean(),
    User.findById(viewerOid).select('blockedUsers').lean(),
    Connection.find({ $or: [{ requester: viewerOid }, { recipient: viewerOid }] })
      .select('requester recipient status')
      .lean(),
    Follow.find({ follower: viewerOid, targetType: 'user' }).select('targetId').lean(),
  ]);

  const myConnIds = new Set();
  const excludedIds = new Set([String(viewerOid), ...(viewerUser?.blockedUsers || []).map(String)]);
  for (const c of existingConns) {
    const other = String(c.requester) === String(viewerOid) ? String(c.recipient) : String(c.requester);
    if (c.status === 'accepted') myConnIds.add(other);
    excludedIds.add(other);
  }
  const followSet = new Set(following.map((f) => String(f.targetId)));

  // Find 2nd-degree connections (connections of my connections)
  const mutualCountMap = new Map();
  if (myConnIds.size > 0) {
    const firstDegreeOids = [...myConnIds].map(toObjectId);
    const secondDegreeConns = await Connection.find({
      status: 'accepted',
      $or: [{ requester: { $in: firstDegreeOids } }, { recipient: { $in: firstDegreeOids } }],
    })
      .select('requester recipient')
      .lean();
    for (const c of secondDegreeConns) {
      const a = String(c.requester);
      const b = String(c.recipient);
      if (myConnIds.has(a) && !excludedIds.has(b)) {
        mutualCountMap.set(b, (mutualCountMap.get(b) || 0) + 1);
      }
      if (myConnIds.has(b) && !excludedIds.has(a)) {
        mutualCountMap.set(a, (mutualCountMap.get(a) || 0) + 1);
      }
    }
  }

  const excludedOids = [...excludedIds].map(toObjectId).filter(Boolean);
  const candidates = await Profile.find({ userId: { $nin: excludedOids } })
    .select('userId fullName slug avatarUrl bannerUrl headline industry location skills experience education openToHire openToWork followersCount')
    .limit(60)
    .lean();

  const mySkills = new Set((viewerProfile?.skills || []).map((s) => s.name.toLowerCase()));
  const myCompanies = new Set((viewerProfile?.experience || []).map((e) => e.company.toLowerCase()));
  const mySchools = new Set((viewerProfile?.education || []).map((e) => e.school.toLowerCase()));

  const scored = candidates.map((p) => {
    const uid = String(p.userId);
    const mutualCount = mutualCountMap.get(uid) || 0;
    const sharedSkills = (p.skills || []).filter((s) => mySkills.has(s.name.toLowerCase())).length;
    const sharedCompany = (p.experience || []).some((e) => myCompanies.has(e.company.toLowerCase()));
    const sharedSchool = (p.education || []).some((e) => mySchools.has(e.school.toLowerCase()));
    const sameIndustry = viewerProfile?.industry && p.industry === viewerProfile.industry;

    let reason = 'Popular on CareerLoom';
    if (mutualCount > 0) reason = `${mutualCount} mutual connection${mutualCount > 1 ? 's' : ''}`;
    else if (sharedCompany) reason = 'Worked at a similar company';
    else if (sharedSchool) reason = 'Attended the same school';
    else if (sharedSkills > 0) reason = `${sharedSkills} shared skill${sharedSkills > 1 ? 's' : ''}`;
    else if (sameIndustry) reason = `Also in ${p.industry}`;

    const score =
      mutualCount * 10 +
      (sharedCompany ? 8 : 0) +
      (sharedSchool ? 7 : 0) +
      sharedSkills * 3 +
      (sameIndustry ? 4 : 0) +
      (p.followersCount || 0) * 0.1;

    return {
      userId: p.userId,
      fullName: p.fullName,
      slug: p.slug,
      avatarUrl: p.avatarUrl,
      bannerUrl: p.bannerUrl,
      headline: p.headline,
      industry: p.industry,
      location: p.location,
      openToHire: p.openToHire,
      openToWork: p.openToWork,
      mutualCount,
      isFollowing: followSet.has(uid),
      reason,
      score,
    };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

export async function syncConnectionCounts(userIdA, userIdB) {
  const [countA, countB] = await Promise.all([
    Connection.countDocuments({ status: 'accepted', $or: [{ requester: userIdA }, { recipient: userIdA }] }),
    Connection.countDocuments({ status: 'accepted', $or: [{ requester: userIdB }, { recipient: userIdB }] }),
  ]);
  await Promise.all([
    Profile.updateOne({ userId: userIdA }, { connectionsCount: countA }),
    Profile.updateOne({ userId: userIdB }, { connectionsCount: countB }),
  ]);
}
