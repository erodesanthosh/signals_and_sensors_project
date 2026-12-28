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

export function TimeDomainChart({ result, params }: TimeDomainChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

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
  const maxWindowMs = Number(maxDurationMs.toFixed(1));
  const [windowMs, setWindowMs] = useState<number>(8);
  const [windowInputDraft, setWindowInputDraft] = useState<string | null>(null);
  const [windowStartMs, setWindowStartMs] = useState<number>(2);
  const [showMessage, setShowMessage] = useState(true);
  const [showDemod, setShowDemod] = useState(true);
  const [showNoisyRf, setShowNoisyRf] = useState(true);
  const [showEnvelope, setShowEnvelope] = useState(true);
  const [showError, setShowError] = useState(false);
  const [hoverX, setHoverX] = useState<number | null>(null);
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

  // Compute sample slice for the selected time window & pan start position
  const visibleSampleCount = Math.max(
    64,
    Math.min(
      result.sampleCount,
      Math.round((clampedWindowMs / 1000) * params.fs)
    )
  );
  const startOffset = Math.max(
    0,
    Math.min(
      result.sampleCount - visibleSampleCount,
      Math.round((clampedStartMs / 1000) * params.fs)
    )
  );

  // Unified scroller math: thumb scales directly as (clampedWindowMs / maxDurationMs)
  const canScroll = maxStartMs > 0.05;
  const thumbRatio =
    maxDurationMs > 0
      ? Math.max(0.05, Math.min(1, clampedWindowMs / maxDurationMs))
      : 1;
  const activeFrac = canScroll
    ? Math.max(0, Math.min(1, clampedStartMs / maxStartMs))
    : 0;

  const applyScrollFraction = (nextFrac: number) => {
    if (!canScroll) return;
    const clamped = Math.max(0, Math.min(1, nextFrac));
    setWindowStartMs(Number((clamped * maxStartMs).toFixed(2)));
  };

  const stepScroll = (direction: -1 | 1) => {
    if (!canScroll) return;
    const step = Math.max(0.015, thumbRatio * 0.2);
    setWindowStartMs((prev) => {
      const clampedPrev = Math.min(prev, maxStartMs);
      const nextFrac = Math.max(
        0,
        Math.min(1, clampedPrev / maxStartMs + direction * step)
      );
      return Number((nextFrac * maxStartMs).toFixed(2));
    });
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
      timeMs: result.time[idx] * 1000,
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

    ctx.fillStyle = "#080d16";
    ctx.fillRect(0, 0, w, h);

    const padTop = 22;
    const padBottom = 28;
    const paneGap = 28;
    const totalPlotH = h - padTop - padBottom - paneGap;
    const topPaneH = Math.floor(totalPlotH * 0.48);
    const botPaneY = padTop + topPaneH + paneGap;
    const botPaneH = totalPlotH - topPaneH;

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

      const zeroY = y0 + paneH / 2;
      ctx.strokeStyle = "#26354d";
      ctx.beginPath();
      ctx.moveTo(padLeft, zeroY);
      ctx.lineTo(padLeft + plotW, zeroY);
      ctx.stroke();

      ctx.strokeStyle = "#162032";
      for (let v = 0; v <= 8; v++) {
        const x = padLeft + (v / 8) * plotW;
        ctx.beginPath();
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y0 + paneH);
        ctx.stroke();
      }

      ctx.strokeStyle = "#1e293b";
      ctx.strokeRect(padLeft, y0, plotW, paneH);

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

    const rfTitle = params.noiseEnabled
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

    // Time axis labels matching the exact visible window [startTimeMs, startTimeMs + clampedWindowMs]
    const startTimeMs = (result.time[startOffset] ?? 0) * 1000;
    ctx.fillStyle = "#64748b";
    ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    for (let v = 0; v <= 8; v++) {
      const x = padLeft + (v / 8) * plotW;
      const tLabel = (startTimeMs + (v / 8) * clampedWindowMs).toFixed(1);
      ctx.fillText(`${tLabel}ms`, x, botPaneY + botPaneH + 6);
    }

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

  const viewStartMs = (result.time[startOffset] ?? 0) * 1000;
  const viewEndMs = Math.min(maxDurationMs, viewStartMs + clampedWindowMs);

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
              max={maxWindowMs}
              step={maxDurationMs > 300 ? 10 : maxDurationMs > 100 ? 2 : 0.5}
              value={clampedWindowMs}
              onChange={(e) => {
                setWindowInputDraft(null);
                setWindowMs(Number(e.target.value));
              }}
              className="dsp-slider w-28 sm:w-36"
              aria-label="Oscilloscope time window in milliseconds"
            />
            <div className="flex items-center font-mono text-xs text-sky-300">
              <input
                type="number"
                min={1}
                max={maxWindowMs}
                step={0.5}
                value={windowInputDraft ?? clampedWindowMs.toFixed(1)}
                onFocus={() => setWindowInputDraft(clampedWindowMs.toFixed(1))}
                onChange={(e) => {
                  const raw = e.target.value;
                  if (raw === "") {
                    setWindowInputDraft("");
                    return;
                  }
                  // Limit to at most 1 digit after decimal point
                  const dotIdx = raw.indexOf(".");
                  const trimmed =
                    dotIdx !== -1 ? raw.slice(0, dotIdx + 2) : raw;
                  const parsed = Number(trimmed);
                  if (Number.isNaN(parsed) || parsed < 0) return;

                  if (parsed > maxWindowMs) {
                    setWindowInputDraft(maxWindowMs.toFixed(1));
                    setWindowMs(maxWindowMs);
                    return;
                  }

                  setWindowInputDraft(trimmed);
                  if (parsed >= 1) {
                    setWindowMs(Number(parsed.toFixed(1)));
                  }
                }}
                onBlur={() => {
                  if (windowInputDraft !== null) {
                    const parsed = Number(windowInputDraft);
                    if (!Number.isNaN(parsed)) {
                      const finalVal = Math.min(
                        maxWindowMs,
                        Math.max(1, Number(parsed.toFixed(1)))
                      );
                      setWindowMs(finalVal);
                    }
                    setWindowInputDraft(null);
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.currentTarget.blur();
                  }
                }}
                aria-label="Time window value in milliseconds"
                className="stealth-number w-14 border-0 bg-transparent p-0 text-right font-mono text-xs text-sky-300 outline-none focus:border-0 focus:bg-transparent focus:ring-0 focus:outline-none"
              />
              <span className="ml-0.5 select-none">ms</span>
            </div>
            {maxDurationMs > 60 && (
              <button
                type="button"
                onClick={() => {
                  setWindowInputDraft(null);
                  setWindowMs(maxWindowMs);
                  setWindowStartMs(0);
                }}
                className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-sky-300 transition-colors hover:border-sky-500/60 hover:bg-sky-500/15"
                title="Show full clip duration in oscilloscope"
              >
                Full
              </button>
            )}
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

      <div ref={containerRef} className="relative w-full">
        <canvas
          ref={canvasRef}
          style={{ width: size.width, height: size.height, touchAction: "none" }}
          className="block w-full cursor-crosshair rounded-t-lg"
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            setHoverX(e.clientX - rect.left);
          }}
          onPointerLeave={() => setHoverX(null)}
        />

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
