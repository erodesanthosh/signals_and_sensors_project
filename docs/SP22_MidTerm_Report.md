# Mid-Term Project Report — Signal Processing Project (EE4999)

**Project Code:** SP22  
**Project Title:** Web/Android/iOS app for AM and FM modulation-demodulation  
**Project Type:** Individual  
**Student / Team ID:** `25f2100084`  
**Course:** Signal Processing Project (`EE4999`) — Term 3, 2026  
**Submission Milestone:** Mid-Term Report & Video Demo (Due: 28th November 2026)  
**Project Portal:** `https://signal-processing-project.web.app/`

---

## 1. Abstract

This report presents the mid-term design, implementation progress, and preliminary quantitative results for **Project SP22: Web/Android/iOS app for AM and FM modulation-demodulation**. The application is built as a responsive, dark-mode-first web workbench using **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, and **HTML5 Canvas**, ensuring seamless usability across desktop browsers as well as Android and iOS mobile viewports. All digital signal processing (DSP) algorithms—including baseband waveform synthesis, AM modulation (**DSB-FC**, **DSB-SC**, **SSB** via FFT-based Hilbert transform), **FM** modulation via discrete-time phase integration, Additive White Gaussian Noise (**AWGN**) channel simulation, **Envelope** and **Coherent** AM demodulators, **Quadrature FM** frequency discrimination, **Radix-2 FFT** spectral analysis, and parametric **Modulation Index Sweeps**—execute deterministically in real time on the client side without heavy backend dependencies. Preliminary verification across six standard presets demonstrates accurate recovery (correlation $r \ge 0.9998$ and demodulated SNR of $32.4\text{–}36.9\text{ dB}$ in linear/synchronous modes under $25\text{–}30\text{ dB}$ AWGN) as well as clear physical capture of AM over-modulation envelope distortion ($\mu = 1.5$, SNR dropping to $10.49\text{ dB}$) and Wideband FM noise-immunity gain over Narrowband FM.

---

## 2. Introduction

Analog modulation schemes—Amplitude Modulation (AM) and Frequency Modulation (FM)—form the foundation of radio communications, broadcasting, and telemetry. While textbook equations describe ideal continuous-time waveforms and spectra, students and engineers benefit significantly from an interactive discrete-time laboratory where modulation parameters, channel noise, and sampling rates can be varied continuously with immediate visual and quantitative feedback.

Project **SP22** addresses this need by implementing a unified, cross-device web application capable of simulating **AM (DSB-FC, DSB-SC, SSB)** and **FM** modulation-demodulation pipelines end-to-end in the browser. By combining a pure TypeScript DSP engine with high-clarity HTML5 Canvas oscilloscope, FFT spectrum, and parametric sweep plots, the tool lets users observe waveform envelopes, carrier/sideband spectra, Carson's rule bandwidth expansion, Nyquist oversampling conditions, and demodulated output Signal-to-Noise Ratio (SNR) in real time.

---

## 3. Problem Statement

Conventional classroom simulations of AM and FM typically rely on static scripts (e.g., offline MATLAB or Python plots) that are inconvenient to explore interactively on mobile devices (Android/iOS) or require specialized desktop installations. Furthermore, comparing multiple AM variants (Full Carrier, Suppressed Carrier, and Single Sideband) alongside Narrowband and Wideband FM under controlled AWGN channel conditions and varying modulation indices requires a unified framework that:
1. Guarantees **zero-phase distortion** in demodulation filters so recovered waveforms can be compared sample-for-sample against the original message signal for accurate SNR measurement.
2. Enforces **Nyquist and oversampling checks** ($f_s \ge 4 f_c$) to warn users before carrier or sideband aliasing invalidates results.
3. Runs responsively across **Web, Android, and iOS** viewports with instant visual updates.

---

## 4. Goals and Objectives

