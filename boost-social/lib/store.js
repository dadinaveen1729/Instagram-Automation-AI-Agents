import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { localFiles } from './files.js';

const DEFAULTS = {
  settings: {
    mode: 'approval',
    autopilot: true,
    paused: false,
    mediaUrls: [],
    brandName: 'Boost Oxygen',
    voice: 'Upbeat, plain and honest. Portable canned oxygen for recreational use. No medical claims.',
    audience: 'Hikers, athletes, travellers and people visiting high places',
    products: '',
    banned: [],
    topics: ['Behind the product', 'Hiking and the outdoors', 'Game day', 'Travel to high places', 'Questions people ask'],
  },
  posts: [],
  media: [],
  messages: [],
  feed: [],
  retryAfter: 0,
};

export function createStore(file, loaded) {
  let state = structuredClone(DEFAULTS);
  const saved = loaded || (file && existsSync(file) && JSON.parse(readFileSync(file, 'utf8')));
  if (saved) {
    state = { ...state, ...saved, settings: { ...state.settings, ...saved.settings } };
  }
  const save = () => {
    if (!file) return;
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.tmp`, JSON.stringify(state, null, 2));
    renameSync(`${file}.tmp`, file);
  };
  // Every real action is recorded as a message from one agent to another.
  const log = (from, to, text) => {
    state.feed.unshift({ at: new Date().toISOString(), from, to, text });
    state.feed.length = Math.min(state.feed.length, 200);
  };
  return { state, save, log, files: file && localFiles(join(dirname(file), 'media')) };
}
