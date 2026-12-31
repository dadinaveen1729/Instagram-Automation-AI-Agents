import { studioPage } from '/studio.js';
const PAGES = [['home', '', 'Home'], ['create', '', 'Create'], ['approvals', '', 'Approvals'], ['calendar', '', 'Calendar'], ['library', '', 'Photo library'], ['studio', '', 'Video studio'], ['inbox', '', 'Inbox'], ['agents', '', 'AI agents'], ['connections', '', 'Connections'], ['settings', '', 'Settings']];
const STATUS = { needs_review: 'Needs approval', scheduled: 'Scheduled', publishing: 'Sending', sent: 'Sent', test_published: 'Test published', failed: 'Failed' };
const OPEN = ['needs_review', 'scheduled', 'failed'];
let data;
let snapshot = '';
let filter = 'all';
let inboxFilter = 'open';
let weekStart = 0;
let selected = ['instagram', 'facebook', 'tiktok'];

const $ = (id) => document.getElementById(id);
// All text goes in as text nodes, so drafts and pasted comments can never run as HTML.
function el(tag, props = {}, ...children) {
  const { attrs = {}, ...rest } = props;
  const node = Object.assign(document.createElement(tag), rest);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.append(...children.flat().filter((c) => c !== null && c !== false && c !== undefined));
  return node;
}
const card = (...children) => el('div', { className: 'card' }, ...children);
const muted = (textContent) => el('p', { className: 'muted', textContent });
const colored = (node, color) => { node.style.setProperty('--c', color); return node; };
const btn = (text, onClick, className = 'btn') => el('button', { type: 'button', className, textContent: text, onclick: (e) => onClick(e.currentTarget) });
const link = (text, page, className = 'btn alt') => el('a', { className, textContent: text, href: `#${page}` });
const field = (label, input) => el('label', { className: 'field' }, label, input);
const tag = (ok, yes, no) => el('span', { className: ok ? 'tag ok' : 'tag wait', textContent: ok ? yes : no });
const when = (iso) => new Date(iso).toLocaleString([], { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const localInput = (time) => { const d = new Date(time); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); };
const platform = (id) => data.platforms[id];
const pill = (id) => { const p = el('span', { className: 'pill', textContent: platform(id).name }); p.style.background = platform(id).color; return p; };
// The browser knows the person's time zone, so times are turned into exact moments here.
const exact = (value) => (value ? new Date(value).toISOString() : '');

function toggle(label, on, onChange) {
  return el('button', { type: 'button', className: 'switch', attrs: { role: 'switch', 'aria-checked': String(on) }, onclick: (e) => onChange(!on, e.currentTarget) }, el('i'), label);
}
const choice = (label, on, onClick, color) => {
  const node = el('button', { type: 'button', className: 'choice', textContent: label, attrs: { 'aria-pressed': String(on) }, onclick: (e) => onClick(e.currentTarget) });
  return color ? colored(node, color) : node;
};

function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => $('toast').classList.remove('show'), 2600);
}
function showError(message) {
  $('error').hidden = !message;
  $('error').textContent = message || '';
  if (message) scrollTo({ top: 0, behavior: 'smooth' });
}

async function fetchState() {
  const answer = await fetch('/api/state');
  if (answer.status === 401) { location.assign('/login'); throw new Error('Sign in again'); }
  if (!answer.ok) throw new Error('The app did not answer. Try again.');
  return answer.json();
}
async function load() {
  data = await fetchState();
  snapshot = JSON.stringify(data);
  render();
}

