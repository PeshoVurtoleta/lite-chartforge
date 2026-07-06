import type { VendorInput, ColorStop } from './Vendor';

export function toHighchartsStops(rampOrSlab: VendorInput): ColorStop[];
export function toHighchartsColors(paletteOrSlab: VendorInput): string[];
