import mongoose from 'mongoose';

const savedItemSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    itemType: {
      type: String,
      enum: ['post', 'job', 'course'],
      required: true,
    },
    itemId: { type: mongoose.Schema.Types.ObjectId, required: true },
  },
  { timestamps: true }
);

savedItemSchema.index({ userId: 1, itemType: 1, itemId: 1 }, { unique: true });

export const SavedItem = mongoose.model('SavedItem', savedItemSchema);
