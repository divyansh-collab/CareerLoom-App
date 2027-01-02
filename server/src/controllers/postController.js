import {
  Post,
  Comment,
  Reaction,
  REACTION_TYPES,
  SavedItem,
  Hashtag,
  Profile,
  Company,
  Group,
  Newsletter,
  Connection,
  User,
} from '../models/index.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { extractHashtags, extractMentionSlugs } from '../utils/textParser.js';
import { saveUploadedFile } from '../services/storageService.js';
import { getFeed, enrichPosts } from '../services/feedService.js';
import { createNotification } from '../services/notificationService.js';
import { isSafeUrl, asString } from '../utils/security.js';

/**
 * Authorization helper for any single-post read or interaction.
 * Enforces soft-delete, bidirectional blocking, private-group membership, and connections-only visibility.
 */
export async function canViewPost(post, viewer) {
  if (!post || post.isDeleted) return false;
  const viewerId = viewer?._id ? String(viewer._id) : null;
  if (viewer?.role === 'admin') return true;
  if (viewerId && String(post.authorId) === viewerId) return true;

  // Check blocking in either direction
  if (viewerId) {
    const blocked = await User.exists({
      $or: [
        { _id: viewerId, blockedUsers: post.authorId },
        { _id: post.authorId, blockedUsers: viewerId },
      ],
    });
    if (blocked) return false;
  }

  // Private group membership check
  if (post.groupId) {
    const group = await Group.findById(post.groupId).select('privacy members.userId').lean();
    if (!group) return false;
    if (group.privacy === 'private') {
      if (!viewerId) return false;
      const isMember = group.members.some((m) => String(m.userId) === viewerId);
      if (!isMember) return false;
    }
  }

  // Visibility check
  if (post.visibility === 'connections') {
    if (!viewerId) return false;
    const conn = await Connection.exists({
      status: 'accepted',
      $or: [
        { requester: viewerId, recipient: post.authorId },
        { requester: post.authorId, recipient: viewerId },
      ],
    });
    if (!conn) return false;
  }

  return true;
}

async function syncHashtags(tags) {
  if (!tags.length) return;
  await Promise.all(
    tags.map((tag) =>
      Hashtag.findOneAndUpdate(
        { tag },
        { $inc: { postsCount: 1 }, $set: { lastUsedAt: new Date() } },
        { upsert: true, new: true }
      )
    )
  );
}

async function resolveMentions(text) {
  const slugs = extractMentionSlugs(text);
  if (!slugs.length) return [];
  const profiles = await Profile.find({ slug: { $in: slugs } }).select('userId slug').lean();
  return profiles.map((p) => p.userId);
}

export const fetchFeed = asyncHandler(async (req, res) => {
  const groupId = typeof req.query.groupId === 'string' ? req.query.groupId : null;
  if (groupId) {
    const group = await Group.findById(groupId).select('privacy members.userId').lean();
    if (!group) throw new AppError('Group not found.', 404);
    if (group.privacy === 'private' && req.user?.role !== 'admin') {
      const isMember =
        req.user && group.members.some((m) => String(m.userId) === String(req.user._id));
      if (!isMember) throw new AppError('Join this private group to view posts.', 403, 'FORBIDDEN');
    }
  }

  const data = await getFeed({
    viewerId: req.user?._id,
    sort: req.query.sort === 'recent' ? 'recent' : 'top',
    cursor: typeof req.query.cursor === 'string' ? req.query.cursor : null,
    limit: req.query.limit || 10,
    hashtag: typeof req.query.hashtag === 'string' ? req.query.hashtag : null,
    companyId: typeof req.query.companyId === 'string' ? req.query.companyId : null,
    groupId,
    newsletterId: typeof req.query.newsletterId === 'string' ? req.query.newsletterId : null,
  });
  res.json({ success: true, ...data });
});

