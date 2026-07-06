import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createDivergingRamp,
  auditDiverging
} from '../Chartforge.js';

const COOL = { l: 0.35, c: 0.14, h: 240 };
const MID  = { l: 0.97, c: 0.02, h: 90  };
const WARM = { l: 0.45, c: 0.18, h: 25  };

// ----------------------------------------------------------------------------
// happy path
// ----------------------------------------------------------------------------

test('auditDiverging: standard cool->neutral->warm passes per-arm monotonicity', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM, steps: 65 });
  const rep = auditDiverging(r);
  assert.equal(rep.monotonic.left.passed, true);
  assert.equal(rep.monotonic.right.passed, true);
  assert.equal(rep.monotonic.left.direction, 'increasing');  // cool -> lighter mid
  assert.equal(rep.monotonic.right.direction, 'decreasing'); // mid -> darker warm
});

test('auditDiverging: report shape includes per-arm monotonic, plus gamut/cvd/apca', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM, steps: 33 });
  const rep = auditDiverging(r);
  assert.ok(rep.monotonic.left);
  assert.ok(rep.monotonic.right);
  assert.ok(typeof rep.monotonic.left.deltaE_cv === 'number');
  assert.ok(typeof rep.monotonic.right.deltaE_cv === 'number');
  assert.ok(rep.gamut.srgb <= 1 && rep.gamut.srgb >= 0);
  assert.ok(Array.isArray(rep.apca.adjacent));
  // APCA downsampled to SWATCH_COUNT stops -> 11 adjacent pairs.
  assert.equal(rep.apca.adjacent.length, 11);
});

// ----------------------------------------------------------------------------
// asymmetric diverging with strong arms
// ----------------------------------------------------------------------------

test('auditDiverging: asymmetric arms — both should still be monotone within themselves', () => {
  const r = createDivergingRamp({
    left:  { l: 0.20, c: 0.15, h: 220 },
    mid:   { l: 0.90, c: 0.02, h: 60 },
    right: { l: 0.50, c: 0.20, h: 20 },
    steps: 51
  });
  const rep = auditDiverging(r);
  assert.equal(rep.monotonic.left.passed, true);
  assert.equal(rep.monotonic.right.passed, true);
});

// ----------------------------------------------------------------------------
// symmetric mode
// ----------------------------------------------------------------------------

test('auditDiverging: symmetric mode produces near-identical CV between arms', () => {
  const r = createDivergingRamp({
    left:  { l: 0.30, c: 0.14, h: 240 },
    mid:   { l: 0.97, c: 0.02, h: 90 },
    right: { l: 0.30, c: 0.14, h: 25 },  // will be overridden L,C-wise by symmetric
    symmetric: true,
    steps: 65
  });
  const rep = auditDiverging(r);
  // Both arms take the same L path from 0.30 to 0.97; CV should match closely.
  const lCV = rep.monotonic.left.deltaE_cv;
  const rCV = rep.monotonic.right.deltaE_cv;
  // Allow small drift from hue-arc asymmetry (blue vs red arms), but shape should be very close.
  assert.ok(Math.abs(lCV - rCV) < 0.15, 'symmetric arms should have similar CV: L=' + lCV + ', R=' + rCV);
});

// ----------------------------------------------------------------------------
// gamut behavior
// ----------------------------------------------------------------------------

test('auditDiverging: modest-chroma diverging fits sRGB well', () => {
  const r = createDivergingRamp({
    left:  { l: 0.40, c: 0.06, h: 240 },
    mid:   { l: 0.95, c: 0.02, h: 90 },
    right: { l: 0.45, c: 0.06, h: 25 },
    steps: 64
  });
  const rep = auditDiverging(r);
  assert.ok(rep.gamut.srgb >= 0.95, 'sRGB coverage: ' + rep.gamut.srgb);
});

// ----------------------------------------------------------------------------
// APCA
// ----------------------------------------------------------------------------

test('auditDiverging: APCA adjacent list has swatch-count minus one entries', () => {
  const r = createDivergingRamp({ left: COOL, mid: MID, right: WARM, steps: 17 });
  const rep = auditDiverging(r);
  // Downsampled to min(SWATCH_COUNT=12, 17) = 12, so 11 adjacent pairs.
  assert.equal(rep.apca.adjacent.length, 11);
});

// ----------------------------------------------------------------------------
// error handling
// ----------------------------------------------------------------------------

test('auditDiverging: rejects sequential ramps with TypeError', () => {
  const notDiverging = { kind: 'sequential', lut: () => new Float64Array(0) };
  assert.throws(() => auditDiverging(notDiverging), TypeError);
});
