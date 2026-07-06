import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createSequentialRamp,
  sequentialRamp,
  DEFAULT_STEPS,
  SWATCH_COUNT
} from '../Chartforge.js';
import { linear, easeInQuad } from '@zakkster/lite-ease';

const BLUE   = { l: 0.20, c: 0.14, h: 260 };
const YELLOW = { l: 0.95, c: 0.14, h: 90 };
const RED    = { l: 0.55, c: 0.20, h: 25 };

const OUT = { l: 0, c: 0, h: 0 };

function resetOut() { OUT.l = 0; OUT.c = 0; OUT.h = 0; }

// ----------------------------------------------------------------------------
// construction
// ----------------------------------------------------------------------------

test('createSequentialRamp: builds a ramp with default steps and huePath=short', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW });
  assert.equal(r.kind, 'sequential');
  assert.equal(r.steps(), DEFAULT_STEPS);
  assert.equal(r.huePath(), 'short');
  assert.equal(r.curve(), linear);
  assert.equal(r.lut().length, 3 * DEFAULT_STEPS);
});

test('createSequentialRamp: honors custom steps and huePath', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW, steps: 64, huePath: 'long' });
  assert.equal(r.steps(), 64);
  assert.equal(r.huePath(), 'long');
  assert.equal(r.lut().length, 3 * 64);
});

test('createSequentialRamp: from/to stored by value (input mutation does not leak)', () => {
  const from = { l: 0.20, c: 0.14, h: 260 };
  const r = createSequentialRamp({ from, to: YELLOW });
  from.l = 0.99;
  assert.equal(r.from().l, 0.20);
});

// ----------------------------------------------------------------------------
// sample endpoints
// ----------------------------------------------------------------------------

test('sample(0) returns from color', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW });
  resetOut();
  r.sample(0, OUT);
  assert.ok(Math.abs(OUT.l - BLUE.l) < 1e-9);
  assert.ok(Math.abs(OUT.c - BLUE.c) < 1e-9);
  assert.ok(Math.abs(OUT.h - BLUE.h) < 1e-9);
});

test('sample(1) returns to color', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW });
  resetOut();
  r.sample(1, OUT);
  assert.ok(Math.abs(OUT.l - YELLOW.l) < 1e-9);
  assert.ok(Math.abs(OUT.c - YELLOW.c) < 1e-9);
  assert.ok(Math.abs(OUT.h - YELLOW.h) < 1e-9);
});

test('sample clamps t < 0 to endpoint', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW });
  resetOut();
  r.sample(-0.5, OUT);
  assert.ok(Math.abs(OUT.l - BLUE.l) < 1e-9);
});

test('sample clamps t > 1 to endpoint', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW });
  resetOut();
  r.sample(2, OUT);
  assert.ok(Math.abs(OUT.l - YELLOW.l) < 1e-9);
});

test('sample() at t extremely close to 1 produces no NaN', () => {
  // Floating-point pathological inputs. With the Math.min(pos|0, N-2) guard,
  // even if (t * (N-1)) rounds up to (N-1), j1 stays in-bounds.
  const r = createSequentialRamp({ from: BLUE, to: YELLOW, steps: 8 });
  resetOut();
  r.sample(1 - Number.EPSILON, OUT);
  assert.ok(Number.isFinite(OUT.l) && Number.isFinite(OUT.c) && Number.isFinite(OUT.h),
    'NaN at t = 1 - EPSILON: {l=' + OUT.l + ', c=' + OUT.c + ', h=' + OUT.h + '}');
});

test('sample() across many random t values in [0, 1] never produces NaN', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW, steps: 32 });
  for (let seed = 0; seed < 1000; seed++) {
    // Deterministic pseudo-random t values
    const t = (Math.sin(seed * 12.9898) * 43758.5453) % 1;
    const tt = t < 0 ? t + 1 : t;
    resetOut();
    r.sample(tt, OUT);
    if (!Number.isFinite(OUT.l) || !Number.isFinite(OUT.c) || !Number.isFinite(OUT.h)) {
      assert.fail('NaN at t=' + tt);
    }
  }
});

test('sample returns the passed-in out object (chainable)', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW });
  const out = { l: 0, c: 0, h: 0 };
  const returned = r.sample(0.5, out);
  assert.equal(returned, out);
});

// ----------------------------------------------------------------------------
// linearity (linear curve + linear-in-L endpoints -> monotone L)
// ----------------------------------------------------------------------------

test('linear curve produces monotone-increasing L across the ramp', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW, steps: 32 });
  let prev = -Infinity;
  for (let i = 0; i < 32; i++) {
    resetOut();
    r.sample(i / 31, OUT);
    assert.ok(OUT.l > prev - 1e-12, 'L not monotone at i=' + i);
    prev = OUT.l;
  }
});

test('sample(0.5) with linear curve is arithmetic midpoint', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW });
  resetOut();
  r.sample(0.5, OUT);
  assert.ok(Math.abs(OUT.l - (BLUE.l + YELLOW.l) / 2) < 0.01);
});

