// @zakkster/lite-chartforge/repair
// Copyright (c) 2026 Zahary Shinikchiev <shinikchiev@yahoo.com>
// Released under the MIT License.

// Repair kernels for sequential ramps. Both perform arc-length
// reparameterization: sample the input LUT, compute a cumulative distance
// under some metric, then produce an output LUT whose samples are uniformly
// spaced along that arc. The two kernels differ only in the distance metric:
//
//   linearizeLightness  --  metric = |dL| in OKLab
//   equalizeDeltaE      --  metric = deltaEok in OKLab
//
// Both return a fresh Float64Array LUT slab. Repair is a one-shot data
// transformation; call it inside a `computed(() => linearizeLightness(ramp))`
// if you want reactive-repaired output.
//
// Repair kernels take either a ramp (calls .lut() internally) or a raw
// Float64Array slab.

import {
  _oklchToOklab,
  _oklabToLinearSrgb,
  _deltaEok,
  _apply3x3,
  _M_LSRGB_TO_LP3,
  _M_LSRGB_TO_LR2020,
  _extractSlab
} from './Chartforge.js';

// Frozen, module-shared empty-opts sentinel. Using `opts || {}` inline would
// allocate a fresh object on every no-opts call and defeat the very trap the
// opts.outSlab / opts.cumBuffer plumbing is designed to close.
const _EMPTY_OPTS = Object.freeze({});

// ----------------------------------------------------------------------------
// helpers
// ----------------------------------------------------------------------------

function normalizeHue(h) {
  const r = h % 360;
  return r < 0 ? r + 360 : r;
}

// Given a cumulative arc-length array `cum` over `inSlab`, produce an output
// slab of Nout entries uniformly spaced along the arc. Hues interp linearly
// in the raw slab-h domain, which stays coherent because the source ramp's
// populate kernel already emitted them along a single path (see notes in the
// core CHANGELOG on long-arc hue paths — the slab may contain unnormalized
// values, and that's fine here; consumers normalize on read).
function reparameterizeByArcLength_(out, Nout, inSlab, cum) {
  const Nin = inSlab.length / 3;
  const total = cum[Nin - 1];

  if (total < 1e-12) {
    // Degenerate: no arc-length variation. Broadcast the first entry.
    for (let i = 0; i < Nout; i++) {
      const j = 3 * i;
      out[j]     = inSlab[0];
      out[j + 1] = inSlab[1];
      out[j + 2] = inSlab[2];
    }
    return;
  }

  for (let i = 0; i < Nout; i++) {
    const j = 3 * i;

    // Explicit endpoint copies. The arc-length algorithm produces
    // out[endpoint] === in[endpoint] mathematically (localT = 0 at start,
    // 1 at end), but `a + t*(b - a)` is not FP-exact at t=1 -- the
    // subtraction b-a can round LSBs and the sum won't recover b. Copying
    // both endpoints from the input slab guarantees byte-exact preservation
    // of the ramp's terminal colors regardless of Nout.
    if (i === 0) {
      out[j]     = inSlab[0];
      out[j + 1] = inSlab[1];
      out[j + 2] = inSlab[2];
      continue;
    }
    if (i === Nout - 1) {
      const kEnd = 3 * (Nin - 1);
      out[j]     = inSlab[kEnd];
      out[j + 1] = inSlab[kEnd + 1];
      out[j + 2] = inSlab[kEnd + 2];
      continue;
    }

    // Interior stops: clamp targetArc to `total` as a general defense
    // against FP drift in (total * i) / (Nout - 1). Redundant for i ===
    // Nout - 1 (handled above), harmless for smaller i.
    const rawArc = (total * i) / (Nout - 1);
    const targetArc = rawArc < total ? rawArc : total;

    // Binary search cum[] for the interval containing targetArc.
    // Invariant: cum[lo] <= targetArc, cum[hi] > targetArc (or hi = Nin - 1).
    let lo = 0, hi = Nin - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cum[mid] <= targetArc) lo = mid;
      else hi = mid;
    }

    const segLen = cum[hi] - cum[lo];
    const localT = segLen > 1e-12 ? (targetArc - cum[lo]) / segLen : 0;
    const k0 = 3 * lo;
    const k1 = 3 * hi;
    out[j]     = inSlab[k0]     + localT * (inSlab[k1]     - inSlab[k0]);
    out[j + 1] = inSlab[k0 + 1] + localT * (inSlab[k1 + 1] - inSlab[k0 + 1]);
    out[j + 2] = inSlab[k0 + 2] + localT * (inSlab[k1 + 2] - inSlab[k0 + 2]);
  }
}

