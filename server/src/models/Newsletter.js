import mongoose from 'mongoose';

const newsletterSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true, index: true },
    description: { type: String, default: '', maxlength: 1500 },
    coverUrl: { type: String, default: '' },
    authorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null },
    cadence: {
      type: String,
      enum: ['Daily', 'Weekly', 'Biweekly', 'Monthly'],
      default: 'Weekly',
    },
    subscribers: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    subscribersCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

newsletterSchema.index({ title: 'text', description: 'text' });

export const Newsletter = mongoose.model('Newsletter', newsletterSchema);
