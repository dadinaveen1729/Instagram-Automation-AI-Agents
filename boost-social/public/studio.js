// Video studio: real photos, the person's own voice, titles and music, made into a video in the browser.
let data, el, card, field, btn, muted, link, render, toast, showError;
const SHAPES = { reel: ['Reel / Story / TikTok (9:16)', 1080, 1920], square: ['Square post (1:1)', 1080, 1080], wide: ['YouTube (16:9)', 1920, 1080] };
const film = { shape: 'reel', style: 'punchy', length: 15, hook: 'Where are you headed?', script: '', ending: 'boostoxygen.com', picks: [], clips: [], whole: false, clipSound: false, voice: null, music: null, recorder: null, run: null, result: null };
const GREEN = '#3ee08f';
const smooth = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const picture = (src) => new Promise((done, fail) => { const i = new Image(); i.onload = () => done(i); i.onerror = () => fail(new Error('A photo did not load')); i.src = src; });
const once = (node, event) => new Promise((done, fail) => { node.addEventListener(event, done, { once: true }); node.addEventListener('error', () => fail(new Error('A video clip could not be played. Try an MP4 file.')), { once: true }); });
// The same address as this page, so the browser allows the frames to be recorded.
const local = (url) => new URL(url, location.href).pathname;
const item = (key) => (key.startsWith('clip:') ? film.clips.find((c) => c.key === key) : data.media.find((m) => m.id === key));

// Times of the beats in a song, so that cuts land on them. Without music: 120 a minute.
function beats(buffer, total) {
  let gap = 0.5;
  let first = 0;
  if (buffer) {
    const samples = buffer.getChannelData(0);
    const hop = Math.round(buffer.sampleRate / 100);
    const loud = [];
    for (let i = 0; i + hop < samples.length; i += hop) {
      let sum = 0;
      for (let j = i; j < i + hop; j += 4) sum += samples[j] * samples[j];
      loud.push(Math.sqrt(sum));
    }
    const rise = loud.map((v, i) => Math.max(0, v - (loud[i - 1] ?? v)));
    let best = 0;
    // The delay at which the song repeats its hits best, between 70 and 170 a minute.
    for (let lag = 35; lag <= 86; lag++) {
      let score = 0;
      for (let i = lag; i < rise.length; i++) score += rise[i] * rise[i - lag];
      if (score > best) { best = score; gap = lag / 100; }
    }
    const lag = Math.round(gap * 100);
    let strongest = 0;
    for (let start = 0; start < lag; start++) {
      let score = 0;
      for (let i = start; i < rise.length; i += lag) score += rise[i];
      if (score > strongest) { strongest = score; first = start / 100; }
    }
  }
  const times = [];
  for (let t = first; t < total + gap; t += gap) times.push(t);
  return times;
}

// When each word is shown: spread over the parts of the recording where someone is talking.
function timing(text, voice, from, to) {
  const list = text.split(/\s+/).filter(Boolean);
  if (!list.length) return [];
  const step = 0.03;
  const talking = [];
  if (voice) {
    const samples = voice.getChannelData(0);
    const size = Math.round(voice.sampleRate * step);
    const loud = [];
    for (let i = 0; i + size < samples.length; i += size) {
      let sum = 0;
      for (let j = i; j < i + size; j += 4) sum += samples[j] * samples[j];
      loud.push(Math.sqrt(sum / (size / 4)));
    }
    const limit = Math.max(...loud) * 0.12;
    loud.forEach((v, i) => { if (v > limit) talking.push(i * step); });
  }
  if (!talking.length) for (let t = from; t < to; t += step) talking.push(t);
  const weight = list.map((word) => word.length + 2);
  const all = weight.reduce((a, b) => a + b, 0);
  let used = 0;
  return list.map((word, n) => {
    const start = talking[Math.floor((used / all) * talking.length)];
    used += weight[n];
    const end = talking[Math.min(talking.length - 1, Math.floor((used / all) * talking.length))] + step;
    return { word, start, end };
  });
}

