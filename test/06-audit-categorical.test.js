import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createCategorical,
  auditCategorical
} from '../Chartforge.js';

// ----------------------------------------------------------------------------
// happy path — distinctness measures
// ----------------------------------------------------------------------------

test('auditCategorical: report shape', () => {
  const p = createCategorical({ count: 8, seed: 42 });
  const rep = auditCategorical(p);
  assert.ok(rep.distinctness);
  assert.ok(typeof rep.distinctness.minDeltaE === 'number');
  assert.ok(typeof rep.distinctness.medianDeltaE === 'number');
  assert.ok(typeof rep.distinctness.target === 'number');
  assert.ok(typeof rep.distinctness.passed === 'boolean');
  assert.ok(Array.isArray(rep.distinctness.violations));
  assert.ok(rep.gamut);
  assert.ok(rep.cvd);
  assert.ok(rep.apca);
});

test('auditCategorical: minDeltaE stored on palette is used as default target', () => {
  const p = createCategorical({ count: 6, seed: 1, minDeltaE: 25 });
  const rep = auditCategorical(p);
  assert.equal(rep.distinctness.target, 25);
});

test('auditCategorical: opts.minDeltaE overrides the palette-stored target', () => {
  const p = createCategorical({ count: 6, seed: 1, minDeltaE: 25 });
  const rep = auditCategorical(p, { minDeltaE: 10 });
  assert.equal(rep.distinctness.target, 10);
});

test('auditCategorical: median deltaE lies between min and max plausibly', () => {
  const p = createCategorical({ count: 12, seed: 7 });
  const rep = auditCategorical(p);
  assert.ok(rep.distinctness.medianDeltaE >= rep.distinctness.minDeltaE);
});

// ----------------------------------------------------------------------------
// violation detection
// ----------------------------------------------------------------------------

test('auditCategorical: high target flags many violations', () => {
  // With uniform L=C and only golden-angle hue variation, adjacent hues yield
  // moderate deltaEok. Set an absurdly high target and expect all pairs to violate.
  const p = createCategorical({ count: 6, seed: 1, l: 0.65, c: 0.10 });
  const rep = auditCategorical(p, { minDeltaE: 999 });
  const totalPairs = 6 * 5 / 2;
  assert.equal(rep.distinctness.passed, false);
  assert.equal(rep.distinctness.violations.length, totalPairs);
});

test('auditCategorical: low target has fewer or no violations', () => {
  const p = createCategorical({ count: 6, seed: 1, l: 0.65, c: 0.10 });
  const rep = auditCategorical(p, { minDeltaE: 0.001 });
  assert.equal(rep.distinctness.violations.length, 0);
  assert.equal(rep.distinctness.passed, true);
});

test('auditCategorical: violation records identify both indices', () => {
  const p = createCategorical({ count: 4, seed: 1, l: 0.65, c: 0.05 });
  const rep = auditCategorical(p, { minDeltaE: 999 });
  const v = rep.distinctness.violations[0];
  assert.ok(typeof v.a === 'number');
  assert.ok(typeof v.b === 'number');
  assert.ok(v.a < v.b);
  assert.ok(typeof v.deltaE === 'number');
});

// ----------------------------------------------------------------------------
// gamut and CVD sections
// ----------------------------------------------------------------------------

test('auditCategorical: modest chroma palette fits sRGB well', () => {
  const p = createCategorical({ count: 8, seed: 5, l: 0.60, c: 0.08 });
  const rep = auditCategorical(p);
  assert.ok(rep.gamut.srgb >= 0.95);
});

test('auditCategorical: CVD section reports three boolean pass flags', () => {
  const p = createCategorical({ count: 8, seed: 42 });
  const rep = auditCategorical(p);
  assert.ok(typeof rep.cvd.protanopia === 'boolean');
  assert.ok(typeof rep.cvd.deuteranopia === 'boolean');
  assert.ok(typeof rep.cvd.tritanopia === 'boolean');
});

// ----------------------------------------------------------------------------
// error handling
// ----------------------------------------------------------------------------

test('auditCategorical: rejects sequential ramps with TypeError', () => {
  const notCat = { kind: 'sequential', colors: () => new Float64Array(0) };
  assert.throws(() => auditCategorical(notCat), TypeError);
});