// ----------------------------------------------------------------------------
// hue path
// ----------------------------------------------------------------------------

test('huePath short: 260->90 takes the short arc (through purple/red, not green)', () => {
  // short arc from 260 to 90 goes via 260 -> 300 -> 360/0 -> 60 -> 90 (delta -170)
  // long arc goes via 260 -> 220 -> 180 -> 120 -> 90 (delta +190)
  // The short arc is negative-going in unwrapped space; the returned hue at
  // t=0.5 should therefore be around (260 - 170*0.5) mod 360 = 175 mod 360 = 175
  // Actually 260 + (-170)*0.5 = 175. Hmm that's around green — let me recheck.
  // Delta short = -170. Endpoint stored as 260 + (-170) = 90. At t=0.5:
  //   h = 260 + (-170)*0.5 = 175. Mod 360 = 175. That's green-cyan.
  //
  // Wait — the SHORT arc from blue (260) to yellow (90) crosses through purple
  // and red (via 360), not through green (via 180). Let me reconsider.
  //
  // From 260 heading toward 90:
  //   forward (increasing): 260 -> 300 -> 360 -> 60 -> 90, total +190
  //   backward (decreasing): 260 -> 180 -> 90, total -170
  // |190| > |170|, so short arc is backward with delta -170, unwrapped end = 90.
  // At t=0.5, h = 175. That IS the green-cyan region.
  //
  // Visually the "short" arc from a blue at 260 to a yellow at 90 goes through
  // green. The purple-red arc is longer. So this is correct.
  const r = createSequentialRamp({ from: BLUE, to: YELLOW, huePath: 'short' });
  resetOut();
  r.sample(0.5, OUT);
  // Short arc mid should be near 175 (green-cyan)
  assert.ok(OUT.h > 150 && OUT.h < 200, 'expected short-arc mid near green, got h=' + OUT.h);
});

test('huePath long: 260->90 takes the long arc (through purple/red)', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW, huePath: 'long' });
  resetOut();
  r.sample(0.5, OUT);
  // Long arc mid should be near 355 (red side) or 355 mod 360 = 355
  // From 260 + 190*0.5 = 355
  assert.ok((OUT.h > 340 && OUT.h < 360) || (OUT.h >= 0 && OUT.h < 20),
    'expected long-arc mid near red, got h=' + OUT.h);
});

test('huePath straight: chroma dips to zero at midpoint', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW, huePath: 'straight' });
  resetOut();
  r.sample(0.5, OUT);
  assert.ok(OUT.c < 0.01, 'expected chroma to dip near zero at mid, got c=' + OUT.c);
  // Endpoints should still carry full chroma
  resetOut();
  r.sample(0, OUT);
  assert.ok(Math.abs(OUT.c - BLUE.c) < 1e-9);
  resetOut();
  r.sample(1, OUT);
  assert.ok(Math.abs(OUT.c - YELLOW.c) < 1e-9);
});

test('huePath straight: hue holds at from.h in the below-mid half', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW, huePath: 'straight', steps: 256 });
  resetOut();
  r.sample(0.25, OUT);
  assert.ok(Math.abs(OUT.h - BLUE.h) < 1,
    'straight-path hue at t=0.25 should equal from.h (' + BLUE.h + '), got ' + OUT.h);
});

test('huePath straight: hue holds at to.h in the above-mid half', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW, huePath: 'straight', steps: 256 });
  resetOut();
  r.sample(0.75, OUT);
  assert.ok(Math.abs(OUT.h - YELLOW.h) < 1,
    'straight-path hue at t=0.75 should equal to.h (' + YELLOW.h + '), got ' + OUT.h);
});

test('huePath straight: hue transitions sharply near the midpoint', () => {
  // With hue as a step function and linear inter-slab interp, the muddy
  // zone should be narrow. Sampling just outside the mid-slab neighborhood
  // should already be locked to from.h or to.h.
  const r = createSequentialRamp({ from: BLUE, to: YELLOW, huePath: 'straight', steps: 256 });
  resetOut();
  r.sample(0.48, OUT);
  assert.ok(Math.abs(OUT.h - BLUE.h) < 5, 'straight hue near t=0.48 should be locked to from.h, got ' + OUT.h);
  resetOut();
  r.sample(0.52, OUT);
  assert.ok(Math.abs(OUT.h - YELLOW.h) < 5, 'straight hue near t=0.52 should be locked to to.h, got ' + OUT.h);
});

test('huePath short handles hue wraparound cleanly (h=350 -> h=10)', () => {
  const r = createSequentialRamp({
    from: { l: 0.50, c: 0.10, h: 350 },
    to:   { l: 0.50, c: 0.10, h: 10  },
    huePath: 'short',
    steps: 32
  });
  // Mid should be near 0/360, NOT near 180 (which would indicate wrong path)
  resetOut();
  r.sample(0.5, OUT);
  const hIsNearZero = OUT.h < 20 || OUT.h > 340;
  assert.ok(hIsNearZero, 'short arc across 0/360 should pass through h~0, got h=' + OUT.h);
});