// Each photo is colour graded and sized once, so drawing a frame stays quick.
function prepare(image, w, h) {
  const scale = Math.min(1, Math.max(w / image.width, h / image.height) * 1.25);
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  const ctx = canvas.getContext('2d');
  ctx.filter = 'contrast(1.08) saturate(1.15)';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

function paint(ctx, scene, shot, progress, shift = 0, punch = 1) {
  const { w, h, small } = scene;
  const source = shot.node;
  const sw = source.videoWidth || source.width;
  const sh = source.videoHeight || source.height;
  if (!sw) return;
  const drift = shot.index % 2 ? 1.1 - 0.08 * progress : 1.02 + 0.08 * progress;
  const fill = Math.max(w / sw, h / sh);
  const whole = scene.whole && Math.abs(sw / sh - w / h) > 0.2;
  if (whole) {
    // A tiny copy stretched over the frame makes a soft background.
    const sc = small.getContext('2d');
    const k = Math.max(small.width / sw, small.height / sh);
    sc.drawImage(source, (small.width - sw * k) / 2, (small.height - sh * k) / 2, sw * k, sh * k);
    ctx.drawImage(small, 0, 0, w, h);
    ctx.fillStyle = 'rgba(0,0,0,.35)';
    ctx.fillRect(0, 0, w, h);
  }
  const scale = (whole ? Math.min(w / sw, h / sh) : fill) * drift * punch;
  ctx.drawImage(source, (w - sw * scale) / 2 + shift, (h - sh * scale) / 2, sw * scale, sh * scale);
}

function label(ctx, text, x, y, size, color) {
  ctx.lineWidth = size * 0.16;
  ctx.strokeStyle = 'rgba(0,0,0,.85)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

// A few words at a time, the one being said lit up and slightly bigger.
function caption(ctx, scene, list, t, y, size) {
  const lines = [[]];
  ctx.font = `700 ${size}px Oswald, sans-serif`;
  for (const entry of list) {
    const line = [...lines.at(-1), entry];
    if (lines.at(-1).length && ctx.measureText(line.map((e) => e.word).join(' ').toUpperCase()).width > scene.w * 0.8) lines.push([entry]);
    else lines.at(-1).push(entry);
  }
  lines.forEach((line, row) => {
    const space = ctx.measureText(' ').width * 1.4;
    const widths = line.map((e) => ctx.measureText(e.word.toUpperCase()).width);
    let x = (scene.w - widths.reduce((a, b) => a + b, 0) - space * (line.length - 1)) / 2;
    line.forEach((entry, n) => {
      const on = t >= entry.start && t < entry.end;
      const pop = on ? 1 + 0.14 * (1 - smooth((t - entry.start) / 0.18)) + 0.06 : 1;
      ctx.save();
      ctx.translate(x + widths[n] / 2, y + row * size * 1.25);
      ctx.scale(pop, pop);
      label(ctx, entry.word.toUpperCase(), 0, 0, size, on ? GREEN : '#fff');
      ctx.restore();
      x += widths[n] + space;
    });
  });
}

function frame(ctx, scene, t) {
  const { w, h, shots, body, logo, punchy } = scene;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, w, h);
  let index = shots.findIndex((s) => t < s.end);
  if (index < 0) index = shots.length - 1;
  const shot = shots[index];
  const into = t - shot.start;
  const progress = Math.min(1, into / (shot.end - shot.start));
  if (punchy) {
    const hit = 1 - smooth(into / 0.2);
    // Three kinds of cut in turn: zoom punch, whip from the side, white flash.
    const kind = index % 3;
    paint(ctx, scene, shot, progress, kind === 1 ? hit * w * 0.35 : 0, 1 + (kind === 0 ? 0.18 : 0.05) * hit);
    if (kind === 1 && hit > 0.05) { ctx.globalAlpha = 0.35 * hit; paint(ctx, scene, shot, progress, hit * w * 0.6); ctx.globalAlpha = 1; }
    if (kind === 2 && index) { ctx.fillStyle = `rgba(255,255,255,${0.75 * (1 - smooth(into / 0.14))})`; ctx.fillRect(0, 0, w, h); }
  } else {
    if (index && into < 0.6) paint(ctx, scene, shots[index - 1], 1);
    ctx.globalAlpha = index ? smooth(into / 0.6) : 1;
    paint(ctx, scene, shot, progress);
    ctx.globalAlpha = 1;
  }
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, 'rgba(0,0,0,.35)');
  shade.addColorStop(0.3, 'rgba(0,0,0,0)');
  shade.addColorStop(0.65, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,.55)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  if (!punchy) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h * 0.07); ctx.fillRect(0, h * 0.93, w, h * 0.07); }
  const size = Math.round(Math.min(w, h) * 0.078);
  // The hook: large words that arrive one by one.
  if (t < scene.hookEnd) {
    const words = scene.hook.split(/\s+/).filter(Boolean);
    const big = size * 1.55;
    ctx.font = `700 ${big}px Oswald, sans-serif`;
    const rows = [[]];
    for (const word of words) {
      if (rows.at(-1).length && ctx.measureText([...rows.at(-1), word].join(' ').toUpperCase()).width > w * 0.82) rows.push([word]);
      else rows.at(-1).push(word);
    }
    let n = 0;
    rows.forEach((row, r) => {
      const shown = row.filter(() => n++ * 0.14 < t);
      if (!shown.length) return;
      const pop = 1 + 0.25 * (1 - smooth((t - (n - 1) * 0.14) / 0.2));
      ctx.save();
      ctx.translate(w / 2, h * 0.3 + r * big * 1.15);
      ctx.scale(pop, pop);
      label(ctx, shown.join(' ').toUpperCase(), 0, 0, big, r === rows.length - 1 ? GREEN : '#fff');
      ctx.restore();
    });
  }
  const group = scene.groups.find((g) => t >= g[0].start && t < g.at(-1).end + 0.15);
  if (group && t < body) caption(ctx, scene, group, t, h * 0.7, size);
  if (punchy) { ctx.fillStyle = GREEN; ctx.fillRect(0, 0, w * Math.min(1, t / body), h * 0.006); }
  const end = smooth((t - body) / 0.35);
  if (end > 0) {
    ctx.fillStyle = `rgba(8,10,9,${0.93 * end})`;
    ctx.fillRect(0, 0, w, h);
    const lw = Math.min(w, h) * 0.62 * (0.92 + 0.08 * end);
    ctx.globalAlpha = end;
    ctx.drawImage(logo, (w - lw) / 2, h * 0.4, lw, lw * (logo.height / logo.width));
    ctx.font = `700 ${size}px Oswald, sans-serif`;
    ctx.fillStyle = '#fff';
    ctx.fillText(scene.ending.toUpperCase(), w / 2, h * 0.62);
    ctx.globalAlpha = 1;
  }
}

