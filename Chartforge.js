/*!
 * @zakkster/lite-chartforge
 * Data-viz palette designer. Perceptually linear, CVD-safe, APCA-annotated ramps.
 * S1: ramp model + slabs + huePath handling + static twins.
 *
 * MIT (c) Zahary Shinikchiev <shinikchiev@yahoo.com>
 */

import { signal, computed } from '@zakkster/lite-signal';
import { linear } from '@zakkster/lite-ease';

// ----------------------------------------------------------------------------
// constants
// ----------------------------------------------------------------------------

const DEFAULT_STEPS = 256;
const SWATCH_COUNT = 12;
const DEFAULT_SEED = 0xC0DE;
const GOLDEN_ANGLE = 137.508;

const HUE_PATHS = Object.freeze(['short', 'long', 'straight']);
const RAMP_KINDS = Object.freeze(['sequential', 'diverging', 'categorical']);

// ----------------------------------------------------------------------------
// helpers
// ----------------------------------------------------------------------------

function normalizeHue(h) {
  return ((h % 360) + 360) % 360;
}

// Signed delta in degrees to walk from h0 to h1 along the requested arc.
// Callers add the delta to their preferred starting representation to
// preserve unwrapping across arm boundaries (see populateDiverging).
function hueArcDelta(h0, h1, mode) {
  const nh0 = normalizeHue(h0);
  const nh1 = normalizeHue(h1);
  let forward = nh1 - nh0;
  if (forward > 180) forward -= 360;
  else if (forward < -180) forward += 360;
  if (mode === 'long') {
    return forward >= 0 ? forward - 360 : forward + 360;
  }
  // 'short' and 'straight' both use the short-arc delta.
  return forward;
}

function toRange(v, fallback) {
  if (v == null) return fallback.slice();
  if (typeof v === 'number') return [v, v];
  return [v[0], v[1]];
}

// Small deterministic PRNG (mulberry32). Zero-GC after construction.
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ----------------------------------------------------------------------------
// LUT population kernels (mutate slab in place, zero allocations)
// ----------------------------------------------------------------------------

function populateSequential(slab, N, from, to, huePath, curve) {
  const fl = from.l, fc = from.c;
  const tl = to.l,   tc = to.c;
  const fh = normalizeHue(from.h);
  const th = fh + hueArcDelta(from.h, to.h, huePath);
  const straight = huePath === 'straight';

  for (let i = 0; i < N; i++) {
    const u = N === 1 ? 0 : i / (N - 1);
    const cu = curve(u);
    slab[3 * i] = fl + (tl - fl) * cu;
    if (straight) {
      // Cartesian-through-gray semantics: chroma dips to 0 at midpoint,
      // hue holds at from.h below and to.h above. Sweeping hue through
      // the desaturated zone creates muddy near-gray tints even at low
      // chroma; a step function collapses the muddy zone to one inter-
      // slab span (~1/(N-1)) where chroma is already near zero.
      slab[3 * i + 1] = cu < 0.5
        ? fc * (1 - 2 * cu)
        : tc * (2 * cu - 1);
      slab[3 * i + 2] = cu < 0.5 ? fh : th;
    } else {
      slab[3 * i + 1] = fc + (tc - fc) * cu;
      slab[3 * i + 2] = fh + (th - fh) * cu;
    }
  }
}

function populateDiverging(slab, N, left, mid, right, huePath, curve) {
  // Continuous unwrapped hue path: startH -> midH -> endH.
  // Chaining deltas from midH (rather than re-normalizing at the boundary)
  // means adjacent slab entries across the arm boundary agree in unwrapped
  // form, so sampleSlab's linear interpolation between them stays correct.
  const startH = normalizeHue(left.h);
  const midH   = startH + hueArcDelta(left.h,  mid.h,   huePath);
  const endH   = midH   + hueArcDelta(midH,    right.h, huePath);

  const ll = left.l,  lc = left.c;
  const ml = mid.l,   mc = mid.c;
  const rl = right.l, rc = right.c;
  const straight = huePath === 'straight';

  for (let i = 0; i < N; i++) {
    const u = N === 1 ? 0 : i / (N - 1);
    let l, c, h;
    if (u <= 0.5) {
      const t = curve(u * 2);
      l = ll + (ml - ll) * t;
      if (straight) {
        c = t < 0.5 ? lc * (1 - 2 * t) : mc * (2 * t - 1);
        h = t < 0.5 ? startH : midH;
      } else {
        c = lc + (mc - lc) * t;
        h = startH + (midH - startH) * t;
      }
    } else {
      const t = curve((u - 0.5) * 2);
      l = ml + (rl - ml) * t;
      if (straight) {
        c = t < 0.5 ? mc * (1 - 2 * t) : rc * (2 * t - 1);
        h = t < 0.5 ? midH : endH;
      } else {
        c = mc + (rc - mc) * t;
        h = midH + (endH - midH) * t;
      }
    }
    slab[3 * i]     = l;
    slab[3 * i + 1] = c;
    slab[3 * i + 2] = h;
  }
}

