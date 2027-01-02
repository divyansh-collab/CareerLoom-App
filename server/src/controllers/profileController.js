import mongoose from 'mongoose';
import {
  Profile,
  User,
  Connection,
  Follow,
  Endorsement,
  Recommendation,
  ProfileView,
  Post,
  Comment,
} from '../models/index.js';
import { AppError, asyncHandler } from '../utils/errors.js';
import { saveUploadedFile } from '../services/storageService.js';
import { createNotification } from '../services/notificationService.js';
import { getMutualConnections } from '../services/networkService.js';
import { getFeed } from '../services/feedService.js';
import { toObjectId } from '../utils/pagination.js';
import { isSafeUrl, pickFields, asStringArray } from '../utils/security.js';

const SECTION_ALLOWED_FIELDS = {
  experience: ['title', 'company', 'companyId', 'employmentType', 'location', 'workplaceType', 'startDate', 'endDate', 'isCurrent', 'description', 'skills'],
  education: ['school', 'degree', 'fieldOfStudy', 'startYear', 'endYear', 'grade', 'activities', 'description'],
  certifications: ['name', 'issuer', 'issueDate', 'expirationDate', 'credentialId', 'credentialUrl'],
  projects: ['name', 'description', 'url', 'repoUrl', 'startDate', 'endDate', 'skills'],
  languages: ['name', 'proficiency'],
  featured: ['type', 'title', 'description', 'url', 'postId', 'thumbnailUrl'],
  skills: ['name'],
};

const SECTION_URL_FIELDS = ['url', 'repoUrl', 'credentialUrl', 'thumbnailUrl'];

function sanitizeSectionInput(section, rawBody) {
  const allowed = SECTION_ALLOWED_FIELDS[section];
  if (!allowed) throw new AppError('Invalid profile section.', 400);
  const clean = pickFields(rawBody, allowed);

  for (const field of SECTION_URL_FIELDS) {
    if (clean[field] && !isSafeUrl(clean[field], { allowRelativeUpload: field === 'thumbnailUrl' })) {
      throw new AppError(`Invalid URL for field "${field}". Only http(s) URLs are allowed.`, 400, 'INVALID_URL');
    }
  }
  if (clean.skills !== undefined) {
    clean.skills = asStringArray(clean.skills).slice(0, 20);
  }
  if (clean.companyId && !mongoose.Types.ObjectId.isValid(clean.companyId)) {
    delete clean.companyId;
  }
  if (clean.postId && !mongoose.Types.ObjectId.isValid(clean.postId)) {
    delete clean.postId;
  }
  return clean;
}

async function findProfileBySlugOrId(slugOrId) {
  if (mongoose.Types.ObjectId.isValid(slugOrId)) {
    const byUser = await Profile.findOne({ userId: slugOrId });
    if (byUser) return byUser;
    const byId = await Profile.findById(slugOrId);
    if (byId) return byId;
  }
  return Profile.findOne({ slug: String(slugOrId).toLowerCase() });
}

async function checkBlocked(userA, userB) {
  if (!userA || !userB || String(userA) === String(userB)) return false;
  const hit = await User.exists({
    $or: [
      { _id: userA, blockedUsers: userB },
      { _id: userB, blockedUsers: userA },
    ],
  });
  return Boolean(hit);
}

export const getMyProfile = asyncHandler(async (req, res) => {
  const profile = await Profile.findOne({ userId: req.user._id }).lean();
  res.json({ success: true, profile });
});

