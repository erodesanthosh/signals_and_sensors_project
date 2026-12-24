"use client";

import React, { useEffect, useRef, useState } from "react";
import type { DSPParams, DSPResult } from "@/lib/dsp/types";

interface TimeDomainChartProps {
  result: DSPResult;
  params: DSPParams;
}

interface HoverReadout {
  sampleIndex: number;
  timeMs: number;
  messageV: number;
  demodV: number;
  modulatedV: number;
  noisyV: number;
  errorV: number;
}

export function TimeDomainChart({ result, params }: TimeDomainChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const maxDurationMs = (result.sampleCount / params.fs) * 1000;
  const [windowMs, setWindowMs] = useState<number>(8);
  const [showMessage, setShowMessage] = useState(true);
  const [showDemod, setShowDemod] = useState(true);
  const [showNoisyRf, setShowNoisyRf] = useState(true);
  const [showEnvelope, setShowEnvelope] = useState(true);
  const [showError, setShowError] = useState(false);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [size, setSize] = useState({ width: 760, height: 420 });

  const clampedWindowMs = Math.min(windowMs, maxDurationMs);

  // Track responsive container width with ResizeObserver
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        const height = rect.width < 640 ? 360 : 420;
        setSize({ width: Math.floor(rect.width), height });
      }
    };
    updateSize();

    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Compute sample slice for the selected time window (skip initial 2ms edge transient if window allows)
  const visibleSampleCount = Math.max(
    64,
    Math.min(
      result.sampleCount,
      Math.floor((clampedWindowMs / 1000) * params.fs)
    )
  );
  // Start slightly into steady state so zero-phase filter edges stay invisible
  const startOffset =
    result.sampleCount - visibleSampleCount > 256 ? 192 : 0;

  // Compute hover readout at cursor x
  let hoverReadout: HoverReadout | null = null;
  const padLeft = 56;
  const padRight = 18;
  const plotW = Math.max(10, size.width - padLeft - padRight);

  if (hoverX !== null && hoverX >= padLeft && hoverX <= padLeft + plotW) {
    const frac = (hoverX - padLeft) / plotW;
    const idx = Math.min(
      result.sampleCount - 1,
      startOffset + Math.round(frac * (visibleSampleCount - 1))
    );
    hoverReadout = {
      sampleIndex: idx,
      timeMs: (result.time[idx] - result.time[startOffset]) * 1000,
      messageV: result.message[idx],
      demodV: result.demodulated[idx],
      modulatedV: result.modulated[idx],
      noisyV: result.noisyModulated[idx],
      errorV: result.demodulated[idx] - result.message[idx],
    };
  }

  // Draw dual-pane oscilloscope on HiDPI canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const w = size.width;
    const h = size.height;

    // Background
    ctx.fillStyle = "#080d16";
    ctx.fillRect(0, 0, w, h);

    const padTop = 22;
    const padBottom = 28;
    const paneGap = 28;
    const totalPlotH = h - padTop - padBottom - paneGap;
    const topPaneH = Math.floor(totalPlotH * 0.48);
    const botPaneY = padTop + topPaneH + paneGap;
    const botPaneH = totalPlotH - topPaneH;

    // Determine Y-axis scales
    const msgPeak = Math.max(params.Am * 1.25, 0.5);
    let demodPeak = msgPeak;
    for (let i = startOffset; i < startOffset + visibleSampleCount; i++) {
      const a = Math.abs(result.demodulated[i]);
      if (a > demodPeak) demodPeak = a * 1.1;
    }
    const baseYMax = Math.min(Math.max(msgPeak, demodPeak), params.Am * 3.0);

    let rfPeak = Math.max(
      params.Ac * (params.modulationType === "am-dsb-fc" ? 1 + params.amIndex : Math.max(1, params.amIndex)) * 1.15,
      params.Ac * 1.25
    );
    if (params.noiseEnabled && params.channelSnrDb < 15) {
      rfPeak *= 1.35;
    }

    const drawGrid = (
      y0: number,
      paneH: number,
      yMax: number,
      label: string,
      unit: string
    ) => {
      ctx.save();
      ctx.strokeStyle = "#162032";
      ctx.lineWidth = 1;

      // Horizontal grid lines (4 intervals)
      for (let g = 0; g <= 4; g++) {
        const y = y0 + (g / 4) * paneH;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(padLeft + plotW, y);
        ctx.stroke();

        const val = yMax - (g / 4) * (2 * yMax);
        ctx.fillStyle = "#64748b";
        ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
        ctx.textAlign = "right";
        ctx.textBaseline = "middle";
        ctx.fillText(`${val.toFixed(1)}${unit}`, padLeft - 8, y);
      }

      // Zero axis highlight
      const zeroY = y0 + paneH / 2;
      ctx.strokeStyle = "#26354d";
      ctx.beginPath();
      ctx.moveTo(padLeft, zeroY);
      ctx.lineTo(padLeft + plotW, zeroY);
      ctx.stroke();

      // Vertical time divisions (8 divisions)
      ctx.strokeStyle = "#162032";
      for (let v = 0; v <= 8; v++) {
        const x = padLeft + (v / 8) * plotW;
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y0 + paneH);
        ctx.stroke();
      }

      // Pane border
      ctx.strokeStyle = "#1e293b";
      ctx.strokeRect(padLeft, y0, plotW, paneH);

      // Pane title tag
      ctx.fillStyle = "#94a3b8";
      ctx.font = "600 11px system-ui, -apple-system, sans-serif";
      ctx.textAlign = "left";
      ctx.textBaseline = "bottom";
      ctx.fillText(label, padLeft, y0 - 5);
      ctx.restore();
    };

    const drawTrace = (
      data: Float64Array,
      y0: number,
      paneH: number,
      yMax: number,
      color: string,
      lineWidth: number,
      dashed = false,
      alpha = 1
    ) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(padLeft, y0, plotW, paneH);
      ctx.clip();

      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.globalAlpha = alpha;
      if (dashed) ctx.setLineDash([5, 4]);

      const midY = y0 + paneH / 2;
      const scaleY = (paneH / 2) / yMax;

      // Downsample min-max envelope per pixel when samples > 2 * plotW to preserve sharp RF peaks
      if (visibleSampleCount > plotW * 2) {
        const pxCount = Math.floor(plotW);
        ctx.beginPath();
        for (let px = 0; px < pxCount; px++) {
          const s0 =
            startOffset + Math.floor((px / pxCount) * visibleSampleCount);
          const s1 =
            startOffset +
            Math.min(
              visibleSampleCount - 1,
              Math.floor(((px + 1) / pxCount) * visibleSampleCount)
            );
          let minV = data[s0];
          let maxV = data[s0];
          for (let s = s0 + 1; s <= s1; s++) {
            const val = data[s];
            if (val < minV) minV = val;
            if (val > maxV) maxV = val;
          }
          const x = padLeft + px;
          const yTop = midY - maxV * scaleY;
          const yBot = midY - minV * scaleY;
          if (px === 0) {
            ctx.moveTo(x, yTop);
          } else {
            ctx.lineTo(x, yTop);
          }
          ctx.lineTo(x, yBot);
        }
        ctx.stroke();
      } else {
        ctx.beginPath();
        for (let i = 0; i < visibleSampleCount; i++) {
          const x = padLeft + (i / (visibleSampleCount - 1)) * plotW;
          const y = midY - data[startOffset + i] * scaleY;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    };

    // Draw Top Pane: Baseband Message vs Demodulated
    drawGrid(
      padTop,
      topPaneH,
      baseYMax,
      "BASEBAND CHANNEL · Message m(t) vs. Demodulated m̂(t)",
      "V"
    );

    if (showMessage) {
      drawTrace(result.message, padTop, topPaneH, baseYMax, "#38bdf8", 2.0);
    }
    if (showDemod) {
      drawTrace(
        result.demodulated,
        padTop,
        topPaneH,
        baseYMax,
        "#34d399",
        1.75,
        false,
        0.95
      );
    }
    if (showError) {
      const errArr = new Float64Array(result.sampleCount);
      for (let i = startOffset; i < startOffset + visibleSampleCount; i++) {
        errArr[i] = result.demodulated[i] - result.message[i];
      }
      drawTrace(errArr, padTop, topPaneH, baseYMax, "#fb7185", 1.25, true, 0.9);
    }

    // Draw Bottom Pane: Modulated RF Signal
    const rfTitle =
      params.noiseEnabled
        ? `PASSBAND RF CHANNEL · Modulated s(t) & AWGN r(t) (${params.channelSnrDb} dB)`
        : "PASSBAND RF CHANNEL · Modulated s(t) (Ideal Noiseless)";
    drawGrid(botPaneY, botPaneH, rfPeak, rfTitle, "V");

    if (showNoisyRf && params.noiseEnabled) {
      drawTrace(
        result.noisyModulated,
        botPaneY,
        botPaneH,
        rfPeak,
        "#fbbf24",
        1.1,
        false,
        0.55
      );
    }
    drawTrace(
      result.modulated,
      botPaneY,
      botPaneH,
      rfPeak,
      "#a78bfa",
      1.35,
      false,
      0.95
    );

    if (showEnvelope && params.modulationType !== "fm") {
      drawTrace(
        result.auxiliaryTrace,
        botPaneY,
        botPaneH,
        rfPeak,
        "#22d3ee",
        1.25,
        true,
        0.8
      );
    }

    // Time axis labels
    ctx.fillStyle = "#64748b";
    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let v = 0; v <= 8; v++) {
      const x = padLeft + (v / 8) * plotW;
      const tLabel = ((v / 8) * clampedWindowMs).toFixed(1);
      ctx.fillText(`${tLabel}ms`, x, botPaneY + botPaneH + 6);
    }

    // Hover crosshair
    if (hoverX !== null && hoverX >= padLeft && hoverX <= padLeft + plotW) {
      ctx.save();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.55)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(hoverX, padTop);
      ctx.lineTo(hoverX, padTop + topPaneH);
      ctx.moveTo(hoverX, botPaneY);
      ctx.lineTo(hoverX, botPaneY + botPaneH);
      ctx.stroke();
      ctx.restore();
    }
  }, [
    result,
    params,
    size,
    clampedWindowMs,
    visibleSampleCount,
    startOffset,
    showMessage,
    showDemod,
    showNoisyRf,
    showEnvelope,
    showError,
    hoverX,
    plotW,
  ]);

  return (
    <div className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-lg">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-wide text-slate-100 uppercase">
            Time-Domain Oscilloscope
          </h2>
          <p className="text-xs text-slate-400">
            Compare baseband message vs. recovered output and inspect RF carrier modulation
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-lg border border-slate-800 bg-[#080d16] px-2.5 py-1.5">
            <span className="text-[11px] font-medium text-slate-400">
              Time Window:
            </span>
            <input
              type="range"
              min={1}
              max={Math.max(5, Math.floor(maxDurationMs))}
              step={0.5}
              value={clampedWindowMs}
              onChange={(e) => setWindowMs(Number(e.target.value))}
              className="dsp-slider w-24"
              aria-label="Oscilloscope time window in milliseconds"
            />
            <span className="w-14 text-right font-mono text-xs text-sky-300">
              {clampedWindowMs.toFixed(1)} ms
            </span>
          </div>
        </div>
      </div>

      {/* Trace legend & toggle pills */}
      <div className="mb-3 flex flex-wrap items-center gap-2 text-xs">
        <TraceToggle
          active={showMessage}
          onClick={() => setShowMessage((v) => !v)}
          color="#38bdf8"
          label="Message m(t)"
        />
        <TraceToggle
          active={showDemod}
          onClick={() => setShowDemod((v) => !v)}
          color="#34d399"
          label="Demodulated m̂(t)"
        />
        <TraceToggle
          active={showError}
          onClick={() => setShowError((v) => !v)}
          color="#fb7185"
          label="Error (m̂ - m)"
        />
        <span className="mx-1 hidden h-4 w-px bg-slate-800 sm:inline-block" />
        <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-800 bg-[#080d16] px-2 py-1 text-slate-300">
          <span className="h-2 w-2 rounded-full bg-[#a78bfa]" />
          Modulated s(t)
        </span>
        {params.noiseEnabled && (
          <TraceToggle
            active={showNoisyRf}
            onClick={() => setShowNoisyRf((v) => !v)}
            color="#fbbf24"
            label="Noisy r(t)"
          />
        )}
        {params.modulationType !== "fm" && (
          <TraceToggle
            active={showEnvelope}
            onClick={() => setShowEnvelope((v) => !v)}
            color="#22d3ee"
            label="AM Envelope Guide"
          />
        )}
      </div>

      <div ref={containerRef} className="relative w-full">
        <canvas
          ref={canvasRef}
          style={{ width: size.width, height: size.height, touchAction: "none" }}
          className="block w-full cursor-crosshair rounded-lg"
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setHoverX(e.clientX - rect.left);
          }}
          onPointerLeave={() => setHoverX(null)}
        />

        {/* Live crosshair readout bar */}
        <div className="mt-2 flex min-h-[26px] flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-slate-800/80 bg-[#080d16] px-3 py-1 font-mono text-[11px] text-slate-300">
          {hoverReadout ? (
            <>
              <span className="text-slate-400">
                t = <strong className="text-slate-100">{hoverReadout.timeMs.toFixed(3)} ms</strong>
              </span>
              <span className="text-sky-400">
                m(t): {hoverReadout.messageV.toFixed(3)} V
              </span>
              <span className="text-emerald-400">
                m̂(t): {hoverReadout.demodV.toFixed(3)} V
              </span>
              <span className="text-violet-400">
                s(t): {hoverReadout.modulatedV.toFixed(3)} V
              </span>
              {params.noiseEnabled && (
                <span className="text-amber-400">
                  r(t): {hoverReadout.noisyV.toFixed(3)} V
                </span>
              )}
              <span className="text-rose-400">
                err: {hoverReadout.errorV.toFixed(3)} V
              </span>
            </>
          ) : (
            <span className="text-slate-500">
              Hover over the oscilloscope traces to inspect exact sample voltages and timing.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function TraceToggle({
  active,
  onClick,
  color,
  label,
}: {
  active: boolean;
  onClick: () => void;
  color: string;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 transition-colors ${
        active
          ? "border-slate-700 bg-slate-800/80 text-slate-100"
          : "border-slate-800/70 bg-[#080d16] text-slate-500 hover:text-slate-300"
      }`}
    >
      <span
        className="h-2 w-2 rounded-full"
        style={{ backgroundColor: active ? color : "#475569" }}
      />
      {label}
    </button>
  );
}
