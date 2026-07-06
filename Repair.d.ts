// @zakkster/lite-chartforge/repair type definitions
// Copyright (c) 2026 Zahary Shinikchiev <shinikchiev@yahoo.com>

import type { OklchColor, SequentialRamp, DivergingRamp } from './Chartforge';

export interface RepairOptions {
  /**
   * Output slab length in stops. Defaults to input slab length.
   * Ignored when `outSlab` is provided (size inferred from that buffer).
   */
  steps?: number;
  /**
   * Caller-owned output buffer of length `3 * Nout`. Pass this from a
   * reactive computation (e.g., a `computed()` wrapper driven by a 120Hz
   * slider) to preserve the zero-GC hot path across ticks. The function
   * writes into this buffer and returns it.
   */
  outSlab?: Float64Array;
  /**
   * Caller-owned scratch buffer for cumulative arc-length, length `>= Nin`.
   * Pair with `outSlab` in reactive callers to eliminate all allocations
   * on the repair path.
   */
  cumBuffer?: Float64Array;
  /**
   * Caller-owned OKLab scratch (length `>= 3`). Used by the deltaEok
   * cumulative walker in `equalizeDeltaE` / `equalizeDeltaEDiverging`.
   * Pass together with `outSlab` and `cumBuffer` for a truly zero-alloc
   * reactive path. Not used by `linearizeLightness*`.
   */
  scratchLabA?: Float64Array;
  /** Companion to `scratchLabA`. */
  scratchLabB?: Float64Array;
}

/**
 * Reparameterize a sequential ramp so output samples are evenly spaced in L.
 * Returns a fresh Float64Array LUT slab of size 3 * steps.
 *
 * Accepts either a sequential ramp (calls .lut() internally) or a raw
 * Float64Array LUT slab in OKLCh layout.
 *
 * @note If the input L is not monotone, the algorithm still produces output
 *   but samples cluster near reversals. Audit with `auditRamp` first.
 */
export function linearizeLightness(
  rampOrSlab: SequentialRamp | Float64Array,
  opts?: RepairOptions
): Float64Array;

/**
 * Reparameterize a sequential ramp so adjacent output stops have uniform
 * deltaEok (OKLab Euclidean distance). Returns a fresh Float64Array LUT slab.
 *
 * Accepts either a sequential ramp or a raw Float64Array LUT slab.
 */
export function equalizeDeltaE(
  rampOrSlab: SequentialRamp | Float64Array,
  opts?: RepairOptions
): Float64Array;

/**
 * Diverging counterpart to {@link linearizeLightness}: reparameterizes each
 * arm of a diverging ramp so L is evenly spaced within that arm. The mid
 * stop is the pivot -- L peaks (or dips) there and progresses linearly
 * toward each endpoint. Sequential-style whole-ramp linearization doesn't
 * apply to diverging because L trajectory isn't monotone across the mid.
 */
export function linearizeLightnessDiverging(
  rampOrSlab: DivergingRamp | Float64Array,
  opts?: RepairOptions
): Float64Array;

/**
 * Diverging counterpart to {@link equalizeDeltaE}: adjacent-stop deltaEok
 * uniform within each arm. Uniformity is per-arm; the mid stop is the pivot.
 */
export function equalizeDeltaEDiverging(
  rampOrSlab: DivergingRamp | Float64Array,
  opts?: RepairOptions
): Float64Array;

/**
 * Convert a raw OKLCh Float64Array LUT slab into an array of colors with
 * normalized hues. Companion to the repair kernels — turns the returned
 * slab into consumer-friendly {l, c, h} objects.
 */
export function swatchesFromSlab(slab: Float64Array): OklchColor[];

/** Target RGB gamut for chroma compression. */
export type GamutTarget = 'srgb' | 'p3' | 'rec2020';

export interface GamutCompressionOptions {
  /** Caller-owned output slab, length `3 * N`. Enables zero-GC reactive path. */
  outSlab?: Float64Array;
  /** Caller-owned OKLab scratch buffer, length `>= 3`. */
  scratchOklab?: Float64Array;
  /** Caller-owned linear-RGB scratch buffer, length `>= 3`. */
  scratchLinRgb?: Float64Array;
  /** Slack on the gamut boundary (linear-RGB units). Default `1e-4`. */
  epsilon?: number;
}

/**
 * Bring each stop of a sequential ramp into a target RGB gamut by reducing
 * chroma at constant L and h. Perceptually-correct alternative to R/G/B
 * clipping, which mangles L and h and invalidates any downstream
 * perceptual-uniformity work.
 *
 * Fixed 12-iteration binary search per stop (~0.024% chroma precision).
 * Constant per-stop timing for reactive UI scrubbing.
 *
 * For fully in-gamut AND perceptually uniform output, chain with
 * {@link equalizeDeltaE}:
 * ```ts
 * compressGamut(rawSlab, 'srgb', { outSlab: scratchA });
 * equalizeDeltaE(scratchA, { outSlab: finalSlab });
 * ```
 */
export function compressGamut(
  rampOrSlab: SequentialRamp | DivergingRamp | Float64Array,
  targetGamut?: GamutTarget,
  opts?: GamutCompressionOptions
): Float64Array;
