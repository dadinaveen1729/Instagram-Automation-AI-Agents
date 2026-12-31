import { randomUUID } from 'node:crypto';
import { checkPost } from './compliance.js';
import { draftPosts, draftReply, FIXED_REPLIES, hasClaude, triage } from './generate.js';
import { publish } from './publish.js';
import { pickPhoto } from './media.js';
import { PLATFORMS } from './platforms.js';

const HOUR = 3_600_000;
const AUTO_PLATFORMS = ['instagram', 'facebook', 'tiktok', 'linkedin'];
const NEEDS_MEDIA = ['instagram', 'tiktok', 'youtube'];

export function createAgent(store, deps = {}) {
  const draft = deps.draftPosts || draftPosts;
  const send = deps.publish || publish;
  const isLive = deps.isLive || (() => Boolean(process.env.PUBLISH_WEBHOOK_URL));
  const { state, save, log } = store;

  // Why a post cannot go out without a person, or an empty list.
  function holds(post) {
    const reasons = [...checkPost(post, state.settings.banned)];
    if (isLive() && post.source === 'template') reasons.push('Template draft: add a Claude API key to publish automatically');
    if (isLive() && NEEDS_MEDIA.includes(post.platform) && !post.mediaUrl) reasons.push('Needs a photo or video link (add them in Settings)');
    return reasons;
  }

  async function create(topic, platforms, when) {
    const chosen = platforms.filter((p) => Object.hasOwn(PLATFORMS, p));
    const about = topic?.trim();
    if (!about || !chosen.length) throw new Error('Give a topic and at least one platform');
    const scheduledAt = new Date(when || Date.now() + 24 * HOUR).toISOString();
    log('Orchestrator', 'Content Engine', `Brief: "${about}" for ${chosen.map((p) => PLATFORMS[p].name).join(', ')}.`);
    // The photo is chosen first, so the words can be written to match it.
    const photo = pickPhoto(state.media, about);
    const { posts, source } = await draft(about, chosen, state.settings, photo?.description);
    log('Content Engine', 'Orchestrator', `${posts.length} draft(s) ready (${source === 'template' ? 'template' : 'written by Claude'}).`);

    const media = state.settings.mediaUrls;
    const made = [];
    for (let post of posts) {
      // One automatic rewrite when the safety check objects.
      if (checkPost(post, state.settings.banned).length) {
        log('Safety Check', 'Content Engine', `Rewrite needed for ${PLATFORMS[post.platform].name}.`);
        const again = await draft(`${about}. Rewrite without any health, performance or guarantee claim.`, [post.platform], state.settings, photo?.description);
        post = again.posts[0] || post;
      }
      post = { ...post, id: randomUUID(), topic: about, source, scheduledAt, note: '' };
      post.mediaUrl = photo ? photo.url : media.length ? media[(state.posts.length + made.length) % media.length] : '';
      post.flags = holds(post);
      post.status = state.settings.mode === 'auto' && !post.flags.length ? 'scheduled' : 'needs_review';
      made.push(post);
    }
    state.posts.push(...made);
    if (photo) photo.uses += 1;
    const held = made.filter((p) => p.status === 'needs_review').length;
    log('Publishing', 'Orchestrator', `${made.length - held} scheduled, ${held} held for a person.`);
    await save();
    return made;
  }

  function slot(daysAhead) {
    const day = new Date();
    day.setDate(day.getDate() + daysAhead);
    day.setHours(11, 0, 0, 0);
    return day;
  }

  const covered = (day) => state.posts.some((p) => new Date(p.scheduledAt).toDateString() === day.toDateString());

  // Fills one empty day in the coming week per call. Returns how many posts it made.
  async function autopilot(now = Date.now()) {
    const { autopilot: on, paused, topics } = state.settings;
    if (!on || paused || !topics.length || now < state.retryAfter) return 0;
    const day = [1, 2, 3, 4, 5, 6, 7].map(slot).find((d) => !covered(d));
    if (!day) return 0;
    log('Publishing', 'Orchestrator', `Calendar is thin on ${day.toDateString()}.`);
    try {
      const topic = topics[Math.floor(day.getTime() / (24 * HOUR)) % topics.length];
      return (await create(topic, AUTO_PLATFORMS, day)).length;
    } catch (error) {
      state.retryAfter = now + HOUR;
      log('Content Engine', 'Orchestrator', `Drafting failed: ${error.message}. Trying again in an hour.`);
      await save();
      return 0;
    }
  }

  async function publishDue(now = Date.now()) {
    const due = state.posts.filter((p) => p.status === 'scheduled' && Date.parse(p.scheduledAt) <= now);
    for (const post of due) {
      // Checked for every post so the kill switch stops a batch part way.
      if (state.settings.paused || post.status !== 'scheduled') continue;
      post.status = 'publishing';
      await save();
      try {
        Object.assign(post, await send(post));
        log('Publishing', 'Orchestrator', `${PLATFORMS[post.platform].name}: ${post.note}`);
      } catch (error) {
        post.status = 'failed';
        post.note = `${error.message}. Check the platform before retrying.`;
        log('Publishing', 'Owner', `${PLATFORMS[post.platform].name}: publishing failed.`);
      }
      await save();
    }
  }

  // A new comment or DM: sort it, draft a reply, and send the safe ones by itself.
  async function receive({ text, platform, commentId }) {
    const body = String(text || '').trim();
    if (!body) throw new Error('The message has no text');
    if (commentId && state.messages.some((m) => m.commentId === commentId)) return;
    const category = triage(body);
    const message = { id: randomUUID(), text: body, category, platform, commentId, reply: '', done: false };
    state.messages.unshift(message);
    await save();
    message.reply = await (deps.draftReply || draftReply)(body, category, state.settings);
    const { mode, paused, banned } = state.settings;
    const fixed = message.reply === FIXED_REPLIES[category];
    const safe = fixed || (message.reply && !checkPost({ caption: message.reply }, banned).length);
    // Fixed replies and Claude's replies are sent; the stand-in template stays a draft.
    if (safe && commentId && mode === 'auto' && !paused && isLive() && (fixed || (deps.hasClaude || hasClaude)())) {
      try {
        await send({ type: 'reply', id: message.id, platform, commentId, caption: message.reply });
        // An emergency stays open so that a person still sees it.
        message.done = category !== 'emergency';
        log('Conversations', 'Orchestrator', `Replied to a ${category}.`);
      } catch (error) {
        log('Conversations', 'Owner', `Reply not sent: ${error.message}.`);
      }
    } else {
      log('Conversations', message.reply ? 'Orchestrator' : 'Owner', message.reply ? `Reply drafted for a ${category}.` : `A ${category} message needs a person.`);
    }
    await save();
  }

  // A person approved a drafted reply, possibly after editing it.
  async function sendReply(id, text) {
    const message = state.messages.find((m) => m.id === id);
    const reply = String(text || '').trim();
    if (!message || message.done) throw new Error('This message is already handled');
    if (!reply) throw new Error('The reply is empty');
    if (!message.commentId || !isLive()) throw new Error('Replies cannot be sent until a posting tool is connected');
    if (state.settings.paused) throw new Error('The kill switch is on');
    Object.assign(message, { reply, done: true });
    // Saved before sending, so two clicks cannot send it twice.
    await save();
    try {
      await send({ type: 'reply', id: message.id, platform: message.platform, commentId: message.commentId, caption: reply });
    } catch (error) {
      message.done = false;
      throw new Error(`Reply not sent: ${error.message}`);
    }
    log('Owner', 'Conversations', `Approved a reply to a ${message.category}.`);
  }

  // Anything left mid-publish by a restart may or may not have gone out.
  async function recover() {
    for (const post of state.posts.filter((p) => p.status === 'publishing')) {
      post.status = 'failed';
      post.note = 'The app stopped while sending. Check the platform before retrying.';
    }
    await save();
  }

  return { create, autopilot, publishDue, receive, sendReply, recover, holds, slot };
}
