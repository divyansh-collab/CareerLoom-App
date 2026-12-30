import multer from 'multer';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { env } from '../config/env.js';
import { AppError } from '../utils/errors.js';
import { hasValidFileSignature } from '../utils/security.js';

fs.mkdirSync(env.UPLOAD_DIR, { recursive: true });

// Strictly safe MIME types (no SVG, no HTML, no text/plain, no JS)
const ALLOWED_ALL = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'video/mp4',
  'video/webm',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const ALLOWED_IMAGES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);
const ALLOWED_RESUMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

const MIME_TO_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'application/pdf': '.pdf',
  'application/msword': '.doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': '.docx',
};

function createUploader(allowedSet, maxFiles = 6) {
  const storage = multer.diskStorage({
    destination: (req, file, cb) => cb(null, env.UPLOAD_DIR),
    filename: (req, file, cb) => {
      // Derive extension strictly from allowlisted MIME type (defeats double-extension & path tricks)
      const safeExt = MIME_TO_EXT[file.mimetype] || '.bin';
      cb(null, `${Date.now()}-${crypto.randomBytes(12).toString('hex')}${safeExt}`);
    },
  });

  return multer({
    storage,
    limits: {
      fileSize: env.MAX_UPLOAD_MB * 1024 * 1024,
      files: maxFiles,
    },
    fileFilter: (req, file, cb) => {
      if (!allowedSet.has(file.mimetype)) {
        return cb(new AppError(`Unsupported file type: ${file.mimetype}`, 400, 'INVALID_FILE_TYPE'));
      }
      return cb(null, true);
    },
  });
}

export const upload = createUploader(ALLOWED_ALL, 6);
export const uploadImage = createUploader(ALLOWED_IMAGES, 1);
export const uploadResume = createUploader(ALLOWED_RESUMES, 1);

/**
 * Post-upload magic-byte validator.
 * Deletes any spoofed file immediately and rejects the request.
 */
export function verifyUploadedFiles(req, res, next) {
  const list = [];
  if (req.file) list.push(req.file);
  if (Array.isArray(req.files)) list.push(...req.files);

  for (const f of list) {
    const valid = hasValidFileSignature(f.path, f.mimetype);
    if (!valid) {
      for (const cleanup of list) {
        try {
          fs.unlinkSync(cleanup.path);
        } catch {
          // Ignore cleanup errors
        }
      }
      return next(
        new AppError(
          `Uploaded file "${path.basename(f.originalname || 'file')}" failed content signature verification.`,
          400,
          'INVALID_FILE_CONTENT'
        )
      );
    }
  }
  return next();
}
