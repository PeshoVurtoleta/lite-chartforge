// @zakkster/lite-chartforge/vendor
// Copyright (c) 2026 Zahary Shinikchiev <shinikchiev@yahoo.com>
// Released under the MIT License.

// Base vendor-export utilities. Convert Chartforge ramp output (raw OKLCh
// LUT slab) into the three color-format shapes that data-viz libraries
// consume:
//
//   1. Flat hex array         string[]                     (d3, ECharts)
//   2. Stops array            Array<[t, hex]>              (Plotly, Highcharts)
//   3. RGB tuples in [0, 1]   Array<[r, g, b]>             (matplotlib)
//
// Plus an OKLCh CSS-string form for OKLCh-aware consumers.
//
// Out-of-gamut colors are silently clamped to [0, 1] linear-sRGB before
// gamma encoding. This is a failsafe -- for faithful vendor output, run
// `compressGamut` (from ./repair) on the ramp first to bring stops into
// the target gamut without mangling L or h.

import {
  _extractSlab,
  _oklchToOklab,
  _oklabToLinearSrgb,
  _linearToSrgb
} from './Chartforge.js';

// ----------------------------------------------------------------------------
// hex conversion (zero-alloc inner path with caller-owned scratchpads)
// ----------------------------------------------------------------------------

// Pre-computed hex digit lookup avoids toString(16).padStart overhead.
const HEX = '0123456789abcdef';

function byteToHex_(v) {
  return HEX[(v >> 4) & 15] + HEX[v & 15];
}

// oklch -> hex string. Scratches are caller-owned. Clamps out-of-gamut.
function oklchToHex_(L, C, h, scratchLab, scratchRgb) {
  _oklchToOklab(L, C, h, scratchLab);
  _oklabToLinearSrgb(scratchLab[0], scratchLab[1], scratchLab[2], scratchRgb);
  const r = _linearToSrgb(scratchRgb[0]);
  const g = _linearToSrgb(scratchRgb[1]);
  const b = _linearToSrgb(scratchRgb[2]);
  // Round half-away-from-zero to 0..255. Math.round is fine for positive values.
  const R = Math.round(r * 255);
  const G = Math.round(g * 255);
  const B = Math.round(b * 255);
  return '#' + byteToHex_(R) + byteToHex_(G) + byteToHex_(B);
}

function oklchToOklchCss_(L, C, h) {
  // CSS oklch() function: L as percentage or [0,1], C as unitless, h as degrees.
  // Modern spec uses L as percentage 0-100%, but the [0,1] range is also
  // accepted. We emit percentages for widest browser compat.
  const lPct = (L * 100).toFixed(3);
  const cStr = C.toFixed(4);
  // Normalize h to [0, 360) so the CSS parser doesn't wrap unexpectedly.
  const hMod = ((h % 360) + 360) % 360;
  return 'oklch(' + lPct + '% ' + cStr + ' ' + hMod.toFixed(2) + ')';
}

// ----------------------------------------------------------------------------
// public utilities
// ----------------------------------------------------------------------------

/**
 * Convert a ramp (sequential, diverging, or categorical) or a raw slab into
 * an array of `#rrggbb` hex strings. Out-of-gamut stops are clamped in
 * linear-sRGB space; run compressGamut first for faithful output.
 */
export function toHexArray(rampOrSlab) {
  const slab = _extractSlab(rampOrSlab);
  const N = slab.length / 3;
  const scratchLab = new Float64Array(3);
  const scratchRgb = new Float64Array(3);
  const out = new Array(N);
  for (let i = 0; i < N; i++) {
    const j = 3 * i;
    out[i] = oklchToHex_(slab[j], slab[j + 1], slab[j + 2], scratchLab, scratchRgb);
  }
  return out;
}

/**
 * Convert a ramp into an array of `[t, hex]` stops. `t` in [0, 1], one
 * entry per LUT stop. Suitable for Plotly colorscales and Highcharts
 * colorAxis.stops.
 */
export function toColorStops(rampOrSlab) {
  const slab = _extractSlab(rampOrSlab);
  const N = slab.length / 3;
  const scratchLab = new Float64Array(3);
  const scratchRgb = new Float64Array(3);
  const out = new Array(N);
  const denom = N > 1 ? N - 1 : 1;
  for (let i = 0; i < N; i++) {
    const j = 3 * i;
    const t = N > 1 ? i / denom : 0;
    out[i] = [t, oklchToHex_(slab[j], slab[j + 1], slab[j + 2], scratchLab, scratchRgb)];
  }
  return out;
}

/**
 * Convert a ramp into an array of `[r, g, b]` tuples with each component
 * in [0, 1]. This is the shape matplotlib's ListedColormap consumes.
 * Out-of-gamut stops are clamped in linear-sRGB before sRGB gamma encoding.
 */
export function toRgbTuples(rampOrSlab) {
  const slab = _extractSlab(rampOrSlab);
  const N = slab.length / 3;
  const scratchLab = new Float64Array(3);
  const scratchRgb = new Float64Array(3);
  const out = new Array(N);
  for (let i = 0; i < N; i++) {
    const j = 3 * i;
    _oklchToOklab(slab[j], slab[j + 1], slab[j + 2], scratchLab);
    _oklabToLinearSrgb(scratchLab[0], scratchLab[1], scratchLab[2], scratchRgb);
    const r = _linearToSrgb(scratchRgb[0]);
    const g = _linearToSrgb(scratchRgb[1]);
    const b = _linearToSrgb(scratchRgb[2]);
    out[i] = [r, g, b];
  }
  return out;
}

/**
 * Convert a ramp into an array of CSS `oklch(L% C h)` strings. Useful for
 * consumers that render color-managed OKLCh directly (Safari 15.4+,
 * Chrome 111+, Firefox 113+) without going through sRGB.
 */
export function toOklchStrings(rampOrSlab) {
  const slab = _extractSlab(rampOrSlab);
  const N = slab.length / 3;
  const out = new Array(N);
  for (let i = 0; i < N; i++) {
    const j = 3 * i;
    out[i] = oklchToOklchCss_(slab[j], slab[j + 1], slab[j + 2]);
  }
  return out;
}

export {
  // Internal primitives, exported for the per-vendor subpaths and for
  // benchmarks/engine consumers. NOT part of the public API.
  oklchToHex_       as _oklchToHex,
  oklchToOklchCss_  as _oklchToOklchCss
};
