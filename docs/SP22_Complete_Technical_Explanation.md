# Complete Technical Explanation & Viva Preparation Guide — Project SP22

**Project:** SP22 — Web/Android/iOS app for AM and FM modulation-demodulation  
**Student / Team ID:** `25f2100084`  
**Tech Stack:** Next.js 16.4.6 (App Router), React 19, TypeScript, Tailwind CSS v4, HTML5 Canvas, Web Audio API  

This document explains **everything about how the application works**—from folder structure and mathematical equations to line-by-line DSP implementation and viva questions you may be asked (remember: **Viva carries 50% of the total grade**).

---

## 1. Repository Structure & File Responsibilities

```text
SignalProcessingProject/
├── src/
│   ├── app/
│   │   ├── globals.css          # Dark-mode CSS variables (#06090f), custom range sliders, scrollbars
│   │   ├── icon.svg             # App icon for browser tabs and Android/iOS PWA install
│   │   ├── layout.tsx           # Root App Router layout forcing dark colorScheme (no white flash)
│   │   ├── manifest.ts          # PWA Web App Manifest for Android/iOS home-screen installability
│   │   └── page.tsx             # Entry route rendering <DSPWorkbench />
│   ├── components/
│   │   ├── BenchmarkTable.tsx   # Side-by-side 7-architecture comparison benchmark table
│   │   ├── DSPWorkbench.tsx     # Main state orchestrator, SP22 header, presets bar, chart tabs
│   │   ├── ControlPanel.tsx     # Interactive controls (modulation, audio upload/mic, carrier/fs, index, AWGN)
│   │   ├── MetricsBar.tsx       # 4 KPI cards (Demod SNR, Bandwidth, Index/Deviation, Freq/Nyquist)
│   │   ├── TheoryPanel.tsx      # Dynamic equations display, Web Audio playback, CSV export
│   │   └── charts/
│   │       ├── TimeDomainChart.tsx  # Dual-pane HiDPI Canvas oscilloscope (touch + pointer scrubbing)
│   │       ├── SpectrumChart.tsx    # HiDPI Canvas FFT analyzer (dB/Linear, fc/USB/LSB markers)
│   │       └── SweepChart.tsx       # Parametric sweep (mu/beta vs Demod SNR & Bandwidth)
│   └── lib/
│       └── dsp/
│           ├── audio.ts         # Audio clip mono mixdown, linear resampling, built-in test clip
│           ├── types.ts         # TypeScript interfaces for DSPParams, DSPResult, DSPMetrics, SweepPoint
│           ├── fft.ts           # Radix-2 Cooley-Tukey FFT/IFFT, Hann window, Spectrum, Hilbert transform
│           ├── filters.ts       # Zero-phase Butterworth LPF (filtfilt), 50/75us FM emphasis, DC removal
│           ├── noise.ts         # Deterministic Mulberry32 PRNG + Box-Muller AWGN channel
│           ├── modulator.ts     # Message/audio synthesis + DSB-FC, DSB-SC, SSB, FM modulators
│           ├── demodulator.ts   # AM Envelope/Coherent, FM Quadrature & 2nd-order DPLL demodulators
│           ├── metrics.ts       # Demodulated SNR, Bandwidth, Nyquist check, Index sweep, Benchmark
│           └── engine.ts        # Top-level runDSPPipeline(), DEFAULT_PARAMS, DEMO_PRESETS
├── tests/
│   ├── dsp.test.mjs             # Automated Node unit tests (Hilbert, Emphasis, Presets, DPLL + Audio)
│   └── run-tests.mjs            # Self-contained TypeScript compile + test runner (`npm test`)
└── docs/
    ├── SP22_MidTerm_Report.md
    ├── SP22_MidTerm_Report.pdf
    ├── SP22_Complete_Technical_Explanation.md
    └── SP22_Video_Demo_Script.md
```

---

## 2. End-to-End DSP Signal Flow

Whenever any slider, waveform, preset, or toggle changes in `DSPWorkbench.tsx`, React `useMemo` calls `runDSPPipeline(params)` in `src/lib/dsp/engine.ts` with `DEFAULT_SAMPLE_COUNT = 4096` samples.

