// @zakkster/lite-chartforge/scale type definitions

import type { Signal } from '@zakkster/lite-signal';
import type { SequentialRamp, DivergingRamp, Categorical } from './Chartforge';

/** Reactive scale function: subscribes to input signals via `computed`. */
export type ScaleFn<T> = (value: T) => string;

// ----------------------------------------------------------------------------
// sequential
// ----------------------------------------------------------------------------

export interface SequentialScaleOptions {
  /** Value range mapped to LUT positions [0, 1]. Default `[0, 1]`. */
  domain?: [number, number];
  /** Clamp out-of-domain values to endpoints. Default `true`. */
  clamp?: boolean;
}

export interface SequentialScaleHandle {
  /** Reactive signal whose current value is the color-mapping function. */
  scale: Signal<ScaleFn<number>>;
  setDomain(min: number, max: number): void;
  setClamp(v: boolean): void;
  min: Signal<number>;
  max: Signal<number>;
  clamp: Signal<boolean>;
}

export function createSequentialScale(
  ramp: SequentialRamp,
  opts?: SequentialScaleOptions
): SequentialScaleHandle;

// ----------------------------------------------------------------------------
// diverging
// ----------------------------------------------------------------------------

export interface DivergingScaleOptions {
  /** Full value range. Default `[-1, 1]`. */
  domain?: [number, number];
  /** Value that maps to LUT position 0.5. Default `0`. */
  pivot?: number;
  /** Clamp out-of-domain values. Default `true`. */
  clamp?: boolean;
}

export interface DivergingScaleHandle {
  scale: Signal<ScaleFn<number>>;
  setDomain(min: number, max: number): void;
  setPivot(v: number): void;
  setClamp(v: boolean): void;
  min: Signal<number>;
  max: Signal<number>;
  pivot: Signal<number>;
  clamp: Signal<boolean>;
}

export function createDivergingScale(
  ramp: DivergingRamp,
  opts?: DivergingScaleOptions
): DivergingScaleHandle;

// ----------------------------------------------------------------------------
// ordinal (categorical)
// ----------------------------------------------------------------------------

export interface OrdinalScaleHandle {
  scale: Signal<ScaleFn<number>>;
}

export function createOrdinalScale(palette: Categorical): OrdinalScaleHandle;
