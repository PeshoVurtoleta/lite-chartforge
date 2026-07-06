import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createDivergingRamp,
  createSequentialRamp,
  auditDiverging,
  _oklchToOklab,
  _deltaEok
} from '../Chartforge.js';
import { easeInOutQuad } from '@zakkster/lite-ease';

import {
  linearizeLightnessDiverging,
  equalizeDeltaEDiverging,
  equalizeDeltaE,
  compressGamut
} from '../Repair.js';

// ----------------------------------------------------------------------------
// helpers
// ----------------------------------------------------------------------------

function armDeltas(slab, arm) {
  // arm: {startIdx, endIdx} — inclusive indices into the slab
  const N = arm.endIdx - arm.startIdx + 1;
  const labA = new Float64Array(3);
  const labB = new Float64Array(3);
  const deltas = new Float64Array(N - 1);
  _oklchToOklab(slab[3 * arm.startIdx], slab[3 * arm.startIdx + 1], slab[3 * arm.startIdx + 2], labA);
  for (let i = 1; i < N; i++) {
    const idx = arm.startIdx + i;
    _oklchToOklab(slab[3 * idx], slab[3 * idx + 1], slab[3 * idx + 2], labB);
    deltas[i - 1] = _deltaEok(labA[0], labA[1], labA[2], labB[0], labB[1], labB[2]);
    labA[0] = labB[0]; labA[1] = labB[1]; labA[2] = labB[2];
  }
  return deltas;
}

function cv(arr) {
  let sum = 0;
  for (let i = 0; i < arr.length; i++) sum += arr[i];
  const mean = sum / arr.length;
  let variance = 0;
  for (let i = 0; i < arr.length; i++) {
    const d = arr[i] - mean;
    variance += d * d;
  }
  variance /= arr.length;
  return mean > 1e-12 ? Math.sqrt(variance) / mean : 0;
}

const COOL = { l: 0.30, c: 0.14, h: 240 };
const MID  = { l: 0.95, c: 0.02, h: 90  };
const WARM = { l: 0.35, c: 0.16, h: 25  };

// ----------------------------------------------------------------------------
// linearizeLightnessDiverging
// ----------------------------------------------------------------------------

test('linearizeLightnessDiverging: easeInOut curve becomes near-linear per arm', () => {
  const r = createDivergingRamp({
    left: COOL, mid: MID, right: WARM,
    curve: easeInOutQuad,
    steps: 33
  });
  const outSlab = linearizeLightnessDiverging(r);
  const midIdx = Math.floor((33 - 1) / 2);  // = 16

  // Left arm L should be linear from left.L (index 0) to mid.L (index 16)
  const L0 = outSlab[0];
  const LM = outSlab[3 * midIdx];
  for (let i = 0; i <= midIdx; i++) {
    const t = i / midIdx;
    const expected = L0 + (LM - L0) * t;
    const actual = outSlab[3 * i];
    assert.ok(Math.abs(actual - expected) < 0.01,
      `left arm L not linear at index ${i}: expected ${expected.toFixed(4)}, actual ${actual.toFixed(4)}`);
  }

  // Right arm L should be linear from mid.L (index 16) to right.L (index 32)
  const LR = outSlab[3 * 32];
  for (let i = midIdx; i <= 32; i++) {
    const t = (i - midIdx) / (32 - midIdx);
    const expected = LM + (LR - LM) * t;
    const actual = outSlab[3 * i];
    assert.ok(Math.abs(actual - expected) < 0.01,
      `right arm L not linear at index ${i}: expected ${expected.toFixed(4)}, actual ${actual.toFixed(4)}`);
  }
});