function populateCategorical(slab, count, seed, lRange, cRange) {
  const rng = mulberry32(seed);
  const startHue = rng() * 360;
  const ll = lRange[0], lh = lRange[1];
  const cl = cRange[0], ch = cRange[1];
  for (let i = 0; i < count; i++) {
    slab[3 * i]     = ll + (lh - ll) * rng();
    slab[3 * i + 1] = cl + (ch - cl) * rng();
    slab[3 * i + 2] = (startHue + i * GOLDEN_ANGLE) % 360;
  }
}

// ----------------------------------------------------------------------------
// sample kernel (read from slab, normalize hue on output)
// ----------------------------------------------------------------------------

function sampleSlab(slab, N, t, out) {
  if (t <= 0) {
    out.l = slab[0];
    out.c = slab[1];
    out.h = normalizeHue(slab[2]);
    return out;
  }
  if (t >= 1) {
    const j = 3 * (N - 1);
    out.l = slab[j];
    out.c = slab[j + 1];
    out.h = normalizeHue(slab[j + 2]);
    return out;
  }
  const pos = t * (N - 1);
  // Defensive clamp: if t is extremely close to 1, floating-point rounding
  // can push (t * (N-1)) to (N-1) exactly, driving j1 out of bounds and
  // producing NaN via undefined arithmetic. The `t >= 1` guard above catches
  // t === 1, but the min() here is cheap insurance for pathological inputs.
  const i = Math.min(pos | 0, N - 2);
  const frac = pos - i;
  const j0 = 3 * i;
  const j1 = j0 + 3;
  out.l = slab[j0]     + (slab[j1]     - slab[j0])     * frac;
  out.c = slab[j0 + 1] + (slab[j1 + 1] - slab[j0 + 1]) * frac;
  out.h = normalizeHue(slab[j0 + 2] + (slab[j1 + 2] - slab[j0 + 2]) * frac);
  return out;
}

// ----------------------------------------------------------------------------
// reactive sequential ramp
// ----------------------------------------------------------------------------

export function createSequentialRamp(initial) {
  const $from    = signal({ ...initial.from });
  const $to      = signal({ ...initial.to });
  const $huePath = signal(initial.huePath ?? 'short');
  const $curve   = signal(initial.curve   ?? linear);
  const $steps   = signal(initial.steps   ?? DEFAULT_STEPS);

  let slab = new Float64Array(3 * $steps.peek());

  const $slab = computed(() => {
    const N = $steps();
    if (slab.length !== 3 * N) slab = new Float64Array(3 * N);
    populateSequential(slab, N, $from(), $to(), $huePath(), $curve());
    return slab;
  }, { equals: () => false });

  // Pre-allocated swatch objects. Their identity is stable across recomputes;
  // only property values mutate. Same pattern as createScale in hueforge.
  const swatchObjects = new Array(SWATCH_COUNT);
  for (let i = 0; i < SWATCH_COUNT; i++) swatchObjects[i] = { l: 0, c: 0, h: 0 };

  const $swatches = computed(() => {
    const s = $slab();
    const N = s.length / 3;
    for (let i = 0; i < SWATCH_COUNT; i++) {
      const t = SWATCH_COUNT === 1 ? 0 : i / (SWATCH_COUNT - 1);
      sampleSlab(s, N, t, swatchObjects[i]);
    }
    return swatchObjects;
  }, { equals: () => false });

  function sample(t, out) {
    const s = $slab();
    return sampleSlab(s, s.length / 3, t, out);
  }

  return {
    kind: 'sequential',
    lut: $slab,
    sample,
    swatches: $swatches,
    from: $from,
    to: $to,
    huePath: $huePath,
    curve: $curve,
    steps: $steps,
    setFrom:    (v) => $from.set(v),
    setTo:      (v) => $to.set(v),
    setHuePath: (v) => $huePath.set(v),
    setCurve:   (v) => $curve.set(v),
    setSteps:   (v) => $steps.set(v)
  };
}

// ----------------------------------------------------------------------------
// reactive diverging ramp
// ----------------------------------------------------------------------------

