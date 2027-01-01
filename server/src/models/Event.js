import mongoose from 'mongoose';

const eventSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 140 },
    description: { type: String, default: '', maxlength: 4000 },
    coverUrl: { type: String, default: '' },
    hostUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    hostCompanyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null },
    type: { type: String, enum: ['online', 'in-person'], default: 'online' },
    locationOrLink: { type: String, default: '' },
    startAt: { type: Date, required: true, index: true },
    endAt: { type: Date, default: null },
    category: { type: String, default: 'Tech Talk' },
    attendees: [
      {
        userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
        status: { type: String, enum: ['going', 'interested'], default: 'going' },
        _id: false,
      },
    ],
    attendeesCount: { type: Number, default: 1 },
  },
  { timestamps: true }
);

eventSchema.index({ title: 'text', description: 'text', category: 'text' });

export const Event = mongoose.model('Event', eventSchema);
