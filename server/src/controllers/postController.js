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

export const getSinglePost = asyncHandler(async (req, res) => {
  const post = await Post.findOne({ _id: req.params.id, isDeleted: false }).lean();
  if (!post) throw new AppError('Post not found.', 404);
  if (!(await canViewPost(post, req.user))) {
    throw new AppError('You do not have permission to view this post.', 403, 'FORBIDDEN');
  }
  const [enriched] = await enrichPosts([post], req.user?._id);
  res.json({ success: true, post: enriched });
});

export const createPost = asyncHandler(async (req, res) => {
  const typeRaw = asString(req.body.type, 'post');
  const type = ['post', 'article', 'poll', 'repost', 'document'].includes(typeRaw) ? typeRaw : 'post';
  const title = asString(req.body.title).trim().slice(0, 200);
  const content = asString(req.body.content).trim().slice(0, 8000);
  const visibility = req.body.visibility === 'connections' ? 'connections' : 'anyone';
  const commentsDisabled = req.body.commentsDisabled === true || req.body.commentsDisabled === 'true';
  const companyId = typeof req.body.companyId === 'string' && req.body.companyId ? req.body.companyId : null;
  const groupId = typeof req.body.groupId === 'string' && req.body.groupId ? req.body.groupId : null;
  const newsletterId = typeof req.body.newsletterId === 'string' && req.body.newsletterId ? req.body.newsletterId : null;
  const originalPostId = typeof req.body.originalPostId === 'string' && req.body.originalPostId ? req.body.originalPostId : null;

  if (companyId) {
    const company = await Company.findById(companyId).select('admins').lean();
    if (!company) throw new AppError('Company not found.', 404);
    const isAdmin = company.admins.some((a) => String(a.userId) === String(req.user._id));
    if (!isAdmin && req.user.role !== 'admin') {
      throw new AppError('Only company admins can post on behalf of this company.', 403);
    }
  }

  if (groupId) {
    const group = await Group.findById(groupId).select('members').lean();
    if (!group) throw new AppError('Group not found.', 404);
    const isMember = group.members.some((m) => String(m.userId) === String(req.user._id));
    if (!isMember) throw new AppError('Join the group before posting.', 403);
  }

  let newsletterDoc = null;
  if (newsletterId) {
    newsletterDoc = await Newsletter.findById(newsletterId);
    if (!newsletterDoc) throw new AppError('Newsletter not found.', 404);
    if (String(newsletterDoc.authorId) !== String(req.user._id)) {
      throw new AppError('Only the newsletter author can publish issues.', 403);
    }
  }

  // Verify original post exists and viewer is allowed to repost it (no leaking private posts!)
  let origPost = null;
  if (originalPostId) {
    origPost = await Post.findOne({ _id: originalPostId, isDeleted: false });
    if (!origPost || !(await canViewPost(origPost, req.user))) {
      throw new AppError('Original post not available to repost.', 403, 'FORBIDDEN');
    }
  }

  // Validate any JSON-provided media URLs
  const safeInputMedia = [];
  if (Array.isArray(req.body.media)) {
    for (const m of req.body.media.slice(0, 6)) {
      if (m && isSafeUrl(m.url, { allowRelativeUpload: true }) && ['image', 'video', 'document'].includes(m.type)) {
        safeInputMedia.push({
          url: m.url,
          type: m.type,
          name: asString(m.name).slice(0, 140),
          caption: asString(m.caption).slice(0, 300),
        });
      }
    }
  }

  const uploadedMedia = [];
  if (Array.isArray(req.files) && req.files.length) {
    for (const file of req.files) {
      const saved = await saveUploadedFile(file);
      uploadedMedia.push({ url: saved.url, type: saved.type, name: saved.name });
    }
  }
  const combinedMedia = [...safeInputMedia, ...uploadedMedia].slice(0, 6);

  let parsedPoll = undefined;
  if (type === 'poll' && req.body.poll) {
    let pollData;
    try {
      pollData = typeof req.body.poll === 'string' ? JSON.parse(req.body.poll) : req.body.poll;
    } catch {
      throw new AppError('Invalid poll payload.', 400);
    }
    if (!pollData?.question || !Array.isArray(pollData.options) || pollData.options.length < 2) {
      throw new AppError('Polls require a question and at least 2 options.', 400);
    }
    const cleanOptions = pollData.options
      .filter((o) => typeof o === 'string' && o.trim())
      .slice(0, 6)
      .map((text) => ({ text: text.trim().slice(0, 100), votesCount: 0 }));
    if (cleanOptions.length < 2) throw new AppError('Provide at least 2 valid poll options.', 400);
    const days = Math.min(30, Math.max(1, Number(pollData.durationDays) || 7));
    parsedPoll = {
      question: String(pollData.question).trim().slice(0, 200),
      options: cleanOptions,
      expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
      voters: [],
    };
  }

  if (!content && !title && !combinedMedia.length && !parsedPoll && !origPost) {
    throw new AppError('Post cannot be empty.', 400);
  }

  const hashtags = extractHashtags(`${title} ${content}`);
  const mentions = await resolveMentions(content);

  const post = await Post.create({
    authorId: req.user._id,
    companyId,
    groupId,
    newsletterId,
    type: parsedPoll ? 'poll' : origPost ? 'repost' : type,
    title,
    content,
    media: combinedMedia,
    poll: parsedPoll,
    originalPostId: origPost ? origPost._id : null,
    visibility,
    hashtags,
    mentions,
    commentsDisabled,
  });

  await syncHashtags(hashtags);

  const authorProfile = await Profile.findOne({ userId: req.user._id }).select('fullName slug').lean();

  if (origPost) {
    await Post.updateOne({ _id: origPost._id }, { $inc: { repostsCount: 1 } });
    await createNotification({
      recipientId: origPost.authorId,
      actorId: req.user._id,
      type: 'repost',
      category: 'my_posts',
      entityType: 'post',
      entityId: post._id,
      message: `${authorProfile?.fullName || 'Someone'} reposted your post`,
      link: `/posts/${origPost._id}`,
    });
  }

  await Promise.all(
    mentions.map((uid) =>
      createNotification({
        recipientId: uid,
        actorId: req.user._id,
        type: 'mention',
        category: 'mentions',
        entityType: 'post',
        entityId: post._id,
        message: `${authorProfile?.fullName || 'Someone'} mentioned you in a post`,
        link: `/posts/${post._id}`,
      })
    )
  );

  if (newsletterDoc && newsletterDoc.subscribers?.length) {
    await Promise.all(
      newsletterDoc.subscribers.map((subId) =>
        createNotification({
          recipientId: subId,
          actorId: req.user._id,
          type: 'newsletter_issue',
          entityType: 'newsletter',
          entityId: newsletterDoc._id,
          message: `New issue in "${newsletterDoc.title}": ${title || 'Read now'}`,
          link: `/posts/${post._id}`,
        })
      )
    );
  }

  const [enriched] = await enrichPosts([post.toObject()], req.user._id);
  res.status(201).json({ success: true, post: enriched });
});

