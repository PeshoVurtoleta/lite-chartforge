import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createDivergingRamp,
  divergingRamp,
  DEFAULT_STEPS,
  SWATCH_COUNT
} from '../Chartforge.js';

const COOL = { l: 0.35, c: 0.14, h: 240 };  // blue
const MID  = { l: 0.97, c: 0.02, h: 90  };  // near-white pale yellow
const WARM = { l: 0.45, c: 0.18, h: 25  };  // red-orange

// ----------------------------------------------------------------------------
// construction and endpoints
// ----------------------------------------------------------------------------

test('createDivergingRamp: builds with defaults', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM });
  assert.equal(r.kind, 'diverging');
  assert.equal(r.steps(), DEFAULT_STEPS);
  assert.equal(r.symmetric(), false);
  assert.equal(r.huePath(), 'short');
  assert.equal(r.lut().length, 3 * DEFAULT_STEPS);
});

test('sample(0) returns left color', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM });
  const out = { l: 0, c: 0, h: 0 };
  r.sample(0, out);
  assert.ok(Math.abs(out.l - COOL.l) < 1e-9);
  assert.ok(Math.abs(out.c - COOL.c) < 1e-9);
  assert.ok(Math.abs(out.h - COOL.h) < 1e-9);
});

test('sample(1) returns right color', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM });
  const out = { l: 0, c: 0, h: 0 };
  r.sample(1, out);
  assert.ok(Math.abs(out.l - WARM.l) < 1e-9);
  assert.ok(Math.abs(out.c - WARM.c) < 1e-9);
  assert.ok(Math.abs(out.h - WARM.h) < 1e-9);
});

test('sample(0.5) approaches mid color for odd-step ramp', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM, steps: 21 });
  const out = { l: 0, c: 0, h: 0 };
  r.sample(0.5, out);
  assert.ok(Math.abs(out.l - MID.l) < 0.02);
  assert.ok(Math.abs(out.c - MID.c) < 0.02);
});

test('sample(0.5) is close to mid for even-step ramp (within resolution)', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM, steps: 256 });
  const out = { l: 0, c: 0, h: 0 };
  r.sample(0.5, out);
  assert.ok(Math.abs(out.l - MID.l) < 0.01);
});

// ----------------------------------------------------------------------------
// arm shape
// ----------------------------------------------------------------------------

test('L is not necessarily monotone across a diverging ramp (dips or peaks at mid)', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM, steps: 33 });
  const out = { l: 0, c: 0, h: 0 };
  const ls = [];
  for (let i = 0; i < 33; i++) {
    r.sample(i / 32, out);
    ls.push(out.l);
  }
  // Both arms should be monotone. Left arm rises (COOL.l -> MID.l),
  // right arm falls (MID.l -> WARM.l).
  for (let i = 1; i < 16; i++) {
    assert.ok(ls[i] >= ls[i - 1] - 1e-9, 'left arm should rise, break at i=' + i);
  }
  for (let i = 17; i < 33; i++) {
    assert.ok(ls[i] <= ls[i - 1] + 1e-9, 'right arm should fall, break at i=' + i);
  }
});

test('Chroma dips at mid (both arms approach mid.c)', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM, steps: 33 });
  const out = { l: 0, c: 0, h: 0 };
  r.sample(0.5, out);
  assert.ok(out.c < 0.05, 'chroma at mid should be low, got ' + out.c);
});

// ----------------------------------------------------------------------------
// symmetric mode
// ----------------------------------------------------------------------------

test('symmetric=true overrides right L/C to mirror left', () => {
  const asymRight = { l: 0.10, c: 0.30, h: 25 };
  const r = createDivergingRamp({ left: COOL, mid: MID, right: asymRight, symmetric: true });
  const out = { l: 0, c: 0, h: 0 };
  r.sample(1, out);
  assert.ok(Math.abs(out.l - COOL.l) < 1e-9, 'symmetric right L should mirror left');
  assert.ok(Math.abs(out.c - COOL.c) < 1e-9, 'symmetric right C should mirror left');
  assert.ok(Math.abs(out.h - asymRight.h) < 1e-9, 'symmetric preserves right hue');
});

