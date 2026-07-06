import type { VendorInput, ColorStop } from './Vendor';

export function toPlotlyColorscale(rampOrSlab: VendorInput): ColorStop[];
export function toPlotlyColorway(paletteOrSlab: VendorInput): string[];
