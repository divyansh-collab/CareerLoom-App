import mongoose from 'mongoose';

const jobAlertSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    label: { type: String, required: true, trim: true, maxlength: 100 },
    query: { type: String, default: '' },
    location: { type: String, default: '' },
    workplaceType: { type: String, default: '' },
    jobType: { type: String, default: '' },
    experienceLevel: { type: String, default: '' },
    active: { type: Boolean, default: true },
  },
  { timestamps: true }
);

export const JobAlert = mongoose.model('JobAlert', jobAlertSchema);
