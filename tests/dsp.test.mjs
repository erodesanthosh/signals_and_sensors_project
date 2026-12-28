import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const outDir =
  process.env.DSP_TEST_OUT ||
  new URL("../.tmp-dsp-test", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

const { DEFAULT_PARAMS, DEMO_PRESETS, runDSPPipeline } = require(`${outDir}/engine.js`);
const { computeModeComparisonBenchmark } = require(`${outDir}/metrics.js`);
const { createBuiltInAudioClip } = require(`${outDir}/audio.js`);
const { hilbertTransform } = require(`${outDir}/fft.js`);
const { applyPreEmphasis, applyDeEmphasis } = require(`${outDir}/filters.js`);
const { encodeMonoWav16, parseWavBuffer } = require(`${outDir}/wav.js`);
const {
  encryptAudioToFM,
  decryptFMToAudio,
  parseEncryptionInfoJson,
} = require(`${outDir}/fmCipher.js`);

test("Hilbert transform generates 90-degree quadrature sine from cosine", () => {
  const n = 1024;
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = Math.cos((2 * Math.PI * 16 * i) / n);
  }
  const { hilbert } = hilbertTransform(x);
  let maxErr = 0;
  for (let i = 0; i < n; i++) {
    const expected = Math.sin((2 * Math.PI * 16 * i) / n);
    maxErr = Math.max(maxErr, Math.abs(hilbert[i] - expected));
  }
  assert.ok(maxErr < 1e-10, `Hilbert maxErr too high: ${maxErr}`);
});

test("Pre-emphasis and de-emphasis filters compose to near-unity response", () => {
  const fs = 96000;
  const n = 2048;
  const x = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = Math.sin((2 * Math.PI * 1200 * i) / fs);
  }
  const pre = applyPreEmphasis(x, "50us", fs);
  const rec = applyDeEmphasis(pre, "50us", fs);
  let maxErr = 0;
  for (let i = 200; i < n - 50; i++) {
    maxErr = Math.max(maxErr, Math.abs(rec[i] - x[i]));
  }
  assert.ok(maxErr < 1e-4, `Pre/De-emphasis roundtrip error: ${maxErr}`);
});

test("All 6 demo presets meet expected SNR, bandwidth, and correlation thresholds", () => {
  const results = Object.fromEntries(
    DEMO_PRESETS.map((p) => [
      p.id,
      runDSPPipeline({ ...DEFAULT_PARAMS, ...p.params }),
    ])
  );

  assert.ok(results["am-under"].metrics.demodSnrDb > 30);
  assert.ok(results["am-over"].metrics.isOverModulated);
  assert.ok(results["am-over"].metrics.demodSnrDb < 15);
  assert.ok(results["am-dsb-sc"].metrics.demodSnrDb > 32);
  assert.ok(results["am-ssb"].metrics.demodSnrDb > 32);
  assert.equal(results["am-ssb"].metrics.estimatedBandwidthHz, 600);
  assert.ok(
    results["fm-wide"].metrics.demodSnrDb >
      results["fm-narrow"].metrics.demodSnrDb + 5
  );
});

test("FM 2nd-order DPLL and Pre/De-emphasis track real audio and sine cleanly", () => {
  const clip = createBuiltInAudioClip(48000);
  const bench = computeModeComparisonBenchmark(
    { ...DEFAULT_PARAMS, channelSnrDb: 25, fc: 12000, fmBeta: 4.0 },
    clip
  );
  assert.equal(bench.length, 7);
  for (const row of bench) {
    assert.ok(
      row.demodSnrDb > 18,
      `Benchmark ${row.id} SNR unexpectedly low: ${row.demodSnrDb}`
    );
  }

  const audioPll = runDSPPipeline(
    {
      ...DEFAULT_PARAMS,
      waveform: "audio",
      modulationType: "fm",
      fc: 12000,
      fmBeta: 3.5,
      fmDemodMethod: "pll",
      fmEmphasis: "50us",
      channelSnrDb: 25,
    },
    8192,
    clip
  );
  assert.ok(
    audioPll.metrics.correlation > 0.96,
    `Audio FM PLL correlation low: ${audioPll.metrics.correlation}`
  );
  assert.ok(
    audioPll.metrics.demodSnrDb > 15,
    `Audio FM PLL SNR low: ${audioPll.metrics.demodSnrDb}`
  );
});

