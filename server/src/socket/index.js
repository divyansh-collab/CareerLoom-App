import { Server } from 'socket.io';
import mongoose from 'mongoose';
import { User, Conversation } from '../models/index.js';
import { verifyAccessToken } from '../utils/tokens.js';
import { env } from '../config/env.js';

let ioInstance = null;
// Map<userId, Set<socketId>> to support multi-tab presence cleanly
const onlineUsers = new Map();

export function getIO() {
  return ioInstance;
}

export function isUserOnline(userId) {
  const sockets = onlineUsers.get(String(userId));
  return Boolean(sockets && sockets.size > 0);
}

export function getOnlineUserIds() {
  return [...onlineUsers.keys()];
}

/**
 * Immediately terminates all active Socket.io connections for a suspended user.
 */
export function disconnectUserSockets(userId) {
  if (!ioInstance) return;
  const uid = String(userId);
  ioInstance.in(`user:${uid}`).disconnectSockets(true);
  onlineUsers.delete(uid);
  ioInstance.emit('presence:update', { userId: uid, online: false, lastSeen: new Date() });
}

export function initSocket(httpServer) {
  ioInstance = new Server(httpServer, {
    cors: {
      origin: (origin, cb) => {
        if (!origin || env.ALLOWED_ORIGINS.includes(origin)) return cb(null, true);
        return cb(new Error('ORIGIN_NOT_ALLOWED'), false);
      },
      credentials: true,
    },
    maxHttpBufferSize: 1e6, // 1MB WebSocket payload cap
  });

  // Authenticate every WebSocket handshake with the same JWT access token
  ioInstance.use(async (socket, next) => {
    try {
      const rawToken =
        socket.handshake.auth?.token ||
        (socket.handshake.headers.authorization || '').replace(/^Bearer\s+/i, '');
      const token = typeof rawToken === 'string' ? rawToken.trim() : '';
      if (!token) return next(new Error('AUTH_REQUIRED'));
      const decoded = verifyAccessToken(token);
      if (!mongoose.Types.ObjectId.isValid(decoded.sub)) return next(new Error('INVALID_TOKEN'));
      const user = await User.findById(decoded.sub).select('_id status').lean();
      if (!user || user.status === 'suspended') return next(new Error('UNAUTHORIZED'));
      socket.userId = String(user._id);
      return next();
    } catch {
      return next(new Error('INVALID_TOKEN'));
    }
  });

  ioInstance.on('connection', (socket) => {
    const userId = socket.userId;
    socket.join(`user:${userId}`);

    if (!onlineUsers.has(userId)) {
      onlineUsers.set(userId, new Set());
    }
    const wasOffline = onlineUsers.get(userId).size === 0;
    onlineUsers.get(userId).add(socket.id);

    if (wasOffline) {
      ioInstance.emit('presence:update', { userId, online: true });
    }

    socket.emit('presence:list', { onlineUserIds: getOnlineUserIds() });

    socket.on('conversation:join', async (payload) => {
      const conversationId = typeof payload?.conversationId === 'string' ? payload.conversationId : '';
      if (!mongoose.Types.ObjectId.isValid(conversationId)) return;
      const conv = await Conversation.findOne({
        _id: conversationId,
        participants: userId,
      })
        .select('_id')
        .lean();
      if (conv) {
        socket.join(`conv:${conversationId}`);
      }
    });

    socket.on('conversation:leave', (payload) => {
      const conversationId = typeof payload?.conversationId === 'string' ? payload.conversationId : '';
      if (mongoose.Types.ObjectId.isValid(conversationId)) {
        socket.leave(`conv:${conversationId}`);
      }
    });

    socket.on('typing:start', (payload) => {
      const conversationId = typeof payload?.conversationId === 'string' ? payload.conversationId : '';
      if (!mongoose.Types.ObjectId.isValid(conversationId)) return;
      if (!socket.rooms.has(`conv:${conversationId}`)) return;
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversationId,
        userId,
        typing: true,
      });
    });

    socket.on('typing:stop', (payload) => {
      const conversationId = typeof payload?.conversationId === 'string' ? payload.conversationId : '';
      if (!mongoose.Types.ObjectId.isValid(conversationId)) return;
      if (!socket.rooms.has(`conv:${conversationId}`)) return;
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversationId,
        userId,
        typing: false,
      });
    });

    socket.on('disconnect', async () => {
      const set = onlineUsers.get(userId);
      if (set) {
        set.delete(socket.id);
        if (set.size === 0) {
          onlineUsers.delete(userId);
          await User.findByIdAndUpdate(userId, { lastSeen: new Date() }).catch(() => {});
          ioInstance.emit('presence:update', { userId, online: false, lastSeen: new Date() });
        }
      }
    });
  });

  return ioInstance;
}
