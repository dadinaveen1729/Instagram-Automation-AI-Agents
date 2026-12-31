// Video studio: real photos, the person's own voice, titles and music, made into a video in the browser.
let data, el, card, field, btn, muted, link, render, toast, showError;
const SHAPES = { reel: ['Reel / Story / TikTok (9:16)', 1080, 1920], square: ['Square post (1:1)', 1080, 1080], wide: ['YouTube (16:9)', 1920, 1080] };
const film = { shape: 'reel', title: 'Get outside', ending: 'boostoxygen.com', picks: [], lines: {}, voice: null, music: null, recorder: null, run: null, result: null };
const FADE = 0.8;
const smooth = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
const picture = (src) => new Promise((done, fail) => { const i = new Image(); i.onload = () => done(i); i.onerror = () => fail(new Error('A photo did not load')); i.src = src; });
// The same address as this page, so the browser allows the frames to be recorded.
const local = (url) => new URL(url, location.href).pathname;

function wrap(ctx, text, width) {
  const lines = [''];
  for (const word of text.split(/\s+/)) {
    const next = `${lines.at(-1)} ${word}`.trim();
    if (ctx.measureText(next).width > width && lines.at(-1)) lines.push(word);
    else lines[lines.length - 1] = next;
  }
  return lines;
}

