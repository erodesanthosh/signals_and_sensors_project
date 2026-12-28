/**
 * Top-level DSP pipeline orchestrator, default configuration, and demo presets
 * for Project SP22 (Team 25f2100084).
 */

import { demodulateSignal } from "./demodulator";
import { computeSingleSidedSpectrum } from "./fft";
import { computeAllMetrics } from "./metrics";
import { generateMessageSignal, modulateSignal } from "./modulator";
import { addAWGN } from "./noise";
import type {
  DemoPreset,
  DSPParams,
  DSPResult,
  LoadedAudioClip,
} from "./types";

export const DEFAULT_SAMPLE_COUNT = 4096;
export const AUDIO_SAMPLE_COUNT = 8192;
export const MAX_WORKBENCH_AUDIO_SEC = 5.0;

export const DEFAULT_PARAMS: DSPParams = {
  waveform: "sine",
  fm: 500,
  Am: 1.0,
  fc: 10000,
  Ac: 1.0,
  fs: 96000,
  modulationType: "am-dsb-fc",
  ssbSideband: "usb",
  amIndex: 0.5,
  amDemodMethod: "envelope",
  fmBeta: 2.5,
  fmDemodMethod: "quadrature",
  fmEmphasis: "none",
  noiseEnabled: true,
  channelSnrDb: 28,
  noiseSeed: 252100084,
  audioOffsetSec: 0,
};

export const DEMO_PRESETS: DemoPreset[] = [
  {
    id: "am-under",
    label: "Under-modulated AM (m=0.5)",
    shortTag: "DSB-FC · m=0.5",
    description:
      "Clean envelope tracking with zero distortion and 33% modulation efficiency.",
    params: {
      modulationType: "am-dsb-fc",
      amDemodMethod: "envelope",
      waveform: "sine",
      fm: 500,
      Am: 1.0,
      fc: 10000,
      Ac: 1.0,
      fs: 96000,
      amIndex: 0.5,
      noiseEnabled: true,
      channelSnrDb: 30,
    },
  },
  {
    id: "am-over",
    label: "Over-modulated AM (m=1.5)",
    shortTag: "DSB-FC · m=1.5",
    description:
      "Demonstrates phase reversal & envelope folding distortion in non-coherent detection.",
    params: {
      modulationType: "am-dsb-fc",
      amDemodMethod: "envelope",
      waveform: "sine",
      fm: 500,
      Am: 1.0,
      fc: 10000,
      Ac: 1.0,
      fs: 96000,
      amIndex: 1.5,
      noiseEnabled: true,
      channelSnrDb: 30,
    },
  },
  {
    id: "am-dsb-sc",
    label: "DSB-SC Coherent",
    shortTag: "DSB-SC · Multi-tone",
    description:
      "Suppressed-carrier two-tone test recovered via synchronous local oscillator.",
    params: {
      modulationType: "am-dsb-sc",
      amDemodMethod: "coherent",
      waveform: "multi-tone",
      fm: 400,
      Am: 1.0,
      fc: 10000,
      Ac: 1.0,
      fs: 96000,
      amIndex: 0.85,
      noiseEnabled: true,
      channelSnrDb: 25,
    },
  },
  {
    id: "am-ssb",
    label: "SSB-USB (Hilbert)",
    shortTag: "SSB · USB",
    description:
      "Single Sideband via FFT Hilbert transform isolating fc + fm with 50% bandwidth.",
    params: {
      modulationType: "am-ssb",
      ssbSideband: "usb",
      amDemodMethod: "coherent",
      waveform: "sine",
      fm: 600,
      Am: 1.0,
      fc: 10000,
      Ac: 1.0,
      fs: 96000,
      amIndex: 1.0,
      noiseEnabled: true,
      channelSnrDb: 25,
    },
  },
  {
    id: "fm-narrow",
    label: "Narrowband FM (β=0.5)",
    shortTag: "NBFM · β=0.5",
    description:
      "Low-deviation FM (Δf = 250 Hz) with compact spectrum similar to AM.",
    params: {
      modulationType: "fm",
      fmDemodMethod: "quadrature",
      fmEmphasis: "none",
      waveform: "sine",
      fm: 500,
      Am: 1.0,
      fc: 12000,
      Ac: 1.0,
      fs: 96000,
      fmBeta: 0.5,
      noiseEnabled: true,
      channelSnrDb: 25,
    },
  },
  {
    id: "fm-wide",
    label: "Wideband FM (β=5.0)",
    shortTag: "WBFM · β=5.0",
    description:
      "High-deviation FM (Δf = 2.5 kHz) showing Bessel sidebands & FM noise-immunity gain.",
    params: {
      modulationType: "fm",
      fmDemodMethod: "quadrature",
      fmEmphasis: "none",
      waveform: "sine",
      fm: 500,
      Am: 1.0,
      fc: 12000,
      Ac: 1.0,
      fs: 96000,
      fmBeta: 5.0,
      noiseEnabled: true,
      channelSnrDb: 25,
    },
  },
];

/**
 * Executes the complete discrete-time simulation pipeline.
 */
export function runDSPPipeline(
  params: DSPParams,
  sampleCount?: number,
  audioClip?: LoadedAudioClip | null
): DSPResult {
  let n = sampleCount;
  if (n === undefined) {
    if (params.waveform === "audio" && audioClip && audioClip.samples.length > 0) {
      const dur = Math.min(MAX_WORKBENCH_AUDIO_SEC, audioClip.durationSec);
      n = Math.max(1024, Math.round(dur * params.fs));
    } else if (params.waveform === "audio") {
      n = AUDIO_SAMPLE_COUNT;
    } else {
      n = DEFAULT_SAMPLE_COUNT;
    }
  }

  const { time, message, messageNorm } = generateMessageSignal(
    params,
    n,
    audioClip
  );

  const { carrier, modulated, auxiliaryIdeal } = modulateSignal(
    params,
    time,
    messageNorm
  );

  const { noisySignal: noisyModulated, measuredSnrDb } = addAWGN(
    modulated,
    params.channelSnrDb,
    params.noiseEnabled,
    params.noiseSeed
  );

  const { demodulated, auxiliaryRecovered } = demodulateSignal(
    params,
    time,
    noisyModulated
  );

  const modSpec = computeSingleSidedSpectrum(modulated, params.fs);
  const noisySpec = computeSingleSidedSpectrum(noisyModulated, params.fs);
  const msgSpec = computeSingleSidedSpectrum(message, params.fs);
  const demodSpec = computeSingleSidedSpectrum(demodulated, params.fs);

  const metrics = computeAllMetrics(
    params,
    message,
    demodulated,
    measuredSnrDb
  );

  return {
    sampleCount: n,
    time,
    message,
    messageNorm,
    carrier,
    modulated,
    noisyModulated,
    demodulated,
    auxiliaryTrace:
      params.modulationType === "fm" ? auxiliaryRecovered : auxiliaryIdeal,
    spectrum: {
      freqs: modSpec.freqs,
      modulatedMag: modSpec.magLinear,
      modulatedDb: modSpec.magDb,
      noisyMag: noisySpec.magLinear,
      noisyDb: noisySpec.magDb,
      messageMag: msgSpec.magLinear,
      messageDb: msgSpec.magDb,
      demodulatedMag: demodSpec.magLinear,
      demodulatedDb: demodSpec.magDb,
    },
    metrics,
  };
}
