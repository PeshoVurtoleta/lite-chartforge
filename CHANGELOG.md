# Changelog

All notable changes to `@zakkster/lite-chartforge` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-07-07

Stable release. Six sessions of alpha work rolled together into a shipping
API. The core value proposition:

- **Design.** Reactive OKLCh ramp construction with hue-arc control,
  parametric curves from the ecosystem's easing libraries, and slab-backed
  storage for zero-GC sampling.
- **Audit.** CVD survival (Machado 2009 protanopia/deuteranopia/tritanopia),
  APCA contrast, gamut coverage across sRGB / Display-P3 / Rec2020, and
  monotonicity + uniformity checks with detailed violation records.
- **Repair.** Perceptually-correct kernels: `linearizeLightness`,
  `equalizeDeltaE`, and `compressGamut` (chroma-only, never RGB clipping).
  Per-arm variants for diverging ramps.
- **Export.** Adapters for d3, Plotly, ECharts, Highcharts, and matplotlib.
  Base utilities (`toHexArray`, `toColorStops`, `toRgbTuples`, `toOklchStrings`)
  cover any other consumer that takes plain data.
- **Scale.** Reactive value-to-color scale primitives that work with any
  chart library accepting `(value) => color` functions.

### Added in 1.0.0 (from alpha.6)

- **`./scale` subpath** — reactive scale primitives:
  - `createSequentialScale(ramp, opts)` — value in `[domainMin, domainMax]`
    mapped to a hex color via the ramp.
  - `createDivergingScale(ramp, opts)` — diverging map with `pivot`,
    d3.scaleDiverging semantics.
  - `createOrdinalScale(palette)` — categorical index-to-color with safe
    modulo wrapping.
  - All three return a `computed` signal whose current value is the
    `(value) => hex` closure. Grab the closure once per reactive tick,
    apply to many data points without further signal reads.
- **`./vendor/lite-charts` subpath** — thin naming-convenience adapter for
  `@zakkster/lite-charts` v1.4.0+. Provides `toLiteChartsColors`,
  `toLiteChartsOklchColors`, and `colorForSeries`. lite-charts consumes
  hex strings for the `color` config directly, so integration is
  vocabulary rather than transformation. Reactive coloring (e.g., heatmap
  cells) routes through the Scale primitives.
- **`demo/index.html`** — pro oscilloscope-themed 4-scene interactive
  showcase: design controls with live L/C/h waveforms, audit dashboard
  with gamut bars and APCA chart, repair pipeline with side-by-side
  comparison, 10-format export panel. Phosphor-green CRT theme, zero-alloc
  render loop, throttled telemetry updates. Runs from the package root
  via `npx serve .`; peer deps resolve from `esm.sh` at load time.
- **README rewritten** for the 1.0.0 shape: full pipeline walkthrough,
  subpath map, zero-GC contract documentation.

### Roadmap beyond 1.0.0

- **`./vendor/lite-charts`** — thin wrapper over Scale + Vendor primitives
  once `@zakkster/lite-charts`' color-config API is finalized.
- **SVG `<defs>` gradient emission** — for CSS-managed inline gradients.
- **CSS `@property --gradient-stops`** — for animatable gradient tokens.
- **ASE / Adobe swatch export** — .ase file emission for design tools.

### Peer dependencies

- `@zakkster/lite-signal` `^1.3.0`
- `@zakkster/lite-ease` `^1.1.0`

## Alpha history

The pre-release path is preserved below for reference on the reasoning
behind each design call.

## [1.0.0-alpha.6] - 2026-07-07

Session 4: vendor export layer. Adapters convert Chartforge output into
the specific data shapes that d3, Plotly, ECharts, Highcharts, and
matplotlib consume. Delivered as six subpath exports so consumers who
target one library never ship the others' formatting code.

### Added subpaths

