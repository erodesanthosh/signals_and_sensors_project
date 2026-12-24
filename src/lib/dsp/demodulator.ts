/**
 * Discrete-time AM and FM demodulation engine.
 *
 * - AM Envelope Detection: Full-wave rectification |r(t)| -> zero-phase LPF ->
 *   pi/2 recovery scaling -> DC removal -> message amplitude restoration.
 * - AM Coherent (Synchronous) Demodulation: Multiply r(t) by 2*cos(2*pi*fc*t) ->
 *   zero-phase LPF -> DC removal -> scaling. Works for DSB-FC, DSB-SC, and SSB.
 * - FM Quadrature Discriminator: Complex baseband downconversion (I, Q) ->
 *   IF zero-phase LPF -> symmetric conjugate phase difference -> post-detection LPF ->
 *   optional FM de-emphasis -> DC removal -> scaling to Volts.
 * - FM Phase-Locked Loop (DPLL): Complex baseband 2nd-order PI loop tracking
 *   instantaneous carrier phase deviation -> post-detection LPF -> optional de-emphasis.
 */

import { applyDeEmphasis, removeDC, zeroPhaseLowPassFilter } from "./filters";
import { getEffectiveMessageBandwidthHz } from "./modulator";
import type { DSPParams } from "./types";

/**
 * Computes a safe baseband message LPF cutoff frequency strictly below carrier fc.
 */
function getMessageLowPassCutoff(params: DSPParams): number {
  const effBw = getEffectiveMessageBandwidthHz(params);
  if (params.waveform === "audio") {
    return Math.min(params.fc * 0.44, Math.min(params.fs * 0.4, effBw + 600));
  }
  const desired = Math.max(effBw + 3.5 * params.fm, params.fm * 4.5);
  return Math.min(params.fc * 0.42, Math.min(params.fs * 0.38, desired));
}

/**
 * Demodulates the received signal r(t) according to the active modulation & demodulator mode.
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
    fmDemodMethod,
    fmEmphasis,
  } = params;

  const wc = 2 * Math.PI * fc;
  const msgCutoff = getMessageLowPassCutoff(params);

  // FM Demodulation (Quadrature Discriminator or 2nd-Order DPLL)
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

    // Step 2: IF low-pass filter covering Carson's FM bandwidth
    const effMsgBw = getEffectiveMessageBandwidthHz(params);
    const carsonHalfBw = deltaF + effMsgBw;
    const ifCutoff = Math.min(
      Math.min(fc * 0.85, fs * 0.42),
      Math.max(carsonHalfBw * 1.35, msgCutoff)
    );
    const iFilt = zeroPhaseLowPassFilter(iMix, ifCutoff, fs);
    const qFilt = zeroPhaseLowPassFilter(qMix, ifCutoff, fs);

    const instFreqDev = new Float64Array(n);
    const freqScale = fs / (2 * Math.PI);

    if (fmDemodMethod === "pll") {
      // 2nd-Order Complex Baseband Digital Phase-Locked Loop (DPLL)
      const targetLoopHz = Math.max(deltaF * 2.2 + effMsgBw * 2.5, 4500);
      const wn = Math.min(0.55, (2 * Math.PI * targetLoopHz) / fs);
      const zeta = 0.7071;
      const kp = 2 * zeta * wn;
      const ki = wn * wn;

      let phiHat = n > 0 ? Math.atan2(qFilt[0], iFilt[0]) : 0;
      let integrator = 0;

      for (let i = 0; i < n; i++) {
        const mag = Math.hypot(iFilt[i], qFilt[i]);
        const iN = mag > 1e-8 ? iFilt[i] / mag : 1;
        const qN = mag > 1e-8 ? qFilt[i] / mag : 0;

        const cosP = Math.cos(phiHat);
        const sinP = Math.sin(phiHat);

        // Exact baseband phase detector: angle(b_norm[i] * exp(-j*phiHat))
        const errReal = iN * cosP + qN * sinP;
        const errImag = qN * cosP - iN * sinP;
        const phaseErr = Math.atan2(errImag, errReal);

        integrator += ki * phaseErr;
        const omegaDev = kp * phaseErr + integrator;
        instFreqDev[i] = freqScale * omegaDev;

        phiHat += omegaDev;
        if (phiHat > Math.PI) phiHat -= 2 * Math.PI;
        else if (phiHat < -Math.PI) phiHat += 2 * Math.PI;
      }
    } else {
      // Symmetric central conjugate phase-difference discriminator
      for (let i = 1; i < n - 1; i++) {
        const fReal = iFilt[i + 1] * iFilt[i] + qFilt[i + 1] * qFilt[i];
        const fImag = qFilt[i + 1] * iFilt[i] - iFilt[i + 1] * qFilt[i];
        const dPhiFwd = Math.atan2(fImag, fReal);

        const bReal = iFilt[i] * iFilt[i - 1] + qFilt[i] * qFilt[i - 1];
        const bImag = qFilt[i] * iFilt[i - 1] - iFilt[i] * qFilt[i - 1];
        const dPhiBwd = Math.atan2(bImag, bReal);

        instFreqDev[i] = freqScale * 0.5 * (dPhiFwd + dPhiBwd);
      }
      if (n > 2) {
        instFreqDev[0] = instFreqDev[1];
        instFreqDev[n - 1] = instFreqDev[n - 2];
      }
    }

    // Step 4: Post-detection LPF -> optional De-emphasis -> DC removal -> Volts scaling
    const filteredDev = zeroPhaseLowPassFilter(instFreqDev, msgCutoff, fs);
    const deEmphasized =
      fmEmphasis !== "none"
        ? applyDeEmphasis(filteredDev, fmEmphasis, fs)
        : filteredDev;
    const zeroMeanDev = removeDC(deEmphasized, 0.06);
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

    const envRaw = zeroPhaseLowPassFilter(rectified, msgCutoff, fs);
    const envelope = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      envelope[i] = envRaw[i] * (Math.PI / 2);
    }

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