export function createDivergingRamp(initial) {
  const $left      = signal({ ...initial.left });
  const $mid       = signal({ ...initial.mid });
  const $right     = signal({ ...initial.right });
  const $symmetric = signal(!!initial.symmetric);
  const $huePath   = signal(initial.huePath ?? 'short');
  const $curve     = signal(initial.curve   ?? linear);
  const $steps     = signal(initial.steps   ?? DEFAULT_STEPS);

  let slab = new Float64Array(3 * $steps.peek());
  // Scratch object for the symmetric-mode right endpoint. Mutated in place
  // inside the computed; never handed out. Keeps the recompute path zero-alloc.
  const scratchRight = { l: 0, c: 0, h: 0 };

  const $slab = computed(() => {
    const N = $steps();
    if (slab.length !== 3 * N) slab = new Float64Array(3 * N);
    const left  = $left();
    const mid   = $mid();
    const rawR  = $right();
    let right;
    if ($symmetric()) {
      // Symmetric mode: right L and C mirror left; hue stays independent.
      scratchRight.l = left.l;
      scratchRight.c = left.c;
      scratchRight.h = rawR.h;
      right = scratchRight;
    } else {
      right = rawR;
    }
    populateDiverging(slab, N, left, mid, right, $huePath(), $curve());
    return slab;
  }, { equals: () => false });

  const swatchObjects = new Array(SWATCH_COUNT);
  for (let i = 0; i < SWATCH_COUNT; i++) swatchObjects[i] = { l: 0, c: 0, h: 0 };

  const $swatches = computed(() => {
    const s = $slab();
    const N = s.length / 3;
    for (let i = 0; i < SWATCH_COUNT; i++) {
      const t = SWATCH_COUNT === 1 ? 0 : i / (SWATCH_COUNT - 1);
      sampleSlab(s, N, t, swatchObjects[i]);
    }
    return swatchObjects;
  }, { equals: () => false });

  function sample(t, out) {
    const s = $slab();
    return sampleSlab(s, s.length / 3, t, out);
  }

  return {
    kind: 'diverging',
    lut: $slab,
    sample,
    swatches: $swatches,
    left: $left,
    mid: $mid,
    right: $right,
    symmetric: $symmetric,
    huePath: $huePath,
    curve: $curve,
    steps: $steps,
    setLeft:      (v) => $left.set(v),
    setMid:       (v) => $mid.set(v),
    setRight:     (v) => $right.set(v),
    setSymmetric: (v) => $symmetric.set(!!v),
    setHuePath:   (v) => $huePath.set(v),
    setCurve:     (v) => $curve.set(v),
    setSteps:     (v) => $steps.set(v)
  };
}

// ----------------------------------------------------------------------------
// reactive categorical palette
// ----------------------------------------------------------------------------

export function createCategorical(initial) {
  const $seed      = signal(initial.seed  ?? DEFAULT_SEED);
  const $count     = signal(initial.count ?? 8);
  const $l         = signal(toRange(initial.l, [0.55, 0.75]));
  const $c         = signal(toRange(initial.c, [0.10, 0.15]));
  // minDeltaE is stored for future audit/repair consumers (S2/S3);
  // no enforcement happens at generation time in S1.
  const $minDeltaE = signal(initial.minDeltaE ?? 0);

  let slab = new Float64Array(3 * $count.peek());

  const $slab = computed(() => {
    const count = $count();
    if (slab.length !== 3 * count) slab = new Float64Array(3 * count);
    populateCategorical(slab, count, $seed(), $l(), $c());
    return slab;
  }, { equals: () => false });

  function at(i, out) {
    const s = $slab();
    const count = s.length / 3;
    if (i < 0 || i >= count || (i | 0) !== i) {
      throw new RangeError('categorical index ' + i + ' out of [0, ' + count + ')');
    }
    const j = 3 * i;
    out.l = s[j];
    out.c = s[j + 1];
    out.h = normalizeHue(s[j + 2]);
    return out;
  }

  return {
    kind: 'categorical',
    colors: $slab,
    at,
    seed: $seed,
    count: $count,
    l: $l,
    c: $c,
    minDeltaE: $minDeltaE,
    setSeed:      (v) => $seed.set(v),
    setCount:     (v) => $count.set(v),
    setL:         (v) => $l.set(toRange(v, [0.55, 0.75])),
    setC:         (v) => $c.set(toRange(v, [0.10, 0.15])),
    setMinDeltaE: (v) => $minDeltaE.set(v)
  };
}

// ----------------------------------------------------------------------------
// static (one-shot) twins
// ----------------------------------------------------------------------------

export function sequentialRamp(opts) {
  const steps   = opts.steps   ?? SWATCH_COUNT;
  const huePath = opts.huePath ?? 'short';
  const curve   = opts.curve   ?? linear;
  const slab = new Float64Array(3 * steps);
  populateSequential(slab, steps, opts.from, opts.to, huePath, curve);
  const out = new Array(steps);
  for (let i = 0; i < steps; i++) {
    const j = 3 * i;
    out[i] = { l: slab[j], c: slab[j + 1], h: normalizeHue(slab[j + 2]) };
  }
  return out;
}

export function divergingRamp(opts) {
  const steps     = opts.steps     ?? SWATCH_COUNT;
  const huePath   = opts.huePath   ?? 'short';
  const curve     = opts.curve     ?? linear;
  const symmetric = !!opts.symmetric;
  const left  = opts.left;
  const mid   = opts.mid;
  const right = symmetric
    ? { l: left.l, c: left.c, h: opts.right.h }
    : opts.right;
  const slab = new Float64Array(3 * steps);
  populateDiverging(slab, steps, left, mid, right, huePath, curve);
  const out = new Array(steps);
  for (let i = 0; i < steps; i++) {
    const j = 3 * i;
    out[i] = { l: slab[j], c: slab[j + 1], h: normalizeHue(slab[j + 2]) };
  }
  return out;
}