function buildCumulativeL_(inSlab, cum) {
  const Nin = inSlab.length / 3;
  cum[0] = 0;
  for (let i = 1; i < Nin; i++) {
    cum[i] = cum[i - 1] + Math.abs(inSlab[3 * i] - inSlab[3 * (i - 1)]);
  }
}

function buildCumulativeDeltaE_(inSlab, cum, labA, labB) {
  const Nin = inSlab.length / 3;
  cum[0] = 0;
  _oklchToOklab(inSlab[0], inSlab[1], inSlab[2], labA);
  for (let i = 1; i < Nin; i++) {
    const k = 3 * i;
    _oklchToOklab(inSlab[k], inSlab[k + 1], inSlab[k + 2], labB);
    cum[i] = cum[i - 1] + _deltaEok(labA[0], labA[1], labA[2], labB[0], labB[1], labB[2]);
    labA[0] = labB[0]; labA[1] = labB[1]; labA[2] = labB[2];
  }
}

// ----------------------------------------------------------------------------
// public repair kernels
// ----------------------------------------------------------------------------

// Reparameterize a sequential ramp so its output samples are evenly spaced
// in L. Useful when a curve (e.g., easeInOut) has produced a bunched-in-the-
// middle L progression; the returned slab moves those middle stops out to
// where equal-L increments demand.
//
// Behavior on non-monotone L: the algorithm uses cumulative |dL|, so it
// still produces an output but samples cluster around any L reversals.
// Audit the ramp with `auditRamp` first; a non-monotone input is almost
// certainly a design error that repair can't paper over.
//
// For reactive callers (e.g., wrapped in `computed(() => linearize(ramp))`),
// pass `opts.outSlab` and `opts.cumBuffer` to reuse caller-owned buffers
// across ticks. This preserves the zero-GC hot path for a 120Hz slider.
// Sizes: outSlab.length must be 3 * Nout, cumBuffer.length must be >= Nin.
export function linearizeLightness(rampOrSlab, opts) {
  const inSlab = _extractSlab(rampOrSlab, 'sequential');
  const Nin = inSlab.length / 3;
  if (Nin < 2) {
    return new Float64Array(inSlab);
  }
  const o = opts || _EMPTY_OPTS;
  const Nout = o.outSlab ? (o.outSlab.length / 3) : (o.steps || Nin);
  const out = o.outSlab || new Float64Array(3 * Nout);
  const cum = o.cumBuffer || new Float64Array(Nin);
  buildCumulativeL_(inSlab, cum);
  reparameterizeByArcLength_(out, Nout, inSlab, cum);
  return out;
}

// Reparameterize a sequential ramp so adjacent output stops have uniform
// deltaEok (OKLab Euclidean distance). This is the "perceptually uniform"
// repair: the eye sees equal steps between every adjacent pair.
//
// For reactive callers, pass `opts.outSlab` and `opts.cumBuffer` to reuse
// caller-owned buffers across ticks. See {@link linearizeLightness}.
export function equalizeDeltaE(rampOrSlab, opts) {
  const inSlab = _extractSlab(rampOrSlab, 'sequential');
  const Nin = inSlab.length / 3;
  if (Nin < 2) {
    return new Float64Array(inSlab);
  }
  const o = opts || _EMPTY_OPTS;
  const Nout = o.outSlab ? (o.outSlab.length / 3) : (o.steps || Nin);
  const out = o.outSlab || new Float64Array(3 * Nout);
  const cum = o.cumBuffer || new Float64Array(Nin);
  // Small Float64Array(3) scratches for the cumulative-deltaEok walk. These
  // are hoisted into caller-provided opts so a reactive-loop caller with
  // outSlab/cumBuffer/scratchLabA/scratchLabB set has a truly zero-alloc path.
  const scratchLabA = o.scratchLabA || new Float64Array(3);
  const scratchLabB = o.scratchLabB || new Float64Array(3);
  buildCumulativeDeltaE_(inSlab, cum, scratchLabA, scratchLabB);
  reparameterizeByArcLength_(out, Nout, inSlab, cum);
  return out;
}

// Convert a raw OKLCh Float64Array LUT slab into an array of {l, c, h}
// objects with normalized hues. Companion helper to the repair kernels, so
// users don't have to reach for `_sampleSlab` after receiving a slab.
export function swatchesFromSlab(slab) {
  if (!(slab instanceof Float64Array)) {
    throw new TypeError('swatchesFromSlab expects a Float64Array');
  }
  const N = slab.length / 3;
  const out = new Array(N);
  for (let i = 0; i < N; i++) {
    const j = 3 * i;
    out[i] = {
      l: slab[j],
      c: slab[j + 1],
      h: normalizeHue(slab[j + 2])
    };
  }
  return out;
}