- **`./vendor`** — base utilities exposing the three fundamental output
  shapes that cover every vendor:
  - `toHexArray(rampOrSlab)` -> `string[]` (`#rrggbb`)
  - `toColorStops(rampOrSlab)` -> `Array<[t, hex]>` with `t` in [0, 1]
  - `toRgbTuples(rampOrSlab)` -> `Array<[r, g, b]>` in [0, 1]
  - `toOklchStrings(rampOrSlab)` -> CSS `oklch(L% C h)` strings for
    OKLCh-aware consumers (Safari 15.4+, Chrome 111+, Firefox 113+).
- **`./vendor/d3`** — `toD3ColorArray`, `toD3Stops`, `toD3OklchArray`.
- **`./vendor/plotly`** — `toPlotlyColorscale`, `toPlotlyColorway`.
- **`./vendor/echarts`** — `toEChartsColorArray`, `toEChartsVisualMap`,
  `toEChartsPieces` (discrete piecewise visualMap).
- **`./vendor/highcharts`** — `toHighchartsStops`, `toHighchartsColors`.
- **`./vendor/matplotlib`** — `toMatplotlibJson`, `toMatplotlibPython`,
  `toMatplotlibRgbTuples`. Bridges JS to Python via serializable JSON or
  ready-to-paste Python source that constructs a `ListedColormap`.

### Internal changes to Chartforge.js

- `_extractSlab` and `_linearToSrgb` promoted to underscore exports for
  cross-file sharing between `/repair` and `/vendor`. Extractor now also
  accepts categorical palettes via `.colors()` in addition to ramps and
  raw Float64Array slabs.
- `Repair.js` dropped its local `extractSlab_` in favor of the shared
  import — no behaviour change.

### Design notes

- **Three shapes, not five.** Every one of the five target vendors consumes
  one of three fundamental data shapes (flat hex, `[t, hex]` stops, or
  RGB tuples). The per-vendor subpaths are thin re-exports with vendor-
  specific names; the actual conversion work lives once in `./vendor`.
- **No peer deps on d3/plotly/etc.** Adapters return plain data (arrays,
  objects, strings). Users bring their own charting library and pipe the
  output in. Consequences: (a) no version conflicts with user-picked
  library versions, (b) tree-shakeable at the JS bundle level -- unused
  vendor subpaths are dead code.
- **Clamping is a failsafe, not the recovery path.** Out-of-gamut colors
  are clamped to [0, 1] linear-sRGB before sRGB gamma encoding, avoiding
  NaN in `Math.pow` of negative numbers. This produces visible clipping
  though (a component pinned to 0 or 1). For faithful output, run
  `compressGamut` from `./repair` first -- it reduces chroma at constant
  L and h and preserves perceptual structure.
- **Hex encoding uses precomputed digit lookup.** `HEX[v >> 4] + HEX[v & 15]`
  beats `toString(16).padStart(2, '0')` measurably; noticeable when
  emitting a colorscale on every frame of a reactive slider.
- **Colorstop t = i / (N - 1) for all ramp kinds.** Diverging ramps pivot
  naturally at t=0.5 when count is odd. Vendors handle the mid-pivot
  semantics themselves (Plotly `zmid`, d3 `scaleDiverging.domain`), so
  the stops array stays a flat monotone [0, 1] progression.

### Real-world output sample

An 8-step viridis-adjacent ramp (L 0.20→0.90, C 0.10→0.18, h 280→100)
after `compressGamut('srgb')`:

```
#110841 #002d5d #004f69 #007179 #00957f #40b96a #a3d049 #fadf27
```

Deep purple through teal, green, and yellow — the entire viridis narrative
from a ramp designer built bottom-up in OKLCh with perceptual gamut
compression, no palette lookup tables involved.

### Peer dependencies

- Unchanged: `@zakkster/lite-signal` ^1.3.0, `@zakkster/lite-ease` ^1.1.0.

### Roadmap

- S5: `@zakkster/lite-charts` integration adapters + v1.0.0 ship.
- Follow-ups: SVG gradient defs export, CSS `@property --gradient-stops`
  emission, ASE / Adobe swatch export.

## [1.0.0-alpha.5] - 2026-07-07

