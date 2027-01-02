import { z } from 'zod';
import { isSafeUrl } from '../utils/security.js';

const safeUrl = z
  .string()
  .max(500)
  .refine((v) => isSafeUrl(v), { message: 'URL must use http:// or https://' });

const safeUploadOrHttpUrl = z
  .string()
  .max(500)
  .refine((v) => isSafeUrl(v, { allowRelativeUpload: true }), {
    message: 'URL must be http(s) or a valid uploaded asset path.',
  });

const objectIdStr = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier');

const passwordField = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128, 'Password is too long')
  .refine((v) => /[a-z]/.test(v) && /[A-Z]/.test(v) && /\d/.test(v), {
    message: 'Password must include uppercase, lowercase, and a number.',
  });

export const registerSchema = z.object({
  firstName: z.string().trim().min(1, 'First name is required').max(60),
  lastName: z.string().trim().min(1, 'Last name is required').max(60),
  email: z.string().trim().email('Enter a valid email address').max(160),
  password: passwordField,
  headline: z.string().trim().max(220).optional(),
  location: z.string().trim().max(120).optional(),
  industry: z.string().trim().max(120).optional(),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(160),
  password: z.string().min(1, 'Password is required').max(128),
});

export const verifyEmailSchema = z.object({
  token: z.string().trim().min(10).max(200),
});

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Enter a valid email address').max(160),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(10).max(200),
  newPassword: passwordField,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: passwordField,
});

