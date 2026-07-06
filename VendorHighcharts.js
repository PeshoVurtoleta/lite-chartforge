// @zakkster/lite-chartforge/vendor/highcharts
// Copyright (c) 2026 Zahary Shinikchiev <shinikchiev@yahoo.com>
// Released under the MIT License.

// Highcharts adapters. Continuous heatmaps consume `colorAxis.stops` as
// `[[t, cssColor], ...]`; discrete series consume `colors` as flat arrays.
//
//   Highcharts.chart('container', {
//     colorAxis: { stops: toHighchartsStops(ramp), min: 0, max: 100 },
//     ...
//   });

import { toColorStops, toHexArray } from './Vendor.js';

/**
 * `[t, hex]` stops for Highcharts colorAxis. `t` in [0, 1], one per LUT stop.
 */
export function toHighchartsStops(rampOrSlab) {
  return toColorStops(rampOrSlab);
}

/**
 * Flat hex array for the chart-level `colors` array (discrete series colors).
 */
export function toHighchartsColors(paletteOrSlab) {
  return toHexArray(paletteOrSlab);
}