Session 3.2: per-arm diverging repair kernels. Sequential arc-length algorithms
don't apply meaningfully to diverging ramps (L peaks/dips at the mid), so each
arm needs to be treated as its own reparameterization domain.

### Added

- **`linearizeLightnessDiverging(rampOrSlab, opts?)`** — per-arm counterpart
  to `linearizeLightness`. Each arm becomes evenly spaced in L, pivoting at
  the mid stop.
- **`equalizeDeltaEDiverging(rampOrSlab, opts?)`** — per-arm counterpart to
  `equalizeDeltaE`. Adjacent-stop deltaEok uniform within each arm.
- Both diverging kernels use `Float64Array.subarray()` for zero-copy views of
  each arm. The mid stop belongs to both arms and gets written by the
  endpoint short-circuits in `reparameterizeByArcLength_` from both sides
  with the same source value -- idempotent.
- **`compressGamut` now accepts diverging ramps.** Chroma compression is
  per-stop with zero adjacency dependency, so the same kernel applies
  cleanly to sequential, diverging, and categorical inputs. Previously the
  extractor threw on non-sequential kinds.

### Fixed

- **Hidden allocation in `equalizeDeltaE`.** `buildCumulativeDeltaE_` was
  allocating two `Float64Array(3)` scratches internally on every call --
  partially defeating the zero-GC reactive promise of the buffer-reuse opts
  added in alpha.2. Both scratches are now hoisted to opts (`scratchLabA`,
  `scratchLabB`); reactive callers who pass them along with `outSlab` and
  `cumBuffer` get a truly allocation-free equalize path. The same fix
  applies to `equalizeDeltaEDiverging`, which would have hit the leak
  twice per call otherwise.

### Design notes

