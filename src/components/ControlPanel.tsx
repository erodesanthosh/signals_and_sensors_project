"use client";

import React from "react";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Radio,
  Sliders,
  Waves,
} from "lucide-react";
import type {
  AMDemodMethod,
  DSPParams,
  DSPMetrics,
  MessageWaveform,
  ModulationType,
  SSBSideband,
} from "@/lib/dsp/types";

interface ControlPanelProps {
  params: DSPParams;
  metrics: DSPMetrics;
  onChange: (patch: Partial<DSPParams>) => void;
}

const WAVEFORMS: { id: MessageWaveform; label: string }[] = [
  { id: "sine", label: "Sine" },
  { id: "multi-tone", label: "Multi-tone" },
  { id: "square", label: "Square" },
  { id: "sawtooth", label: "Sawtooth" },
];

const MODULATIONS: { id: ModulationType; label: string; sub: string }[] = [
  { id: "am-dsb-fc", label: "AM · DSB-FC", sub: "Full Carrier" },
  { id: "am-dsb-sc", label: "AM · DSB-SC", sub: "Suppressed" },
  { id: "am-ssb", label: "AM · SSB", sub: "Hilbert" },
  { id: "fm", label: "FM", sub: "Phase Int." },
];

const SAMPLE_RATES = [32000, 48000, 64000, 96000, 128000, 192000];

export function ControlPanel({ params, metrics, onChange }: ControlPanelProps) {
  const isFm = params.modulationType === "fm";
  const isSsb = params.modulationType === "am-ssb";
  const isDsbFc = params.modulationType === "am-dsb-fc";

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
            <strong>Over-modulation detected:</strong> μ = {params.amIndex.toFixed(2)} &gt; 1.0 causes carrier phase reversals. Envelope detection clips negative peaks; switch to <em>Coherent Sync</em> to compare ideal recovery.
          </p>
        )}
      </section>

      {/* 3. Message Signal Generator */}
      <section className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-lg">
        <div className="mb-3 flex items-center gap-2">
          <Waves className="h-4 w-4 text-sky-400" />
          <h2 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
            Message Signal m(t)
          </h2>
        </div>

        <div className="mb-3 grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-2">
          {WAVEFORMS.map((wf) => (
            <button
              key={wf.id}
              type="button"
              onClick={() => onChange({ waveform: wf.id })}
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

        <div className="space-y-3">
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

        <div className={params.noiseEnabled ? "" : "pointer-events-none opacity-45"}>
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
