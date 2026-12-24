/**
 * Core DSP configuration types, modulation modes, metrics, audio buffers,
 * benchmarks, and presets for Project SP22: AM and FM Modulation-Demodulation Workbench.
 */

export type MessageWaveform =
  | "sine"
  | "multi-tone"
  | "square"
  | "sawtooth"
  | "audio";

export type ModulationType = "am-dsb-fc" | "am-dsb-sc" | "am-ssb" | "fm";

export type SSBSideband = "usb" | "lsb";

export type AMDemodMethod = "envelope" | "coherent";

export type FMDemodMethod = "quadrature" | "pll";

export type FMEmphasis = "none" | "50us" | "75us";

export interface LoadedAudioClip {
  /** Original file or recording label */
  name: string;
  /** Original sample rate of decoded audio */
  originalSampleRate: number;
  /** Mono Float32 PCM samples normalized to [-1, 1] */
  samples: Float32Array;
  /** Duration in seconds */
  durationSec: number;
}

export interface DSPParams {
  /** Message waveform shape */
  waveform: MessageWaveform;
  /** Message frequency in Hz (100 - 2000 Hz) */
  fm: number;
  /** Message peak amplitude in Volts */
  Am: number;
  /** Carrier frequency in Hz (2000 - 20000 Hz) */
  fc: number;
  /** Carrier peak amplitude in Volts */
  Ac: number;
  /** Sampling rate in Hz */
  fs: number;
  /** Active modulation scheme */
  modulationType: ModulationType;
  /** Single sideband selection when modulationType === "am-ssb" */
  ssbSideband: SSBSideband;
  /** AM modulation index mu (0.0 to 2.0) */
  amIndex: number;
  /** AM demodulation method (Envelope or Coherent for DSB-FC; Coherent for DSB-SC/SSB) */
  amDemodMethod: AMDemodMethod;
  /** FM modulation index beta (0.1 to 10.0) */
  fmBeta: number;
  /** FM demodulation architecture */
  fmDemodMethod: FMDemodMethod;
  /** Broadcast FM pre-emphasis / de-emphasis time constant */
  fmEmphasis: FMEmphasis;
  /** Whether AWGN channel noise is active */
  noiseEnabled: boolean;
  /** Target channel SNR in dB (-5 to 45 dB) */
  channelSnrDb: number;
  /** Deterministic noise seed so slider tweaks remain smooth */
  noiseSeed: number;
  /** Start offset in seconds when waveform === "audio" */
  audioOffsetSec: number;
}

export interface DSPMetrics {
  /** Demodulated output SNR in dB comparing recovered signal vs. original message */
  demodSnrDb: number;
  /** Measured input channel SNR in dB (Infinity when noise disabled) */
  measuredChannelSnrDb: number;
  /** Estimated occupied signal bandwidth in Hz */
  estimatedBandwidthHz: number;
  /** Bandwidth formula description */
  bandwidthFormula: string;
  /** Peak frequency deviation delta_f in Hz (for FM) */
  frequencyDeviationHz: number;
  /** FM frequency sensitivity kf in Hz/V */
  kfHzPerVolt: number;
  /** True when DSB-FC modulation index mu > 1.0 */
  isOverModulated: boolean;
  /** Nyquist status: 'ok' | 'low-oversample' | 'aliasing' */
  nyquistStatus: "ok" | "low-oversample" | "aliasing";
  /** Ratio fs / fc */
  oversampleRatio: number;
  /** Effective max modulated frequency component in Hz */
  maxSignalFreqHz: number;
  /** Root-mean-square error between reference and recovered message */
  rmseVolts: number;
  /** Normalized Pearson correlation [-1, 1] between reference and demodulated */
  correlation: number;
}

export interface SpectrumData {
  /** Frequency bins in Hz (0 to fs/2) */
  freqs: Float64Array;
  /** Modulated clean signal magnitude (linear Volts) */
  modulatedMag: Float64Array;
  /** Modulated clean signal magnitude (dBV / dB relative to 1V) */
  modulatedDb: Float64Array;
  /** Noisy modulated signal magnitude (linear Volts) */
  noisyMag: Float64Array;
  /** Noisy modulated signal magnitude (dB) */
  noisyDb: Float64Array;
  /** Original message signal magnitude (linear Volts) */
  messageMag: Float64Array;
  /** Original message signal magnitude (dB) */
  messageDb: Float64Array;
  /** Demodulated output signal magnitude (linear Volts) */
  demodulatedMag: Float64Array;
  /** Demodulated output signal magnitude (dB) */
  demodulatedDb: Float64Array;
}

export interface DSPResult {
  /** Number of discrete samples (power of 2) */
  sampleCount: number;
  /** Time axis in seconds */
  time: Float64Array;
  /** Original message signal m(t) in Volts */
  message: Float64Array;
  /** Normalized message signal x_norm(t) in [-1, 1] */
  messageNorm: Float64Array;
  /** Pure carrier signal c(t) = Ac * cos(2*pi*fc*t) */
  carrier: Float64Array;
  /** Clean modulated signal s(t) */
  modulated: Float64Array;
  /** Received signal after AWGN channel r(t) = s(t) + n(t) */
  noisyModulated: Float64Array;
  /** Demodulated output m_hat(t) scaled to Volts */
  demodulated: Float64Array;
  /** Instantaneous envelope (for AM) or instantaneous frequency deviation (for FM) */
  auxiliaryTrace: Float64Array;
  /** Computed single-sided FFT spectra */
  spectrum: SpectrumData;
  /** Computed performance & Nyquist metrics */
  metrics: DSPMetrics;
}

export interface SweepPoint {
  /** Swept modulation index (mu for AM, beta for FM) */
  index: number;
  /** Resulting demodulated output SNR in dB */
  demodSnrDb: number;
  /** Estimated bandwidth in Hz at this index */
  bandwidthHz: number;
  /** Whether over-modulation occurs (DSB-FC & mu > 1) */
  isOverModulated: boolean;
}

export interface ModeBenchmarkRow {
  id: string;
  label: string;
  demodulatorLabel: string;
  bandwidthHz: number;
  demodSnrDb: number;
  rmseVolts: number;
  correlation: number;
  isActive: boolean;
}

export interface DemoPreset {
  id: string;
  label: string;
  shortTag: string;
  description: string;
  params: Partial<DSPParams>;
}
