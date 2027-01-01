import mongoose from 'mongoose';

const recommendationSchema = new mongoose.Schema(
  {
    recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    relationship: { type: String, required: true, trim: true },
    positionAtTime: { type: String, default: '', trim: true },
    text: { type: String, required: true, maxlength: 2000, trim: true },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'declined', 'hidden'],
      default: 'pending',
    },
  },
  { timestamps: true }
);

export const Recommendation = mongoose.model('Recommendation', recommendationSchema);
