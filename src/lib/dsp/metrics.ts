/**
 * DSP quality metrics, Nyquist validation, bandwidth estimation,
 * and modulation-index sweep analysis.
 */

import { demodulateSignal } from "./demodulator";
import {
  generateMessageSignal,
  getWaveformBandwidthFactor,
  modulateSignal,
} from "./modulator";
import { addAWGN } from "./noise";
import type { DSPMetrics, DSPParams, SweepPoint } from "./types";

/**
 * Estimates occupied transmission bandwidth and returns its textbook formula.
 */
export function estimateBandwidth(params: DSPParams): {
  bandwidthHz: number;
  formula: string;
} {
  const bwFactor = getWaveformBandwidthFactor(params);
  const effectiveFm = params.fm * (params.waveform === "sine" ? 1 : bwFactor);

  switch (params.modulationType) {
    case "am-dsb-fc":
      return {
        bandwidthHz: 2 * effectiveFm,
        formula:
          params.waveform === "sine"
            ? "BW = 2 · fm (USB + LSB)"
            : `BW ≈ 2 · (${bwFactor}·fm) (Multi-harmonic AM)`,
      };
    case "am-dsb-sc":
      return {
        bandwidthHz: 2 * effectiveFm,
        formula:
          params.waveform === "sine"
            ? "BW = 2 · fm (Suppressed Carrier)"
            : `BW ≈ 2 · (${bwFactor}·fm) (DSB-SC)`,
      };
    case "am-ssb":
      return {
        bandwidthHz: effectiveFm,
        formula:
          params.waveform === "sine"
            ? `BW = fm (${params.ssbSideband.toUpperCase()} only)`
            : `BW ≈ ${bwFactor}·fm (${params.ssbSideband.toUpperCase()} only)`,
      };
    case "fm": {
      const deltaF = params.fmBeta * params.fm;
      return {
        bandwidthHz: 2 * (deltaF + effectiveFm),
        formula: "Carson's Rule: BW ≈ 2 · (Δf + fm)",
      };
    }
  }
}

/**
 * Evaluates Nyquist criterion and practical DSP oversampling margin.
 */
export function evaluateNyquist(
  params: DSPParams,
  estimatedBandwidthHz: number
): {
  nyquistStatus: "ok" | "low-oversample" | "aliasing";
  oversampleRatio: number;
  maxSignalFreqHz: number;
} {
  const halfBw = estimatedBandwidthHz * 0.5;
  const maxSignalFreqHz = params.fc + halfBw;
  const oversampleRatio = params.fs / Math.max(1, params.fc);

  if (params.fs <= 2 * maxSignalFreqHz || params.fs <= 2 * params.fc) {
    return { nyquistStatus: "aliasing", oversampleRatio, maxSignalFreqHz };
  }
  if (params.fs < 4 * params.fc) {
    return { nyquistStatus: "low-oversample", oversampleRatio, maxSignalFreqHz };
  }
  return { nyquistStatus: "ok", oversampleRatio, maxSignalFreqHz };
}

/**
 * Computes demodulated SNR (in dB), RMSE, and correlation between original message m(t)
 * and recovered output m_hat(t), trimming 6% from edges to exclude filter boundary effects.
 */