```text
[1. Message Generator]  generateMessageSignal() -> m(t), x_norm(t)
          │
          ▼
[2. Modulator]          modulateSignal()        -> s(t)  [DSB-FC / DSB-SC / SSB / FM]
          │
          ▼
[3. AWGN Channel]       addAWGN()               -> r(t) = s(t) + n(t)
          │
          ▼
[4. Demodulator]        demodulateSignal()      -> m_hat(t) [Envelope / Coherent / FM Discrim.]
          │
          ├──► [5. FFT Spectrum]   computeSingleSidedSpectrum() -> M(f), S(f), R(f), M_hat(f)
          └──► [6. Metrics]        computeAllMetrics()          -> SNR, RMSE, r, BW, Nyquist
```

At the default sampling rate $f_s = 96{,}000\text{ Hz}$ and $N = 4096$ samples:
- **Total simulation duration:** $T = \frac{N}{f_s} = \frac{4096}{96000} \approx 42.67\text{ ms}$ (covers ~21 full cycles of a $500\text{ Hz}$ message).
- **FFT bin spacing:** $\Delta f_{\text{bin}} = \frac{f_s}{N} = \frac{96000}{4096} = 23.4375\text{ Hz}$.

---

## 3. Deep Dive into Every DSP Module

### 3.1 Message Signal Generator (`src/lib/dsp/modulator.ts`)
`generateMessageSignal(params, sampleCount)` builds $t[n] = n / f_s$ and synthesizes one of four waveforms:
1. **Sine:** $\sin(2\pi f_m t)$
2. **Multi-tone:** $0.65\sin(2\pi f_m t) + 0.35\sin(4\pi f_m t)$ (two tones at $f_m$ and $2 f_m$ so multiple sideband pairs appear clearly on the FFT plot).
3. **Square (Band-limited Fourier Series):**
   $$\frac{4}{\pi} \sum_{k=1,3,5,\dots}^{K_{\max}} \frac{\sin(2\pi k f_m t)}{k}$$
4. **Sawtooth (Band-limited Fourier Series):**
   $$\frac{2}{\pi} \sum_{k=1}^{K_{\max}} (-1)^{k+1} \frac{\sin(2\pi k f_m t)}{k}$$

**Why band-limited Fourier series for Square & Sawtooth?**  
An ideal discontinuous `Math.sign(sin(...))` has infinite harmonics that fold back across $f_s/2$ (aliasing) and spread outside the passband in FM/SSB. Capping harmonics at $K_{\max} \le 9$ (and $k f_m < \min(0.4 f_s, \max(9 f_m, 0.45 f_c))$) keeps the shape crisp while preventing aliasing.

Each waveform is normalized by its peak absolute value into `messageNorm` $x_{\text{norm}}[n] \in [-1, 1]$, then scaled by `Am` into `message` $m[n] = A_m x_{\text{norm}}[n]$.

---

### 3.2 Modulators (`src/lib/dsp/modulator.ts` & `src/lib/dsp/fft.ts`)

1. **AM DSB-FC (Double Sideband Full Carrier):**
   $$s[n] = A_c \left(1 + \mu \, x_{\text{norm}}[n]\right) \cos(2\pi f_c t[n])$$
   - The carrier term $A_c \cos(2\pi f_c t)$ is transmitted alongside both sidebands ($f_c \pm f_m$).
   - When $\mu \le 1$, the envelope $A_c(1 + \mu x_{\text{norm}})$ is always $\ge 0$.
   - When $\mu > 1$ (**over-modulation**), $1 + \mu x_{\text{norm}}$ goes negative during message troughs, flipping carrier phase by $180^\circ$ and distorting non-coherent envelope detectors.

2. **AM DSB-SC (Double Sideband Suppressed Carrier):**
   $$s[n] = A_c \mu \, x_{\text{norm}}[n] \cos(2\pi f_c t[n])$$
   - Saves power by eliminating the DC carrier component ($f_c$ peak vanishes in the FFT spectrum, leaving only USB and LSB at $f_c \pm f_m$).
   - Requires **Coherent Synchronous** demodulation because the envelope $|x_{\text{norm}}(t)|$ loses sign information.

