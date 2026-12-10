import test from 'node:test';
import assert from 'node:assert/strict';
import { buildShots, buildSrt } from '../lib/director/pipeline.mjs';

test('buildShots clamps count and embeds brief, style and sound', () => {
  const s = buildShots({ brief: 'rain chase', style: 'neon', sound: 'synth', count: 99 });
  assert.equal(s.length, 6);
  assert.match(s[0].imagePrompt, /rain chase/);
  assert.match(s[0].videoPrompt, /^@image1 /);
  assert.match(s[0].videoPrompt, /SOUND: synth/);
  assert.equal(buildShots({ brief: 'x', count: 0 }).length, 3);
});

test('buildSrt spaces captions per shot and skips blanks', () => {
  const srt = buildSrt(['Hello', '', 'Bye'], 10);
  assert.match(srt, /^1\n00:00:00,300 --> 00:00:09,700\nHello/);
  assert.match(srt, /2\n00:00:20,300 --> 00:00:29,700\nBye/);
  assert.equal(buildSrt([], 10), '');
});

import { planShotsLLM } from '../lib/director/pipeline.mjs';

const fakeLLM = (text, ok = true) => async () => new Response(ok ? JSON.stringify({ content: [{ type: 'text', text }] }) : 'boom', { status: ok ? 200 : 500 });
const shot = (i) => ({ intent: 'tense', imagePrompt: `img${i}`, videoPrompt: `dolly in ${i}. SOUND: synth`, caption: `cap${i}` });

test('planShotsLLM parses JSON (even inside prose) and enforces @image1', async () => {
  const text = `Here you go:\n${JSON.stringify([shot(1), shot(2)])}`;
  const s = await planShotsLLM({ apiKey: 'k', brief: 'b', count: 2, fetchImpl: fakeLLM(text) });
  assert.equal(s.length, 2);
  assert.equal(s[0].videoPrompt, '@image1 dolly in 1. SOUND: synth');
  assert.equal(s[1].caption, 'cap2');
});

test('planShotsLLM rejects wrong count, bad JSON, and HTTP errors', async () => {
  await assert.rejects(planShotsLLM({ apiKey: 'k', brief: 'b', count: 3, fetchImpl: fakeLLM(JSON.stringify([shot(1)])) }), /expected 3/);
  await assert.rejects(planShotsLLM({ apiKey: 'k', brief: 'b', count: 1, fetchImpl: fakeLLM('no json') }), /no JSON/);
  await assert.rejects(planShotsLLM({ apiKey: 'k', brief: 'b', count: 1, fetchImpl: fakeLLM('', false) }), /Anthropic 500/);
});

import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

test('store: invites, credits, ownership, recovery', async () => {
  process.env.DIRECTOR_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dir-'));
  const s = await import('../lib/director/store.mjs?t=' + Date.now());

  const { id, code } = s.createInvite({ label: 'Priya', credits: 5 });
  assert.match(code, /^DIR-[0-9A-F]{12}$/);
  assert.equal(JSON.stringify(s.listInvites()).includes(code), false, 'plaintext code must not be stored');
  assert.equal(s.authInvite(code.toLowerCase()).id, id);
  assert.equal(s.authInvite('DIR-WRONG'), null);

  assert.equal(s.reserveCredits(id, 3), true);
  assert.equal(s.reserveCredits(id, 3), false); // only 2 left
  s.refundCredits(id, 3);
  assert.equal(s.authInvite(code).credits, 5);

  s.updateInvite(id, { addCredits: 2 });
  assert.equal(s.authInvite(code).credits, 7);
  s.updateInvite(id, { revoked: true });
  assert.equal(s.authInvite(code), null);
  assert.equal(s.reserveCredits(id, 1), false);
  s.updateInvite(id, { revoked: false });

  // ownership + restart recovery
  s.reserveCredits(id, 2);
  s.saveJob({ id: 'j1', inviteId: id, status: 'running', cost: 2, createdAt: '2026-01-01', logs: [] });
  s.saveJob({ id: 'j2', inviteId: 'someone-else', status: 'done', cost: 1, createdAt: '2026-01-02', logs: [] });
  assert.deepEqual(s.listJobs(id).map((j) => j.id), ['j1']);
  s.recoverInterrupted();
  assert.equal(s.getJob('j1').status, 'failed');
  assert.equal(s.authInvite(code).credits, 7); // refunded
});

import { runPipeline } from '../lib/director/pipeline.mjs';

test('fractional shot counts are truncated consistently', () => {
  assert.equal(buildShots({ brief: 'x', count: 2.5 }).length, 2);
});

test('store: startJob debits atomically; finishJob refunds a failure exactly once', async () => {
  process.env.DIRECTOR_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'dir-'));
  const s = await import('../lib/director/store.mjs?t=' + Date.now() + 'b');
  const { id, code } = s.createInvite({ label: 'T', credits: 3 });

  assert.equal(s.startJob(id, 4, { id: 'big', createdAt: 'x', logs: [] }), false); // can't afford
  assert.equal(s.getJob('big'), null);
  assert.equal(s.startJob(id, 3, { id: 'j', createdAt: 'x', logs: [] }), true);
  assert.equal(s.authInvite(code).credits, 0);
  assert.equal(s.getJob('j').status, 'running'); // persisted before the pipeline starts

  s.recoverInterrupted(); // simulated crash + restart: refunded once
  assert.equal(s.authInvite(code).credits, 3);
  s.finishJob({ ...s.getJob('j'), status: 'failed' }); // late finish after recovery must NOT refund again
  assert.equal(s.authInvite(code).credits, 3);

  assert.equal(s.startJob(id, 2, { id: 'k', createdAt: 'x', logs: [] }), true);
  s.finishJob({ ...s.getJob('k'), status: 'failed' });
  assert.equal(s.authInvite(code).credits, 3); // refunded
  s.startJob(id, 2, { id: 'm', createdAt: 'x', logs: [] });
  s.finishJob({ ...s.getJob('m'), status: 'done' });
  assert.equal(s.authInvite(code).credits, 1); // success keeps the charge
});

test('pipeline waits for sibling generations to settle before rejecting', async () => {
  const realFetch = globalThis.fetch, realSet = globalThis.setTimeout;
  let n = 0, slowDone = false;
  const polls = {};
  globalThis.fetch = async (url, init = {}) => {
    url = String(url);
    if (init.method === 'POST') return new Response(JSON.stringify({ request_id: 'r' + n++ }));
    const id = url.match(/predictions\/(r\d+)\//)[1];
    polls[id] = (polls[id] || 0) + 1;
    if (id === 'r0') return new Response(JSON.stringify({ status: 'failed', error: 'boom' }));
    if (polls[id] < 4) return new Response(JSON.stringify({ status: 'processing' }));
    slowDone = true;
    return new Response(JSON.stringify({ status: 'completed', outputs: ['https://x/y.png'] }));
  };
  globalThis.setTimeout = (f) => realSet(f, 0);
  try {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pipe-'));
    await assert.rejects(runPipeline({ key: 'k', dir, brief: 'b', opts: { shots: 3 } }), /boom/);
    assert.equal(slowDone, true, 'siblings must have settled before the pipeline rejected');
  } finally { globalThis.fetch = realFetch; globalThis.setTimeout = realSet; }
});
