/**
 * Full-length Audio FM Encryption & Decryption Engine.
 *
 * Encrypts arbitrary voice or music audio clips into a genuine FM-modulated
 * RIFF/WAVE file paired with a JSON Encryption Key & Parameter file (.fmkey.json):
 *
 *  Encryption Pipeline:
 *   1. Resample input audio to target FM rate fs (96 kHz Hi-Fi or 48 kHz Compact)
 *      and zero-phase Butterworth LPF to audioCutoffHz.
 *   2. Guarded Chunk Cipher (keyed by 128-bit keyHex):
 *      - Splits baseband into core chunks with smooth raised-cosine guards (zero clicks)
 *      - Permutes chunk order, flips per-chunk polarity, and applies keyed chunk time-reversal
 *   3. Optional FM Broadcast Pre-Emphasis (none / 50us / 75us).
 *   4. Keyed Frequency-Hopping FM Modulation:
 *      - Carrier frequency fc_hop[t] hops continuously across [fcMinHz, fcMaxHz]
 *        according to a cryptographic PRNG stream derived from keyHex.
 *      - Outputs standard 16-bit PCM WAV containing the encrypted FM RF signal.
 *
 *  Decryption Pipeline:
 *   1. Parses FM WAV at exact native sampleRate (no browser resampling loss).
 *   2. Regenerates exact keyed carrier hop phase and downconverts to complex I/Q.
 *   3. Block-overlapped IF zero-phase LPF -> FM demodulator (Quadrature / 2nd-Order PLL)
 *      -> Post-detection LPF -> optional De-Emphasis.
 *   4. Un-permutes chunks, discards guard ramps, undoes polarity & reversal,
 *      restores source peak amplitude, and resamples back to originalSampleRate.
 */

import { applyDeEmphasis, applyPreEmphasis, zeroPhaseLowPassFilter } from "./filters";
import type { FMDemodMethod, FMEmphasis, LoadedAudioClip } from "./types";
import { encodeMonoWav16 } from "./wav";

export interface FMEncryptionInfo {
  format: "sp22-fm-encryption-key";
  version: 1;
  createdAt: string;
  originalFileName: string;
  originalSampleRate: number;
  originalDurationSec: number;
  originalSampleCount: number;
  originalResampledCount: number;
  /** Carrier & FM parameters */
  fs: number;
  fcMinHz: number;
  fcMaxHz: number;
  fcBaseHz: number;
  deltaFHz: number;
  fmBeta: number;
  fmRefHz: number;
  fmEmphasis: FMEmphasis;
  fmDemodMethod: FMDemodMethod;
  audioCutoffHz: number;
  Ac: number;
  preEmphasisScale: number;
  /** Cipher parameters */
  cipherMode: "fm-hop-chunk-cipher-v1";
  keyHex: string;
  hopDurationSamples: number;
  chunkCoreSamples: number;
  chunkGuardSamples: number;
  numChunks: number;
  totalEncryptedSamples: number;
  sourcePeak: number;
  keyFingerprint: string;
}

export interface FMEncryptOptions {
  /** FM carrier sample rate: 96000 (7 kHz audio BW) or 48000 (5 kHz audio BW) */
  fs?: 48000 | 96000;
  /** FM modulation index multiplier (scales frequency deviation) */
  fmBeta?: number;
  /** FM demodulator preference stored in key file */
  fmDemodMethod?: FMDemodMethod;
  /** Broadcast pre/de-emphasis */
  fmEmphasis?: FMEmphasis;
  /** Optional deterministic keyHex for reproducible testing */
  keyHex?: string;
}

export interface FMEncryptOutput {
  fmSamples: Float32Array;
  fmWavBytes: Uint8Array;
  keyInfo: FMEncryptionInfo;
  keyJson: string;
  encryptedDurationSec: number;
}

export interface FMDecryptOutput {
  decryptedSamples: Float32Array;
  decryptedWavBytes: Uint8Array;
  sampleRate: number;
  durationSec: number;
  warnings: string[];
}

/**
 * Generates a cryptographically random 128-bit hex key.
 */
export function generateEncryptionKeyHex(byteLength = 16): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Deterministic 32-bit PRNG (Mulberry32) seeded from a string key + domain tag.
 */
