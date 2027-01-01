import mongoose from 'mongoose';

const followSchema = new mongoose.Schema(
  {
    follower: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    targetType: {
      type: String,
      enum: ['user', 'company', 'hashtag'],
      required: true,
      index: true,
    },
    targetId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },
    targetTag: { type: String, lowercase: true, trim: true, default: null, index: true },
  },
  { timestamps: true }
);

followSchema.index(
  { follower: 1, targetType: 1, targetId: 1, targetTag: 1 },
  { unique: true }
);

export const Follow = mongoose.model('Follow', followSchema);
