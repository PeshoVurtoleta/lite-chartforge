import type { VendorInput, ColorStop } from './Vendor';

export function toD3ColorArray(rampOrSlab: VendorInput): string[];
export function toD3Stops(rampOrSlab: VendorInput): ColorStop[];
export function toD3OklchArray(rampOrSlab: VendorInput): string[];
