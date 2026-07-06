import type { VendorInput } from './Vendor';

export interface EChartsVisualMap {
  inRange: { color: string[] };
}

export interface EChartsPiece {
  min: number;
  max: number;
  label: string;
  color: string;
}

export function toEChartsColorArray(rampOrSlab: VendorInput): string[];
export function toEChartsVisualMap(rampOrSlab: VendorInput): EChartsVisualMap;
export function toEChartsPieces(
  rampOrSlab: VendorInput,
  min?: number,
  max?: number,
  count?: number
): EChartsPiece[];
