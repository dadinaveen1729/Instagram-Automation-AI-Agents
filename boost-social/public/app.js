const VIEWS = ['Command Center', 'Create', 'Approvals', 'Calendar', 'Inbox', 'Settings'];
const STATUS = { needs_review: 'Needs approval', scheduled: 'Scheduled', publishing: 'Sending', sent: 'Sent to webhook', test_published: 'Test published', failed: 'Failed' };
let data;
let view = 'Command Center';

const $ = (id) => document.getElementById(id);
// All text goes in as text nodes, so drafts and pasted comments can never run as HTML.
function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children.flat().filter((c) => c !== null && c !== false && c !== undefined));
  return node;
}
const card = (...children) => el('div', { className: 'card' }, ...children);
const pill = (platform) => {
  const p = el('span', { className: 'pill', textContent: data.platforms[platform].name });
  p.style.background = data.platforms[platform].color;
  return p;
};
const field = (label, input) => el('label', {}, label, input);
const when = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const localInput = (iso) => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };

function showError(message) {
  $('error').hidden = !message;
  $('error').textContent = message || '';
}

async function load() {
  const answer = await fetch('/api/state');
  if (answer.status === 401) return location.assign('/login');
  data = await answer.json();
  render();
}

async function call(action, body, button) {
  showError('');
  if (button) button.disabled = true;
  try {
    const res = await fetch(`/api/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error);
    await load();
    return true;
  } catch (error) {
    showError(error.message);
    return false;
  } finally {
    if (button) button.disabled = false;
  }
}

const btn = (text, onClick, className = 'btn') => el('button', { className, textContent: text, onclick: (e) => onClick(e.target) });

function platformPicker() {
  const boxes = Object.entries(data.platforms).map(([id, p]) =>
    el('input', { type: 'checkbox', value: id, checked: ['instagram', 'facebook', 'tiktok'].includes(id) }));
  const node = el('div', { className: 'checks' }, boxes.map((b) => el('label', {}, b, ` ${data.platforms[b.value].name}`)));
  return { node, value: () => boxes.filter((b) => b.checked).map((b) => b.value) };
}

const views = {
  'Command Center'() { return commandCenter(); },
  Create() {
    const topic = el('input', { type: 'text', placeholder: 'e.g. Weekend hiking above 8,000 feet' });
    const time = el('input', { type: 'datetime-local', value: localInput(Date.now() + 86_400_000) });
    const picker = platformPicker();
    return [card(
      field('What should the post be about?', topic),
      field('Publish time', time),
      picker.node,
      el('div', {},
        btn('Draft posts', async (b) => { if (await call('generate', { topic: topic.value, platforms: picker.value(), when: time.value }, b)) go('Approvals'); })),
      el('p', { className: 'muted', textContent: data.ai ? 'Drafts are written by Claude. Autopilot also fills the week by itself.' : 'No Claude API key yet, so you get simple template drafts. Add ANTHROPIC_API_KEY to .env.' }))];
  },
  Approvals() {
    const open = data.posts.filter((p) => ['needs_review', 'scheduled', 'failed'].includes(p.status))
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    if (!open.length) return [card(el('p', { textContent: 'No posts to review.' }))];
    return [el('div', { className: 'grid' }, open.map((post) => {
      const caption = el('textarea', { value: post.caption, rows: 6 });
      const time = el('input', { type: 'datetime-local', value: localInput(post.scheduledAt) });
      const reviewed = el('input', { type: 'checkbox' });
      const send = (action, b) => call('post', { id: post.id, action, caption: caption.value, scheduledAt: time.value, reviewedFlags: reviewed.checked }, b);
      return card(
        el('div', {}, pill(post.platform), el('span', { className: 'muted', textContent: STATUS[post.status] })),
        caption,
        post.hashtags.length ? el('div', { className: 'muted', textContent: post.hashtags.join(' ') }) : null,
        post.visualIdea ? el('div', { className: 'muted', textContent: `Visual: ${post.visualIdea}` }) : null,
        post.videoScript ? el('div', { className: 'muted', textContent: `Script: ${post.videoScript}` }) : null,
        post.flags.length ? el('div', { className: 'warn' }, post.flags.map((f) => el('div', { textContent: f })), el('label', {}, reviewed, ' I reviewed these warnings')) : null,
        post.note ? el('div', { className: 'warn', textContent: post.note }) : null,
        time,
        el('div', {},
          btn(post.status === 'failed' ? 'Retry' : 'Approve', (b) => send('approve', b)),
          btn('Save', (b) => send('save', b), 'btn alt'),
          btn('Delete', (b) => send('delete', b), 'btn alt')));
    }))];
  },
  Calendar() {
    const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() + i); return d; });
    return [el('div', { className: 'week' }, days.map((day) => el('div', { className: 'day' },
      el('strong', { textContent: day.toLocaleDateString([], { weekday: 'short', day: 'numeric' }) }),
      data.posts.filter((p) => new Date(p.scheduledAt).toDateString() === day.toDateString()).map((p) => {
        const chip = el('div', { className: 'chip' }, el('strong', { textContent: data.platforms[p.platform].name }), el('div', { textContent: p.topic }), el('div', { className: 'muted', textContent: STATUS[p.status] }));
        chip.style.borderColor = data.platforms[p.platform].color;
        return chip;
      }))))];
  },
  Inbox() {
    const text = el('textarea', { placeholder: 'Paste a comment or message here' });
    return [
      card(field('Add a message', text), btn('Sort and draft a reply', (b) => call('message', { text: text.value }, b)),
        el('p', { className: 'muted', textContent: 'Comments arrive here when you connect Zapier or Make (see HOSTING.md). Replies are drafted for you to approve. Health questions, complaints and emergencies use fixed wording.' })),
      el('br'),
      el('div', { className: 'grid' }, data.messages.filter((m) => !m.done).map((m) => {
        const reply = el('textarea', { value: m.reply });
        return card(
          el('strong', { textContent: m.category.toUpperCase() }),
          el('p', { textContent: m.text }),
          m.reply ? reply : el('div', { className: 'warn', textContent: 'A person should answer this one.' }),
          ...(m.reply && m.commentId && data.live ? [btn('Approve and send', (b) => call('reply', { id: m.id, reply: reply.value }, b))] : []),
          btn('Mark handled', (b) => call('message-done', { id: m.id }, b), 'btn alt'));
      })),
    ];
  },
  Settings() {
    const s = data.settings;
    const text = (value) => el('input', { type: 'text', value });
    const area = (value) => el('textarea', { value });
    const inputs = { brandName: text(s.brandName), voice: area(s.voice), audience: area(s.audience), products: area(s.products), topics: area(s.topics.join('\n')), banned: area(s.banned.join('\n')) };
    const mode = el('select', {}, el('option', { value: 'approval', textContent: 'I approve every post and reply' }), el('option', { value: 'auto', textContent: 'Publish automatically (posts with warnings still wait)' }));
    mode.value = s.mode;
    const daily = el('input', { type: 'checkbox', checked: s.autopilot });
    inputs.mediaUrls = area(s.mediaUrls.join('\n'));
    return [card(
      field('Publishing', mode),
      el('label', {}, daily, ' Autopilot: keep the next 7 days filled (while the app is running)'),
      field('Brand name', inputs.brandName), field('Voice', inputs.voice), field('Audience', inputs.audience),
      field('Product facts (only these may be used)', inputs.products),
      field('Topics, one per line', inputs.topics), field('Blocked phrases, one per line', inputs.banned),
      field('Product photo or video links (https), one per line', inputs.mediaUrls),
      btn('Save settings', (b) => call('settings', {
        mode: mode.value, autopilot: daily.checked, mediaUrls: inputs.mediaUrls.value.split('\n'),
        brandName: inputs.brandName.value, voice: inputs.voice.value, audience: inputs.audience.value, products: inputs.products.value,
        topics: inputs.topics.value.split('\n'), banned: inputs.banned.value.split('\n'),
      }, b)))];
  },
};

function commandCenter() {
  const { settings: s, posts, messages, feed } = data;
  const state = s.paused ? 'PAUSED' : 'RUNNING';
  const panel = (number, title, subtitle, ...body) => el('section', { className: 'panel' },
    el('header', {}, el('small', { textContent: number }), el('h2', { textContent: title }),
      el('span', { className: s.paused ? 'badge off' : 'badge', textContent: state })),
    el('p', { className: 'sub', textContent: subtitle }), ...body);
  const tiles = (items) => el('div', { className: 'tiles' }, items.map(([name, on, detail]) =>
    el('div', { className: on ? 'tile on' : 'tile' }, el('strong', { textContent: name }), el('span', { textContent: detail || (on ? 'active' : 'not connected') }))));
  const n = (...st) => posts.filter((p) => st.includes(p.status)).length;
  const waiting = n('needs_review', 'failed') + messages.filter((m) => !m.done && !m.reply).length;

  const departments = [
    ['Content Engine', data.ai, data.ai ? 'Claude drafting' : 'template drafts only'],
    ['Safety Check', true, 'screens every draft'],
    ['Publishing', data.live, data.live ? 'sending to webhook' : 'test mode'],
    ['Conversations', true, `${messages.filter((m) => !m.done).length} open`],
    ['Creative Studio', false], ['Market Radar', false], ['Search Visibility', false], ['Results & ROI', false],
  ];

  const counters = [
    ['drafts written', posts.length], ['scheduled', n('scheduled')], [data.live ? 'sent' : 'test published', n('sent', 'test_published')],
    ['messages', messages.length], ['waiting for you', waiting],
  ];

  return [
    el('div', { className: 'bar' },
      el('span', { className: s.paused ? 'live off' : 'live', textContent: `${s.paused ? 'PAUSED' : 'LIVE'} ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` }),
      el('span', { className: 'muted', textContent: data.live ? 'Due posts are sent to your webhook' : 'Test mode: nothing is posted to any platform' }),
      btn(s.paused ? 'Resume' : 'Kill switch', (b) => call('kill', { paused: !s.paused }, b), 'btn kill')),
    el('div', { className: 'board' },
      el('div', { className: 'column' },
        panel('01', 'Signals', 'where market and brand signals come from', tiles([['Pasted messages', true], ['Instagram insights', false], ['Google Analytics', false], ['Search Console', false], ['Google reviews', false], ['Web mentions', false]])),
        panel('02', 'Owner input', 'what one human sets', tiles([['Brand voice', true, 'set'], ['Autopilot', s.autopilot, s.autopilot ? 'on' : 'off'], ['Approval bar', true, s.mode === 'auto' ? 'auto publish' : 'approve every post'], ['Photo links', s.mediaUrls.length > 0, `${s.mediaUrls.length} added`]])),
        panel('03', 'Brand brain', 'the only facts and rules the writer gets', tiles([['Voice', true, 'loaded'], ['Audience', true, 'loaded'], ['Product facts', Boolean(s.products), s.products ? 'loaded' : 'empty'], ['Topics', s.topics.length > 0, `${s.topics.length} topics`], ['Blocked phrases', true, `${s.banned.length} added`]]))),
      el('div', { className: 'column' },
        panel('04', 'Orchestrator', 'every post passes through here', tiles([['Plans', s.autopilot, 'fills 7 days'], ['Briefs', true, 'per topic'], ['Drafts', true, 'in your voice'], ['Checks', true, 'rewrites once'], ['Schedules', true, 'per platform'], ['Escalates', true, 'to the owner']])),
        panel('05', 'Departments', 'greyed out means it still needs building or an account', tiles(departments))),
      el('div', { className: 'column focus' },
        el('section', { className: 'panel' },
          el('small', { textContent: 'AGENT FEED' }), el('h2', { textContent: 'Creative · Publishing · Engage' }),
          el('div', { className: 'feed' }, feed.length ? feed.slice(0, 12).map((f) => el('div', { className: 'msg' },
            el('div', {}, el('strong', { textContent: f.from }), el('span', { className: 'muted', textContent: ` → ${f.to}  ${when(f.at)}` })), el('div', { textContent: f.text })))
            : el('p', { className: 'muted', textContent: 'Waiting for the first run.' }))),
        el('pre', { className: 'terminal', textContent: feed.slice(0, 9).reverse().map((f) => `${new Date(f.at).toLocaleTimeString()}  ${f.from.toLowerCase().replaceAll(' ', '_')} → ${f.text}`).join('\n') || '$ agents idle' }))),
    el('div', { className: 'counters' }, counters.map(([label, value]) => el('div', {}, el('b', { textContent: value }), el('span', { textContent: label })))),
  ];
}

// Only the command center refreshes by itself, so typing elsewhere is never lost.
setInterval(() => { if (view === 'Command Center') load().catch((e) => showError(e.message)); }, 5000);

function go(name) { view = name; showError(''); render(); }

function render() {
  $('nav').replaceChildren(...VIEWS.map((v) => btn(v, () => go(v), v === view ? 'on' : '')));
  $('status').textContent = `${data.settings.paused ? 'PAUSED\n' : ''}${data.settings.mode === 'auto' ? 'Auto publish' : 'Approval mode'}\n${data.live ? 'Webhook connected' : 'Test mode: nothing is posted'}`;
  $('view').replaceChildren(el('h1', { textContent: view === 'Command Center' ? `${data.settings.brandName}: social media agent team` : view }), ...views[view]());
}

load().catch((e) => showError(e.message));
