"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Download,
  FileAudio,
  FileJson,
  KeyRound,
  Lock,
  Mic,
  Radio,
  ShieldCheck,
  Sparkles,
  Square,
  Unlock,
  Upload,
  Volume2,
} from "lucide-react";
import { audioBufferToMonoClip, createBuiltInAudioClip } from "@/lib/dsp/audio";
import {
  decryptFMToAudio,
  encryptAudioToFM,
  parseEncryptionInfoJson,
  type FMEncryptionInfo,
} from "@/lib/dsp/fmCipher";
import type { FMDemodMethod, FMEmphasis, LoadedAudioClip } from "@/lib/dsp/types";
import { encodeMonoWav16, parseWavBuffer } from "@/lib/dsp/wav";

interface FMAudioVaultProps {
  audioClip: LoadedAudioClip | null;
  onAudioClipChange: (clip: LoadedAudioClip) => void;
}

interface EncryptedBundle {
  baseName: string;
  fmWavBlob: Blob;
  fmWavUrl: string;
  fmWavBytes: Uint8Array;
  keyInfo: FMEncryptionInfo;
  keyJson: string;
  encryptedDurationSec: number;
}

interface DecryptedResult {
  fileName: string;
  wavBlob: Blob;
  wavUrl: string;
  sampleRate: number;
  durationSec: number;
  warnings: string[];
  matchedOriginalCorr: number | null;
}

