import { BlobPreconditionFailedError, get, put } from '@vercel/blob';
import { createStore } from './store.js';

const PATH = 'boost-social/store.json';

// The same store, kept in a private Vercel Blob because a function has no lasting disk.
export async function createBlobStore() {
  const found = await get(PATH, { access: 'private', useCache: false });
  const store = createStore(null, found && JSON.parse(await new Response(found.stream).text()));
  let etag = found?.blob.etag;
  // A write based on an old copy is refused, so two runs cannot publish the same post.
  let queue = Promise.resolve();
  const save = () => (queue = queue.then(async () => {
    try {
      const written = await put(PATH, JSON.stringify(store.state), {
        access: 'private', contentType: 'application/json', ...(etag ? { ifMatch: etag, allowOverwrite: true } : {}),
      });
      etag = written.etag;
    } catch (error) {
      if (error instanceof BlobPreconditionFailedError) throw new Error('Something else changed at the same time. Try again.');
      throw error;
    }
  }));
  return { ...store, save };
}