async function call(action, body, button, done = 'Saved') {
  showError('');
  if (button) button.disabled = true;
  try {
    const res = await fetch(`/api/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const result = await res.json();
    if (!res.ok) throw new Error(result.error);
    await load();
    toast(done);
    return true;
  } catch (error) {
    showError(error.message);
    return false;
  } finally {
    if (button) button.disabled = false;
  }
}

const count = (...statuses) => data.posts.filter((p) => statuses.includes(p.status)).length;
const openMessages = () => data.messages.filter((m) => !m.done);

const AGENTS = [
  ['', 'Content', '#ff4d79', 'Writes posts for each platform.', 'create', 'Write a post', () => tag(data.ai, 'Writing with Claude', 'Simple drafts until a Claude key is added')],
  ['', 'Safety', '#3ddc97', 'Stops medical claims and blocked phrases.', 'settings', 'Edit blocked phrases', () => tag(true, 'On', '')],
  ['', 'Publisher', '#41d9ef', 'Schedules posts after you approve them.', 'calendar', 'Open calendar', () => tag(data.live, 'Sending posts', 'Test mode')],
  ['', 'Replies', '#9d7bff', 'Sorts comments and drafts answers.', 'inbox', 'Open inbox', () => tag(true, 'On', '')],
  ['', 'Studio', '#ffb057', 'Will prepare photos and video.', 'settings', 'Add media links', () => tag(false, '', 'Not built yet')],
  ['', 'Radar', '#f7d046', 'Will watch mentions and competitors.', 'connections', 'See what it needs', () => tag(false, '', 'Not built yet')],
  ['', 'Search', '#5b9bff', 'Will track how people find Boost.', 'connections', 'See what it needs', () => tag(false, '', 'Not built yet')],
  ['', 'Results', '#2dd4bf', 'Will report what worked.', 'connections', 'See what it needs', () => tag(false, '', 'Not built yet')],
];
const agentCards = () => el('div', { className: 'grid' }, AGENTS.map(([icon, name, color, about, page, action, status]) =>
  colored(el('a', { className: 'card agent', href: `#${page}` },
    el('div', { className: 'row' }, el('span', { className: 'avatar', textContent: name[0] }), el('h3', { textContent: name }), status()),
    muted(about), el('strong', { textContent: `${action} →` })), color)));

function postEditor(post) {
  const caption = el('textarea', { value: post.caption, rows: 6 });
  const started = localInput(post.scheduledAt);
  const time = el('input', { type: 'datetime-local', value: started });
  const reviewed = el('input', { type: 'checkbox' });
  const send = (action, button, done) => call('post', { id: post.id, action, caption: caption.value, scheduledAt: time.value === started ? '' : exact(time.value), reviewedFlags: reviewed.checked }, button, done);
  return card(
    el('div', { className: 'row' }, pill(post.platform), el('span', { className: post.status === 'scheduled' ? 'tag ok' : 'tag wait', textContent: STATUS[post.status] })),
    muted(post.topic),
    post.mediaUrl ? el('img', { className: 'thumb', src: post.mediaUrl, alt: 'Photo for this post' }) : null,
    caption,
    post.hashtags.length ? muted(post.hashtags.join(' ')) : null,
    post.visualIdea ? muted(`Visual: ${post.visualIdea}`) : null,
    post.videoScript ? muted(`Script: ${post.videoScript}`) : null,
    post.flags.length ? el('div', { className: 'warn' }, post.flags.map((f) => el('div', { textContent: f })), el('label', {}, reviewed, ' I checked these warnings')) : null,
    post.note ? el('div', { className: 'warn', textContent: post.note }) : null,
    field('Publish time', time),
    el('div', { className: 'row' },
      post.status === 'scheduled'
        ? btn(data.live ? 'Send now' : 'Test send now', (b) => call('send-now', { id: post.id }, b, data.live ? 'Sent' : 'Test sent. Nothing was posted.'))
        : btn(post.status === 'failed' ? 'Retry' : 'Approve', (b) => send('approve', b, 'Approved')),
      btn('Save', (b) => send('save', b, 'Saved'), 'btn alt'),
      btn('Copy', () => navigator.clipboard.writeText([caption.value, post.hashtags.join(' ')].join('\n\n')).then(() => toast('Copied'), () => showError('Your browser blocked copying')), 'btn alt'),
      btn('Delete', (b) => { if (confirm('Delete this post?')) send('delete', b, 'Deleted'); }, 'btn alt')));
}

