"use client";

import React, { useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  FileAudio,
  Lock,
  Mic,
  Radio,
  Sliders,
  Sparkles,
  Upload,
  Waves,
} from "lucide-react";
import { audioBufferToMonoClip, createBuiltInAudioClip } from "@/lib/dsp/audio";
import type {
  AMDemodMethod,
  DSPMetrics,
  DSPParams,
  FMDemodMethod,
  FMEmphasis,
  LoadedAudioClip,
  MessageWaveform,
  ModulationType,
  SSBSideband,
} from "@/lib/dsp/types";

interface ControlPanelProps {
  params: DSPParams;
  metrics: DSPMetrics;
  audioClip: LoadedAudioClip | null;
  onChange: (patch: Partial<DSPParams>) => void;
  onAudioClipChange: (clip: LoadedAudioClip) => void;
  onOpenAudioVault?: () => void;
}

const WAVEFORMS: { id: MessageWaveform; label: string }[] = [
  { id: "sine", label: "Sine" },
  { id: "multi-tone", label: "Multi-tone" },
  { id: "square", label: "Square" },
  { id: "sawtooth", label: "Sawtooth" },
  { id: "audio", label: "Audio File" },
];

const MODULATIONS: { id: ModulationType; label: string; sub: string }[] = [
  { id: "am-dsb-fc", label: "AM · DSB-FC", sub: "Full Carrier" },
  { id: "am-dsb-sc", label: "AM · DSB-SC", sub: "Suppressed" },
  { id: "am-ssb", label: "AM · SSB", sub: "Hilbert" },
  { id: "fm", label: "FM", sub: "Phase / PLL" },
];

const SAMPLE_RATES = [32000, 48000, 64000, 96000, 128000, 192000];