test('symmetric=false leaves right endpoint as-provided', () => {
  const asymRight = { l: 0.10, c: 0.30, h: 25 };
  const r = createDivergingRamp({ left: COOL, mid: MID, right: asymRight, symmetric: false });
  const out = { l: 0, c: 0, h: 0 };
  r.sample(1, out);
  assert.ok(Math.abs(out.l - asymRight.l) < 1e-9);
  assert.ok(Math.abs(out.c - asymRight.c) < 1e-9);
});

test('setSymmetric switches modes reactively', () => {
  const asymRight = { l: 0.10, c: 0.30, h: 25 };
  const r = createDivergingRamp({ left: COOL, mid: MID, right: asymRight, symmetric: false });
  const out = { l: 0, c: 0, h: 0 };
  r.sample(1, out);
  const asymL = out.l;
  r.setSymmetric(true);
  r.sample(1, out);
  assert.notEqual(asymL, out.l);
  assert.ok(Math.abs(out.l - COOL.l) < 1e-9);
});

// ----------------------------------------------------------------------------
// swatches
// ----------------------------------------------------------------------------

test('swatches() returns 12 entries centered on mid', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM });
  const sw = r.swatches();
  assert.equal(sw.length, SWATCH_COUNT);
  // Middle two swatches should have low chroma (near mid)
  const midish = sw[Math.floor(SWATCH_COUNT / 2)];
  assert.ok(midish.c < 0.10, 'middle swatch should have low chroma, got ' + midish.c);
});

// ----------------------------------------------------------------------------
// reactivity
// ----------------------------------------------------------------------------

test('setLeft triggers recomputation', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM });
  const newLeft = { l: 0.20, c: 0.20, h: 300 };
  r.setLeft(newLeft);
  const out = { l: 0, c: 0, h: 0 };
  r.sample(0, out);
  assert.ok(Math.abs(out.l - newLeft.l) < 1e-9);
});

test('setMid triggers recomputation', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM, steps: 21 });
  const newMid = { l: 0.50, c: 0.05, h: 180 };
  r.setMid(newMid);
  const out = { l: 0, c: 0, h: 0 };
  r.sample(0.5, out);
  assert.ok(Math.abs(out.l - newMid.l) < 0.02);
});

test('setSteps reallocates the slab', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM, steps: 64 });
  assert.equal(r.lut().length, 3 * 64);
  r.setSteps(200);
  assert.equal(r.lut().length, 3 * 200);
});

// ----------------------------------------------------------------------------
// static twin
// ----------------------------------------------------------------------------

test('divergingRamp (static) returns 12 entries by default', () => {
  const arr = divergingRamp({ left: COOL, mid: MID, right: WARM });
  assert.equal(arr.length, SWATCH_COUNT);
});

test('divergingRamp (static) first and last match endpoints', () => {
  const arr = divergingRamp({ left: COOL, mid: MID, right: WARM, steps: 9 });
  assert.ok(Math.abs(arr[0].l - COOL.l) < 1e-9);
  assert.ok(Math.abs(arr[8].l - WARM.l) < 1e-9);
});

test('divergingRamp (static) with symmetric mirrors L/C', () => {
  const asymRight = { l: 0.10, c: 0.30, h: 25 };
  const arr = divergingRamp({
    left: COOL, mid: MID, right: asymRight, steps: 9, symmetric: true
  });
  assert.ok(Math.abs(arr[8].l - COOL.l) < 1e-9);
  assert.ok(Math.abs(arr[8].c - COOL.c) < 1e-9);
});

// ----------------------------------------------------------------------------
// zero-GC sampling
// ----------------------------------------------------------------------------

test('diverging sample() has no detectable heap growth over 100k calls', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM });
  const out = { l: 0, c: 0, h: 0 };
  for (let i = 0; i < 1000; i++) r.sample(i / 999, out);
  const gc = /** @type {any} */ (globalThis).gc;
  if (typeof gc === 'function') {
    gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 100000; i++) r.sample((i % 1000) / 999, out);
    gc();
    const after = process.memoryUsage().heapUsed;
    const delta = after - before;
    assert.ok(delta < 200_000, 'diverging sample heap delta: ' + delta + ' bytes');
  } else {
    for (let i = 0; i < 100000; i++) r.sample((i % 1000) / 999, out);
    assert.ok(Number.isFinite(out.l));
  }
});
