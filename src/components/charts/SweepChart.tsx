"use client";

import React, { useEffect, useRef, useState } from "react";
import type { DSPParams, SweepPoint } from "@/lib/dsp/types";

interface SweepChartProps {
  sweepData: SweepPoint[];
  params: DSPParams;
  onSelectIndex?: (index: number) => void;
}

export function SweepChart({
  sweepData,
  params,
  onSelectIndex,
}: SweepChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [size, setSize] = useState({ width: 760, height: 290 });

  const isFm = params.modulationType === "fm";
  const activeIndex = isFm ? params.fmBeta : params.amIndex;
  const minX = isFm ? 0.2 : 0.1;
  const maxX = isFm ? 10.0 : 2.0;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        setSize({
          width: Math.floor(rect.width),
          height: rect.width < 640 ? 250 : 290,
        });
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const padLeft = 56;
  const padRight = 62;
  const padTop = 24;
  const padBottom = 34;
  const plotW = Math.max(10, size.width - padLeft - padRight);
  const plotH = Math.max(10, size.height - padTop - padBottom);

  const hoveredPoint =
    hoverIdx !== null && sweepData[hoverIdx] ? sweepData[hoverIdx] : null;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || sweepData.length === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = size.width;
    const h = size.height;

    ctx.fillStyle = "#080d16";
    ctx.fillRect(0, 0, w, h);

    // Y1: SNR (dB) range
    let snrMin = -5;
    let snrMax = 55;
    for (const pt of sweepData) {
      if (pt.demodSnrDb < snrMin) snrMin = Math.floor(pt.demodSnrDb / 5) * 5;
      if (pt.demodSnrDb > snrMax)
        snrMax = Math.min(80, Math.ceil(pt.demodSnrDb / 5) * 5 + 5);
    }

    // Y2: Bandwidth (kHz) range
    let bwMaxKhz = 2;
    for (const pt of sweepData) {
      const khz = pt.bandwidthHz / 1000;
      if (khz > bwMaxKhz) bwMaxKhz = khz * 1.15;
    }

    const toX = (idxVal: number) =>
      padLeft + ((idxVal - minX) / (maxX - minX)) * plotW;
    const toSnrY = (snr: number) =>
      padTop + ((snrMax - snr) / (snrMax - snrMin)) * plotH;
    const toBwY = (bwHz: number) =>
      padTop + (1 - bwHz / 1000 / bwMaxKhz) * plotH;

    // Highlight Over-modulation zone for DSB-FC (mu > 1.0)
    if (params.modulationType === "am-dsb-fc") {
      const xOne = toX(1.0);
      const xEnd = toX(maxX);
      if (xEnd > xOne) {
        ctx.fillStyle = "rgba(244, 63, 94, 0.08)";
        ctx.fillRect(xOne, padTop, xEnd - xOne, plotH);

        ctx.save();
        ctx.strokeStyle = "rgba(244, 63, 94, 0.5)";
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(xOne, padTop);
        ctx.lineTo(xOne, padTop + plotH);
        ctx.stroke();

        ctx.fillStyle = "#fda4af";
        ctx.font = "600 10px system-ui, -apple-system, sans-serif";
        ctx.textAlign = "left";
        ctx.fillText("Over-modulation (μ > 1)", xOne + 6, padTop + 14);
        ctx.restore();
      }
    }

    // Horizontal grid & Left/Right Y ticks
    ctx.strokeStyle = "#162032";
    ctx.lineWidth = 1;
    for (let g = 0; g <= 4; g++) {
      const y = padTop + (g / 4) * plotH;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();

      const snrVal = snrMax - (g / 4) * (snrMax - snrMin);
      ctx.fillStyle = "#34d399";
      ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(`${snrVal.toFixed(0)} dB`, padLeft - 8, y);

      const bwVal = bwMaxKhz * (1 - g / 4);
      ctx.fillStyle = "#fbbf24";
      ctx.textAlign = "left";
      ctx.fillText(`${bwVal.toFixed(1)}k`, padLeft + plotW + 8, y);
    }

    // X ticks
    const xSteps = isFm ? 5 : 4;
    for (let v = 0; v <= xSteps; v++) {
      const val = minX + (v / xSteps) * (maxX - minX);
      const x = toX(val);
      ctx.strokeStyle = "#162032";
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + plotH);
      ctx.stroke();

      ctx.fillStyle = "#64748b";
      ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      ctx.fillText(val.toFixed(1), x, padTop + plotH + 8);
    }

    // Border
    ctx.strokeStyle = "#1e293b";
    ctx.strokeRect(padLeft, padTop, plotW, plotH);

    // Draw Bandwidth curve (dashed amber)
    ctx.save();
    ctx.strokeStyle = "#fbbf24";
    ctx.lineWidth = 1.6;
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    sweepData.forEach((pt, idx) => {
      const x = toX(pt.index);
      const y = toBwY(pt.bandwidthHz);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.restore();

    // Draw Demodulated SNR curve (solid emerald)
    ctx.save();
    ctx.strokeStyle = "#34d399";
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    sweepData.forEach((pt, idx) => {
      const x = toX(pt.index);
      const y = toSnrY(pt.demodSnrDb);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();

    // Data point dots
    for (let i = 0; i < sweepData.length; i++) {
      const pt = sweepData[i];
      const x = toX(pt.index);
      const y = toSnrY(pt.demodSnrDb);
      ctx.fillStyle = pt.isOverModulated ? "#fb7185" : "#34d399";
      ctx.beginPath();
      ctx.arc(x, y, hoverIdx === i ? 4.5 : 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Active operating point vertical cursor
    const clampedActive = Math.max(minX, Math.min(maxX, activeIndex));
    const curX = toX(clampedActive);
    ctx.save();
    ctx.strokeStyle = "#38bdf8";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(curX, padTop);
    ctx.lineTo(curX, padTop + plotH);
    ctx.stroke();

    ctx.fillStyle = "#38bdf8";
    ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = clampedActive > (minX + maxX) * 0.7 ? "right" : "left";
    ctx.fillText(
      `Current ${isFm ? "β" : "μ"}=${activeIndex.toFixed(2)}`,
      clampedActive > (minX + maxX) * 0.7 ? curX - 6 : curX + 6,
      padTop + 12
    );
    ctx.restore();

    // Axis titles
    ctx.fillStyle = "#94a3b8";
    ctx.font = "600 10px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(
      isFm ? "FM Modulation Index (β)" : "AM Modulation Index (μ / m)",
      padLeft + plotW / 2,
      h - 8
    );
  }, [sweepData, params, size, hoverIdx, activeIndex, isFm, minX, maxX, plotW, plotH]);

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    if (mx < padLeft || mx > padLeft + plotW || sweepData.length === 0) {
      setHoverIdx(null);
      return;
    }
    const targetVal = minX + ((mx - padLeft) / plotW) * (maxX - minX);
    let bestI = 0;
    let bestDist = Infinity;
    sweepData.forEach((pt, i) => {
      const d = Math.abs(pt.index - targetVal);
      if (d < bestDist) {
        bestDist = d;
        bestI = i;
      }
    });
    setHoverIdx(bestI);
  };

  return (
    <div className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-lg">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold tracking-wide text-slate-100 uppercase">
            Modulation Index Sweep vs. SNR &amp; Bandwidth
          </h2>
          <p className="text-xs text-slate-400">
            Live parametric sweep showing {isFm ? "FM noise-immunity gain & Carson bandwidth expansion" : "AM modulation efficiency & over-modulation threshold"} (click any point to apply)
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs">
          <span className="inline-flex items-center gap-1.5 text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-[#34d399]" />
            Demod SNR (dB)
          </span>
          <span className="inline-flex items-center gap-1.5 text-amber-300">
            <span className="h-0.5 w-3 border-t-2 border-dashed border-[#fbbf24]" />
            Est. BW (kHz)
          </span>
          <span className="inline-flex items-center gap-1.5 text-sky-300">
            <span className="h-3 w-0.5 bg-[#38bdf8]" />
            Active {isFm ? "β" : "μ"}
          </span>
        </div>
      </div>

      <div ref={containerRef} className="relative w-full">
        <canvas
          ref={canvasRef}
          style={{ width: size.width, height: size.height, touchAction: "none" }}
          className="block w-full cursor-pointer rounded-lg"
          onPointerMove={handleMouseMove}
          onPointerLeave={() => setHoverIdx(null)}
          onClick={() => {
            if (hoveredPoint && onSelectIndex) {
              onSelectIndex(hoveredPoint.index);
            }
          }}
        />

        <div className="mt-2 flex min-h-[26px] flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-slate-800/80 bg-[#080d16] px-3 py-1 font-mono text-[11px] text-slate-300">
          {hoveredPoint ? (
            <>
              <span className="text-sky-300">
                {isFm ? "β" : "μ"} = <strong>{hoveredPoint.index.toFixed(2)}</strong>
              </span>
              <span className="text-emerald-400">
                Demod SNR: {hoveredPoint.demodSnrDb.toFixed(2)} dB
              </span>
              <span className="text-amber-400">
                Est. BW: {(hoveredPoint.bandwidthHz / 1000).toFixed(2)} kHz
              </span>
              {hoveredPoint.isOverModulated && (
                <span className="text-rose-400">
                  ⚠ Over-modulated envelope distortion
                </span>
              )}
            </>
          ) : (
            <span className="text-slate-500">
              Hover or click along the sweep curve to inspect or jump to a modulation index.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
