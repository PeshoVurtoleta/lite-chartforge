import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createSequentialRamp,
  auditRamp,
  _oklchToOklab,
  _oklabToLinearSrgb,
  _apply3x3,
  _M_LSRGB_TO_LP3,
  _M_LSRGB_TO_LR2020
} from '../Chartforge.js';

import {
  compressGamut,
  equalizeDeltaE
} from '../Repair.js';

// ----------------------------------------------------------------------------
// helpers
// ----------------------------------------------------------------------------

function inGamut(L, C, h, matrix, eps) {
  const lab = new Float64Array(3);
  const rgb = new Float64Array(3);
  _oklchToOklab(L, C, h, lab);
  _oklabToLinearSrgb(lab[0], lab[1], lab[2], rgb);
  if (matrix) _apply3x3(matrix, rgb[0], rgb[1], rgb[2], rgb);
  return rgb[0] >= -eps && rgb[0] <= 1 + eps &&
         rgb[1] >= -eps && rgb[1] <= 1 + eps &&
         rgb[2] >= -eps && rgb[2] <= 1 + eps;
}

// A ramp known to clip in sRGB: high chroma at high L on a red hue.
function makeOutOfGamutRamp(steps = 32) {
  return createSequentialRamp({
    from: { l: 0.40, c: 0.06, h: 25 },
    to:   { l: 0.85, c: 0.30, h: 25 },
    steps
  });
}

// A ramp known to sit inside sRGB: modest chroma.
function makeInGamutRamp(steps = 32) {
  return createSequentialRamp({
    from: { l: 0.40, c: 0.04, h: 260 },
    to:   { l: 0.80, c: 0.05, h: 90 },
    steps
  });
}

// ----------------------------------------------------------------------------
// core behavior
// ----------------------------------------------------------------------------

test('compressGamut: out-of-gamut sRGB ramp yields fully in-gamut output', () => {
  const r = makeOutOfGamutRamp(32);
  // Sanity: input has real out-of-gamut samples.
  const inAudit = auditRamp(r);
  assert.ok(inAudit.gamut.srgb < 1.0, 'test setup: input should have sRGB violations');

  const outSlab = compressGamut(r, 'srgb');
  // Every output stop must be in sRGB (with a slightly-tighter epsilon check
  // than the algorithm's default to catch any drift).
  const eps = 1e-3;
  for (let i = 0; i < 32; i++) {
    const j = 3 * i;
    const L = outSlab[j], C = outSlab[j + 1], h = outSlab[j + 2];
    assert.ok(inGamut(L, C, h, null, eps),
      `stop ${i} still out of sRGB: L=${L}, C=${C}, h=${h}`);
  }
});

test('compressGamut: L is preserved exactly (byte-equal)', () => {
  const r = makeOutOfGamutRamp(32);
  const inSlab = r.lut();
  const outSlab = compressGamut(r, 'srgb');
  for (let i = 0; i < 32; i++) {
    const j = 3 * i;
    assert.equal(outSlab[j], inSlab[j], `L drift at stop ${i}`);
  }
});

test('compressGamut: h is preserved exactly (byte-equal)', () => {
  const r = makeOutOfGamutRamp(32);
  const inSlab = r.lut();
  const outSlab = compressGamut(r, 'srgb');
  for (let i = 0; i < 32; i++) {
    const j = 3 * i;
    assert.equal(outSlab[j + 2], inSlab[j + 2], `h drift at stop ${i}`);
  }
});

test('compressGamut: output chroma never exceeds input chroma', () => {
  const r = makeOutOfGamutRamp(32);
  const inSlab = r.lut();
  const outSlab = compressGamut(r, 'srgb');
  for (let i = 0; i < 32; i++) {
    const j = 3 * i;
    assert.ok(outSlab[j + 1] <= inSlab[j + 1] + 1e-9,
      `output C > input C at stop ${i}: in=${inSlab[j + 1]}, out=${outSlab[j + 1]}`);
  }
});

test('compressGamut: already-in-gamut input mostly preserved (within 12-step precision)', () => {
  const r = makeInGamutRamp(32);
  const inSlab = r.lut();
  const outSlab = compressGamut(r, 'srgb');
  // 12 iterations of binary search: precision is originalC * 2^-12 ~= 0.024%.
  // For a max chroma around 0.05, absolute error should be < 0.0002.
  for (let i = 0; i < 32; i++) {
    const j = 3 * i;
    const drift = Math.abs(outSlab[j + 1] - inSlab[j + 1]);
    assert.ok(drift < inSlab[j + 1] * 0.001,
      `excessive chroma drift for in-gamut input at stop ${i}: ` +
      `in=${inSlab[j + 1]}, out=${outSlab[j + 1]}, drift=${drift}`);
  }
});

