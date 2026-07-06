# chartforge oscilloscope demo

A phosphor-green CRT-themed interactive showcase of `@zakkster/lite-chartforge`.
Four scenes covering the full pipeline: design → audit → repair → export.

## Run

The demo is a single self-contained HTML file with an ES module importmap.
Peer dependencies (`@zakkster/lite-signal`, `@zakkster/lite-ease`) resolve
from `esm.sh` at page load. Chartforge itself is imported via relative paths
from the parent directory, so serve from the package root:

```
cd lite-chartforge/
npx serve .
```

Then open `http://localhost:3000/demo/` (or whatever port `serve` picks).

## Scenes

- **Design.** Nine reactive controls (from/to L, C, h; huePath; curve;
  steps). Live gradient bar + L/C/h waveforms on canvas oscilloscope. Live
  audit readout in the right panel.
- **Audit.** Gamut coverage bars for sRGB / P3 / Rec2020, CVD retention
  pass/fail per Machado variant, APCA adjacent-swatch contrast bar chart,
  full violation report.
- **Repair.** Three-checkbox pipeline (compressGamut / linearizeLightness /
  equalizeDeltaE). Side-by-side raw vs. repaired gradients with metric
  comparison.
- **Export.** Ten output formats: hex, OKLCh, stops, RGB tuples, Plotly,
  d3, ECharts, Highcharts, matplotlib Python, lite-charts. Copy button.

## Zero-GC notes

The demo honours the ecosystem's zero-alloc conventions on hot paths:

- DOM lookups cached at module init in `$`-prefixed constants.
- Canvas rendering reuses pre-allocated `Float64Array(3)` scratches for
  every OKLCh -> sRGB conversion.
- `textContent` updates throttled to ~10 Hz to avoid layout thrash on
  every slider tick.
- Pointer events (`change` / `input`) rather than mouse events.
- Flat module code with prefixed names; no self-calling IIFEs.
- Precomputed hex digit lookup for byte-to-hex conversion.

The visible allocations (audit report objects, export string outputs) are
one-shot per reactive update -- consistent with the audit/vendor layer
design: cold-path allocation is fine, hot-path allocation is not.
