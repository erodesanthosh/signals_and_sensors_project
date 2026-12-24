"use client";

import React, { useRef, useState } from "react";
import { Download, Volume2, Square, Cpu } from "lucide-react";
import type { DSPMetrics, DSPParams, DSPResult } from "@/lib/dsp/types";

interface TheoryPanelProps {
  params: DSPParams;
  metrics: DSPMetrics;
  result: DSPResult;
}

export function TheoryPanel({ params, metrics, result }: TheoryPanelProps) {
  const [playingTarget, setPlayingTarget] = useState<
    "message" | "demodulated" | null
  >(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const sourceRef = useRef<AudioBufferSourceNode | null>(null);

  const stopAudio = () => {
    try {
      sourceRef.current?.stop();
    } catch {
      // Ignore already-stopped source
    }
    sourceRef.current = null;
    setPlayingTarget(null);
  };

  /**
   * Plays either the original message m(t) or recovered demodulated m_hat(t)
   * looped smoothly for ~1.5 seconds via Web Audio API.
   */
  const playSignal = (target: "message" | "demodulated") => {
    if (playingTarget === target) {
      stopAudio();
      return;
    }
    stopAudio();

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) return;

    if (!audioCtxRef.current) {
      audioCtxRef.current = new AudioCtx();
    }
    const ctx = audioCtxRef.current;
    if (ctx.state === "suspended") {
      void ctx.resume();
    }

    const srcArr =
      target === "message" ? result.message : result.demodulated;
    const trim = Math.floor(srcArr.length * 0.06);
    const usableLen = srcArr.length - 2 * trim;
    const repeatCount = Math.max(1, Math.floor((1.4 * params.fs) / usableLen));
    const totalLen = usableLen * repeatCount;

    const buffer = ctx.createBuffer(1, totalLen, Math.min(192000, params.fs));
    const channel = buffer.getChannelData(0);

    // Peak normalize safely to 0.25 to avoid harsh volume
    let peak = 0;
    for (let i = trim; i < srcArr.length - trim; i++) {
      const a = Math.abs(srcArr[i]);
      if (a > peak) peak = a;
    }
    const gain = peak > 1e-6 ? 0.22 / peak : 0;

    for (let r = 0; r < repeatCount; r++) {
      const offset = r * usableLen;
      for (let i = 0; i < usableLen; i++) {
        channel[offset + i] = srcArr[trim + i] * gain;
      }
    }

    // Apply brief fade-in / fade-out to avoid speaker click
    const fadeSamples = Math.min(400, Math.floor(totalLen * 0.05));
    for (let i = 0; i < fadeSamples; i++) {
      const env = i / fadeSamples;
      channel[i] *= env;
      channel[totalLen - 1 - i] *= env;
    }

    const node = ctx.createBufferSource();
    node.buffer = buffer;
    node.connect(ctx.destination);
    node.onended = () => setPlayingTarget(null);
    sourceRef.current = node;
    setPlayingTarget(target);
    node.start();
  };

  /**
   * Exports current DSP time-domain samples to CSV for external report/MATLAB/Python verification.
   */
  const exportCsv = () => {
    const lines = [
      "time_s,message_V,modulated_V,noisy_modulated_V,demodulated_V",
    ];
    for (let i = 0; i < result.sampleCount; i++) {
      lines.push(
        `${result.time[i].toFixed(7)},${result.message[i].toFixed(5)},${result.modulated[i].toFixed(5)},${result.noisyModulated[i].toFixed(5)},${result.demodulated[i].toFixed(5)}`
      );
    }
    const blob = new Blob([lines.join("\n")], {
      type: "text/csv;charset=utf-8;",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `sp22_${params.modulationType}_fm${params.fm}_fc${params.fc}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  const activeEquation = (() => {
    switch (params.modulationType) {
      case "am-dsb-fc":
        return {
          modName: "AM DSB-FC (Full Carrier)",
          modEq: `s(t) = ${params.Ac.toFixed(1)} · [1 + ${params.amIndex.toFixed(2)} · x_norm(t)] · cos(2π · ${params.fc} · t)`,
          demodEq:
            params.amDemodMethod === "envelope"
              ? "Envelope Detector: (π/2) · LPF(|r(t)|) - DC → scaled by Am/(Ac·μ)"
              : "Coherent Synchronous: LPF(2·r(t)·cos(2πfc t)) - DC → scaled by Am/(Ac·μ)",
        };
      case "am-dsb-sc":
        return {
          modName: "AM DSB-SC (Suppressed Carrier)",
          modEq: `s(t) = ${params.Ac.toFixed(1)} · ${params.amIndex.toFixed(2)} · x_norm(t) · cos(2π · ${params.fc} · t)`,
          demodEq:
            "Coherent Synchronous: LPF(2·r(t)·cos(2πfc t)) → scaled by Am/(Ac·μ)",
        };
      case "am-ssb":
        return {
          modName: `AM SSB (${params.ssbSideband.toUpperCase()} via FFT Hilbert)`,
          modEq: `s(t) = ${(params.Ac * params.amIndex).toFixed(2)} · [x(t)cos(2πfc t) ${
            params.ssbSideband === "usb" ? "-" : "+"
          } x̂(t)sin(2πfc t)]`,
          demodEq:
            "Coherent Quadrature Cancellation: LPF(2·r(t)·cos(2πfc t)) → recovers x(t)",
        };
      case "fm": {
        const emphTag =
          params.fmEmphasis !== "none" ? ` + ${params.fmEmphasis} Pre/De-Emphasis` : "";
        return {
          modName: `Frequency Modulation (FM${emphTag})`,
          modEq: `s(t) = ${params.Ac.toFixed(1)} · cos(2π·${params.fc}·t + 2π·${metrics.frequencyDeviationHz.toFixed(0)}·∫x_norm(τ)dτ)`,
          demodEq:
            params.fmDemodMethod === "pll"
              ? `2nd-Order Complex DPLL: I/Q IF-LPF → Phase Error atan2 → PI NCO${
                  params.fmEmphasis !== "none" ? ` → ${params.fmEmphasis} De-Emphasis` : ""
                } → Am/Δf`
              : `Quadrature Discriminator: I/Q IF-LPF → (fs/2π)·Δφ[n] → Post-LPF${
                  params.fmEmphasis !== "none" ? ` → ${params.fmEmphasis} De-Emphasis` : ""
                } → Am/Δf`,
        };
      }
    }
  })();

  return (
    <div className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-lg">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-sky-400" />
            <h3 className="text-xs font-semibold tracking-wider text-slate-200 uppercase">
              Active DSP Mathematical Pipeline · {activeEquation.modName}
            </h3>
          </div>

          <div className="grid gap-2 md:grid-cols-2">
            <div className="rounded-lg border border-slate-800 bg-[#080d16] px-3 py-2">
              <div className="text-[10px] font-semibold tracking-wider text-violet-400 uppercase">
                Modulator Equation
              </div>
              <div className="mt-1 font-mono text-xs text-slate-200">
                {activeEquation.modEq}
              </div>
            </div>
            <div className="rounded-lg border border-slate-800 bg-[#080d16] px-3 py-2">
              <div className="text-[10px] font-semibold tracking-wider text-emerald-400 uppercase">
                Demodulator Chain
              </div>
              <div className="mt-1 font-mono text-xs text-slate-200">
                {activeEquation.demodEq}
              </div>
            </div>
          </div>
        </div>

        {/* Audio preview & CSV export controls */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => playSignal("message")}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
              playingTarget === "message"
                ? "border-sky-400 bg-sky-500/20 text-sky-200"
                : "border-slate-700 bg-[#080d16] text-slate-300 hover:border-slate-600 hover:text-white"
            }`}
          >
            {playingTarget === "message" ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 text-sky-400" />
            )}
            Play Message
          </button>

          <button
            type="button"
            onClick={() => playSignal("demodulated")}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
              playingTarget === "demodulated"
                ? "border-emerald-400 bg-emerald-500/20 text-emerald-200"
                : "border-slate-700 bg-[#080d16] text-slate-300 hover:border-slate-600 hover:text-white"
            }`}
          >
            {playingTarget === "demodulated" ? (
              <Square className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
            )}
            Play Demodulated
          </button>

          <button
            type="button"
            onClick={exportCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#080d16] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:text-white"
          >
            <Download className="h-3.5 w-3.5 text-amber-400" />
            Export CSV
          </button>
        </div>
      </div>
    </div>
  );
}
