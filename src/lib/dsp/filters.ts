/**
 * Discrete-time IIR Butterworth filters and signal conditioning helpers.
 * Uses zero-phase forward-backward filtering (filtfilt) so demodulated waveforms
 * experience zero group-delay phase shift when compared against the original message.
 */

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
  // Clamp cutoff strictly inside (0, 0.48 * fs) for numerical stability
  const safeCutoff = Math.max(10, Math.min(cutoffHz, fs * 0.46));
  const omega = (2 * Math.PI * safeCutoff) / fs;
  const sn = Math.sin(omega);
  const cs = Math.cos(omega);
  const alpha = sn / (2 * qFactor);

  const a0 = 1 + alpha;
  return {
    b0: ((1 - cs) / 2) / a0,
    b1: (1 - cs) / a0,
    b2: ((1 - cs) / 2) / a0,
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
  // Pre-seed state with initial sample to minimize turn-on transient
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

/**
 * Reverses a Float64Array into a new array.
 */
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
 * Removes the DC component (mean value) from a signal.
 * Optionally ignores edge samples when estimating the steady-state mean.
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
