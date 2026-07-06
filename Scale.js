// @zakkster/lite-chartforge/scale
// Copyright (c) 2026 Zahary Shinikchiev <shinikchiev@yahoo.com>
// Released under the MIT License.

// Reactive value-to-color scale primitives. Bind a Chartforge ramp or
// categorical palette to a numeric domain, receive back a reactive
// `(value) => hexColor` function. Chart libraries that accept function-shaped
// color config (d3, ECharts callbacks, custom canvas renderers, and once its
// API is finalized, @zakkster/lite-charts) plug straight into these scales.
//
// The core reactive shape is:
//
//   const { scale } = createSequentialScale(ramp, { domain: [0, 100] });
//   effect(() => {
//     const fn = scale();          // subscribes to ramp and domain changes
//     for (const d of data) {
//       d.color = fn(d.value);     // fast, no signal reads inside the loop
//     }
//   });
//
// The computed returns a *closure* over the current signal values. Users
// grab the closure once per reactive tick, then apply it to many data
// points. This keeps the per-datapoint hot path free of signal reads and
// runs the reactive graph exactly once per input change.

import { signal, computed } from '@zakkster/lite-signal';
import { _oklchToOklab, _oklabToLinearSrgb, _linearToSrgb } from './Chartforge.js';
import { _oklchToHex } from './Vendor.js';

// ----------------------------------------------------------------------------
// helpers
// ----------------------------------------------------------------------------

// Sample an OKLCh slab at position t in [0, 1], writing to caller-owned
// scratches and returning the hex string. Endpoint short-circuits guarantee
// out[0] === in[0] and out[N-1] === in[N-1] byte-exact regardless of FP drift
// in the interp math (same rationale as reparameterizeByArcLength_ in Repair.js).
function sampleSlabAtT_(slab, t, scratchLab, scratchRgb) {
  const N = slab.length / 3;
  if (N === 0) return '#000000';
  if (N === 1) return _oklchToHex(slab[0], slab[1], slab[2], scratchLab, scratchRgb);
  if (t <= 0) {
    return _oklchToHex(slab[0], slab[1], slab[2], scratchLab, scratchRgb);
  }
  if (t >= 1) {
    const kEnd = 3 * (N - 1);
    return _oklchToHex(slab[kEnd], slab[kEnd + 1], slab[kEnd + 2], scratchLab, scratchRgb);
  }
  const pos = t * (N - 1);
  const i = Math.min(pos | 0, N - 2);
  const localT = pos - i;
  const j = 3 * i;
  const k = 3 * (i + 1);
  const L = slab[j]     + localT * (slab[k]     - slab[j]);
  const C = slab[j + 1] + localT * (slab[k + 1] - slab[j + 1]);
  const h = slab[j + 2] + localT * (slab[k + 2] - slab[j + 2]);
  return _oklchToHex(L, C, h, scratchLab, scratchRgb);
}

// ----------------------------------------------------------------------------
// sequential scale
// ----------------------------------------------------------------------------

/**
 * Build a reactive value-to-color scale over a sequential Chartforge ramp.
 * Given a value in [domainMin, domainMax], produces the corresponding hex
 * color. Reruns when the ramp, domain, or clamp setting changes.
 *
 * @param {SequentialRamp} ramp - source ramp
 * @param {Object} [opts]
 * @param {[number, number]} [opts.domain=[0, 1]] - value range mapped to LUT [0, 1]
 * @param {boolean} [opts.clamp=true] - clamp out-of-domain values to endpoints
 * @returns {{
 *   scale: Signal<(value: number) => string>,
 *   setDomain: (min: number, max: number) => void,
 *   setClamp: (v: boolean) => void,
 *   min: Signal<number>,
 *   max: Signal<number>,
 *   clamp: Signal<boolean>
 * }}
 */
