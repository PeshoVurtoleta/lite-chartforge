/*!
 * @zakkster/lite-chartforge type definitions
 * MIT (c) Zahary Shinikchiev <shinikchiev@yahoo.com>
 */

import type { Signal, Computed } from '@zakkster/lite-signal';

export type OklchColor = { l: number; c: number; h: number };
export type Curve = (t: number) => number;
export type HuePath = 'short' | 'long' | 'straight';
export type RampKind = 'sequential' | 'diverging' | 'categorical';
export type Range = number | [number, number];

// ----------------------------------------------------------------------------

export interface SequentialRampInit {
  from: OklchColor;
  to: OklchColor;
  huePath?: HuePath;
  curve?: Curve;
  steps?: number;
}

export interface SequentialRamp {
  readonly kind: 'sequential';
  /**
   * Tracking accessor over the Float64Array LUT slab, layout
   * `[l0, c0, h0, l1, c1, h1, ...]`. Hue values are stored UNWRAPPED
   * (may lie outside `[0, 360)`) so linear interpolation across the LUT
   * traces the requested arc. Consumers reading the slab directly must
   * normalize hue on output; `sample(t, out)` and `swatches()` do this
   * automatically. The Float64Array identity is stable across recomputes
   * when `steps` is unchanged. Marked `equals: () => false` so downstream
   * reactive readers re-run on every recompute.
   *
   * @warning The returned Float64Array is a LIVE reference into the ramp's
   * internal storage. Do NOT cache it — its contents mutate on recompute.
   */
  lut: Computed<Float64Array>;
  /** Write into caller-owned `out` and return it. Zero-GC on hot paths. */
  sample(t: number, out: OklchColor): OklchColor;
  /**
   * Tracking accessor returning a stable-identity 12-slot swatch array.
   *
   * @warning The returned array is a LIVE reference into the ramp's internal
   * storage; its object contents mutate on every recompute and the array
   * identity does NOT change. Reactive UI frameworks (React, Vue, Solid)
   * using shallow equality will silently miss updates if the result is
   * stored in framework state directly. To snapshot for framework state,
   * use `swatches().map(c => ({ ...c }))`. To react to changes, subscribe
   * via `swatches.subscribe(fn)` or read inside an `effect(...)`.
   */
  swatches: Computed<ReadonlyArray<OklchColor>>;
  from: Signal<OklchColor>;
  to: Signal<OklchColor>;
  huePath: Signal<HuePath>;
  curve: Signal<Curve>;
  steps: Signal<number>;
  /**
   * Replace the `from` endpoint. The passed color object is stored by
   * reference (no defensive copy on this hot path). Do NOT mutate the
   * passed object after handing it off — mutation will not trigger
   * reactivity and the ramp's LUT will silently drift.
   */
  setFrom(v: OklchColor): void;
  /** See {@link SequentialRamp.setFrom} for the ownership-transfer contract. */
  setTo(v: OklchColor): void;
  setHuePath(v: HuePath): void;
  setCurve(v: Curve): void;
  setSteps(v: number): void;
}

export function createSequentialRamp(initial: SequentialRampInit): SequentialRamp;

// ----------------------------------------------------------------------------

export interface DivergingRampInit {
  left: OklchColor;
  mid: OklchColor;
  right: OklchColor;
  symmetric?: boolean;
  huePath?: HuePath;
  curve?: Curve;
  steps?: number;
}

export interface DivergingRamp {
  readonly kind: 'diverging';
  /**
   * See {@link SequentialRamp.lut} for slab layout and live-reference caveat.
   */
  lut: Computed<Float64Array>;
  sample(t: number, out: OklchColor): OklchColor;
  /**
   * See {@link SequentialRamp.swatches} for the live-reference caveat that
   * applies to reactive UI framework consumers.
   */
  swatches: Computed<ReadonlyArray<OklchColor>>;
  left: Signal<OklchColor>;
  mid: Signal<OklchColor>;
  right: Signal<OklchColor>;
  symmetric: Signal<boolean>;
  huePath: Signal<HuePath>;
  curve: Signal<Curve>;
  steps: Signal<number>;
  /** See {@link SequentialRamp.setFrom} for the ownership-transfer contract. */
  setLeft(v: OklchColor): void;
  /** See {@link SequentialRamp.setFrom} for the ownership-transfer contract. */
  setMid(v: OklchColor): void;
  /** See {@link SequentialRamp.setFrom} for the ownership-transfer contract. */
  setRight(v: OklchColor): void;
  setSymmetric(v: boolean): void;
  setHuePath(v: HuePath): void;
  setCurve(v: Curve): void;
  setSteps(v: number): void;
}

export function createDivergingRamp(initial: DivergingRampInit): DivergingRamp;

// ----------------------------------------------------------------------------

export interface CategoricalInit {
  count: number;
  seed?: number;
  l?: Range;
  c?: Range;
  /** Best-effort minimum pairwise deltaEok. Stored only; enforced by audits (S2) and repairs (S3). */
  minDeltaE?: number;
}

