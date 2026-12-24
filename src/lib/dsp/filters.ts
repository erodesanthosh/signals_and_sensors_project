/**
 * Discrete-time IIR Butterworth filters, broadcast FM pre-emphasis/de-emphasis
 * networks, and DC conditioning helpers.
 */

import type { FMEmphasis } from "./types";

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

/**
 * Designs a 2nd-order digital Butterworth low-pass biquad using the bilinear transform
 * with frequency pre-warping.
 */
function designButterworthBiquad(
  cutoffHz: number,
  fs: number,
  qFactor: number
): BiquadCoeffs {
  const safeCutoff = Math.max(10, Math.min(cutoffHz, fs * 0.46));
  const omega = (2 * Math.PI * safeCutoff) / fs;
  const sn = Math.sin(omega);
  const cs = Math.cos(omega);
  const alpha = sn / (2 * qFactor);

  const a0 = 1 + alpha;
  return {
    b0: (1 - cs) / 2 / a0,
    b1: (1 - cs) / a0,
    b2: (1 - cs) / 2 / a0,
    a1: (-2 * cs) / a0,
    a2: (1 - alpha) / a0,
  };
}

/**
 * Applies a single Direct-Form II Transposed biquad filter forward in time.
 */
function applyBiquadForward(
  input: Float64Array,
  c: BiquadCoeffs
): Float64Array {
  const n = input.length;
  const output = new Float64Array(n);
  const x0 = n > 0 ? input[0] : 0;
  let z1 = x0 * (c.b1 - c.a1 * c.b0);
  let z2 = x0 * (c.b2 - c.a2 * c.b0);

  for (let i = 0; i < n; i++) {
    const x = input[i];
    const y = c.b0 * x + z1;
    z1 = c.b1 * x - c.a1 * y + z2;
    z2 = c.b2 * x - c.a2 * y;
    output[i] = y;
  }
  return output;
}

function reverseArray(arr: Float64Array): Float64Array {
  const n = arr.length;
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = arr[n - 1 - i];
  }
  return out;
}

/**
 * Zero-phase 4th-order Butterworth low-pass filter (via 2nd-order section applied
 * forward and backward, yielding -80 dB/decade roll-off and zero phase shift).
 */
export function zeroPhaseLowPassFilter(
  signal: Float64Array,
  cutoffHz: number,
  fs: number
): Float64Array {
  const biquad = designButterworthBiquad(cutoffHz, fs, Math.SQRT1_2);
  const forward = applyBiquadForward(signal, biquad);
  const reversed = reverseArray(forward);
  const backward = applyBiquadForward(reversed, biquad);
  return reverseArray(backward);
}

/**
 * Computes exact bilinear-transform 1st-order shelf coefficients for FM
 * pre-emphasis: H_pre(s) = (1 + s * tau1) / (1 + s * tau2),
 * where tau1 is 50us (EU/India) or 75us (US) and tau2 sets the high-freq shelf pole.
 */
function getEmphasisTimeConstants(
  emphasis: Exclude<FMEmphasis, "none">,
  fs: number
): { tau1: number; tau2: number } {
  const tau1 = emphasis === "50us" ? 50e-6 : 75e-6;
  // Upper shelf corner at min(15 kHz, 0.35 * fs)
  const fUpper = Math.min(15000, fs * 0.35);
  const tau2 = 1 / (2 * Math.PI * fUpper);
  return { tau1, tau2 };
}

/**
 * Applies causal 1st-order FM pre-emphasis filter H_pre(z) via bilinear transform.
 * High frequencies above 1/(2*pi*tau1) are boosted prior to FM modulation.
 */
export function applyPreEmphasis(
  signal: Float64Array,
  emphasis: FMEmphasis,
  fs: number
): Float64Array {
  if (emphasis === "none") return new Float64Array(signal);

  const { tau1, tau2 } = getEmphasisTimeConstants(emphasis, fs);
  const k = 2 * fs;
  const a0 = 1 + k * tau2;
  const b0 = (1 + k * tau1) / a0;
  const b1 = (1 - k * tau1) / a0;
  const a1 = (1 - k * tau2) / a0;

  const n = signal.length;
  const out = new Float64Array(n);
  let prevX = n > 0 ? signal[0] : 0;
  let prevY = prevX;

  for (let i = 0; i < n; i++) {
    const x = signal[i];
    const y = b0 * x + b1 * prevX - a1 * prevY;
    out[i] = y;
    prevX = x;
    prevY = y;
  }
  return out;
}

/**
 * Applies the exact inverse 1st-order FM de-emphasis filter H_de(z) = 1 / H_pre(z)
 * after FM demodulation, restoring flat baseband response while attenuating
 * high-frequency parabolic FM noise.
 */
export function applyDeEmphasis(
  signal: Float64Array,
  emphasis: FMEmphasis,
  fs: number
): Float64Array {
  if (emphasis === "none") return new Float64Array(signal);

  const { tau1, tau2 } = getEmphasisTimeConstants(emphasis, fs);
  const k = 2 * fs;
  // Swap tau1 and tau2 for exact algebraic inverse of H_pre(z)
  const a0 = 1 + k * tau1;
  const b0 = (1 + k * tau2) / a0;
  const b1 = (1 - k * tau2) / a0;
  const a1 = (1 - k * tau1) / a0;

  const n = signal.length;
  const out = new Float64Array(n);
  let prevX = n > 0 ? signal[0] : 0;
  let prevY = prevX;

  for (let i = 0; i < n; i++) {
    const x = signal[i];
    const y = b0 * x + b1 * prevX - a1 * prevY;
    out[i] = y;
    prevX = x;
    prevY = y;
  }
  return out;
}

/**
 * Removes the DC component (mean value) from a signal.
 */
export function removeDC(
  signal: Float64Array,
  trimEdgeFraction = 0.04
): Float64Array {
  const n = signal.length;
  if (n === 0) return new Float64Array(0);

  const trim = Math.floor(n * trimEdgeFraction);
  const start = trim;
  const end = Math.max(start + 1, n - trim);

  let sum = 0;
  for (let i = start; i < end; i++) {
    sum += signal[i];
  }
  const mean = sum / (end - start);

  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = signal[i] - mean;
  }
  return out;
}
