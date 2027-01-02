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

export const settingsSchema = z.object({
  privacy: z
    .object({
      profileVisibility: z.enum(['public', 'connections', 'private']).optional(),
      showEmail: z.enum(['everyone', 'connections', 'only_me']).optional(),
      showConnections: z.enum(['everyone', 'connections', 'only_me']).optional(),
      allowAnonymousViews: z.boolean().optional(),
      allowMessagesFrom: z.enum(['everyone', 'connections']).optional(),
    })
    .optional(),
  notifications: z
    .object({
      reactions: z.boolean().optional(),
      comments: z.boolean().optional(),
      mentions: z.boolean().optional(),
      connections: z.boolean().optional(),
      messages: z.boolean().optional(),
      jobs: z.boolean().optional(),
      profileViews: z.boolean().optional(),
    })
    .optional(),
  theme: z.enum(['light', 'dark']).optional(),
});

export const premiumSchema = z.object({
  tier: z.enum(['free', 'pro', 'recruiter']),
});

export const profileUpdateSchema = z.object({
  firstName: z.string().trim().min(1).max(60).optional(),
  lastName: z.string().trim().min(1).max(60).optional(),
  pronouns: z.string().trim().max(40).optional(),
  headline: z.string().trim().max(220).optional(),
  about: z.string().trim().max(2600).optional(),
  location: z.string().trim().max(120).optional(),
  industry: z.string().trim().max(120).optional(),
  website: safeUrl.optional(),
  phone: z.string().trim().max(40).optional(),
  birthday: z.string().trim().max(10).optional(),
  openToWork: z
    .object({
      enabled: z.boolean().optional(),
      roles: z.array(z.string().trim().max(80)).max(10).optional(),
      locations: z.array(z.string().trim().max(80)).max(10).optional(),
      visibility: z.enum(['all', 'recruiters']).optional(),
    })
    .optional(),
  openToHire: z
    .object({
      enabled: z.boolean().optional(),
      roles: z.array(z.string().trim().max(80)).max(10).optional(),
    })
    .optional(),
  creatorMode: z.boolean().optional(),
  creatorTopics: z.array(z.string().trim().max(40)).max(10).optional(),
});

export const reactionSchema = z.object({
  type: z.enum(['like', 'celebrate', 'support', 'love', 'insightful', 'funny']),
});

export const commentSchema = z.object({
  content: z.string().trim().min(1, 'Comment cannot be empty').max(2000),
  parentCommentId: objectIdStr.nullable().optional(),
});

export const recommendationSchema = z.object({
  relationship: z.string().trim().min(2).max(120),
  positionAtTime: z.string().trim().max(140).optional(),
  text: z.string().trim().min(10, 'Write at least 10 characters').max(2000),
});

export const recommendationStatusSchema = z.object({
  status: z.enum(['accepted', 'declined', 'hidden']),
});

export const invitationActionSchema = z.object({
  action: z.enum(['accept', 'ignore']),
});

export const createJobSchema = z.object({
  title: z.string().trim().min(2).max(140),
  companyId: objectIdStr.nullable().optional(),
  companyName: z.string().trim().min(1).max(120),
  description: z.string().trim().min(20).max(8000),
  requirements: z.array(z.string().trim().max(300)).max(30).optional(),
  responsibilities: z.array(z.string().trim().max(300)).max(30).optional(),
  location: z.string().trim().min(1).max(120),
  workplaceType: z.enum(['remote', 'hybrid', 'onsite']).default('hybrid'),
  jobType: z.enum(['full-time', 'part-time', 'contract', 'internship', 'freelance']).default('full-time'),
  experienceLevel: z.enum(['entry', 'associate', 'mid-senior', 'director', 'executive']).default('mid-senior'),
  salaryMin: z.coerce.number().min(0).max(1000000000).nullable().optional(),
  salaryMax: z.coerce.number().min(0).max(1000000000).nullable().optional(),
  salaryCurrency: z.string().trim().max(10).default('INR'),
  skills: z.array(z.string().trim().max(60)).max(30).optional(),
  easyApply: z.boolean().default(true),
  externalUrl: safeUrl.optional(),
  screeningQuestions: z
    .array(z.object({ question: z.string().trim().min(1).max(300), required: z.boolean().optional() }))
    .max(10)
    .optional(),
});

export const updateJobSchema = createJobSchema.partial().extend({
  status: z.enum(['open', 'paused', 'closed']).optional(),
});

export const jobAlertSchema = z.object({
  label: z.string().trim().min(1).max(100),
  query: z.string().trim().max(100).optional(),
  location: z.string().trim().max(100).optional(),
  workplaceType: z.enum(['', 'remote', 'hybrid', 'onsite']).optional(),
  jobType: z.enum(['', 'full-time', 'part-time', 'contract', 'internship', 'freelance']).optional(),
  experienceLevel: z.enum(['', 'entry', 'associate', 'mid-senior', 'director', 'executive']).optional(),
  active: z.boolean().optional(),
});

export const createCompanySchema = z.object({
  name: z.string().trim().min(2).max(120),
  tagline: z.string().trim().max(220).optional(),
  overview: z.string().trim().max(4000).optional(),
  industry: z.string().trim().max(100).optional(),
  size: z.enum(['1-10', '11-50', '51-200', '201-500', '501-1000', '1001-5000', '5001+']).optional(),
  website: safeUrl.optional(),
  headquarters: z.string().trim().max(150).optional(),
  foundedYear: z.coerce.number().min(1800).max(2100).nullable().optional(),
  specialties: z.array(z.string().trim().max(60)).max(20).optional(),
});

export const updateCompanySchema = createCompanySchema.partial().extend({
  logoUrl: safeUploadOrHttpUrl.optional(),
  bannerUrl: safeUploadOrHttpUrl.optional(),
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(2).max(120),
  description: z.string().trim().max(3000).optional(),
  category: z.string().trim().max(80).optional(),
  privacy: z.enum(['public', 'private']).default('public'),
  rules: z.array(z.string().trim().max(300)).max(15).optional(),
});

export const createEventSchema = z.object({
  title: z.string().trim().min(2).max(140),
  description: z.string().trim().max(4000).optional(),
  hostCompanyId: objectIdStr.nullable().optional(),
  type: z.enum(['online', 'in-person']).default('online'),
  locationOrLink: z.string().trim().max(500).optional(),
  startAt: z.string().min(4).max(40),
  endAt: z.string().max(40).nullable().optional(),
  category: z.string().trim().max(80).optional(),
});

export const createNewsletterSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1500).optional(),
  cadence: z.enum(['Daily', 'Weekly', 'Biweekly', 'Monthly']).default('Weekly'),
  companyId: objectIdStr.nullable().optional(),
});

export const reportSchema = z.object({
  targetType: z.enum(['post', 'comment', 'user', 'job', 'company', 'group']),
  targetId: objectIdStr,
  reason: z.enum(['spam', 'harassment', 'misinformation', 'hate_speech', 'inappropriate', 'scam', 'other']),
  details: z.string().trim().max(1000).optional(),
});

export const resolveReportSchema = z.object({
  status: z.enum(['reviewed', 'dismissed', 'action_taken']),
  resolutionNote: z.string().trim().max(1000).optional(),
  removeTarget: z.boolean().optional(),
});

export const moderateUserSchema = z.object({
  status: z.enum(['active', 'warned', 'suspended']).optional(),
  role: z.enum(['user', 'admin']).optional(),
  suspensionReason: z.string().trim().max(500).optional(),
});
