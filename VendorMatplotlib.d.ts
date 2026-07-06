import type { VendorInput, RgbTuple } from './Vendor';

export interface MatplotlibColormapJson {
  name: string;
  type: 'ListedColormap';
  colors: RgbTuple[];
}

export function toMatplotlibJson(
  rampOrSlab: VendorInput,
  name?: string
): MatplotlibColormapJson;

export function toMatplotlibPython(
  rampOrSlab: VendorInput,
  name?: string
): string;

export function toMatplotlibRgbTuples(rampOrSlab: VendorInput): RgbTuple[];