const views = {
  home() {
    const s = data.settings;
    const stats = [['Waiting for you', count('needs_review', 'failed'), 'approvals'], ['Scheduled', count('scheduled'), 'calendar'], [data.live ? 'Sent' : 'Test sent', count('sent', 'test_published'), 'calendar'], ['Open messages', openMessages().length, 'inbox']];
    return [
      el('div', { className: 'banner' }, el('img', { src: 'https://www.boostoxygen.com/cdn/shop/files/placeholder_img_desktop.jpg?v=1792737141&width=1400', alt: '' }), el('b', { textContent: 'Get back to what you love' })),

      el('div', { className: 'stats' }, stats.map(([label, value, page]) => el('a', { className: 'stat', href: `#${page}` }, el('b', { textContent: value }), el('span', { textContent: label })))),
      el('div', { className: 'cols' },
        el('div', { className: 'stack' },
          card(el('h2', { textContent: 'Quick actions' }),
            el('div', { className: 'row' }, link('Write a post', 'create', 'btn'),
              btn('Fill my week', (b) => { toast('Writing drafts…'); call('fill', {}, b, 'Week filled. Check Approvals.'); }, 'btn alt'),
              link('Review drafts', 'approvals'), el('a', { className: 'btn alt', textContent: 'AI Simulator', href: '/' })),
            muted(s.autopilot ? 'Autopilot is on: it writes drafts for empty days once a day.' : 'Autopilot is off. Turn it on at the top to fill your week.')),
          agentCards()),
        card(el('h2', { textContent: 'Activity' }),
          el('div', { className: 'feed' }, data.feed.length ? data.feed.slice(0, 25).map((f) => el('div', { className: 'msg' },
            el('div', {}, el('strong', { textContent: f.from }), el('span', { className: 'muted', textContent: ` → ${f.to} · ${when(f.at)}` })), el('div', { textContent: f.text })))
            : muted('Nothing yet. Write your first post.')))),
    ];
  },
  create() {
    const topic = el('input', { type: 'text', placeholder: 'e.g. Weekend hiking above 8,000 feet', value: views.topic || '', oninput: () => { views.topic = topic.value; } });
    const time = el('input', { type: 'datetime-local', value: localInput(Date.now() + 86_400_000) });
    const chips = el('div', { className: 'chips' });
    const draw = () => chips.replaceChildren(...Object.entries(data.platforms).map(([id, p]) => choice(p.name, selected.includes(id), () => {
      selected = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id];
      draw();
    }, p.color)));
    draw();
    return [card(
      field('What should the post be about?', topic),
      el('div', { className: 'chips' }, data.settings.topics.map((t) => choice(t, false, () => { topic.value = views.topic = t; }))),
      el('h3', { textContent: 'Platforms' }), chips,
      field('Publish time', time),
      el('div', { className: 'row' }, btn('Draft posts', async (b) => {
        if (await call('generate', { topic: topic.value, platforms: selected, when: exact(time.value) }, b, 'Drafts ready')) { views.topic = ''; location.hash = 'approvals'; }
      })),
      muted(data.ai ? 'Claude writes the drafts. You approve them before anything goes out.' : 'No Claude key yet, so these are simple template drafts.'))];
  },
  approvals() {
    const open = data.posts.filter((p) => OPEN.includes(p.status)).sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
    const shown = open.filter((p) => filter === 'all' || p.platform === filter);
    const clean = shown.filter((p) => p.status === 'needs_review' && !p.flags.length);
    return [
      el('div', { className: 'chips' }, choice(`All (${open.length})`, filter === 'all', () => { filter = 'all'; render(); }),
        [...new Set(open.map((p) => p.platform))].map((id) => choice(platform(id).name, filter === id, () => { filter = id; render(); }, platform(id).color))),
      clean.length > 1 ? el('div', { className: 'row' }, btn(`Approve all ${clean.length} without warnings`, async (b) => {
        if (!confirm(`Approve ${clean.length} posts?`)) return;
        for (const post of clean) if (!await call('post', { id: post.id, action: 'approve' }, b, 'Approved')) break;
      })) : null,
      shown.length ? el('div', { className: 'grid' }, shown.map(postEditor)) : card(muted('Nothing to approve.'), el('div', {}, link('Write a post', 'create', 'btn'))),
    ];
  },
  calendar() {
    const days = [...Array(7)].map((_, i) => { const d = new Date(); d.setDate(d.getDate() + weekStart + i); return d; });
    const move = (by) => { weekStart = by ? weekStart + by : 0; render(); };
    return [
      el('div', { className: 'row' }, btn('← Earlier', () => move(-7), 'btn alt'), btn('Today', () => move(0), 'btn alt'), btn('Later →', () => move(7), 'btn alt')),
      el('div', { className: 'week' }, days.map((day) => el('div', { className: day.toDateString() === new Date().toDateString() ? 'day today' : 'day' },
        el('strong', { textContent: day.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }) }),
        data.posts.filter((p) => new Date(p.scheduledAt).toDateString() === day.toDateString()).map((p) =>
          colored(el('button', { type: 'button', className: 'chip', onclick: () => {
            if (!OPEN.includes(p.status)) return toast(`${platform(p.platform).name}: ${STATUS[p.status]}`);
            filter = p.platform; location.hash = 'approvals';
          } }, el('strong', { textContent: platform(p.platform).name }), el('div', { textContent: p.topic }), el('div', { className: 'muted', textContent: STATUS[p.status] })), platform(p.platform).color))))),
    ];
  },
  inbox() {
    const text = el('textarea', { placeholder: 'Paste a comment or message here', value: views.note || '', oninput: () => { views.note = text.value; } });
    const list = data.messages.filter((m) => (inboxFilter === 'open' ? !m.done : m.done));
    return [
      card(field('Add a message', text), el('div', { className: 'row' }, btn('Sort and draft a reply', async (b) => {
        if (await call('message', { text: text.value }, b, 'Reply drafted')) { views.note = ''; inboxFilter = 'open'; render(); }
      })), muted('Health questions, complaints and emergencies use fixed wording. Comments arrive on their own once Zapier or Make is connected.')),
      el('div', { className: 'chips' }, choice('Open', inboxFilter === 'open', () => { inboxFilter = 'open'; render(); }), choice('Handled', inboxFilter === 'done', () => { inboxFilter = 'done'; render(); })),
      list.length ? el('div', { className: 'grid' }, list.map((m) => {
        const reply = el('textarea', { value: m.reply });
        return card(
          el('span', { className: 'tag wait', textContent: m.category }),
          el('p', { textContent: m.text }),
          m.reply ? reply : el('div', { className: 'warn', textContent: 'A person should answer this one.' }),
          m.done ? null : el('div', { className: 'row' },
            m.reply && m.commentId && data.live ? btn('Approve and send', (b) => call('reply', { id: m.id, reply: reply.value }, b, 'Sent')) : null,
            m.reply ? btn('Copy reply', () => navigator.clipboard.writeText(reply.value).then(() => toast('Copied'), () => showError('Your browser blocked copying')), 'btn alt') : null,
            btn('Mark handled', (b) => call('message-done', { id: m.id }, b, 'Handled'), 'btn alt')));
      })) : card(muted(inboxFilter === 'open' ? 'No open messages.' : 'Nothing handled yet.')),
    ];
  },
  agents() { return [agentCards()]; },
  library() {
    const picker = el('input', { type: 'file', accept: 'image/*', multiple: true, onchange: () => upload([...picker.files]) });
    return [
      card(field('Add photos (you can choose many)', picker),
        muted(data.ai ? 'Claude looks at each photo and tags it. New posts use the photo that fits the topic.' : 'Type tags such as hiking or ski under each photo. Once the Claude key is added, new photos are tagged for you.')),
      data.media.length ? el('div', { className: 'grid' }, data.media.map((m) => {
        const tags = el('input', { type: 'text', value: m.tags.join(' '), placeholder: 'hiking mountain friends' });
        return card(
          el('img', { className: 'thumb', src: m.url, alt: m.description || m.name, loading: 'lazy' }),
          m.description ? muted(m.description) : null,
          field('Tags', tags),
          muted(`Used in ${m.uses} draft${m.uses === 1 ? '' : 's'}`),
          el('div', { className: 'row' },
            btn('Save tags', (b) => call('media-tags', { id: m.id, tags: tags.value }, b, 'Tags saved'), 'btn alt'),
            btn('Delete', (b) => { if (confirm('Delete this photo?')) call('media-delete', { id: m.id }, b, 'Deleted'); }, 'btn alt')));
      })) : card(muted('No photos yet.')),
    ];
  },
  studio() { return studioPage({ data, el, card, field, btn, muted, link, render, toast, showError }); },
  connections() {
    // "Added" means a setting exists; "Working" means the service answered the test.
    const row = (name, state, how, extra) => card(el('div', { className: 'row' }, el('h3', { textContent: name }), tag(state[0], state[1], state[1])), muted(how), extra || null);
    const checked = (result, added) => (!added ? [false, 'Not connected'] : result ? [result.ok, result.ok ? 'Working' : 'Not working'] : [true, 'Added, not tested']);
    const checks = data.checks;
    const link = (text, href) => el('a', { className: 'btn alt', textContent: text, href, target: '_blank', rel: 'noopener' });
    const env = 'https://vercel.com/boost-oxygen-developer/boost-social/settings/environment-variables';
    const photos = ['6_b99fcd48-c2b2-460e-a51f-555a91ef76c6.jpg?v=1789579618', '5_2791e206-819c-4398-99e3-e1458eec811e.jpg?v=1789579545', 'Large-Natural-Lifestyle-1.jpg?v=1777402173', 'Large-Breathe-Menthol-Eucalyptus-Lifestyle-2.jpg?v=1777402173']
      .map((file) => `https://www.boostoxygen.com/cdn/shop/files/${file}&width=1080`);
    return [
      card(el('div', { className: 'row' }, btn('Test connections', (b) => { toast('Testing…'); call('check', {}, b, 'Test finished'); }, 'btn'),
        muted(checks ? `Last tested ${when(checks.at)}. Nothing was posted.` : 'Checks each link for real. Nothing gets posted.'))),
      el('div', { className: 'grid' },
        row('Microsoft sign-in', [Boolean(data.user?.includes('@')), data.user?.includes('@') ? 'Working' : 'Not used'], 'Only Boost Oxygen accounts can sign in.'),
        row('Claude writer', checked(checks?.claude, data.ai), checks?.claude.note || 'Step 1: make a key, add it in Vercel as ANTHROPIC_API_KEY.',
          el('div', { className: 'row' }, link('Get a key', 'https://platform.claude.com/settings/keys'), link('Add it in Vercel', env))),
        row('Posting to social accounts', checked(checks?.webhook, data.live), checks?.webhook.note || 'Step 2: make a webhook in Make or Zapier, add it in Vercel as PUBLISH_WEBHOOK_URL.',
          el('div', { className: 'row' }, link('Open Make', 'https://www.make.com'), link('Open Zapier', 'https://zapier.com'), link('Add it in Vercel', env))),
        row('Photos', [data.settings.mediaUrls.length > 0, data.settings.mediaUrls.length ? `${data.settings.mediaUrls.length} links` : 'None added'], 'Step 3: new drafts get one of these photos. Change them any time in Settings.',
          data.settings.mediaUrls.length ? null : el('div', { className: 'row' }, btn('Use our website photos', (b) => call('settings', { mediaUrls: photos }, b, 'Photos added'), 'btn alt'))),
        row('Analytics and mentions', [false, 'Not built yet'], 'Radar, Search and Results are not built. Posting works without them.'))];
  },
  settings() {
    const s = data.settings;
    const text = (value) => el('input', { type: 'text', value });
    const area = (value) => el('textarea', { value });
    const inputs = { brandName: text(s.brandName), voice: area(s.voice), audience: area(s.audience), products: area(s.products), topics: area(s.topics.join('\n')), banned: area(s.banned.join('\n')), mediaUrls: area(s.mediaUrls.join('\n')) };
    const mode = el('select', {}, el('option', { value: 'approval', textContent: 'I approve every post and reply' }), el('option', { value: 'auto', textContent: 'Publish automatically (posts with warnings still wait)' }));
    mode.value = s.mode;
    const lines = (input) => input.value.split('\n');
    return [card(
      field('Publishing', mode), field('Brand name', inputs.brandName), field('Voice', inputs.voice), field('Audience', inputs.audience),
      field('Product facts (only these may be used)', inputs.products), field('Topics, one per line', inputs.topics),
      field('Blocked phrases, one per line', inputs.banned), field('Photo or video links (https), one per line', inputs.mediaUrls),
      el('div', { className: 'row' }, btn('Save settings', (b) => call('settings', {
        mode: mode.value, brandName: inputs.brandName.value, voice: inputs.voice.value, audience: inputs.audience.value, products: inputs.products.value,
        topics: lines(inputs.topics), banned: lines(inputs.banned), mediaUrls: lines(inputs.mediaUrls),
      }, b, 'Settings saved'))))];
  },
};

