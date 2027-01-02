import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    passwordHash: {
      type: String,
      required: true,
      select: false,
    },
    role: {
      type: String,
      enum: ['user', 'admin'],
      default: 'user',
    },
    status: {
      type: String,
      enum: ['active', 'warned', 'suspended'],
      default: 'active',
    },
    suspensionReason: { type: String, default: '' },
    isVerified: { type: Boolean, default: false },
    verifyTokenHash: { type: String, select: false },
    verifyTokenExpiresAt: { type: Date, select: false },
    resetTokenHash: { type: String, select: false },
    resetTokenExpiresAt: { type: Date, select: false },
    premiumTier: {
      type: String,
      enum: ['free', 'pro', 'recruiter'],
      default: 'free',
    },
    inMailCredits: { type: Number, default: 3 },
    settings: {
      privacy: {
        profileVisibility: {
          type: String,
          enum: ['public', 'connections', 'private'],
          default: 'public',
        },
        showEmail: {
          type: String,
          enum: ['everyone', 'connections', 'only_me'],
          default: 'connections',
        },
        showConnections: {
          type: String,
          enum: ['everyone', 'connections', 'only_me'],
          default: 'everyone',
        },
        allowAnonymousViews: { type: Boolean, default: false },
        allowMessagesFrom: {
          type: String,
          enum: ['everyone', 'connections'],
          default: 'everyone',
        },
      },
      notifications: {
        reactions: { type: Boolean, default: true },
        comments: { type: Boolean, default: true },
        mentions: { type: Boolean, default: true },
        connections: { type: Boolean, default: true },
        messages: { type: Boolean, default: true },
        jobs: { type: Boolean, default: true },
        profileViews: { type: Boolean, default: true },
      },
      theme: {
        type: String,
        enum: ['light', 'dark'],
        default: 'light',
      },
    },
    blockedUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    mutedUsers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    lastSeen: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);