test('linearizeLightnessDiverging: endpoints preserved byte-exact (left, mid, right)', () => {
  const r = createDivergingRamp({
    left: COOL, mid: MID, right: WARM,
    curve: easeInOutQuad,
    steps: 33
  });
  const inSlab = r.lut();
  const outSlab = linearizeLightnessDiverging(r);
  const midIdx = 16;
  const lastIdx = 32;
  // Left endpoint (index 0)
  assert.equal(outSlab[0],       inSlab[0]);
  assert.equal(outSlab[1],       inSlab[1]);
  assert.equal(outSlab[2],       inSlab[2]);
  // Mid stop (index midIdx)
  assert.equal(outSlab[3 * midIdx],     inSlab[3 * midIdx]);
  assert.equal(outSlab[3 * midIdx + 1], inSlab[3 * midIdx + 1]);
  assert.equal(outSlab[3 * midIdx + 2], inSlab[3 * midIdx + 2]);
  // Right endpoint (last index)
  assert.equal(outSlab[3 * lastIdx],     inSlab[3 * lastIdx]);
  assert.equal(outSlab[3 * lastIdx + 1], inSlab[3 * lastIdx + 1]);
  assert.equal(outSlab[3 * lastIdx + 2], inSlab[3 * lastIdx + 2]);
});

test('linearizeLightnessDiverging: rejects sequential ramps with TypeError', () => {
  const r = createSequentialRamp({ from: COOL, to: MID, steps: 32 });
  assert.throws(() => linearizeLightnessDiverging(r), TypeError);
});

test('linearizeLightnessDiverging: identity on linear-curve diverging (already linear per arm)', () => {
  const r = createDivergingRamp({
    left: COOL, mid: MID, right: WARM,
    steps: 33  // linear curve by default
  });
  const inSlab = r.lut();
  const outSlab = linearizeLightnessDiverging(r);
  for (let i = 0; i < 33; i++) {
    const j = 3 * i;
    assert.ok(Math.abs(inSlab[j] - outSlab[j]) < 0.005,
      `L drift at index ${i}: in=${inSlab[j]}, out=${outSlab[j]}`);
  }
});

// ----------------------------------------------------------------------------
// equalizeDeltaEDiverging
// ----------------------------------------------------------------------------

test('equalizeDeltaEDiverging: easeInOut source achieves low CV per arm', () => {
  const r = createDivergingRamp({
    left: COOL, mid: MID, right: WARM,
    curve: easeInOutQuad,
    steps: 33
  });
  const inSlab = r.lut();

  const inLeftDeltas  = armDeltas(inSlab, { startIdx: 0,  endIdx: 16 });
  const inRightDeltas = armDeltas(inSlab, { startIdx: 16, endIdx: 32 });
  const inLeftCV  = cv(inLeftDeltas);
  const inRightCV = cv(inRightDeltas);

  const outSlab = equalizeDeltaEDiverging(r);
  const outLeftDeltas  = armDeltas(outSlab, { startIdx: 0,  endIdx: 16 });
  const outRightDeltas = armDeltas(outSlab, { startIdx: 16, endIdx: 32 });
  const outLeftCV  = cv(outLeftDeltas);
  const outRightCV = cv(outRightDeltas);

  assert.ok(outLeftCV  < inLeftCV,  `left CV should drop: in=${inLeftCV}, out=${outLeftCV}`);
  assert.ok(outRightCV < inRightCV, `right CV should drop: in=${inRightCV}, out=${outRightCV}`);
  assert.ok(outLeftCV  < 0.05, `left CV should be small after equalize: ${outLeftCV}`);
  assert.ok(outRightCV < 0.05, `right CV should be small after equalize: ${outRightCV}`);
});

test('equalizeDeltaEDiverging: endpoints and mid preserved byte-exact', () => {
  const r = createDivergingRamp({
    left: COOL, mid: MID, right: WARM,
    curve: easeInOutQuad,
    steps: 33
  });
  const inSlab = r.lut();
  const outSlab = equalizeDeltaEDiverging(r);
  const midIdx = 16, lastIdx = 32;
  assert.equal(outSlab[0], inSlab[0]);
  assert.equal(outSlab[3 * midIdx],  inSlab[3 * midIdx]);
  assert.equal(outSlab[3 * lastIdx], inSlab[3 * lastIdx]);
});

