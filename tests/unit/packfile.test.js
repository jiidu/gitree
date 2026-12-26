import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applyDelta } from '../../src/sources/packfile.js';

const bytes = text => new TextEncoder().encode(text);

test('applies copy and insert instructions', () => {
  const base = bytes('hello world');
  const copyWorld = [0b10010001, 6, 5]; // offset 6, size 5
  const insertBig = [4, ...bytes('big ')];
  const delta = Uint8Array.from([base.length, 9, ...insertBig, ...copyWorld]);
  assert.equal(new TextDecoder().decode(applyDelta(base, delta)), 'big world');
});

test('rejects a delta made for another base', () => {
  assert.throws(() => applyDelta(bytes('hello'), Uint8Array.from([99, 0])), /does not match/);
});
