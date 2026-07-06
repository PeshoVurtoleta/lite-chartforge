import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createSequentialRamp,
  auditRamp,
  _deltaEok,
  _oklchToOklab,
  _oklabToLinearSrgb,
  _linearSrgbToOklab,
  _apcaContrast,
  _oklabToApcaY
} from '../Chartforge.js';
import { easeInOutQuad } from '@zakkster/lite-ease';

// ----------------------------------------------------------------------------
// color-science primitives (private, tested via _ exports)
// ----------------------------------------------------------------------------

test('_oklchToOklab: h=0 puts all chroma into +a', () => {
  const out = new Float64Array(3);
  _oklchToOklab(0.5, 0.2, 0, out);
  assert.ok(Math.abs(out[0] - 0.5) < 1e-9);
  assert.ok(Math.abs(out[1] - 0.2) < 1e-9);
  assert.ok(Math.abs(out[2] - 0) < 1e-9);
});

test('_oklchToOklab: h=90 puts all chroma into +b', () => {
  const out = new Float64Array(3);
  _oklchToOklab(0.5, 0.2, 90, out);
  assert.ok(Math.abs(out[1] - 0) < 1e-9);
  assert.ok(Math.abs(out[2] - 0.2) < 1e-9);
});

test('_oklabToLinearSrgb roundtrips through _linearSrgbToOklab', () => {
  const lab = new Float64Array(3);
  const rgb = new Float64Array(3);
  const labBack = new Float64Array(3);
  // Mid-gray-ish
  lab[0] = 0.6; lab[1] = 0.05; lab[2] = -0.03;
  _oklabToLinearSrgb(lab[0], lab[1], lab[2], rgb);
  _linearSrgbToOklab(rgb[0], rgb[1], rgb[2], labBack);
  assert.ok(Math.abs(lab[0] - labBack[0]) < 1e-6, 'L drift: ' + (lab[0] - labBack[0]));
  assert.ok(Math.abs(lab[1] - labBack[1]) < 1e-6, 'a drift: ' + (lab[1] - labBack[1]));
  assert.ok(Math.abs(lab[2] - labBack[2]) < 1e-6, 'b drift: ' + (lab[2] - labBack[2]));
});

test('_deltaEok is zero for identical colors', () => {
  const de = _deltaEok(0.5, 0.1, -0.05, 0.5, 0.1, -0.05);
  assert.equal(de, 0);
});

test('_deltaEok is symmetric', () => {
  const a = _deltaEok(0.5, 0.1, -0.05, 0.7, -0.02, 0.08);
  const b = _deltaEok(0.7, -0.02, 0.08, 0.5, 0.1, -0.05);
  assert.ok(Math.abs(a - b) < 1e-12);
});

test('_apcaContrast: black on white returns strong positive Lc', () => {
  // OKLab for pure white and pure black
  const scratch = new Float64Array(3);
  const Ywhite = _oklabToApcaY(1.0, 0, 0, scratch);
  const Yblack = _oklabToApcaY(0.0, 0, 0, scratch);
  const lc = _apcaContrast(Yblack, Ywhite);
  assert.ok(lc > 90, 'black-on-white APCA should be >90, got ' + lc);
});

test('_apcaContrast: white on black returns strong negative Lc', () => {
  const scratch = new Float64Array(3);
  const Ywhite = _oklabToApcaY(1.0, 0, 0, scratch);
  const Yblack = _oklabToApcaY(0.0, 0, 0, scratch);
  const lc = _apcaContrast(Ywhite, Yblack);
  assert.ok(lc < -90, 'white-on-black APCA should be <-90, got ' + lc);
});

test('_apcaContrast: identical colors return 0', () => {
  const scratch = new Float64Array(3);
  const Y = _oklabToApcaY(0.5, 0, 0, scratch);
  assert.equal(_apcaContrast(Y, Y), 0);
});

// ----------------------------------------------------------------------------
// auditRamp: happy path (well-behaved sequential ramp)
// ----------------------------------------------------------------------------

test('auditRamp: linear blue->yellow, huePath short, passes monotonic', () => {
  const r = createSequentialRamp({
    from: { l: 0.25, c: 0.10, h: 260 },
    to:   { l: 0.90, c: 0.10, h: 90 },
    huePath: 'short',
    steps: 64
  });
  const rep = auditRamp(r);
  assert.equal(rep.monotonic.passed, true);
  assert.equal(rep.monotonic.direction, 'increasing');
  assert.equal(rep.monotonic.violations.length, 0);
  // deltaE CV should be low for a uniform linear ramp
  assert.ok(rep.monotonic.deltaE_cv < 0.3, 'CV too high for linear ramp: ' + rep.monotonic.deltaE_cv);
});

test('auditRamp report shape: gamut/cvd/apca sections present', () => {
  const r = createSequentialRamp({
    from: { l: 0.30, c: 0.08, h: 260 },
    to:   { l: 0.85, c: 0.08, h: 90 },
    steps: 32
  });
  const rep = auditRamp(r);
  assert.ok(typeof rep.gamut.srgb === 'number');
  assert.ok(typeof rep.gamut.p3 === 'number');
  assert.ok(typeof rep.gamut.rec2020 === 'number');
  assert.ok(Array.isArray(rep.gamut.violations));
  assert.ok(typeof rep.cvd.protanopia === 'boolean');
  assert.ok(typeof rep.cvd.deuteranopia === 'boolean');
  assert.ok(typeof rep.cvd.tritanopia === 'boolean');
  assert.ok(Array.isArray(rep.cvd.violations));
  // APCA is downsampled to SWATCH_COUNT (12) stops for continuous ramps -> 11 pairs.
  assert.ok(Array.isArray(rep.apca.adjacent));
  assert.equal(rep.apca.adjacent.length, 11);
});