export function catPalette(opts) {
  const count = opts.count ?? 8;
  const seed  = opts.seed  ?? DEFAULT_SEED;
  const lRange = toRange(opts.l, [0.55, 0.75]);
  const cRange = toRange(opts.c, [0.10, 0.15]);
  const slab = new Float64Array(3 * count);
  populateCategorical(slab, count, seed, lRange, cRange);
  const out = new Array(count);
  for (let i = 0; i < count; i++) {
    const j = 3 * i;
    out[i] = { l: slab[j], c: slab[j + 1], h: normalizeHue(slab[j + 2]) };
  }
  return out;
}

// ============================================================================
// AUDIT LAYER (S2)
// ============================================================================
// Everything below is one-shot: audit functions allocate their report objects
// freely. The underlying color-science primitives are zero-alloc — they write
// into caller-owned scratch arrays and constants use pre-allocated Float64Array
// matrices.
// ----------------------------------------------------------------------------

// ----------------------------------------------------------------------------
// color science: OKLab / OKLCh / linear sRGB conversions (Bjorn Ottosson)
// ----------------------------------------------------------------------------

function oklchToOklab_(L, c, h, out3) {
  const hRad = h * Math.PI / 180;
  out3[0] = L;
  out3[1] = c * Math.cos(hRad);
  out3[2] = c * Math.sin(hRad);
}

function oklabToLinearSrgb_(L, a, b, out3) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.2914855480 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  out3[0] =  4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  out3[1] = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  out3[2] = -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s;
}

function linearSrgbToOklab_(R, G, B, out3) {
  const l = 0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B;
  const m = 0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B;
  const s = 0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B;
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  out3[0] = 0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_;
  out3[1] = 1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_;
  out3[2] = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_;
}

// deltaEok: Euclidean distance in OKLab. Inlined per S2 review; kept simple.
function deltaEok_(L1, a1, b1, L2, a2, b2) {
  const dL = L1 - L2, da = a1 - a2, db = b1 - b2;
  return Math.sqrt(dL * dL + da * da + db * db);
}

// ----------------------------------------------------------------------------
// gamut conversion matrices (all D65, row-major 3x3)
// ----------------------------------------------------------------------------

// linear sRGB -> linear Display-P3 (both D65)
const M_LSRGB_TO_LP3 = new Float64Array([
  0.8224621, 0.1775379, 0.0000000,
  0.0331941, 0.9668059, 0.0000000,
  0.0170827, 0.0723974, 0.9105199
]);

// linear sRGB -> linear Rec2020 (both D65)
const M_LSRGB_TO_LR2020 = new Float64Array([
  0.6274040, 0.3292820, 0.0433140,
  0.0690970, 0.9195400, 0.0113630,
  0.0163910, 0.0880130, 0.8955950
]);

function apply3x3_(M, R, G, B, out3) {
  out3[0] = M[0] * R + M[1] * G + M[2] * B;
  out3[1] = M[3] * R + M[4] * G + M[5] * B;
  out3[2] = M[6] * R + M[7] * G + M[8] * B;
}

function inGamut_(r, g, b, epsilon) {
  return r >= -epsilon && r <= 1 + epsilon &&
         g >= -epsilon && g <= 1 + epsilon &&
         b >= -epsilon && b <= 1 + epsilon;
}

// ----------------------------------------------------------------------------
// CVD simulation matrices (Machado 2009, severity = 1.0, linear sRGB)
// ----------------------------------------------------------------------------

const M_CVD_PROTANOPIA = new Float64Array([
   0.152286,  1.052583, -0.204868,
   0.114503,  0.786281,  0.099216,
  -0.003882, -0.048116,  1.051998
]);

const M_CVD_DEUTERANOPIA = new Float64Array([
   0.367322,  0.860646, -0.227968,
   0.280085,  0.672501,  0.047413,
  -0.011820,  0.042940,  0.968881
]);

const M_CVD_TRITANOPIA = new Float64Array([
   1.255528, -0.076749, -0.178779,
  -0.078411,  0.930809,  0.147602,
   0.004733,  0.691367,  0.303900
]);

// Simulate CVD by roundtripping through linear sRGB. Writes simulated OKLab
// (L, a, b) into out3. Two scratch Float64Array(3) buffers are required from
// the caller so the whole path is zero-alloc.
function simulateCVDToOklab_(L, a, b, cvdMatrix, scratchLinRGB, out3) {
  oklabToLinearSrgb_(L, a, b, scratchLinRGB);
  apply3x3_(cvdMatrix, scratchLinRGB[0], scratchLinRGB[1], scratchLinRGB[2], scratchLinRGB);
  linearSrgbToOklab_(scratchLinRGB[0], scratchLinRGB[1], scratchLinRGB[2], out3);
}

// ----------------------------------------------------------------------------
// APCA (SAPC-0.98G core). Constants and formula per Andrew Somers' spec.
// Input Y values are luminance in [0, 1] using APCA's simplified 2.4 gamma.
// ----------------------------------------------------------------------------