// Photos are made smaller in the browser before they are sent.
async function shrink(file) {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const scale = Math.min(1, 2000 / Math.max(picture.width, picture.height));
  const canvas = el('canvas', { width: Math.round(picture.width * scale), height: Math.round(picture.height * scale) });
  canvas.getContext('2d').drawImage(picture, 0, 0, canvas.width, canvas.height);
  return new Promise((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
}
async function upload(chosen) {
  const failed = [];
  for (const [index, file] of chosen.entries()) {
    toast(`Adding photo ${index + 1} of ${chosen.length}…`);
    try {
      const answer = await fetch(`/api/upload?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: await shrink(file) });
      if (!answer.ok) throw new Error((await answer.json()).error);
    } catch {
      failed.push(file.name);
    }
  }
  await load();
  showError(failed.length ? `Could not add: ${failed.join(', ')}` : '');
  if (!failed.length) toast('Photos added');
}

const current = () => { const name = location.hash.slice(1); return PAGES.some(([id]) => id === name) ? name : 'home'; };

function render() {
  const page = current();
  const waiting = { approvals: count('needs_review', 'failed'), inbox: openMessages().length };
  $('nav').replaceChildren(...PAGES.map(([id, icon, name]) => el('a', { className: id === page ? 'navlink on' : 'navlink', href: `#${id}` },
    `${icon} ${name}`, waiting[id] ? el('span', { className: 'count', textContent: waiting[id] }) : null)));
  $('title').textContent = PAGES.find(([id]) => id === page)[2];
  const s = data.settings;
  $('controls').replaceChildren(
    el('span', { className: data.live ? 'tag ok' : 'tag wait', textContent: data.live ? 'Live' : 'Test mode: nothing is posted' }),
    toggle('Autopilot', s.autopilot, (on, b) => call('settings', { autopilot: on }, b, on ? 'Autopilot on' : 'Autopilot off')),
    toggle('Agents running', !s.paused, (on, b) => call('kill', { paused: !on }, b, on ? 'Agents running' : 'All stopped')));
  $('user').textContent = data.user?.includes('@') ? data.user : '';
  $('view').classList.add('stack');
  $('view').replaceChildren(...views[page]().filter(Boolean));
}

// Screens change with a bubble wipe, and their cards float up into place.
function turnPage() {
  const show = () => { if (data) render(); $('view').classList.add('entering'); scrollTo(0, 0); };
  clearTimeout(turnPage.timer);
  turnPage.timer = setTimeout(() => $('view').classList.remove('entering'), 1200);
  if (document.startViewTransition) document.startViewTransition(show); else show();
}
addEventListener('hashchange', () => { showError(''); document.body.classList.remove('open'); turnPage(); });
$('menu').onclick = () => document.body.classList.toggle('open');
$('shade').onclick = () => document.body.classList.remove('open');
$('theme').onclick = () => {
  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
  document.documentElement.dataset.theme = next;
  localStorage.setItem('theme', next);
};

// Only Home refreshes by itself, and only when something changed, so typing is never lost.
setInterval(async () => {
  if (current() !== 'home' || document.hidden) return;
  try {
    const next = await fetchState();
    if (JSON.stringify(next) !== snapshot) { data = next; snapshot = JSON.stringify(next); render(); }
  } catch (error) { showError(error.message); }
}, 5000);

load().catch((e) => showError(e.message));