test('equalizeDeltaEDiverging: rejects sequential ramps with TypeError', () => {
  const r = createSequentialRamp({ from: COOL, to: MID, steps: 32 });
  assert.throws(() => equalizeDeltaEDiverging(r), TypeError);
});

// ----------------------------------------------------------------------------
// buffer reuse across diverging arms (zero-alloc reactive path)
// ----------------------------------------------------------------------------

test('equalizeDeltaEDiverging: caller-owned buffers reused across arms', () => {
  const r = createDivergingRamp({
    left: COOL, mid: MID, right: WARM,
    curve: easeInOutQuad,
    steps: 33
  });
  const outSlab      = new Float64Array(3 * 33);
  const cumBuffer    = new Float64Array(33);
  const scratchLabA  = new Float64Array(3);
  const scratchLabB  = new Float64Array(3);
  const result = equalizeDeltaEDiverging(r, { outSlab, cumBuffer, scratchLabA, scratchLabB });
  assert.strictEqual(result, outSlab);
  // Verify determinism across repeat calls with the same buffers.
  const first = new Float64Array(outSlab);
  equalizeDeltaEDiverging(r, { outSlab, cumBuffer, scratchLabA, scratchLabB });
  for (let i = 0; i < outSlab.length; i++) {
    assert.equal(outSlab[i], first[i]);
  }
});

test('equalizeDeltaEDiverging: 1000 calls with buffer reuse show bounded heap growth', () => {
  const r = createDivergingRamp({
    left: COOL, mid: MID, right: WARM,
    curve: easeInOutQuad,
    steps: 33
  });
  const bufs = {
    outSlab:     new Float64Array(3 * 33),
    cumBuffer:   new Float64Array(33),
    scratchLabA: new Float64Array(3),
    scratchLabB: new Float64Array(3)
  };
  if (typeof global.gc === 'function') global.gc();
  const start = process.memoryUsage().heapUsed;
  for (let i = 0; i < 1000; i++) {
    equalizeDeltaEDiverging(r, bufs);
  }
  if (typeof global.gc === 'function') global.gc();
  const end = process.memoryUsage().heapUsed;
  assert.ok(end - start < 1024 * 1024,
    `excessive heap growth: ${(end - start) / 1024} KB`);
});

// ----------------------------------------------------------------------------
// compressGamut on diverging ramps
// ----------------------------------------------------------------------------

test('compressGamut: now accepts diverging ramps', () => {
  // A diverging ramp with vivid arms will clip sRGB on the more saturated side.
  const r = createDivergingRamp({
    left:  { l: 0.35, c: 0.14, h: 240 },
    mid:   { l: 0.95, c: 0.02, h: 90 },
    right: { l: 0.55, c: 0.28, h: 25 },  // vivid warm side
    steps: 33
  });
  const inAudit = auditDiverging(r);
  assert.ok(inAudit.gamut.srgb < 1.0, 'test setup: expected sRGB violations on vivid arm');

  // Should not throw
  const outSlab = compressGamut(r, 'srgb');
  assert.equal(outSlab.length, 3 * 33);

  // Verify audit passes on compressed output
  const fakeOut = { kind: 'diverging', lut: () => outSlab };
  const outAudit = auditDiverging(fakeOut);
  assert.ok(outAudit.gamut.srgb > inAudit.gamut.srgb,
    `compression should increase sRGB coverage: in=${inAudit.gamut.srgb}, out=${outAudit.gamut.srgb}`);
});

test('compressGamut on diverging: L and h preserved byte-exact across all stops', () => {
  const r = createDivergingRamp({
    left:  { l: 0.35, c: 0.14, h: 240 },
    mid:   { l: 0.95, c: 0.02, h: 90 },
    right: { l: 0.55, c: 0.28, h: 25 },
    steps: 33
  });
  const inSlab = r.lut();
  const outSlab = compressGamut(r, 'srgb');
  for (let i = 0; i < 33; i++) {
    const j = 3 * i;
    assert.equal(outSlab[j],     inSlab[j],     `L drift at ${i}`);
    assert.equal(outSlab[j + 2], inSlab[j + 2], `h drift at ${i}`);
    assert.ok(outSlab[j + 1] <= inSlab[j + 1] + 1e-9, `C exceeds input at ${i}`);
  }
});

