import crypto from 'crypto';

export function slugify(text = '') {
  return (
    String(text)
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^\w\s-]/g, '')
      .trim()
      .replace(/[\s_-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'item'
  );
}

export async function generateUniqueSlug(Model, baseText, field = 'slug') {
  const base = slugify(baseText);
  const existing = await Model.findOne({ [field]: base }).select('_id').lean();
  if (!existing) return base;
  for (let i = 0; i < 6; i += 1) {
    const suffix = crypto.randomBytes(2).toString('hex');
    const candidate = `${base}-${suffix}`;
    const taken = await Model.findOne({ [field]: candidate }).select('_id').lean();
    if (!taken) return candidate;
  }
  return `${base}-${Date.now().toString(36)}`;
}
