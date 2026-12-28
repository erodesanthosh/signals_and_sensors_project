"use client";

import React, { useMemo, useState } from "react";
import {
  Activity,
  KeyRound,
  LayoutGrid,
  Radio,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { BenchmarkTable } from "./BenchmarkTable";
import { ControlPanel } from "./ControlPanel";
import { FMAudioVault } from "./FMAudioVault";
import { MetricsBar } from "./MetricsBar";
import { TheoryPanel } from "./TheoryPanel";
import { SpectrumChart } from "./charts/SpectrumChart";
import { SweepChart } from "./charts/SweepChart";
import { TimeDomainChart } from "./charts/TimeDomainChart";
import {
  DEFAULT_PARAMS,
  DEMO_PRESETS,
  runDSPPipeline,
} from "@/lib/dsp/engine";
import {
  computeModeComparisonBenchmark,
  computeModulationIndexSweep,
} from "@/lib/dsp/metrics";
import type { DSPParams, LoadedAudioClip } from "@/lib/dsp/types";

type ChartTab = "all" | "time" | "spectrum" | "sweep" | "benchmark";
type WorkspaceMode = "workbench" | "audio-vault";

export function DSPWorkbench() {
  const [params, setParams] = useState<DSPParams>(DEFAULT_PARAMS);
  const [audioClip, setAudioClip] = useState<LoadedAudioClip | null>(null);
  const [activePresetId, setActivePresetId] = useState<string | null>(
    "am-under"
  );
  const [workspaceMode, setWorkspaceMode] =
    useState<WorkspaceMode>("workbench");
  const [chartTab, setChartTab] = useState<ChartTab>("all");
  const [mobileControlsOpen, setMobileControlsOpen] = useState(true);

  const updateParams = (patch: Partial<DSPParams>) => {
    setActivePresetId(null);
    setParams((prev) => ({ ...prev, ...patch }));
  };

  const applyPreset = (presetId: string) => {
    const preset = DEMO_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setActivePresetId(preset.id);
    setParams((prev) => ({ ...prev, ...preset.params }));
  };

  const resetToDefault = () => {
    setActivePresetId("am-under");
    setParams(DEFAULT_PARAMS);
  };

  // Run discrete-time DSP simulation & FFT analysis
  const result = useMemo(
    () => runDSPPipeline(params, undefined, audioClip),
    [params, audioClip]
  );

  // Run modulation index sweep for SNR & Bandwidth tradeoff visualization
  const sweepData = useMemo(
    () => computeModulationIndexSweep(params, audioClip),
    [params, audioClip]
  );

  // Run side-by-side 7-architecture comparison benchmark
  const benchmarkRows = useMemo(
    () => computeModeComparisonBenchmark(params, audioClip),
    [params, audioClip]
  );

  return (
    <div className="min-h-screen bg-[#06090f] text-slate-100">
      {/* Top Project Header */}
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-[#06090f]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-sky-500/30 bg-sky-500/10 text-sky-400 shadow-inner">
              <Radio className="h-5 w-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-sky-500/20 px-2 py-0.5 font-mono text-xs font-bold tracking-wider text-sky-300 ring-1 ring-sky-500/40">
                  SP22
                </span>
                <h1 className="text-sm font-semibold text-slate-100 sm:text-base">
                  Web/Android/iOS app for AM and FM modulation-demodulation
                </h1>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-400">
                <span>
                  Team ID: {" "}
                  <strong className="font-mono text-emerald-300">
                    25f2100084
                  </strong>
                </span>
                <span className="hidden text-slate-600 sm:inline">•</span>
                <span className="hidden sm:inline">
                  Client-Side Discrete-Time DSP Engine (FFT Hilbert · Zero-Phase
                  Butterworth · FM Quadrature &amp; PLL)
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-800 bg-[#090e18] p-0.5">
              <button
                type="button"
                onClick={() => setWorkspaceMode("workbench")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  workspaceMode === "workbench"
                    ? "bg-sky-500/20 text-sky-200 ring-1 ring-sky-500/40"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Activity className="h-3.5 w-3.5" />
                DSP Workbench
              </button>
              <button
                type="button"
                onClick={() => setWorkspaceMode("audio-vault")}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                  workspaceMode === "audio-vault"
                    ? "bg-violet-500/25 text-violet-200 ring-1 ring-violet-500/50"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                FM Audio Encrypt / Decrypt
              </button>
            </div>

            {workspaceMode === "workbench" && (
              <>
                <button
                  type="button"
                  onClick={() => setMobileControlsOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0d131f] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-600 lg:hidden"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 text-sky-400" />
                  {mobileControlsOpen ? "Hide Controls" : "Show Controls"}
                </button>

                <button
                  type="button"
                  onClick={resetToDefault}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#0d131f] px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-600 hover:text-white"
                >
                  <RotateCcw className="h-3.5 w-3.5 text-slate-400" />
                  Reset
                </button>
              </>
            )}
          </div>
        </div>

        {/* Quick Demo Presets Strip */}
        {workspaceMode === "workbench" && (
          <div className="border-t border-slate-800/70 bg-[#090e18]">
            <div className="mx-auto flex max-w-[1600px] items-center gap-2 overflow-x-auto px-4 py-2 sm:px-6">
              <span className="inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold tracking-wider text-slate-400 uppercase">
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                Presets:
              </span>
              {DEMO_PRESETS.map((preset) => {
                const active = activePresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    title={preset.description}
                    onClick={() => applyPreset(preset.id)}
                    className={`shrink-0 rounded-lg border px-2.5 py-1 text-xs font-medium transition-all ${
                      active
                        ? "border-sky-500/70 bg-sky-500/20 text-sky-200 shadow-sm"
                        : "border-slate-800 bg-[#0d131f] text-slate-300 hover:border-slate-700 hover:text-white"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </header>

      {/* Main Workbench Grid */}
      <main className="mx-auto max-w-[1600px] px-4 py-5 sm:px-6">
        {workspaceMode === "audio-vault" ? (
          <FMAudioVault
            audioClip={audioClip}
            onAudioClipChange={setAudioClip}
          />
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[340px_1fr]">
            {/* Left Signal Generator & DSP Controls */}
            <div className={mobileControlsOpen ? "block" : "hidden lg:block"}>
              <ControlPanel
                params={params}
                metrics={result.metrics}
                audioClip={audioClip}
                onChange={updateParams}
                onAudioClipChange={setAudioClip}
                onOpenAudioVault={() => setWorkspaceMode("audio-vault")}
              />
            </div>

            {/* Right Metrics & Interactive Visualizations */}
            <div className="min-w-0 space-y-4">
              <MetricsBar params={params} metrics={result.metrics} />

              {/* View Switcher Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-[#0d131f] px-3 py-2">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <LayoutGrid className="h-3.5 w-3.5 text-sky-400" />
                  <span>Visualization Layout</span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      ["all", "All Plots"],
                      ["time", "Time Domain"],
                      ["spectrum", "FFT Spectrum"],
                      ["sweep", "Index Sweep"],
                      ["benchmark", "Compare Modes"],
                    ] as [ChartTab, string][]
                  ).map(([tab, label]) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setChartTab(tab)}
                      className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                        chartTab === tab
                          ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40"
                          : "text-slate-400 hover:bg-slate-800/70 hover:text-slate-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {(chartTab === "all" || chartTab === "time") && (
                <TimeDomainChart result={result} params={params} />
              )}

              {(chartTab === "all" || chartTab === "spectrum") && (
                <SpectrumChart result={result} params={params} />
              )}

              {(chartTab === "all" || chartTab === "sweep") && (
                <SweepChart
                  sweepData={sweepData}
                  params={params}
                  onSelectIndex={(idx) =>
                    updateParams(
                      params.modulationType === "fm"
                        ? { fmBeta: idx }
                        : { amIndex: idx }
                    )
                  }
                />
              )}

              {(chartTab === "all" || chartTab === "benchmark") && (
                <BenchmarkTable
                  rows={benchmarkRows}
                  params={params}
                  onApplyMode={updateParams}
                />
              )}

              <TheoryPanel
                params={params}
                metrics={result.metrics}
                result={result}
              />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
