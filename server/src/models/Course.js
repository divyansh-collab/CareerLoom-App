import mongoose from 'mongoose';

const courseSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, index: true },
    instructor: { type: String, required: true, trim: true },
    instructorTitle: { type: String, default: '' },
    category: { type: String, default: 'Software Engineering', index: true },
    level: { type: String, enum: ['Beginner', 'Intermediate', 'Advanced'], default: 'Intermediate' },
    durationLabel: { type: String, default: '2h 30m' },
    thumbnailUrl: { type: String, default: '' },
    description: { type: String, default: '' },
    skills: [{ type: String, trim: true }],
    lessons: [
      {
        title: { type: String, required: true },
        durationMin: { type: Number, default: 12 },
        content: { type: String, required: true },
        videoUrl: { type: String, default: '' },
      },
    ],
    learnersCount: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const Course = mongoose.model('Course', courseSchema);
