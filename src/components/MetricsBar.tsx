"use client";

import React from "react";
import { Gauge, RadioTower, Signal, Waves } from "lucide-react";
import type { DSPMetrics, DSPParams } from "@/lib/dsp/types";

interface MetricsBarProps {
  params: DSPParams;
  metrics: DSPMetrics;
}

export function MetricsBar({ params, metrics }: MetricsBarProps) {
  const isFm = params.modulationType === "fm";
  const snrDisplay =
    metrics.demodSnrDb >= 79.5
      ? "> 80.0 dB"
      : `${metrics.demodSnrDb.toFixed(2)} dB`;

  const snrTone =
    metrics.demodSnrDb >= 25
      ? "text-emerald-400 border-emerald-500/30 bg-emerald-500/10"
      : metrics.demodSnrDb >= 12
      ? "text-amber-300 border-amber-500/30 bg-amber-500/10"
      : "text-rose-400 border-rose-500/30 bg-rose-500/10";

  const snrBadge =
    metrics.demodSnrDb >= 25
      ? "High Fidelity"
      : metrics.demodSnrDb >= 12
      ? "Moderate Noise"
      : "Distorted / Noisy";

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {/* Card 1: Demodulated Output SNR */}
      <div className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-md">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            Demodulated SNR
          </span>
          <Signal className="h-4 w-4 text-emerald-400" />
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <span className="font-mono text-2xl font-bold text-slate-100">
            {snrDisplay}
          </span>
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${snrTone}`}
          >
            {snrBadge}
          </span>
        </div>
        <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-slate-400">
          <span>RMSE: {metrics.rmseVolts.toFixed(3)} V</span>
          <span>r = {metrics.correlation.toFixed(3)}</span>
        </div>
      </div>

      {/* Card 2: Estimated Bandwidth */}
      <div className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-md">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            Est. Bandwidth
          </span>
          <Waves className="h-4 w-4 text-amber-400" />
        </div>
        <div className="mt-2 font-mono text-2xl font-bold text-slate-100">
          {metrics.estimatedBandwidthHz >= 1000
            ? `${(metrics.estimatedBandwidthHz / 1000).toFixed(2)} kHz`
            : `${metrics.estimatedBandwidthHz.toFixed(0)} Hz`}
        </div>
        <div className="mt-1.5 truncate font-mono text-[11px] text-amber-300/90">
          {metrics.bandwidthFormula}
        </div>
      </div>

      {/* Card 3: Modulation Index & Deviation */}
      <div className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-md">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            {isFm ? "FM Index & Deviation" : "AM Index & Status"}
          </span>
          <Gauge className="h-4 w-4 text-violet-400" />
        </div>
        <div className="mt-2 flex items-baseline justify-between gap-2">
          <span className="font-mono text-2xl font-bold text-slate-100">
            {isFm
              ? `β = ${params.fmBeta.toFixed(1)}`
              : `μ = ${params.amIndex.toFixed(2)}`}
          </span>
          {!isFm && params.modulationType === "am-dsb-fc" && (
            <span
              className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                metrics.isOverModulated
                  ? "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40"
                  : "bg-sky-500/15 text-sky-300"
              }`}
            >
              {metrics.isOverModulated ? "Over-modulated" : "Linear Envelope"}
            </span>
          )}
        </div>
        <div className="mt-1.5 font-mono text-[11px] text-slate-400">
          {isFm
            ? `Δf = ${metrics.frequencyDeviationHz.toFixed(0)} Hz · ${
                params.fmDemodMethod === "pll" ? "PLL" : "Quadrature"
              }${params.fmEmphasis !== "none" ? ` · ${params.fmEmphasis}` : ""}`
            : params.modulationType === "am-ssb"
            ? `Hilbert ${params.ssbSideband.toUpperCase()} · Coherent`
            : `Demod: ${
                params.amDemodMethod === "envelope"
                  ? "Envelope Det."
                  : "Coherent Sync."
              }`}
        </div>
      </div>

      {/* Card 4: Carrier, Message & Sampling */}
      <div className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-md">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
            Frequencies &amp; Rate
          </span>
          <RadioTower className="h-4 w-4 text-sky-400" />
        </div>
        <div className="mt-2 flex items-baseline gap-2 font-mono text-2xl font-bold text-slate-100">
          <span>{(params.fc / 1000).toFixed(1)} kHz</span>
          <span className="text-xs font-normal text-slate-400">fc</span>
        </div>
        <div className="mt-1.5 flex items-center justify-between font-mono text-[11px] text-slate-400">
          <span>
            {params.waveform === "audio"
              ? "Audio (~3.8k)"
              : `fm = ${params.fm} Hz`}
          </span>
          <span
            className={
              metrics.nyquistStatus === "ok"
                ? "text-emerald-400"
                : metrics.nyquistStatus === "low-oversample"
                ? "text-amber-400"
                : "text-rose-400"
            }
          >
            fs = {(params.fs / 1000).toFixed(0)}k ({metrics.oversampleRatio.toFixed(1)}×)
          </span>
        </div>
      </div>
    </div>
  );
}
