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
