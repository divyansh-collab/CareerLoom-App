import { Notification, User, Profile } from '../models/index.js';
import { getIO } from '../socket/index.js';

const TYPE_TO_SETTING = {
  reaction: 'reactions',
  comment: 'comments',
  reply: 'comments',
  mention: 'mentions',
  repost: 'reactions',
  connection_request: 'connections',
  connection_accepted: 'connections',
  follow: 'connections',
  endorsement: 'connections',
  recommendation: 'connections',
  profile_view: 'profileViews',
  message: 'messages',
  job_application: 'jobs',
  application_status: 'jobs',
};

export async function createNotification({
  recipientId,
  actorId = null,
  type,
  category = 'all',
  entityType = '',
  entityId = null,
  message,
  link = '/',
}) {
  if (!recipientId) return null;
  if (actorId && String(recipientId) === String(actorId)) return null;

  const recipient = await User.findById(recipientId).select('settings blockedUsers').lean();
  if (!recipient) return null;

  // Respect block list
  if (actorId && recipient.blockedUsers?.some((id) => String(id) === String(actorId))) {
    return null;
  }

  // Respect notification preference
  const settingKey = TYPE_TO_SETTING[type];
  if (settingKey && recipient.settings?.notifications?.[settingKey] === false) {
    return null;
  }

  const notification = await Notification.create({
    recipientId,
    actorId,
    type,
    category,
    entityType,
    entityId,
    message,
    link,
  });

  // Enrich actor profile for real-time toast/badge push
  let actorProfile = null;
  if (actorId) {
    actorProfile = await Profile.findOne({ userId: actorId })
      .select('userId fullName slug avatarUrl headline')
      .lean();
  }

  const payload = {
    ...notification.toObject(),
    actor: actorProfile,
  };

  const io = getIO();
  if (io) {
    io.to(`user:${recipientId}`).emit('notification:new', payload);
  }

  return payload;
}
