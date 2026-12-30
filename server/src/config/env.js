import dotenv from 'dotenv';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProd = NODE_ENV === 'production';

// Ephemeral CSPRNG dev secrets (only used if .env missing in dev/test; never allowed in prod)
const devFallbackAccess = crypto.createHash('sha256').update(`careerloom-dev-a-${process.pid}`).digest('hex');
const devFallbackRefresh = crypto.createHash('sha256').update(`careerloom-dev-r-${process.pid}`).digest('hex');

const rawOrigins =
  process.env.ALLOWED_ORIGINS ||
  process.env.CLIENT_URL ||
  (isProd ? '' : 'http://localhost:5173,http://127.0.0.1:5173');
const ALLOWED_ORIGINS = rawOrigins
  .split(',')
  .map((o) => o.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const JWT_ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || (isProd ? '' : devFallbackAccess);
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || (isProd ? '' : devFallbackRefresh);

if (isProd) {
  if (!process.env.MONGO_URI) {
    throw new Error('MONGO_URI must be set in production.');
  }
  if (!JWT_ACCESS_SECRET || JWT_ACCESS_SECRET.length < 32) {
    throw new Error('JWT_ACCESS_SECRET must be at least 32 characters in production.');
  }
  if (!JWT_REFRESH_SECRET || JWT_REFRESH_SECRET.length < 32) {
    throw new Error('JWT_REFRESH_SECRET must be at least 32 characters in production.');
  }
  if (JWT_ACCESS_SECRET === JWT_REFRESH_SECRET) {
    throw new Error('JWT_ACCESS_SECRET and JWT_REFRESH_SECRET must be distinct.');
  }
  if (ALLOWED_ORIGINS.length === 0) {
    throw new Error('CLIENT_URL or ALLOWED_ORIGINS must be configured in production.');
  }
}

export const env = {
  APP_NAME: process.env.APP_NAME || 'CareerLoom',
  NODE_ENV,
  isProd,
  PORT: Number(process.env.PORT) || 5000,
  MONGO_URI: process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/careerloom',
  CLIENT_URL: process.env.CLIENT_URL || ALLOWED_ORIGINS[0] || 'http://localhost:5173',
  ALLOWED_ORIGINS,
  JWT_ACCESS_SECRET,
  JWT_REFRESH_SECRET,
  JWT_ACCESS_EXPIRES_IN: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
  JWT_REFRESH_EXPIRES_IN: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  COOKIE_SAME_SITE: process.env.COOKIE_SAME_SITE || (isProd ? 'none' : 'lax'),
  TRUST_PROXY:
    process.env.TRUST_PROXY !== undefined
      ? Number.isNaN(Number(process.env.TRUST_PROXY))
        ? process.env.TRUST_PROXY
        : Number(process.env.TRUST_PROXY)
      : 1,
  ALLOW_DEMO_PREMIUM: process.env.ALLOW_DEMO_PREMIUM ? process.env.ALLOW_DEMO_PREMIUM === 'true' : !isProd,
  UPLOAD_DIR: path.resolve(__dirname, '../../', process.env.UPLOAD_DIR || 'uploads'),
  MAX_UPLOAD_MB: Math.min(25, Math.max(1, Number(process.env.MAX_UPLOAD_MB) || 10)),
};