function stopFilm() {
  if (!film.run) return;
  cancelAnimationFrame(film.run.raf);
  film.run.videos.forEach((v) => v.pause());
  film.run.audio?.close();
  if (film.run.recorder?.state === 'recording') { film.run.cancelled = true; film.run.recorder.stop(); }
  film.run = null;
}

async function play(canvas, record, status) {
  stopFilm();
  const chosen = film.picks.map(item).filter(Boolean);
  if (!chosen.length) throw new Error('Pick at least one photo or clip first');
  status.textContent = 'Getting your shots ready…';
  const [, w, h] = SHAPES[film.shape];
  canvas.width = w;
  canvas.height = h;
  await document.fonts.load('700 80px Oswald');
  const logo = await picture('/logo-light.png');
  const audio = new AudioContext();
  const run = { audio, raf: 0, videos: [] };
  film.run = run;
  const load = async (blob) => (blob ? audio.decodeAudioData(await blob.arrayBuffer()) : null);
  const [voice, music] = await Promise.all([load(film.voice), load(film.music)]);
  const body = voice ? voice.duration + 0.5 : film.length;
  const punchy = film.style === 'punchy';
  const times = beats(music, body);
  const every = punchy ? 2 : 6;
  const cuts = [0, ...times.filter((t, n) => n % every === 0 && t > 0.6 && t < body - 0.5), body];
  const slots = cuts.slice(1).map((end, n) => ({ start: cuts[n], end, pick: chosen[n % chosen.length] }));
  const photos = new Map();
  const shots = await Promise.all(slots.map(async (slot, index) => {
    const { pick } = slot;
    if (!pick.file) {
      if (!photos.has(pick.id)) photos.set(pick.id, picture(local(pick.url)).then((i) => prepare(i, w, h)));
      return { ...slot, index, node: await photos.get(pick.id) };
    }
    // Each shot takes a different moment of the clip.
    const video = Object.assign(document.createElement('video'), { muted: !film.clipSound, playsInline: true, preload: 'auto', src: pick.url });
    run.videos.push(video);
    await once(video, 'loadeddata');
    const mine = slots.filter((s) => s.pick === pick);
    const room = Math.max(0, video.duration - (slot.end - slot.start) - 0.2);
    video.currentTime = room * ((mine.indexOf(slot) + 0.5) / mine.length);
    await once(video, 'seeked');
    return { ...slot, index, node: video, video };
  }));
  const spoken = timing(film.script, voice, punchy ? 1.8 : 2.5, body);
  const groups = [];
  for (let i = 0; i < spoken.length; i += 3) groups.push(spoken.slice(i, i + 3));
  const small = Object.assign(document.createElement('canvas'), { width: Math.round(w / 40), height: Math.round(h / 40) });
  const scene = { w, h, shots, body, logo, punchy, small, whole: film.whole, groups, hook: film.hook, hookEnd: voice ? 1.6 : 1.8, ending: film.ending };
  const total = body + 2;
  const out = audio.createMediaStreamDestination();
  const connect = (node, volume) => {
    const gain = audio.createGain();
    gain.gain.setValueAtTime(volume, audio.currentTime);
    gain.gain.setValueAtTime(volume, audio.currentTime + total - 1);
    gain.gain.linearRampToValueAtTime(0, audio.currentTime + total);
    node.connect(gain);
    gain.connect(out);
    gain.connect(audio.destination);
  };
  const source = (buffer, volume, loop) => {
    if (!buffer) return;
    const node = Object.assign(audio.createBufferSource(), { buffer, loop });
    connect(node, volume);
    node.start(audio.currentTime + 0.1);
  };
  await audio.resume();
  if (film.run !== run) return;
  const clipSound = film.clipSound && run.videos.length > 0;
  if (clipSound) run.videos.forEach((v) => connect(audio.createMediaElementSource(v), voice || music ? 0.25 : 0.9));
  const ctx = canvas.getContext('2d');
  frame(ctx, scene, 0);
  if (record) {
    const type = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    const stream = canvas.captureStream(30);
    if (voice || music || clipSound) stream.addTrack(out.stream.getAudioTracks()[0]);
    const recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 12_000_000 });
    const parts = [];
    recorder.ondataavailable = (e) => parts.push(e.data);
    recorder.onstop = () => {
      if (run.cancelled) return;
      if (film.result) URL.revokeObjectURL(film.result.url);
      film.result = { url: URL.createObjectURL(new Blob(parts, { type })), name: `boost-video.${type.includes('mp4') ? 'mp4' : 'webm'}` };
      render();
      toast('Video ready. Download it below.');
    };
    run.recorder = recorder;
    recorder.start(1000);
  }
  // Music sits under the voice.
  source(music, voice ? 0.18 : 0.85, true);
  source(voice, 1, false);
  const started = audio.currentTime + 0.1;
  let playing = null;
  const step = () => {
    if (film.run !== run) return;
    if (!canvas.isConnected) return stopFilm();
    const t = Math.max(0, audio.currentTime - started);
    const now = shots.find((s) => t >= s.start && t < s.end);
    if (now && now !== playing) { playing?.video?.pause(); playing = now; now.video?.play().catch(() => {}); }
    frame(ctx, scene, Math.min(t, total));
    status.textContent = `${record ? 'Making your video' : 'Preview'}: ${Math.min(t, total).toFixed(0)} of ${total.toFixed(0)} seconds${record ? '. Keep this tab open.' : ''}`;
    if (t < total) { run.raf = requestAnimationFrame(step); return; }
    status.textContent = '';
    if (run.recorder) run.recorder.stop();
    setTimeout(() => { if (film.run === run) stopFilm(); }, 300);
  };
  run.raf = requestAnimationFrame(step);
}

