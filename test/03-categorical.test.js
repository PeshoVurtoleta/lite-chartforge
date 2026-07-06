import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createCategorical,
  catPalette,
  DEFAULT_SEED
} from '../Chartforge.js';

// ----------------------------------------------------------------------------
// construction
// ----------------------------------------------------------------------------

test('createCategorical: builds with defaults', () => {
  const p = createCategorical({ count: 6 });
  assert.equal(p.kind, 'categorical');
  assert.equal(p.count(), 6);
  assert.equal(p.seed(), DEFAULT_SEED);
  assert.equal(p.colors().length, 3 * 6);
});

test('createCategorical: honors range arguments as [lo, hi] tuples', () => {
  const p = createCategorical({ count: 4, l: [0.4, 0.8], c: [0.05, 0.20] });
  assert.deepEqual(p.l(), [0.4, 0.8]);
  assert.deepEqual(p.c(), [0.05, 0.20]);
});

test('createCategorical: honors range arguments as single numbers (broadened to [n, n])', () => {
  const p = createCategorical({ count: 4, l: 0.6, c: 0.12 });
  assert.deepEqual(p.l(), [0.6, 0.6]);
  assert.deepEqual(p.c(), [0.12, 0.12]);
});

// ----------------------------------------------------------------------------
// determinism
// ----------------------------------------------------------------------------

test('same seed produces identical palette', () => {
  const p1 = createCategorical({ count: 8, seed: 42 });
  const p2 = createCategorical({ count: 8, seed: 42 });
  const a = p1.colors();
  const b = p2.colors();
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i], b[i], 'divergence at index ' + i);
  }
});

test('different seeds produce different palettes', () => {
  const p1 = createCategorical({ count: 8, seed: 42 });
  const p2 = createCategorical({ count: 8, seed: 43 });
  const a = p1.colors();
  const b = p2.colors();
  let diffs = 0;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) diffs++;
  assert.ok(diffs > 5, 'expected many differences, got ' + diffs);
});

// ----------------------------------------------------------------------------
// at() readout
// ----------------------------------------------------------------------------

test('at(i, out) writes into out and returns it', () => {
  const p = createCategorical({ count: 5, seed: 1 });
  const out = { l: 0, c: 0, h: 0 };
  const returned = p.at(0, out);
  assert.equal(returned, out);
  assert.ok(Number.isFinite(out.l));
  assert.ok(Number.isFinite(out.c));
  assert.ok(Number.isFinite(out.h));
});

test('at() enforces integer index in range', () => {
  const p = createCategorical({ count: 5 });
  const out = { l: 0, c: 0, h: 0 };
  assert.throws(() => p.at(-1, out), RangeError);
  assert.throws(() => p.at(5, out), RangeError);
  assert.throws(() => p.at(2.5, out), RangeError);
});

test('at() output hue is normalized to [0, 360)', () => {
  const p = createCategorical({ count: 20, seed: 99 });
  const out = { l: 0, c: 0, h: 0 };
  for (let i = 0; i < 20; i++) {
    p.at(i, out);
    assert.ok(out.h >= 0 && out.h < 360, 'hue out of range at i=' + i + ': ' + out.h);
  }
});

// ----------------------------------------------------------------------------
// hue distribution (golden angle)
// ----------------------------------------------------------------------------

test('hue distribution has no adjacent-index duplicates', () => {
  const p = createCategorical({ count: 12, seed: 7 });
  const out = { l: 0, c: 0, h: 0 };
  let prev = -Infinity;
  for (let i = 0; i < 12; i++) {
    p.at(i, out);
    assert.notEqual(out.h, prev, 'adjacent duplicate hue at i=' + i);
    prev = out.h;
  }
});

// ----------------------------------------------------------------------------
// L/C ranges obeyed
// ----------------------------------------------------------------------------