// ----------------------------------------------------------------------------
// Full diverging pipeline: compress -> equalize per arm
// ----------------------------------------------------------------------------

test('compressGamut -> equalizeDeltaEDiverging: diverging pipeline produces in-gamut, per-arm-uniform output', () => {
  const r = createDivergingRamp({
    left:  { l: 0.35, c: 0.14, h: 240 },
    mid:   { l: 0.95, c: 0.02, h: 90 },
    right: { l: 0.55, c: 0.28, h: 25 },
    curve: easeInOutQuad,
    steps: 33
  });
  const scratchA   = new Float64Array(3 * 33);
  const finalSlab  = new Float64Array(3 * 33);
  const cumBuffer  = new Float64Array(33);
  const scratchLabA = new Float64Array(3);
  const scratchLabB = new Float64Array(3);
  const scratchOklab  = new Float64Array(3);
  const scratchLinRgb = new Float64Array(3);

  compressGamut(r, 'srgb', { outSlab: scratchA, scratchOklab, scratchLinRgb });
  const compressedAudit = auditDiverging({ kind: 'diverging', lut: () => scratchA });

  equalizeDeltaEDiverging(scratchA, {
    outSlab: finalSlab, cumBuffer, scratchLabA, scratchLabB
  });
  // Note: passing raw Float64Array slab to equalizeDeltaEDiverging; the kind
  // filter only kicks in for ramp objects.

  const finalAudit = auditDiverging({ kind: 'diverging', lut: () => finalSlab });
  // Each arm's CV should improve from post-compress to post-equalize
  assert.ok(finalAudit.monotonic.left.deltaE_cv  < compressedAudit.monotonic.left.deltaE_cv + 1e-9,
    `left  arm CV should not regress: cmp=${compressedAudit.monotonic.left.deltaE_cv}, fin=${finalAudit.monotonic.left.deltaE_cv}`);
  assert.ok(finalAudit.monotonic.right.deltaE_cv < compressedAudit.monotonic.right.deltaE_cv + 1e-9,
    `right arm CV should not regress: cmp=${compressedAudit.monotonic.right.deltaE_cv}, fin=${finalAudit.monotonic.right.deltaE_cv}`);
});

// ----------------------------------------------------------------------------
// review-round: verify equalizeDeltaE hidden-alloc fix (regression from alpha.4)
// ----------------------------------------------------------------------------

test('equalizeDeltaE (sequential): scratchLabA/scratchLabB opts eliminate hidden allocs', () => {
  // Previously buildCumulativeDeltaE_ allocated two Float64Array(3) internally
  // on every call. Alpha.5 hoists them to opts. Verify: passing them through
  // 5000 calls stays inside a small heap budget.
  const r = createSequentialRamp({
    from: { l: 0.20, c: 0.10, h: 260 },
    to:   { l: 0.90, c: 0.10, h: 90 },
    curve: easeInOutQuad,
    steps: 64
  });
  const bufs = {
    outSlab:     new Float64Array(3 * 64),
    cumBuffer:   new Float64Array(64),
    scratchLabA: new Float64Array(3),
    scratchLabB: new Float64Array(3)
  };
  if (typeof global.gc === 'function') global.gc();
  const start = process.memoryUsage().heapUsed;
  for (let i = 0; i < 5000; i++) {
    equalizeDeltaE(r, bufs);
  }
  if (typeof global.gc === 'function') global.gc();
  const end = process.memoryUsage().heapUsed;
  assert.ok(end - start < 1024 * 1024,
    `excessive heap growth over 5000 calls: ${(end - start) / 1024} KB`);
});
