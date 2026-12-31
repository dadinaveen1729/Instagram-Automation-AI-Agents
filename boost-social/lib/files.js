import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Photos on a normal disk. The hosted app keeps them in Vercel Blob (blob-store.js).
export function localFiles(dir) {
  return {
    async put(name, body) { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name), body); },
    async get(name) { return readFileSync(join(dir, name)); },
    async del(name) { rmSync(join(dir, name), { force: true }); },
  };
}
