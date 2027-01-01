import mongoose from 'mongoose';

const notificationSchema = new mongoose.Schema(
  {
    recipientId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    type: {
      type: String,
      enum: [
        'reaction',
        'comment',
        'reply',
        'mention',
        'repost',
        'connection_request',
        'connection_accepted',
        'follow',
        'endorsement',
        'recommendation',
        'profile_view',
        'message',
        'job_application',
        'application_status',
        'company_invite',
        'group_invite',
        'group_approved',
        'event_rsvp',
        'newsletter_issue',
        'system',
      ],
      required: true,
    },
    category: {
      type: String,
      enum: ['all', 'my_posts', 'mentions'],
      default: 'all',
    },
    entityType: { type: String, default: '' },
    entityId: { type: mongoose.Schema.Types.ObjectId, default: null },
    message: { type: String, required: true },
    link: { type: String, default: '/' },
    isRead: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

notificationSchema.index({ recipientId: 1, createdAt: -1 });

export const Notification = mongoose.model('Notification', notificationSchema);