const APCA_MAIN_TRC = 2.4;
const APCA_SR = 0.2126729;
const APCA_SG = 0.7151522;
const APCA_SB = 0.0721750;
const APCA_NORM_BG    = 0.56;
const APCA_NORM_TXT   = 0.57;
const APCA_REV_TXT    = 0.62;
const APCA_REV_BG     = 0.65;
const APCA_BLK_THRS   = 0.022;
const APCA_BLK_CLMP   = 1.414;
const APCA_SCALE_BOW  = 1.14;
const APCA_SCALE_WOB  = 1.14;
const APCA_LO_BOW_OFF = 0.027;
const APCA_LO_WOB_OFF = 0.027;
const APCA_DELTA_Y    = 0.0005;
const APCA_LO_CLIP    = 0.1;

function linearToSrgb_(x) {
  if (x < 0) return 0;
  if (x > 1) return 1;
  return x <= 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055;
}

// Compute APCA's Y (luminance) from an OKLab color, via linear sRGB + sRGB
// gamma + APCA's own 2.4-power reweighting. Requires one scratch Float64Array(3).
function oklabToApcaY_(L, a, b, scratch3) {
  oklabToLinearSrgb_(L, a, b, scratch3);
  const r = linearToSrgb_(scratch3[0]);
  const g = linearToSrgb_(scratch3[1]);
  const bl = linearToSrgb_(scratch3[2]);
  const rG = Math.pow(r, APCA_MAIN_TRC);
  const gG = Math.pow(g, APCA_MAIN_TRC);
  const bG = Math.pow(bl, APCA_MAIN_TRC);
  return APCA_SR * rG + APCA_SG * gG + APCA_SB * bG;
}

// Returns APCA Lc in [-108, 106] approx. Positive = dark text on light bg,
// negative = light text on dark bg. Values near 0 indicate low contrast.
function apcaContrast_(Ytxt, Ybg) {
  let txtY = Ytxt < APCA_BLK_THRS
    ? Ytxt + Math.pow(APCA_BLK_THRS - Ytxt, APCA_BLK_CLMP)
    : Ytxt;
  let bgY = Ybg < APCA_BLK_THRS
    ? Ybg + Math.pow(APCA_BLK_THRS - Ybg, APCA_BLK_CLMP)
    : Ybg;
  if (Math.abs(bgY - txtY) < APCA_DELTA_Y) return 0;
  let sapc;
  let out;
  if (bgY > txtY) {
    sapc = (Math.pow(bgY, APCA_NORM_BG) - Math.pow(txtY, APCA_NORM_TXT)) * APCA_SCALE_BOW;
    out = sapc < APCA_LO_CLIP ? 0 : sapc - APCA_LO_BOW_OFF;
  } else {
    sapc = (Math.pow(bgY, APCA_REV_BG) - Math.pow(txtY, APCA_REV_TXT)) * APCA_SCALE_WOB;
    out = sapc > -APCA_LO_CLIP ? 0 : sapc + APCA_LO_WOB_OFF;
  }
  return out * 100;
}

// ----------------------------------------------------------------------------
// audit helpers (used by all three audit functions)
// ----------------------------------------------------------------------------

const GAMUT_EPSILON_DEFAULT = 1e-4;

// Runs gamut analysis over an OKLab source: iterates `count` samples via the
// caller-supplied `readAt(i, out3)` which writes OKLab (L, a, b) into out3.
// Returns { srgb, p3, rec2020, violations } — a fresh report chunk.
function auditGamut_(count, readAt, epsilon) {
  const eps = epsilon == null ? GAMUT_EPSILON_DEFAULT : epsilon;
  const oklab = new Float64Array(3);
  const linSrgb = new Float64Array(3);
  const p3 = new Float64Array(3);
  const r2020 = new Float64Array(3);
  let srgbIn = 0, p3In = 0, rec2020In = 0;
  const violations = [];
  for (let i = 0; i < count; i++) {
    readAt(i, oklab);
    oklabToLinearSrgb_(oklab[0], oklab[1], oklab[2], linSrgb);
    const srgbOk = inGamut_(linSrgb[0], linSrgb[1], linSrgb[2], eps);
    apply3x3_(M_LSRGB_TO_LP3, linSrgb[0], linSrgb[1], linSrgb[2], p3);
    const p3Ok = inGamut_(p3[0], p3[1], p3[2], eps);
    apply3x3_(M_LSRGB_TO_LR2020, linSrgb[0], linSrgb[1], linSrgb[2], r2020);
    const r2020Ok = inGamut_(r2020[0], r2020[1], r2020[2], eps);
    if (srgbOk) srgbIn++;
    if (p3Ok) p3In++;
    if (r2020Ok) rec2020In++;
    if (!srgbOk) {
      // Report the first out-of-gamut channel in R,G,B order. Previous
      // impl used sequential `if` blocks, which silently overwrote earlier
      // violations — a red-and-blue-clipping color would report only blue.
      let channel = 'red', val = linSrgb[0];
      if (linSrgb[0] < -eps || linSrgb[0] > 1 + eps) {
        channel = 'red';   val = linSrgb[0];
      } else if (linSrgb[1] < -eps || linSrgb[1] > 1 + eps) {
        channel = 'green'; val = linSrgb[1];
      } else if (linSrgb[2] < -eps || linSrgb[2] > 1 + eps) {
        channel = 'blue';  val = linSrgb[2];
      }
      violations.push({ index: i, space: 'srgb', channel, value: val });
    }
  }
  return {
    srgb:    srgbIn    / count,
    p3:      p3In      / count,
    rec2020: rec2020In / count,
    violations
  };
}

