import mongoose from 'mongoose';

const connectionSchema = new mongoose.Schema(
  {
    requester: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    recipient: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'ignored'],
      default: 'pending',
      index: true,
    },
    note: { type: String, default: '', maxlength: 300 },
    acceptedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

connectionSchema.index({ requester: 1, recipient: 1 }, { unique: true });

export const Connection = mongoose.model('Connection', connectionSchema);