function createSeededPrng(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function computeKeyFingerprint(
  info: Omit<FMEncryptionInfo, "keyFingerprint">
): string {
  const payload = [
    info.format,
    info.version,
    info.keyHex,
    info.fs,
    info.fcMinHz,
    info.fcMaxHz,
    info.deltaFHz,
    info.numChunks,
    info.totalEncryptedSamples,
    info.originalResampledCount,
  ].join("|");

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < payload.length; i++) {
    const ch = payload.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  return (
    h1.toString(16).padStart(8, "0") + h2.toString(16).padStart(8, "0")
  );
}

/**
 * Resamples a Float32Array from `srcRate` to `dstRate` via linear interpolation.
 */
export function resampleLinear(
  src: Float32Array,
  srcRate: number,
  dstRate: number,
  targetLength?: number
): Float32Array {
  if (src.length === 0) return new Float32Array(0);
  if (srcRate === dstRate && (!targetLength || targetLength === src.length)) {
    return new Float32Array(src);
  }
  const outLen =
    targetLength ?? Math.max(1, Math.round((src.length * dstRate) / srcRate));
  const out = new Float32Array(outLen);
  const step = srcRate / dstRate;
  const maxIdx = src.length - 1;

  for (let i = 0; i < outLen; i++) {
    const pos = i * step;
    const idx0 = Math.min(maxIdx, Math.floor(pos));
    const idx1 = Math.min(maxIdx, idx0 + 1);
    const frac = pos - idx0;
    out[i] = src[idx0] * (1 - frac) + src[idx1] * frac;
  }
  return out;
}

/**
 * Applies zeroPhaseLowPassFilter in overlapping blocks so arbitrarily long
 * audio tracks use constant bounded working memory.
 */
function lowPassBlockOverlapped(
  input: Float32Array,
  cutoffHz: number,
  fs: number
): Float32Array {
  const n = input.length;
  if (n === 0) return new Float32Array(0);
  if (n <= 65536) {
    const f64 = new Float64Array(n);
    for (let i = 0; i < n; i++) f64[i] = input[i];
    const filtered = zeroPhaseLowPassFilter(f64, cutoffHz, fs);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = filtered[i];
    return out;
  }

  const blockSize = 32768;
  const overlap = 512;
  const out = new Float32Array(n);

  for (let start = 0; start < n; start += blockSize) {
    const end = Math.min(n, start + blockSize);
    const extStart = Math.max(0, start - overlap);
    const extEnd = Math.min(n, end + overlap);
    const extLen = extEnd - extStart;

    const slice = new Float64Array(extLen);
    for (let i = 0; i < extLen; i++) {
      slice[i] = input[extStart + i];
    }

    const filtered = zeroPhaseLowPassFilter(slice, cutoffHz, fs);
    const copyOffset = start - extStart;
    const copyCount = end - start;
    for (let i = 0; i < copyCount; i++) {
      out[start + i] = filtered[copyOffset + i];
    }
  }

  return out;
}

interface CipherPlan {
  /** perm[slot] = originalChunkIndex */
  perm: Int32Array;
  polarity: Int8Array;
  reverse: Uint8Array;
  fcHop: Float64Array;
}

function buildCipherPlan(
  keyHex: string,
  numChunks: number,
  totalSamples: number,
  hopDurationSamples: number,
  fcMinHz: number,
  fcMaxHz: number
): CipherPlan {
  const prngChunk = createSeededPrng(`${keyHex}:chunks`);
  const perm = new Int32Array(numChunks);
  for (let i = 0; i < numChunks; i++) perm[i] = i;

  // Fisher-Yates shuffle
  for (let i = numChunks - 1; i > 0; i--) {
    const j = Math.floor(prngChunk() * (i + 1));
    const tmp = perm[i];
    perm[i] = perm[j];
    perm[j] = tmp;
  }

  const polarity = new Int8Array(numChunks);
  const reverse = new Uint8Array(numChunks);
  for (let i = 0; i < numChunks; i++) {
    polarity[i] = prngChunk() >= 0.5 ? 1 : -1;
    reverse[i] = prngChunk() >= 0.5 ? 1 : 0;
  }

  const numHops = Math.max(1, Math.ceil(totalSamples / hopDurationSamples));
  const prngHop = createSeededPrng(`${keyHex}:hops`);
  const fcHop = new Float64Array(numHops);
  const span = Math.max(0, fcMaxHz - fcMinHz);
  for (let h = 0; h < numHops; h++) {
    fcHop[h] = fcMinHz + prngHop() * span;
  }

  return { perm, polarity, reverse, fcHop };
}

/**
 * Encrypts an entire LoadedAudioClip (voice or music) into a keyed
 * Frequency-Hopping FM WAV file and matching JSON Encryption Info object.
 */
export function encryptAudioToFM(
  clip: LoadedAudioClip,
  options: FMEncryptOptions = {}
): FMEncryptOutput {
  if (!clip || clip.samples.length === 0) {
    throw new Error("Cannot encrypt an empty audio clip.");
  }

  const fs: 48000 | 96000 = options.fs === 48000 ? 48000 : 96000;
  const fmRefHz = 1000;
  const requestedBeta = options.fmBeta ?? (fs === 96000 ? 5.5 : 3.8);
  const fmBeta = Math.max(
    1.0,
    Math.min(fs === 96000 ? 7.5 : 4.2, requestedBeta)
  );
  const deltaFHz = Math.round(fmBeta * fmRefHz);
  const audioCutoffHz = fs === 96000 ? 7000 : 5000;
  const fcMinHz = fs === 96000 ? 14500 : 10800;
  const fcMaxHz = fs === 96000 ? 22500 : 13800;
  const fcBaseHz = Math.round((fcMinHz + fcMaxHz) / 2);
  const fmEmphasis: FMEmphasis = options.fmEmphasis ?? "none";
  const fmDemodMethod: FMDemodMethod = options.fmDemodMethod ?? "quadrature";
  const Ac = 0.95;

  const keyHex = options.keyHex ?? generateEncryptionKeyHex(16);
  const hopDurationSamples = Math.round(fs * 0.05); // 50 ms carrier hops
  const chunkCoreSamples = Math.round(fs * 0.08); // 80 ms audio chunks
  const chunkGuardSamples = fs === 96000 ? 256 : 192; // smooth raised-cosine guards

  // 1. Resample & band-limit baseband
  const resampled = resampleLinear(clip.samples, clip.originalSampleRate, fs);
  const originalResampledCount = resampled.length;
  const bandLimited = lowPassBlockOverlapped(resampled, audioCutoffHz, fs);

  let sourcePeak = 0;
  for (let i = 0; i < bandLimited.length; i++) {
    const a = Math.abs(bandLimited[i]);
    if (a > sourcePeak) sourcePeak = a;
  }
  const invPeak = sourcePeak > 1e-6 ? 1 / sourcePeak : 1;

  // 2. Guarded chunk cipher (permute + polarity + time-reversal)
  const numChunks = Math.max(
    1,
    Math.ceil(originalResampledCount / chunkCoreSamples)
  );
  const chunkStride = chunkCoreSamples + 2 * chunkGuardSamples;
  const totalEncryptedSamples = numChunks * chunkStride;

  const plan = buildCipherPlan(
    keyHex,
    numChunks,
    totalEncryptedSamples,
    hopDurationSamples,
    fcMinHz,
    fcMaxHz
  );

  const scrambled = new Float32Array(totalEncryptedSamples);
  const coreBuf = new Float32Array(chunkCoreSamples);

  for (let slot = 0; slot < numChunks; slot++) {
    const origIdx = plan.perm[slot];
    const srcStart = origIdx * chunkCoreSamples;

    for (let i = 0; i < chunkCoreSamples; i++) {
      const idx = srcStart + i;
      coreBuf[i] = idx < originalResampledCount ? bandLimited[idx] * invPeak : 0;
    }

    const pol = plan.polarity[slot];
    const rev = plan.reverse[slot] === 1;
    const dstBase = slot * chunkStride;

    // Extract ordered/polarized core
    for (let i = 0; i < chunkCoreSamples; i++) {
      const srcVal = rev ? coreBuf[chunkCoreSamples - 1 - i] : coreBuf[i];
      scrambled[dstBase + chunkGuardSamples + i] = srcVal * pol;
    }

    // Smooth raised-cosine pre-guard from 0 -> core[0]
    const firstVal = scrambled[dstBase + chunkGuardSamples];
    for (let g = 0; g < chunkGuardSamples; g++) {
      const s = Math.sin((0.5 * Math.PI * g) / chunkGuardSamples);
      scrambled[dstBase + g] = firstVal * s * s;
    }

    // Smooth raised-cosine post-guard from core[C-1] -> 0
    const lastVal = scrambled[dstBase + chunkGuardSamples + chunkCoreSamples - 1];
    const postStart = dstBase + chunkGuardSamples + chunkCoreSamples;
    for (let g = 0; g < chunkGuardSamples; g++) {
      const c = Math.cos((0.5 * Math.PI * (g + 1)) / chunkGuardSamples);
      scrambled[postStart + g] = lastVal * c * c;
    }
  }

  // 3. Optional FM pre-emphasis
  let basebandForFm: Float32Array = scrambled;
  let preEmphasisScale = 1;
  if (fmEmphasis !== "none") {
    const f64 = new Float64Array(totalEncryptedSamples);
    for (let i = 0; i < totalEncryptedSamples; i++) f64[i] = scrambled[i];
    const pre = applyPreEmphasis(f64, fmEmphasis, fs);
    let prePeak = 0;
    for (let i = 0; i < pre.length; i++) {
      const a = Math.abs(pre[i]);
      if (a > prePeak) prePeak = a;
    }
    preEmphasisScale = prePeak > 1.0 ? 1 / prePeak : 1;
    basebandForFm = new Float32Array(totalEncryptedSamples);
    for (let i = 0; i < totalEncryptedSamples; i++) {
      basebandForFm[i] = pre[i] * preEmphasisScale;
    }
  }

  // 4. Keyed Frequency-Hopping FM modulation (phase-continuous)
  const fmSamples = new Float32Array(totalEncryptedSamples);
  const twoPi = 2 * Math.PI;
  const msgScale = (twoPi * deltaFHz) / fs;
  let phaseCarrier = 0;
  let phaseMsg = 0;

  for (let i = 0; i < totalEncryptedSamples; i++) {
    const hopIdx = Math.min(
      plan.fcHop.length - 1,
      Math.floor(i / hopDurationSamples)
    );
    phaseCarrier += (twoPi * plan.fcHop[hopIdx]) / fs;
    if (phaseCarrier >= twoPi) phaseCarrier -= twoPi;

    if (i > 0) {
      phaseMsg += msgScale * 0.5 * (basebandForFm[i] + basebandForFm[i - 1]);
      if (phaseMsg >= twoPi) phaseMsg -= twoPi;
      else if (phaseMsg < 0) phaseMsg += twoPi;
    }

    fmSamples[i] = Ac * Math.cos(phaseCarrier + phaseMsg);
  }

  const fmWavBytes = encodeMonoWav16(fmSamples, fs);

  const infoBase: Omit<FMEncryptionInfo, "keyFingerprint"> = {
    format: "sp22-fm-encryption-key",
    version: 1,
    createdAt: new Date().toISOString(),
    originalFileName: clip.name,
    originalSampleRate: clip.originalSampleRate,
    originalDurationSec: clip.durationSec,
    originalSampleCount: clip.samples.length,
    originalResampledCount,
    fs,
    fcMinHz,
    fcMaxHz,
    fcBaseHz,
    deltaFHz,
    fmBeta,
    fmRefHz,
    fmEmphasis,
    fmDemodMethod,
    audioCutoffHz,
    Ac,
    preEmphasisScale,
    cipherMode: "fm-hop-chunk-cipher-v1",
    keyHex,
    hopDurationSamples,
    chunkCoreSamples,
    chunkGuardSamples,
    numChunks,
    totalEncryptedSamples,
    sourcePeak,
  };

  const keyInfo: FMEncryptionInfo = {
    ...infoBase,
    keyFingerprint: computeKeyFingerprint(infoBase),
  };

  return {
    fmSamples,
    fmWavBytes,
    keyInfo,
    keyJson: JSON.stringify(keyInfo, null, 2),
    encryptedDurationSec: totalEncryptedSamples / fs,
  };
}

/**
 * Validates and parses an Encryption Info JSON string into FMEncryptionInfo.
 */
export function parseEncryptionInfoJson(jsonText: string): FMEncryptionInfo {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    throw new Error("Invalid encryption info file: not valid JSON.");
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    (parsed as FMEncryptionInfo).format !== "sp22-fm-encryption-key"
  ) {
    throw new Error(
      "Unrecognized encryption info file: expected sp22-fm-encryption-key format."
    );
  }

  const info = parsed as FMEncryptionInfo;
  if (!info.keyHex || !info.fs || !info.deltaFHz || !info.chunkCoreSamples) {
    throw new Error("Incomplete encryption info file: missing required cipher fields.");
  }

  const { keyFingerprint, ...rest } = info;
  const expected = computeKeyFingerprint(rest);
  if (keyFingerprint !== expected) {
    throw new Error(
      "Encryption key integrity check failed (keyFingerprint mismatch). File may be corrupted or modified."
    );
  }

  return info;
}

