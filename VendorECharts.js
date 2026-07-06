// @zakkster/lite-chartforge/vendor/echarts
// Copyright (c) 2026 Zahary Shinikchiev <shinikchiev@yahoo.com>
// Released under the MIT License.

// ECharts adapters. Continuous visualMap uses `inRange.color` as a flat
// array of hex strings. Discrete "piecewise" visualMap consumes a `pieces`
// array of `{min, max, label, color}` objects.
//
//   const option = {
//     visualMap: {
//       type: 'continuous',
//       min: 0, max: 100,
//       inRange: { color: toEChartsColorArray(ramp) }
//     }
//   };

import { toHexArray } from './Vendor.js';

/**
 * Flat hex array. Drop into `option.visualMap.inRange.color`.
 */
export function toEChartsColorArray(rampOrSlab) {
  return toHexArray(rampOrSlab);
}

/**
 * Convenience wrapper: returns a full `inRange` object shaped for the
 * ECharts visualMap prop. `option.visualMap = { ...toEChartsVisualMap(ramp) }`.
 */
export function toEChartsVisualMap(rampOrSlab) {
  return { inRange: { color: toHexArray(rampOrSlab) } };
}

/**
 * Discrete `pieces` array for the piecewise visualMap type. Splits the
 * domain [min, max] into `count` equal-width bins, one per LUT stop.
 * If `count` isn't provided, uses the ramp's stop count.
 */
export function toEChartsPieces(rampOrSlab, min = 0, max = 1, count) {
  const colors = toHexArray(rampOrSlab);
  const N = count != null ? count : colors.length;
  const step = (max - min) / N;
  const pieces = new Array(N);
  for (let i = 0; i < N; i++) {
    const lo = min + i * step;
    const hi = min + (i + 1) * step;
    // Sample the color array at the corresponding position.
    const cIdx = Math.min(colors.length - 1, Math.round(i * (colors.length - 1) / Math.max(1, N - 1)));
    pieces[i] = {
      min: lo,
      max: hi,
      label: lo.toFixed(2) + ' - ' + hi.toFixed(2),
      color: colors[cIdx]
    };
  }
  return pieces;
}
