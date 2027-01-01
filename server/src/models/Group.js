import mongoose from 'mongoose';

const groupSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true, index: true },
    description: { type: String, default: '', maxlength: 3000 },
    rules: [{ type: String, trim: true }],
    coverUrl: { type: String, default: '' },
    privacy: { type: String, enum: ['public', 'private'], default: 'public' },
    category: { type: String, default: 'Technology' },
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    members: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        role: { type: String, enum: ['owner', 'admin', 'member'], default: 'member' },
        joinedAt: { type: Date, default: Date.now },
        _id: false,
      },
    ],
    pendingRequests: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        requestedAt: { type: Date, default: Date.now },
        _id: false,
      },
    ],
    membersCount: { type: Number, default: 1 },
  },
  { timestamps: true }
);

groupSchema.index({ name: 'text', description: 'text', category: 'text' });

export const Group = mongoose.model('Group', groupSchema);
