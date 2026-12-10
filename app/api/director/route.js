import { createReadStream, existsSync, statSync } from 'node:fs';
import { Readable } from 'node:stream';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { runPipeline } from '../../../lib/director/pipeline.mjs';
import { authInvite, startJob, finishJob, getJob, listJobs, recoverInterrupted, dataDir } from '../../../lib/director/store.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_CONCURRENT = Number(process.env.DIRECTOR_MAX_CONCURRENT) || 2;
const live = globalThis.__directorLive || (globalThis.__directorLive = new Map()); // running jobs (in-memory logs)
if (!globalThis.__directorRecovered) { globalThis.__directorRecovered = true; recoverInterrupted(); }

const err = (msg, status) => Response.json({ error: msg }, { status });
const invite = (req) => authInvite(req.headers.get('x-invite-code'));
const view = (j) => ({ id: j.id, status: j.status, brief: j.brief, cost: j.cost, createdAt: j.createdAt, logs: j.logs, error: j.error });

export async function POST(req) {
  const inv = invite(req);
  if (!inv) return err('Invalid or revoked invite code.', 401);
  const key = process.env.MUAPI_API_KEY;
  if (!key) return err('Server is missing MUAPI_API_KEY.', 500);

  const body = await req.json().catch(() => ({}));
  const brief = String(body.brief || '').trim();
  if (!brief || brief.length > 1000) return err('brief required (max 1000 chars)', 400);

  const running = [...live.values()];
  if (running.some((j) => j.inviteId === inv.id)) return err('You already have a video generating. Wait for it to finish.', 429);
  if (running.length >= MAX_CONCURRENT) return err('The studio is busy. Try again in a few minutes.', 429);

  // Normalize once; the same integer drives billing, planning and the caption limit.
  const shots = Math.min(6, Math.max(1, Math.trunc(Number(body.shots)) || 3));
  const job = { id: randomUUID(), brief, createdAt: new Date().toISOString(), logs: [], file: null, error: null };
  // Debit credits and persist the running job in one write, so a crash can always be reconciled.
  if (!startJob(inv.id, shots, job)) return err(`Not enough credits: this video needs ${shots} (1 per clip), you have ${inv.credits}.`, 402);
  Object.assign(job, { inviteId: inv.id, cost: shots, status: 'running' });
  live.set(job.id, job);

  (async () => {
    try {
      job.file = await runPipeline({
        key,
        llmKey: process.env.ANTHROPIC_API_KEY,
        dir: path.join(dataDir(), 'videos', job.id),
        brief,
        style: String(body.style || '').slice(0, 300),
        sound: String(body.sound || '').slice(0, 300),
        captions: Array.isArray(body.captions) ? body.captions.slice(0, shots).map((c) => String(c).slice(0, 200)) : [],
        opts: { shots, aspect: ['9:16', '16:9'].includes(body.aspect) ? body.aspect : '9:16' },
        log: (m) => job.logs.push(m),
      });
      job.status = 'done';
    } catch (e) {
      job.error = e.message;
      job.status = 'failed';
      job.logs.push(`ERROR: ${e.message}`);
    }
    try {
      finishJob(job); // persists the result and refunds failures exactly once
    } catch (e) {
      console.error('[director] failed to persist job', job.id, e); // restart recovery will refund it
    } finally {
      live.delete(job.id); // always free the slot
    }
  })();

  return Response.json({ id: job.id });
}

export async function GET(req) {
  const inv = invite(req);
  if (!inv) return err('Invalid or revoked invite code.', 401);
  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');

  if (!id) return Response.json({ credits: inv.credits, label: inv.label, jobs: [...listJobs(inv.id), ...[...live.values()].filter((j) => j.inviteId === inv.id)].map(view) });

  const job = live.get(id) || getJob(id);
  if (!job || job.inviteId !== inv.id) return err('Not found', 404); // other users' jobs look nonexistent

  if (searchParams.get('download') === '1') {
    if (job.status !== 'done' || !job.file || !existsSync(job.file)) return err('Not ready', 409);
    return new Response(Readable.toWeb(createReadStream(job.file)), { headers: { 'Content-Type': 'video/mp4', 'Content-Length': String(statSync(job.file).size) } });
  }
  return Response.json({ ...view(job), credits: inv.credits });
}