3. **AM SSB (Single Sideband via FFT Hilbert Transform):**
   - Uses `hilbertTransform(messageNorm)` in `src/lib/dsp/fft.ts`:
     1. Compute $X[k] = \text{FFT}(x_{\text{norm}}[n])$.
     2. Construct the discrete analytic spectrum $Z[k]$: keep $Z[0]=X[0]$ and $Z[N/2]=X[N/2]$, double positive frequencies $Z[k]=2X[k]$ for $1 \le k < N/2$, and zero negative frequencies $Z[k]=0$ for $N/2 < k < N$.
     3. Take $z[n] = \text{IFFT}(Z[k]) = x_{\text{norm}}[n] + j \hat{x}[n]$. The imaginary part is the exact $90^\circ$-phase-shifted Hilbert transform $\hat{x}[n]$.
   - Modulate using the phase-shift identity:
     $$s_{\text{USB}}[n] = A_c \mu \left( x_{\text{norm}}[n]\cos(\omega_c t) - \hat{x}[n]\sin(\omega_c t) \right)$$
     $$s_{\text{LSB}}[n] = A_c \mu \left( x_{\text{norm}}[n]\cos(\omega_c t) + \hat{x}[n]\sin(\omega_c t) \right)$$
   - Occupies half the bandwidth of DSB ($BW = f_m$ for a single tone).

4. **Frequency Modulation (FM):**
   - Peak frequency deviation: $\Delta f = \beta \cdot f_m$, with sensitivity $k_f = \Delta f / A_m$ (Hz/V).
   - Instantaneous phase deviation is computed via **discrete-time trapezoidal integration**:
     $$\phi_{\text{dev}}[n] = \phi_{\text{dev}}[n-1] + \frac{2\pi \Delta f}{f_s} \cdot \frac{x_{\text{norm}}[n] + x_{\text{norm}}[n-1]}{2}$$
   - Modulated RF output:
     $$s[n] = A_c \cos\left(2\pi f_c t[n] + \phi_{\text{dev}}[n]\right)$$
   - **Carson's Rule Bandwidth:** $BW \approx 2(\Delta f + f_m) = 2(\beta + 1) f_m$.

---

### 3.3 AWGN Channel (`src/lib/dsp/noise.ts`)
- Computes true modulated signal power $P_s = \frac{1}{N}\sum_{n=0}^{N-1} s[n]^2$.
- Converts target SNR in dB to noise variance: $\sigma^2 = P_s / 10^{\text{SNR}_{\text{dB}} / 10}$.
- Uses a deterministic **Mulberry32** PRNG (seeded with `252100084`) + **Box-Muller transform** to generate independent Gaussian samples $\mathcal{N}(0, \sigma^2)$ without UI jitter when adjusting other controls.

---

### 3.4 Zero-Phase Butterworth LPF (`src/lib/dsp/filters.ts`)
- `designButterworthBiquad(cutoffHz, fs, Math.SQRT1_2)` designs a 2nd-order digital Butterworth biquad using the bilinear transform.
- `zeroPhaseLowPassFilter` applies the biquad **forward**, reverses the array, applies it **backward**, and reverses again (`filtfilt` technique):
  - Effective filter response: $|H_{\text{eff}}(f)| = |H(f)|^2$ (**4th-order, $-80\text{ dB/decade}$** roll-off).
  - Effective phase response: $\angle H_{\text{eff}}(f) = 0$ (**zero group-delay distortion**), ensuring $\hat{m}[n]$ aligns sample-for-sample with $m[n]$.
- Initial biquad states $(z_1, z_2)$ are pre-seeded using $x[0]$ to minimize edge transients.

---

### 3.5 Demodulators (`src/lib/dsp/demodulator.ts`)

