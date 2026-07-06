import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  createSequentialRamp,
  createDivergingRamp,
  createCategorical
} from '../Chartforge.js';

import {
  toHexArray,
  toColorStops,
  toRgbTuples,
  toOklchStrings
} from '../Vendor.js';

import { toD3ColorArray, toD3Stops, toD3OklchArray } from '../VendorD3.js';
import { toPlotlyColorscale, toPlotlyColorway } from '../VendorPlotly.js';
import {
  toEChartsColorArray,
  toEChartsVisualMap,
  toEChartsPieces
} from '../VendorECharts.js';
import { toHighchartsStops, toHighchartsColors } from '../VendorHighcharts.js';
import {
  toMatplotlibJson,
  toMatplotlibPython,
  toMatplotlibRgbTuples
} from '../VendorMatplotlib.js';
import {
  toLiteChartsColors,
  toLiteChartsOklchColors,
  colorForSeries
} from '../VendorLiteCharts.js';

// ----------------------------------------------------------------------------
// fixtures
// ----------------------------------------------------------------------------

const BLUE = { l: 0.20, c: 0.10, h: 260 };
const YELLOW = { l: 0.90, c: 0.10, h: 90 };

function makeSequential(steps = 32) {
  return createSequentialRamp({ from: BLUE, to: YELLOW, steps });
}

function makeDiverging(steps = 33) {
  return createDivergingRamp({
    left: BLUE,
    mid: { l: 0.95, c: 0.02, h: 90 },
    right: { l: 0.35, c: 0.15, h: 25 },
    steps
  });
}

function makeCategorical(count = 8) {
  return createCategorical({ count, seed: 42, l: 0.65, c: 0.10 });
}

// ----------------------------------------------------------------------------
// base Vendor.js (./vendor)
// ----------------------------------------------------------------------------

