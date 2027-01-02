import fs from 'fs/promises';
import path from 'path';
import { env } from '../config/env.js';

/**
 * Storage adapter interface.
 * Default implementation stores files on local disk (/uploads).
 * To switch to Cloudinary or S3 in production, replace these two methods
 * without changing any controller code.
 */
export async function saveUploadedFile(file) {
  if (!file) return null;
  let type = 'document';
  if (file.mimetype.startsWith('image/')) type = 'image';
  else if (file.mimetype.startsWith('video/')) type = 'video';

  return {
    url: `/uploads/${file.filename}`,
    name: file.originalname,
    mimeType: file.mimetype,
    size: file.size,
    type,
  };
}

export async function deleteUploadedFile(fileUrl) {
  if (!fileUrl || !fileUrl.startsWith('/uploads/')) return;
  const filename = path.basename(fileUrl);
  const fullPath = path.join(env.UPLOAD_DIR, filename);
  try {
    await fs.unlink(fullPath);
  } catch {
    // Ignore missing files during cleanup
  }
}