test('generated L stays inside requested range', () => {
  const p = createCategorical({ count: 100, l: [0.5, 0.7], c: [0.10, 0.15], seed: 3 });
  const out = { l: 0, c: 0, h: 0 };
  for (let i = 0; i < 100; i++) {
    p.at(i, out);
    assert.ok(out.l >= 0.5 - 1e-9 && out.l <= 0.7 + 1e-9, 'L=' + out.l);
  }
});

test('generated C stays inside requested range', () => {
  const p = createCategorical({ count: 100, l: [0.5, 0.7], c: [0.08, 0.14], seed: 3 });
  const out = { l: 0, c: 0, h: 0 };
  for (let i = 0; i < 100; i++) {
    p.at(i, out);
    assert.ok(out.c >= 0.08 - 1e-9 && out.c <= 0.14 + 1e-9, 'C=' + out.c);
  }
});

test('fixed L and C means every entry has exactly that L and C', () => {
  const p = createCategorical({ count: 10, l: 0.6, c: 0.12, seed: 5 });
  const out = { l: 0, c: 0, h: 0 };
  for (let i = 0; i < 10; i++) {
    p.at(i, out);
    assert.ok(Math.abs(out.l - 0.6) < 1e-9);
    assert.ok(Math.abs(out.c - 0.12) < 1e-9);
  }
});

// ----------------------------------------------------------------------------
// reactivity
// ----------------------------------------------------------------------------

test('setCount reallocates the slab', () => {
  const p = createCategorical({ count: 4 });
  assert.equal(p.colors().length, 12);
  p.setCount(10);
  assert.equal(p.colors().length, 30);
});

test('setSeed changes the palette deterministically', () => {
  const p = createCategorical({ count: 6, seed: 1 });
  const out1 = { l: 0, c: 0, h: 0 };
  p.at(0, out1);
  p.setSeed(2);
  const out2 = { l: 0, c: 0, h: 0 };
  p.at(0, out2);
  assert.notDeepEqual({ l: out1.l, c: out1.c, h: out1.h }, { l: out2.l, c: out2.c, h: out2.h });
});

test('minDeltaE is stored (not enforced in S1) and readable', () => {
  const p = createCategorical({ count: 6, minDeltaE: 15 });
  assert.equal(p.minDeltaE(), 15);
  p.setMinDeltaE(20);
  assert.equal(p.minDeltaE(), 20);
});

// ----------------------------------------------------------------------------
// static twin
// ----------------------------------------------------------------------------

test('catPalette (static) returns an array of given count', () => {
  const arr = catPalette({ count: 5, seed: 1 });
  assert.equal(arr.length, 5);
  for (const c of arr) {
    assert.ok(Number.isFinite(c.l));
    assert.ok(Number.isFinite(c.c));
    assert.ok(c.h >= 0 && c.h < 360);
  }
});

test('catPalette (static) is deterministic given the same seed', () => {
  const a = catPalette({ count: 8, seed: 42 });
  const b = catPalette({ count: 8, seed: 42 });
  for (let i = 0; i < 8; i++) {
    assert.equal(a[i].l, b[i].l);
    assert.equal(a[i].c, b[i].c);
    assert.equal(a[i].h, b[i].h);
  }
});

// ----------------------------------------------------------------------------
// zero-GC readout
// ----------------------------------------------------------------------------

test('at() has no detectable heap growth over 100k calls', () => {
  const p = createCategorical({ count: 16, seed: 8 });
  const out = { l: 0, c: 0, h: 0 };
  for (let i = 0; i < 1000; i++) p.at(i % 16, out);
  const gc = /** @type {any} */ (globalThis).gc;
  if (typeof gc === 'function') {
    gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 100000; i++) p.at(i % 16, out);
    gc();
    const after = process.memoryUsage().heapUsed;
    const delta = after - before;
    assert.ok(delta < 200_000, 'categorical at() heap delta: ' + delta + ' bytes');
  } else {
    for (let i = 0; i < 100000; i++) p.at(i % 16, out);
    assert.ok(Number.isFinite(out.l));
  }
});
