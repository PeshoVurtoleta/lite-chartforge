// @zakkster/lite-chartforge/vendor/plotly
// Copyright (c) 2026 Zahary Shinikchiev <shinikchiev@yahoo.com>
// Released under the MIT License.

// Plotly adapters. Plotly's continuous colorscale prop expects an array of
// `[t, cssColor]` stops with `t` in [0, 1]. Discrete traces use
// `layout.colorway` as a flat array of color strings.
//
//   const trace = { z: [...], type: 'heatmap',
//                   colorscale: toPlotlyColorscale(ramp) };
//   const layout = { colorway: toPlotlyColorway(categoricalPalette) };
//
// For diverging traces, users set `zmid` on the trace itself; the
// colorscale is still a simple `[t, color]` array pivoting at whatever the
// data-space midpoint requires.

import { toColorStops, toHexArray } from './Vendor.js';

/**
 * `[t, hex]` stops for Plotly's `colorscale` prop on heatmap/contour/etc.
 * `t` in [0, 1], one entry per LUT stop.
 */
export function toPlotlyColorscale(rampOrSlab) {
  return toColorStops(rampOrSlab);
}

/**
 * Flat hex array for Plotly's `layout.colorway` (discrete trace colors).
 * Best consumed from a categorical palette; passing a continuous ramp
 * yields per-LUT-stop colors which is usually more than a colorway wants.
 */
export function toPlotlyColorway(paletteOrSlab) {
  return toHexArray(paletteOrSlab);
}