function sanitizeBaseName(name: string): string {
  const withoutExt = name.replace(/\.[^/.]+$/, "");
  const cleaned = withoutExt.replace(/[^a-zA-Z0-9_-]+/g, "_").replace(/^_+|_+$/g, "");
  return cleaned || "audio";
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function computeQuickCorrelation(a: Float32Array, b: Float32Array): number | null {
  const n = Math.min(a.length, b.length);
  if (n < 16) return null;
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
  const denom = Math.sqrt(varA * varB);
  return denom > 1e-12 ? cov / denom : null;
}

export function FMAudioVault({
  audioClip,
  onAudioClipChange,
}: FMAudioVaultProps) {
  // Source audio state
  const sourceInputRef = useRef<HTMLInputElement | null>(null);
  const [sourceStatus, setSourceStatus] = useState<string | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);

  // Encryption options
  const [fmSampleRate, setFmSampleRate] = useState<48000 | 96000>(96000);
  const [fmBeta, setFmBeta] = useState<number>(5.5);
  const [fmEmphasis, setFmEmphasis] = useState<FMEmphasis>("none");
  const [fmDemodMethod, setFmDemodMethod] =
    useState<FMDemodMethod>("quadrature");
  const [isEncrypting, setIsEncrypting] = useState(false);
  const [encryptError, setEncryptError] = useState<string | null>(null);
  const [encryptedBundle, setEncryptedBundle] =
    useState<EncryptedBundle | null>(null);
  const [showKeyJsonPreview, setShowKeyJsonPreview] = useState(false);

  // Decryption inputs & result
  const fmWavInputRef = useRef<HTMLInputElement | null>(null);
  const keyFileInputRef = useRef<HTMLInputElement | null>(null);
  const [loadedFmFileName, setLoadedFmFileName] = useState<string | null>(null);
  const [loadedFmSamples, setLoadedFmSamples] = useState<Float32Array | null>(
    null
  );
  const [loadedFmRate, setLoadedFmRate] = useState<number | null>(null);
  const [loadedFmUrl, setLoadedFmUrl] = useState<string | null>(null);

  const [loadedKeyFileName, setLoadedKeyFileName] = useState<string | null>(
    null
  );
  const [loadedKeyInfo, setLoadedKeyInfo] = useState<FMEncryptionInfo | null>(
    null
  );
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [decryptError, setDecryptError] = useState<string | null>(null);
  const [decryptedResult, setDecryptedResult] =
    useState<DecryptedResult | null>(null);

  // Build playable URL whenever audioClip changes and revoke on cleanup
  const sourceUrl = useMemo(() => {
    if (!audioClip) return null;
    const wavBytes = encodeMonoWav16(
      audioClip.samples,
      audioClip.originalSampleRate
    );
    const blob = new Blob([wavBytes.slice().buffer], { type: "audio/wav" });
    return URL.createObjectURL(blob);
  }, [audioClip]);

  useEffect(() => {
    return () => {
      if (sourceUrl) URL.revokeObjectURL(sourceUrl);
    };
  }, [sourceUrl]);

  // Revoke generated URLs on replacement/unmount
  useEffect(() => {
    return () => {
      if (encryptedBundle?.fmWavUrl) {
        URL.revokeObjectURL(encryptedBundle.fmWavUrl);
      }
    };
  }, [encryptedBundle]);

  useEffect(() => {
    return () => {
      if (loadedFmUrl) URL.revokeObjectURL(loadedFmUrl);
    };
  }, [loadedFmUrl]);

  useEffect(() => {
    return () => {
      if (decryptedResult?.wavUrl) {
        URL.revokeObjectURL(decryptedResult.wavUrl);
      }
    };
  }, [decryptedResult]);

  const handleSourceFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSourceStatus("Decoding audio file...");
    setEncryptError(null);

    try {
      const arrayBuf = await file.arrayBuffer();

      // Prefer native WAV parser for .wav files to preserve exact sample rate
      if (file.name.toLowerCase().endsWith(".wav")) {
        try {
          const parsed = parseWavBuffer(arrayBuf);
          let maxAbs = 0;
          for (let i = 0; i < parsed.samples.length; i++) {
            const a = Math.abs(parsed.samples[i]);
            if (a > maxAbs) maxAbs = a;
          }
          const normalized = new Float32Array(parsed.samples.length);
          const scale = maxAbs > 1e-6 ? 1 / maxAbs : 1;
          for (let i = 0; i < parsed.samples.length; i++) {
            normalized[i] = parsed.samples[i] * scale;
          }
          onAudioClipChange({
            name: file.name,
            originalSampleRate: parsed.sampleRate,
            samples: normalized,
            durationSec: parsed.durationSec,
          });
          setSourceStatus(null);
          return;
        } catch {
          // Fall back to browser decoder for non-standard WAV codecs
        }
      }

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      const clip = audioBufferToMonoClip(decoded, file.name);
      await ctx.close();
      onAudioClipChange(clip);
      setSourceStatus(null);
    } catch {
      setSourceStatus(
        "Could not decode this audio file. Try WAV, MP3, OGG, M4A, or FLAC."
      );
    } finally {
      e.target.value = "";
    }
  };

  const toggleMicRecord = async () => {
    if (isRecording && mediaRecorderRef.current) {
      if (mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia) {
      setSourceStatus(
        typeof window !== "undefined" && !window.isSecureContext
          ? "Live mic recording requires HTTPS or localhost (browsers block mic access over plain HTTP LAN URLs). Please upload an audio file instead."
          : "Microphone API is unavailable in this browser."
      );
      return;
    }

    try {
      setIsRecording(true);
      setSourceStatus("Recording voice... Click Stop when finished.");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      const chunks: BlobPart[] = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType });
          const AudioCtx =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext: typeof AudioContext })
              .webkitAudioContext;
          const ctx = new AudioCtx();
          const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
          const clip = audioBufferToMonoClip(
            decoded,
            `Voice_Recording_${new Date().toTimeString().slice(0, 8).replace(/:/g, "")}.wav`
          );
          await ctx.close();
          onAudioClipChange(clip);
          setSourceStatus(null);
        } catch {
          setSourceStatus("Failed to decode microphone recording.");
        } finally {
          mediaRecorderRef.current = null;
          setIsRecording(false);
        }
      };

      recorder.start();
    } catch {
      setIsRecording(false);
      setSourceStatus("Microphone permission denied or unavailable.");
    }
  };

  const handleLoadBuiltIn = () => {
    onAudioClipChange(createBuiltInAudioClip(48000));
    setSourceStatus(null);
    setEncryptError(null);
  };

  const handleEncrypt = () => {
    if (!audioClip) {
      setEncryptError("Add or record an audio file first.");
      return;
    }
    setIsEncrypting(true);
    setEncryptError(null);

    // Defer slightly so React paints loading state before DSP loop
    setTimeout(() => {
      try {
        const out = encryptAudioToFM(audioClip, {
          fs: fmSampleRate,
          fmBeta,
          fmEmphasis,
          fmDemodMethod,
        });
        const fmWavBlob = new Blob([out.fmWavBytes.slice().buffer], {
          type: "audio/wav",
        });
        const fmWavUrl = URL.createObjectURL(fmWavBlob);
        setEncryptedBundle({
          baseName: sanitizeBaseName(audioClip.name),
          fmWavBlob,
          fmWavUrl,
          fmWavBytes: out.fmWavBytes,
          keyInfo: out.keyInfo,
          keyJson: out.keyJson,
          encryptedDurationSec: out.encryptedDurationSec,
        });
      } catch (err) {
        setEncryptError(
          err instanceof Error ? err.message : "FM encryption failed."
        );
      } finally {
        setIsEncrypting(false);
      }
    }, 25);
  };

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const downloadFmWav = () => {
    if (!encryptedBundle) return;
    triggerDownload(
      encryptedBundle.fmWavBlob,
      `${encryptedBundle.baseName}_fm_encrypted.wav`
    );
  };

  const downloadKeyJson = () => {
    if (!encryptedBundle) return;
    const blob = new Blob([encryptedBundle.keyJson], {
      type: "application/json;charset=utf-8",
    });
    triggerDownload(blob, `${encryptedBundle.baseName}_fm_key.fmkey.json`);
  };

  const downloadBothFiles = () => {
    if (!encryptedBundle) return;
    downloadFmWav();
    setTimeout(() => downloadKeyJson(), 200);
  };

  const sendEncryptedToDecryptor = () => {
    if (!encryptedBundle) return;
    const parsed = parseWavBuffer(encryptedBundle.fmWavBytes.slice().buffer);
    const previewBlob = new Blob([encryptedBundle.fmWavBytes.slice().buffer], {
      type: "audio/wav",
    });
    setLoadedFmFileName(`${encryptedBundle.baseName}_fm_encrypted.wav`);
    setLoadedFmSamples(parsed.samples);
    setLoadedFmRate(parsed.sampleRate);
    setLoadedFmUrl(URL.createObjectURL(previewBlob));

    setLoadedKeyFileName(`${encryptedBundle.baseName}_fm_key.fmkey.json`);
    setLoadedKeyInfo(encryptedBundle.keyInfo);
    setDecryptError(null);
    setDecryptedResult(null);
  };

  const handleFmWavUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDecryptError(null);
    setDecryptedResult(null);

    try {
      const buf = await file.arrayBuffer();
      const parsed = parseWavBuffer(buf);
      const previewBlob = new Blob([buf], { type: "audio/wav" });
      setLoadedFmFileName(file.name);
      setLoadedFmSamples(parsed.samples);
      setLoadedFmRate(parsed.sampleRate);
      setLoadedFmUrl(URL.createObjectURL(previewBlob));
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Could not read FM WAV file. Ensure it is an uncompressed WAV file.";
      setDecryptError(
        msg.includes("RIFF/WAVE")
          ? `${msg} If you shared it over a messaging app, send it as a Document/File so compression doesn't convert it away from WAV.`
          : msg
      );
    } finally {
      e.target.value = "";
    }
  };

  const handleKeyFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDecryptError(null);
    setDecryptedResult(null);

    try {
      const text = await file.text();
      const info = parseEncryptionInfoJson(text);
      setLoadedKeyFileName(file.name);
      setLoadedKeyInfo(info);
    } catch (err) {
      setLoadedKeyFileName(null);
      setLoadedKeyInfo(null);
      setDecryptError(
        err instanceof Error ? err.message : "Invalid encryption info file."
      );
    } finally {
      e.target.value = "";
    }
  };

  const handleDecrypt = () => {
    if (!loadedFmSamples || !loadedFmRate) {
      setDecryptError("Upload the FM encrypted .wav file first.");
      return;
    }
    if (!loadedKeyInfo) {
      setDecryptError("Upload the paired .fmkey.json encryption info file.");
      return;
    }

    setIsDecrypting(true);
    setDecryptError(null);

    setTimeout(() => {
      try {
        const out = decryptFMToAudio(
          loadedFmSamples,
          loadedFmRate,
          loadedKeyInfo
        );
        const wavBlob = new Blob([out.decryptedWavBytes.slice().buffer], {
          type: "audio/wav",
        });
        const wavUrl = URL.createObjectURL(wavBlob);

        let corr: number | null = null;
        if (
          audioClip &&
          audioClip.name === loadedKeyInfo.originalFileName &&
          audioClip.samples.length === out.decryptedSamples.length
        ) {
          corr = computeQuickCorrelation(
            audioClip.samples,
            out.decryptedSamples
          );
        }

        const origBase = sanitizeBaseName(loadedKeyInfo.originalFileName);
        setDecryptedResult({
          fileName: `${origBase}_decrypted.wav`,
          wavBlob,
          wavUrl,
          sampleRate: out.sampleRate,
          durationSec: out.durationSec,
          warnings: out.warnings,
          matchedOriginalCorr: corr,
        });
      } catch (err) {
        setDecryptError(
          err instanceof Error ? err.message : "FM decryption failed."
        );
      } finally {
        setIsDecrypting(false);
      }
    }, 25);
  };

  return (
    <div className="space-y-5">
      {/* Intro Banner */}
      <div className="rounded-xl border border-sky-500/25 bg-gradient-to-r from-[#0d1525] via-[#0d131f] to-[#111528] p-4 shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-violet-500/30 bg-violet-500/15 text-violet-300">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-100 sm:text-base">
                Full-Audio FM Encryption &amp; Decryption Studio
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Upload any voice recording or song (WAV, MP3, OGG, M4A), encrypt
                it into a Frequency-Hopping FM{" "}
                <code className="text-sky-300">.wav</code> + Encryption Info{" "}
                <code className="text-amber-300">.fmkey.json</code>, listen or
                download both files, and decrypt any FM{" "}
                <code className="text-sky-300">.wav</code> back using its
                matching key file.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 font-mono text-[11px] text-emerald-300">
            <ShieldCheck className="h-4 w-4" />
            <span>128-bit Key · Hopping Carrier · Raised-Cosine Guarded</span>
          </div>
        </div>
      </div>

      {/* Main Two-Column Encrypt / Decrypt Grid */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* LEFT CARD: ENCRYPT AUDIO -> FM WAV + KEY JSON */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0d131f] p-5 shadow-lg">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Lock className="h-4 w-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  1. Encrypt Audio File → FM WAV + Key Info
                </h3>
              </div>
              <span className="rounded-full bg-sky-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300">
                TRANSMITTER
              </span>
            </div>

            {/* Source Upload / Mic / Built-in */}
            <input
              ref={sourceInputRef}
              type="file"
              accept="audio/*,.wav,.mp3,.ogg,.m4a,.flac,.aac"
              onChange={handleSourceFileUpload}
              className="hidden"
            />

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              <button
                type="button"
                onClick={() => sourceInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/50 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-200 transition-colors hover:bg-sky-500/25"
              >
                <Upload className="h-3.5 w-3.5" />
                Add WAV / Song
              </button>

              <button
                type="button"
                onClick={toggleMicRecord}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                  isRecording
                    ? "border-rose-500/70 bg-rose-500/25 text-rose-200"
                    : "border-slate-700 bg-[#080d16] text-slate-200 hover:border-slate-600"
                }`}
              >
                {isRecording ? (
                  <Square className="h-3.5 w-3.5 fill-current text-rose-300" />
                ) : (
                  <Mic className="h-3.5 w-3.5 text-rose-400" />
                )}
                {isRecording ? "Stop Mic" : "Record Voice"}
              </button>

              <button
                type="button"
                onClick={handleLoadBuiltIn}
                className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-[#080d16] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:text-white"
              >
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                Test Voice Clip
              </button>
            </div>

            {sourceStatus && (
              <div className="rounded-lg border border-amber-500/30 bg-amber-950/25 px-3 py-2 text-xs text-amber-200">
                {sourceStatus}
              </div>
            )}

            {/* Loaded Source Preview */}
            {audioClip ? (
              <div className="space-y-2.5 rounded-lg border border-slate-800 bg-[#080d16] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <FileAudio className="h-4 w-4 shrink-0 text-sky-400" />
                    <span className="truncate text-xs font-semibold text-slate-100">
                      {audioClip.name}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] text-slate-400">
                    {audioClip.durationSec.toFixed(2)}s ·{" "}
                    {(audioClip.originalSampleRate / 1000).toFixed(1)} kHz
                  </span>
                </div>
                {sourceUrl && (
                  <div>
                    <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                      <Volume2 className="h-3 w-3 text-sky-400" />
                      Listen to Original Audio
                    </div>
                    <audio
                      controls
                      src={sourceUrl}
                      className="h-9 w-full"
                    />
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-slate-700 bg-[#080d16]/70 px-4 py-5 text-center text-xs text-slate-400">
                No audio loaded yet. Click <strong>Add WAV / Song</strong> to
                upload any voice or music file.
              </div>
            )}

            {/* FM Cipher Settings */}
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-slate-800 bg-[#080d16] p-3 sm:grid-cols-2">
              <div>
                <div className="mb-1.5 text-[11px] font-medium text-slate-400">
                  FM WAV Quality / Rate
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      [96000, "96 kHz Hi-Fi"],
                      [48000, "48 kHz Compact"],
                    ] as [48000 | 96000, string][]
                  ).map(([rate, label]) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => {
                        setFmSampleRate(rate);
                        setFmBeta(rate === 96000 ? 5.5 : 3.8);
                      }}
                      className={`rounded-md px-2 py-1.5 font-mono text-[11px] transition-colors ${
                        fmSampleRate === rate
                          ? "bg-sky-500/20 font-semibold text-sky-300 ring-1 ring-sky-500/50"
                          : "bg-slate-900 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-400">
                  <span>FM Index (β)</span>
                  <span className="font-mono text-sky-300">
                    β = {fmBeta.toFixed(1)} (Δf = {(fmBeta * 1000).toFixed(0)}{" "}
                    Hz)
                  </span>
                </div>
                <input
                  type="range"
                  min={1.0}
                  max={fmSampleRate === 96000 ? 7.5 : 4.2}
                  step={0.1}
                  value={fmBeta}
                  onChange={(e) => setFmBeta(parseFloat(e.target.value))}
                  className="dsp-slider mt-1 w-full"
                />
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-medium text-slate-400">
                  Broadcast Pre-Emphasis
                </div>
                <div className="grid grid-cols-3 gap-1">
                  {(["none", "50us", "75us"] as FMEmphasis[]).map((emp) => (
                    <button
                      key={emp}
                      type="button"
                      onClick={() => setFmEmphasis(emp)}
                      className={`rounded-md px-2 py-1 font-mono text-[11px] transition-colors ${
                        fmEmphasis === emp
                          ? "bg-violet-500/20 font-semibold text-violet-300 ring-1 ring-violet-500/50"
                          : "bg-slate-900 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {emp === "none" ? "Off" : emp}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-medium text-slate-400">
                  Preferred Demodulator
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      ["quadrature", "Quadrature"],
                      ["pll", "2nd-Ord PLL"],
                    ] as [FMDemodMethod, string][]
                  ).map(([method, label]) => (
                    <button
                      key={method}
                      type="button"
                      onClick={() => setFmDemodMethod(method)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                        fmDemodMethod === method
                          ? "bg-emerald-500/20 font-semibold text-emerald-300 ring-1 ring-emerald-500/50"
                          : "bg-slate-900 text-slate-400 hover:text-slate-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <button
              type="button"
              disabled={!audioClip || isEncrypting}
              onClick={handleEncrypt}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
            >
              <Radio className="h-4 w-4" />
              {isEncrypting
                ? "Modulating & Encrypting Audio..."
                : "Encrypt to FM Audio + Key Info"}
            </button>

            {encryptError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{encryptError}</span>
              </div>
            )}

            {/* Encrypted Output: Listen + Download Both + Quick Send to Decrypt */}
            {encryptedBundle && (
              <div className="space-y-3 rounded-xl border border-emerald-500/35 bg-[#08101b] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    FM Encrypted Output Ready
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {encryptedBundle.encryptedDurationSec.toFixed(2)}s ·{" "}
                    {formatBytes(encryptedBundle.fmWavBytes.byteLength)}
                  </span>
                </div>

                <div>
                  <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold tracking-wider text-amber-300 uppercase">
                    <Volume2 className="h-3 w-3" />
                    Listen to FM Encrypted Signal (Hopping RF Carrier)
                  </div>
                  <audio
                    controls
                    src={encryptedBundle.fmWavUrl}
                    className="h-9 w-full"
                  />
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={downloadFmWav}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-200 transition-colors hover:bg-sky-500/25"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download FM (.wav)
                  </button>

                  <button
                    type="button"
                    onClick={downloadKeyJson}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25"
                  >
                    <FileJson className="h-3.5 w-3.5" />
                    Download Key (.fmkey.json)
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={downloadBothFiles}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-slate-600"
                  >
                    <Download className="h-3.5 w-3.5 text-emerald-400" />
                    Download Both Files
                  </button>

                  <button
                    type="button"
                    onClick={sendEncryptedToDecryptor}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/15 px-3 py-1.5 text-[11px] font-semibold text-violet-200 transition-colors hover:bg-violet-500/25"
                  >
                    Load into Decryptor
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Key summary & collapsible JSON */}
                <div className="rounded-lg border border-slate-800 bg-[#060a12] p-2.5 text-[11px]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-slate-400">
                      Key ID:{" "}
                      <strong className="text-amber-300">
                        {encryptedBundle.keyInfo.keyFingerprint}
                      </strong>{" "}
                      · fc: {(encryptedBundle.keyInfo.fcMinHz / 1000).toFixed(1)}
                      –{(encryptedBundle.keyInfo.fcMaxHz / 1000).toFixed(1)} kHz
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowKeyJsonPreview((v) => !v)}
                      className="text-sky-400 hover:underline"
                    >
                      {showKeyJsonPreview ? "Hide Key Info" : "Inspect Key Info"}
                    </button>
                  </div>
                  {showKeyJsonPreview && (
                    <pre className="mt-2 max-h-40 overflow-auto rounded bg-slate-950 p-2 font-mono text-[10px] text-slate-300">
                      {encryptedBundle.keyJson}
                    </pre>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* RIGHT CARD: DECRYPT FM WAV + KEY JSON -> ORIGINAL AUDIO */}
        <section className="flex flex-col justify-between rounded-xl border border-slate-800 bg-[#0d131f] p-5 shadow-lg">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <Unlock className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  2. Decrypt FM WAV + Encryption Info → Original Audio
                </h3>
              </div>
              <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                RECEIVER
              </span>
            </div>

            <input
              ref={fmWavInputRef}
              type="file"
              onChange={handleFmWavUpload}
              className="hidden"
            />
            <input
              ref={keyFileInputRef}
              type="file"
              onChange={handleKeyFileUpload}
              className="hidden"
            />

            {/* Two Required Inputs */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-800 bg-[#080d16] p-3">
                <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-slate-300">
                  <span>Step A · FM Audio (.wav)</span>
                  {loadedFmSamples && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => fmWavInputRef.current?.click()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-2 text-xs font-semibold text-sky-200 transition-colors hover:bg-sky-500/25"
                >
                  <Upload className="h-3.5 w-3.5" />
                  {loadedFmFileName ? "Change FM WAV" : "Select FM WAV"}
                </button>
                {loadedFmFileName ? (
                  <div className="mt-2 truncate font-mono text-[10px] text-slate-400">
                    {loadedFmFileName} ({((loadedFmRate ?? 0) / 1000).toFixed(1)}{" "}
                    kHz)
                  </div>
                ) : (
                  <div className="mt-2 text-[10px] text-slate-500">
                    Upload the encrypted <code className="text-slate-400">*_fm_encrypted.wav</code> file.
                  </div>
                )}
              </div>

              <div className="rounded-lg border border-slate-800 bg-[#080d16] p-3">
                <div className="mb-2 flex items-center justify-between text-[11px] font-semibold text-slate-300">
                  <span>Step B · Encryption Info</span>
                  {loadedKeyInfo && (
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => keyFileInputRef.current?.click()}
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/15 px-3 py-2 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/25"
                >
                  <FileJson className="h-3.5 w-3.5" />
                  {loadedKeyFileName ? "Change Key File" : "Select Key JSON"}
                </button>
                {loadedKeyInfo ? (
                  <div className="mt-2 truncate font-mono text-[10px] text-slate-400">
                    {loadedKeyFileName} · ID {loadedKeyInfo.keyFingerprint}
                  </div>
                ) : (
                  <div className="mt-2 text-[10px] text-slate-500">
                    Upload the matching <code className="text-slate-400">*.fmkey.json</code> file.
                  </div>
                )}
              </div>
            </div>

            {/* Preview loaded FM audio if present */}
            {loadedFmUrl && (
              <div className="rounded-lg border border-slate-800 bg-[#080d16] p-3">
                <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold tracking-wider text-slate-400 uppercase">
                  <Volume2 className="h-3 w-3 text-amber-400" />
                  Loaded Encrypted FM File Preview
                </div>
                <audio controls src={loadedFmUrl} className="h-9 w-full" />
              </div>
            )}

            {/* Loaded Key Metadata Summary */}
            {loadedKeyInfo && (
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-[#080d16] p-3 font-mono text-[11px] sm:grid-cols-4">
                <div>
                  <div className="text-[10px] text-slate-500">Original</div>
                  <div className="truncate text-slate-200">
                    {loadedKeyInfo.originalFileName}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">FM Rate</div>
                  <div className="text-sky-300">
                    {(loadedKeyInfo.fs / 1000).toFixed(0)} kHz
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Hop Range</div>
                  <div className="text-amber-300">
                    {(loadedKeyInfo.fcMinHz / 1000).toFixed(1)}–
                    {(loadedKeyInfo.fcMaxHz / 1000).toFixed(1)}k
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500">Deviation Δf</div>
                  <div className="text-emerald-300">
                    {loadedKeyInfo.deltaFHz} Hz
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={!loadedFmSamples || !loadedKeyInfo || isDecrypting}
              onClick={handleDecrypt}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
            >
              <Unlock className="h-4 w-4" />
              {isDecrypting
                ? "Demodulating & Decrypting Audio..."
                : "Decrypt FM Audio"}
            </button>

            {decryptError && (
              <div className="flex items-start gap-2 rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 text-xs text-rose-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span>{decryptError}</span>
              </div>
            )}

            {/* Decrypted Output Player + Download */}
            {decryptedResult && (
              <div className="space-y-3 rounded-xl border border-emerald-500/40 bg-[#081312] p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" />
                    Decryption Complete
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] text-slate-300">
                    <span>
                      {decryptedResult.durationSec.toFixed(2)}s ·{" "}
                      {(decryptedResult.sampleRate / 1000).toFixed(1)} kHz
                    </span>
                    {decryptedResult.matchedOriginalCorr !== null && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        r = {decryptedResult.matchedOriginalCorr.toFixed(4)}
                      </span>
                    )}
                  </div>
                </div>

                {decryptedResult.warnings.length > 0 && (
                  <div className="rounded-md border border-amber-500/30 bg-amber-950/30 px-2.5 py-1.5 text-[11px] text-amber-200">
                    {decryptedResult.warnings.join(" ")}
                  </div>
                )}

                <div>
                  <div className="mb-1 flex items-center gap-1 text-[10px] font-semibold tracking-wider text-emerald-300 uppercase">
                    <Volume2 className="h-3 w-3" />
                    Listen to Decrypted Audio ({decryptedResult.fileName})
                  </div>
                  <audio
                    controls
                    src={decryptedResult.wavUrl}
                    className="h-9 w-full"
                  />
                </div>

                <button
                  type="button"
                  onClick={() =>
                    triggerDownload(
                      decryptedResult.wavBlob,
                      decryptedResult.fileName
                    )
                  }
                  className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-500/50 bg-emerald-500/20 px-3 py-2 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/30"
                >
                  <Download className="h-4 w-4" />
                  Download Decrypted Audio (.wav)
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
