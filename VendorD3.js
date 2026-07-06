// @zakkster/lite-chartforge/vendor/d3
// Copyright (c) 2026 Zahary Shinikchiev <shinikchiev@yahoo.com>
// Released under the MIT License.

// d3 adapters. d3-scale/d3-interpolate consume either a flat array of
// color strings or an interpolator function `(t) => color`. This file
// returns plain data -- no d3 peer dependency. Users pipe the arrays to
// their own d3 build:
//
//   const stops = toD3ColorArray(ramp);
//   const scale = d3.scaleSequential(d3.piecewise(d3.interpolateOklch, stops))
//                   .domain([0, 100]);
//
//   const range = toD3ColorArray(categorical);
//   const ordinalScale = d3.scaleOrdinal(range);

import { toHexArray, toColorStops, toOklchStrings } from './Vendor.js';

/**
 * Flat `#rrggbb` array for d3 scaleOrdinal/scaleQuantize `.range()` or
 * d3.piecewise(interpolate, stops). One entry per LUT stop.
 */
export function toD3ColorArray(rampOrSlab) {
  return toHexArray(rampOrSlab);
}

/**
 * `[t, hex]` stops for d3-scale's threshold-based scales. `t` in [0, 1].
 */
export function toD3Stops(rampOrSlab) {
  return toColorStops(rampOrSlab);
}

/**
 * CSS `oklch()` strings for d3 users who want color-managed rendering
 * without going through sRGB. Works with `d3.interpolateOklch` piecewise.
 */
export function toD3OklchArray(rampOrSlab) {
  return toOklchStrings(rampOrSlab);
}