- **Kind filtering.** `extractSlab_` now accepts an optional `allowedKind`
  filter. Sequential-only repairs pass `'sequential'`; diverging-only
  repairs pass `'diverging'`; `compressGamut` and `swatchesFromSlab` pass
  no filter (they're kind-agnostic). Raw `Float64Array` inputs bypass kind
  checks entirely -- users passing raw slabs are trusted to know what they
  have.
- **Mid-stop handling.** For a diverging slab with `Nin` stops, `midIn =
  floor((Nin-1)/2)`. Left arm spans indices 0..midIn (inclusive); right
  arm spans midIn..Nin-1. Odd `Nin` gives a clean center; even `Nin`
  places mid just left of center. Same convention as `auditDiverging`.
- **Empirical.** A 17-step easeInOut diverging ramp with COOL/MID/WARM
  endpoints has per-arm deltaEok CV of 0.554/0.557 (severely non-uniform).
  After `linearizeLightnessDiverging`: 0.039/0.012. After
  `equalizeDeltaEDiverging`: 0.003/0.001. Roughly two orders of magnitude
  improvement per arm.

### Peer dependencies

- Unchanged: `@zakkster/lite-signal` ^1.3.0, `@zakkster/lite-ease` ^1.1.0.

## [1.0.0-alpha.4] - 2026-07-07

Session 3.1: `compressGamut` — perceptually-correct gamut compression.
Reduces chroma at constant L and h until each stop fits a target RGB gamut.

### Added

- **`compressGamut(rampOrSlab, targetGamut?, opts?)`** in the `./repair`
  subpath. Bring each stop of a sequential ramp into `srgb` (default), `p3`,
  or `rec2020`. Locks L and h, reduces only C. Standard R/G/B clipping is
  destructive — it mangles L and h and invalidates any downstream
  perceptual-uniformity work; chroma-only reduction preserves the ramp's
  perceptual structure as far as it can within the target gamut.
- **Fixed-iteration binary search**, 12 steps per stop. 2^-12 ≈ 0.024%
  chroma precision. Fixed count means constant per-stop timing — critical
  for 60fps+ reactive scrubbing where you don't want frame rate to depend
  on where each swatch sits in gamut space. Every color-science primitive
  in the search takes caller-owned scratch buffers, so with all opts
  provided the whole compression path is zero-alloc.
- **`opts.epsilon`** — slack on the gamut boundary check, default `1e-4`.
  Nullish coalesce so a caller-passed `0` is respected (not silently
  replaced by the default).
- **`GamutTarget`** type export: `'srgb' | 'p3' | 'rec2020'`. Unknown
  targets throw `TypeError`.

### Internal changes to Chartforge.js

- New underscore-prefixed exports: `_M_LSRGB_TO_LP3`, `_M_LSRGB_TO_LR2020`,
  `_apply3x3`. Needed by `/repair` for chroma-only gamut compression. Same
  "not public API, may change in minor releases" caveat as the other
  underscore exports.

### Design notes

- **Chaining pattern.** Chroma reduction slightly shifts adjacent-stop
  deltaEok (chroma changed non-uniformly across the ramp), so consumers
  who want both in-gamut AND perceptually uniform output should pipeline
  `compressGamut` first, then `equalizeDeltaE`:

  ```js
  compressGamut(rawSlab, 'srgb', { outSlab: scratchA, ...scratches });
  equalizeDeltaE(scratchA, { outSlab: finalSlab, cumBuffer });
  ```

  Empirical: a linear-curve ramp with 62.5% sRGB coverage and CV=0 becomes
  100% sRGB with CV=0.049 after compression; then equalize brings CV down
  to 0.018 (2.7x closer to uniform than the disturbed post-compress state).
- **Interp drift after equalize.** Because the sRGB gamut boundary in
  OKLCh is non-convex, interpolating between two in-gamut stops can
  produce an out-of-gamut result. After a `compress -> equalize` pipeline,
  a small percentage of stops may fall marginally out of the target gamut
  (typically by less than 1e-3 in linear-RGB units). A second `compress`
  pass closes this if strict gamut coverage matters more than perceptual
  uniformity of the final output.
- **`bestC = 0` fallback.** Neutral gray (C = 0) at any L in [0, 1] is
  always in every RGB gamut, so it's a safe fallback if the 12-iteration
  search fails to find any in-gamut chroma. In practice this never fires
  for realistic ramps — the binary search always converges to a positive
  value.

### Peer dependencies

- Unchanged: `@zakkster/lite-signal` ^1.3.0, `@zakkster/lite-ease` ^1.1.0.

## [1.0.0-alpha.3] - 2026-07-07

Session 4 opening: peer on `@zakkster/lite-ease` for curves, drop the inline
`CURVES` object. Users get the full ecosystem (30 Penner curves +
composition helpers) instead of the six curves Chartforge bundled inline.

### Breaking changes

- **`CURVES` removed from public exports.** Migrate curve imports to
  `@zakkster/lite-ease`:

  ```js
  // Before (alpha.0 through alpha.2)
  import { createSequentialRamp, CURVES } from '@zakkster/lite-chartforge';
  const ramp = createSequentialRamp({ ..., curve: CURVES.easeInOut });

  // After (alpha.3+)
  import { createSequentialRamp } from '@zakkster/lite-chartforge';
  import { easeInOutQuad } from '@zakkster/lite-ease';
  const ramp = createSequentialRamp({ ..., curve: easeInOutQuad });
  ```

  Direct rename map for the six previous curves:

  | Old                  | New (from lite-ease) |
  | -------------------- | -------------------- |
  | `CURVES.linear`      | `linear`             |
  | `CURVES.easeIn`      | `easeInQuad`         |
  | `CURVES.easeOut`     | `easeOutQuad`        |
  | `CURVES.easeInOut`   | `easeInOutQuad`      |
  | `CURVES.sqrt`        | inline `(t) => Math.sqrt(t)` (not in lite-ease) |
  | `CURVES.square`      | `easeInQuad` (same math as `(t) => t * t`) |

  The `easeInOutQuad` in lite-ease is byte-exact to the previous inline
  formula across all t values.

### Added peer dependency

- **`@zakkster/lite-ease` ^1.1.0** — 30 Penner easings (10 families x 3
  variants) as tree-shakeable named exports, plus `clamp01`, `reverse`, and
  the v1.1 composition helpers (`mirror`, `chain`, `blend`, `scale`).
  Bundle impact is per-curve — bundlers strip unused exports. Users who only
  need `linear` and `easeInOutQuad` pay for exactly those two.

### Internal

- `Chartforge.js` imports `linear` from lite-ease and uses it as the
  default curve for all sequential and diverging constructors (both reactive
  and static twin variants). No other internal change.
- Line count: `Chartforge.js` at 936 (down from 945). Below the 1000-line
  single-file threshold.

### Peer dependencies

- `@zakkster/lite-signal` >= 1.3.0 < 2.0.0
- `@zakkster/lite-ease` >= 1.1.0 < 2.0.0 (new)

### Roadmap

- S4 proper: vendor export adapters (d3, Plotly, ECharts, matplotlib).
  Likely a subpath export `./vendor` or per-vendor subpaths.
- S3.1: per-arm diverging repair.

## [1.0.0-alpha.2] - 2026-07-06

Session 3: repair kernels. `linearizeLightness`, `equalizeDeltaE`, plus a
`swatchesFromSlab` consumption helper. Delivered as a new subpath export
`@zakkster/lite-chartforge/repair` so consumers who never repair pay no
code-size cost.

### Added

- **`linearizeLightness(rampOrSlab, opts?)`** — reparameterize a sequential
  ramp so its output stops are evenly spaced in L. Fixes bunched-in-the-middle
  progression from `easeInOut` and similar curves. Accepts either a sequential
  ramp (calls `.lut()` internally) or a raw Float64Array LUT slab.
- **`equalizeDeltaE(rampOrSlab, opts?)`** — reparameterize so adjacent stops
  have uniform deltaEok. This is the "perceptually uniform" repair — the eye
  sees equal steps between every pair.
- **`swatchesFromSlab(slab)`** — companion helper. Converts a raw OKLCh LUT
  slab into an array of `{l, c, h}` objects with normalized hues, so users
  don't have to reach for `_sampleSlab` after receiving a repair output.
- **`RepairOptions.steps`** — override output slab size; defaults to the
  input's stop count.

### Design notes

- Both kernels use the same underlying pattern: build a cumulative arc-length
  array over the input slab, then for each output index binary-search the
  cumulative array for the target arc position and interpolate. The two
  kernels differ only in the distance metric (`|dL|` vs deltaEok).
- Empirically: on a 16-step easeInOut ramp with adjacent-slab deltaEok CV
  of 0.5722, `equalizeDeltaE` produces output with CV of 0.0003 — three
  orders of magnitude uniformer.
- `@zakkster/lite-ease-lut` was on the roadmap as a peer dependency for the
  arc-length inversion primitive. It stayed off: the cumulative-then-invert
  flow needed here is ~30 lines total, and adding a peer for one algorithm
  doesn't pay for itself. Open to switching if the ease-lut API turns out to
  align.
- Diverging ramps are rejected (`TypeError`). Repairing a diverging ramp
  requires per-arm treatment across the mid, which is a follow-up.
- Repair kernels allocate their output slab plus a scratch cumulative array
  (both `Float64Array`, one-shot). Underlying primitives use caller-owned
  scratch buffers — the arc-length inversion loop is zero-alloc.

### Package structure

- New subpath export `./repair` maps to `Repair.js` / `Repair.d.ts`.
- Both files added to `package.json` `files[]`.
- Core `Chartforge.js` stays at 945 lines — below Zahary's 1000-line
  single-file threshold. Setting up subpath convention early so S4 (vendor
  exports) can follow the same pattern.

### Peer dependencies

- Unchanged: `@zakkster/lite-signal` >= 1.3.0 < 2.0.0.
- Ecosystem-compatible curves: the `curve` param accepts any `(t: number) => number`,
  so `@zakkster/lite-ease` (30 fixed Penner curves), `@zakkster/lite-ease-params`
  (tunable Back/Elastic/Bounce factories), and `@zakkster/lite-cubic-bezier`
  (CSS-compatible bezier runtime) all compose without any Chartforge changes.

### Review-round fixes (pre-publish)

- **Reactive allocation trap.** `linearizeLightness` and `equalizeDeltaE` previously
  allocated a fresh output slab and cumulative scratch buffer on every call. In a
  120Hz reactive loop wrapped in `computed()`, that was hundreds of Float64Array
  allocations per second — enough to jitter frames on legacy hardware. Both
  kernels now accept `opts.outSlab` and `opts.cumBuffer` for caller-owned
  buffer reuse. When `outSlab` is provided, `Nout` is inferred from its length
  (`opts.steps` is ignored to keep sizing consistent with the buffer). A frozen
  module-level `_EMPTY_OPTS` sentinel prevents `opts || {}` from re-introducing
  the allocation on no-opts calls.
- **FP endpoint drift.** `(total * i) / (Nout - 1)` at `i === Nout - 1` should
  evaluate to `total` exactly but can drift a ULP up (extrapolation past the
  endpoint) or down (endpoint under-shoot). Additionally, even at exact
  `localT === 1.0`, the interpolation formula `a + t*(b - a)` is not
  FP-exact — the subtraction `b - a` can round LSBs, and `a + (rounded)`
  won't recover `b`. Two-layer fix: (a) clamp `rawArc` to `total` inside the
  interior loop as a general defense against extrapolation, and (b) explicit
  endpoint copies at `i === 0` and `i === Nout - 1` for byte-exact preservation
  of the ramp's terminal colors. Regression test now confirms strict equality
  on all three OKLCh components across 11 different `steps` values.

### Roadmap

- S4: vendor export adapters (d3, Plotly, ECharts, Highcharts, matplotlib).
  Likely as another subpath export `./vendor`.
- S5: `@zakkster/lite-charts` integration adapters + v1.0.0 ship.

## [1.0.0-alpha.1] - 2026-07-06

Session 2: audit layer. `auditRamp`, `auditDiverging`, `auditCategorical`.

### Added

- **`auditRamp(ramp, opts?)`** — sequential ramp audit. Reports `monotonic`,
  `gamut`, `cvd`, `apca`.
- **`auditDiverging(ramp, opts?)`** — diverging ramp audit. Per-arm
  `monotonic.left` and `monotonic.right`; shared `gamut`, `cvd`, `apca`.
- **`auditCategorical(palette, opts?)`** — categorical palette audit.
  Reports `distinctness` (min/median pairwise deltaEok vs. target),
  `gamut`, `cvd`, `apca`.
- **`AuditOptions`**: `gamutEpsilon` (default 1e-4), `cvdThreshold`
  (retention ratio, default 0.5), `apcaThreshold` (default 0 = no auto-flag).
- **`AuditCategoricalOptions.minDeltaE`** — override the palette's stored
  target. OKLab units (~0.02 = just distinguishable, ~0.05 = clearly distinct).

### Inlined color-science primitives

- **OKLab / linear-sRGB conversions** (Bjorn Ottosson's matrices) —
  `_oklchToOklab`, `_oklabToLinearSrgb`, `_linearSrgbToOklab`.
- **`_deltaEok`** — Euclidean distance in OKLab.
- **Gamut conversion matrices** — `M_LSRGB_TO_LP3`, `M_LSRGB_TO_LR2020`
  (both D65 to D65).
- **Machado 2009 CVD simulation matrices** at severity 1.0 for
  Protanopia, Deuteranopia, Tritanopia. Applied in linear sRGB, round-tripped
  back to OKLab for deltaEok comparison.
- **APCA (SAPC-0.98G core)** — `_apcaContrast`, `_oklabToApcaY`. Full
  soft-clamp, dark-polarity, and low-contrast-clip semantics per the spec.

### Design notes

- CVD test semantics: **retention ratio**, not absolute deltaEok. For each
  adjacent pair, we compute `post-CVD deltaEok / pre-CVD deltaEok`. Values
  near 1 mean the CVD viewer perceives the ramp fully; values near 0 mean
  collapse. Default threshold 0.5 = "at least half the perceptual gradient
  is retained." Absolute deltaEok thresholds don't scale across ramps of
  different lengths and were rejected during S2 review.
- APCA on continuous ramps is **downsampled to `SWATCH_COUNT` (12) stops**
  before pairwise analysis. Adjacent-slab APCA on a fine LUT falls under
  SAPC-0.98G's low-contrast clip and yields all-zeros. Downsampling to
  swatch stride gives designers the contrast values they actually perceive.
  For categorical palettes, the full count is used since it's already
  swatch-sized.
- All violation records nest under their category (Zahary's S2 design call).
  UI panels for "Color Blindness", "Gamut Coverage", etc. read directly
  from `report.cvd.violations` etc. — no master-list filtering.
- Audit report allocations are one-shot; audits are called on demand, not
  in hot loops. The underlying color-science kernels are all zero-alloc
  (write into caller-owned scratch Float64Array(3) buffers). Machado /
  gamut / OKLab matrices are pre-allocated `Float64Array` constants.

### Review-round fixes (pre-publish)

- `auditCategorical` median computation: `Array.from(deltas).sort(cmp)` boxed
  every Float64 into a JS Number object (191 allocations for a 20-color
  palette). Switched to `deltas.slice().sort()` — typed-array `slice` clones
  at C++ level, and typed-array `sort` is numeric by default (no comparator
  needed) and operates in place without boxing.
- `auditGamut_` violation channel reporting: the previous chain of sequential
  `if` blocks silently overwrote earlier violations, so a color that clipped
  both red and blue would report only blue. Switched to `else if` — the first
  out-of-gamut channel in R,G,B iteration order is now reported consistently.
  Regression test added for a red-hue high-chroma ramp.

### Peer dependencies

- `@zakkster/lite-signal` >= 1.3.0 < 2.0.0 (unchanged from alpha.0)

### Roadmap

- S3: `linearizeLightness`, `equalizeDeltaE` repair kernels (uses
  `@zakkster/lite-ease-lut` for arc-length LUTs).
- S4: exports to d3, Plotly, ECharts, Highcharts, matplotlib.
- S5: `@zakkster/lite-charts` integration adapters + v1.0.0 ship.

## [1.0.0-alpha.0] - 2026-07-05

Initial development release (Session 1 of the Chartforge roadmap: ramp model + slabs).

### Review-round fixes (pre-publish)

- `sampleSlab` now clamps `i = Math.min(pos | 0, N - 2)` to defend against
  floating-point pathology where `t * (N - 1)` rounds to `N - 1`, which
  would previously read the slab out-of-bounds and produce NaN.
- Straight hue path is now a step function (`h = from.h` below the midpoint,
  `h = to.h` above) instead of a linear sweep through the desaturated zone.
  Sweeping hue while chroma is near zero produced faint muddy tints even
  though the visual chroma was low; the step collapses the transition to
  a single inter-slab span (~1/(N-1) wide) where chroma is already near
  zero. Same fix applies per-arm in diverging straight mode.
- `lut()`, `colors()`, `swatches()` documented with an explicit live-
  reference warning covering framework integration pitfalls (shallow-equality
  false negatives). Runtime behavior unchanged — the stable-identity
  mutation pattern matches ecosystem convention (hueforge's `createScale`).
- Hot-path spread audit: setters `setFrom` / `setTo` / `setLeft` / `setMid` /
  `setRight` no longer defensively copy the passed color object. Ownership
  transfers to the ramp; callers must not mutate after handing off. This
  matches the ecosystem zero-GC convention for pointer-handler code paths.
  Constructor spreads (one-time, cold) are preserved.
- Diverging `computed` no longer allocates a right-endpoint object per
  recompute in symmetric mode. Uses a closure-scoped scratch object mutated
  in place. Recompute path is now zero-alloc.

### Added

- `createSequentialRamp({ from, to, huePath, curve, steps })` — reactive OKLCH ramp
  built on a stable-identity `Float64Array(3 * steps)` LUT slab. Zero-GC sampling
  via `sample(t, out)`.
- `createDivergingRamp({ left, mid, right, symmetric, huePath, curve, steps })` —
  two-arm reactive OKLCH ramp. Symmetric mode mirrors L and C from left to right
  while preserving right hue.
- `createCategorical({ count, seed, l, c, minDeltaE })` — reactive discrete palette
  seeded with a golden-angle hue distribution and jittered L/C ranges via a
  mulberry32 PRNG. `at(i, out)` returns entry i into caller-owned storage. The
  `minDeltaE` option is stored but not enforced at generation time — enforcement
  is the responsibility of the audit (S2) and repair (S3) kernels.
- Static one-shot twins `sequentialRamp`, `divergingRamp`, `catPalette` that return
  allocating `OklchColor[]` arrays; suited for UI and one-shot use where the
  reactive lifecycle is unwanted.
- `CURVES` presets: `linear`, `easeIn`, `easeOut`, `easeInOut`, `sqrt`, `square`.
  Any `(t: number) => number` function is a valid curve.
- `HUE_PATHS` (`short` | `long` | `straight`). `straight` produces a V-shape
  chroma dip through zero at the midpoint of each arm, useful for
  through-neutral ramps.
- Hue values are stored UNWRAPPED in the LUT slab (may lie outside `[0, 360)`)
  so that linear interpolation between adjacent entries traces the requested
  arc. `sample()`, `swatches()`, and `at()` normalize hue on output; users
  reading `lut()` directly must normalize themselves.
- `swatches()` on sequential/diverging ramps returns a stable-identity 12-slot
  `OklchColor[]` array whose contents mutate on recompute — the same pattern
  used by `createScale` in `lite-hueforge`.
- Internal kernel exports (`_populateSequential`, `_populateDiverging`,
  `_populateCategorical`, `_sampleSlab`) available for benchmark harnesses and
  future engine consumers. NOT part of the public API; may change in minor
  releases without notice.

### Testing

- 60+ tests across `test/01-sequential.test.js`, `test/02-diverging.test.js`,
  and `test/03-categorical.test.js` using `node:test`.
- Zero-GC assertions run under `--expose-gc` with a 200 KB heap-delta budget
  over 100k `sample()` / `at()` calls. Under `node --test` without the flag,
  those cases degrade to smoke tests.

### Notes

- Slab layout is AoS: `[l0, c0, h0, l1, c1, h1, ...]`. Chosen over SoA for
  cache-friendly random-index sampling; both entries plus the interpolated
  neighbor fit in one cache line for `steps <= 256`.
- The reactive constructors intentionally hold NO effects. They compose only
  signals and computeds so that dropping the last reference is sufficient for
  cleanup. There is no `dispose()` method by design.
- `lite-ease-lut` integration is deferred to S3 (`equalizeDeltaE` arc-length
  reparameterization) where it replaces a hand-rolled scratch slab. Not needed
  in S1.

### Peer dependencies

- `@zakkster/lite-signal` >= 1.3.0 < 2.0.0

### Roadmap

- S2: `auditRamp`, `auditDiverging`, `auditCategorical` — monotonicity,
  uniformity CV, gamut coverage, CVD-preserved monotonicity, APCA annotation.
- S3: `linearizeLightness`, `equalizeDeltaE` repair kernels (uses
  `@zakkster/lite-ease-lut` for arc-length LUTs).
- S4: exports to d3, Plotly, ECharts, Highcharts, matplotlib JSON; reuse of
  hueforge token / GIMP / ASE formats for categorical.
- S5: integration adapters for `@zakkster/lite-charts` — series colors,
  heatmap bin colors, CSS-variable theme blocks.

[1.0.0-alpha.0]: https://github.com/PeshoVurtoleta/lite-chartforge/releases/tag/v1.0.0-alpha.0
