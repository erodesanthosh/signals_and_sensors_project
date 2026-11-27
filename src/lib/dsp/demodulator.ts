/**
 * Discrete-time AM and FM demodulation engine.
 *
 * - AM Envelope Detection: Full-wave rectification |r(t)| -> zero-phase LPF ->
 *   pi/2 envelope recovery scaling -> DC removal -> message amplitude restoration.
 * - AM Coherent (Synchronous) Demodulation: Multiply r(t) by 2*cos(2*pi*fc*t) ->
 *   zero-phase LPF -> DC removal -> scaling. Works for DSB-FC, DSB-SC, and SSB.
 * - FM Quadrature Discriminator: Complex baseband downconversion (I, Q) ->
 *   IF zero-phase LPF -> symmetric conjugate phase-difference discriminator ->
 *   post-detection message LPF -> DC removal -> scaling to Volts.
 */

import { removeDC, zeroPhaseLowPassFilter } from "./filters";
import { getWaveformBandwidthFactor } from "./modulator";
import type { DSPParams } from "./types";

/**
 * Computes a safe baseband message LPF cutoff frequency strictly below carrier fc.
 */
function getMessageLowPassCutoff(params: DSPParams): number {
  const bwFactor = getWaveformBandwidthFactor(params);
  const desired = Math.max(params.fm * (bwFactor + 3.5), params.fm * 4.5);
  return Math.min(params.fc * 0.42, Math.min(params.fs * 0.38, desired));
}

/**
 * Demodulates the received signal r(t) according to the active modulation mode.
 * Returns the recovered message signal (scaled to Volts) and an auxiliary trace
 * (recovered envelope for AM, or recovered instantaneous frequency deviation in Hz for FM).
 */
export function demodulateSignal(
  params: DSPParams,
  time: Float64Array,
  received: Float64Array
): {
  demodulated: Float64Array;
  auxiliaryRecovered: Float64Array;
} {
  const n = received.length;
  const {
    fc,
    Ac,
    Am,
    fs,
    modulationType,
    amIndex,
    amDemodMethod,
    fm,
    fmBeta,
  } = params;

  const wc = 2 * Math.PI * fc;
  const msgCutoff = getMessageLowPassCutoff(params);

  // FM Quadrature Frequency Discriminator
  if (modulationType === "fm") {
    const deltaF = Math.max(1e-6, fmBeta * fm);
    const iMix = new Float64Array(n);
    const qMix = new Float64Array(n);

    // Step 1: Downconvert received RF signal to complex baseband I + jQ
    for (let i = 0; i < n; i++) {
      const phase = wc * time[i];
      iMix[i] = 2 * received[i] * Math.cos(phase);
      qMix[i] = -2 * received[i] * Math.sin(phase);
    }

    // Step 2: IF low-pass filter wide enough to capture Carson's FM bandwidth
    const carsonHalfBw = deltaF + fm * getWaveformBandwidthFactor(params);
    const ifCutoff = Math.min(
      Math.min(fc * 0.85, fs * 0.42),
      Math.max(carsonHalfBw * 1.3, msgCutoff)
    );
    const iFilt = zeroPhaseLowPassFilter(iMix, ifCutoff, fs);
    const qFilt = zeroPhaseLowPassFilter(qMix, ifCutoff, fs);

    // Step 3: Symmetric conjugate phase difference dPhi/dt to avoid half-sample shift
    const instFreqDev = new Float64Array(n);
    const freqScale = fs / (2 * Math.PI);

    for (let i = 1; i < n - 1; i++) {
      // Forward difference: angle(b[i+1] * conj(b[i]))
      const fReal = iFilt[i + 1] * iFilt[i] + qFilt[i + 1] * qFilt[i];
      const fImag = qFilt[i + 1] * iFilt[i] - iFilt[i + 1] * qFilt[i];
      const dPhiFwd = Math.atan2(fImag, fReal);

      // Backward difference: angle(b[i] * conj(b[i-1]))
      const bReal = iFilt[i] * iFilt[i - 1] + qFilt[i] * qFilt[i - 1];
      const bImag = qFilt[i] * iFilt[i - 1] - iFilt[i] * qFilt[i - 1];
      const dPhiBwd = Math.atan2(bImag, bReal);

      instFreqDev[i] = freqScale * 0.5 * (dPhiFwd + dPhiBwd);
    }
    if (n > 2) {
      instFreqDev[0] = instFreqDev[1];
      instFreqDev[n - 1] = instFreqDev[n - 2];
    }

    // Step 4: Post-detection LPF at baseband message bandwidth + DC removal + scaling
    const filteredDev = zeroPhaseLowPassFilter(instFreqDev, msgCutoff, fs);
    const zeroMeanDev = removeDC(filteredDev, 0.05);
    const demodulated = new Float64Array(n);
    const voltScale = Am / deltaF;

    for (let i = 0; i < n; i++) {
      demodulated[i] = zeroMeanDev[i] * voltScale;
    }

    return {
      demodulated,
      auxiliaryRecovered: filteredDev,
    };
  }

  // Guard against zero AM modulation index
  const safeGain = Math.max(1e-6, Ac * amIndex);

  // AM DSB-FC Envelope Detection (Full-wave rectification + LPF)
  if (modulationType === "am-dsb-fc" && amDemodMethod === "envelope") {
    const rectified = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      rectified[i] = Math.abs(received[i]);
    }

    // Average of |A*cos(wc*t)| over a carrier cycle is (2/pi)*A, so scale by pi/2
    const envRaw = zeroPhaseLowPassFilter(rectified, msgCutoff, fs);
    const envelope = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      envelope[i] = envRaw[i] * (Math.PI / 2);
    }

    // Subtract steady-state DC pedestal Ac (when mu <= 1, mean(envelope) == Ac)
    const acRemoved = removeDC(envelope, 0.05);
    const demodulated = new Float64Array(n);

    if (amIndex <= 1e-4) {
      return { demodulated, auxiliaryRecovered: envelope };
    }

    const scale = Am / safeGain;
    for (let i = 0; i < n; i++) {
      demodulated[i] = acRemoved[i] * scale;
    }

    return {
      demodulated,
      auxiliaryRecovered: envelope,
    };
  }

  // AM Coherent / Synchronous Demodulation (DSB-FC, DSB-SC, and SSB)
  const mixed = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    mixed[i] = 2 * received[i] * Math.cos(wc * time[i]);
  }

  const filtered = zeroPhaseLowPassFilter(mixed, msgCutoff, fs);
  const acOnly = removeDC(filtered, 0.05);
  const demodulated = new Float64Array(n);

  if (amIndex <= 1e-4) {
    return { demodulated, auxiliaryRecovered: filtered };
  }

  const scale = Am / safeGain;
  for (let i = 0; i < n; i++) {
    demodulated[i] = acOnly[i] * scale;
  }

  return {
    demodulated,
    auxiliaryRecovered: filtered,
  };
}
