# Mid-Term Project Report — Signal Processing Project (EE4999)

**Project Code:** SP22  
**Project Title:** Web/Android/iOS app for AM and FM modulation-demodulation  
**Project Type:** Individual  
**Student / Team ID:** `25f2100084`  
**Course:** Signal Processing Project (`EE4999`) — Term 3, 2026  
**Milestone:** Mid-Term Submission (Due: 28th November 2026)  
**Portal:** `https://signal-processing-project.web.app/`

---

## 1. Executive Summary

This mid-term report documents the problem statement, objectives, DSP methodology, completed implementation, preliminary quantitative results, and remaining Phase-2 roadmap for **Project SP22: Web/Android/iOS app for AM and FM modulation-demodulation**.

As of the mid-term checkpoint, a fully functional v1.0 client-side DSP workbench has been built using **Next.js (App Router)**, **TypeScript**, **Tailwind CSS**, and **HTML5 Canvas**. All core AM variants (**DSB-FC**, **DSB-SC**, **SSB** via FFT-based Hilbert transform) and **FM** (discrete-time phase integration) modulation, **AWGN** channel simulation, **Envelope / Coherent / Quadrature FM** demodulation, **Radix-2 FFT** spectral analysis, **Modulation Index Sweeps**, **Web Audio playback**, and **CSV export** are complete and verified. Quantitative evaluation across six presets confirms high-fidelity recovery ($r \ge 0.9998$, demodulated SNR $32.4\text{–}36.9\text{ dB}$ under $25\text{–}30\text{ dB}$ AWGN) alongside accurate demonstration of AM over-modulation distortion ($\mu = 1.5$, SNR $= 10.49\text{ dB}$) and Wideband FM noise-immunity gain ($+8.40\text{ dB}$ over Narrowband FM).

---

## 2. Problem Statement

Traditional classroom demonstrations of analog modulation rely on static textbook plots or offline desktop scripts (MATLAB/Python) that cannot be easily accessed or interacted with on mobile browsers (Android/iOS) and rarely unify AM variants and FM in one real-time simulator. Building an accurate, browser-based discrete-time simulator presents four key signal processing challenges:

1. **Zero-Phase Demodulation Filtering:** Causal IIR low-pass filters introduce group-delay lag between the original message $m(t)$ and recovered output $\hat{m}(t)$, corrupting sample-by-sample SNR evaluation.
2. **Accurate Single Sideband (SSB) Isolation:** Isolating USB or LSB cleanly in discrete time without sharp brick-wall analog filters requires an exact discrete Hilbert transform.
3. **Aliasing & Oversampling Control:** High carrier frequencies ($f_c$ up to $20\text{ kHz}$) and wide FM deviations require sampling rates $f_s \ge 4 f_c$ and active Nyquist checks to prevent spectral folding.
4. **Cross-Device Responsiveness:** Dense passband RF waveforms and FFT spectra must render smoothly on desktop, Android, and iOS viewports without UI lag or white flashes.

---

## 3. Objectives

