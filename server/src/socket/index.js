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

