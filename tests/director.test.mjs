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