export const updatePost = asyncHandler(async (req, res) => {
  const post = await Post.findOne({ _id: req.params.id, isDeleted: false });
  if (!post) throw new AppError('Post not found.', 404);
  if (String(post.authorId) !== String(req.user._id) && req.user.role !== 'admin') {
    throw new AppError('You can only edit your own posts.', 403);
  }
  if (typeof req.body.content === 'string') post.content = req.body.content.trim().slice(0, 8000);
  if (typeof req.body.title === 'string') post.title = req.body.title.trim().slice(0, 200);
  if (req.body.visibility === 'anyone' || req.body.visibility === 'connections') {
    post.visibility = req.body.visibility;
  }
  if (typeof req.body.commentsDisabled === 'boolean') post.commentsDisabled = req.body.commentsDisabled;
  post.hashtags = extractHashtags(`${post.title} ${post.content}`);
  post.isEdited = true;
  post.editedAt = new Date();
  await post.save();
  const [enriched] = await enrichPosts([post.toObject()], req.user._id);
  res.json({ success: true, post: enriched });
});

export const deletePost = asyncHandler(async (req, res) => {
  const post = await Post.findOne({ _id: req.params.id, isDeleted: false });
  if (!post) throw new AppError('Post not found.', 404);
  if (String(post.authorId) !== String(req.user._id) && req.user.role !== 'admin') {
    throw new AppError('You can only delete your own posts.', 403);
  }
  await Post.updateOne({ _id: post._id, isDeleted: false }, { $set: { isDeleted: true } });
  res.json({ success: true, message: 'Post deleted.' });
});