1. **AM Envelope Detector (DSB-FC):**
   - Full-wave rectification: $y_{\text{rect}}[n] = |r[n]|$.
   - Pass through `zeroPhaseLowPassFilter` at cutoff $f_{\text{cut}} = \min(0.42 f_c, \, 0.38 f_s, \, \max(f_m(B_{\text{factor}} + 3.5), 4.5 f_m))$.
   - Multiply by $\frac{\pi}{2}$ because the DC/low-frequency average of $|\cos(\omega_c t)|$ is $\frac{2}{\pi}$.
   - Subtract steady-state DC mean (`removeDC`, trimming 5% edge samples) and multiply by $\frac{A_m}{A_c \mu}$ to restore Volts.
   - *Physical effect:* If $\mu > 1$, $|1 + \mu x_{\text{norm}}|$ folds upward whenever $1 + \mu x_{\text{norm}} < 0$, visibly showing envelope clipping and sharp SNR degradation.

2. **AM Coherent / Synchronous Detector (DSB-FC, DSB-SC, SSB):**
   - Multiply received signal by coherent local oscillator $2\cos(2\pi f_c t[n])$.
   - For DSB: $2 r(t)\cos(\omega_c t) = A_c \mu x_{\text{norm}}(t) + \text{terms at } 2\omega_c$.
   - For SSB: $2 [x\cos(\omega_c t) \mp \hat{x}\sin(\omega_c t)]\cos(\omega_c t) = x(t) + \text{terms at } 2\omega_c$.
   - Zero-phase LPF removes the $2f_c$ component, `removeDC` strips any DSB-FC carrier pedestal, and scaling by $\frac{A_m}{A_c \mu}$ recovers $m[n]$.

3. **FM Quadrature Frequency Discriminator:**
   - **Complex Baseband Downconversion:**
     $$I_{\text{raw}}[n] = 2 r[n]\cos(2\pi f_c t[n]), \qquad Q_{\text{raw}}[n] = -2 r[n]\sin(2\pi f_c t[n])$$
   - **IF Filtering:** Zero-phase LPF applied to $I_{\text{raw}}$ and $Q_{\text{raw}}$ with cutoff covering Carson's bandwidth: $B_{\text{IF}} = \min(0.85 f_c, 0.42 f_s, \max(1.3(\Delta f + B_{\text{factor}} f_m), f_{\text{msg\_cut}}))$.
   - **Symmetric Phase-Difference Derivative:**
     $$\Delta\phi_+[n] = \text{atan2}\!\left(\text{Im}\{b[n+1]b^*[n]\}, \text{Re}\{b[n+1]b^*[n]\}\right)$$
     $$\Delta\phi_-[n] = \text{atan2}\!\left(\text{Im}\{b[n]b^*[n-1]\}, \text{Re}\{b[n]b^*[n-1]\}\right)$$
     $$\hat{f}_{\text{dev}}[n] = \frac{f_s}{2\pi} \cdot \frac{\Delta\phi_+[n] + \Delta\phi_-[n]}{2}$$
     Averaging forward and backward conjugate angles avoids the half-sample shift of one-sided differentiation.
   - **Post-Detection LPF + Scaling:** Filters out-of-band triangular FM noise above baseband message frequency, removes DC, and scales by $\frac{A_m}{\Delta f}$ to recover $m[n]$ in Volts.

---

### 3.6 Spectrum Analyzer & Metrics (`src/lib/dsp/fft.ts`, `src/lib/dsp/metrics.ts`)
- **Hann Windowing:** `applyHannWindow` suppresses spectral leakage from non-integer cycle counts inside the $N = 4096$ block, dividing by `coherentGain` ($\approx 0.5$) and doubling positive-frequency bins ($1 \le k < N/2$) so a pure cosine of amplitude $A$ shows peak magnitude $A\text{ V}$ ($20\log_{10}(A)\text{ dBV}$).
- **Demodulated SNR:** Trims 6% from start and end to ignore filter boundary edges, then computes:
  $$\text{SNR}_{\text{demod}} = 10 \log_{10}\!\left(\frac{\sum m[n]^2}{\sum (\hat{m}[n] - m[n])^2}\right)$$
