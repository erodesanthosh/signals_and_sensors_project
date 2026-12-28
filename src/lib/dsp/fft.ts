/**
 * Discrete-time FFT, IFFT, Windowing, Spectrum, and Hilbert Transform utilities.
 * Implemented from scratch using iterative Radix-2 Cooley-Tukey FFT in Float64Array
 * for deterministic, zero-dependency, real-time client-side DSP.
 */

export interface ComplexArrays {
  real: Float64Array;
  imag: Float64Array;
}

/**
 * Checks whether an integer n is a positive power of two.
 */
export function isPowerOfTwo(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0;
}

/**
 * In-place iterative Radix-2 Cooley-Tukey FFT (or IFFT when inverse = true).
 * Arrays `real` and `imag` must have identical power-of-2 length N.
 */
export function fftInPlace(
  real: Float64Array,
  imag: Float64Array,
  inverse = false
): void {
  const n = real.length;
  if (n !== imag.length || !isPowerOfTwo(n)) {
    throw new Error(`FFT length must be a power of 2 (got ${n})`);
  }

  // Step 1: Bit-reversal permutation so butterfly stages operate sequentially
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;

    if (i < j) {
      const tmpR = real[i];
      real[i] = real[j];
      real[j] = tmpR;

      const tmpI = imag[i];
      imag[i] = imag[j];
      imag[j] = tmpI;
    }
  }

  // Step 2: Iterative butterfly stages of size 2, 4, ..., n
  const sign = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const halfLen = len >> 1;
    const angleStep = (sign * 2 * Math.PI) / len;
    const wStepR = Math.cos(angleStep);
    const wStepI = Math.sin(angleStep);

    for (let start = 0; start < n; start += len) {
      let wR = 1;
      let wI = 0;

      for (let k = 0; k < halfLen; k++) {
        const evenIdx = start + k;
        const oddIdx = evenIdx + halfLen;

        // Twiddle multiplication: t = W * x[oddIdx]
        const oddR = real[oddIdx];
        const oddI = imag[oddIdx];
        const tR = wR * oddR - wI * oddI;
        const tI = wR * oddI + wI * oddR;

        // Butterfly update
        real[oddIdx] = real[evenIdx] - tR;
        imag[oddIdx] = imag[evenIdx] - tI;
        real[evenIdx] += tR;
        imag[evenIdx] += tI;

        // Advance twiddle factor W *= wStep
        const nextWR = wR * wStepR - wI * wStepI;
        wI = wR * wStepI + wI * wStepR;
        wR = nextWR;
      }
    }
  }

  // Step 3: Scale by 1/N for inverse transform
  if (inverse) {
    const invN = 1 / n;
    for (let i = 0; i < n; i++) {
      real[i] *= invN;
      imag[i] *= invN;
    }
  }
}

/**
 * Computes the discrete Hilbert transform x_hat[n] of a real signal x[n]
 * using the FFT-based analytic signal method:
 *   Z[0] = X[0]
 *   Z[k] = 2 * X[k]   for 1 <= k < N/2
 *   Z[N/2] = X[N/2]
 *   Z[k] = 0          for N/2 < k < N
 * Then z[n] = IFFT(Z) = x[n] + j * hilbert(x[n]).
 */
export function hilbertTransform(signal: Float64Array): {
  analyticReal: Float64Array;
  hilbert: Float64Array;
} {
  const n = signal.length;

  // Fast exact single-FFT path for power-of-2 buffers up to 16384 samples
  if (isPowerOfTwo(n) && n <= 16384) {
    const real = new Float64Array(signal);
    const imag = new Float64Array(n);

    fftInPlace(real, imag, false);

    const half = n >> 1;
    for (let k = 1; k < half; k++) {
      real[k] *= 2;
      imag[k] *= 2;
    }
    for (let k = half + 1; k < n; k++) {
      real[k] = 0;
      imag[k] = 0;
    }

    fftInPlace(real, imag, true);

    return {
      analyticReal: real,
      hilbert: imag,
    };
  }

  // Overlap-save block Hilbert transform for arbitrary/long audio durations (e.g. 2s-5s)
  const blockN = 16384;
  const overlap = 2048;
  const hop = blockN - 2 * overlap; // 12288 valid interior samples per block
  const hilbert = new Float64Array(n);
  const real = new Float64Array(blockN);
  const imag = new Float64Array(blockN);
  const half = blockN >> 1;

  for (let outStart = 0; outStart < n; outStart += hop) {
    const inStart = outStart - overlap;
    real.fill(0);
    imag.fill(0);

    for (let i = 0; i < blockN; i++) {
      const idx = inStart + i;
      if (idx >= 0 && idx < n) {
        real[i] = signal[idx];
      }
    }

    fftInPlace(real, imag, false);
    for (let k = 1; k < half; k++) {
      real[k] *= 2;
      imag[k] *= 2;
    }
    for (let k = half + 1; k < blockN; k++) {
      real[k] = 0;
      imag[k] = 0;
    }
    fftInPlace(real, imag, true);

    const copyCount = Math.min(hop, n - outStart);
    for (let i = 0; i < copyCount; i++) {
      hilbert[outStart + i] = imag[overlap + i];
    }
  }

  return {
    analyticReal: new Float64Array(signal),
    hilbert,
  };
}

