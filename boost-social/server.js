import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createStore } from './lib/store.js';
import { createAgent } from './lib/agent.js';
import { draftReply, hasClaude, triage } from './lib/generate.js';
import { PLATFORMS } from './lib/platforms.js';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
if (existsSync(here('.env'))) process.loadEnvFile(here('.env'));

const FILES = { '/': ['hq.html', 'text/html'], '/app': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/styles.css': ['styles.css', 'text/css'] };

export function createApp(store = createStore(here('data/store.json')), agent = createAgent(store)) {
  const { state, save, log } = store;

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
    'message': async (b) => {
      const text = String(b.text || '').trim();
      if (!text) throw new Error('Paste the comment first');
      const category = triage(text);
      const reply = await draftReply(text, category, state.settings);
      state.messages.unshift({ id: randomUUID(), text, category, reply, done: false });
      log('Conversations', reply ? 'Orchestrator' : 'Owner', reply ? `Reply drafted for a ${category}.` : `A ${category} message needs a person.`);
    },
    'message-done': (b) => { find(state.messages, b.id).done = true; },
  };

  return createServer(async (req, res) => {
    const reply = (code, body, type = 'application/json') => {
      res.writeHead(code, { 'content-type': type, 'x-content-type-options': 'nosniff' });
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    // Local-only app: refuse other host names so web pages cannot reach it through DNS tricks.
    if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return reply(403, { error: 'Forbidden' });
    const url = new URL(req.url, 'http://localhost');

    if (req.method === 'GET' && Object.hasOwn(FILES, url.pathname)) {
      const [name, type] = FILES[url.pathname];
      return reply(200, readFileSync(here(`public/${name}`)), type);
    }
    if (req.method === 'GET' && url.pathname === '/api/state') {
      return reply(200, { ...state, platforms: PLATFORMS, ai: hasClaude(), live: Boolean(process.env.PUBLISH_WEBHOOK_URL) });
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
      save();
      reply(200, { ok: true });
    } catch (error) {
      reply(400, { error: error.message });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const store = createStore(here('data/store.json'));
  const agent = createAgent(store);
  agent.recover();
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
  createApp(store, agent).listen(port, '127.0.0.1', () => console.log(`Boost Social on http://localhost:${port}`));
}
