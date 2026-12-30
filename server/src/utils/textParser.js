export function extractHashtags(text = '') {
  const matches = String(text).match(/#([a-zA-Z0-9_]{2,50})/g) || [];
  return [...new Set(matches.map((m) => m.slice(1).toLowerCase()))];
}

export function extractMentionSlugs(text = '') {
  const matches = String(text).match(/@([a-zA-Z0-9_-]{2,60})/g) || [];
  return [...new Set(matches.map((m) => m.slice(1).toLowerCase()))];
}