// Runs the three CVD simulations over `count` samples. For each variant,
// computes the ratio of post-CVD adjacent deltaEok to pre-CVD adjacent
// deltaEok. Values near 1 mean the CVD viewer perceives the ramp as fully
// as a trichromat; values near 0 mean the CVD viewer sees the two stops as
// the same color. Flags any adjacent pair whose retention ratio falls below
// the threshold (default 0.5).
function auditCVD_(count, readAt, retentionThreshold) {
  const thr = retentionThreshold == null ? 0.5 : retentionThreshold;
  const oklabA = new Float64Array(3);
  const oklabB = new Float64Array(3);
  const linSrgb = new Float64Array(3);
  const simA = new Float64Array(3);
  const simB = new Float64Array(3);
  const violations = [];
  let protanopiaOk = true;
  let deuteranopiaOk = true;
  let tritanopiaOk = true;

  function scanVariant(matrix, kind) {
    if (count < 2) return true;
    let okFlag = true;
    readAt(0, oklabA);
    simulateCVDToOklab_(oklabA[0], oklabA[1], oklabA[2], matrix, linSrgb, simA);
    for (let i = 1; i < count; i++) {
      readAt(i, oklabB);
      simulateCVDToOklab_(oklabB[0], oklabB[1], oklabB[2], matrix, linSrgb, simB);
      const pre  = deltaEok_(oklabA[0], oklabA[1], oklabA[2], oklabB[0], oklabB[1], oklabB[2]);
      const post = deltaEok_(simA[0],   simA[1],   simA[2],   simB[0],   simB[1],   simB[2]);
      // If pre is essentially zero (identical stops), skip — nothing to retain.
      if (pre > 1e-6) {
        const ratio = post / pre;
        if (ratio < thr) {
          violations.push({ index: i, type: kind, retention: ratio });
          okFlag = false;
        }
      }
      oklabA[0] = oklabB[0]; oklabA[1] = oklabB[1]; oklabA[2] = oklabB[2];
      simA[0]   = simB[0];   simA[1]   = simB[1];   simA[2]   = simB[2];
    }
    return okFlag;
  }

  protanopiaOk   = scanVariant(M_CVD_PROTANOPIA,   'protanopia');
  deuteranopiaOk = scanVariant(M_CVD_DEUTERANOPIA, 'deuteranopia');
  tritanopiaOk   = scanVariant(M_CVD_TRITANOPIA,   'tritanopia');

  return {
    protanopia:   protanopiaOk,
    deuteranopia: deuteranopiaOk,
    tritanopia:   tritanopiaOk,
    violations
  };
}

// Walks adjacent sample pairs and computes APCA Lc between each. `contrastThreshold`
// (default 15) flags pairs whose |Lc| falls below.
function auditAPCA_(count, readAt, contrastThreshold) {
  // Default threshold is 0 (no auto-flagging). APCA's SAPC-0.98G clips
  // low-contrast pairs to 0 anyway; auto-flagging on a fine LUT would
  // produce spurious violations for every near-zero adjacent pair. Users
  // pass a positive threshold explicitly if they want pass/fail.
  const thr = contrastThreshold == null ? 0 : contrastThreshold;
  const oklab = new Float64Array(3);
  const scratch = new Float64Array(3);
  const adjacent = new Array(Math.max(0, count - 1));
  const violations = [];
  let prevY = 0;
  if (count > 0) {
    readAt(0, oklab);
    prevY = oklabToApcaY_(oklab[0], oklab[1], oklab[2], scratch);
  }
  for (let i = 1; i < count; i++) {
    readAt(i, oklab);
    const Y = oklabToApcaY_(oklab[0], oklab[1], oklab[2], scratch);
    const lc = apcaContrast_(prevY, Y);
    adjacent[i - 1] = lc;
    if (Math.abs(lc) < thr) {
      violations.push({ index: i, lc, detail: 'adjacent contrast below threshold' });
    }
    prevY = Y;
  }
  return { adjacent, violations };
}

