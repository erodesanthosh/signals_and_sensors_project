"use client";

import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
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

const Y_AXIS_WIDTH = 56;
const PAD_RIGHT = 16;
const BASE_WINDOW_MS = 10;
const MAX_PLOT_CANVAS_PX = 4096;

export function TimeDomainChart({ result, params }: TimeDomainChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const yAxisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const plotCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const dragThumbRef = useRef<{
    active: boolean;
    startClientX: number;
    startFrac: number;
  }>({ active: false, startClientX: 0, startFrac: 0 });

  const holdTimerRef = useRef<{
    timeout: ReturnType<typeof setTimeout> | null;
    interval: ReturnType<typeof setInterval> | null;
  }>({ timeout: null, interval: null });
  const stepScrollRef = useRef<(direction: -1 | 1) => void>(() => {});

  const maxDurationMs = (result.sampleCount / params.fs) * 1000;
  const [windowMs, setWindowMs] = useState<number>(8);
  const [windowStartMs, setWindowStartMs] = useState<number>(2);
  const [scrollFrac, setScrollFrac] = useState<number>(0);
  const [showMessage, setShowMessage] = useState(true);
  const [showDemod, setShowDemod] = useState(true);
  const [showNoisyRf, setShowNoisyRf] = useState(true);
  const [showEnvelope, setShowEnvelope] = useState(true);
  const [showError, setShowError] = useState(false);
  const [hoverPlotX, setHoverPlotX] = useState<number | null>(null);
  const [size, setSize] = useState({ width: 760, height: 420 });

  const clampedWindowMs = Math.min(windowMs, maxDurationMs);
  const maxStartMs = Math.max(0, maxDurationMs - clampedWindowMs);
  const clampedStartMs = Math.min(windowStartMs, maxStartMs);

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

  // Clean up hold-button timers on unmount
  useEffect(() => {
    const timers = holdTimerRef.current;
    return () => {
      if (timers.timeout) clearTimeout(timers.timeout);
      if (timers.interval) clearInterval(timers.interval);
    };
  }, []);

  // Compute sample slice for the selected time window & pan offset
  const visibleSampleCount = Math.max(
    64,
    Math.min(
      result.sampleCount,
      Math.floor((clampedWindowMs / 1000) * params.fs)
    )
  );
  const startOffset = Math.max(
    0,
    Math.min(
      result.sampleCount - visibleSampleCount,
      Math.floor((clampedStartMs / 1000) * params.fs)
    )
  );

  // Expand plot canvas horizontally when Time Window increases above BASE_WINDOW_MS
  const basePlotW = Math.max(160, size.width - Y_AXIS_WIDTH - PAD_RIGHT);
  const zoomScale =
    clampedWindowMs > BASE_WINDOW_MS ? clampedWindowMs / BASE_WINDOW_MS : 1;
  const plotW = Math.min(
    MAX_PLOT_CANVAS_PX,
    Math.max(basePlotW, Math.round(basePlotW * zoomScale))
  );
  const isCanvasExpanded = plotW > basePlotW + 4;
  const maxScrollPx = Math.max(0, plotW + PAD_RIGHT - (size.width - Y_AXIS_WIDTH));

  // Keep scrollFrac synced with DOM scrollLeft when canvas is expanded
  const handleContainerScroll = () => {
    if (!isCanvasExpanded || !scrollRef.current || maxScrollPx <= 0) return;
    const f = Math.max(0, Math.min(1, scrollRef.current.scrollLeft / maxScrollPx));
    setScrollFrac(f);
  };

  // Unified scroller state:
  // - If Time Window > 10ms (canvas expanded), scroller pans the expanded canvas (thumb = basePlotW / plotW).
  // - If Time Window <= 10ms (fit to width), scroller pans windowStartMs across the full buffer (thumb = clampedWindowMs / maxDurationMs).
  const thumbRatio = isCanvasExpanded
    ? Math.max(0.06, Math.min(1, (size.width - Y_AXIS_WIDTH) / (plotW + PAD_RIGHT)))
    : maxStartMs > 0.05
    ? Math.max(0.06, Math.min(1, clampedWindowMs / maxDurationMs))
    : 1;

  const activeFrac = isCanvasExpanded
    ? Math.max(0, Math.min(1, scrollFrac))
    : maxStartMs > 0.05
    ? Math.max(0, Math.min(1, clampedStartMs / maxStartMs))
    : 0;

  const canScroll = isCanvasExpanded || maxStartMs > 0.05;

  const applyScrollFraction = (nextFrac: number) => {
    const clamped = Math.max(0, Math.min(1, nextFrac));
    if (isCanvasExpanded && scrollRef.current) {
      scrollRef.current.scrollLeft = clamped * maxScrollPx;
      setScrollFrac(clamped);
    } else if (maxStartMs > 0.05) {
      setWindowStartMs(Number((clamped * maxStartMs).toFixed(2)));
    }
  };

  const stepScroll = (direction: -1 | 1) => {
    // Step ~20% of visible thumb width per click for precise positioning
    const step = Math.max(0.02, thumbRatio * 0.2);
    if (isCanvasExpanded && scrollRef.current && maxScrollPx > 0) {
      const current = scrollRef.current.scrollLeft / maxScrollPx;
      applyScrollFraction(current + direction * step);
    } else if (maxStartMs > 0.05) {
      setWindowStartMs((prev) => {
        const clampedPrev = Math.min(prev, maxStartMs);
        const nextFrac = Math.max(
          0,
          Math.min(1, clampedPrev / maxStartMs + direction * step)
        );
        return Number((nextFrac * maxStartMs).toFixed(2));
      });
    }
  };

  useEffect(() => {
    stepScrollRef.current = stepScroll;
  });

  const stopHoldScroll = () => {
    if (holdTimerRef.current.timeout) {
      clearTimeout(holdTimerRef.current.timeout);
      holdTimerRef.current.timeout = null;
    }
    if (holdTimerRef.current.interval) {
      clearInterval(holdTimerRef.current.interval);
      holdTimerRef.current.interval = null;
    }
  };

  const startHoldScroll = (direction: -1 | 1) => {
    stopHoldScroll();
    stepScrollRef.current(direction);
    holdTimerRef.current.timeout = setTimeout(() => {
      holdTimerRef.current.interval = setInterval(() => {
        stepScrollRef.current(direction);
      }, 45);
    }, 220);
  };

  // Compute hover readout at cursor x inside plot canvas
  let hoverReadout: HoverReadout | null = null;
  if (hoverPlotX !== null && hoverPlotX >= 0 && hoverPlotX <= plotW) {
    const frac = hoverPlotX / plotW;
    const idx = Math.min(
      result.sampleCount - 1,
      startOffset + Math.round(frac * (visibleSampleCount - 1))
    );
    hoverReadout = {
      sampleIndex: idx,
      timeMs: result.time[idx] * 1000,
      messageV: result.message[idx],
      demodV: result.demodulated[idx],
      modulatedV: result.modulated[idx],
      noisyV: result.noisyModulated[idx],
      errorV: result.demodulated[idx] - result.message[idx],
    };
  }

  const padTop = 22;
  const padBottom = 28;
  const paneGap = 28;
  const totalPlotH = size.height - padTop - padBottom - paneGap;
  const topPaneH = Math.floor(totalPlotH * 0.48);
  const botPaneY = padTop + topPaneH + paneGap;
  const botPaneH = totalPlotH - topPaneH;

  // Draw sticky Y-axis + scrollable dual-pane oscilloscope on HiDPI canvases
  useEffect(() => {
    const yCanvas = yAxisCanvasRef.current;
    const pCanvas = plotCanvasRef.current;
    if (!yCanvas || !pCanvas) return;
    const yCtx = yCanvas.getContext("2d");
    const ctx = pCanvas.getContext("2d");
    if (!yCtx || !ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const h = size.height;

    yCanvas.width = Y_AXIS_WIDTH * dpr;
    yCanvas.height = h * dpr;
    yCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const canvasW = plotW + PAD_RIGHT;
    pCanvas.width = canvasW * dpr;
    pCanvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    // Backgrounds
    yCtx.fillStyle = "#080d16";
    yCtx.fillRect(0, 0, Y_AXIS_WIDTH, h);

    ctx.fillStyle = "#080d16";
    ctx.fillRect(0, 0, canvasW, h);

    // Determine Y-axis scales across visible slice
    const msgPeak = Math.max(params.Am * 1.25, 0.5);
    let demodPeak = msgPeak;
    for (let i = startOffset; i < startOffset + visibleSampleCount; i++) {
      const a = Math.abs(result.demodulated[i]);
      if (a > demodPeak) demodPeak = a * 1.1;
    }
    const baseYMax = Math.min(Math.max(msgPeak, demodPeak), params.Am * 3.0);

    let rfPeak = Math.max(
      params.Ac *
        (params.modulationType === "am-dsb-fc"
          ? 1 + params.amIndex
          : Math.max(1, params.amIndex)) *
        1.15,
      params.Ac * 1.25
    );
    if (params.noiseEnabled && params.channelSnrDb < 15) {
      rfPeak *= 1.35;
    }

    const drawYAxisPane = (y0: number, paneH: number, yMax: number) => {
      yCtx.save();
      yCtx.fillStyle = "#64748b";
      yCtx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      yCtx.textAlign = "right";
      yCtx.textBaseline = "middle";
      for (let g = 0; g <= 4; g++) {
        const y = y0 + (g / 4) * paneH;
        const val = yMax - (g / 4) * (2 * yMax);
        yCtx.fillText(`${val.toFixed(1)}V`, Y_AXIS_WIDTH - 8, y);
      }
      yCtx.strokeStyle = "#1e293b";
      yCtx.beginPath();
      yCtx.moveTo(Y_AXIS_WIDTH - 0.5, y0);
      yCtx.lineTo(Y_AXIS_WIDTH - 0.5, y0 + paneH);
      yCtx.stroke();
      yCtx.restore();
    };

    const divisions = Math.max(8, Math.round(plotW / 95));

    const drawPlotGrid = (y0: number, paneH: number) => {
      ctx.save();
      ctx.strokeStyle = "#162032";
      ctx.lineWidth = 1;

      for (let g = 0; g <= 4; g++) {
        const y = y0 + (g / 4) * paneH;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(plotW, y);
        ctx.stroke();
      }

      const zeroY = y0 + paneH / 2;
      ctx.strokeStyle = "#26354d";
      ctx.beginPath();
      ctx.moveTo(0, zeroY);
      ctx.lineTo(plotW, zeroY);
      ctx.stroke();

      ctx.strokeStyle = "#162032";
      for (let v = 0; v <= divisions; v++) {
        const x = (v / divisions) * plotW;
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y0 + paneH);
        ctx.stroke();
      }

      ctx.strokeStyle = "#1e293b";
      ctx.strokeRect(0, y0, plotW, paneH);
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
      ctx.rect(0, y0, plotW, paneH);
      ctx.clip();

      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.globalAlpha = alpha;
      if (dashed) ctx.setLineDash([5, 4]);

      const midY = y0 + paneH / 2;
      const scaleY = paneH / 2 / yMax;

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
          const yTop = midY - maxV * scaleY;
          const yBot = midY - minV * scaleY;
          if (px === 0) {
            ctx.moveTo(px, yTop);
          } else {
            ctx.lineTo(px, yTop);
          }
          ctx.lineTo(px, yBot);
        }
        ctx.stroke();
      } else {
        ctx.beginPath();
        for (let i = 0; i < visibleSampleCount; i++) {
          const x = (i / (visibleSampleCount - 1)) * plotW;
          const y = midY - data[startOffset + i] * scaleY;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
      ctx.restore();
    };

    drawYAxisPane(padTop, topPaneH, baseYMax);
    drawYAxisPane(botPaneY, botPaneH, rfPeak);

    drawPlotGrid(padTop, topPaneH);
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

    drawPlotGrid(botPaneY, botPaneH);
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

    const startTimeMs = (result.time[startOffset] ?? 0) * 1000;
    ctx.fillStyle = "#64748b";
    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textBaseline = "top";
    for (let v = 0; v <= divisions; v++) {
      const x = (v / divisions) * plotW;
      const tLabel = (startTimeMs + (v / divisions) * clampedWindowMs).toFixed(
        1
      );
      ctx.textAlign = v === 0 ? "left" : v === divisions ? "right" : "center";
      ctx.fillText(`${tLabel}ms`, x, botPaneY + botPaneH + 6);
    }

    if (hoverPlotX !== null && hoverPlotX >= 0 && hoverPlotX <= plotW) {
      ctx.save();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.55)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(hoverPlotX, padTop);
      ctx.lineTo(hoverPlotX, padTop + topPaneH);
      ctx.moveTo(hoverPlotX, botPaneY);
      ctx.lineTo(hoverPlotX, botPaneY + botPaneH);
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
    hoverPlotX,
    plotW,
    topPaneH,
    botPaneY,
    botPaneH,
  ]);

  const rfTitle = params.noiseEnabled
    ? `PASSBAND RF CHANNEL · Modulated s(t) & AWGN r(t) (${params.channelSnrDb} dB)`
    : "PASSBAND RF CHANNEL · Modulated s(t) (Ideal Noiseless)";

  // Compute displayed start-end time range in ms for the scroller badge
  const visibleSpanMs = isCanvasExpanded
    ? (clampedWindowMs * (size.width - Y_AXIS_WIDTH)) / (plotW + PAD_RIGHT)
    : clampedWindowMs;
  const viewStartMs = isCanvasExpanded
    ? clampedStartMs + activeFrac * Math.max(0, clampedWindowMs - visibleSpanMs)
    : clampedStartMs;
  const viewEndMs = Math.min(maxDurationMs, viewStartMs + visibleSpanMs);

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
              onChange={(e) => {
                const next = Number(e.target.value);
                setWindowMs(next);
                if (next <= BASE_WINDOW_MS) {
                  setScrollFrac(0);
                  if (scrollRef.current) scrollRef.current.scrollLeft = 0;
                }
              }}
              className="dsp-slider w-28 sm:w-36"
              aria-label="Oscilloscope time window in milliseconds"
            />
            <span className="w-14 text-right font-mono text-xs text-sky-300">
              {clampedWindowMs.toFixed(1)} ms
            </span>
          </div>
        </div>
      </div>

      {/* Trace legend & toggle pills */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2">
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

        <span className="font-mono text-[11px] text-slate-400">
          View:{" "}
          <strong className="text-sky-300">
            {viewStartMs.toFixed(1)}–{viewEndMs.toFixed(1)} ms
          </strong>{" "}
          / {maxDurationMs.toFixed(1)} ms
        </span>
      </div>

      {/* Scrollable Viewport with Sticky Left Y-Axis */}
      <div ref={containerRef} className="relative w-full">
        <div
          ref={scrollRef}
          onScroll={handleContainerScroll}
          className="no-scrollbar relative flex w-full overflow-x-auto rounded-t-lg bg-[#080d16]"
        >
          {/* Sticky Y-Axis Strip */}
          <canvas
            ref={yAxisCanvasRef}
            style={{ width: Y_AXIS_WIDTH, height: size.height }}
            className="sticky left-0 z-10 shrink-0 bg-[#080d16]"
          />

          {/* Scrollable Signal Plot Canvas + Sticky Pane Labels */}
          <div
            className="relative shrink-0"
            style={{ width: plotW + PAD_RIGHT, height: size.height }}
          >
            <div className="pointer-events-none sticky left-14 z-10 h-full w-0">
              <div
                style={{ top: padTop - 17 }}
                className="absolute left-1 whitespace-nowrap text-[11px] font-semibold text-slate-400"
              >
                BASEBAND CHANNEL · Message m(t) vs. Demodulated m̂(t)
              </div>
              <div
                style={{ top: botPaneY - 17 }}
                className="absolute left-1 whitespace-nowrap text-[11px] font-semibold text-slate-400"
              >
                {rfTitle}
              </div>
            </div>

            <canvas
              ref={plotCanvasRef}
              style={{
                width: plotW + PAD_RIGHT,
                height: size.height,
                touchAction: "none",
              }}
              className="absolute inset-0 block cursor-crosshair"
              onPointerMove={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setHoverPlotX(e.clientX - rect.left);
              }}
              onPointerLeave={() => setHoverPlotX(null)}
            />
          </div>
        </div>

        {/* Classic Full-Width Horizontal Scroller with Left / Right Buttons & Proportional Thumb */}
        <div className="flex items-center gap-1 rounded-b-lg border-t border-slate-800 bg-[#090f1a] px-1.5 py-1.5 select-none">
          <button
            type="button"
            disabled={!canScroll}
            onPointerDown={() => startHoldScroll(-1)}
            onPointerUp={stopHoldScroll}
            onPointerLeave={stopHoldScroll}
            onPointerCancel={stopHoldScroll}
            aria-label="Scroll left"
            title="Scroll left (hold to pan continuously)"
            className="flex h-7 w-8 shrink-0 items-center justify-center rounded border border-slate-700/90 bg-[#0d1524] text-slate-200 transition-colors hover:border-sky-500/60 hover:bg-slate-800 hover:text-sky-300 active:bg-sky-500/20 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <div
            ref={trackRef}
            onPointerDown={(e) => {
              if (!canScroll || !trackRef.current) return;
              // Clicking on the track (outside thumb) jumps thumb center to click position
              const rect = trackRef.current.getBoundingClientRect();
              const thumbW = Math.max(36, rect.width * thumbRatio);
              const usableW = Math.max(1, rect.width - thumbW);
              const clickOffset = e.clientX - rect.left - thumbW / 2;
              applyScrollFraction(clickOffset / usableW);
            }}
            className="relative h-7 flex-1 cursor-pointer overflow-hidden rounded border border-slate-800 bg-[#060a12]"
          >
            <div
              role="slider"
              aria-label="Time axis horizontal scrollbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(activeFrac * 100)}
              tabIndex={0}
              style={{
                width: `${(thumbRatio * 100).toFixed(2)}%`,
                minWidth: canScroll ? "36px" : "100%",
                left: canScroll
                  ? `calc(${activeFrac} * (100% - max(${(thumbRatio * 100).toFixed(2)}%, 36px)))`
                  : "0%",
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                if (!canScroll || !trackRef.current) return;
                dragThumbRef.current = {
                  active: true,
                  startClientX: e.clientX,
                  startFrac: activeFrac,
                };
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (!dragThumbRef.current.active || !trackRef.current) return;
                const rect = trackRef.current.getBoundingClientRect();
                const thumbW = Math.max(36, rect.width * thumbRatio);
                const usableW = Math.max(1, rect.width - thumbW);
                const dx = e.clientX - dragThumbRef.current.startClientX;
                applyScrollFraction(
                  dragThumbRef.current.startFrac + dx / usableW
                );
              }}
              onPointerUp={(e) => {
                if (dragThumbRef.current.active) {
                  dragThumbRef.current.active = false;
                  if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                    e.currentTarget.releasePointerCapture(e.pointerId);
                  }
                }
              }}
              onPointerCancel={() => {
                dragThumbRef.current.active = false;
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  stepScroll(-1);
                } else if (e.key === "ArrowRight") {
                  e.preventDefault();
                  stepScroll(1);
                }
              }}
              className={`absolute top-1 bottom-1 flex items-center justify-center rounded transition-colors ${
                canScroll
                  ? "cursor-grab bg-sky-500/45 ring-1 ring-sky-400/70 hover:bg-sky-400/60 active:cursor-grabbing active:bg-sky-400/75"
                  : "cursor-default bg-slate-800/70"
              }`}
            >
              <span className="h-2.5 w-8 rounded-full bg-sky-200/40" />
            </div>
          </div>

          <button
            type="button"
            disabled={!canScroll}
            onPointerDown={() => startHoldScroll(1)}
            onPointerUp={stopHoldScroll}
            onPointerLeave={stopHoldScroll}
            onPointerCancel={stopHoldScroll}
            aria-label="Scroll right"
            title="Scroll right (hold to pan continuously)"
            className="flex h-7 w-8 shrink-0 items-center justify-center rounded border border-slate-700/90 bg-[#0d1524] text-slate-200 transition-colors hover:border-sky-500/60 hover:bg-slate-800 hover:text-sky-300 active:bg-sky-500/20 disabled:cursor-not-allowed disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* Live crosshair readout bar */}
        <div className="mt-2 flex min-h-[26px] flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-slate-800/80 bg-[#080d16] px-3 py-1 font-mono text-[11px] text-slate-300">
          {hoverReadout ? (
            <>
              <span className="text-slate-400">
                t ={" "}
                <strong className="text-slate-100">
                  {hoverReadout.timeMs.toFixed(3)} ms
                </strong>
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