/**
 * Applies a Hann window to reduce spectral leakage in FFT magnitude plots,
 * returning windowed samples and coherent gain normalization factor.
 */
export function applyHannWindow(signal: Float64Array): {
  windowed: Float64Array;
  coherentGain: number;
} {
  const n = signal.length;
  const windowed = new Float64Array(n);
  let sumW = 0;
  const denom = n - 1 || 1;

  for (let i = 0; i < n; i++) {
    const w = 0.5 * (1 - Math.cos((2 * Math.PI * i) / denom));
    windowed[i] = signal[i] * w;
    sumW += w;
  }

  return {
    windowed,
    coherentGain: sumW / n,
  };
}

/**
 * Computes single-sided amplitude spectrum (linear Volts and dB) for a real signal.
 * Normalized so a pure cosine of amplitude A produces a spectral peak of A Volts.
 */
export function computeSingleSidedSpectrum(
  signal: Float64Array,
  fs: number
): {
  freqs: Float64Array;
  magLinear: Float64Array;
  magDb: Float64Array;
} {
  const totalLen = signal.length;
  let fftSlice = signal;

  // For long or non-power-of-2 audio buffers, select the highest-energy 16384-sample
  // (or largest power-of-2 <= totalLen) window so FFT runs in < 2 ms at 5.9 Hz resolution.
  if (!isPowerOfTwo(totalLen) || totalLen > 16384) {
    let fftN = 16384;
    while (fftN > totalLen && fftN > 256) {
      fftN >>= 1;
    }
    let bestStart = 0;
    if (totalLen > fftN) {
      let bestEnergy = -1;
      const step = Math.max(1024, Math.floor((totalLen - fftN) / 24));
      for (let s = 0; s <= totalLen - fftN; s += step) {
        let e = 0;
        for (let i = 0; i < fftN; i += 8) {
          const v = signal[s + i];
          e += v * v;
        }
        if (e > bestEnergy) {
          bestEnergy = e;
          bestStart = s;
        }
      }
    }
    fftSlice = signal.subarray(bestStart, Math.min(totalLen, bestStart + fftN));
    if (fftSlice.length < fftN) {
      const padded = new Float64Array(fftN);
      padded.set(fftSlice);
      fftSlice = padded;
    }
  }

  const n = fftSlice.length;
  const { windowed, coherentGain } = applyHannWindow(fftSlice);
  const real = windowed;
  const imag = new Float64Array(n);

  fftInPlace(real, imag, false);

  const numBins = (n >> 1) + 1;
  const freqs = new Float64Array(numBins);
  const magLinear = new Float64Array(numBins);
  const magDb = new Float64Array(numBins);
  const scale = 1 / (n * coherentGain);
  const floorVal = 1e-7; // -140 dB floor

  for (let k = 0; k < numBins; k++) {
    freqs[k] = (k * fs) / n;
    const rawMag = Math.hypot(real[k], imag[k]) * scale;
    // Double non-DC / non-Nyquist bins to account for negative-frequency energy
    const amp = k === 0 || k === n >> 1 ? rawMag : 2 * rawMag;
    magLinear[k] = amp;
    magDb[k] = 20 * Math.log10(Math.max(amp, floorVal));
  }

  return { freqs, magLinear, magDb };
}