// ----------------------------------------------------------------------------
// diverging repair (S3.2)
// ----------------------------------------------------------------------------

// Per-arm arc-length reparameterization for diverging ramps. Splits the
// input slab into left arm (indices 0..midIn) and right arm (midIn..end),
// then runs the sequential arc-length algorithm on each arm using
// zero-copy Float64Array views. The mid stop belongs to both arms and is
// written by both endpoint copies -- same value from the same source, so
// idempotent. Same cum buffer is reused across arms since arm A completes
// before arm B starts.
function repairDivergingArc_(inSlab, out, Nout, buildCumulative, cum, labA, labB) {
  const Nin = inSlab.length / 3;
  const midIn  = Math.floor((Nin  - 1) / 2);
  const midOut = Math.floor((Nout - 1) / 2);
  const leftIn  = midIn  + 1;
  const rightIn = Nin - midIn;
  const leftOut  = midOut + 1;
  const rightOut = Nout - midOut;

  // Left arm: 0..midIn (inclusive). Views into inSlab, out, cum.
  const leftInSlab  = inSlab.subarray(0, 3 * leftIn);
  const leftOutSlab = out.subarray(0, 3 * leftOut);
  const leftCum     = cum.subarray(0, leftIn);
  if (labA) buildCumulative(leftInSlab, leftCum, labA, labB);
  else      buildCumulative(leftInSlab, leftCum);
  reparameterizeByArcLength_(leftOutSlab, leftOut, leftInSlab, leftCum);

  // Right arm: midIn..Nin-1. Note the mid stop is shared with the left arm's
  // right endpoint. The endpoint-copy short-circuits in reparameterizeByArcLength_
  // guarantee it gets written to out[3*midOut..+2] identically from both arms.
  const rightInSlab  = inSlab.subarray(3 * midIn);
  const rightOutSlab = out.subarray(3 * midOut);
  const rightCum     = cum.subarray(0, rightIn);
  if (labA) buildCumulative(rightInSlab, rightCum, labA, labB);
  else      buildCumulative(rightInSlab, rightCum);
  reparameterizeByArcLength_(rightOutSlab, rightOut, rightInSlab, rightCum);
}

// Reparameterize a DIVERGING ramp so each arm is evenly spaced in L
// independently. L peaks (or dips) at the mid stop and progresses linearly
// toward each endpoint. Semantic contrast with the sequential twin:
// `linearizeLightness` treats the ramp as a single L trajectory;
// `linearizeLightnessDiverging` treats the mid as the pivot and linearizes
// each arm separately.
export function linearizeLightnessDiverging(rampOrSlab, opts) {
  const inSlab = _extractSlab(rampOrSlab, 'diverging');
  const Nin = inSlab.length / 3;
  if (Nin < 3) {
    // Degenerate: need at least 3 stops to have a meaningful mid.
    return new Float64Array(inSlab);
  }
  const o = opts || _EMPTY_OPTS;
  const Nout = o.outSlab ? (o.outSlab.length / 3) : (o.steps || Nin);
  const out = o.outSlab || new Float64Array(3 * Nout);
  const cum = o.cumBuffer || new Float64Array(Nin);
  repairDivergingArc_(inSlab, out, Nout, buildCumulativeL_, cum, null, null);
  return out;
}

// Reparameterize a DIVERGING ramp so adjacent stops within each arm have
// uniform deltaEok. Uniformity is per-arm; the mid stop is the pivot.
export function equalizeDeltaEDiverging(rampOrSlab, opts) {
  const inSlab = _extractSlab(rampOrSlab, 'diverging');
  const Nin = inSlab.length / 3;
  if (Nin < 3) {
    return new Float64Array(inSlab);
  }
  const o = opts || _EMPTY_OPTS;
  const Nout = o.outSlab ? (o.outSlab.length / 3) : (o.steps || Nin);
  const out = o.outSlab || new Float64Array(3 * Nout);
  const cum = o.cumBuffer || new Float64Array(Nin);
  const scratchLabA = o.scratchLabA || new Float64Array(3);
  const scratchLabB = o.scratchLabB || new Float64Array(3);
  repairDivergingArc_(inSlab, out, Nout, buildCumulativeDeltaE_, cum, scratchLabA, scratchLabB);
  return out;
}

// ----------------------------------------------------------------------------
// gamut compression (S3.1)
// ----------------------------------------------------------------------------

const MAX_CHROMA_SEARCH_STEPS = 12;