export function createSequentialScale(ramp, opts) {
  const o = opts || {};
  const domain0 = o.domain || [0, 1];
  const $min = signal(domain0[0]);
  const $max = signal(domain0[1]);
  const $clamp = signal(o.clamp !== false);

  // Scratchpads allocated ONCE per scale, reused across every rerun of the
  // computed and every invocation of the returned closure. Kept in outer
  // scope so the computed doesn't reallocate on each dependency change.
  const scratchLab = new Float64Array(3);
  const scratchRgb = new Float64Array(3);

  const scale = computed(() => {
    const slab = ramp.lut();
    const min = $min();
    const max = $max();
    const clamp = $clamp();
    const span = max - min;

    return function sequentialScaleFn(value) {
      let t = span > 0 ? (value - min) / span : 0.5;
      if (clamp) {
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }
      return sampleSlabAtT_(slab, t, scratchLab, scratchRgb);
    };
  });

  return {
    scale,
    setDomain(min, max) { $min.set(min); $max.set(max); },
    setClamp(v) { $clamp.set(!!v); },
    min: $min,
    max: $max,
    clamp: $clamp
  };
}

// ----------------------------------------------------------------------------
// diverging scale
// ----------------------------------------------------------------------------

/**
 * Build a reactive value-to-color scale over a diverging ramp. Values below
 * `pivot` map into the ramp's left arm (LUT positions [0, 0.5]); values
 * above pivot map into the right arm (LUT positions [0.5, 1]). Asymmetric
 * domains produce asymmetric visual scaling per unit — d3.scaleDiverging
 * semantics.
 *
 * @param {DivergingRamp} ramp
 * @param {Object} [opts]
 * @param {[number, number]} [opts.domain=[-1, 1]]
 * @param {number} [opts.pivot=0]
 * @param {boolean} [opts.clamp=true]
 */
export function createDivergingScale(ramp, opts) {
  const o = opts || {};
  const domain0 = o.domain || [-1, 1];
  const $min = signal(domain0[0]);
  const $max = signal(domain0[1]);
  const $pivot = signal(o.pivot != null ? o.pivot : 0);
  const $clamp = signal(o.clamp !== false);

  const scratchLab = new Float64Array(3);
  const scratchRgb = new Float64Array(3);

  const scale = computed(() => {
    const slab = ramp.lut();
    const min = $min();
    const max = $max();
    const pivot = $pivot();
    const clamp = $clamp();
    const lowSpan  = pivot - min;
    const highSpan = max - pivot;

    return function divergingScaleFn(value) {
      let t;
      if (value <= pivot) {
        t = lowSpan > 0 ? 0.5 * (value - min) / lowSpan : 0;
      } else {
        t = highSpan > 0 ? 0.5 + 0.5 * (value - pivot) / highSpan : 1;
      }
      if (clamp) {
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
      }
      return sampleSlabAtT_(slab, t, scratchLab, scratchRgb);
    };
  });

  return {
    scale,
    setDomain(min, max) { $min.set(min); $max.set(max); },
    setPivot(v) { $pivot.set(v); },
    setClamp(v) { $clamp.set(!!v); },
    min: $min,
    max: $max,
    pivot: $pivot,
    clamp: $clamp
  };
}

// ----------------------------------------------------------------------------
// ordinal scale (categorical)
// ----------------------------------------------------------------------------

/**
 * Build a reactive index-to-color scale over a categorical Chartforge
 * palette. The returned function takes a numeric index and returns a hex
 * color; indices are wrapped modulo the palette length, so passing 12 to a
 * 6-color palette yields the same color as index 0.
 *
 * Non-integer indices are truncated. Negative indices are supported via
 * safe modulo.
 *
 * For key-based lookup (e.g., mapping series names to colors), users
 * maintain their own `Map<key, index>` outside the scale:
 *
 *   const colorMap = new Map();
 *   const { scale } = createOrdinalScale(palette);
 *   function colorFor(key) {
 *     if (!colorMap.has(key)) colorMap.set(key, colorMap.size);
 *     return scale()(colorMap.get(key));
 *   }
 *
 * This keeps the scale stateless and reactive-friendly.
 */
export function createOrdinalScale(palette) {
  const scratchLab = new Float64Array(3);
  const scratchRgb = new Float64Array(3);

  const scale = computed(() => {
    const slab = palette.colors();
    const N = slab.length / 3;

    return function ordinalScaleFn(index) {
      if (N === 0) return '#000000';
      const i0 = index | 0;
      // Safe modulo: handles negative indices without producing negatives.
      const i = ((i0 % N) + N) % N;
      const j = 3 * i;
      return _oklchToHex(slab[j], slab[j + 1], slab[j + 2], scratchLab, scratchRgb);
    };
  });

  return { scale };
}
