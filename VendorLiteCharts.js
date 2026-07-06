// @zakkster/lite-chartforge/vendor/lite-charts
// Copyright (c) 2026 Zahary Shinikchiev <shinikchiev@yahoo.com>
// Released under the MIT License.

// @zakkster/lite-charts adapters. lite-charts' `color` / `series[].color`
// config takes a CSS color string (hex, oklch, css var, or named); its
// signal-native reactivity threads through Chartforge's signal-native ramps
// without any bridging. This file provides the naming conveniences.
//
// Single-color config:
//
//   const [primary] = toLiteChartsColors(categoricalPalette);
//   createLineChart({ data, x: 't', y: 'v', color: primary });
//
// Multi-series config:
//
//   const colors = toLiteChartsColors(categoricalPalette);
//   createLineChart({
//     series: rawSeries.map((s, i) => ({
//       ...s,
//       color: colors[i % colors.length]
//     }))
//   });
//
// Reactive heatmap cell coloring (Scale primitives thread here directly):
//
//   import { createSequentialScale } from '@zakkster/lite-chartforge/scale';
//   const { scale } = createSequentialScale(ramp, { domain: [0, 100] });
//   effect(() => {
//     const fn = scale();
//     const colored = data.map(row => ({ ...row, color: fn(row.value) }));
//     heatmap.data.set(colored);
//   });

import { toHexArray, toOklchStrings } from './Vendor.js';

/**
 * Palette (or ramp) -> array of hex strings for series-level color config.
 * Alias of `toHexArray` under a lite-charts-specific name for discoverability.
 */
export function toLiteChartsColors(paletteOrSlab) {
  return toHexArray(paletteOrSlab);
}

/**
 * Palette (or ramp) -> array of CSS oklch() strings. Use when the
 * host page has color-managed rendering enabled and you want to skip
 * the sRGB round-trip. Works in Safari 15.4+, Chrome 111+, Firefox 113+.
 */
export function toLiteChartsOklchColors(paletteOrSlab) {
  return toOklchStrings(paletteOrSlab);
}

/**
 * Index-safe series color picker. Returns the i-th color from the palette,
 * wrapping modulo the palette length. Handles negative indices safely.
 *
 *   const c = colorForSeries(palette, seriesIndex);
 *   createLineChart({ ..., color: c });
 */
export function colorForSeries(paletteOrSlab, index) {
  const arr = toHexArray(paletteOrSlab);
  const N = arr.length;
  if (N === 0) return '#000000';
  const i0 = index | 0;
  const i = ((i0 % N) + N) % N;
  return arr[i];
}
