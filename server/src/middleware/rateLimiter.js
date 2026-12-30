import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

const skipInTest = () => env.NODE_ENV === 'test';

export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 350,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many requests. Please slow down.' },
});

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isProd ? 15 : 50,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many authentication attempts. Try again later.' },
});

export const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: env.isProd ? 30 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  message: { success: false, code: 'RATE_LIMITED', message: 'Upload limit reached. Try again later.' },
});

export const reportLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: skipInTest,
  message: { success: false, code: 'RATE_LIMITED', message: 'Too many reports submitted. Please wait.' },
});