async function talk() {
  if (film.recorder) { film.recorder.stop(); return; }
  stopFilm();
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const recorder = new MediaRecorder(stream);
  const parts = [];
  // The browser's own speech-to-text writes the captions, when the box is empty.
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  let heard = '';
  let ear = null;
  if (Speech && !film.script.trim()) {
    ear = Object.assign(new Speech(), { continuous: true, lang: 'en-US' });
    ear.onresult = (e) => { heard = [...e.results].map((r) => r[0].transcript.trim()).join(' '); };
    try { ear.start(); } catch { ear = null; }
  }
  recorder.ondataavailable = (e) => parts.push(e.data);
  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    film.voice = new Blob(parts, { type: recorder.mimeType });
    film.recorder = null;
    const finish = () => { if (heard && !film.script.trim()) film.script = heard; render(); };
    if (ear) { ear.onend = finish; ear.stop(); setTimeout(finish, 1500); } else finish();
  };
  film.recorder = recorder;
  recorder.start();
  render();
}

export function studioPage(tools) {
  ({ data, el, card, field, btn, muted, link, render, toast, showError } = tools);
  const keys = [...data.media.map((m) => m.id), ...film.clips.map((c) => c.key)];
  film.picks = film.picks.filter((key) => keys.includes(key));
  const [, w, h] = SHAPES[film.shape];
  const canvas = el('canvas', { id: 'stage', width: w, height: h });
  const status = el('p', { className: 'muted', attrs: { role: 'status' } });
  const safely = (task) => task().catch((e) => { stopFilm(); status.textContent = ''; showError(e.message); });
  const input = (key, node = el('input', { type: 'text' })) => { node.value = film[key]; node.oninput = () => { film[key] = node.value; }; return node; };
  const select = (key, options) => {
    const node = el('select', { onchange: () => { stopFilm(); film[key] = key === 'length' ? Number(node.value) : node.value; render(); } }, options.map(([value, textContent]) => el('option', { value, textContent })));
    node.value = String(film[key]);
    return node;
  };
  const check = (key, text) => { const box = el('input', { type: 'checkbox', checked: film[key], onchange: () => { film[key] = box.checked; } }); return el('label', { className: 'check' }, box, ` ${text}`); };
  const clips = el('input', { type: 'file', accept: 'video/*', multiple: true, onchange: () => {
    for (const file of clips.files) {
      const clip = { key: `clip:${crypto.randomUUID()}`, file, name: file.name, url: URL.createObjectURL(file) };
      film.clips.push(clip);
      film.picks.push(clip.key);
    }
    render();
  } });
  const music = el('input', { type: 'file', accept: 'audio/*', onchange: () => { film.music = music.files[0] || null; render(); } });
  const tile = (key, preview, name) => {
    const at = film.picks.indexOf(key);
    return el('button', { type: 'button', className: 'pick', attrs: { 'aria-pressed': String(at >= 0), 'aria-label': name }, onclick: () => { stopFilm(); film.picks = at >= 0 ? film.picks.filter((k) => k !== key) : [...film.picks, key]; render(); } },
      preview, at >= 0 ? el('b', { textContent: at + 1 }) : null);
  };
  return [
    card(el('h2', { textContent: '1. Your footage' }),
      field('Add video clips from this device (real footage looks best)', clips),
      el('div', { className: 'picker' },
        film.clips.map((c) => tile(c.key, el('video', { src: `${c.url}#t=1`, muted: true, playsInline: true, preload: 'metadata' }), c.name)),
        data.media.map((m) => tile(m.id, el('img', { src: local(m.url), alt: '', loading: 'lazy' }), m.description || m.name || 'Photo'))),
      muted('Tap in the order you want. Clips stay on this device and are not uploaded.')),
    card(el('h2', { textContent: '2. Style and words' }),
      field('Edit style', select('style', [['punchy', 'Punchy: fast cuts on the beat'], ['cinematic', 'Cinematic: slow and wide']])),
      field('Shape', select('shape', Object.entries(SHAPES).map(([id, [name]]) => [id, name]))),
      field('Length (your voice sets it, if you record)', select('length', [['8', '8 seconds'], ['15', '15 seconds'], ['30', '30 seconds']])),
      field('Hook: the first words people see', input('hook')),
      field('What you say (shown word by word)', input('script', el('textarea', {}))),
      field('Closing line', input('ending')),
      check('whole', 'Show the whole frame on a soft background'), check('clipSound', 'Keep the sound from my clips')),
    card(el('h2', { textContent: '3. Voice and music' }),
      muted('Talk the way you would tell a friend. Where your browser supports it, your words are typed into the box above by the browser’s speech service. Check them.'),
      el('div', { className: 'row' }, btn(film.recorder ? 'Stop recording' : film.voice ? 'Record again' : 'Record my voice', () => safely(talk)),
        film.voice ? btn('Remove voice', () => { film.voice = null; render(); }, 'btn alt') : null),
      film.voice ? el('audio', { controls: true, src: URL.createObjectURL(film.voice) }) : null,
      field('Music file (only music you are allowed to use). Cuts follow its beat.', music),
      film.music ? muted(`Music: ${film.music.name}`) : null),
    card(el('h2', { textContent: '4. Watch and download' }),
      el('div', { className: 'row' }, btn('Preview', () => safely(() => play(canvas, false, status)), 'btn alt'), btn('Make video', () => safely(() => play(canvas, true, status))), btn('Stop', () => { stopFilm(); status.textContent = ''; }, 'btn alt')),
      status, el('div', { className: 'stage' }, canvas),
      film.result ? el('a', { className: 'btn', textContent: 'Download video', href: film.result.url, download: film.result.name }) : null),
  ];
}