export function ControlPanel({
  params,
  metrics,
  audioClip,
  onChange,
  onAudioClipChange,
  onOpenAudioVault,
}: ControlPanelProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [audioStatus, setAudioStatus] = useState<string | null>(null);
  const [pendingLongClip, setPendingLongClip] =
    useState<LoadedAudioClip | null>(null);
  const [isRecording, setIsRecording] = useState(false);

  const isFm = params.modulationType === "fm";
  const isSsb = params.modulationType === "am-ssb";
  const isDsbFc = params.modulationType === "am-dsb-fc";
  const isAudio = params.waveform === "audio";

  const handleAudioFileUpload = async (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAudioStatus("Decoding audio...");
    setPendingLongClip(null);

    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      const ctx = new AudioCtx();
      const arrayBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrayBuf);
      const clip = audioBufferToMonoClip(decoded, file.name);
      await ctx.close();

      if (clip.durationSec > 5.0) {
        setPendingLongClip(clip);
        setAudioStatus(null);
        return;
      }

      onAudioClipChange(clip);
      onChange({ waveform: "audio", audioOffsetSec: 0 });
      setAudioStatus(null);
    } catch {
      setAudioStatus("Could not decode file. Try WAV, MP3, or OGG.");
    } finally {
      e.target.value = "";
    }
  };

  const acceptFirstFiveSeconds = () => {
    if (!pendingLongClip) return;
    const maxSamples = Math.min(
      pendingLongClip.samples.length,
      Math.round(5.0 * pendingLongClip.originalSampleRate)
    );
    const trimmed = pendingLongClip.samples.slice(0, maxSamples);
    let peak = 0;
    for (let i = 0; i < trimmed.length; i++) {
      const a = Math.abs(trimmed[i]);
      if (a > peak) peak = a;
    }
    if (peak > 1e-6) {
      for (let i = 0; i < trimmed.length; i++) trimmed[i] /= peak;
    }
    onAudioClipChange({
      name: `${pendingLongClip.name} (first 5s)`,
      originalSampleRate: pendingLongClip.originalSampleRate,
      samples: trimmed,
      durationSec: trimmed.length / pendingLongClip.originalSampleRate,
    });
    onChange({ waveform: "audio", audioOffsetSec: 0 });
    setPendingLongClip(null);
    setAudioStatus(null);
  };

  const handleMicRecord = async () => {
    if (isRecording) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setAudioStatus(
        typeof window !== "undefined" && !window.isSecureContext
          ? "Live mic recording requires HTTPS or localhost (browsers block mic access on plain HTTP LAN URLs). Upload an audio file instead."
          : "Microphone API unavailable in this browser context."
      );
      return;
    }

    try {
      setIsRecording(true);
      setAudioStatus("Recording 2s from microphone...");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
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
          const clip = audioBufferToMonoClip(decoded, "Mic Capture (2s)");
          await ctx.close();
          onAudioClipChange(clip);
          onChange({ waveform: "audio", audioOffsetSec: 0 });
          setAudioStatus(null);
        } catch {
          setAudioStatus("Failed to decode microphone recording.");
        } finally {
          setIsRecording(false);
        }
      };

      recorder.onstart = () => {
        setTimeout(() => {
          if (recorder.state !== "inactive") recorder.stop();
        }, 2150);
      };

      recorder.start();
    } catch {
      setIsRecording(false);
      setAudioStatus("Microphone permission denied or unavailable.");
    }
  };

  const handleLoadBuiltInSample = () => {
    const clip = createBuiltInAudioClip(48000);
    onAudioClipChange(clip);
    onChange({ waveform: "audio", audioOffsetSec: 0 });
    setAudioStatus(null);
  };

  return (
    <aside className="space-y-4">
      {/* 1. Modulation Mode & Demodulator */}
      <section className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-lg">
        <div className="mb-3 flex items-center gap-2">
          <Radio className="h-4 w-4 text-violet-400" />
          <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
            Modulation &amp; Demodulator
          </h2>
        </div>

        <div className="grid grid-cols-2 gap-2">
          {MODULATIONS.map((m) => {
            const active = params.modulationType === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  const patch: Partial<DSPParams> = { modulationType: m.id };
                  if (m.id === "am-dsb-sc" || m.id === "am-ssb") {
                    patch.amDemodMethod = "coherent";
                  }
                  onChange(patch);
                }}
                className={`flex flex-col items-start rounded-lg border px-3 py-2 text-left transition-all ${
                  active
                    ? "border-violet-500/70 bg-violet-500/15 text-violet-100 shadow-sm"
                    : "border-slate-800 bg-[#080d16] text-slate-400 hover:border-slate-700 hover:text-slate-200"
                }`}
              >
                <span className="text-xs font-semibold">{m.label}</span>
                <span className="text-[10px] opacity-75">{m.sub}</span>
              </button>
            );
          })}
        </div>

        {/* SSB Sideband Selector */}
        {isSsb && (
          <div className="mt-3 rounded-lg border border-slate-800 bg-[#080d16] p-2.5">
            <div className="mb-1.5 text-[11px] font-medium text-slate-400">
              SSB Sideband Filter (Hilbert Phase-Shift)
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ["usb", "USB (fc + fm)"],
                  ["lsb", "LSB (fc - fm)"],
                ] as [SSBSideband, string][]
              ).map(([side, label]) => (
                <button
                  key={side}
                  type="button"
                  onClick={() => onChange({ ssbSideband: side })}
                  className={`rounded-md px-2.5 py-1.5 font-mono text-xs transition-colors ${
                    params.ssbSideband === side
                      ? "bg-sky-500/20 font-semibold text-sky-300 ring-1 ring-sky-500/50"
                      : "bg-slate-900 text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* AM Demodulator Method */}
        {!isFm && (
          <div className="mt-3 rounded-lg border border-slate-800 bg-[#080d16] p-2.5">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-medium text-slate-400">
              <span>AM Demodulator</span>
              {!isDsbFc && (
                <span className="text-[10px] text-sky-400">
                  Synchronous Required
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ["envelope", "Envelope Det."],
                  ["coherent", "Coherent Sync."],
                ] as [AMDemodMethod, string][]
              ).map(([method, label]) => {
                const disabled = !isDsbFc && method === "envelope";
                const active = params.amDemodMethod === method;
                return (
                  <button
                    key={method}
                    type="button"
                    disabled={disabled}
                    onClick={() => onChange({ amDemodMethod: method })}
                    className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      disabled
                        ? "cursor-not-allowed bg-slate-900/40 text-slate-600"
                        : active
                        ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50"
                        : "bg-slate-900 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* FM Demodulator & Pre/De-Emphasis */}
        {isFm && (
          <div className="mt-3 space-y-2.5 rounded-lg border border-slate-800 bg-[#080d16] p-2.5">
            <div>
              <div className="mb-1.5 text-[11px] font-medium text-slate-400">
                FM Demodulator Architecture
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    ["quadrature", "Quadrature Disc."],
                    ["pll", "2nd-Order PLL"],
                  ] as [FMDemodMethod, string][]
                ).map(([method, label]) => (
                  <button
                    key={method}
                    type="button"
                    onClick={() => onChange({ fmDemodMethod: method })}
                    className={`rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                      params.fmDemodMethod === method
                        ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50"
                        : "bg-slate-900 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1.5 text-[11px] font-medium text-slate-400">
                Broadcast Pre / De-Emphasis
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ["none", "Off"],
                    ["50us", "50 µs"],
                    ["75us", "75 µs"],
                  ] as [FMEmphasis, string][]
                ).map(([emph, label]) => (
                  <button
                    key={emph}
                    type="button"
                    onClick={() => onChange({ fmEmphasis: emph })}
                    className={`rounded-md px-2 py-1 font-mono text-[11px] transition-colors ${
                      params.fmEmphasis === emph
                        ? "bg-sky-500/20 font-semibold text-sky-300 ring-1 ring-sky-500/50"
                        : "bg-slate-900 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 2. Modulation Index Control */}
      <section className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-lg">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-emerald-400" />
            <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
              {isFm ? "FM Modulation Index (β)" : "AM Modulation Index (μ / m)"}
            </h2>
          </div>
          {metrics.isOverModulated && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-300 ring-1 ring-rose-500/40">
              <AlertTriangle className="h-3 w-3" />
              OVER-MOD (m &gt; 1)
            </span>
          )}
        </div>

        {!isFm ? (
          <SliderNumericField
            label="Index μ (m)"
            value={params.amIndex}
            min={0}
            max={2.0}
            step={0.05}
            unit=""
            decimals={2}
            onChange={(val) => onChange({ amIndex: val })}
          />
        ) : (
          <div className="space-y-3">
            <SliderNumericField
              label="Index β"
              value={params.fmBeta}
              min={0.1}
              max={10.0}
              step={0.1}
              unit=""
              decimals={1}
              onChange={(val) => onChange({ fmBeta: val })}
            />
            <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-800 bg-[#080d16] p-2.5 font-mono text-[11px]">
              <div>
                <div className="text-[10px] text-slate-500">
                  Freq. Deviation (Δf)
                </div>
                <div className="text-sky-300">
                  {metrics.frequencyDeviationHz.toFixed(0)} Hz
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500">
                  Carson&apos;s Rule BW
                </div>
                <div className="text-amber-300">
                  {(metrics.estimatedBandwidthHz / 1000).toFixed(2)} kHz
                </div>
              </div>
            </div>
          </div>
        )}

        {metrics.isOverModulated && (
          <p className="mt-2.5 rounded-lg border border-rose-500/30 bg-rose-950/30 px-2.5 py-2 text-[11px] leading-relaxed text-rose-200">
            <strong>Over-modulation detected:</strong> μ ={" "}
            {params.amIndex.toFixed(2)} &gt; 1.0 causes carrier phase reversals.
            Envelope detection clips negative peaks; switch to{" "}
            <em>Coherent Sync</em> to compare ideal recovery.
          </p>
        )}
      </section>

      {/* 3. Message Signal Generator + Audio File Upload */}
      <section className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-lg">
        <div className="mb-3 flex items-center gap-2">
          <Waves className="h-4 w-4 text-sky-400" />
          <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
            Message Signal m(t)
          </h2>
        </div>

        <div className="mb-3 grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-2">
          {WAVEFORMS.map((wf) => (
            <button
              key={wf.id}
              type="button"
              onClick={() => {
                if (wf.id === "audio" && !audioClip) {
                  onAudioClipChange(createBuiltInAudioClip(48000));
                }
                onChange({ waveform: wf.id });
              }}
              className={`rounded-md border px-2 py-1.5 text-xs font-medium transition-colors ${
                params.waveform === wf.id
                  ? "border-sky-500/70 bg-sky-500/15 text-sky-200"
                  : "border-slate-800 bg-[#080d16] text-slate-400 hover:text-slate-200"
              }`}
            >
              {wf.label}
            </button>
          ))}
        </div>

        {isAudio && (
          <div className="mb-3 space-y-2.5 rounded-lg border border-sky-500/30 bg-[#080d16] p-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept="audio/*,.wav,.mp3,.ogg,.m4a"
              onChange={handleAudioFileUpload}
              className="hidden"
            />

            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1.5 rounded-md border border-sky-500/50 bg-sky-500/15 px-2 py-1.5 text-[11px] font-semibold text-sky-200 transition-colors hover:bg-sky-500/25"
              >
                <Upload className="h-3.5 w-3.5" />
                Upload Audio
              </button>
              <button
                type="button"
                disabled={isRecording}
                onClick={handleMicRecord}
                className={`inline-flex items-center justify-center gap-1.5 rounded-md border px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                  isRecording
                    ? "border-rose-500/60 bg-rose-500/20 text-rose-200"
                    : "border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-600"
                }`}
              >
                <Mic className="h-3.5 w-3.5 text-rose-400" />
                {isRecording ? "Recording..." : "Record 2s"}
              </button>
            </div>

            <button
              type="button"
              onClick={handleLoadBuiltInSample}
              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-800 bg-slate-900/70 px-2 py-1 text-[11px] text-slate-300 transition-colors hover:border-slate-700 hover:text-white"
            >
              <Sparkles className="h-3 w-3 text-amber-400" />
              Load Built-in Harmonic Speech Clip
            </button>

            {pendingLongClip && (
              <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-950/30 p-2.5 text-[11px] text-amber-200">
                <div>
                  <strong>{pendingLongClip.name}</strong> is{" "}
                  <strong>{pendingLongClip.durationSec.toFixed(1)}s</strong>{" "}
                  (exceeds the <strong>5.0s</strong> DSP Workbench limit). Do
                  you want to use the first 5 seconds?
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={acceptFirstFiveSeconds}
                    className="rounded-md bg-amber-500 px-2 py-1 font-semibold text-slate-950 transition-colors hover:bg-amber-400"
                  >
                    Use First 5s
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingLongClip(null)}
                    className="rounded-md border border-slate-700 bg-slate-900 px-2 py-1 text-slate-300 transition-colors hover:text-white"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {audioClip && (
              <div className="space-y-2 border-t border-slate-800 pt-2">
                <div className="flex items-start gap-1.5 text-[11px] text-slate-300">
                  <FileAudio className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                  <div className="min-w-0">
                    <div className="truncate font-medium text-slate-100">
                      {audioClip.name}
                    </div>
                    <div className="font-mono text-[10px] text-slate-400">
                      {audioClip.durationSec.toFixed(2)}s ·{" "}
                      {(audioClip.originalSampleRate / 1000).toFixed(1)} kHz
                      {audioClip.durationSec <= 5.05 && (
                        <span className="ml-1.5 text-emerald-400">
                          · Full clip active
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {audioClip.durationSec > 5.05 && (
                  <SliderNumericField
                    label="Clip Start Offset (5s window)"
                    value={params.audioOffsetSec}
                    min={0}
                    max={Math.max(0.05, Number((audioClip.durationSec - 5.0).toFixed(2)))}
                    step={0.1}
                    unit="s"
                    decimals={2}
                    onChange={(val) => onChange({ audioOffsetSec: val })}
                  />
                )}
              </div>
            )}

            {audioStatus && (
              <div className="text-[11px] text-amber-300">{audioStatus}</div>
            )}

            {onOpenAudioVault && (
              <button
                type="button"
                onClick={onOpenAudioVault}
                className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-violet-500/40 bg-violet-500/15 px-2.5 py-1.5 text-[11px] font-semibold text-violet-200 transition-colors hover:bg-violet-500/25"
              >
                <Lock className="h-3.5 w-3.5 text-violet-300" />
                Encrypt / Decrypt Full WAV &amp; Key →
              </button>
            )}
          </div>
        )}

        <div className="space-y-3">
          {!isAudio && (
            <SliderNumericField
              label="Message Freq (fm)"
              value={params.fm}
              min={100}
              max={2000}
              step={25}
              unit="Hz"
              decimals={0}
              onChange={(val) => onChange({ fm: val })}
            />
          )}
          {isAudio && isFm && (
            <SliderNumericField
              label="FM Ref Freq (fm)"
              value={params.fm}
              min={200}
              max={2000}
              step={50}
              unit="Hz"
              decimals={0}
              onChange={(val) => onChange({ fm: val })}
            />
          )}
          <SliderNumericField
            label="Message Amp (Am)"
            value={params.Am}
            min={0.2}
            max={5.0}
            step={0.1}
            unit="V"
            decimals={1}
            onChange={(val) => onChange({ Am: val })}
          />
        </div>
      </section>

      {/* 4. Carrier & Sampling Rate */}
      <section className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-lg">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-amber-400" />
            <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
              Carrier &amp; Sampling
            </h2>
          </div>

          {metrics.nyquistStatus === "ok" ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              {metrics.oversampleRatio.toFixed(1)}× fc
            </span>
          ) : (
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[10px] ${
                metrics.nyquistStatus === "aliasing"
                  ? "bg-rose-500/20 text-rose-300"
                  : "bg-amber-500/20 text-amber-300"
              }`}
            >
              <AlertTriangle className="h-3 w-3" />
              {metrics.nyquistStatus === "aliasing" ? "ALIASING" : "LOW fs"}
            </span>
          )}
        </div>

        <div className="space-y-3">
          <SliderNumericField
            label="Carrier Freq (fc)"
            value={params.fc}
            min={2000}
            max={20000}
            step={500}
            unit="Hz"
            decimals={0}
            onChange={(val) => onChange({ fc: val })}
          />
          <SliderNumericField
            label="Carrier Amp (Ac)"
            value={params.Ac}
            min={0.5}
            max={5.0}
            step={0.1}
            unit="V"
            decimals={1}
            onChange={(val) => onChange({ Ac: val })}
          />

          <div>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="text-slate-400">Sampling Rate (fs)</span>
              <span className="font-mono text-slate-200">
                {(params.fs / 1000).toFixed(0)} kHz
              </span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {SAMPLE_RATES.map((rate) => (
                <button
                  key={rate}
                  type="button"
                  onClick={() => onChange({ fs: rate })}
                  className={`rounded-md border px-2 py-1 font-mono text-[11px] transition-colors ${
                    params.fs === rate
                      ? "border-amber-500/60 bg-amber-500/15 text-amber-200"
                      : "border-slate-800 bg-[#080d16] text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {rate / 1000}k
                </button>
              ))}
            </div>
          </div>

          {metrics.nyquistStatus !== "ok" && (
            <p
              className={`rounded-lg border px-2.5 py-2 text-[11px] leading-relaxed ${
                metrics.nyquistStatus === "aliasing"
                  ? "border-rose-500/30 bg-rose-950/30 text-rose-200"
                  : "border-amber-500/30 bg-amber-950/30 text-amber-200"
              }`}
            >
              {metrics.nyquistStatus === "aliasing"
                ? `Nyquist violation: fs (${(params.fs / 1000).toFixed(0)} kHz) must exceed 2 × f_max (${((2 * metrics.maxSignalFreqHz) / 1000).toFixed(1)} kHz). Increase fs or lower fc.`
                : `Low oversampling (${metrics.oversampleRatio.toFixed(1)}× fc). Recommend fs ≥ 4 × fc (${((4 * params.fc) / 1000).toFixed(0)} kHz) for clean waveforms.`}
            </p>
          )}
        </div>
      </section>

      {/* 5. AWGN Channel Noise */}
      <section className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-lg">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
            AWGN Channel Noise
          </h2>
          <button
            type="button"
            onClick={() => onChange({ noiseEnabled: !params.noiseEnabled })}
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold transition-colors ${
              params.noiseEnabled
                ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                : "bg-slate-800 text-slate-400"
            }`}
          >
            {params.noiseEnabled ? "AWGN Active" : "Ideal (No Noise)"}
          </button>
        </div>

        <div
          className={
            params.noiseEnabled ? "" : "pointer-events-none opacity-45"
          }
        >
          <SliderNumericField
            label="Target Channel SNR"
            value={params.channelSnrDb}
            min={-5}
            max={45}
            step={1}
            unit="dB"
            decimals={0}
            onChange={(val) => onChange({ channelSnrDb: val })}
          />
        </div>
      </section>
    </aside>
  );
}

interface SliderNumericFieldProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  decimals: number;
  onChange: (val: number) => void;
}

function SliderNumericField({
  label,
  value,
  min,
  max,
  step,
  unit,
  decimals,
  onChange,
}: SliderNumericFieldProps) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2 text-xs">
        <label className="text-slate-400">{label}</label>
        <div className="flex items-center gap-1">
          <input
            type="number"
            value={Number(value.toFixed(decimals))}
            min={min}
            max={max}
            step={step}
            onChange={(e) => {
              const parsed = parseFloat(e.target.value);
              if (!Number.isNaN(parsed)) {
                onChange(Math.min(max, Math.max(min, parsed)));
              }
            }}
            className="w-20 rounded-md border border-slate-700 bg-[#080d16] px-2 py-0.5 text-right font-mono text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
            aria-label={label}
          />
          {unit && (
            <span className="w-5 font-mono text-[11px] text-slate-500">
              {unit}
            </span>
          )}
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="dsp-slider w-full"
        aria-label={`${label} slider`}
      />
    </div>
  );
}
