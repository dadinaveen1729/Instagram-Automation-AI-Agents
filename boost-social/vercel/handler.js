import { createHash, timingSafeEqual } from 'node:crypto';
import { createApp } from '../server.js';
import { createAgent } from '../lib/agent.js';
import { createBlobStore } from '../lib/blob-store.js';
import { runCron } from '../lib/cron.js';

const digest = (s) => createHash('sha256').update(String(s)).digest();

export default async function handler(req, res) {
  const send = (code, body) => {
    res.writeHead(code, { 'content-type': 'application/json' });
    res.end(JSON.stringify(body));
  };
  // vercel.json sends every path here; put the asked-for path back.
  const asked = new URL(req.url, 'http://localhost');
  const path = asked.searchParams.get('__path');
  if (path !== null) {
    asked.searchParams.delete('__path');
    req.url = `/${path}${asked.search}`;
  }
  try {
    // Without a password the app must not be open to the internet.
    if ((process.env.APP_PASSWORD || '').length < 12) return send(503, { error: 'Set APP_PASSWORD' });
    const store = await createBlobStore();
    const agent = createAgent(store);
    if (req.url.split('?')[0] === '/api/cron') {
      const secret = process.env.CRON_SECRET;
      if (!secret || !timingSafeEqual(digest(req.headers.authorization), digest(`Bearer ${secret}`))) return send(401, { error: 'Not allowed' });
      return send(200, await runCron(agent));
    }
    await new Promise((resolve) => {
      res.on('close', resolve);
      createApp(store, agent).emit('request', req, res);
    });
  } catch (error) {
    console.error(error);
    if (!res.headersSent) send(500, { error: 'Something went wrong. See the logs.' });
  }
}
