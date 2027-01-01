import mongoose from 'mongoose';

const endorsementSchema = new mongoose.Schema(
  {
    profileUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    skillName: { type: String, required: true, lowercase: true, trim: true },
    endorserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true }
);

endorsementSchema.index({ profileUserId: 1, skillName: 1, endorserId: 1 }, { unique: true });

export const Endorsement = mongoose.model('Endorsement', endorsementSchema);
