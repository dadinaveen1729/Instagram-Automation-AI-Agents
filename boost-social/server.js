import { createServer } from 'node:http';
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { createStore } from './lib/store.js';
import { createAgent } from './lib/agent.js';
import { checkConnections } from './lib/check.js';
import { describePhoto, hasClaude } from './lib/generate.js';
import { toTags } from './lib/media.js';
import { PLATFORMS } from './lib/platforms.js';
import { microsoftConfig, microsoftRoutes, sessionCookie, signedInUser } from './lib/auth.js';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
if (existsSync(here('.env'))) process.loadEnvFile(here('.env'));

const dataFile = () => join(process.env.DATA_DIR || here('data'), 'store.json');
const digest = (s) => createHash('sha256').update(s).digest();

// Any user name, one shared password, sent by the browser over the host's HTTPS.
function signedIn(header = '', password) {
  const [kind, encoded = ''] = header.split(' ');
  const given = Buffer.from(encoded, 'base64').toString().split(':').slice(1).join(':');
  return kind === 'Basic' && timingSafeEqual(digest(given), digest(password));
}

const OPEN_FILES = { '/air.js': ['air.js', 'text/javascript'], '/team.mp3': ['team.mp3', 'audio/mpeg'], '/logo.png': ['boost-logo.png', 'image/png'], '/logo-light.png': ['boost-logo-light.png', 'image/png'] };
const FILES = { '/': ['sim.html', 'text/html'], '/app': ['index.html', 'text/html'], '/map': ['hq.html', 'text/html'], '/designs': ['designs.html', 'text/html'], '/design1': ['design1.html', 'text/html'], '/design2': ['design2.html', 'text/html'], '/design3': ['design3.html', 'text/html'], '/design4': ['design4.html', 'text/html'], '/voice.mp3': ['voice.mp3', 'audio/mpeg'], '/intro.mp3': ['intro.mp3', 'audio/mpeg'], '/app.js': ['app.js', 'text/javascript'], '/studio.js': ['studio.js', 'text/javascript'], '/styles.css': ['styles.css', 'text/css'] };