export interface Categorical {
  readonly kind: 'categorical';
  /**
   * Tracking accessor over the palette color slab, layout
   * `[l0, c0, h0, l1, c1, h1, ...]`. Same live-reference caveat as
   * {@link SequentialRamp.lut}: do NOT cache the returned Float64Array.
   */
  colors: Computed<Float64Array>;
  /** Read palette entry `i` into caller-owned `out`. Zero-GC. */
  at(i: number, out: OklchColor): OklchColor;
  seed: Signal<number>;
  count: Signal<number>;
  l: Signal<[number, number]>;
  c: Signal<[number, number]>;
  minDeltaE: Signal<number>;
  setSeed(v: number): void;
  setCount(v: number): void;
  setL(v: Range): void;
  setC(v: Range): void;
  setMinDeltaE(v: number): void;
}

export function createCategorical(initial: CategoricalInit): Categorical;

// ----------------------------------------------------------------------------
// static (one-shot allocating) twins
// ----------------------------------------------------------------------------

export function sequentialRamp(opts: SequentialRampInit): OklchColor[];
export function divergingRamp(opts: DivergingRampInit): OklchColor[];
export function catPalette(opts: CategoricalInit): OklchColor[];

// ============================================================================
// AUDIT LAYER (S2)
// ============================================================================

export interface AuditGamutReport {
  /** Fraction of samples in [0, 1] linear-sRGB (D65). */
  srgb: number;
  /** Fraction in linear Display-P3 (D65). */
  p3: number;
  /** Fraction in linear Rec2020 (D65). */
  rec2020: number;
  violations: Array<{
    index: number;
    space: 'srgb';
    channel: 'red' | 'green' | 'blue';
    value: number;
  }>;
}

export interface AuditCVDReport {
  /** True iff all adjacent pairs retain the required deltaEok ratio under this CVD. */
  protanopia: boolean;
  deuteranopia: boolean;
  tritanopia: boolean;
  violations: Array<{
    index: number;
    type: 'protanopia' | 'deuteranopia' | 'tritanopia';
    /** Ratio of post-CVD adjacent deltaEok to pre-CVD, in [0, 1]. */
    retention: number;
  }>;
}

export interface AuditAPCAReport {
  /** APCA Lc between adjacent swatch stops (positive = dark on light). */
  adjacent: number[];
  violations: Array<{ index: number; lc: number; detail: string }>;
}

export interface AuditMonotonicReport {
  passed: boolean;
  direction: 'increasing' | 'decreasing' | 'flat';
  /** Coefficient of variation of adjacent deltaEok. Lower is more uniform. */
  deltaE_cv: number;
  violations: Array<{ index: number; detail: string }>;
}

export interface AuditRampReport {
  monotonic: AuditMonotonicReport;
  gamut: AuditGamutReport;
  cvd: AuditCVDReport;
  apca: AuditAPCAReport;
}

export interface AuditDivergingReport {
  monotonic: {
    left: AuditMonotonicReport;
    right: AuditMonotonicReport;
  };
  gamut: AuditGamutReport;
  cvd: AuditCVDReport;
  apca: AuditAPCAReport;
}

export interface AuditCategoricalReport {
  distinctness: {
    /** Minimum pairwise deltaEok across all C(count, 2) pairs. */
    minDeltaE: number;
    /** Median pairwise deltaEok. */
    medianDeltaE: number;
    /** Target used for pass/fail (from opts.minDeltaE or palette.minDeltaE()). */
    target: number;
    passed: boolean;
    violations: Array<{ a: number; b: number; deltaE: number }>;
  };
  gamut: AuditGamutReport;
  cvd: AuditCVDReport;
  apca: AuditAPCAReport;
}

export interface AuditOptions {
  /** Slack for gamut boundary check (linear-RGB units). Default 1e-4. */
  gamutEpsilon?: number;
  /**
   * Minimum retention ratio (post-CVD / pre-CVD adjacent deltaEok) for CVD
   * pass. Default 0.5.
   */
  cvdThreshold?: number;
  /** Minimum |APCA Lc| for adjacent-swatch pass. Default 0 (no auto-flag). */
  apcaThreshold?: number;
}

export interface AuditCategoricalOptions extends AuditOptions {
  /**
   * Minimum pairwise deltaEok target (OKLab units, ~0.02 = just distinguishable,
   * ~0.05 = clearly distinct). Overrides the palette's stored minDeltaE().
   */
  minDeltaE?: number;
}

export function auditRamp(ramp: SequentialRamp, opts?: AuditOptions): AuditRampReport;
export function auditDiverging(ramp: DivergingRamp, opts?: AuditOptions): AuditDivergingReport;
export function auditCategorical(palette: Categorical, opts?: AuditCategoricalOptions): AuditCategoricalReport;

// ----------------------------------------------------------------------------
// constants
// ----------------------------------------------------------------------------

export const HUE_PATHS: ReadonlyArray<HuePath>;
export const RAMP_KINDS: ReadonlyArray<RampKind>;
export const DEFAULT_STEPS: number;
export const DEFAULT_SEED: number;
export const SWATCH_COUNT: number;