function words(ctx, text, w, y, size, alpha) {
  if (!text || alpha <= 0) return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.font = `700 ${size}px Oswald, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.shadowColor = 'rgba(0,0,0,.75)';
  ctx.shadowBlur = size / 3;
  wrap(ctx, text.toUpperCase(), w * 0.84).forEach((line, n) => ctx.fillText(line, w / 2, y + n * size * 1.2 + (1 - alpha) * size * 0.6));
  ctx.restore();
}

// Each photo is colour graded and sized once, so drawing a frame stays quick.
function prepare(image, w, h) {
  const scale = Math.min(1, (Math.max(w / image.width, h / image.height) * 1.18));
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(image.width * scale), height: Math.round(image.height * scale) });
  const ctx = canvas.getContext('2d');
  ctx.filter = 'contrast(1.06) saturate(1.12)';
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// One photo with a slow camera move. The direction changes from shot to shot.
function shot(ctx, image, w, h, progress, index, alpha) {
  const zoom = index % 2 ? 1.16 - 0.14 * progress : 1.02 + 0.14 * progress;
  const scale = Math.max(w / image.width, h / image.height) * zoom;
  const dw = image.width * scale;
  const dh = image.height * scale;
  const side = [0.3, 0.7, 0.5, 0.6][index % 4] + (index % 2 ? -0.2 : 0.2) * (progress - 0.5);
  ctx.globalAlpha = alpha;
  ctx.drawImage(image, (w - dw) * side, (h - dh) / 2, dw, dh);
  ctx.globalAlpha = 1;
}

function frame(ctx, scene, t) {
  const { w, h, images, each, logo } = scene;
  const body = images.length * each;
  const index = Math.min(images.length - 1, Math.floor(t / each));
  const into = t - index * each;
  shot(ctx, images[index], w, h, into / (each + FADE), index, 1);
  if (into > each - FADE && images[index + 1]) shot(ctx, images[index + 1], w, h, 0, index + 1, smooth((into - (each - FADE)) / FADE));
  const shade = ctx.createLinearGradient(0, 0, 0, h);
  shade.addColorStop(0, 'rgba(0,0,0,.45)');
  shade.addColorStop(0.35, 'rgba(0,0,0,0)');
  shade.addColorStop(0.62, 'rgba(0,0,0,0)');
  shade.addColorStop(1, 'rgba(0,0,0,.7)');
  ctx.fillStyle = shade;
  ctx.fillRect(0, 0, w, h);
  const size = Math.round(Math.min(w, h) * 0.072);
  if (t < each) words(ctx, scene.title, w, h * 0.14, size * 1.35, smooth(t / 0.6) * smooth((each - t) / 0.5));
  if (t < body) words(ctx, scene.lines[index], w, h * 0.74, size, smooth((into - 0.25) / 0.5) * smooth((each - into) / 0.35));
  const end = smooth((t - body + FADE) / FADE);
  if (end > 0) {
    ctx.fillStyle = `rgba(8,10,9,${0.92 * end})`;
    ctx.fillRect(0, 0, w, h);
    const lw = Math.min(w, h) * 0.6;
    ctx.globalAlpha = end;
    ctx.drawImage(logo, (w - lw) / 2, h * 0.38, lw, lw * (logo.height / logo.width));
    ctx.globalAlpha = 1;
    words(ctx, scene.ending, w, h * 0.62, size, end);
  }
  // Fade up from black at the start.
  if (t < 0.5) { ctx.fillStyle = `rgba(0,0,0,${1 - t / 0.5})`; ctx.fillRect(0, 0, w, h); }
}

function stopFilm() {
  if (!film.run) return;
  cancelAnimationFrame(film.run.raf);
  film.run.audio?.close();
  if (film.run.recorder?.state === 'recording') { film.run.cancelled = true; film.run.recorder.stop(); }
  film.run = null;
}

async function play(canvas, record, status) {
  stopFilm();
  if (!film.picks.length) throw new Error('Pick at least one photo first');
  const [, w, h] = SHAPES[film.shape];
  canvas.width = w;
  canvas.height = h;
  const chosen = film.picks.map((id) => data.media.find((m) => m.id === id)).filter(Boolean);
  await document.fonts.load('700 80px Oswald');
  const images = (await Promise.all(chosen.map((m) => picture(local(m.url))))).map((image) => prepare(image, w, h));
  const logo = await picture('/logo-light.png');
  const audio = new AudioContext();
  const load = async (blob) => (blob ? audio.decodeAudioData(await blob.arrayBuffer()) : null);
  const [voice, music] = await Promise.all([load(film.voice), load(film.music)]);
  // With a voice-over, the shots are timed to fit it.
  const each = voice ? Math.max(2.2, (voice.duration + 0.6) / images.length) : 3.2;
  const total = images.length * each + 2.6;
  const scene = { w, h, images, logo, each, title: film.title, ending: film.ending, lines: chosen.map((m) => film.lines[m.id] || '') };
  const out = audio.createMediaStreamDestination();
  const source = (buffer, volume, loop) => {
    if (!buffer) return;
    const node = audio.createBufferSource();
    const gain = audio.createGain();
    Object.assign(node, { buffer, loop });
    gain.gain.setValueAtTime(volume, audio.currentTime);
    gain.gain.setValueAtTime(volume, audio.currentTime + total - 1.5);
    gain.gain.linearRampToValueAtTime(0, audio.currentTime + total);
    node.connect(gain);
    gain.connect(out);
    gain.connect(audio.destination);
    node.start(audio.currentTime + 0.1);
  };
  await audio.resume();
  const run = { audio, raf: 0 };
  film.run = run;
  const ctx = canvas.getContext('2d');
  frame(ctx, scene, 0);
  if (record) {
    const type = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
    const stream = canvas.captureStream(30);
    if (voice || music) stream.addTrack(out.stream.getAudioTracks()[0]);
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
  source(music, voice ? 0.18 : 0.8, true);
  source(voice, 1, false);
  const started = audio.currentTime + 0.1;
  const step = () => {
    if (film.run !== run) return;
    if (!canvas.isConnected) return stopFilm();
    const t = Math.max(0, audio.currentTime - started);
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
  recorder.ondataavailable = (e) => parts.push(e.data);
  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    film.voice = new Blob(parts, { type: recorder.mimeType });
    film.recorder = null;
    render();
  };
  film.recorder = recorder;
  recorder.start();
  render();
}

export function studioPage(tools) {
  ({ data, el, card, field, btn, muted, link, render, toast, showError } = tools);
  if (!data.media.length) return [card(muted('Add photos first, then come back to make a video.'), link('Open photo library', 'library', 'btn'))];
  film.picks = film.picks.filter((id) => data.media.some((m) => m.id === id));
  const [, w, h] = SHAPES[film.shape];
  const canvas = el('canvas', { id: 'stage', width: w, height: h });
  const status = el('p', { className: 'muted', attrs: { role: 'status' } });
  const safely = (task) => task().catch((e) => { stopFilm(); showError(e.message); });
  const input = (key) => { const i = el('input', { type: 'text', value: film[key], oninput: () => { film[key] = i.value; } }); return i; };
  const shape = el('select', { onchange: () => { stopFilm(); film.shape = shape.value; render(); } }, Object.entries(SHAPES).map(([id, [name]]) => el('option', { value: id, textContent: name })));
  shape.value = film.shape;
  const music = el('input', { type: 'file', accept: 'audio/*', onchange: () => { film.music = music.files[0] || null; render(); } });
  return [
    card(el('h2', { textContent: '1. Pick photos, in order' }),
      el('div', { className: 'picker' }, data.media.map((m) => {
        const at = film.picks.indexOf(m.id);
        return el('button', { type: 'button', className: 'pick', attrs: { 'aria-pressed': String(at >= 0), 'aria-label': m.description || m.name || 'Photo' }, onclick: () => { stopFilm(); film.picks = at >= 0 ? film.picks.filter((id) => id !== m.id) : [...film.picks, m.id]; render(); } },
          el('img', { src: local(m.url), alt: '', loading: 'lazy' }), at >= 0 ? el('b', { textContent: at + 1 }) : null);
      }))),
    card(el('h2', { textContent: '2. Words on screen' }),
      field('Shape', shape), field('Opening title', input('title')),
      film.picks.map((id, n) => { const line = el('input', { type: 'text', value: film.lines[id] || '', placeholder: 'What you say or show here', oninput: () => { film.lines[id] = line.value; } }); return field(`Caption for photo ${n + 1}`, line); }),
      field('Closing line', input('ending'))),
    card(el('h2', { textContent: '3. Your voice and music' }),
      muted('Read your captions aloud the way you would tell a friend. The photos are timed to your voice.'),
      el('div', { className: 'row' }, btn(film.recorder ? 'Stop recording' : film.voice ? 'Record again' : 'Record my voice', () => safely(talk)),
        film.voice ? btn('Remove voice', () => { film.voice = null; render(); }, 'btn alt') : null),
      film.voice ? el('audio', { controls: true, src: URL.createObjectURL(film.voice) }) : null,
      field('Music file (only music you are allowed to use)', music),
      film.music ? muted(`Music: ${film.music.name}`) : null),
    card(el('h2', { textContent: '4. Watch and download' }),
      el('div', { className: 'row' }, btn('Preview', () => safely(() => play(canvas, false, status)), 'btn alt'), btn('Make video', () => safely(() => play(canvas, true, status))), btn('Stop', () => { stopFilm(); status.textContent = ''; }, 'btn alt')),
      status, el('div', { className: 'stage' }, canvas),
      film.result ? el('a', { className: 'btn', textContent: 'Download video', href: film.result.url, download: film.result.name }) : null),
  ];
}
