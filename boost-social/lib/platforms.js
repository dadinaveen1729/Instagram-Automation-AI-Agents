export const PLATFORMS = {
  instagram: { name: 'Instagram', limit: 2200, maxTags: 5, color: '#d6336c' },
  facebook:  { name: 'Facebook', limit: 5000, maxTags: 3, color: '#1877f2' },
  tiktok:    { name: 'TikTok', limit: 2200, maxTags: 5, color: '#111111' },
  linkedin:  { name: 'LinkedIn', limit: 3000, maxTags: 5, color: '#0a66c2' },
  x:         { name: 'X', limit: 280, maxTags: 2, color: '#444444' },
  youtube:   { name: 'YouTube Shorts', limit: 100, maxTags: 3, color: '#e03131' },
  google:    { name: 'Google Business', limit: 1500, maxTags: 0, color: '#2f9e44' },
};

export const fullText = (post) =>
  [post.caption, (post.hashtags || []).join(' ')].filter(Boolean).join('\n\n');
