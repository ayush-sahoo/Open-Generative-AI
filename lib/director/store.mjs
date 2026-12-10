// Tiny file-backed store for invite codes, credits and job history.
// Single-process only: every operation is synchronous, so it is atomic within one Node process.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const dataDir = () => process.env.DIRECTOR_DATA_DIR || path.join(process.cwd(), '.director-data');
const dbFile = () => path.join(dataDir(), 'db.json');

const hash = (code) => createHash('sha256').update(String(code).trim().toUpperCase()).digest('hex');

function load() {
  if (!existsSync(dbFile())) return { invites: [], jobs: {} };
  return JSON.parse(readFileSync(dbFile(), 'utf8'));
}

function save(db) {
  mkdirSync(dataDir(), { recursive: true });
  const tmp = `${dbFile()}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(db));
  renameSync(tmp, dbFile());
}

function mutate(fn) {
  const db = load();
  const out = fn(db);
  save(db);
  return out;
}

/** Create an invite. The plaintext code is returned once and only its hash is stored. */
export function createInvite({ label = '', credits = 0 }) {
  const code = `DIR-${randomBytes(6).toString('hex').toUpperCase()}`;
  const id = randomUUID();
  mutate((db) => db.invites.push({ id, hash: hash(code), label: String(label).slice(0, 80), credits: Math.max(0, Number(credits) | 0), used: 0, revoked: false, createdAt: new Date().toISOString() }));
  return { id, code };
}

const publicInvite = ({ hash: _h, ...rest }) => rest;

export const listInvites = () => load().invites.map(publicInvite);

export function updateInvite(id, { addCredits = 0, revoked }) {
  return mutate((db) => {
    const inv = db.invites.find((i) => i.id === id);
    if (!inv) return null;
    inv.credits = Math.max(0, inv.credits + (Number(addCredits) | 0));
    if (typeof revoked === 'boolean') inv.revoked = revoked;
    return publicInvite(inv);
  });
}

/** Look up an active invite by its plaintext code. */
export function authInvite(code) {
  if (!code) return null;
  const h = hash(code);
  const inv = load().invites.find((i) => i.hash === h && !i.revoked);
  return inv ? publicInvite(inv) : null;
}

export function reserveCredits(id, n) {
  return mutate((db) => {
    const inv = db.invites.find((i) => i.id === id);
    if (!inv || inv.revoked || inv.credits < n) return false;
    inv.credits -= n;
    inv.used += n;
    return true;
  });
}

export function refundCredits(id, n) {
  mutate((db) => {
    const inv = db.invites.find((i) => i.id === id);
    if (inv) { inv.credits += n; inv.used = Math.max(0, inv.used - n); }
  });
}

/** Atomically debit credits and persist the job as `running`. Returns false if the invite can't afford it. */
export function startJob(inviteId, cost, job) {
  return mutate((db) => {
    const inv = db.invites.find((i) => i.id === inviteId);
    if (!inv || inv.revoked || inv.credits < cost) return false;
    inv.credits -= cost;
    inv.used += cost;
    db.jobs[job.id] = { ...job, inviteId, cost, status: 'running' };
    return true;
  });
}

/** Persist the final job state. A failed job is refunded exactly once (only if it was still `running` in the store). */
export function finishJob(job) {
  mutate((db) => {
    const prev = db.jobs[job.id];
    db.jobs[job.id] = job;
    if (job.status === 'failed' && prev?.status === 'running') {
      const inv = db.invites.find((i) => i.id === job.inviteId);
      if (inv) { inv.credits += job.cost; inv.used = Math.max(0, inv.used - job.cost); }
    }
  });
}

export const saveJob = (job) => mutate((db) => { db.jobs[job.id] = job; });
export const getJob = (id) => load().jobs[id] || null;
export const listJobs = (inviteId) =>
  Object.values(load().jobs).filter((j) => j.inviteId === inviteId).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));

/** On startup: jobs that were running when the process died are failed and refunded. */
export function recoverInterrupted() {
  const db = load();
  let changed = false;
  for (const j of Object.values(db.jobs)) {
    if (j.status !== 'running') continue;
    j.status = 'failed';
    j.error = 'Interrupted by a server restart; credits refunded.';
    const inv = db.invites.find((i) => i.id === j.inviteId);
    if (inv) { inv.credits += j.cost; inv.used = Math.max(0, inv.used - j.cost); }
    changed = true;
  }
  if (changed) save(db);
}
