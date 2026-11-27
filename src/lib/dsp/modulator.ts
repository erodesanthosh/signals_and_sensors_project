/**
 * Signal generation and modulation engine for AM (DSB-FC, DSB-SC, SSB) and FM.
 */

import { hilbertTransform } from "./fft";
import type { DSPParams } from "./types";

/**
 * Computes the effective baseband bandwidth multiplier based on message waveform.
 * Used to size demodulator low-pass filters accurately for multi-tone / harmonics.
 */
export function getWaveformBandwidthFactor(params: DSPParams): number {
  switch (params.waveform) {
    case "sine":
      return 1;
    case "multi-tone":
      return 2.0;
    case "square":
    case "sawtooth":
      return 5.0;
  }
}

/**
 * Generates the discrete-time message signal m(t) and its peak-normalized
 * representation x_norm(t) in [-1, 1].
 *
 * Square and sawtooth waves use band-limited Fourier synthesis capped safely
 * below Nyquist so Hilbert/FM processing remains free of aliasing distortion.
 */
export function generateMessageSignal(
  params: DSPParams,
  sampleCount: number
): {
  time: Float64Array;
  message: Float64Array;
  messageNorm: Float64Array;
} {
  const { waveform, fm, Am, fs } = params;
  const time = new Float64Array(sampleCount);
  const raw = new Float64Array(sampleCount);
  let maxAbs = 0;

  // Cap harmonic order safely below Nyquist and carrier frequency
  const maxSafeFreq = Math.min(fs * 0.4, Math.max(fm * 9, params.fc * 0.45));
  const maxHarmonic = Math.max(1, Math.min(9, Math.floor(maxSafeFreq / Math.max(1, fm))));

  for (let n = 0; n < sampleCount; n++) {
    const t = n / fs;
    time[n] = t;
    const theta = 2 * Math.PI * fm * t;
    let val = 0;

    switch (waveform) {
      case "sine":
        val = Math.sin(theta);
        break;
      case "multi-tone":
        // Two-tone baseband test signal (f_m and 2*f_m)
        val = 0.65 * Math.sin(theta) + 0.35 * Math.sin(2 * theta);
        break;
      case "square":
        // Band-limited odd-harmonic Fourier series: (4/pi) * sum sin((2k-1)wt)/(2k-1)
        for (let k = 1; k <= maxHarmonic; k += 2) {
          val += Math.sin(k * theta) / k;
        }
        val *= 4 / Math.PI;
        break;
      case "sawtooth":
        // Band-limited Fourier series: (2/pi) * sum (-1)^(k+1) * sin(k*wt)/k
        for (let k = 1; k <= maxHarmonic; k++) {
          const sign = k % 2 === 1 ? 1 : -1;
          val += (sign * Math.sin(k * theta)) / k;
        }
        val *= 2 / Math.PI;
        break;
    }

    raw[n] = val;
    const absVal = Math.abs(val);
    if (absVal > maxAbs) maxAbs = absVal;
  }

  const normFactor = maxAbs > 1e-12 ? 1 / maxAbs : 1;
  const messageNorm = new Float64Array(sampleCount);
  const message = new Float64Array(sampleCount);

  for (let n = 0; n < sampleCount; n++) {
    const xn = raw[n] * normFactor;
    messageNorm[n] = xn;
    message[n] = Am * xn;
  }

  return { time, message, messageNorm };
}

/**
 * Modulates the normalized message signal onto the carrier c(t) = Ac * cos(2*pi*fc*t).
 *
 * Equations implemented:
 * - AM DSB-FC: s(t) = Ac * (1 + mu * x_norm(t)) * cos(2*pi*fc*t)
 * - AM DSB-SC: s(t) = Ac * mu * x_norm(t) * cos(2*pi*fc*t)
 * - AM SSB:    s(t) = Ac * mu * [x_norm(t)*cos(wc*t) -/+ x_hat(t)*sin(wc*t)]
 *              where '-' isolates USB and '+' isolates LSB via Hilbert transform
 * - FM:        s(t) = Ac * cos(2*pi*fc*t + 2*pi*kf * integral(m(tau) dtau))
 *              with delta_f = beta * fm and kf = delta_f / Am
 */
export function modulateSignal(
  params: DSPParams,
  time: Float64Array,
  messageNorm: Float64Array
): {
  carrier: Float64Array;
  modulated: Float64Array;
  auxiliaryIdeal: Float64Array;
} {
  const n = time.length;
  const { fc, Ac, fs, modulationType, ssbSideband, amIndex, fmBeta, fm } = params;

  const carrier = new Float64Array(n);
  const modulated = new Float64Array(n);
  const auxiliaryIdeal = new Float64Array(n);
  const wc = 2 * Math.PI * fc;

  if (modulationType === "am-dsb-fc") {
    for (let i = 0; i < n; i++) {
      const cosC = Math.cos(wc * time[i]);
      const env = Ac * (1 + amIndex * messageNorm[i]);
      carrier[i] = Ac * cosC;
      modulated[i] = env * cosC;
      auxiliaryIdeal[i] = env;
    }
  } else if (modulationType === "am-dsb-sc") {
    for (let i = 0; i < n; i++) {
      const cosC = Math.cos(wc * time[i]);
      const env = Ac * amIndex * messageNorm[i];
      carrier[i] = Ac * cosC;
      modulated[i] = env * cosC;
      auxiliaryIdeal[i] = env;
    }
  } else if (modulationType === "am-ssb") {
    // Use FFT-based Hilbert transform to generate the 90-degree phase-shifted quadrature signal
    const { hilbert } = hilbertTransform(messageNorm);
    const sidebandSign = ssbSideband === "usb" ? -1 : 1;

    for (let i = 0; i < n; i++) {
      const phase = wc * time[i];
      const cosC = Math.cos(phase);
      const sinC = Math.sin(phase);
      carrier[i] = Ac * cosC;
      modulated[i] =
        Ac * amIndex * (messageNorm[i] * cosC + sidebandSign * hilbert[i] * sinC);
      // Analytic envelope magnitude for reference
      auxiliaryIdeal[i] =
        Ac * amIndex * Math.hypot(messageNorm[i], hilbert[i]);
    }
  } else {
    // Frequency Modulation via discrete-time trapezoidal phase integration
    const deltaF = fmBeta * fm;
    let phaseDev = 0;
    const phaseScale = (2 * Math.PI * deltaF) / fs;

    for (let i = 0; i < n; i++) {
      if (i > 0) {
        phaseDev += phaseScale * 0.5 * (messageNorm[i] + messageNorm[i - 1]);
      }
      const wcT = wc * time[i];
      carrier[i] = Ac * Math.cos(wcT);
      modulated[i] = Ac * Math.cos(wcT + phaseDev);
      // Ideal instantaneous frequency deviation in Hz
      auxiliaryIdeal[i] = deltaF * messageNorm[i];
    }
  }

  return { carrier, modulated, auxiliaryIdeal };
}
