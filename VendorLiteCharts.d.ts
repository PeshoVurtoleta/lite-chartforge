import type { VendorInput } from './Vendor';

export function toLiteChartsColors(paletteOrSlab: VendorInput): string[];
export function toLiteChartsOklchColors(paletteOrSlab: VendorInput): string[];
export function colorForSeries(paletteOrSlab: VendorInput, index: number): string;