- **Nyquist Validator (`evaluateNyquist`):**
  - Flags **`ALIASING`** (red) if $f_s \le 2 f_c$ or $f_s \le 2(f_c + BW/2)$.
  - Flags **`LOW fs`** (amber) if $f_s < 4 f_c$.
  - Shows **`OK`** (green) when $f_s \ge 4 f_c$.

---

## 4. UI & Interactive Features

- **Dark-Mode-First Rendering:** `<html>` and `<body>` enforce `bg-[#06090f]` and `colorScheme: "dark"` so reloads and view switches never flash white.
- **HiDPI Canvas Plots with Min-Max Downsampling:** In `TimeDomainChart.tsx`, when the zoomed window contains more RF samples than horizontal pixels (`visibleSampleCount > 2 * plotW`), each pixel column renders `[minV, maxV]` so high-frequency carrier peaks are never lost to naive subsampling.
- **Web Audio Playback (`TheoryPanel.tsx`):** Safely normalizes the steady-state message or demodulated waveform to `0.22` peak amplitude with fade-in/fade-out ramps and plays it through the browser's `AudioContext` so users can *hear* noise or distortion differences directly.
- **CSV Export (`TheoryPanel.tsx`):** Downloads `time_s`, `message_V`, `modulated_V`, `noisy_modulated_V`, and `demodulated_V` for external verification in Python or MATLAB.

---

## 5. Viva Quick-Reference Q&A (50% Grade Weightage)

1. **Q: Why does DSB-FC with $\mu = 1.5$ drop in SNR with an Envelope Detector, whereas Coherent Demodulation still works?**  
   *A:* In DSB-FC, the envelope is $A_c(1 + \mu x_{\text{norm}}(t))$. When $\mu > 1$, $1 + \mu x_{\text{norm}}(t)$ becomes negative, causing a $180^\circ$ phase reversal in the carrier. A non-coherent rectifier (`|r(t)|`) only tracks the magnitude $|1 + \mu x_{\text{norm}}(t)|$, folding the negative peaks upward and creating distortion. Coherent demodulation multiplies by $\cos(\omega_c t)$, preserving the algebraic sign and recovering the waveform without folding distortion.
2. **Q: How did you implement SSB without using an ideal brick-wall bandpass filter?**  
   *A:* Using the **phase-shift (Hilbert transform) method**. An FFT converts $x_{\text{norm}}(t)$ to the frequency domain, doubles positive frequencies and zeros negative frequencies, and takes the IFFT to produce the analytic signal $x + j\hat{x}$. Combining $x\cos(\omega_c t) \mp \hat{x}\sin(\omega_c t)$ cancels either the lower or upper sideband mathematically.
3. **Q: Why does Wideband FM ($\beta = 5.0$) achieve higher demodulated SNR ($33.10\text{ dB}$) than Narrowband FM ($\beta = 0.5$, $24.70\text{ dB}$) at the same $25\text{ dB}$ channel SNR?**  
   *A:* In FM, signal power recovered at the discriminator output scales with $(\Delta f)^2 = (\beta f_m)^2$, while noise passed by the post-detection low-pass filter remains bounded by the message bandwidth $f_m$ (with parabolic noise PSD). Thus increasing $\beta$ trades wider RF spectrum (Carson's rule $2(\beta+1)f_m$) for higher output SNR above threshold.
4. **Q: Why did you use a forward-backward (`filtfilt`) Butterworth filter?**  
   *A:* A causal IIR filter introduces phase lag / group delay, shifting $\hat{m}(t)$ in time relative to $m(t)$ and corrupting sample-by-sample SNR. Forward-backward filtering cancels phase shift identically to zero while doubling filter steepness to 4th order ($-80\text{ dB/decade}$).
5. **Q: Why do you apply a Hann window before the FFT spectrum plot, and why divide by `coherentGain`?**  
   *A:* Finite-length blocks where $f_c$ or $f_m$ do not complete an exact integer number of cycles suffer spectral leakage with a rectangular window. A Hann window tapers block edges to zero, suppressing sidelobes; dividing by its coherent gain ($0.5$) ensures spectral peak amplitudes remain calibrated in Volts.
