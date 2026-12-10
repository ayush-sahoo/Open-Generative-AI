// Server-side "Director" pipeline: prompt -> shot list -> keyframes -> clips -> stitched, captioned MP4.
// Calls the MuAPI REST API directly (same endpoints the studio uses) and ffmpeg for assembly.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const BASE = 'https://api.muapi.ai/api/v1';
const OK = new Set(['completed', 'succeeded', 'success']);
const BAD = new Set(['failed', 'error', 'cancelled', 'canceled']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export const DEFAULTS = {
  imageModel: 'nano-banana-pro',
  videoModel: 'seedance-v2.0-i2v',
  aspect: '9:16',
  shots: 3,
  shotSeconds: 10,
};

// Beat templates: framing / movement / lighting per story position.
const BEATS = [
  { label: 'establishing', frame: 'wide establishing shot', move: 'slow crane-up with handheld drift', intent: 'tense' },
  { label: 'chase', frame: 'low-angle tracking shot', move: 'fast handheld tracking, whip pans', intent: 'tense' },
  { label: 'climax', frame: 'dynamic orbit shot', move: 'orbit around the subject, dolly in', intent: 'epic' },
  { label: 'aftermath', frame: 'slow pull-out wide shot', move: 'slow dolly out', intent: 'reveal' },
];

/** Turn a brief into N shot descriptions (no LLM needed; deterministic). */
export function buildShots({ brief, style = '', sound = '', count = DEFAULTS.shots }) {
  const n = Math.max(1, Math.min(6, Number(count) || DEFAULTS.shots));
  return Array.from({ length: n }, (_, i) => {
    const b = BEATS[Math.min(i, BEATS.length - 1)];
    const base = `${b.frame} of: ${brief}. Beat ${i + 1} of ${n} (${b.label}).`;
    const look = style ? ` Look: ${style}.` : '';
    return {
      index: i + 1,
      intent: b.intent,
      imagePrompt: `${base}${look} Cinematic still, anamorphic lens, shallow depth of field, consistent character and palette across shots.`,
      videoPrompt: `@image1 ${b.move}. ${brief}.${look}${sound ? ` SOUND: ${sound}.` : ''}`,
    };
  });
}

const srtTime = (s) => {
  const ms = Math.round((s % 1) * 1000);
  const t = Math.floor(s);
  const p = (x, w = 2) => String(x).padStart(w, '0');
  return `${p(Math.floor(t / 3600))}:${p(Math.floor((t % 3600) / 60))}:${p(t % 60)},${p(ms, 3)}`;
};

/** One caption line per shot, spread across each shot's duration. */
export function buildSrt(lines, shotSeconds) {
  return lines
    .map((text, i) => ({ text: String(text || '').trim(), i }))
    .filter((c) => c.text)
    .map((c, n) => `${n + 1}\n${srtTime(c.i * shotSeconds + 0.3)} --> ${srtTime((c.i + 1) * shotSeconds - 0.3)}\n${c.text}\n`)
    .join('\n');
}

async function api(key, method, url, body) {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'x-api-key': key },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const t = (await res.text()).slice(0, 200);
    if (res.status === 401 || res.status === 403) throw new Error('Invalid or missing MuAPI key.');
    if (res.status === 402) throw new Error('Insufficient MuAPI credits.');
    throw new Error(`MuAPI ${res.status}: ${t}`);
  }
  return res.json();
}

async function generate(key, endpoint, payload, { maxAttempts = 450, interval = 2000 } = {}) {
  const sub = await api(key, 'POST', `${BASE}/${endpoint}`, payload);
  const id = sub.request_id || sub.id;
  if (!id) throw new Error(`No request_id from ${endpoint}`);
  for (let i = 0; i < maxAttempts; i++) {
    await sleep(interval);
    let r;
    try { r = await api(key, 'GET', `${BASE}/predictions/${id}/result`); } catch (e) { if (/Invalid|credits/.test(e.message)) throw e; continue; }
    const s = String(r.status || '').toLowerCase();
    if (OK.has(s)) return r.outputs?.[0] || r.url || r.output?.url;
    if (BAD.has(s)) throw new Error(`Generation failed: ${r.error?.message || r.error || r.message || 'unknown'}`);
  }
  throw new Error(`Timed out waiting for ${endpoint} (${id})`);
}

async function download(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed ${res.status}`);
  await writeFile(file, Buffer.from(await res.arrayBuffer()));
}

function ffmpeg(args, cwd) {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', ['-y', '-loglevel', 'error', ...args], { cwd });
    let err = '';
    p.stderr.on('data', (d) => (err += d));
    p.on('error', (e) => reject(new Error(`ffmpeg not available: ${e.message}`)));
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`ffmpeg failed: ${err.slice(-300)}`))));
  });
}

/**
 * Run the full pipeline. `log(msg)` receives progress lines; `job.dir` is the work dir.
 * Shots run sequentially per stage but clips are generated in parallel.
 */
export async function runPipeline({ key, dir, brief, style, sound, captions = [], opts = {}, log = () => {} }) {
  const o = { ...DEFAULTS, ...opts };
  await mkdir(dir, { recursive: true });
  const shots = buildShots({ brief, style, sound, count: o.shots });
  log(`Planned ${shots.length} shots`);

  log('Generating keyframes…');
  const images = await Promise.all(shots.map(async (s) => {
    const url = await generate(key, o.imageModel, { prompt: s.imagePrompt, aspect_ratio: o.aspect });
    log(`Keyframe ${s.index} ready`);
    return url;
  }));

  log('Animating clips (this takes a few minutes)…');
  const clips = await Promise.all(shots.map(async (s, i) => {
    const url = await generate(key, o.videoModel, {
      prompt: s.videoPrompt, images_list: [images[i]], aspect_ratio: o.aspect, duration: o.shotSeconds,
    });
    const file = path.join(dir, `clip${s.index}.mp4`);
    await download(url, file);
    log(`Clip ${s.index} ready`);
    return file;
  }));

  log('Stitching…');
  await writeFile(path.join(dir, 'list.txt'), clips.map((c) => `file '${path.basename(c)}'`).join('\n'));
  const srt = buildSrt(captions, o.shotSeconds);
  if (srt) {
    await writeFile(path.join(dir, 'captions.srt'), srt);
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-vf',
      "subtitles=captions.srt:force_style='Fontsize=26,Bold=1,Outline=2,Alignment=2,MarginV=60'",
      '-c:a', 'aac', '-pix_fmt', 'yuv420p', 'final.mp4'], dir);
  } else {
    await ffmpeg(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c:a', 'aac', '-pix_fmt', 'yuv420p', 'final.mp4'], dir);
  }
  log('Done');
  return path.join(dir, 'final.mp4');
}
