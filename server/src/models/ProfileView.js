import mongoose from 'mongoose';

const profileViewSchema = new mongoose.Schema(
  {
    profileOwnerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    viewerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    isAnonymous: { type: Boolean, default: false },
    viewedAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false }
);

profileViewSchema.index({ profileOwnerId: 1, viewedAt: -1 });

export const ProfileView = mongoose.model('ProfileView', profileViewSchema);