// Monotonicity + uniformity for a single continuous run of `count` samples.
// Reports direction (auto-detected from endpoints), reversal violations, and
// the coefficient of variation of adjacent deltaEok.
function auditMonotonic_(count, readAt) {
  if (count < 2) {
    return { passed: true, direction: 'flat', deltaE_cv: 0, violations: [] };
  }
  const oklabA = new Float64Array(3);
  const oklabB = new Float64Array(3);
  const violations = [];
  const deltas = new Float64Array(count - 1);
  readAt(0, oklabA);
  readAt(count - 1, oklabB);
  const direction = oklabB[0] > oklabA[0] ? 'increasing' : (oklabB[0] < oklabA[0] ? 'decreasing' : 'flat');
  readAt(0, oklabA);
  for (let i = 1; i < count; i++) {
    readAt(i, oklabB);
    if (direction === 'increasing' && oklabB[0] < oklabA[0] - 1e-9) {
      violations.push({ index: i, detail: 'Luminance reversal' });
    } else if (direction === 'decreasing' && oklabB[0] > oklabA[0] + 1e-9) {
      violations.push({ index: i, detail: 'Luminance reversal' });
    }
    deltas[i - 1] = deltaEok_(oklabA[0], oklabA[1], oklabA[2], oklabB[0], oklabB[1], oklabB[2]);
    oklabA[0] = oklabB[0]; oklabA[1] = oklabB[1]; oklabA[2] = oklabB[2];
  }
  // deltaE CV = stddev / mean
  let sum = 0;
  for (let i = 0; i < deltas.length; i++) sum += deltas[i];
  const mean = sum / deltas.length;
  let variance = 0;
  for (let i = 0; i < deltas.length; i++) {
    const d = deltas[i] - mean;
    variance += d * d;
  }
  variance /= deltas.length;
  const cv = mean > 1e-12 ? Math.sqrt(variance) / mean : 0;
  return {
    passed: violations.length === 0,
    direction,
    deltaE_cv: cv,
    violations
  };
}

// Helpers to read from a LUT slab (OKLCh layout) into OKLab out3. Curried so
// they don't allocate per-call — pass the slab once, get a stable reader back.
function makeSlabReader_(slab) {
  return function readAt(i, out3) {
    const j = 3 * i;
    oklchToOklab_(slab[j], slab[j + 1], slab[j + 2], out3);
  };
}

// Downsampled reader over a slab: yields exactly `targetCount` samples spread
// evenly across the slab's [0, N-1] range. Used by APCA audit on continuous
// ramps, where adjacent-slab pairs are too fine-grained to survive APCA's
// low-contrast clip.
function makeDownsampledSlabReader_(slab, targetCount) {
  const totalCount = slab.length / 3;
  const step = totalCount <= 1 || targetCount <= 1 ? 0 : (totalCount - 1) / (targetCount - 1);
  return function readAt(i, out3) {
    const j = 3 * Math.round(i * step);
    oklchToOklab_(slab[j], slab[j + 1], slab[j + 2], out3);
  };
}

// ----------------------------------------------------------------------------
// audit functions (public, one-shot)
// ----------------------------------------------------------------------------

export function auditRamp(ramp, opts) {
  if (ramp.kind !== 'sequential') {
    throw new TypeError('auditRamp expects a sequential ramp; got ' + ramp.kind);
  }
  const o = opts || {};
  const slab = ramp.lut();
  const count = slab.length / 3;
  const readAt = makeSlabReader_(slab);
  // APCA analysis is downsampled to swatch count. Adjacent-slab pairs on a
  // fine LUT fall under APCA's low-contrast clip and yield spurious data.
  const apcaCount = Math.min(SWATCH_COUNT, count);
  const readAtSwatch = makeDownsampledSlabReader_(slab, apcaCount);
  return {
    monotonic: auditMonotonic_(count, readAt),
    gamut:     auditGamut_(count, readAt, o.gamutEpsilon),
    cvd:       auditCVD_(count, readAt, o.cvdThreshold),
    apca:      auditAPCA_(apcaCount, readAtSwatch, o.apcaThreshold)
  };
}

export function auditDiverging(ramp, opts) {
  if (ramp.kind !== 'diverging') {
    throw new TypeError('auditDiverging expects a diverging ramp; got ' + ramp.kind);
  }
  const o = opts || {};
  const slab = ramp.lut();
  const count = slab.length / 3;
  const readAt = makeSlabReader_(slab);
  // Left arm: entries 0..midIdx inclusive; right arm: midIdx..count-1.
  const midIdx = Math.floor((count - 1) / 2);
  const leftCount = midIdx + 1;
  const rightCount = count - midIdx;
  function readLeft(i, out3)  { return readAt(i, out3); }
  function readRight(i, out3) { return readAt(midIdx + i, out3); }
  const apcaCount = Math.min(SWATCH_COUNT, count);
  const readAtSwatch = makeDownsampledSlabReader_(slab, apcaCount);
  return {
    monotonic: {
      left:  auditMonotonic_(leftCount,  readLeft),
      right: auditMonotonic_(rightCount, readRight)
    },
    gamut: auditGamut_(count, readAt, o.gamutEpsilon),
    cvd:   auditCVD_(count, readAt, o.cvdThreshold),
    apca:  auditAPCA_(apcaCount, readAtSwatch, o.apcaThreshold)
  };
}

