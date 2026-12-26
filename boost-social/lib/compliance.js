import { PLATFORMS, fullText } from './platforms.js';

// A keyword screen, not legal advice. It holds risky wording for a person to read.
const RULES = [
  [/\b(cures?|treat(s|ment|ing)?|heals?|prevents?|remed(y|ies)|therap(y|eutic))\b/i, 'Sounds like a medical treatment claim'],
  [/\b(covid|asthma|copd|emphysema|bronchitis|pneumonia|sleep apnea|hypoxia|heart|lung disease|migraines?|headaches?|hangovers?|altitude sickness|anxiety|insomnia|long haul)\b/i, 'Names a health condition'],
  [/\b(fda[- ]approved|doctor[- ]recommended|clinically (proven|tested)|medical[- ]grade)\b/i, 'Claims approval or clinical proof'],
  [/\b(boosts?|improves?|increases?|enhances?|speeds? up)\s+(your\s+)?(immunity|immune|recovery|performance|endurance|focus|energy|brain|oxygen levels?|sleep)\b/i, 'Promises a physical or mental effect'],
  [/\b(guaranteed?|100% safe|risk[- ]free)\b/i, 'Makes an absolute guarantee'],
];

export function checkPost(post, extraBanned = []) {
  const flags = [];
  const text = [fullText(post), post.videoScript, post.visualIdea].filter(Boolean).join('\n');
  for (const [pattern, reason] of RULES) {
    const hit = text.match(pattern);
    if (hit) flags.push(`${reason}: "${hit[0]}"`);
  }
  for (const word of extraBanned) {
    if (word && text.toLowerCase().includes(word.toLowerCase())) flags.push(`Uses a blocked phrase: "${word}"`);
  }
  const spec = PLATFORMS[post.platform];
  if (spec && fullText(post).length > spec.limit) flags.push(`Too long for ${spec.name} (${fullText(post).length}/${spec.limit})`);
  if (spec && (post.hashtags || []).length > spec.maxTags) flags.push(`Too many hashtags for ${spec.name} (max ${spec.maxTags})`);
  return flags;
}
