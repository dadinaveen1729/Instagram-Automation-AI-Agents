import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore } from '../lib/store.js';
import { createAgent } from '../lib/agent.js';
import { checkPost } from '../lib/compliance.js';
import { triage, draftReply, FIXED_REPLIES } from '../lib/generate.js';
import { publish } from '../lib/publish.js';
import { createApp } from '../server.js';
import { microsoftConfig, microsoftRoutes, read, sign } from '../lib/auth.js';

const fake = (caption) => ({
  draftPosts: async (topic, platforms) => ({ source: 'test', posts: platforms.map((platform) => ({ platform, caption, hashtags: [], visualIdea: '', videoScript: '' })) }),
});

import { checkConnections } from '../lib/check.js';
import { pickPhoto } from '../lib/media.js';
test('connection test reports what answers and posts nothing real', async () => {
  const sent = [];
  const fake = async (url, options) => { sent.push(JSON.parse(options.body)); return { ok: false, status: 410 }; };
  const result = await checkConnections({ PUBLISH_WEBHOOK_URL: 'https://hook.example' }, { fetch: fake, askClaude: async () => ({}) });
  assert.equal(result.claude.ok, true);
  assert.match(result.webhook.note, /410/);
  assert.equal(sent[0].type, 'test');
  assert.equal((await checkConnections({}, { askClaude: async () => ({}) })).webhook.ok, false);
});

test('health claims are flagged and plain copy is not', () => {
  assert.ok(checkPost({ platform: 'instagram', caption: 'Cures headaches and boosts recovery' }).length >= 2);
  assert.deepEqual(checkPost({ platform: 'instagram', caption: 'Pack a can for the trail.' }), []);
});

test('auto mode schedules clean posts and holds flagged ones', async () => {
  for (const [caption, expected] of [['See you on the trail', 'scheduled'], ['Treats asthma', 'needs_review']]) {
    const store = createStore();
    store.state.settings.mode = 'auto';
    const [post] = await createAgent(store, fake(caption)).create('Trail', ['instagram']);
    assert.equal(post.status, expected);
  }
});

test('a due post is published once; a failure is not retried by itself', async () => {
  const store = createStore();
  store.state.settings.mode = 'auto';
  let calls = 0;
  const agent = createAgent(store, { ...fake('Hi'), publish: async () => { calls++; throw new Error('down'); } });
  const [post] = await agent.create('Trail', ['instagram'], new Date(0).toISOString().replace('1970', '2000'));
  await agent.publishDue();
  await agent.publishDue();
  assert.equal(calls, 1);
  assert.equal(post.status, 'failed');
});

test('test mode sends nothing', async () => {
  assert.equal((await publish({ caption: 'x' }, '')).status, 'test_published');
});

test('health and emergency messages get fixed replies', async () => {
  assert.equal(triage('Is this safe for my asthma?'), 'health');
  assert.equal(triage('I used it and now I have chest pain'), 'emergency');
  assert.match(await draftReply('Is this safe for my asthma?', 'health', {}), /recreational use only/);
  assert.match(await draftReply('I cannot breathe', 'emergency', {}), /call 911/);
});