export function computeRecoveryMetrics(
  reference: Float64Array,
  recovered: Float64Array
): {
  demodSnrDb: number;
  rmseVolts: number;
  correlation: number;
} {
  const n = reference.length;
  const trim = Math.floor(n * 0.06);
  const start = trim;
  const end = Math.max(start + 1, n - trim);
  const count = end - start;

  let sigPowerSum = 0;
  let errPowerSum = 0;
  let refMean = 0;
  let recMean = 0;

  for (let i = start; i < end; i++) {
    refMean += reference[i];
    recMean += recovered[i];
  }
  refMean /= count;
  recMean /= count;

  let cov = 0;
  let refVar = 0;
  let recVar = 0;

  for (let i = start; i < end; i++) {
    const r = reference[i];
    const h = recovered[i];
    const err = h - r;
    sigPowerSum += r * r;
    errPowerSum += err * err;

    const dr = r - refMean;
    const dh = h - recMean;
    cov += dr * dh;
    refVar += dr * dr;
    recVar += dh * dh;
  }

  const sigPower = sigPowerSum / count;
  const errPower = errPowerSum / count;
  const rmseVolts = Math.sqrt(errPower);

  let demodSnrDb: number;
  if (sigPower <= 1e-15) {
    demodSnrDb = 0;
  } else if (errPower <= 1e-15) {
    demodSnrDb = 80;
  } else {
    demodSnrDb = Math.max(-20, Math.min(80, 10 * Math.log10(sigPower / errPower)));
  }

  const denom = Math.sqrt(refVar * recVar);
  const correlation = denom > 1e-15 ? cov / denom : 0;

  return { demodSnrDb, rmseVolts, correlation };
}

/**
 * Builds the complete DSPMetrics object for the current simulation run.
 */
export function computeAllMetrics(
  params: DSPParams,
  reference: Float64Array,
  recovered: Float64Array,
  measuredChannelSnrDb: number
): DSPMetrics {
  const { bandwidthHz, formula } = estimateBandwidth(params);
  const { nyquistStatus, oversampleRatio, maxSignalFreqHz } = evaluateNyquist(
    params,
    bandwidthHz
  );
  const { demodSnrDb, rmseVolts, correlation } = computeRecoveryMetrics(
    reference,
    recovered
  );

  const frequencyDeviationHz =
    params.modulationType === "fm" ? params.fmBeta * params.fm : 0;
  const kfHzPerVolt =
    params.modulationType === "fm" && params.Am > 0
      ? frequencyDeviationHz / params.Am
      : 0;

  const isOverModulated =
    params.modulationType === "am-dsb-fc" && params.amIndex > 1.0;

  return {
    demodSnrDb,
    measuredChannelSnrDb,
    estimatedBandwidthHz: bandwidthHz,
    bandwidthFormula: formula,
    frequencyDeviationHz,
    kfHzPerVolt,
    isOverModulated,
    nyquistStatus,
    oversampleRatio,
    maxSignalFreqHz,
    rmseVolts,
    correlation,
  };
}

/**
 * Runs a fast modulation-index sweep across 18 operating points to plot how
 * varying mu (AM) or beta (FM) affects Demodulated SNR and Bandwidth.
 * Uses N=2048 samples per sweep point for crisp sub-15ms UI responsiveness.
 */
export function computeModulationIndexSweep(params: DSPParams): SweepPoint[] {
  const sweepSamples = 2048;
  const { time, message, messageNorm } = generateMessageSignal(
    params,
    sweepSamples
  );

  const isFm = params.modulationType === "fm";
  const values = isFm
    ? [0.2, 0.5, 0.8, 1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0, 6.0, 7.0, 8.0, 9.0, 10.0]
    : [0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 1.0, 1.1, 1.25, 1.4, 1.6, 1.8, 2.0];

  return values.map((idx) => {
    const stepParams: DSPParams = isFm
      ? { ...params, fmBeta: idx }
      : { ...params, amIndex: idx };

    const { modulated } = modulateSignal(stepParams, time, messageNorm);
    const { noisySignal } = addAWGN(
      modulated,
      stepParams.channelSnrDb,
      stepParams.noiseEnabled,
      stepParams.noiseSeed
    );
    const { demodulated } = demodulateSignal(stepParams, time, noisySignal);
    const { demodSnrDb } = computeRecoveryMetrics(message, demodulated);
    const { bandwidthHz } = estimateBandwidth(stepParams);

    return {
      index: idx,
      demodSnrDb,
      bandwidthHz,
      isOverModulated: stepParams.modulationType === "am-dsb-fc" && idx > 1.0,
    };
  });
}
