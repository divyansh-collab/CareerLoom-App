import mongoose from 'mongoose';

const companySchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    slug: { type: String, required: true, unique: true, lowercase: true, index: true },
    logoUrl: { type: String, default: '' },
    bannerUrl: { type: String, default: '' },
    tagline: { type: String, default: '', maxlength: 220 },
    overview: { type: String, default: '', maxlength: 4000 },
    industry: { type: String, default: 'Technology' },
    size: {
      type: String,
      enum: ['1-10', '11-50', '51-200', '201-500', '501-1000', '1001-5000', '5001+'],
      default: '51-200',
    },
    website: { type: String, default: '' },
    headquarters: { type: String, default: '' },
    foundedYear: { type: Number, default: null },
    verified: { type: Boolean, default: false },
    specialties: [{ type: String, trim: true }],
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    admins: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        role: { type: String, enum: ['super_admin', 'content_admin', 'recruiter'], default: 'super_admin' },
        _id: false,
      },
    ],
    employees: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        title: { type: String, default: '' },
        verified: { type: Boolean, default: false },
        _id: false,
      },
    ],
    followersCount: { type: Number, default: 0 },
    pageViewsCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

companySchema.index({ name: 'text', tagline: 'text', overview: 'text', industry: 'text', specialties: 'text' });

export const Company = mongoose.model('Company', companySchema);