export const reactToPost = asyncHandler(async (req, res) => {
  const { type } = req.body;
  if (!REACTION_TYPES.includes(type)) throw new AppError('Invalid reaction type.', 400);

  const post = await Post.findOne({ _id: req.params.id, isDeleted: false });
  if (!post) throw new AppError('Post not found.', 404);
  if (!(await canViewPost(post, req.user))) {
    throw new AppError('Cannot react to this post.', 403, 'FORBIDDEN');
  }

  const existing = await Reaction.findOne({
    targetType: 'post',
    targetId: post._id,
    userId: req.user._id,
  });

  let myReaction = null;
  if (!existing) {
    await Reaction.create({ targetType: 'post', targetId: post._id, userId: req.user._id, type });
    post.reactionsSummary[type] = (post.reactionsSummary[type] || 0) + 1;
    post.reactionsTotal = (post.reactionsTotal || 0) + 1;
    myReaction = type;

    const actorProf = await Profile.findOne({ userId: req.user._id }).select('fullName').lean();
    await createNotification({
      recipientId: post.authorId,
      actorId: req.user._id,
      type: 'reaction',
      category: 'my_posts',
      entityType: 'post',
      entityId: post._id,
      message: `${actorProf?.fullName || 'Someone'} reacted (${type}) to your post`,
      link: `/posts/${post._id}`,
    });
  } else if (existing.type === type) {
    await existing.deleteOne();
    post.reactionsSummary[type] = Math.max(0, (post.reactionsSummary[type] || 0) - 1);
    post.reactionsTotal = Math.max(0, (post.reactionsTotal || 0) - 1);
  } else {
    const prevType = existing.type;
    existing.type = type;
    await existing.save();
    post.reactionsSummary[prevType] = Math.max(0, (post.reactionsSummary[prevType] || 0) - 1);
    post.reactionsSummary[type] = (post.reactionsSummary[type] || 0) + 1;
    myReaction = type;
  }

  await post.save();
  res.json({
    success: true,
    myReaction,
    reactionsSummary: post.reactionsSummary,
    reactionsTotal: post.reactionsTotal,
  });
});

export const votePoll = asyncHandler(async (req, res) => {
  const { optionId } = req.body;
  const post = await Post.findOne({ _id: req.params.id, isDeleted: false });
  if (!post || !post.poll?.options?.length) throw new AppError('Poll not found.', 404);
  if (!(await canViewPost(post, req.user))) {
    throw new AppError('Cannot vote in this poll.', 403, 'FORBIDDEN');
  }
  if (post.poll.expiresAt && new Date(post.poll.expiresAt) < new Date()) {
    throw new AppError('This poll has closed.', 400);
  }
  const option = post.poll.options.id(optionId);
  if (!option) throw new AppError('Poll option not found.', 404);

  const existingVote = post.poll.voters.find((v) => String(v.userId) === String(req.user._id));
  if (existingVote) {
    if (String(existingVote.optionId) !== String(optionId)) {
      const prevOpt = post.poll.options.id(existingVote.optionId);
      if (prevOpt) prevOpt.votesCount = Math.max(0, prevOpt.votesCount - 1);
      existingVote.optionId = optionId;
      option.votesCount += 1;
      await post.save();
    }
  } else {
    post.poll.voters.push({ userId: req.user._id, optionId });
    option.votesCount += 1;
    await post.save();
  }

  res.json({
    success: true,
    poll: {
      question: post.poll.question,
      expiresAt: post.poll.expiresAt,
      options: post.poll.options,
      totalVotes: post.poll.options.reduce((s, o) => s + o.votesCount, 0),
      myVote: String(optionId),
    },
  });
});

