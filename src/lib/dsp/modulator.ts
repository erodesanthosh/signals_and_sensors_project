/**
 * Signal generation and modulation engine for AM (DSB-FC, DSB-SC, SSB) and FM.
 * Supports synthetic waveforms (Sine, Multi-tone, Square, Sawtooth) and
 * real resampled audio clips, plus optional FM pre-emphasis filtering.
 */

import { extractResampledAudioSlice } from "./audio";
import { hilbertTransform } from "./fft";
import { applyPreEmphasis } from "./filters";
import type { DSPParams, LoadedAudioClip } from "./types";

/**
 * Computes the effective baseband message bandwidth in Hz for filter sizing
 * and transmission bandwidth estimation.
 */
export function getEffectiveMessageBandwidthHz(params: DSPParams): number {
  switch (params.waveform) {
    case "sine":
      return params.fm;
    case "multi-tone":
      return 2 * params.fm;
    case "square":
    case "sawtooth":
      return 5 * params.fm;
    case "audio":
      // Voice / music baseband capped safely below 42% of carrier frequency
      return Math.min(params.fc * 0.4, 3800);
  }
}

/**
 * Generates the discrete-time message signal m(t) and its peak-normalized
 * representation x_norm(t) in [-1, 1].
 */
export function generateMessageSignal(
  params: DSPParams,
  sampleCount: number,
  audioClip?: LoadedAudioClip | null
): {
  time: Float64Array;
  message: Float64Array;
  messageNorm: Float64Array;
} {
  const { waveform, fm, Am, fs, audioOffsetSec } = params;
  const time = new Float64Array(sampleCount);

  for (let n = 0; n < sampleCount; n++) {
    time[n] = n / fs;
  }

  // Real audio clip path: resample uploaded / recorded clip to target fs
  if (waveform === "audio" && audioClip && audioClip.samples.length > 0) {
    const messageNorm = extractResampledAudioSlice(
      audioClip,
      audioOffsetSec,
      fs,
      sampleCount
    );
    const message = new Float64Array(sampleCount);
    for (let n = 0; n < sampleCount; n++) {
      message[n] = Am * messageNorm[n];
    }
    return { time, message, messageNorm };
  }

  const raw = new Float64Array(sampleCount);
  let maxAbs = 0;

  // Cap harmonic order safely below Nyquist and carrier frequency
  const maxSafeFreq = Math.min(fs * 0.4, Math.max(fm * 9, params.fc * 0.45));
  const maxHarmonic = Math.max(
    1,
    Math.min(9, Math.floor(maxSafeFreq / Math.max(1, fm)))
  );

  for (let n = 0; n < sampleCount; n++) {
    const t = time[n];
    const theta = 2 * Math.PI * fm * t;
    let val = 0;

    switch (waveform) {
      case "sine":
      case "audio":
        val = Math.sin(theta);
        break;
      case "multi-tone":
        val = 0.65 * Math.sin(theta) + 0.35 * Math.sin(2 * theta);
        break;
      case "square":
        for (let k = 1; k <= maxHarmonic; k += 2) {
          val += Math.sin(k * theta) / k;
        }
        val *= 4 / Math.PI;
        break;
      case "sawtooth":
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
  const {
    fc,
    Ac,
    fs,
    modulationType,
    ssbSideband,
    amIndex,
    fmBeta,
    fm,
    fmEmphasis,
  } = params;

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
    const { hilbert } = hilbertTransform(messageNorm);
    const sidebandSign = ssbSideband === "usb" ? -1 : 1;

    for (let i = 0; i < n; i++) {
      const phase = wc * time[i];
      const cosC = Math.cos(phase);
      const sinC = Math.sin(phase);
      carrier[i] = Ac * cosC;
      modulated[i] =
        Ac * amIndex * (messageNorm[i] * cosC + sidebandSign * hilbert[i] * sinC);
      auxiliaryIdeal[i] =
        Ac * amIndex * Math.hypot(messageNorm[i], hilbert[i]);
    }
  } else {
    // Frequency Modulation with optional broadcast pre-emphasis
    const basebandForFm =
      fmEmphasis !== "none"
        ? applyPreEmphasis(messageNorm, fmEmphasis, fs)
        : messageNorm;

    const deltaF = fmBeta * fm;
    let phaseDev = 0;
    const phaseScale = (2 * Math.PI * deltaF) / fs;

    for (let i = 0; i < n; i++) {
      if (i > 0) {
        phaseDev +=
          phaseScale * 0.5 * (basebandForFm[i] + basebandForFm[i - 1]);
      }
      const wcT = wc * time[i];
      carrier[i] = Ac * Math.cos(wcT);
      modulated[i] = Ac * Math.cos(wcT + phaseDev);
      auxiliaryIdeal[i] = deltaF * basebandForFm[i];
    }
  }

  return { carrier, modulated, auxiliaryIdeal };
}