/**
 * Decrypts an FM-modulated WAV sample array using the paired FMEncryptionInfo.
 */
export function decryptFMToAudio(
  fmSamples: Float32Array,
  fmSampleRate: number,
  keyInfo: FMEncryptionInfo
): FMDecryptOutput {
  const warnings: string[] = [];

  if (fmSampleRate !== keyInfo.fs) {
    throw new Error(
      `Sample rate mismatch: FM WAV is ${fmSampleRate} Hz, but encryption key expects ${keyInfo.fs} Hz.`
    );
  }

  if (fmSamples.length === 0) {
    throw new Error("FM WAV file contains 0 audio samples.");
  }

  if (Math.abs(fmSamples.length - keyInfo.totalEncryptedSamples) > 8) {
    warnings.push(
      `FM WAV length (${fmSamples.length} samples) differs from key metadata (${keyInfo.totalEncryptedSamples} samples). Decryption will use available samples.`
    );
  }

  const n = Math.min(fmSamples.length, keyInfo.totalEncryptedSamples);
  const fs = keyInfo.fs;
  const plan = buildCipherPlan(
    keyInfo.keyHex,
    keyInfo.numChunks,
    keyInfo.totalEncryptedSamples,
    keyInfo.hopDurationSamples,
    keyInfo.fcMinHz,
    keyInfo.fcMaxHz
  );

  // Precompute continuous carrier phase across all samples
  const twoPi = 2 * Math.PI;
  const carrierPhase = new Float64Array(n);
  let p = 0;
  for (let i = 0; i < n; i++) {
    const hopIdx = Math.min(
      plan.fcHop.length - 1,
      Math.floor(i / keyInfo.hopDurationSamples)
    );
    p += (twoPi * plan.fcHop[hopIdx]) / fs;
    if (p >= twoPi) p -= twoPi;
    carrierPhase[i] = p;
  }

  // Block-overlapped FM demodulation
  const carsonHalfBw = keyInfo.deltaFHz + keyInfo.audioCutoffHz;
  const ifCutoff = Math.min(
    keyInfo.fcMinHz * 0.94,
    fs * 0.42,
    carsonHalfBw * 1.15
  );
  const postCutoff = Math.min(fs * 0.4, keyInfo.audioCutoffHz + 600);
  const freqScale = fs / (2 * Math.PI);

  const recoveredScrambled = new Float32Array(keyInfo.totalEncryptedSamples);
  const blockSize = 32768;
  const overlap = 512;

  for (let start = 0; start < n; start += blockSize) {
    const end = Math.min(n, start + blockSize);
    const extStart = Math.max(0, start - overlap);
    const extEnd = Math.min(n, end + overlap);
    const extLen = extEnd - extStart;

    const iMix = new Float64Array(extLen);
    const qMix = new Float64Array(extLen);
    for (let j = 0; j < extLen; j++) {
      const idx = extStart + j;
      const r = fmSamples[idx];
      const cp = carrierPhase[idx];
      iMix[j] = 2 * r * Math.cos(cp);
      qMix[j] = -2 * r * Math.sin(cp);
    }

    const iFilt = zeroPhaseLowPassFilter(iMix, ifCutoff, fs);
    const qFilt = zeroPhaseLowPassFilter(qMix, ifCutoff, fs);
    const instFreqDev = new Float64Array(extLen);

    if (keyInfo.fmDemodMethod === "pll") {
      const targetLoopHz = Math.max(
        keyInfo.deltaFHz * 2.2 + keyInfo.audioCutoffHz * 2.0,
        6500
      );
      const wn = Math.min(0.55, (twoPi * targetLoopHz) / fs);
      const kp = 2 * 0.7071 * wn;
      const ki = wn * wn;
      let phiHat = extLen > 0 ? Math.atan2(qFilt[0], iFilt[0]) : 0;
      let integrator = 0;

      for (let j = 0; j < extLen; j++) {
        const mag = Math.hypot(iFilt[j], qFilt[j]);
        const iN = mag > 1e-8 ? iFilt[j] / mag : 1;
        const qN = mag > 1e-8 ? qFilt[j] / mag : 0;
        const cosP = Math.cos(phiHat);
        const sinP = Math.sin(phiHat);
        const errReal = iN * cosP + qN * sinP;
        const errImag = qN * cosP - iN * sinP;
        const phaseErr = Math.atan2(errImag, errReal);

        integrator += ki * phaseErr;
        const omegaDev = kp * phaseErr + integrator;
        instFreqDev[j] = freqScale * omegaDev;
        phiHat += omegaDev;
        if (phiHat > Math.PI) phiHat -= twoPi;
        else if (phiHat < -Math.PI) phiHat += twoPi;
      }
    } else {
      for (let j = 1; j < extLen - 1; j++) {
        const fReal = iFilt[j + 1] * iFilt[j] + qFilt[j + 1] * qFilt[j];
        const fImag = qFilt[j + 1] * iFilt[j] - iFilt[j + 1] * qFilt[j];
        const dPhiFwd = Math.atan2(fImag, fReal);

        const bReal = iFilt[j] * iFilt[j - 1] + qFilt[j] * qFilt[j - 1];
        const bImag = qFilt[j] * iFilt[j - 1] - iFilt[j] * qFilt[j - 1];
        const dPhiBwd = Math.atan2(bImag, bReal);

        instFreqDev[j] = freqScale * 0.5 * (dPhiFwd + dPhiBwd);
      }
      if (extLen > 2) {
        instFreqDev[0] = instFreqDev[1];
        instFreqDev[extLen - 1] = instFreqDev[extLen - 2];
      }
    }

    const filteredDev = zeroPhaseLowPassFilter(instFreqDev, postCutoff, fs);
    const copyOffset = start - extStart;
    const copyCount = end - start;
    const invDeltaF = 1 / Math.max(1e-6, keyInfo.deltaFHz);

    for (let j = 0; j < copyCount; j++) {
      recoveredScrambled[start + j] = filteredDev[copyOffset + j] * invDeltaF;
    }
  }

  // Undo optional FM pre-emphasis
  let deEmphasized = recoveredScrambled;
  if (keyInfo.fmEmphasis !== "none") {
    const f64 = new Float64Array(recoveredScrambled.length);
    const invScale = 1 / Math.max(1e-6, keyInfo.preEmphasisScale || 1);
    for (let i = 0; i < recoveredScrambled.length; i++) {
      f64[i] = recoveredScrambled[i] * invScale;
    }
    const de = applyDeEmphasis(f64, keyInfo.fmEmphasis, fs);
    deEmphasized = new Float32Array(de.length);
    for (let i = 0; i < de.length; i++) deEmphasized[i] = de[i];
  }

  // Un-permute chunks, discard guard ramps, undo polarity & reversal
  const chunkCore = keyInfo.chunkCoreSamples;
  const chunkGuard = keyInfo.chunkGuardSamples;
  const chunkStride = chunkCore + 2 * chunkGuard;
  const reconstructed = new Float32Array(keyInfo.originalResampledCount);

  for (let slot = 0; slot < keyInfo.numChunks; slot++) {
    const origIdx = plan.perm[slot];
    const dstStart = origIdx * chunkCore;
    const srcBase = slot * chunkStride + chunkGuard;
    const pol = plan.polarity[slot];
    const rev = plan.reverse[slot] === 1;

    for (let i = 0; i < chunkCore; i++) {
      const dstIdx = dstStart + i;
      if (dstIdx >= keyInfo.originalResampledCount) continue;
      const srcOffset = rev ? chunkCore - 1 - i : i;
      const sample = deEmphasized[srcBase + srcOffset] * pol * keyInfo.sourcePeak;
      reconstructed[dstIdx] = Math.max(-1, Math.min(1, sample));
    }
  }

  // Resample back to original sample rate
  const decryptedSamples = resampleLinear(
    reconstructed,
    fs,
    keyInfo.originalSampleRate,
    keyInfo.originalSampleCount
  );

  // Final safety clamp
  for (let i = 0; i < decryptedSamples.length; i++) {
    if (decryptedSamples[i] > 1) decryptedSamples[i] = 1;
    else if (decryptedSamples[i] < -1) decryptedSamples[i] = -1;
  }

  const decryptedWavBytes = encodeMonoWav16(
    decryptedSamples,
    keyInfo.originalSampleRate
  );

  return {
    decryptedSamples,
    decryptedWavBytes,
    sampleRate: keyInfo.originalSampleRate,
    durationSec: decryptedSamples.length / keyInfo.originalSampleRate,
    warnings,
  };
}