1. **Discrete-Time Signal & Carrier Synthesis:** Generate Sine, Multi-tone, Square, and Sawtooth baseband waveforms ($f_m \in [100, 2000]\text{ Hz}$, configurable $A_m$) and carriers ($f_c \in [2, 20]\text{ kHz}$, configurable $A_c$, configurable $f_s \in [32, 192]\text{ kHz}$) with real-time Nyquist validation.
2. **Complete AM & FM Modulators:** Implement **AM DSB-FC**, **AM DSB-SC**, **AM SSB (USB and LSB)** via FFT Hilbert transform, and **FM** via trapezoidal phase integration, with interactive modulation index controls ($\mu \in [0, 2.0]$ and $\beta \in [0.1, 10.0]$).
3. **Calibrated Channel & Zero-Phase Demodulators:** Simulate calibrated **AWGN** by target channel SNR (dB), and implement **Envelope Detection**, **Coherent Synchronous Demodulation**, and a **Complex Baseband Quadrature FM Discriminator** using zero-phase Butterworth filtering.
4. **Interactive Visualizations & Quantitative Metrics:** Compute and display Demodulated SNR (dB), RMSE, correlation ($r$), occupied bandwidth (AM sideband span and FM Carson's rule), Time-Domain Oscilloscope plots, FFT Magnitude Spectra, and Modulation Index Sweeps.
5. **Cross-Platform Web/Mobile Usability (Phase 1 & Phase 2):** Deliver a clean dark-mode-first responsive web workbench at mid-term, then extend it for Phase 2 with real audio file input, FM pre-emphasis/de-emphasis & PLL demodulation comparison, and installable Android/iOS PWA support.

---

## 4. Methodology

The application separates deterministic TypeScript DSP modules (`src/lib/dsp/`) from the responsive React/Next.js interface (`src/components/`). Each simulation processes $N = 4096$ discrete samples (default $f_s = 96\text{ kHz}$, giving a $42.67\text{ ms}$ window and $23.4\text{ Hz}$ FFT bin resolution):

1. **Baseband Message Synthesis (`modulator.ts`):**
   - Synthesizes Sine, two-tone Multi-tone ($0.65\sin(2\pi f_m t) + 0.35\sin(4\pi f_m t)$), and band-limited Fourier-series Square/Sawtooth waves capped below Nyquist and $0.45 f_c$ to avoid harmonic aliasing. Normalizes peak amplitude to $x_{\text{norm}}[n] \in [-1, 1]$ and scales by $A_m$.
2. **Modulation (`modulator.ts`, `fft.ts`):**
   - **AM DSB-FC:** $s[n] = A_c (1 + \mu \, x_{\text{norm}}[n]) \cos(2\pi f_c t[n])$
   - **AM DSB-SC:** $s[n] = A_c \mu \, x_{\text{norm}}[n] \cos(2\pi f_c t[n])$
   - **AM SSB:** Computes the discrete Hilbert transform $\hat{x}[n] = \text{Im}\{\text{IFFT}(H[k] X[k])\}$ using an analytic frequency mask ($2\times$ positive bins, $0$ for negative bins), then forms $s[n] = A_c \mu \left(x_{\text{norm}}[n]\cos(\omega_c t) \mp \hat{x}[n]\sin(\omega_c t)\right)$ (`-` for USB, `+` for LSB).
   - **FM:** Computes peak frequency deviation $\Delta f = \beta \cdot f_m$ and performs trapezoidal cumulative phase integration: $\phi_{\text{dev}}[n] = \phi_{\text{dev}}[n-1] + \frac{2\pi\Delta f}{f_s}\frac{x_{\text{norm}}[n] + x_{\text{norm}}[n-1]}{2}$, giving $s[n] = A_c \cos(2\pi f_c t[n] + \phi_{\text{dev}}[n])$.
3. **AWGN Channel (`noise.ts`):**
   - Computes signal power $P_s = \frac{1}{N}\sum s[n]^2$, sets noise variance $\sigma^2 = P_s / 10^{\text{SNR}_{\text{dB}}/10}$, and adds seeded Box-Muller Gaussian noise.
4. **Zero-Phase Demodulation (`demodulator.ts`, `filters.ts`):**
   - Uses a bilinear 2nd-order Butterworth biquad applied forward and backward (`filtfilt`), yielding 4th-order ($-80\text{ dB/decade}$) attenuation with **zero phase delay**.
   - **AM Envelope Detector:** Full-wave rectification $|r[n]| \rightarrow$ zero-phase LPF $\rightarrow \pi/2$ scaling $\rightarrow$ DC removal $\rightarrow$ voltage scaling.
   - **AM Coherent Detector:** Local oscillator mixing $2 r[n]\cos(2\pi f_c t[n]) \rightarrow$ zero-phase LPF $\rightarrow$ DC removal $\rightarrow$ scaling by $A_m / (A_c \mu)$.
   - **FM Quadrature Discriminator:** Complex baseband downconversion to $(I, Q) \rightarrow$ Carson-bandwidth IF LPF $\rightarrow$ symmetric central conjugate phase-difference $\Delta\phi[n] \rightarrow$ frequency scaling $f_s / (2\pi) \rightarrow$ post-detection LPF $\rightarrow$ DC removal $\rightarrow$ scaling by $A_m / \Delta f$.
5. **Spectrum & Performance Metrics (`fft.ts`, `metrics.ts`):**
   - Computes Hann-windowed single-sided FFT spectra (calibrated via coherent gain), trims 6% filter boundaries before computing steady-state Demodulated SNR, RMSE, and correlation, and sweeps modulation index across 14–15 operating points.

---

## 5. Implementation Completed Till Now & Early Results

### 5.1 Completed Modules (v1.0 Mid-Term Release)
Every module exposed in the current application is **complete and end-to-end functional** (no half-implemented controls or placeholder views):

| Component / Module | Implemented Capabilities | Status |
| :--- | :--- | :---: |
| **DSP Core (`src/lib/dsp/`)** | Radix-2 FFT/IFFT, Hilbert Transform, Zero-Phase Butterworth LPF, Box-Muller AWGN, AM (DSB-FC, DSB-SC, SSB) & FM Modulators/Demodulators, SNR/BW/Nyquist Metrics, Index Sweep | **Complete** |
| **Interactive Controls** | Mode & demodulator selectors, Waveform selector, synchronized sliders + numeric inputs for $f_m, A_m, f_c, A_c, f_s, \mu, \beta$, AWGN toggle & SNR slider, Nyquist/Over-modulation alerts, 6 demo presets | **Complete** |
| **Canvas Visualizations** | Dual-pane Time-Domain Oscilloscope (zoomable window, hover voltage crosshair), FFT Spectrum Analyzer (dB/Linear, span presets, `fc`/`USB`/`LSB` markers), clickable Modulation Index Sweep chart | **Complete** |
| **UI, Audio & Export** | Dark-mode-first responsive layout (Desktop/Android/iOS viewports), KPI metrics bar, live substituted DSP equations, Web Audio playback (`Play Message` / `Play Demodulated`), CSV export | **Complete** |

### 5.2 Preliminary Quantitative Results
Measured from the live DSP engine (`N = 4096`, `fs = 96 kHz`, `Am = 1.0 V`, `Ac = 1.0 V`):

| Preset / Scenario | Configuration | AWGN SNR | Est. Bandwidth | Demodulated SNR | Correlation ($r$) |
| :--- | :--- | :---: | :---: | :---: | :---: |
| **Under-modulated AM ($\mu=0.5$)** | DSB-FC · Envelope ($f_m=500\text{ Hz}, f_c=10\text{ kHz}$) | $30\text{ dB}$ | $1000\text{ Hz}$ | **$32.41\text{ dB}$** | $0.9998$ |
| **Over-modulated AM ($\mu=1.5$)** | DSB-FC · Envelope ($f_m=500\text{ Hz}, f_c=10\text{ kHz}$) | $30\text{ dB}$ | $1000\text{ Hz}$ | **$10.49\text{ dB}$** | $0.9689$ |
| **DSB-SC Coherent (Multi-tone)** | DSB-SC · Coherent ($f_m=400\text{ Hz}, f_c=10\text{ kHz}$) | $25\text{ dB}$ | $1600\text{ Hz}$ | **$36.85\text{ dB}$** | $0.9999$ |
| **SSB-USB (Hilbert)** | SSB-USB · Coherent ($f_m=600\text{ Hz}, f_c=10\text{ kHz}$) | $25\text{ dB}$ | $600\text{ Hz}$ | **$35.62\text{ dB}$** | $0.9999$ |
| **Narrowband FM ($\beta=0.5$)** | FM · Quadrature ($f_m=500\text{ Hz}, f_c=12\text{ kHz}$) | $25\text{ dB}$ | $1500\text{ Hz}$ | **$24.70\text{ dB}$** | $0.9984$ |
| **Wideband FM ($\beta=5.0$)** | FM · Quadrature ($f_m=500\text{ Hz}, f_c=12\text{ kHz}$) | $25\text{ dB}$ | $6000\text{ Hz}$ | **$33.10\text{ dB}$** | $0.9999$ |

### 5.3 Challenges Addressed During Phase 1
- **Filter Group-Delay Lag:** Resolved by implementing forward-backward zero-phase filtering (`filtfilt`) with pre-seeded states, aligning $\hat{m}(t)$ with $m(t)$ for true SNR measurement.
- **Passband Droop at $f_m$:** Widened message LPF cutoffs to $\max(f_m(B_{\text{factor}} + 3.5), 4.5 f_m)$ capped at $0.42 f_c$, raising noiseless sine SNR from $\sim 27\text{ dB}$ to $> 37\text{ dB}$.
- **Half-Sample Shift in FM Differentiation:** Replaced one-sided backward phase differencing with symmetric central conjugate phase differencing, yielding $r \ge 0.9999$ in Wideband FM.

---

## 6. Plan for Remaining Work (Phase 2 — Toward Final Submission)

With the core DSP workbench complete at mid-term, Phase 2 (November 29 – December 25, 2026) focuses on four enhancements to elevate the final deliverable:

1. **Real Audio File & Microphone Message Input:**
   - Enable uploading `.wav`/`.mp3` speech or music clips (or short browser microphone captures), resampling them cleanly to the simulation rate so users can modulate, transmit over AWGN, and hear real demodulated audio alongside synthetic test waveforms.
2. **FM Pre-Emphasis / De-Emphasis & PLL Demodulator Comparison:**
   - Implement standard $50\text{ }\mu\text{s} / 75\text{ }\mu\text{s}$ FM pre-emphasis/de-emphasis IIR filters and add a **Phase-Locked Loop (PLL)** FM demodulator option to benchmark threshold-extension performance against the Quadrature Frequency Discriminator at low channel SNR ($< 10\text{ dB}$).
3. **Android / iOS Installable PWA & Mobile Touch Refinements:**
   - Add a Progressive Web App (PWA) manifest, app icons, offline service worker caching, and touch-friendly pinch/drag inspection on Canvas plots for native-like usage on Android and iOS devices.
4. **Automated DSP Unit Tests, Side-by-Side Comparison & Final Documentation:**
   - Build a comparative benchmark panel (AM vs. SSB vs. FM under identical AWGN), add automated unit tests across `src/lib/dsp/`, and compile the full 11-section Final Report, Final Video Demo, and Google Drive Code ZIP.

### Project Timeline

| Milestone | Target Date | Deliverable / Tasks |
| :--- | :---: | :--- |
| **Mid-Term Submission** | **28 Nov 2026** | Submit Mid-Term Report PDF & 3–5 min Video Demo on portal (`Anyone with the link`). |
| **PWA & Mobile Touch UX** | **05 Dec 2026** | Add PWA manifest/offline cache and test touch gestures on Android & iOS browsers. |
| **Real Audio + FM PLL/Emphasis** | **14 Dec 2026** | Implement `.wav` audio upload modulation, $50/75\text{ }\mu\text{s}$ pre/de-emphasis, and PLL FM mode. |
| **Testing & Comparison Table** | **19 Dec 2026** | Add automated DSP verification tests and AM-vs-FM side-by-side benchmark table. |
| **Final Submission** | **25 Dec 2026** | Submit Final 11-section Report, Final Video Demo, and Source Code ZIP via Google Drive. |
| **Presentation & Viva** | **26 Dec – 01 Jan** | Present live project walkthrough and defend DSP derivations in final viva. |

---

## 7. Conclusion & Mid-Term Submission Notes

Project **SP22** has successfully completed all Phase-1 DSP and visualization objectives ahead of the mid-term checkpoint, delivering a responsive, zero-dependency AM and FM modulation-demodulation workbench with verified quantitative accuracy. **SP22** is an **Individual** project completed solely by student `25f2100084`.

**Mid-Term Portal Checklist (`https://signal-processing-project.web.app/`):**
- **Mid-Term Report (PDF):** Included in shared Google Drive folder (this document).
- **Video Demo (3–5 minutes):** Included in shared Google Drive folder demonstrating the working app, implemented features, and live outputs.
- **Google Drive Sharing:** Set folder permission to **"Anyone with the link can view"**. *(Note: Source code ZIP is deferred to the Final Submission on 25th December 2026 per course instructions.)*
- **Course Contacts:** Vishal (`vishal@study.iitm.ac.in`), Nithin (`nithinb@study.iitm.ac.in`).