1. **Multi-Mode Modulation Engine:** Implement discrete-time modulators for **AM DSB-FC**, **AM DSB-SC**, **AM SSB (USB and LSB)** using an FFT-based Hilbert transform, and **FM** via discrete-time phase integration.
2. **Multi-Waveform Message & Carrier Synthesis:** Support **Sine**, **Multi-tone**, **Square**, and **Sawtooth** baseband signals ($f_m \in [100, 2000]\text{ Hz}$, configurable $A_m$) and carriers ($f_c \in [2, 20]\text{ kHz}$, configurable $A_c$, configurable $f_s$ from $32\text{ kHz}$ to $192\text{ kHz}$ with Nyquist warnings).
3. **Accurate Client-Side Demodulation:** Implement **Envelope Detection** and **Coherent Synchronous Demodulation** for AM, and a **Complex Baseband Quadrature Frequency Discriminator** for FM, each paired with zero-phase low-pass filtering and DC removal.
4. **Channel Noise & Quantitative Metrics:** Inject calibrated **AWGN** by target channel SNR (dB) and compute **Demodulated SNR (dB)**, **RMSE (V)**, **Pearson correlation ($r$)**, **Estimated Bandwidth** (sideband span and Carson's rule), and **Over-modulation detection** ($\mu > 1$).
5. **Interactive Visualization & Demo Readiness:** Provide a dark-mode-first responsive UI with a dual-pane **Time-Domain Oscilloscope**, **FFT Spectrum Analyzer** (dB/Linear), **Modulation Index Sweep vs. SNR & Bandwidth** chart, **6 one-click presets**, **Web Audio playback**, and **CSV export**.

---

## 5. Approach and Methodology Planned

The software architecture separates pure DSP mathematics (`src/lib/dsp/`) from the responsive React/Next.js presentation layer (`src/components/`):

1. **Signal Generation (`modulator.ts`):**
   - Synthesize $N = 4096$ discrete-time samples at sampling rate $f_s$ (default $96\text{ kHz}$, yielding $42.67\text{ ms}$ duration and $23.4\text{ Hz}$ FFT resolution).
   - For Square and Sawtooth waveforms, apply band-limited Fourier synthesis capped safely below Nyquist and $0.45 f_c$ to prevent harmonic aliasing.
   - Normalize message $x_{\text{norm}}[n] \in [-1, 1]$ and scale by $A_m$ to obtain $m[n]$.
2. **Modulation (`modulator.ts`, `fft.ts`):**
   - **DSB-FC:** $s[n] = A_c (1 + \mu \, x_{\text{norm}}[n]) \cos(2\pi f_c t[n])$
   - **DSB-SC:** $s[n] = A_c \mu \, x_{\text{norm}}[n] \cos(2\pi f_c t[n])$
   - **SSB (USB/LSB):** Compute discrete Hilbert transform $\hat{x}[n]$ via forward Radix-2 FFT $\rightarrow$ analytic frequency mask $\rightarrow$ IFFT, then form $s[n] = A_c \mu \left(x_{\text{norm}}[n]\cos(\omega_c t) \mp \hat{x}[n]\sin(\omega_c t)\right)$ (`-` for USB, `+` for LSB).
   - **FM:** Trapezoidal cumulative integration of $x_{\text{norm}}[n]$ scaled by $2\pi \Delta f$ ($\Delta f = \beta f_m$): $s[n] = A_c \cos\left(2\pi f_c t[n] + \phi_{\text{dev}}[n]\right)$.
3. **AWGN Channel (`noise.ts`):**
   - Compute average modulated signal power $P_s = \frac{1}{N}\sum s[n]^2$, derive noise variance $\sigma^2 = P_s / 10^{\text{SNR}_{\text{dB}}/10}$, and add deterministic Box-Muller Gaussian noise.
4. **Demodulation (`demodulator.ts`, `filters.ts`):**
   - **AM Envelope Detector:** Full-wave rectification $|r[n]|$, zero-phase 4th-order Butterworth low-pass filter (`filtfilt` forward-backward biquad), $\pi/2$ envelope restoration factor, DC removal, and amplitude restoration.
   - **AM Coherent Detector:** Multiply $r[n]$ by $2\cos(2\pi f_c t[n])$, zero-phase LPF, DC removal, and scaling by $A_m / (A_c \mu)$.
   - **FM Quadrature Discriminator:** Mix $r[n]$ with $2\cos(\omega_c t)$ and $-2\sin(\omega_c t)$ to obtain baseband $(I, Q)$, pass through a Carson-bandwidth IF zero-phase LPF, compute symmetric central conjugate phase differences $\Delta\phi[n]$, scale by $f_s/(2\pi)$, apply post-detection LPF, remove DC, and scale by $A_m / \Delta f$.
5. **Spectral & Metric Evaluation (`fft.ts`, `metrics.ts`):**
   - Apply a Hann window (with coherent gain compensation) and Radix-2 Cooley-Tukey FFT for single-sided spectra in dB and linear Volts.
   - Trim 6% edge samples before computing steady-state Demodulated SNR, RMSE, and correlation.
   - Run a 14/15-point parametric sweep across $\mu \in [0.1, 2.0]$ or $\beta \in [0.2, 10.0]$ to chart the SNR vs. Bandwidth trade-off.

---

## 6. Work Completed So Far & Preliminary Results

### 6.1 Implementation Progress
By the mid-term checkpoint, the core end-to-end application and DSP engine are **implemented, compiled, linted, and verified**:
- **Framework & Responsive UI:** Next.js 16.4.6 (App Router), TypeScript, Tailwind CSS v4, dark-mode-first layout (`#06090f`) with collapsible mobile controls for desktop/Android/iOS screens.
- **Complete DSP Modules (`src/lib/dsp/`):** `types.ts`, `fft.ts`, `filters.ts`, `noise.ts`, `modulator.ts`, `demodulator.ts`, `metrics.ts`, and `engine.ts`.
- **Interactive Visualizations (`src/components/charts/`):**
  - Dual-pane **Time-Domain Oscilloscope** with zoomable time window (`1–42 ms`), trace toggles, and hover voltage readout.
  - **FFT Spectrum Analyzer** with `dB`/`Linear` scale, frequency span presets (`Around fc`, `0–5 kHz`, `Full Nyquist`), and automatic `fc`, `USB`, and `LSB` annotations.
  - **Modulation Index Sweep** chart with clickable operating points and DSB-FC over-modulation zone highlight.
- **Demo & Export Utilities (`TheoryPanel.tsx`):** Dynamic mathematical equation display, Web Audio API playback (`Play Message` / `Play Demodulated`), and CSV sample export.

### 6.2 Preliminary Quantitative Results
Verified using `runDSPPipeline` at $N = 4096$, $f_s = 96\text{ kHz}$, $A_m = 1.0\text{ V}$, $A_c = 1.0\text{ V}$:

| Preset / Test Case | Mode & Demodulator | Channel AWGN | Est. Bandwidth | Demodulated SNR | Correlation ($r$) |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **Under-modulated AM ($\mu=0.5$)** | DSB-FC · Envelope ($f_m=500, f_c=10\text{k}$) | $30\text{ dB}$ | $1000\text{ Hz}$ | **$32.41\text{ dB}$** | $0.9998$ |
| **Over-modulated AM ($\mu=1.5$)** | DSB-FC · Envelope ($f_m=500, f_c=10\text{k}$) | $30\text{ dB}$ | $1000\text{ Hz}$ | **$10.49\text{ dB}$** | $0.9689$ |
| **DSB-SC Coherent (Multi-tone)** | DSB-SC · Coherent ($f_m=400, f_c=10\text{k}$) | $25\text{ dB}$ | $1600\text{ Hz}$ | **$36.85\text{ dB}$** | $0.9999$ |
| **SSB-USB (Hilbert)** | SSB-USB · Coherent ($f_m=600, f_c=10\text{k}$) | $25\text{ dB}$ | $600\text{ Hz}$ | **$35.62\text{ dB}$** | $0.9999$ |
| **Narrowband FM ($\beta=0.5$)** | FM · Quadrature ($f_m=500, f_c=12\text{k}$) | $25\text{ dB}$ | $1500\text{ Hz}$ | **$24.70\text{ dB}$** | $0.9984$ |
| **Wideband FM ($\beta=5.0$)** | FM · Quadrature ($f_m=500, f_c=12\text{k}$) | $25\text{ dB}$ | $6000\text{ Hz}$ | **$33.10\text{ dB}$** | $0.9999$ |

**Key Observations:**
1. **AM Over-Modulation:** Increasing $\mu$ from $0.5$ to $1.5$ in DSB-FC envelope detection drops output SNR from **$32.41\text{ dB}$** to **$10.49\text{ dB}$** due to envelope folding at negative carrier phase reversals.
2. **SSB Bandwidth Efficiency:** SSB-USB achieves **$35.62\text{ dB}$** output SNR using only **$600\text{ Hz}$** bandwidth (50% of DSB bandwidth).
3. **FM Noise-Immunity Gain:** Under identical $25\text{ dB}$ AWGN, Wideband FM ($\beta = 5.0$) improves demodulated SNR by **$+8.40\text{ dB}$** over Narrowband FM ($\beta = 0.5$) at the cost of Carson's rule bandwidth expansion from $1.5\text{ kHz}$ to $6.0\text{ kHz}$.

---

## 7. Challenges Faced and Solutions

1. **Filter Group-Delay Phase Mismatch Skewing SNR:**
   - *Challenge:* A standard causal IIR Butterworth low-pass filter introduces sample delay between $m(t)$ and $\hat{m}(t)$, artificially lowering sample-by-sample SNR even when waveform shape is preserved.
   - *Solution:* Implemented a forward-backward zero-phase 4th-order Butterworth filter (`zeroPhaseLowPassFilter` in `src/lib/dsp/filters.ts`) with initial-state pre-seeding, eliminating phase delay completely.
2. **Passband Amplitude Droop in Narrow LPF Cutoffs:**
   - *Challenge:* Setting the demodulator LPF cutoff too close to $f_m$ (e.g., $2.2 f_m$) caused ~4% passband attenuation, capping noiseless SNR near $27\text{ dB}$.
   - *Solution:* Widened `getMessageLowPassCutoff` to $\max(f_m \cdot (B_{\text{factor}} + 3.5), \, 4.5 f_m)$ capped at $0.42 f_c$, raising noiseless sine SNR above $37\text{ dB}$ while still attenuating $f_c$ and $2 f_c$ carrier ripple cleanly.
3. **Half-Sample Delay in Discrete FM Differentiation:**
   - *Challenge:* Standard backward phase difference $\arg(b[n]b^*[n-1])$ evaluates frequency at $n - 0.5$, creating a phase offset on high-frequency FM signals.
   - *Solution:* Implemented a symmetric central phase-difference discriminator averaging forward and backward conjugate angles (`0.5 * (dPhiFwd + dPhiBwd)`), achieving $r = 0.9999\text{–}1.0000$ alignment.
4. **Harmonic Aliasing on Non-Sinusoidal Signals:**
   - *Challenge:* Discontinuous square/sawtooth waves generate infinite harmonics that alias in FM and Hilbert SSB transforms.
   - *Solution:* Replaced naive discontinuous waveforms with band-limited Fourier series synthesis capped strictly below Nyquist and $0.45 f_c$.

---

## 8. Remaining Work and Timeline for Completion

| Phase | Target Date | Planned Tasks |
| :--- | :---: | :--- |
| **Mid-Term Submission** | **28 Nov 2026** | Submit Mid-Term Report + 3–5 min Video Demo on portal (`Anyone with the link`). |
| **Cross-Device & PWA Polish** | **05 Dec 2026** | Test touch responsiveness on Android/iOS browsers; add PWA manifest/icon metadata for mobile installability and refine mobile canvas touch scrubbing. |
| **Extended DSP Experiments** | **14 Dec 2026** | Add optional pre-emphasis / de-emphasis filter toggle for FM and side-by-side preset comparison snapshot table; run automated unit tests on `src/lib/dsp/`. |
| **Final Report & Code Packaging** | **25 Dec 2026** | Finalize comprehensive 11-section project report, capture high-resolution screenshots of all modes, and package final ZIP + Drive links. |
| **Presentation & Viva Prep** | **26 Dec – 01 Jan** | Prepare slide deck and viva defense covering DSP derivations, implementation trade-offs, and live demonstration. |

---

## 9. Individual Contribution Note

As specified in the Course Topic List, **SP22** is an **Individual** project (`Team ID: 25f2100084`). All DSP module design, TypeScript/Next.js frontend implementation, chart visualizations, verification testing, documentation, and video demonstration are carried out individually by student `25f2100084`.

---

## 10. Annexure (For Submission Portal)

- **Google Drive Shared Folder Link (Report + Video Demo + Code ZIP):** `[Insert your Google Drive folder link here — ensure sharing is set to "Anyone with the link can view"]`
- **Course Instructors Contact:** Vishal (`vishal@study.iitm.ac.in`), Nithin (`nithinb@study.iitm.ac.in`)