test('toHexArray: returns N hex strings for an N-stop ramp', () => {
  const arr = toHexArray(makeSequential(12));
  assert.equal(arr.length, 12);
  for (const c of arr) {
    assert.match(c, /^#[0-9a-f]{6}$/, 'not a valid hex string: ' + c);
  }
});

test('toHexArray: accepts diverging ramps', () => {
  const arr = toHexArray(makeDiverging(17));
  assert.equal(arr.length, 17);
  assert.match(arr[0], /^#[0-9a-f]{6}$/);
  assert.match(arr[16], /^#[0-9a-f]{6}$/);
});

test('toHexArray: accepts categorical palettes', () => {
  const arr = toHexArray(makeCategorical(8));
  assert.equal(arr.length, 8);
});

test('toHexArray: accepts raw Float64Array slabs', () => {
  const slab = new Float64Array([0.5, 0.1, 90, 0.7, 0.05, 200]);
  const arr = toHexArray(slab);
  assert.equal(arr.length, 2);
  assert.match(arr[0], /^#[0-9a-f]{6}$/);
  assert.match(arr[1], /^#[0-9a-f]{6}$/);
});

test('toColorStops: t values span [0, 1] with even spacing', () => {
  const stops = toColorStops(makeSequential(5));
  assert.equal(stops.length, 5);
  assert.equal(stops[0][0], 0);
  assert.equal(stops[4][0], 1);
  assert.ok(Math.abs(stops[2][0] - 0.5) < 1e-12);
  for (const s of stops) {
    assert.equal(typeof s[0], 'number');
    assert.match(s[1], /^#[0-9a-f]{6}$/);
  }
});

test('toRgbTuples: components in [0, 1]', () => {
  const tuples = toRgbTuples(makeSequential(16));
  assert.equal(tuples.length, 16);
  for (const t of tuples) {
    assert.equal(t.length, 3);
    for (const c of t) {
      assert.ok(c >= 0 && c <= 1, 'component out of [0, 1]: ' + c);
    }
  }
});

test('toOklchStrings: CSS oklch() format', () => {
  const strs = toOklchStrings(makeSequential(4));
  assert.equal(strs.length, 4);
  for (const s of strs) {
    assert.match(s, /^oklch\([\d.]+% [\d.]+ [\d.]+\)$/, 'malformed oklch string: ' + s);
  }
});

test('toHexArray: known reference — pure white and pure black', () => {
  // OKLCh L=1, C=0, h=0 should encode to pure white.
  // OKLCh L=0, C=0, h=0 should encode to pure black.
  const slab = new Float64Array([1, 0, 0, 0, 0, 0]);
  const arr = toHexArray(slab);
  assert.equal(arr[0], '#ffffff');
  assert.equal(arr[1], '#000000');
});

// ----------------------------------------------------------------------------
// vendor subpaths — d3
// ----------------------------------------------------------------------------

test('VendorD3: toD3ColorArray shape matches toHexArray', () => {
  const r = makeSequential(12);
  assert.deepEqual(toD3ColorArray(r), toHexArray(r));
});

test('VendorD3: toD3Stops shape matches toColorStops', () => {
  const r = makeSequential(12);
  assert.deepEqual(toD3Stops(r), toColorStops(r));
});

test('VendorD3: toD3OklchArray returns oklch CSS strings', () => {
  const arr = toD3OklchArray(makeSequential(6));
  assert.equal(arr.length, 6);
  for (const s of arr) assert.match(s, /^oklch\(/);
});

// ----------------------------------------------------------------------------
// vendor subpaths — Plotly
// ----------------------------------------------------------------------------

test('VendorPlotly: toPlotlyColorscale is [t, hex] stops in [0, 1]', () => {
  const scale = toPlotlyColorscale(makeSequential(9));
  assert.equal(scale.length, 9);
  assert.equal(scale[0][0], 0);
  assert.equal(scale[8][0], 1);
  for (const stop of scale) {
    assert.match(stop[1], /^#[0-9a-f]{6}$/);
  }
});

test('VendorPlotly: toPlotlyColorway on categorical', () => {
  const cw = toPlotlyColorway(makeCategorical(6));
  assert.equal(cw.length, 6);
});

// ----------------------------------------------------------------------------
// vendor subpaths — ECharts
// ----------------------------------------------------------------------------

test('VendorECharts: toEChartsColorArray flat hex array', () => {
  const arr = toEChartsColorArray(makeSequential(8));
  assert.equal(arr.length, 8);
  assert.match(arr[0], /^#[0-9a-f]{6}$/);
});

test('VendorECharts: toEChartsVisualMap wraps color array in inRange', () => {
  const vm = toEChartsVisualMap(makeSequential(8));
  assert.ok(vm.inRange);
  assert.equal(vm.inRange.color.length, 8);
});

test('VendorECharts: toEChartsPieces produces bin objects with min/max/color', () => {
  const pieces = toEChartsPieces(makeSequential(5), 0, 100);
  assert.equal(pieces.length, 5);
  assert.equal(pieces[0].min, 0);
  assert.equal(pieces[4].max, 100);
  for (const p of pieces) {
    assert.ok(typeof p.min === 'number');
    assert.ok(typeof p.max === 'number');
    assert.ok(p.max > p.min);
    assert.match(p.color, /^#[0-9a-f]{6}$/);
    assert.equal(typeof p.label, 'string');
  }
});

test('VendorECharts: toEChartsPieces custom count downsamples', () => {
  const pieces = toEChartsPieces(makeSequential(20), 0, 1, 5);
  assert.equal(pieces.length, 5);
});

// ----------------------------------------------------------------------------
// vendor subpaths — Highcharts
// ----------------------------------------------------------------------------

test('VendorHighcharts: toHighchartsStops shape', () => {
  const stops = toHighchartsStops(makeSequential(7));
  assert.equal(stops.length, 7);
  assert.equal(stops[0][0], 0);
  assert.equal(stops[6][0], 1);
});

test('VendorHighcharts: toHighchartsColors flat hex array', () => {
  const arr = toHighchartsColors(makeCategorical(5));
  assert.equal(arr.length, 5);
});

// ----------------------------------------------------------------------------
// vendor subpaths — matplotlib
// ----------------------------------------------------------------------------

test('VendorMatplotlib: toMatplotlibJson shape', () => {
  const j = toMatplotlibJson(makeSequential(8), 'viridis_lite');
  assert.equal(j.name, 'viridis_lite');
  assert.equal(j.type, 'ListedColormap');
  assert.equal(j.colors.length, 8);
  for (const c of j.colors) {
    assert.equal(c.length, 3);
    for (const v of c) assert.ok(v >= 0 && v <= 1);
  }
});

test('VendorMatplotlib: toMatplotlibJson default name', () => {
  const j = toMatplotlibJson(makeSequential(4));
  assert.equal(j.name, 'lite_chartforge_cmap');
});

test('VendorMatplotlib: toMatplotlibPython produces valid Python syntax', () => {
  const src = toMatplotlibPython(makeSequential(6), 'my_cmap');
  // Must reference ListedColormap import
  assert.ok(src.includes('from matplotlib.colors import ListedColormap'));
  assert.ok(src.includes('my_cmap = ListedColormap('));
  // Should have 6 tuple rows
  const tupleCount = (src.match(/\(\d/g) || []).length;
  assert.equal(tupleCount, 6, 'expected 6 tuple rows in Python source');
  // Name properly quoted for Python string
  assert.ok(src.includes("name=\"my_cmap\""));
});

test('VendorMatplotlib: toMatplotlibRgbTuples matches toRgbTuples', () => {
  const r = makeSequential(6);
  assert.deepEqual(toMatplotlibRgbTuples(r), toRgbTuples(r));
});

// ----------------------------------------------------------------------------
// integration — pipeline compressGamut -> vendor export
// ----------------------------------------------------------------------------

test('vendor: hex output of an out-of-gamut ramp is not #000000 or #ffffff for all stops (clamping is failsafe, not primary)', async () => {
  // Even without compressGamut, hex output shouldn't be all-black or all-white.
  // Clamping preserves at least SOME structure.
  const r = createSequentialRamp({
    from: { l: 0.40, c: 0.06, h: 25 },
    to:   { l: 0.85, c: 0.30, h: 25 },
    steps: 32
  });
  const arr = toHexArray(r);
  const uniqueCount = new Set(arr).size;
  assert.ok(uniqueCount > 10, 'expected varied hex output even with clamping; got ' + uniqueCount + ' unique');
});

test('vendor: post-compressGamut ramp produces varied, valid hex output', async () => {
  const { compressGamut } = await import('../Repair.js');
  const r = createSequentialRamp({
    from: { l: 0.40, c: 0.06, h: 25 },
    to:   { l: 0.85, c: 0.30, h: 25 },
    steps: 32
  });
  const compressed = compressGamut(r, 'srgb');
  const arr = toHexArray(compressed);
  assert.equal(arr.length, 32);
  for (const c of arr) {
    assert.match(c, /^#[0-9a-f]{6}$/);
    assert.notEqual(c, '#000000', 'unexpected pure black stop after compression');
  }
});

// ----------------------------------------------------------------------------
// vendor subpaths — lite-charts
// ----------------------------------------------------------------------------

test('VendorLiteCharts: toLiteChartsColors alias matches toHexArray', () => {
  const pal = makeCategorical(6);
  assert.deepEqual(toLiteChartsColors(pal), toHexArray(pal));
});

test('VendorLiteCharts: colorForSeries wraps modulo palette length', () => {
  const pal = makeCategorical(4);
  const c0 = colorForSeries(pal, 0);
  const c4 = colorForSeries(pal, 4);
  const c8 = colorForSeries(pal, 8);
  assert.equal(c0, c4);
  assert.equal(c0, c8);
});

test('VendorLiteCharts: colorForSeries handles negative indices safely', () => {
  const pal = makeCategorical(5);
  const c0 = colorForSeries(pal, 0);
  const cNeg5 = colorForSeries(pal, -5);
  assert.equal(c0, cNeg5);
});

test('VendorLiteCharts: toLiteChartsOklchColors returns oklch() strings', () => {
  const arr = toLiteChartsOklchColors(makeCategorical(4));
  assert.equal(arr.length, 4);
  for (const s of arr) assert.match(s, /^oklch\(/);
});

// ----------------------------------------------------------------------------
// input validation
// ----------------------------------------------------------------------------

test('vendor: rejects garbage input with TypeError', () => {
  assert.throws(() => toHexArray(null), TypeError);
  assert.throws(() => toColorStops(42), TypeError);
  assert.throws(() => toRgbTuples('nope'), TypeError);
});