// ----------------------------------------------------------------------------
// gamut checks
// ----------------------------------------------------------------------------

test('auditRamp: modest chroma in-gamut across all three targets', () => {
  const r = createSequentialRamp({
    from: { l: 0.40, c: 0.05, h: 260 },
    to:   { l: 0.80, c: 0.05, h: 90 },
    steps: 32
  });
  const rep = auditRamp(r);
  assert.ok(rep.gamut.srgb >= 0.95, 'srgb coverage too low: ' + rep.gamut.srgb);
  assert.ok(rep.gamut.p3 >= rep.gamut.srgb, 'P3 should be at least as wide as sRGB');
  assert.ok(rep.gamut.rec2020 >= rep.gamut.p3, 'Rec2020 should be at least as wide as P3');
});

test('auditRamp: highly saturated color at bright L falls out of sRGB gamut', () => {
  // OKLab chroma 0.28 at L=0.85 with h=25 (red-ish) is well outside sRGB.
  const r = createSequentialRamp({
    from: { l: 0.40, c: 0.05, h: 25 },
    to:   { l: 0.85, c: 0.28, h: 25 },
    steps: 32
  });
  const rep = auditRamp(r);
  assert.ok(rep.gamut.srgb < 1.0, 'expected some srgb out-of-gamut samples');
  assert.ok(rep.gamut.violations.length > 0);
});

test('auditRamp: gamut violation channel reporting (regression: first-in-RGB-order, not last)', () => {
  // A pure-red-hue ramp at high chroma clips the red channel primarily.
  // Under the previous sequential-if implementation, if green or blue also
  // clipped, the report would silently overwrite the red info. With else-if,
  // the first out-of-gamut channel in R,G,B iteration order is reported.
  const r = createSequentialRamp({
    from: { l: 0.40, c: 0.05, h: 25 },
    to:   { l: 0.65, c: 0.32, h: 25 },
    steps: 32
  });
  const rep = auditRamp(r);
  assert.ok(rep.gamut.violations.length > 0, 'expected out-of-gamut samples');
  // Every violation record must name a valid RGB channel string.
  for (const v of rep.gamut.violations) {
    assert.ok(
      v.channel === 'red' || v.channel === 'green' || v.channel === 'blue',
      'invalid channel string: ' + v.channel
    );
  }
  // For a red-hue clipping ramp, red should be the primary offender at least once.
  const redViolations = rep.gamut.violations.filter(v => v.channel === 'red');
  assert.ok(redViolations.length > 0, 'expected at least one red-channel violation for a red-hue clipping ramp');
});

// ----------------------------------------------------------------------------
// CVD
// ----------------------------------------------------------------------------

test('auditRamp: L-monotone ramp survives all three CVD simulations', () => {
  // A pure L ramp with no hue rotation should stay distinguishable under CVD
  // because luminance changes are preserved (roughly) by Machado matrices.
  const r = createSequentialRamp({
    from: { l: 0.20, c: 0.02, h: 90 },
    to:   { l: 0.90, c: 0.02, h: 90 },
    steps: 32
  });
  const rep = auditRamp(r);
  assert.equal(rep.cvd.protanopia, true);
  assert.equal(rep.cvd.deuteranopia, true);
  // Tritanopia may or may not pass depending on hue; this ramp is near-neutral so it should.
  assert.equal(rep.cvd.tritanopia, true);
});

// ----------------------------------------------------------------------------
// monotonicity violation detection
// ----------------------------------------------------------------------------

test('auditRamp: easeInOut curve keeps L monotone', () => {
  const r = createSequentialRamp({
    from: { l: 0.25, c: 0.10, h: 260 },
    to:   { l: 0.90, c: 0.10, h: 90 },
    curve: easeInOutQuad,
    steps: 64
  });
  const rep = auditRamp(r);
  assert.equal(rep.monotonic.passed, true);
});

test('auditRamp: decreasing L ramp is detected as decreasing', () => {
  const r = createSequentialRamp({
    from: { l: 0.90, c: 0.10, h: 260 },
    to:   { l: 0.25, c: 0.10, h: 90 },
    steps: 32
  });
  const rep = auditRamp(r);
  assert.equal(rep.monotonic.direction, 'decreasing');
  assert.equal(rep.monotonic.passed, true);
});

// ----------------------------------------------------------------------------
// APCA
// ----------------------------------------------------------------------------

test('auditRamp: high-contrast ramp has non-zero adjacent APCA values', () => {
  const r = createSequentialRamp({
    from: { l: 0.15, c: 0.05, h: 260 },
    to:   { l: 0.95, c: 0.05, h: 90 },
    steps: 8
  });
  const rep = auditRamp(r);
  // Total absolute contrast across the ramp should be substantial
  const total = rep.apca.adjacent.reduce((s, v) => s + Math.abs(v), 0);
  assert.ok(total > 20, 'expected substantial APCA activity, got ' + total);
});

test('auditRamp: rejects non-sequential ramp with TypeError', () => {
  const notASequential = { kind: 'diverging', lut: () => new Float64Array(0) };
  assert.throws(() => auditRamp(notASequential), TypeError);
});
