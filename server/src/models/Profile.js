import mongoose from 'mongoose';

const experienceSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    company: { type: String, required: true, trim: true },
    companyId: { type: mongoose.Schema.Types.ObjectId, ref: 'Company', default: null },
    employmentType: {
      type: String,
      enum: ['Full-time', 'Part-time', 'Contract', 'Internship', 'Freelance', 'Self-employed'],
      default: 'Full-time',
    },
    location: { type: String, default: '' },
    workplaceType: {
      type: String,
      enum: ['On-site', 'Hybrid', 'Remote'],
      default: 'Hybrid',
    },
    startDate: { type: String, required: true }, // YYYY-MM
    endDate: { type: String, default: '' },
    isCurrent: { type: Boolean, default: false },
    description: { type: String, default: '' },
    skills: [{ type: String, trim: true }],
  },
  { _id: true }
);

const educationSchema = new mongoose.Schema(
  {
    school: { type: String, required: true, trim: true },
    degree: { type: String, default: '' },
    fieldOfStudy: { type: String, default: '' },
    startYear: { type: String, default: '' },
    endYear: { type: String, default: '' },
    grade: { type: String, default: '' },
    activities: { type: String, default: '' },
    description: { type: String, default: '' },
  },
  { _id: true }
);

const certificationSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    issuer: { type: String, required: true, trim: true },
    issueDate: { type: String, default: '' },
    expirationDate: { type: String, default: '' },
    credentialId: { type: String, default: '' },
    credentialUrl: { type: String, default: '' },
  },
  { _id: true }
);

const projectSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    url: { type: String, default: '' },
    repoUrl: { type: String, default: '' },
    startDate: { type: String, default: '' },
    endDate: { type: String, default: '' },
    skills: [{ type: String, trim: true }],
  },
  { _id: true }
);

const languageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    proficiency: {
      type: String,
      enum: ['Elementary', 'Limited Working', 'Professional Working', 'Full Professional', 'Native or Bilingual'],
      default: 'Professional Working',
    },
  },
  { _id: true }
);

const featuredSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['post', 'link', 'media'], default: 'link' },
    title: { type: String, required: true, trim: true },
    description: { type: String, default: '' },
    url: { type: String, default: '' },
    postId: { type: mongoose.Schema.Types.ObjectId, ref: 'Post', default: null },
    thumbnailUrl: { type: String, default: '' },
  },
  { _id: true }
);

const skillSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    endorsementsCount: { type: Number, default: 0 },
  },
  { _id: true }
);

const profileSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
      index: true,
    },
    firstName: { type: String, required: true, trim: true },
    lastName: { type: String, required: true, trim: true },
    fullName: { type: String, required: true, trim: true, index: true },
    slug: { type: String, required: true, unique: true, lowercase: true, index: true },
    pronouns: { type: String, default: '' },
    avatarUrl: { type: String, default: '' },
    bannerUrl: { type: String, default: '' },
    headline: { type: String, default: 'Member at CareerLoom', maxlength: 220 },
    about: { type: String, default: '', maxlength: 2600 },
    location: { type: String, default: '' },
    industry: { type: String, default: '' },
    website: { type: String, default: '' },
    phone: { type: String, default: '' },
    birthday: { type: String, default: '' }, // MM-DD for catch-up reminders
    openToWork: {
      enabled: { type: Boolean, default: false },
      roles: [{ type: String, trim: true }],
      locations: [{ type: String, trim: true }],
      visibility: { type: String, enum: ['all', 'recruiters'], default: 'all' },
    },
    openToHire: {
      enabled: { type: Boolean, default: false },
      roles: [{ type: String, trim: true }],
    },
    creatorMode: { type: Boolean, default: false },
    creatorTopics: [{ type: String, trim: true }],
    featured: [featuredSchema],
    experience: [experienceSchema],
    education: [educationSchema],
    certifications: [certificationSchema],
    projects: [projectSchema],
    languages: [languageSchema],
    skills: [skillSchema],
    followersCount: { type: Number, default: 0 },
    connectionsCount: { type: Number, default: 0 },
    profileViewsCount: { type: Number, default: 0 },
    profileStrength: { type: Number, default: 25 },
  },
  { timestamps: true }
);

profileSchema.index({
  fullName: 'text',
  headline: 'text',
  about: 'text',
  industry: 'text',
  location: 'text',
  'skills.name': 'text',
  'experience.company': 'text',
  'experience.title': 'text',
});

export function computeProfileStrength(profile) {
  let score = 15; // Base account
  if (profile.avatarUrl) score += 10;
  if (profile.bannerUrl) score += 5;
  if (profile.headline && profile.headline !== 'Member at CareerLoom') score += 10;
  if (profile.about && profile.about.length >= 40) score += 10;
  if (profile.location) score += 5;
  if (profile.industry) score += 5;
  if (profile.experience?.length > 0) score += 15;
  if (profile.education?.length > 0) score += 10;
  if (profile.skills?.length >= 3) score += 10;
  else if (profile.skills?.length > 0) score += 5;
  if (profile.projects?.length > 0 || profile.certifications?.length > 0) score += 5;
  return Math.min(100, score);
}

profileSchema.pre('validate', function () {
  this.fullName = `${this.firstName || ''} ${this.lastName || ''}`.trim();
  this.profileStrength = computeProfileStrength(this);
});

export const Profile = mongoose.model('Profile', profileSchema);