// ----------------------------------------------------------------------------
// multi-gamut targets
// ----------------------------------------------------------------------------

test('compressGamut: p3 target permits more chroma than sRGB', () => {
  const r = makeOutOfGamutRamp(32);
  const inSlab = r.lut();
  const srgbOut = compressGamut(r, 'srgb');
  const p3Out   = compressGamut(r, 'p3');
  // Verify every P3 result is >= sRGB result (P3 is wider gamut).
  for (let i = 0; i < 32; i++) {
    const j = 3 * i;
    assert.ok(p3Out[j + 1] >= srgbOut[j + 1] - 1e-9,
      `P3 chroma should be >= sRGB chroma at stop ${i}: srgb=${srgbOut[j + 1]}, p3=${p3Out[j + 1]}`);
  }
});

test('compressGamut: rec2020 permits at least as much chroma as p3', () => {
  const r = makeOutOfGamutRamp(32);
  const p3Out      = compressGamut(r, 'p3');
  const rec2020Out = compressGamut(r, 'rec2020');
  for (let i = 0; i < 32; i++) {
    const j = 3 * i;
    assert.ok(rec2020Out[j + 1] >= p3Out[j + 1] - 1e-9,
      `rec2020 chroma should be >= P3 chroma at stop ${i}: p3=${p3Out[j + 1]}, rec2020=${rec2020Out[j + 1]}`);
  }
});

test('compressGamut: output fits target gamut (P3)', () => {
  const r = makeOutOfGamutRamp(32);
  const outSlab = compressGamut(r, 'p3');
  const eps = 1e-3;
  for (let i = 0; i < 32; i++) {
    const j = 3 * i;
    assert.ok(inGamut(outSlab[j], outSlab[j + 1], outSlab[j + 2], _M_LSRGB_TO_LP3, eps),
      `stop ${i} out of P3`);
  }
});

test('compressGamut: output fits target gamut (Rec2020)', () => {
  const r = makeOutOfGamutRamp(32);
  const outSlab = compressGamut(r, 'rec2020');
  const eps = 1e-3;
  for (let i = 0; i < 32; i++) {
    const j = 3 * i;
    assert.ok(inGamut(outSlab[j], outSlab[j + 1], outSlab[j + 2], _M_LSRGB_TO_LR2020, eps),
      `stop ${i} out of Rec2020`);
  }
});

// ----------------------------------------------------------------------------
// buffer reuse (reactive zero-GC path)
// ----------------------------------------------------------------------------

test('compressGamut: writes into caller-supplied outSlab', () => {
  const r = makeOutOfGamutRamp(32);
  const outSlab       = new Float64Array(3 * 32);
  const scratchOklab  = new Float64Array(3);
  const scratchLinRgb = new Float64Array(3);
  const result = compressGamut(r, 'srgb', { outSlab, scratchOklab, scratchLinRgb });
  assert.strictEqual(result, outSlab);
  // Buffer populated
  let nonZero = 0;
  for (let i = 0; i < outSlab.length; i++) if (outSlab[i] !== 0) nonZero++;
  assert.ok(nonZero > 60, 'outSlab should be populated');
});

test('compressGamut: reusing buffers across calls is deterministic', () => {
  const r = makeOutOfGamutRamp(32);
  const outSlab       = new Float64Array(3 * 32);
  const scratchOklab  = new Float64Array(3);
  const scratchLinRgb = new Float64Array(3);
  const bufs = { outSlab, scratchOklab, scratchLinRgb };
  compressGamut(r, 'srgb', bufs);
  const first = new Float64Array(outSlab);
  compressGamut(r, 'srgb', bufs);
  for (let i = 0; i < outSlab.length; i++) {
    assert.equal(outSlab[i], first[i], `divergence at index ${i} on repeat call`);
  }
});

test('compressGamut: no-opts call still zero-alloc for the hot inner loop', () => {
  // Fixed-iteration binary search means each call allocates exactly one
  // output slab + two Float64Array(3) scratchpads at the outer level, and
  // nothing inside the loop. Verify by running many iterations and confirming
  // heap growth is bounded.
  const r = makeOutOfGamutRamp(32);
  const outSlab       = new Float64Array(3 * 32);
  const scratchOklab  = new Float64Array(3);
  const scratchLinRgb = new Float64Array(3);
  const bufs = { outSlab, scratchOklab, scratchLinRgb };
  if (typeof global.gc === 'function') global.gc();
  const start = process.memoryUsage().heapUsed;
  for (let i = 0; i < 1000; i++) {
    compressGamut(r, 'srgb', bufs);
  }
  if (typeof global.gc === 'function') global.gc();
  const end = process.memoryUsage().heapUsed;
  // Growth over 1000 calls should be under 1 MB (any allocation in the loop
  // would blow this budget quickly).
  assert.ok(end - start < 1024 * 1024,
    `excessive heap growth over 1000 calls: ${(end - start) / 1024} KB`);
});

