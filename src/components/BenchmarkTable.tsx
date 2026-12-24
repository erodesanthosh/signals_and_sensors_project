"use client";

import React from "react";
import { ArrowRight, BarChart3 } from "lucide-react";
import type { DSPParams, ModeBenchmarkRow } from "@/lib/dsp/types";

interface BenchmarkTableProps {
  rows: ModeBenchmarkRow[];
  params: DSPParams;
  onApplyMode: (patch: Partial<DSPParams>) => void;
}

const PATCH_BY_ID: Record<string, Partial<DSPParams>> = {
  "dsb-fc-env": { modulationType: "am-dsb-fc", amDemodMethod: "envelope" },
  "dsb-fc-coh": { modulationType: "am-dsb-fc", amDemodMethod: "coherent" },
  "dsb-sc": { modulationType: "am-dsb-sc", amDemodMethod: "coherent" },
  "ssb-usb": {
    modulationType: "am-ssb",
    ssbSideband: "usb",
    amDemodMethod: "coherent",
  },
  "ssb-lsb": {
    modulationType: "am-ssb",
    ssbSideband: "lsb",
    amDemodMethod: "coherent",
  },
  "fm-quad": { modulationType: "fm", fmDemodMethod: "quadrature" },
  "fm-pll": { modulationType: "fm", fmDemodMethod: "pll" },
};

export function BenchmarkTable({
  rows,
  params,
  onApplyMode,
}: BenchmarkTableProps) {
  const bestSnr = Math.max(...rows.map((r) => r.demodSnrDb));

  return (
    <div className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-lg">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-sky-400" />
          <div>
            <h2 className="text-sm font-semibold tracking-wide text-slate-100 uppercase">
              Side-by-Side Architecture Benchmark
            </h2>
            <p className="text-xs text-slate-400">
              Evaluates all 7 AM &amp; FM modulation/demodulation paths under identical{" "}
              {params.noiseEnabled
                ? `${params.channelSnrDb} dB AWGN`
                : "ideal noiseless"}{" "}
              channel conditions
            </p>
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 text-[11px] tracking-wider text-slate-400 uppercase">
              <th className="py-2 pr-3">Modulation</th>
              <th className="px-3 py-2">Demodulator</th>
              <th className="px-3 py-2 text-right">Est. BW</th>
              <th className="px-3 py-2 text-right">Demod SNR</th>
              <th className="px-3 py-2 text-right">RMSE</th>
              <th className="px-3 py-2 text-right">Corr (r)</th>
              <th className="py-2 pl-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {rows.map((row) => {
              const isBest = Math.abs(row.demodSnrDb - bestSnr) < 0.05;
              return (
                <tr
                  key={row.id}
                  className={
                    row.isActive
                      ? "bg-sky-500/10 text-slate-100"
                      : "text-slate-300 hover:bg-slate-800/40"
                  }
                >
                  <td className="py-2.5 pr-3 font-medium">
                    <div className="flex items-center gap-2">
                      <span>{row.label}</span>
                      {row.isActive && (
                        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                          ACTIVE
                        </span>
                      )}
                      {isBest && (
                        <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] text-emerald-300">
                          TOP SNR
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-slate-400">
                    {row.demodulatorLabel}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-amber-300">
                    {row.bandwidthHz >= 1000
                      ? `${(row.bandwidthHz / 1000).toFixed(2)} kHz`
                      : `${row.bandwidthHz.toFixed(0)} Hz`}
                  </td>
                  <td
                    className={`px-3 py-2.5 text-right font-mono font-semibold ${
                      row.demodSnrDb >= 25
                        ? "text-emerald-400"
                        : row.demodSnrDb >= 12
                        ? "text-amber-300"
                        : "text-rose-400"
                    }`}
                  >
                    {row.demodSnrDb >= 79.5
                      ? "> 80.0 dB"
                      : `${row.demodSnrDb.toFixed(2)} dB`}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-300">
                    {row.rmseVolts.toFixed(3)} V
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-slate-300">
                    {row.correlation.toFixed(4)}
                  </td>
                  <td className="py-2.5 pl-3 text-right">
                    <button
                      type="button"
                      disabled={row.isActive}
                      onClick={() => onApplyMode(PATCH_BY_ID[row.id] ?? {})}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                        row.isActive
                          ? "cursor-default text-slate-600"
                          : "border border-slate-700 bg-[#080d16] text-sky-300 hover:border-sky-500/50 hover:bg-sky-500/10"
                      }`}
                    >
                      Load
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
