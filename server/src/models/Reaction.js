import mongoose from 'mongoose';

export const REACTION_TYPES = ['like', 'celebrate', 'support', 'love', 'insightful', 'funny'];

const reactionSchema = new mongoose.Schema(
  {
    targetType: {
      type: String,
      enum: ['post', 'comment', 'message'],
      required: true,
      index: true,
    },
    targetId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: {
      type: String,
      enum: REACTION_TYPES,
      required: true,
    },
  },
  { timestamps: true }
);

reactionSchema.index({ targetType: 1, targetId: 1, userId: 1 }, { unique: true });

export const Reaction = mongoose.model('Reaction', reactionSchema);
