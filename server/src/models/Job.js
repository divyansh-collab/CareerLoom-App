import mongoose from 'mongoose';

const jobSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 140 },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null, index: true },
    companyName: { type: String, required: true, trim: true },
    companyLogo: { type: String, default: '' },
    postedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    description: { type: String, required: true, maxlength: 8000 },
    requirements: [{ type: String, trim: true }],
    responsibilities: [{ type: String, trim: true }],
    location: { type: String, required: true, trim: true },
    workplaceType: {
      type: String,
      enum: ['remote', 'hybrid', 'onsite'],
      default: 'hybrid',
      index: true,
    },
    jobType: {
      type: String,
      enum: ['full-time', 'part-time', 'contract', 'internship', 'freelance'],
      default: 'full-time',
      index: true,
    },
    experienceLevel: {
      type: String,
      enum: ['entry', 'associate', 'mid-senior', 'director', 'executive'],
      default: 'mid-senior',
      index: true,
    },
    salaryMin: { type: Number, default: null },
    salaryMax: { type: Number, default: null },
    salaryCurrency: { type: String, default: 'INR' },
    skills: [{ type: String, trim: true }],
    easyApply: { type: Boolean, default: true, index: true },
    externalUrl: { type: String, default: '' },
    screeningQuestions: [
      {
        question: { type: String, required: true },
        required: { type: Boolean, default: false },
      },
    ],
    status: {
      type: String,
      enum: ['open', 'paused', 'closed'],
      default: 'open',
      index: true,
    },
    applicantsCount: { type: Number, default: 0 },
    viewsCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

jobSchema.index({ title: 'text', companyName: 'text', description: 'text', location: 'text', skills: 'text' });

export const Job = mongoose.model('Job', jobSchema);
