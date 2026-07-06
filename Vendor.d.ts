// @zakkster/lite-chartforge/vendor type definitions

import type { SequentialRamp, DivergingRamp, Categorical } from './Chartforge';

/** Any Chartforge output that can be fed to a vendor adapter. */
export type VendorInput =
  | SequentialRamp
  | DivergingRamp
  | Categorical
  | Float64Array;

/** `[t, hexColor]` where t is in [0, 1]. */
export type ColorStop = readonly [number, string];

/** `[r, g, b]` where each component is in [0, 1]. */
export type RgbTuple = readonly [number, number, number];

/**
 * Flat `#rrggbb` hex array. One entry per LUT stop.
 * Out-of-gamut stops are clamped in linear-sRGB. Run `compressGamut` first
 * for faithful output.
 */
export function toHexArray(rampOrSlab: VendorInput): string[];

/**
 * Array of `[t, hex]` stops with `t` in [0, 1], one per LUT stop.
 * Suitable for Plotly colorscales, Highcharts colorAxis.stops, etc.
 */
export function toColorStops(rampOrSlab: VendorInput): ColorStop[];

/**
 * Array of `[r, g, b]` tuples with each component in [0, 1]. Suitable
 * for matplotlib's ListedColormap or any RGB-tuple consumer.
 */
export function toRgbTuples(rampOrSlab: VendorInput): RgbTuple[];

/**
 * CSS `oklch(L% C h)` strings. Widest browser support since 2023 for
 * OKLCh-aware consumers that skip sRGB round-tripping.
 */
export function toOklchStrings(rampOrSlab: VendorInput): string[];