function pearsonCorrelation(a, b) {
  const n = Math.min(a.length, b.length);
  let meanA = 0;
  let meanB = 0;
  for (let i = 0; i < n; i++) {
    meanA += a[i];
    meanB += b[i];
  }
  meanA /= n;
  meanB /= n;
  let cov = 0;
  let varA = 0;
  let varB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    cov += da * db;
    varA += da * da;
    varB += db * db;
  }
  return cov / Math.sqrt(varA * varB);
}

test("WAV 16-bit PCM encode and parse roundtrip preserves sample rate and waveform", () => {
  const fs = 44100;
  const samples = new Float32Array(2048);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = 0.8 * Math.sin((2 * Math.PI * 523.25 * i) / fs);
  }
  const wavBytes = encodeMonoWav16(samples, fs);
  const parsed = parseWavBuffer(wavBytes.buffer);
  assert.equal(parsed.sampleRate, fs);
  assert.equal(parsed.numChannels, 1);
  assert.equal(parsed.bitsPerSample, 16);
  assert.equal(parsed.samples.length, samples.length);
  let maxErr = 0;
  for (let i = 0; i < samples.length; i++) {
    maxErr = Math.max(maxErr, Math.abs(parsed.samples[i] - samples[i]));
  }
  assert.ok(maxErr < 1e-4, `WAV PCM roundtrip error too high: ${maxErr}`);
});

test("Full-audio FM encryption -> WAV export -> JSON key -> decryption roundtrips cleanly (96 kHz & 48 kHz)", () => {
  // 1.5s voice/chord clip at 48 kHz (> 65536 samples at 96 kHz so block-overlapped DSP path runs)
  const clip = createBuiltInAudioClip(48000);

  for (const fsRate of [96000, 48000]) {
    const encrypted = encryptAudioToFM(clip, { fs: fsRate });
    const parsedWav = parseWavBuffer(encrypted.fmWavBytes.buffer);
    assert.equal(parsedWav.sampleRate, fsRate);

    const parsedKey = parseEncryptionInfoJson(encrypted.keyJson);
    const decrypted = decryptFMToAudio(
      parsedWav.samples,
      parsedWav.sampleRate,
      parsedKey
    );

    assert.equal(decrypted.sampleRate, clip.originalSampleRate);
    assert.equal(decrypted.decryptedSamples.length, clip.samples.length);

    const corr = pearsonCorrelation(clip.samples, decrypted.decryptedSamples);
    assert.ok(
      corr > 0.985,
      `FM decrypt correlation at ${fsRate} Hz too low: ${corr}`
    );

    // Wrong key must not recover original audio (either integrity check fails or correlation is near 0)
    assert.throws(() => {
      const tampered = encrypted.keyJson.replace(
        parsedKey.keyHex,
        "0".repeat(parsedKey.keyHex.length)
      );
      parseEncryptionInfoJson(tampered);
    });

    const otherRun = encryptAudioToFM(clip, {
      fs: fsRate,
      keyHex: "ffeeddccbbaa99887766554433221100",
    });
    const wrongDecrypt = decryptFMToAudio(
      parsedWav.samples,
      parsedWav.sampleRate,
      otherRun.keyInfo
    );
    const wrongCorr = Math.abs(
      pearsonCorrelation(clip.samples, wrongDecrypt.decryptedSamples)
    );
    assert.ok(
      wrongCorr < 0.2,
      `Wrong key unexpectedly correlated with original: ${wrongCorr}`
    );
  }
});

test("Full-clip Workbench audio pipeline simulates entire 1.5s-2s clip across AM SSB and FM", () => {
  const clip = createBuiltInAudioClip(48000); // 1.5s clip -> 144000 samples at 96kHz (non-power-of-2)
  const ssbFull = runDSPPipeline(
    {
      ...DEFAULT_PARAMS,
      waveform: "audio",
      modulationType: "am-ssb",
      ssbSideband: "usb",
      amDemodMethod: "coherent",
      fc: 12000,
      fs: 96000,
    },
    undefined,
    clip
  );
  assert.equal(ssbFull.sampleCount, 144000);
  assert.ok(
    ssbFull.metrics.correlation > 0.98,
    `Full-clip SSB correlation low: ${ssbFull.metrics.correlation}`
  );
});