export function auditCategorical(pal, opts) {
  if (pal.kind !== 'categorical') {
    throw new TypeError('auditCategorical expects a categorical palette; got ' + pal.kind);
  }
  const o = opts || {};
  const slab = pal.colors();
  const count = slab.length / 3;
  const target = o.minDeltaE != null ? o.minDeltaE : pal.minDeltaE();
  const readAt = makeSlabReader_(slab);

  // Distinctness: compute all C(count, 2) pairwise deltaEoks. Track min/median
  // and flag any pair with deltaEok < target.
  const oklabA = new Float64Array(3);
  const oklabB = new Float64Array(3);
  const nPairs = (count * (count - 1)) / 2;
  const deltas = new Float64Array(nPairs);
  const violations = [];
  let k = 0;
  let minDe = Infinity;
  for (let i = 0; i < count; i++) {
    readAt(i, oklabA);
    for (let j = i + 1; j < count; j++) {
      readAt(j, oklabB);
      const de = deltaEok_(oklabA[0], oklabA[1], oklabA[2], oklabB[0], oklabB[1], oklabB[2]);
      deltas[k++] = de;
      if (de < minDe) minDe = de;
      if (de < target) {
        violations.push({ a: i, b: j, deltaE: de });
      }
    }
  }
  // Median: slice the Float64Array (stays typed, no boxing) and sort in
  // place. Typed-array sort is numeric by default (unlike Array.sort's
  // lexicographic default), so no comparator needed.
  const sorted = deltas.slice().sort();
  const median = nPairs === 0 ? 0
    : nPairs % 2 === 1
      ? sorted[(nPairs - 1) / 2]
      : (sorted[nPairs / 2 - 1] + sorted[nPairs / 2]) / 2;
  if (nPairs === 0) minDe = 0;

  return {
    distinctness: {
      minDeltaE: minDe,
      medianDeltaE: median,
      target,
      passed: violations.length === 0,
      violations
    },
    gamut: auditGamut_(count, readAt, o.gamutEpsilon),
    cvd:   auditCVD_(count, readAt, o.cvdThreshold),
    apca:  auditAPCA_(count, readAt, o.apcaThreshold)
  };
}

// ----------------------------------------------------------------------------
// shared subpath helpers (used by /repair and /vendor)
// ----------------------------------------------------------------------------

// Accepts a ramp object (with .lut()), a raw Float64Array LUT slab, or a
// categorical (with .colors()). Returns the raw OKLCh slab. Optional
// `allowedKind` filter throws TypeError if the ramp's kind doesn't match.
function extractSlab_(input, allowedKind) {
  if (input instanceof Float64Array) return input;
  if (input && typeof input.lut === 'function') {
    if (allowedKind && input.kind && input.kind !== allowedKind) {
      throw new TypeError(
        'subpath kernel expects a ' + allowedKind + ' ramp; got ' + input.kind
      );
    }
    return input.lut();
  }
  if (input && typeof input.colors === 'function') {
    // categorical palettes expose a colors() method returning the slab
    return input.colors();
  }
  throw new TypeError('expected a Float64Array LUT slab or an object with .lut() / .colors()');
}

// ----------------------------------------------------------------------------
// exported constants
// ----------------------------------------------------------------------------

export {
  HUE_PATHS,
  RAMP_KINDS,
  DEFAULT_STEPS,
  DEFAULT_SEED,
  SWATCH_COUNT,
  // internal kernels exported for benchmarks and future engine consumers.
  // NOT part of the public API; may change in minor releases.
  populateSequential  as _populateSequential,
  populateDiverging   as _populateDiverging,
  populateCategorical as _populateCategorical,
  sampleSlab          as _sampleSlab,
  hueArcDelta         as _hueArcDelta,
  // audit primitives, also non-public.
  oklchToOklab_       as _oklchToOklab,
  oklabToLinearSrgb_  as _oklabToLinearSrgb,
  linearSrgbToOklab_  as _linearSrgbToOklab,
  deltaEok_           as _deltaEok,
  apcaContrast_       as _apcaContrast,
  oklabToApcaY_       as _oklabToApcaY,
  M_CVD_PROTANOPIA    as _M_CVD_PROTANOPIA,
  M_CVD_DEUTERANOPIA  as _M_CVD_DEUTERANOPIA,
  M_CVD_TRITANOPIA    as _M_CVD_TRITANOPIA,
  // Gamut conversion matrices + 3x3 multiply, needed by /repair for
  // chroma-only gamut compression.
  M_LSRGB_TO_LP3      as _M_LSRGB_TO_LP3,
  M_LSRGB_TO_LR2020   as _M_LSRGB_TO_LR2020,
  apply3x3_           as _apply3x3,
  // Shared subpath helpers.
  extractSlab_        as _extractSlab,
  linearToSrgb_       as _linearToSrgb
};
