/**
 * Audio clip decoding, linear resampling, normalization, and synthetic speech-like
 * test clip generation for real-audio AM/FM modulation experiments.
 */

import type { LoadedAudioClip } from "./types";

/**
 * Resamples a mono Float32Array slice starting at `offsetSec` to `targetFs`
 * using linear interpolation, returning `sampleCount` peak-normalized samples.
 */
export function extractResampledAudioSlice(
  clip: LoadedAudioClip,
  offsetSec: number,
  targetFs: number,
  sampleCount: number
): Float64Array {
  const out = new Float64Array(sampleCount);
  const src = clip.samples;
  const srcLen = src.length;
  if (srcLen === 0) return out;

  const srcRate = clip.originalSampleRate;
  const maxStartSec = Math.max(0, clip.durationSec - sampleCount / targetFs);
  const clampedOffset = Math.min(Math.max(0, offsetSec), maxStartSec);
  const startSample = clampedOffset * srcRate;
  const step = srcRate / targetFs;

  let maxAbs = 0;
  for (let i = 0; i < sampleCount; i++) {
    const pos = startSample + i * step;
    const idx0 = Math.floor(pos);
    if (idx0 >= srcLen) break;
    const idx1 = Math.min(srcLen - 1, idx0 + 1);
    const frac = pos - idx0;
    const val = src[idx0] * (1 - frac) + src[idx1] * frac;
    out[i] = val;
    const abs = Math.abs(val);
    if (abs > maxAbs) maxAbs = abs;
  }

  if (maxAbs > 1e-6) {
    const inv = 1 / maxAbs;
    for (let i = 0; i < sampleCount; i++) {
      out[i] *= inv;
    }
  }
  return out;
}

/**
 * Generates a built-in synthetic 1.5-second harmonic chord / speech-band test clip
 * (350 Hz + 700 Hz + 1150 Hz with smooth amplitude envelope) so users can test
 * audio-clip modulation immediately without selecting a local file first.
 */
export function createBuiltInAudioClip(sampleRate = 48000): LoadedAudioClip {
  const durationSec = 1.5;
  const length = Math.floor(sampleRate * durationSec);
  const samples = new Float32Array(length);

  let maxAbs = 0;
  for (let n = 0; n < length; n++) {
    const t = n / sampleRate;
    // Syllabic amplitude envelope + harmonic chord sweep
    const env = 0.55 + 0.45 * Math.sin(2 * Math.PI * 3.2 * t);
    const f0 = 330 + 90 * Math.sin(2 * Math.PI * 1.4 * t);
    const tone =
      0.55 * Math.sin(2 * Math.PI * f0 * t) +
      0.3 * Math.sin(2 * Math.PI * (2 * f0) * t) +
      0.15 * Math.sin(2 * Math.PI * (3.1 * f0) * t);
    const val = env * tone;
    samples[n] = val;
    if (Math.abs(val) > maxAbs) maxAbs = Math.abs(val);
  }

  if (maxAbs > 1e-6) {
    for (let n = 0; n < length; n++) samples[n] /= maxAbs;
  }

  return {
    name: "Built-in Harmonic Voice/Chord Test (1.5s)",
    originalSampleRate: sampleRate,
    samples,
    durationSec,
  };
}

/**
 * Mixes an AudioBuffer (mono or multi-channel) down to a normalized mono LoadedAudioClip.
 */
export function audioBufferToMonoClip(
  buffer: AudioBuffer,
  name: string
): LoadedAudioClip {
  const length = buffer.length;
  const channels = buffer.numberOfChannels;
  const mono = new Float32Array(length);

  for (let ch = 0; ch < channels; ch++) {
    const data = buffer.getChannelData(ch);
    for (let i = 0; i < length; i++) {
      mono[i] += data[i] / channels;
    }
  }

  let maxAbs = 0;
  for (let i = 0; i < length; i++) {
    const a = Math.abs(mono[i]);
    if (a > maxAbs) maxAbs = a;
  }
  if (maxAbs > 1e-6) {
    for (let i = 0; i < length; i++) mono[i] /= maxAbs;
  }

  return {
    name,
    originalSampleRate: buffer.sampleRate,
    samples: mono,
    durationSec: buffer.duration,
  };
}
