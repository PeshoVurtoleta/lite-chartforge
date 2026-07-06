import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createSequentialRamp,
  createDivergingRamp,
  _oklchToOklab,
  _deltaEok
} from '../Chartforge.js';
import { linear, easeInOutQuad } from '@zakkster/lite-ease';

import {
  linearizeLightness,
  equalizeDeltaE,
  swatchesFromSlab
} from '../Repair.js';

// ----------------------------------------------------------------------------
// helpers used by tests
// ----------------------------------------------------------------------------

function adjacentDeltaEok(slab) {
  const N = slab.length / 3;
  const labA = new Float64Array(3);
  const labB = new Float64Array(3);
  const deltas = new Float64Array(N - 1);
  _oklchToOklab(slab[0], slab[1], slab[2], labA);
  for (let i = 1; i < N; i++) {
    const k = 3 * i;
    _oklchToOklab(slab[k], slab[k + 1], slab[k + 2], labB);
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

// ----------------------------------------------------------------------------
// linearizeLightness
// ----------------------------------------------------------------------------

test('linearizeLightness: linear-curve input stays roughly linear (idempotent)', () => {
  const r = createSequentialRamp({
    from: { l: 0.20, c: 0.10, h: 260 },
    to:   { l: 0.90, c: 0.10, h: 90 },
    curve: linear,
    steps: 32
  });
  const inSlab = r.lut();
  const outSlab = linearizeLightness(r);
  for (let i = 0; i < 32; i++) {
    const inL = inSlab[3 * i];
    const outL = outSlab[3 * i];
    assert.ok(Math.abs(inL - outL) < 0.005, `L drift at index ${i}: in=${inL}, out=${outL}`);
  }
});

test('linearizeLightness: easeInOut input becomes near-linear in L', () => {
  const r = createSequentialRamp({
    from: { l: 0.20, c: 0.10, h: 260 },
    to:   { l: 0.90, c: 0.10, h: 90 },
    curve: easeInOutQuad,
    steps: 32
  });
  const outSlab = linearizeLightness(r);
  const L0 = outSlab[0];
  const LN = outSlab[3 * 31];
  for (let i = 0; i < 32; i++) {
    const t = i / 31;
    const expectedL = L0 + (LN - L0) * t;
    const actualL = outSlab[3 * i];
    assert.ok(Math.abs(actualL - expectedL) < 0.01,
      `L not linear at index ${i}: expected=${expectedL.toFixed(4)}, actual=${actualL.toFixed(4)}`);
  }
});

test('linearizeLightness: endpoints preserved exactly', () => {
  const r = createSequentialRamp({
    from: { l: 0.15, c: 0.10, h: 260 },
    to:   { l: 0.95, c: 0.10, h: 90 },
    curve: easeInOutQuad,
    steps: 32
  });
  const inSlab = r.lut();
  const outSlab = linearizeLightness(r);
  assert.ok(Math.abs(inSlab[0] - outSlab[0]) < 1e-9,
    `L[0] drift: in=${inSlab[0]}, out=${outSlab[0]}`);
  assert.ok(Math.abs(inSlab[3 * 31] - outSlab[3 * 31]) < 1e-9,
    `L[N-1] drift: in=${inSlab[3 * 31]}, out=${outSlab[3 * 31]}`);
});

test('linearizeLightness: custom output steps count', () => {
  const r = createSequentialRamp({
    from: { l: 0.2, c: 0.1, h: 260 }, to: { l: 0.9, c: 0.1, h: 90 }, steps: 32
  });
  const outSlab = linearizeLightness(r, { steps: 64 });
  assert.equal(outSlab.length, 3 * 64);
});

test('linearizeLightness: accepts a raw Float64Array slab directly', () => {
  const r = createSequentialRamp({
    from: { l: 0.2, c: 0.1, h: 260 }, to: { l: 0.9, c: 0.1, h: 90 }, steps: 32
  });
  const rawSlab = r.lut();
  const outFromSlab = linearizeLightness(rawSlab);
  const outFromRamp = linearizeLightness(r);
  assert.equal(outFromSlab.length, outFromRamp.length);
  // Should produce identical results
  for (let i = 0; i < outFromSlab.length; i++) {
    assert.ok(Math.abs(outFromSlab[i] - outFromRamp[i]) < 1e-9);
  }
});

test('linearizeLightness: rejects diverging ramps with TypeError', () => {
  const r = createDivergingRamp({
    left:  { l: 0.30, c: 0.10, h: 240 },
    mid:   { l: 0.90, c: 0.02, h: 90 },
    right: { l: 0.30, c: 0.10, h: 25 },
    steps: 33
  });
  assert.throws(() => linearizeLightness(r), TypeError);
});

test('linearizeLightness: rejects garbage input with TypeError', () => {
  assert.throws(() => linearizeLightness({}), TypeError);
  assert.throws(() => linearizeLightness(null), TypeError);
  assert.throws(() => linearizeLightness(42), TypeError);
});

// ----------------------------------------------------------------------------
// review-round regressions: FP endpoint drift + buffer reuse
// ----------------------------------------------------------------------------

test('linearizeLightness: final output stop exactly equals input endpoint (FP-drift regression)', () => {
  // The previous impl computed `(total * i) / (Nout - 1)`, which for
  // i === Nout - 1 could evaluate microscopically above `total` due to FP
  // rounding, driving localT slightly past 1 and extrapolating past the
  // ramp's terminal color. The clamp inside reparameterizeByArcLength_
  // guarantees byte-exact endpoint preservation.
  for (const steps of [7, 17, 31, 33, 64, 128, 129, 256]) {
    const r = createSequentialRamp({
      from: { l: 0.15, c: 0.12, h: 265 },
      to:   { l: 0.93, c: 0.09, h: 87 },
      curve: easeInOutQuad,
      steps
    });
    const inSlab = r.lut();
    const outSlab = linearizeLightness(r, { steps });
    const lastIn = 3 * (steps - 1);
    const lastOut = 3 * (steps - 1);
    // Strict equality on all three OKLCh components.
    assert.equal(outSlab[lastOut],     inSlab[lastIn],     `L drift at steps=${steps}`);
    assert.equal(outSlab[lastOut + 1], inSlab[lastIn + 1], `C drift at steps=${steps}`);
    assert.equal(outSlab[lastOut + 2], inSlab[lastIn + 2], `H drift at steps=${steps}`);
  }
});

test('equalizeDeltaE: final output stop exactly equals input endpoint (FP-drift regression)', () => {
  for (const steps of [7, 17, 31, 33, 64, 128, 129, 256]) {
    const r = createSequentialRamp({
      from: { l: 0.15, c: 0.12, h: 265 },
      to:   { l: 0.93, c: 0.09, h: 87 },
      curve: easeInOutQuad,
      steps
    });
    const inSlab = r.lut();
    const outSlab = equalizeDeltaE(r, { steps });
    const lastIn = 3 * (steps - 1);
    const lastOut = 3 * (steps - 1);
    assert.equal(outSlab[lastOut],     inSlab[lastIn],     `L drift at steps=${steps}`);
    assert.equal(outSlab[lastOut + 1], inSlab[lastIn + 1], `C drift at steps=${steps}`);
    assert.equal(outSlab[lastOut + 2], inSlab[lastIn + 2], `H drift at steps=${steps}`);
  }
});

test('linearizeLightness: writes into caller-supplied outSlab (buffer reuse)', () => {
  const r = createSequentialRamp({
    from: { l: 0.20, c: 0.10, h: 260 },
    to:   { l: 0.90, c: 0.10, h: 90 },
    curve: easeInOutQuad,
    steps: 32
  });
  const outSlab = new Float64Array(3 * 32);
  const result = linearizeLightness(r, { outSlab });
  // Returned reference IS the buffer we passed in.
  assert.strictEqual(result, outSlab);
  // Buffer was populated (not still all zeros).
  let nonZero = 0;
  for (let i = 0; i < outSlab.length; i++) if (outSlab[i] !== 0) nonZero++;
  assert.ok(nonZero >= 3 * 31, 'outSlab should be populated with LUT data');
});

test('linearizeLightness: reusing buffers across calls produces identical results', () => {
  const r = createSequentialRamp({
    from: { l: 0.20, c: 0.10, h: 260 },
    to:   { l: 0.90, c: 0.10, h: 90 },
    curve: easeInOutQuad,
    steps: 32
  });
  const outSlab = new Float64Array(3 * 32);
  const cumBuffer = new Float64Array(32);
  const first = new Float64Array(linearizeLightness(r, { outSlab, cumBuffer }));
  linearizeLightness(r, { outSlab, cumBuffer });
  for (let i = 0; i < outSlab.length; i++) {
    assert.equal(outSlab[i], first[i], `divergence at index ${i} on second call`);
  }
});

test('equalizeDeltaE: writes into caller-supplied outSlab', () => {
  const r = createSequentialRamp({
    from: { l: 0.20, c: 0.10, h: 260 },
    to:   { l: 0.90, c: 0.10, h: 90 },
    curve: easeInOutQuad,
    steps: 32
  });
  const outSlab = new Float64Array(3 * 32);
  const cumBuffer = new Float64Array(32);
  const result = equalizeDeltaE(r, { outSlab, cumBuffer });
  assert.strictEqual(result, outSlab);
});

test('linearizeLightness: outSlab size implies Nout, opts.steps ignored when both provided', () => {
  const r = createSequentialRamp({
    from: { l: 0.2, c: 0.1, h: 260 }, to: { l: 0.9, c: 0.1, h: 90 }, steps: 32
  });
  const outSlab = new Float64Array(3 * 16);  // half-length
  linearizeLightness(r, { outSlab, steps: 999 });  // steps should be ignored
  // If the impl had honored opts.steps=999 with a 16-slot buffer, it would
  // have overrun the buffer or thrown. Reaching here at all is the assertion,
  // but we also check that at least the tail was written.
  assert.ok(outSlab[3 * 15] !== 0, 'last L stop should be populated');
});

// ----------------------------------------------------------------------------
// equalizeDeltaE
// ----------------------------------------------------------------------------

test('equalizeDeltaE: easeInOut ramp achieves near-uniform adjacent deltaEok', () => {
  const r = createSequentialRamp({
    from: { l: 0.20, c: 0.10, h: 260 },
    to:   { l: 0.90, c: 0.10, h: 90 },
    curve: easeInOutQuad,
    steps: 32
  });
  const inDeltas = adjacentDeltaEok(r.lut());
  const inCV = cv(inDeltas);
  const outSlab = equalizeDeltaE(r);
  const outDeltas = adjacentDeltaEok(outSlab);
  const outCV = cv(outDeltas);
  assert.ok(outCV < inCV, `equalization should reduce CV: in=${inCV}, out=${outCV}`);
  assert.ok(outCV < 0.05, `equalized CV should be small: ${outCV}`);
});

test('equalizeDeltaE: linear ramp with constant chroma stays roughly linear', () => {
  const r = createSequentialRamp({
    from: { l: 0.20, c: 0.10, h: 260 },
    to:   { l: 0.90, c: 0.10, h: 260 },
    curve: linear,
    steps: 32
  });
  const inSlab = r.lut();
  const outSlab = equalizeDeltaE(r);
  for (let i = 0; i < 32; i++) {
    const inL = inSlab[3 * i];
    const outL = outSlab[3 * i];
    assert.ok(Math.abs(inL - outL) < 0.01,
      `L drift at index ${i}: in=${inL}, out=${outL}`);
  }
});

test('equalizeDeltaE: endpoints preserved', () => {
  const r = createSequentialRamp({
    from: { l: 0.20, c: 0.10, h: 260 },
    to:   { l: 0.90, c: 0.10, h: 90 },
    curve: easeInOutQuad,
    steps: 32
  });
  const inSlab = r.lut();
  const outSlab = equalizeDeltaE(r);
  assert.ok(Math.abs(inSlab[0] - outSlab[0]) < 1e-9);
  assert.ok(Math.abs(inSlab[3 * 31] - outSlab[3 * 31]) < 1e-9);
});

test('equalizeDeltaE: rejects garbage input', () => {
  assert.throws(() => equalizeDeltaE('not a ramp'), TypeError);
});

// ----------------------------------------------------------------------------
// swatchesFromSlab
// ----------------------------------------------------------------------------

test('swatchesFromSlab: converts a slab to an array of colors', () => {
  const r = createSequentialRamp({
    from: { l: 0.20, c: 0.10, h: 260 },
    to:   { l: 0.90, c: 0.10, h: 90 },
    steps: 12
  });
  const swatches = swatchesFromSlab(r.lut());
  assert.equal(swatches.length, 12);
  assert.ok(typeof swatches[0].l === 'number');
  assert.ok(typeof swatches[0].c === 'number');
  assert.ok(typeof swatches[0].h === 'number');
});

test('swatchesFromSlab: normalizes hue to [0, 360)', () => {
  const slab = new Float64Array([0.5, 0.1, 400, 0.6, 0.1, -20]);
  const swatches = swatchesFromSlab(slab);
  assert.equal(swatches.length, 2);
  assert.ok(swatches[0].h >= 0 && swatches[0].h < 360, `h=${swatches[0].h}`);
  assert.ok(swatches[1].h >= 0 && swatches[1].h < 360, `h=${swatches[1].h}`);
  assert.ok(Math.abs(swatches[0].h - 40) < 1e-9);
  assert.ok(Math.abs(swatches[1].h - 340) < 1e-9);
});

test('swatchesFromSlab: composes cleanly with linearizeLightness', () => {
  const r = createSequentialRamp({
    from: { l: 0.20, c: 0.10, h: 260 },
    to:   { l: 0.90, c: 0.10, h: 90 },
    curve: easeInOutQuad,
    steps: 12
  });
  const swatches = swatchesFromSlab(linearizeLightness(r));
  assert.equal(swatches.length, 12);
  // First and last swatches should preserve endpoints
  assert.ok(Math.abs(swatches[0].l - 0.20) < 0.01);
  assert.ok(Math.abs(swatches[11].l - 0.90) < 0.01);
});

test('swatchesFromSlab: rejects non-typed-array input', () => {
  assert.throws(() => swatchesFromSlab([0.5, 0.1, 90]), TypeError);
});
