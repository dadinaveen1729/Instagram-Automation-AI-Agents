// The photo library: what each photo shows, and which one fits a post.
const words = (text) => new Set(String(text || '').toLowerCase().match(/[a-z]{3,}/g) || []);
const COMMON = new Set(['the', 'and', 'for', 'with', 'your', 'our', 'boost', 'oxygen', 'photo', 'image', 'img', 'jpg', 'jpeg', 'png']);

export const toTags = (text) => [...words(text)].filter((w) => !COMMON.has(w)).slice(0, 12);

// The most tags in common with the brief wins; between equals, the photo used least.
export function pickPhoto(media, brief) {
  const wanted = words(brief);
  const score = (item) => [...words(`${item.tags.join(' ')} ${item.description}`)].filter((w) => !COMMON.has(w) && wanted.has(w)).length;
  return [...media].sort((a, b) => score(b) - score(a) || a.uses - b.uses)[0] || null;
}
