import { createReadStream, existsSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { runPipeline } from '../../../lib/director/pipeline.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ROOT = process.env.DIRECTOR_DIR || path.join(os.tmpdir(), 'director-jobs');
// In-memory job table (single-process self-hosted use).
const jobs = globalThis.__directorJobs || (globalThis.__directorJobs = new Map());

function authorized(req) {
  const token = process.env.DIRECTOR_TOKEN;
  if (!token) return true; // no token configured: local use only
  return req.headers.get('x-director-token') === token;
}

export async function POST(req) {
  if (!authorized(req)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const key = process.env.MUAPI_API_KEY;
  if (!key) return Response.json({ error: 'Set MUAPI_API_KEY on the server.' }, { status: 500 });

  const body = await req.json().catch(() => ({}));
  const brief = String(body.brief || '').trim();
  if (!brief || brief.length > 1000) return Response.json({ error: 'brief required (max 1000 chars)' }, { status: 400 });

  const id = randomUUID();
  const job = { id, status: 'running', logs: [], file: null, error: null };
  jobs.set(id, job);

  const shots = Math.min(6, Math.max(1, Number(body.shots) || 3));
  runPipeline({
    key,
    llmKey: process.env.ANTHROPIC_API_KEY,
    dir: path.join(ROOT, id),
    brief,
    style: String(body.style || '').slice(0, 300),
    sound: String(body.sound || '').slice(0, 300),
    captions: Array.isArray(body.captions) ? body.captions.slice(0, shots).map(String) : [],
    opts: { shots, aspect: ['9:16', '16:9', '1:1'].includes(body.aspect) ? body.aspect : '9:16' },
    log: (m) => job.logs.push(m),
  })
    .then((file) => { job.file = file; job.status = 'done'; })
    .catch((e) => { job.error = e.message; job.status = 'failed'; job.logs.push(`ERROR: ${e.message}`); });

  return Response.json({ id });
}

export async function GET(req) {
  if (!authorized(req)) return Response.json({ error: 'Unauthorized' }, { status: 401 });
  const { searchParams } = new URL(req.url);
  const job = jobs.get(searchParams.get('id') || '');
  if (!job) return Response.json({ error: 'Not found' }, { status: 404 });

  if (searchParams.get('download') === '1') {
    if (job.status !== 'done' || !job.file || !existsSync(job.file)) return Response.json({ error: 'Not ready' }, { status: 409 });
    const size = statSync(job.file).size;
    return new Response(Readable.toWeb(createReadStream(job.file)), {
      headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(size) },
    });
  }
  return Response.json({ id: job.id, status: job.status, logs: job.logs, error: job.error });
}
