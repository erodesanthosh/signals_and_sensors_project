"use client";

import React, { useEffect, useRef, useState } from "react";
import type { DSPParams, DSPResult } from "@/lib/dsp/types";

interface SpectrumChartProps {
  result: DSPResult;
  params: DSPParams;
}

type SpectrumScale = "db" | "linear";
type SpectrumView = "modulated" | "baseband" | "both";
type FreqSpan = "passband" | "full" | "baseband";

export function SpectrumChart({ result, params }: SpectrumChartProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [scale, setScale] = useState<SpectrumScale>("db");
  const [view, setView] = useState<SpectrumView>("modulated");
  const [span, setSpan] = useState<FreqSpan>("passband");
  const [showNoisy, setShowNoisy] = useState(true);
  const [hoverX, setHoverX] = useState<number | null>(null);
  const [size, setSize] = useState({ width: 760, height: 340 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0) {
        setSize({
          width: Math.floor(rect.width),
          height: rect.width < 640 ? 290 : 340,
        });
      }
    };
    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const nyquistHz = params.fs / 2;
  const bw = result.metrics.estimatedBandwidthHz;

  // Determine frequency range [fMin, fMax] based on selected span
  let fMin = 0;
  let fMax = nyquistHz;
  if (span === "passband") {
    const halfSpan = Math.max(4000, bw * 1.4, params.fm * 4);
    fMin = Math.max(0, params.fc - halfSpan);
    fMax = Math.min(nyquistHz, params.fc + halfSpan);
  } else if (span === "baseband") {
    fMin = 0;
    fMax = Math.min(nyquistHz, Math.max(4000, params.fm * 6));
  }

  const padLeft = 58;
  const padRight = 20;
  const padTop = 30;
  const padBottom = 30;
  const plotW = Math.max(10, size.width - padLeft - padRight);
  const plotH = Math.max(10, size.height - padTop - padBottom);

  // Locate hovered frequency bin
  const freqs = result.spectrum.freqs;
  let hoverInfo: {
    freqHz: number;
    modVal: number;
    noisyVal: number;
    msgVal: number;
    demodVal: number;
  } | null = null;

  if (hoverX !== null && hoverX >= padLeft && hoverX <= padLeft + plotW) {
    const frac = (hoverX - padLeft) / plotW;
    const targetFreq = fMin + frac * (fMax - fMin);
    const binHz = params.fs / result.sampleCount;
    const binIdx = Math.max(
      0,
      Math.min(freqs.length - 1, Math.round(targetFreq / binHz))
    );
    hoverInfo = {
      freqHz: freqs[binIdx],
      modVal:
        scale === "db"
          ? result.spectrum.modulatedDb[binIdx]
          : result.spectrum.modulatedMag[binIdx],
      noisyVal:
        scale === "db"
          ? result.spectrum.noisyDb[binIdx]
          : result.spectrum.noisyMag[binIdx],
      msgVal:
        scale === "db"
          ? result.spectrum.messageDb[binIdx]
          : result.spectrum.messageMag[binIdx],
      demodVal:
        scale === "db"
          ? result.spectrum.demodulatedDb[binIdx]
          : result.spectrum.demodulatedMag[binIdx],
    };
  }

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

    // Y range
    const dbMin = -90;
    const dbMax = 20;
    let linMax = Math.max(params.Ac * 1.15, params.Am * 1.15, 1.0);
    if (view !== "modulated") {
      linMax = Math.max(linMax, params.Am * 1.2);
    }

    const toX = (f: number) => padLeft + ((f - fMin) / (fMax - fMin)) * plotW;
    const toY = (val: number) => {
      if (scale === "db") {
        const clamped = Math.max(dbMin, Math.min(dbMax, val));
        return padTop + ((dbMax - clamped) / (dbMax - dbMin)) * plotH;
      }
      const clamped = Math.max(0, Math.min(linMax, val));
      return padTop + (1 - clamped / linMax) * plotH;
    };

    // Shaded estimated bandwidth region around fc
    if (view !== "baseband" && fMax > params.fc - bw / 2 && fMin < params.fc + bw / 2) {
      const bandLeft =
        params.modulationType === "am-ssb" && params.ssbSideband === "usb"
          ? params.fc
          : params.modulationType === "am-ssb" && params.ssbSideband === "lsb"
          ? params.fc - bw
          : params.fc - bw / 2;
      const bandRight =
        params.modulationType === "am-ssb" && params.ssbSideband === "usb"
          ? params.fc + bw
          : params.modulationType === "am-ssb" && params.ssbSideband === "lsb"
          ? params.fc
          : params.fc + bw / 2;

      const xL = Math.max(padLeft, toX(bandLeft));
      const xR = Math.min(padLeft + plotW, toX(bandRight));
      if (xR > xL) {
        ctx.fillStyle = "rgba(139, 92, 246, 0.09)";
        ctx.fillRect(xL, padTop, xR - xL, plotH);
      }
    }

    // Grid lines
    ctx.strokeStyle = "#162032";
    ctx.lineWidth = 1;
    const ySteps = 5;
    for (let g = 0; g <= ySteps; g++) {
      const y = padTop + (g / ySteps) * plotH;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + plotW, y);
      ctx.stroke();

      const labelVal =
        scale === "db"
          ? dbMax - (g / ySteps) * (dbMax - dbMin)
          : linMax * (1 - g / ySteps);
      ctx.fillStyle = "#64748b";
      ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillText(
        scale === "db" ? `${labelVal.toFixed(0)} dB` : `${labelVal.toFixed(2)}V`,
        padLeft - 8,
        y
      );
    }

    const xTicks = 8;
    for (let v = 0; v <= xTicks; v++) {
      const x = padLeft + (v / xTicks) * plotW;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + plotH);
      ctx.stroke();

      const fVal = fMin + (v / xTicks) * (fMax - fMin);
      ctx.fillStyle = "#64748b";
      ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "top";
      const label =
        fVal >= 1000 ? `${(fVal / 1000).toFixed(1)}k` : `${Math.round(fVal)}`;
      ctx.fillText(label, x, padTop + plotH + 7);
    }

    // Border
    ctx.strokeStyle = "#1e293b";
    ctx.strokeRect(padLeft, padTop, plotW, plotH);

    // Marker lines for fc, LSB (fc - fm), USB (fc + fm)
    const drawFreqMarker = (f: number, text: string, color: string) => {
      if (f < fMin || f > fMax) return;
      const x = toX(f);
      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + plotH);
      ctx.stroke();

      ctx.fillStyle = color;
      ctx.font = "600 10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      ctx.fillText(text, x, padTop - 4);
      ctx.restore();
    };

    if (view !== "baseband") {
      drawFreqMarker(params.fc, `fc ${(params.fc / 1000).toFixed(1)}k`, "#c4b5fd");
      if (
        params.modulationType === "am-dsb-fc" ||
        params.modulationType === "am-dsb-sc" ||
        (params.modulationType === "am-ssb" && params.ssbSideband === "lsb")
      ) {
        drawFreqMarker(params.fc - params.fm, "LSB", "#38bdf8");
      }
      if (
        params.modulationType === "am-dsb-fc" ||
        params.modulationType === "am-dsb-sc" ||
        (params.modulationType === "am-ssb" && params.ssbSideband === "usb")
      ) {
        drawFreqMarker(params.fc + params.fm, "USB", "#38bdf8");
      }
    }

    // Helper to render spectrum curve within [fMin, fMax]
    const drawSpectrumCurve = (
      values: Float64Array,
      color: string,
      lineWidth: number,
      alpha = 1,
      fillUnder = false
    ) => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(padLeft, padTop, plotW, plotH);
      ctx.clip();

      const binHz = params.fs / result.sampleCount;
      const startBin = Math.max(0, Math.floor(fMin / binHz));
      const endBin = Math.min(freqs.length - 1, Math.ceil(fMax / binHz));

      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.globalAlpha = alpha;
      ctx.beginPath();

      let firstX = padLeft;
      let lastX = padLeft;
      for (let b = startBin; b <= endBin; b++) {
        const x = toX(freqs[b]);
        const y = toY(values[b]);
        if (b === startBin) {
          firstX = x;
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
        lastX = x;
      }
      ctx.stroke();

      if (fillUnder) {
        ctx.lineTo(lastX, padTop + plotH);
        ctx.lineTo(firstX, padTop + plotH);
        ctx.closePath();
        ctx.globalAlpha = alpha * 0.14;
        ctx.fillStyle = color;
        ctx.fill();
      }
      ctx.restore();
    };

    if (view === "modulated" || view === "both") {
      if (showNoisy && params.noiseEnabled) {
        drawSpectrumCurve(
          scale === "db" ? result.spectrum.noisyDb : result.spectrum.noisyMag,
          "#fbbf24",
          1.2,
          0.65,
          false
        );
      }
      drawSpectrumCurve(
        scale === "db"
          ? result.spectrum.modulatedDb
          : result.spectrum.modulatedMag,
        "#a78bfa",
        1.8,
        0.95,
        true
      );
    }

    if (view === "baseband" || view === "both") {
      drawSpectrumCurve(
        scale === "db" ? result.spectrum.messageDb : result.spectrum.messageMag,
        "#38bdf8",
        1.6,
        0.95,
        false
      );
      drawSpectrumCurve(
        scale === "db"
          ? result.spectrum.demodulatedDb
          : result.spectrum.demodulatedMag,
        "#34d399",
        1.5,
        0.9,
        false
      );
    }

    // Hover crosshair
    if (hoverX !== null && hoverX >= padLeft && hoverX <= padLeft + plotW) {
      ctx.save();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.55)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(hoverX, padTop);
      ctx.lineTo(hoverX, padTop + plotH);
      ctx.stroke();
      ctx.restore();
    }
  }, [
    result,
    params,
    size,
    scale,
    view,
    span,
    showNoisy,
    hoverX,
    fMin,
    fMax,
    bw,
    freqs,
    plotW,
    plotH,
  ]);

  return (
    <div className="rounded-xl border border-slate-800 bg-[#0d131f] p-4 shadow-lg">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-wide text-slate-100 uppercase">
            Frequency Spectrum (FFT Analyzer)
          </h2>
          <p className="text-xs text-slate-400">
            Inspect carrier, USB/LSB sidebands, FM Bessel lobes, and recovered baseband spectrum
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          {/* View mode selector */}
          <div className="inline-flex rounded-lg border border-slate-800 bg-[#080d16] p-0.5">
            {(
              [
                ["modulated", "Modulated"],
                ["baseband", "Baseband"],
                ["both", "Both"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => {
                  setView(k);
                  if (k === "baseband") setSpan("baseband");
                  else if (k === "modulated" && span === "baseband")
                    setSpan("passband");
                  else if (k === "both") setSpan("full");
                }}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  view === k
                    ? "bg-sky-500/20 text-sky-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Span selector */}
          <div className="inline-flex rounded-lg border border-slate-800 bg-[#080d16] p-0.5">
            {(
              [
                ["passband", "Around fc"],
                ["baseband", "0-5 kHz"],
                ["full", "Full Nyquist"],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSpan(k)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                  span === k
                    ? "bg-violet-500/20 text-violet-300"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Scale toggle */}
          <div className="inline-flex rounded-lg border border-slate-800 bg-[#080d16] p-0.5">
            <button
              type="button"
              onClick={() => setScale("db")}
              className={`rounded-md px-2.5 py-1 font-mono transition-colors ${
                scale === "db"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              dB
            </button>
            <button
              type="button"
              onClick={() => setScale("linear")}
              className={`rounded-md px-2.5 py-1 font-mono transition-colors ${
                scale === "linear"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              Linear
            </button>
          </div>
        </div>
      </div>

      {/* Legend */}
      <div className="mb-3 flex flex-wrap items-center gap-3 text-xs">
        <span className="inline-flex items-center gap-1.5 text-slate-300">
          <span className="h-2 w-2 rounded-full bg-[#a78bfa]" />
          Modulated s(t)
        </span>
        {params.noiseEnabled && (
          <button
            type="button"
            onClick={() => setShowNoisy((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors ${
              showNoisy
                ? "border-slate-700 bg-slate-800/80 text-amber-300"
                : "border-slate-800 text-slate-500"
            }`}
          >
            <span
              className="h-2 w-2 rounded-full"
              style={{ backgroundColor: showNoisy ? "#fbbf24" : "#475569" }}
            />
            AWGN Spectrum
          </button>
        )}
        <span className="inline-flex items-center gap-1.5 text-slate-300">
          <span className="h-2 w-2 rounded-full bg-[#38bdf8]" />
          Message M(f)
        </span>
        <span className="inline-flex items-center gap-1.5 text-slate-300">
          <span className="h-2 w-2 rounded-full bg-[#34d399]" />
          Demodulated M̂(f)
        </span>
        <span className="ml-auto font-mono text-[11px] text-slate-400">
          Δf_bin = {(params.fs / result.sampleCount).toFixed(1)} Hz
        </span>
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

        <div className="mt-2 flex min-h-[26px] flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-slate-800/80 bg-[#080d16] px-3 py-1 font-mono text-[11px] text-slate-300">
          {hoverInfo ? (
            <>
              <span className="text-slate-400">
                f ={" "}
                <strong className="text-slate-100">
                  {hoverInfo.freqHz.toFixed(1)} Hz
                </strong>
              </span>
              <span className="text-violet-400">
                Mod: {hoverInfo.modVal.toFixed(2)}{" "}
                {scale === "db" ? "dB" : "V"}
              </span>
              {params.noiseEnabled && (
                <span className="text-amber-400">
                  Noisy: {hoverInfo.noisyVal.toFixed(2)}{" "}
                  {scale === "db" ? "dB" : "V"}
                </span>
              )}
              <span className="text-sky-400">
                Msg: {hoverInfo.msgVal.toFixed(2)}{" "}
                {scale === "db" ? "dB" : "V"}
              </span>
              <span className="text-emerald-400">
                Demod: {hoverInfo.demodVal.toFixed(2)}{" "}
                {scale === "db" ? "dB" : "V"}
              </span>
            </>
          ) : (
            <span className="text-slate-500">
              Hover over the FFT spectrum to measure carrier & sideband peak magnitudes.
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