export const toggleSavePost = asyncHandler(async (req, res) => {
  const post = await Post.findOne({ _id: req.params.id, isDeleted: false }).lean();
  if (!post || !(await canViewPost(post, req.user))) {
    throw new AppError('Post not found.', 404);
  }
  const existing = await SavedItem.findOne({
    userId: req.user._id,
    itemType: 'post',
    itemId: post._id,
  });
  let isSaved;
  if (existing) {
    await existing.deleteOne();
    isSaved = false;
  } else {
    await SavedItem.create({ userId: req.user._id, itemType: 'post', itemId: post._id });
    isSaved = true;
  }
  res.json({ success: true, isSaved });
});

export const getSavedPosts = asyncHandler(async (req, res) => {
  const data = await getFeed({ viewerId: req.user._id, sort: 'recent', onlySaved: true, limit: 30 });
  res.json({ success: true, ...data });
});

export const recordImpression = asyncHandler(async (req, res) => {
  const post = await Post.findOne({ _id: req.params.id, isDeleted: false }).lean();
  if (!post || !(await canViewPost(post, req.user))) {
    return res.json({ success: true });
  }
  await Post.updateOne({ _id: post._id }, { $inc: { impressionsCount: 1 } });
  res.json({ success: true });
});

export const getComments = asyncHandler(async (req, res) => {
  const post = await Post.findOne({ _id: req.params.id, isDeleted: false }).lean();
  if (!post || !(await canViewPost(post, req.user))) {
    throw new AppError('Post not found or inaccessible.', 404);
  }
  const comments = await Comment.find({ postId: post._id, isDeleted: false })
    .sort({ createdAt: 1 })
    .lean();

  const authorIds = [...new Set(comments.map((c) => String(c.authorId)))];
  const commentIds = comments.map((c) => c._id);

  const [profiles, myReactions] = await Promise.all([
    Profile.find({ userId: { $in: authorIds } })
      .select('userId fullName slug avatarUrl headline')
      .lean(),
    req.user
      ? Reaction.find({ targetType: 'comment', targetId: { $in: commentIds }, userId: req.user._id })
          .select('targetId type')
          .lean()
      : [],
  ]);

  const profileMap = new Map(profiles.map((p) => [String(p.userId), p]));
  const reactMap = new Map(myReactions.map((r) => [String(r.targetId), r.type]));

  const formatted = comments.map((c) => ({
    ...c,
    author: profileMap.get(String(c.authorId)) || null,
    myReaction: reactMap.get(String(c._id)) || null,
    replies: [],
  }));

  const byId = new Map(formatted.map((c) => [String(c._id), c]));
  const topLevel = [];
  for (const c of formatted) {
    if (c.parentCommentId && byId.has(String(c.parentCommentId))) {
      byId.get(String(c.parentCommentId)).replies.push(c);
    } else {
      topLevel.push(c);
    }
  }

  res.json({ success: true, comments: topLevel });
});

export const addComment = asyncHandler(async (req, res) => {
  const post = await Post.findOne({ _id: req.params.id, isDeleted: false });
  if (!post || !(await canViewPost(post, req.user))) {
    throw new AppError('Post not found or inaccessible.', 404);
  }
  if (post.commentsDisabled) throw new AppError('Comments are disabled for this post.', 403);

  const { content, parentCommentId = null } = req.body;
  const mentions = await resolveMentions(content);

  const comment = await Comment.create({
    postId: post._id,
    authorId: req.user._id,
    parentCommentId: parentCommentId || null,
    content: content.trim(),
    mentions,
  });

  await Post.updateOne({ _id: post._id }, { $inc: { commentsCount: 1 } });
  const updatedPost = await Post.findById(post._id).select('commentsCount').lean();

  const actorProf = await Profile.findOne({ userId: req.user._id })
    .select('userId fullName slug avatarUrl headline')
    .lean();

  if (parentCommentId) {
    const parent = await Comment.findByIdAndUpdate(parentCommentId, { $inc: { repliesCount: 1 } });
    if (parent) {
      await createNotification({
        recipientId: parent.authorId,
        actorId: req.user._id,
        type: 'reply',
        category: 'my_posts',
        entityType: 'post',
        entityId: post._id,
        message: `${actorProf?.fullName || 'Someone'} replied to your comment`,
        link: `/posts/${post._id}`,
      });
    }
  } else {
    await createNotification({
      recipientId: post.authorId,
      actorId: req.user._id,
      type: 'comment',
      category: 'my_posts',
      entityType: 'post',
      entityId: post._id,
      message: `${actorProf?.fullName || 'Someone'} commented on your post`,
      link: `/posts/${post._id}`,
    });
  }

  res.status(201).json({
    success: true,
    comment: { ...comment.toObject(), author: actorProf, myReaction: null, replies: [] },
    commentsCount: updatedPost?.commentsCount || 1,
  });
});