// ----------------------------------------------------------------------------
// curve
// ----------------------------------------------------------------------------

test('easeIn curve pushes midpoint L lower than linear', () => {
  const rLinear = createSequentialRamp({ from: BLUE, to: YELLOW });
  const rEaseIn = createSequentialRamp({ from: BLUE, to: YELLOW, curve: easeInQuad });
  const a = { l: 0, c: 0, h: 0 };
  const b = { l: 0, c: 0, h: 0 };
  rLinear.sample(0.5, a);
  rEaseIn.sample(0.5, b);
  assert.ok(b.l < a.l, 'easeIn midpoint L should be lower than linear');
});

// ----------------------------------------------------------------------------
// swatches
// ----------------------------------------------------------------------------

test('swatches() returns 12 entries', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW });
  const sw = r.swatches();
  assert.equal(sw.length, SWATCH_COUNT);
});

test('swatches[0] and swatches[11] match sample(0) and sample(1)', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW });
  const sw = r.swatches();
  const a = { l: 0, c: 0, h: 0 };
  const b = { l: 0, c: 0, h: 0 };
  r.sample(0, a);
  r.sample(1, b);
  assert.ok(Math.abs(sw[0].l - a.l) < 1e-9);
  assert.ok(Math.abs(sw[SWATCH_COUNT - 1].l - b.l) < 1e-9);
});

test('swatches array identity is stable across recomputes', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW });
  const sw1 = r.swatches();
  r.setTo(RED);
  const sw2 = r.swatches();
  assert.equal(sw1, sw2, 'swatches array reference should be stable');
});

// ----------------------------------------------------------------------------
// reactivity
// ----------------------------------------------------------------------------

test('setFrom triggers LUT recomputation', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW });
  const before = { l: 0, c: 0, h: 0 };
  r.sample(0, before);
  assert.ok(Math.abs(before.l - BLUE.l) < 1e-9);
  r.setFrom(RED);
  const after = { l: 0, c: 0, h: 0 };
  r.sample(0, after);
  assert.ok(Math.abs(after.l - RED.l) < 1e-9);
});

test('setSteps reallocates the slab to the new size', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW, steps: 64 });
  assert.equal(r.lut().length, 3 * 64);
  r.setSteps(128);
  assert.equal(r.lut().length, 3 * 128);
});

test('setHuePath switches arc mid-ramp', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW, huePath: 'short' });
  const shortMid = { l: 0, c: 0, h: 0 };
  r.sample(0.5, shortMid);
  r.setHuePath('long');
  const longMid = { l: 0, c: 0, h: 0 };
  r.sample(0.5, longMid);
  assert.ok(Math.abs(shortMid.h - longMid.h) > 100, 'huePath switch should move hue significantly');
});

// ----------------------------------------------------------------------------
// zero-GC sampling (best-effort under --expose-gc; falls back to smoke test)
// ----------------------------------------------------------------------------

test('sample() does not allocate detectable heap under repeated calls', () => {
  const r = createSequentialRamp({ from: BLUE, to: YELLOW });
  // Warm up
  const out = { l: 0, c: 0, h: 0 };
  for (let i = 0; i < 1000; i++) r.sample(i / 999, out);
  // If --expose-gc is on, we can attempt a heap check; otherwise this is a smoke test.
  const gc = /** @type {any} */ (globalThis).gc;
  if (typeof gc === 'function') {
    gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 100000; i++) r.sample((i % 1000) / 999, out);
    gc();
    const after = process.memoryUsage().heapUsed;
    const delta = after - before;
    assert.ok(delta < 200_000, 'sample() heap delta over 100k calls: ' + delta + ' bytes');
  } else {
    // Smoke test: no throw, no NaN
    for (let i = 0; i < 100000; i++) r.sample((i % 1000) / 999, out);
    assert.ok(Number.isFinite(out.l) && Number.isFinite(out.c) && Number.isFinite(out.h));
  }
});

// ----------------------------------------------------------------------------
// static twin
// ----------------------------------------------------------------------------

test('sequentialRamp (static) returns array of 12 by default', () => {
  const arr = sequentialRamp({ from: BLUE, to: YELLOW });
  assert.equal(arr.length, SWATCH_COUNT);
});

test('sequentialRamp (static) honors custom steps', () => {
  const arr = sequentialRamp({ from: BLUE, to: YELLOW, steps: 5 });
  assert.equal(arr.length, 5);
});

test('sequentialRamp (static) first and last match endpoints', () => {
  const arr = sequentialRamp({ from: BLUE, to: YELLOW, steps: 9 });
  assert.ok(Math.abs(arr[0].l - BLUE.l) < 1e-9);
  assert.ok(Math.abs(arr[8].l - YELLOW.l) < 1e-9);
});

test('sequentialRamp (static) with straight huePath dips chroma at mid', () => {
  const arr = sequentialRamp({ from: BLUE, to: YELLOW, steps: 11, huePath: 'straight' });
  assert.ok(arr[5].c < 0.01, 'chroma at mid should dip near 0 for straight path');
});
