import mongoose from 'mongoose';

const reactionCountsSchema = new mongoose.Schema(
  {
    like: { type: Number, default: 0 },
    celebrate: { type: Number, default: 0 },
    support: { type: Number, default: 0 },
    love: { type: Number, default: 0 },
    insightful: { type: Number, default: 0 },
    funny: { type: Number, default: 0 },
  },
  { _id: false }
);

const commentSchema = new mongoose.Schema(
  {
    postId: { type: mongoose.Schema.Types.ObjectId, ref: 'Post', required: true, index: true },
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    parentCommentId: { type: mongoose.Schema.Types.ObjectId, ref: 'Comment', default: null, index: true },
    content: { type: String, required: true, maxlength: 2000, trim: true },
    mentions: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    reactionsSummary: { type: reactionCountsSchema, default: () => ({}) },
    reactionsTotal: { type: Number, default: 0 },
    repliesCount: { type: Number, default: 0 },
    isEdited: { type: Boolean, default: false },
    isDeleted: { type: Boolean, default: false },
  },
  { timestamps: true }
);

commentSchema.index({ postId: 1, parentCommentId: 1, createdAt: 1 });

export const Comment = mongoose.model('Comment', commentSchema);