export const updateComment = asyncHandler(async (req, res) => {
  const comment = await Comment.findOne({ _id: req.params.commentId, isDeleted: false });
  if (!comment) throw new AppError('Comment not found.', 404);
  if (String(comment.authorId) !== String(req.user._id) && req.user.role !== 'admin') {
    throw new AppError('Not allowed to edit this comment.', 403);
  }
  const content = asString(req.body.content).trim().slice(0, 2000);
  if (!content) throw new AppError('Comment cannot be empty.', 400);
  comment.content = content;
  comment.isEdited = true;
  await comment.save();
  res.json({ success: true, comment });
});

export const deleteComment = asyncHandler(async (req, res) => {
  const existing = await Comment.findOne({ _id: req.params.commentId, isDeleted: false }).lean();
  if (!existing) throw new AppError('Comment not found.', 404);
  if (String(existing.authorId) !== String(req.user._id) && req.user.role !== 'admin') {
    throw new AppError('Not allowed to delete this comment.', 403);
  }
  // Atomic soft delete prevents double-decrementing commentsCount on concurrent deletes
  const deleted = await Comment.findOneAndUpdate(
    { _id: existing._id, isDeleted: false },
    { $set: { isDeleted: true } }
  );
  if (deleted) {
    await Post.updateOne({ _id: existing.postId, commentsCount: { $gt: 0 } }, { $inc: { commentsCount: -1 } });
  }
  res.json({ success: true, message: 'Comment deleted.' });
});

export const reactToComment = asyncHandler(async (req, res) => {
  const type = REACTION_TYPES.includes(req.body.type) ? req.body.type : 'like';
  const comment = await Comment.findOne({ _id: req.params.commentId, isDeleted: false });
  if (!comment) throw new AppError('Comment not found.', 404);
  const post = await Post.findOne({ _id: comment.postId, isDeleted: false }).lean();
  if (!post || !(await canViewPost(post, req.user))) {
    throw new AppError('Cannot react to this comment.', 403, 'FORBIDDEN');
  }

  const existing = await Reaction.findOne({
    targetType: 'comment',
    targetId: comment._id,
    userId: req.user._id,
  });
  let myReaction = null;
  if (!existing) {
    await Reaction.create({ targetType: 'comment', targetId: comment._id, userId: req.user._id, type });
    comment.reactionsSummary[type] = (comment.reactionsSummary[type] || 0) + 1;
    comment.reactionsTotal = (comment.reactionsTotal || 0) + 1;
    myReaction = type;
  } else if (existing.type === type) {
    await existing.deleteOne();
    comment.reactionsSummary[type] = Math.max(0, (comment.reactionsSummary[type] || 0) - 1);
    comment.reactionsTotal = Math.max(0, (comment.reactionsTotal || 0) - 1);
  } else {
    comment.reactionsSummary[existing.type] = Math.max(0, (comment.reactionsSummary[existing.type] || 0) - 1);
    comment.reactionsSummary[type] = (comment.reactionsSummary[type] || 0) + 1;
    existing.type = type;
    await existing.save();
    myReaction = type;
  }
  await comment.save();
  res.json({ success: true, myReaction, reactionsTotal: comment.reactionsTotal, reactionsSummary: comment.reactionsSummary });
});

export const getTrendingHashtags = asyncHandler(async (req, res) => {
  const tags = await Hashtag.find().sort({ postsCount: -1, lastUsedAt: -1 }).limit(10).lean();
  const { Follow } = await import('../models/index.js');
  const followed = req.user
    ? await Follow.find({ follower: req.user._id, targetType: 'hashtag' }).select('targetTag').lean()
    : [];
  const followSet = new Set(followed.map((f) => f.targetTag));
  res.json({
    success: true,
    hashtags: tags.map((t) => ({ ...t, isFollowing: followSet.has(t.tag) })),
  });
});