export function createApp(store = createStore(dataFile()), agent = createAgent(store), password = process.env.APP_PASSWORD) {
  const { state, save, log, files } = store;

  const find = (list, id) => {
    const item = list.find((x) => x.id === id);
    if (!item) throw new Error('Not found');
    return item;
  };

  const actions = {
    'generate': (b) => agent.create(b.topic, b.platforms || [], b.when),
    'kill': (b) => {
      state.settings.paused = Boolean(b.paused);
      log('Owner', 'All departments', state.settings.paused ? 'Kill switch on. Nothing drafts or publishes.' : 'Resumed.');
    },
    'post': (b) => {
      const post = find(state.posts, b.id);
      if (['publishing', 'sent', 'test_published'].includes(post.status)) throw new Error('This post already went out');
      if (b.action === 'delete') {
        state.posts.splice(state.posts.indexOf(post), 1);
        return;
      }
      const scheduledAt = b.scheduledAt ? new Date(b.scheduledAt).toISOString() : post.scheduledAt;
      const caption = typeof b.caption === 'string' ? b.caption : post.caption;
      // Any change sends the post back for a fresh approval.
      if (caption !== post.caption || scheduledAt !== post.scheduledAt) post.status = 'needs_review';
      Object.assign(post, { caption, scheduledAt });
      post.flags = agent.holds(post);
      if (b.action === 'approve') {
        if (post.flags.length && !b.reviewedFlags) throw new Error('This post has warnings. Confirm you reviewed them.');
        post.status = 'scheduled';
        post.note = '';
        log('Owner', 'Publishing', `Approved a ${PLATFORMS[post.platform].name} post.`);
      }
    },
    'settings': (b) => {
      const list = (v) => (Array.isArray(v) ? v.map(String).map((s) => s.trim()).filter(Boolean) : []);
      const s = state.settings;
      for (const key of ['brandName', 'voice', 'audience', 'products']) if (typeof b[key] === 'string') s[key] = b[key];
      if (['approval', 'auto'].includes(b.mode)) s.mode = b.mode;
      if (b.banned) s.banned = list(b.banned);
      if (b.topics) s.topics = list(b.topics);
      if (typeof b.autopilot === 'boolean') s.autopilot = b.autopilot;
      if (b.mediaUrls) s.mediaUrls = list(b.mediaUrls).filter((u) => u.startsWith('https://'));
      state.retryAfter = 0;
    },
    'media-tags': (b) => { find(state.media, b.id).tags = toTags(b.tags); },
    'media-delete': async (b) => {
      const item = find(state.media, b.id);
      if (state.posts.some((p) => p.mediaUrl === item.url && ['needs_review', 'scheduled', 'publishing', 'failed'].includes(p.status))) {
        throw new Error('A waiting post uses this photo. Delete that post first.');
      }
      await files.del(`${item.id}.jpg`);
      state.media.splice(state.media.indexOf(item), 1);
    },
    'check': async () => { state.checks = await checkConnections(); },
    'message': (b) => agent.receive({ text: b.text }),
    // For Zapier or Make to call when a new comment or DM arrives.
    'inbound': (b) => agent.receive(b),
    // Drafts for every empty day in the coming week.
    'fill': async () => {
      if (state.settings.paused) throw new Error('Turn "Agents running" on first');
      if (!state.settings.autopilot) throw new Error('Turn Autopilot on first');
      state.retryAfter = 0;
      let made = 0;
      for (let day = 0; day < 7; day++) made += await agent.autopilot();
      if (!made) throw new Error('Your week is already full, or drafting failed. See Activity on Home.');
    },
    'send-now': async (b) => {
      const post = find(state.posts, b.id);
      if (post.status !== 'scheduled') throw new Error('Approve this post first');
      if (state.settings.paused) throw new Error('Turn "Agents running" on first');
      post.scheduledAt = new Date().toISOString();
      await agent.publishDue();
      if (post.status === 'failed') throw new Error(post.note);
    },
    'reply': (b) => agent.sendReply(b.id, b.reply),
    'message-done': (b) => { find(state.messages, b.id).done = true; },
  };

  return createServer(async (req, res) => {
    const reply = (code, body, type = 'application/json') => {
      res.writeHead(code, { 'content-type': type, 'x-content-type-options': 'nosniff' });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    if (req.url === '/healthz') return reply(200, { ok: true });
    const url = new URL(req.url, 'http://localhost');
    // The sign-in page uses these, so they are open.
    if (req.method === 'GET' && Object.hasOwn(OPEN_FILES, url.pathname)) {
      const [name, type] = OPEN_FILES[url.pathname];
      return reply(200, readFileSync(here(`public/${name}`)), type);
    }
    // Posting tools fetch photos without signing in, so each has a long random address.
    const shared = req.method === 'GET' && /^\/m\/([0-9a-f-]{36})\.jpg$/.exec(url.pathname)?.[1];
    if (shared) {
      if (!state.media.some((m) => m.id === shared)) return reply(404, { error: 'Not found' });
      return reply(200, await files.get(`${shared}.jpg`), 'image/jpeg');
    }
    const preview = req.method === 'GET' && /^\/login([1-4])$/.exec(url.pathname);
    if (preview) {
      res.setHeader('set-cookie', `bs_next=/design${preview[1]}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
      return reply(200, readFileSync(here(`public/login${preview[1]}.html`)), 'text/html');
    }
    if (url.pathname === '/logout') {
      res.writeHead(302, { location: '/login', 'set-cookie': 'bs_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0' });
      return res.end();
    }
    const ms = microsoftConfig();
    let user = null;
    if (ms || password) {
      const key = ms?.key || process.env.SESSION_SECRET || digest(`session:${password}`).toString('hex');
      if (req.method === 'GET' && url.pathname === '/login') return reply(200, readFileSync(here('public/login.html')), 'text/html');
      if (url.pathname === '/api/login-mode') return reply(200, { microsoft: Boolean(ms) });
      if (ms && await microsoftRoutes(req, res, url, ms)) return;
      if (!ms && req.method === 'POST' && url.pathname === '/api/login') {
        await new Promise((r) => setTimeout(r, 500)); // slows down guessing
        let raw = '';
        for await (const chunk of req) if ((raw += chunk).length > 2000) break;
        let given = '';
        try { given = String(JSON.parse(raw).password || ''); } catch {}
        if (!timingSafeEqual(digest(given), digest(password))) return reply(401, { error: 'Wrong password' });
        res.setHeader('set-cookie', sessionCookie('team', key));
        return reply(200, { ok: true });
      }
      // Scripts, Zapier and Make send the password. Once Microsoft is on, only incoming comments may.
      const machine = (!ms || url.pathname === '/api/inbound') && password && signedIn(req.headers.authorization, password);
      user = signedInUser(req, key);
      if (!machine && !user) {
        if (req.method !== 'GET' || url.pathname.startsWith('/api/')) return reply(401, { error: 'Sign in required' });
        const design = /^\/design([1-4])$/.exec(url.pathname)?.[1];
        if (url.pathname !== '/' && Object.hasOwn(FILES, url.pathname)) res.setHeader('set-cookie', `bs_next=${url.pathname}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`);
        res.writeHead(302, { location: design ? `/login${design}` : '/login' });
        return res.end();
      }
    } else if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) {
      // Without a password, refuse other host names so web pages cannot reach it through DNS tricks.
      return reply(403, { error: 'Forbidden' });
    }

    const next = /(?:^|;\s*)bs_next=([^;]+)/.exec(req.headers.cookie || '')?.[1];
    if (req.method === 'GET' && url.pathname === '/' && next && Object.hasOwn(FILES, next)) {
      res.writeHead(302, { location: next, 'set-cookie': 'bs_next=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0' });
      return res.end();
    }
    if (req.method === 'GET' && Object.hasOwn(FILES, url.pathname)) {
      const [name, type] = FILES[url.pathname];
      return reply(200, readFileSync(here(`public/${name}`)), type);
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      return reply(200, { ...state, platforms: PLATFORMS, user, ai: hasClaude(), live: Boolean(process.env.PUBLISH_WEBHOOK_URL) });
    }
    if (req.method === 'POST' && url.pathname === '/api/upload') {
      // Only this type is accepted, so another website cannot send a form here.
      if (req.headers['content-type'] !== 'image/jpeg') return reply(415, { error: 'JPEG photos only' });
      try {
        const chunks = [];
        let size = 0;
        for await (const chunk of req) {
          if ((size += chunk.length) > 4_000_000) throw new Error('This photo is too large');
          chunks.push(chunk);
        }
        const body = Buffer.concat(chunks);
        if (body[0] !== 0xff || body[1] !== 0xd8) throw new Error('This is not a JPEG photo');
        const id = randomUUID();
        const label = (url.searchParams.get('name') || '').slice(0, 100);
        const host = req.headers.host;
        const origin = process.env.APP_URL || `${/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ? 'http' : 'https'}://${host}`;
        const item = { id, name: label, url: `${origin}/m/${id}.jpg`, description: '', tags: toTags(label), uses: 0 };
        await files.put(`${id}.jpg`, body);
        if (hasClaude()) {
          try {
            const seen = await describePhoto(body);
            Object.assign(item, { description: seen.description, tags: toTags(seen.tags.join(' ')) });
          } catch (error) {
            log('Content Engine', 'Owner', `Could not read a photo: ${error.message}`);
          }
        }
        state.media.unshift(item);
        await save();
        return reply(200, { ok: true });
      } catch (error) {
        return reply(400, { error: error.message });
      }
    }
    const name = url.pathname.replace('/api/', '');
    if (req.method !== 'POST' || !Object.hasOwn(actions, name)) return reply(404, { error: 'Not found' });
    // JSON only, so another website cannot submit a form to this server.
    if (!req.headers['content-type']?.startsWith('application/json')) return reply(415, { error: 'JSON only' });
    try {
      let raw = '';
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 100_000) throw new Error('Request too large');
      }
      await actions[name](JSON.parse(raw || '{}'));
      await save();
      reply(200, { ok: true });
    } catch (error) {
      reply(400, { error: error.message });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const host = process.env.HOST || '127.0.0.1';
  if (host !== '127.0.0.1' && (process.env.APP_PASSWORD || '').length < 12) {
    console.error('Set APP_PASSWORD (at least 12 characters) before opening the app to a network.');
    process.exit(1);
  }
  const store = createStore(dataFile());
  const agent = createAgent(store);
  await agent.recover();
  const tick = async () => {
    try {
      await agent.autopilot();
      await agent.publishDue();
    } catch (error) {
      console.error('Scheduler:', error.message);
    }
  };
  let busy = false;
  const loop = async () => {
    if (busy) return;
    busy = true;
    await tick();
    busy = false;
  };
  setInterval(loop, 15_000);
  loop();
  const port = Number(process.env.PORT) || 4100;
  createApp(store, agent).listen(port, host, () => console.log(`Boost AI on port ${port}`));
}