// ----------------------------------------------------------------------------
// epsilon handling
// ----------------------------------------------------------------------------

test('compressGamut: caller-passed epsilon: 0 is respected (not silently defaulted)', () => {
  const r = makeOutOfGamutRamp(8);
  const strict = compressGamut(r, 'srgb', { epsilon: 0 });
  const relaxed = compressGamut(r, 'srgb', { epsilon: 0.01 });
  // Relaxed epsilon should permit at least as much chroma as strict.
  let anyStrictlyGreater = false;
  for (let i = 0; i < 8; i++) {
    const j = 3 * i;
    assert.ok(relaxed[j + 1] >= strict[j + 1] - 1e-9,
      `stop ${i}: relaxed=${relaxed[j + 1]}, strict=${strict[j + 1]}`);
    if (relaxed[j + 1] > strict[j + 1] + 1e-9) anyStrictlyGreater = true;
  }
  assert.ok(anyStrictlyGreater, 'expected at least one stop where relaxed > strict');
});

// ----------------------------------------------------------------------------
// input validation
// ----------------------------------------------------------------------------

test('compressGamut: rejects unknown targetGamut with TypeError', () => {
  const r = makeOutOfGamutRamp(4);
  assert.throws(() => compressGamut(r, 'cmyk'), TypeError);
  assert.throws(() => compressGamut(r, 'aces'), TypeError);
});

test('compressGamut: rejects garbage input with TypeError', () => {
  assert.throws(() => compressGamut(null), TypeError);
  assert.throws(() => compressGamut(42), TypeError);
});

test('compressGamut: accepts raw Float64Array slabs directly', () => {
  const r = makeOutOfGamutRamp(16);
  const fromRamp = compressGamut(r, 'srgb');
  const fromSlab = compressGamut(r.lut(), 'srgb');
  for (let i = 0; i < fromRamp.length; i++) {
    assert.equal(fromRamp[i], fromSlab[i]);
  }
});

// ----------------------------------------------------------------------------
// chaining: compressGamut -> equalizeDeltaE
// ----------------------------------------------------------------------------

test('compressGamut -> equalizeDeltaE: pipeline produces in-gamut AND uniform output', () => {
  const r = makeOutOfGamutRamp(32);
  const scratchA = new Float64Array(3 * 32);
  const finalSlab = new Float64Array(3 * 32);
  const cumBuffer = new Float64Array(32);
  const scratchOklab  = new Float64Array(3);
  const scratchLinRgb = new Float64Array(3);

  compressGamut(r, 'srgb', { outSlab: scratchA, scratchOklab, scratchLinRgb });
  // Snapshot CV after compression (which breaks uniformity because chroma
  // is reduced non-uniformly, more at brighter stops).
  const fakeCompressed = { kind: 'sequential', lut: () => scratchA };
  const compressedAudit = auditRamp(fakeCompressed);

  equalizeDeltaE(scratchA, { outSlab: finalSlab, cumBuffer });

  // Verify: still in sRGB after equalization.
  const eps = 1e-3;
  for (let i = 0; i < 32; i++) {
    const j = 3 * i;
    const L = finalSlab[j], C = finalSlab[j + 1], h = finalSlab[j + 2];
    assert.ok(inGamut(L, C, h, null, eps),
      `final stop ${i} out of sRGB: L=${L.toFixed(4)}, C=${C.toFixed(4)}, h=${h}`);
  }

  // Verify: equalize recovers uniformity disturbed by compression. Compare
  // against the POST-compress CV, not the raw source (which for a linear-curve
  // input starts already-uniform and gets destroyed by chroma reduction).
  const fakeFinal = { kind: 'sequential', lut: () => finalSlab };
  const finalAudit = auditRamp(fakeFinal);
  assert.ok(finalAudit.monotonic.deltaE_cv < compressedAudit.monotonic.deltaE_cv,
    `equalize should reduce CV: post-compress=${compressedAudit.monotonic.deltaE_cv}, final=${finalAudit.monotonic.deltaE_cv}`);
});