// Bring each stop of a sequential ramp into a target RGB gamut by reducing
// chroma at constant L and h. This is the perceptually-correct alternative
// to R/G/B clipping: clipping mangles both L and h and invalidates any
// downstream perceptual-uniformity work (arc-length distances shift). By
// locking L and h and only reducing C, the ramp's perceptual structure is
// preserved as far as it can be within the target gamut.
//
// Algorithm: fixed 12-iteration binary search per stop over C in [0, originalC].
// 2^-12 = 0.024% chroma precision. Fixed iteration count means constant
// per-stop timing -- critical for 60fps+ reactive scrubbing where you don't
// want frame-rate to depend on where each swatch sits in gamut space.
//
// Chaining: chroma reduction slightly shifts adjacent-stop deltaEok, so
// consumers who want both in-gamut AND perceptually uniform output should
// pipeline compressGamut first, then equalizeDeltaE:
//
//   compressGamut(rawSlab, 'srgb',    { outSlab: scratchA, ...buffers });
//   equalizeDeltaE(scratchA,          { outSlab: finalSlab, ...buffers });
//
// All scratch buffers are caller-owned when supplied. See `linearizeLightness`
// for the reactive zero-GC pattern.
//
// @param {Object|Float64Array} rampOrSlab - Sequential ramp or raw LUT slab.
// @param {'srgb'|'p3'|'rec2020'} [targetGamut='srgb']
// @param {Object} [opts]
// @param {Float64Array} [opts.outSlab] - length 3 * N
// @param {Float64Array} [opts.scratchOklab] - length >= 3
// @param {Float64Array} [opts.scratchLinRgb] - length >= 3
// @param {number} [opts.epsilon=1e-4] - slack on gamut boundary
export function compressGamut(rampOrSlab, targetGamut = 'srgb', opts) {
  // No kind filter: chroma compression is per-stop with zero adjacency
  // dependency, so it applies equally well to sequential, diverging, and
  // categorical ramps.
  const inSlab = _extractSlab(rampOrSlab);
  const N = inSlab.length / 3;
  if (N === 0) return new Float64Array(0);

  let matrix = null;  // sRGB: no matrix, check linear-sRGB directly.
  if (targetGamut === 'p3')          matrix = _M_LSRGB_TO_LP3;
  else if (targetGamut === 'rec2020') matrix = _M_LSRGB_TO_LR2020;
  else if (targetGamut !== 'srgb') {
    throw new TypeError(
      'compressGamut targetGamut must be "srgb", "p3", or "rec2020"; got ' + targetGamut
    );
  }

  const o = opts || _EMPTY_OPTS;
  const out           = o.outSlab       || new Float64Array(3 * N);
  const scratchOklab  = o.scratchOklab  || new Float64Array(3);
  const scratchLinRgb = o.scratchLinRgb || new Float64Array(3);
  // Nullish check on epsilon so a caller-passed 0 is respected (not
  // silently replaced by the default via `||`).
  const epsilon = o.epsilon != null ? o.epsilon : 1e-4;
  const eLo = -epsilon;
  const eHi = 1 + epsilon;

  for (let i = 0; i < N; i++) {
    const j = 3 * i;
    const L = inSlab[j];
    const originalC = inSlab[j + 1];
    const h = inSlab[j + 2];

    let lo = 0;
    let hi = originalC;
    // Neutral gray (C = 0) at any L in [0, 1] is always in every RGB gamut,
    // so C = 0 is a safe fallback if the binary search fails to find any
    // in-gamut chroma in 12 iterations.
    let bestC = 0;

    for (let step = 0; step < MAX_CHROMA_SEARCH_STEPS; step++) {
      const mid = (lo + hi) * 0.5;

      _oklchToOklab(L, mid, h, scratchOklab);
      _oklabToLinearSrgb(scratchOklab[0], scratchOklab[1], scratchOklab[2], scratchLinRgb);
      if (matrix !== null) {
        _apply3x3(matrix, scratchLinRgb[0], scratchLinRgb[1], scratchLinRgb[2], scratchLinRgb);
      }

      const inGamut =
        scratchLinRgb[0] >= eLo && scratchLinRgb[0] <= eHi &&
        scratchLinRgb[1] >= eLo && scratchLinRgb[1] <= eHi &&
        scratchLinRgb[2] >= eLo && scratchLinRgb[2] <= eHi;

      if (inGamut) {
        bestC = mid;
        lo = mid;
      } else {
        hi = mid;
      }
    }

    out[j]     = L;
    out[j + 1] = bestC;
    out[j + 2] = h;
  }

  return out;
}

export {
  // Internal kernels, exported for benchmarks and engine consumers.
  reparameterizeByArcLength_ as _reparameterizeByArcLength,
  buildCumulativeL_          as _buildCumulativeL,
  buildCumulativeDeltaE_     as _buildCumulativeDeltaE
};