test('server: approval needs warnings confirmed, edits reset approval, forms are refused', async (t) => {
  const store = createStore();
  const agent = createAgent(store, fake('Helps with altitude sickness'));
  const [post] = await agent.create('Trail', ['instagram']);
  const server = createApp(store, agent);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}/api/post`;
  const send = (body, type = 'application/json') => fetch(url, { method: 'POST', headers: { 'content-type': type }, body: JSON.stringify(body) });

  assert.equal((await send({ id: post.id, action: 'approve' })).status, 400);
  assert.equal((await send({ id: post.id, action: 'approve', reviewedFlags: true })).status, 200);
  assert.equal(post.status, 'scheduled');
  await send({ id: post.id, action: 'save', caption: 'New words' });
  assert.equal(post.status, 'needs_review');
  assert.equal((await send({ id: post.id, action: 'delete' }, 'text/plain')).status, 415);
});

test('autopilot fills seven days, then stops; the kill switch blocks it and publishing', async () => {
  const store = createStore();
  let sent = 0;
  const agent = createAgent(store, { ...fake('Pack a can for the trail.'), publish: async () => { sent++; return { status: 'sent' }; } });
  store.state.settings.paused = true;
  assert.equal(await agent.autopilot(), 0);
  store.state.settings.paused = false;
  for (let i = 0; i < 7; i++) assert.equal(await agent.autopilot(), 4);
  assert.equal(await agent.autopilot(), 0);
  store.state.settings.paused = true;
  await agent.publishDue(Date.now() + 30 * 86_400_000);
  assert.equal(sent, 0);
});

test('when live, template drafts and media-less Instagram posts are held', async () => {
  const agent = createAgent(createStore(), { isLive: () => true, draftPosts: async () => ({ source: 'template', posts: [{ platform: 'instagram', caption: 'Hi', hashtags: [], visualIdea: '', videoScript: '' }] }) });
  const [post] = await agent.create('Trail', ['instagram']);
  assert.equal(post.status, 'needs_review');
  assert.equal(post.flags.length, 2);
});

test('hosted app needs the password', async (t) => {
  const server = createApp(createStore(), undefined, 'a-long-test-password');
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  const basic = (p) => ({ headers: { authorization: `Basic ${Buffer.from(`me:${p}`).toString('base64')}` } });
  assert.equal((await fetch(`${url}/api/state`)).status, 401);
  assert.equal((await fetch(`${url}/api/state`, basic('wrong'))).status, 401);
  assert.equal((await fetch(`${url}/api/state`, basic('a-long-test-password'))).status, 200);
  assert.equal((await fetch(`${url}/healthz`)).status, 200);
});

test('comments are answered once; emergencies stay open for a person', async () => {
  const sent = [];
  const store = createStore();
  store.state.settings.mode = 'auto';
  const agent = createAgent(store, { isLive: () => true, hasClaude: () => true, draftReply: async (t, c) => (c === 'health' ? FIXED_REPLIES.health : 'Thanks!'), publish: async (p) => { sent.push(p); return {}; } });
  await agent.receive({ text: 'Love it', platform: 'instagram', commentId: '1' });
  await agent.receive({ text: 'Love it', platform: 'instagram', commentId: '1' });
  await agent.receive({ text: 'Is it safe for asthma?', platform: 'instagram', commentId: '2' });
  assert.equal(sent.length, 2);
  assert.equal(sent[1].caption, FIXED_REPLIES.health);
  await agent.receive({ text: 'I have chest pain', platform: 'instagram', commentId: '3' });
  assert.equal(sent[0].type, 'reply');
});

test('by default nothing goes out until a person approves it', async () => {
  const store = createStore();
  const sent = [];
  const agent = createAgent(store, { ...fake('See you on the trail'), publish: async (p) => { sent.push(p); return { status: 'sent' }; }, isLive: () => true });
  const [post] = await agent.create('Trail', ['facebook']);
  assert.equal(post.status, 'needs_review');
  await agent.receive({ text: 'Is this safe for my asthma?', platform: 'facebook', commentId: 'c1' });
  await agent.publishDue(Date.now() + 1e9);
  assert.equal(sent.length, 0);
  const [message] = store.state.messages;
  await agent.sendReply(message.id, message.reply);
  await assert.rejects(agent.sendReply(message.id, message.reply), /already handled/);
  assert.equal(sent.length, 1);
});

test('Microsoft sign-in lets in company accounts only', async () => {
  const ms = microsoftConfig({ MS_CLIENT_ID: 'id', MS_CLIENT_SECRET: 's', MS_TENANT: 't', SESSION_SECRET: 'k' });
  assert.equal(microsoftConfig({ MS_CLIENT_ID: 'id', MS_CLIENT_SECRET: 's', MS_TENANT: 'common', SESSION_SECRET: 'k' }), null);
  assert.equal(read(sign({ email: 'a', exp: Date.now() + 1000 }, 'other'), 'k'), null);
  for (const [email, status] of [['sam@boostoxygen.com', 302], ['sam@example.com', 403]]) {
    const out = {};
    const res = { writeHead: (code, headers) => Object.assign(out, { code, headers }), end: () => {} };
    const fetcher = async (address) => ({ json: async () => (address.includes('token') ? { access_token: 'x' } : { userPrincipalName: email }) });
    const url = new URL('http://x/api/auth/microsoft/callback?code=c&state=n');
    await microsoftRoutes({ headers: { host: 'app', cookie: 'bs_state=n' } }, res, url, ms, fetcher);
    assert.equal(out.code, status);
  }
});

test('password sign-in: pages go to the login screen, then a cookie lets you in', async (t) => {
  const store = createStore();
  const server = createApp(store, createAgent(store), 'long-test-password');
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (path, headers = {}) => fetch(base + path, { headers, redirect: 'manual' });
  assert.equal((await get('/')).headers.get('location'), '/login');
  assert.equal((await get('/login')).status, 200);
  assert.equal((await get('/api/state')).status, 401);
  const login = (password) => fetch(`${base}/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ password }) });
  assert.equal((await login('nope')).status, 401);
  const cookie = (await login('long-test-password')).headers.get('set-cookie').split(';')[0];
  assert.equal((await get('/api/state', { cookie })).status, 200);
  // A design link opened before signing in is where you land afterwards.
  const asked = (await get('/design4')).headers.get('set-cookie').split(';')[0];
  assert.equal((await get('/design2')).headers.get('location'), '/login2');
  assert.equal((await get('/login2')).status, 200);
  assert.match((await get('/login1')).headers.get('set-cookie'), /bs_next=\/design1/);
  assert.equal((await get('/', { cookie: `${cookie}; ${asked}` })).headers.get('location'), '/design4');
  assert.equal((await get('/', { cookie: `${cookie}; bs_next=https://elsewhere.example` })).status, 200);
});

test('the photo that matches the brief is used, then the least used one', () => {
  const media = [{ tags: ['ski', 'snow'], description: '', uses: 0 }, { tags: ['hiking', 'canyon'], description: '', uses: 3 }, { tags: [], description: '', uses: 1 }];
  assert.equal(pickPhoto(media, 'Weekend hiking trip'), media[1]);
  assert.equal(pickPhoto(media, 'Game day'), media[0]);
  assert.equal(pickPhoto([], 'Game day'), null);
});
