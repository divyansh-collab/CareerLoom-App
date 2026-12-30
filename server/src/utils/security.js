import fs from 'fs';

/**
 * Validates that a URL uses only http/https (or optional safe relative /uploads/ path).
 * Blocks javascript:, data:, vbscript:, file:, and protocol-relative // URLs.
 */
export function isSafeUrl(value, { allowRelativeUpload = false } = {}) {
  if (!value) return true;
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (allowRelativeUpload && /^\/uploads\/[a-zA-Z0-9._-]+$/.test(trimmed)) {
    return true;
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function sanitizeSearchTerm(raw, maxLen = 100) {
  if (typeof raw !== 'string') return '';
  return raw.trim().slice(0, maxLen);
}

export function asString(raw, fallback = '') {
  return typeof raw === 'string' ? raw : fallback;
}

export function asStringArray(raw) {
  if (Array.isArray(raw)) {
    return raw.filter((v) => typeof v === 'string').map((v) => v.trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    return raw.split(',').map((v) => v.trim()).filter(Boolean);
  }
  return [];
}

/**
 * Verifies real file magic bytes to defeat spoofed Content-Type headers.
 */
export function hasValidFileSignature(filePath, mimeType) {
  let fd;
  try {
    fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, buf, 0, 16, 0);
    if (bytesRead < 4) return false;

    const hex = buf.subarray(0, bytesRead).toString('hex');
    const ascii4 = buf.subarray(0, 4).toString('ascii');
    const ascii8 = buf.subarray(4, 12).toString('ascii');

    switch (mimeType) {
      case 'image/jpeg':
        return hex.startsWith('ffd8ff');
      case 'image/png':
        return hex.startsWith('89504e470d0a1a0a');
      case 'image/gif':
        return ascii4 === 'GIF8';
      case 'image/webp':
        return buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP';
      case 'application/pdf':
        return ascii4 === '%PDF';
      case 'video/mp4':
        return ascii8.startsWith('ftyp') || buf.subarray(4, 8).toString('ascii') === 'ftyp';
      case 'video/webm':
        return hex.startsWith('1a45dfa3');
      case 'application/msword':
        return hex.startsWith('d0cf11e0a1b11ae1'); // OLE2
      case 'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
        return hex.startsWith('504b0304'); // ZIP container
      default:
        return false;
    }
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // Ignore close error
      }
    }
  }
}

export function pickFields(source, allowedKeys) {
  const out = {};
  if (!source || typeof source !== 'object') return out;
  for (const key of allowedKeys) {
    if (Object.prototype.hasOwnProperty.call(source, key) && source[key] !== undefined) {
      out[key] = source[key];
    }
  }
  return out;
}
