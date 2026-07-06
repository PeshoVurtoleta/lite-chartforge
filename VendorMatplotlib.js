// @zakkster/lite-chartforge/vendor/matplotlib
// Copyright (c) 2026 Zahary Shinikchiev <shinikchiev@yahoo.com>
// Released under the MIT License.

// matplotlib adapters. Chartforge is a JS package; matplotlib is Python.
// The bridge is data: emit either JSON-serializable RGB tuples that the
// Python side ingests, or a ready-to-paste Python source snippet that
// constructs a ListedColormap.
//
// Typical workflow:
//   Node:    fs.writeFileSync('cmap.py', toMatplotlibPython(ramp, 'viridis_lite'));
//   Python:  import cmap; ax.imshow(data, cmap=cmap.viridis_lite)
//
// Or ship the JSON to Python and materialize there:
//   Node:    fs.writeFileSync('cmap.json', JSON.stringify(toMatplotlibJson(ramp, 'viridis_lite')));
//   Python:  import json
//            from matplotlib.colors import ListedColormap
//            data = json.load(open('cmap.json'))
//            cmap = ListedColormap(data['colors'], name=data['name'])

import { toRgbTuples } from './Vendor.js';

/**
 * JSON-serializable colormap payload: `{ name, type, colors }` where
 * `colors` is `Array<[r, g, b]>` with each component in [0, 1].
 * Type is `'ListedColormap'` matching matplotlib.colors.ListedColormap.
 */
export function toMatplotlibJson(rampOrSlab, name = 'lite_chartforge_cmap') {
  return {
    name,
    type: 'ListedColormap',
    colors: toRgbTuples(rampOrSlab)
  };
}

/**
 * Python source string that constructs a matplotlib ListedColormap. Paste
 * or write directly to a `.py` file. Uses `.repr` formatting for tuples
 * so the output is Python-syntax valid.
 */
export function toMatplotlibPython(rampOrSlab, name = 'lite_chartforge_cmap') {
  const tuples = toRgbTuples(rampOrSlab);
  const rows = tuples.map(function (t) {
    return '    (' +
      t[0].toFixed(6) + ', ' +
      t[1].toFixed(6) + ', ' +
      t[2].toFixed(6) + ')';
  }).join(',\n');
  return (
    'from matplotlib.colors import ListedColormap\n\n' +
    name + ' = ListedColormap([\n' + rows + '\n], name=' + JSON.stringify(name) + ')\n'
  );
}

/**
 * Raw `[r, g, b]` tuples in [0, 1]. Underlying shape shared with all
 * matplotlib output forms.
 */
export function toMatplotlibRgbTuples(rampOrSlab) {
  return toRgbTuples(rampOrSlab);
}
