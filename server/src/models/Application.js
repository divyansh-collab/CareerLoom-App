import mongoose from 'mongoose';

export const APPLICATION_STAGES = ['applied', 'review', 'shortlisted', 'interview', 'rejected', 'hired'];

const applicationSchema = new mongoose.Schema(
  {
    jobId: { type: mongoose.Schema.Types.ObjectId, ref: 'Job', required: true, index: true },
    applicantId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    email: { type: String, required: true },
    phone: { type: String, default: '' },
    resumeUrl: { type: String, default: '' },
    resumeName: { type: String, default: '' },
    coverNote: { type: String, default: '', maxlength: 2000 },
    answers: [
      {
        question: { type: String },
        answer: { type: String },
        _id: false,
      },
    ],
    stage: {
      type: String,
      enum: APPLICATION_STAGES,
      default: 'applied',
      index: true,
    },
    recruiterNotes: { type: String, default: '', maxlength: 2000 },
    history: [
      {
        stage: { type: String, enum: APPLICATION_STAGES },
        changedAt: { type: Date, default: Date.now },
        note: { type: String, default: '' },
        _id: false,
      },
    ],
  },
  { timestamps: true }
);

applicationSchema.index({ jobId: 1, applicantId: 1 }, { unique: true });

export const Application = mongoose.model('Application', applicationSchema);
