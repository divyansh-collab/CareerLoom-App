import mongoose from 'mongoose';

const mediaItemSchema = new mongoose.Schema(
  {
    url: { type: String, required: true },
    type: { type: String, enum: ['image', 'video', 'document'], required: true },
    name: { type: String, default: '' },
    caption: { type: String, default: '' },
    pages: [{ type: String }], // optional slide captions/preview texts for docs
  },
  { _id: false }
);

const pollOptionSchema = new mongoose.Schema(
  {
    text: { type: String, required: true, trim: true, maxlength: 100 },
    votesCount: { type: Number, default: 0 },
  },
  { _id: true }
);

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

const postSchema = new mongoose.Schema(
  {
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    groupId: { type: mongoose.Schema.Types.ObjectId, ref: 'Group', default: null, index: true },
    newsletterId: { type: mongoose.Schema.Types.ObjectId, ref: 'Newsletter', default: null, index: true },
    type: {
      type: String,
      enum: ['post', 'article', 'poll', 'repost', 'document'],
      default: 'post',
    },
    title: { type: String, default: '', maxlength: 200 },
    content: { type: String, default: '', maxlength: 8000 },
    media: [mediaItemSchema],
    poll: {
      question: { type: String, default: '' },
      options: [pollOptionSchema],
      expiresAt: { type: Date, default: null },
      voters: [
        {
          userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
          optionId: { type: mongoose.Schema.Types.ObjectId },
          _id: false,
        },
      ],
    },
    originalPostId: { type: mongoose.Schema.Types.ObjectId, ref: 'Post', default: null },
    visibility: {
      type: String,
      enum: ['anyone', 'connections'],
      default: 'anyone',
      index: true,
    },
    hashtags: [{ type: String, lowercase: true, trim: true, index: true }],
    mentions: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    commentsDisabled: { type: Boolean, default: false },
    impressionsCount: { type: Number, default: 0 },
    reactionsSummary: { type: reactionCountsSchema, default: () => ({}) },
    reactionsTotal: { type: Number, default: 0 },
    commentsCount: { type: Number, default: 0 },
    repostsCount: { type: Number, default: 0 },
    isEdited: { type: Boolean, default: false },
    editedAt: { type: Date, default: null },
    isDeleted: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

postSchema.index({ createdAt: -1, _id: -1 });
postSchema.index({ authorId: 1, createdAt: -1 });
postSchema.index({ title: 'text', content: 'text', hashtags: 'text' });

export const Post = mongoose.model('Post', postSchema);
