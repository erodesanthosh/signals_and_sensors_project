# Video Demo Spoken Script (3–5 Minutes) — Project SP22

**Project:** SP22 — Web/Android/iOS app for AM and FM modulation-demodulation  
**Student / Team ID:** `25f2100084`  
**Target Duration:** ~4 minutes 15 seconds (comfortably inside the 3–5 minute requirement)  
**Recording Setup Tip:** Open `http://localhost:3000` (via `npm run dev`) at `1920×1080` or `1280×720` in full-screen browser, start on **All Plots** view with **Preset 1 (`Under-modulated AM (m=0.5)`)** selected.

---

## [0:00 – 0:35] Introduction & Project Overview

> **[SCREEN ACTION]:** Show the full application header (`SP22`, project title, `Team ID: 25f2100084`) and slowly hover over the left Control Panel and right Metrics & Charts.

**SPEAK:**
"Hello everyone. I am student `25f2100084`, and today I am presenting the mid-term demo for Signal Processing Project **SP22: Web/Android/iOS app for AM and FM modulation-demodulation**.

My goal for this project is to build a responsive, dark-mode-first DSP workbench in Next.js, TypeScript, and Tailwind CSS that works smoothly across desktop web browsers as well as Android and iOS viewports. All signal generation, modulation, AWGN channel simulation, demodulation, and FFT spectral analysis run live in real time on the client side using discrete-time TypeScript DSP modules."

---

## [0:35 – 1:15] Signal Controls, Nyquist Validation & AM DSB-FC (Under vs. Over-Modulation)

> **[SCREEN ACTION]:** Point out the Message Signal controls (`Sine`, `fm = 500 Hz`, `Am = 1.0 V`), Carrier & Sampling (`fc = 10,000 Hz`, `fs = 96 kHz` with green `9.6× fc` badge), and click **`Under-modulated AM (m=0.5)`**. Hover briefly over the Time-Domain Oscilloscope and FFT Spectrum.

**SPEAK:**
"On the left control panel, users can configure the message waveform—Sine, Multi-tone, Square, or Sawtooth—along with message frequency, amplitude, carrier frequency, and sampling rate. Notice the Nyquist monitor here: at a `10 kHz` carrier and `96 kHz` sampling rate, we maintain `9.6×` oversampling. If I were to drop `fs` too low, it immediately flags low oversampling or Nyquist aliasing.

Right now, we have the **Under-modulated AM DSB-FC** preset loaded with modulation index `μ = 0.5` and `30 dB` AWGN channel noise. In the top oscilloscope pane, the cyan original message and emerald demodulated output overlap cleanly, achieving a demodulated SNR of **`32.41 dB`** and correlation **`0.9998`**. In the lower RF pane, we see the smooth AM envelope, and in the FFT spectrum below, we clearly see the carrier peak at `10 kHz` flanked by the lower and upper sidebands at `9.5` and `10.5 kHz`."

> **[SCREEN ACTION]:** Click the **`Over-modulated AM (m=1.5)`** preset. Point to the red `OVER-MOD (m > 1)` badge, the folded envelope in the oscilloscope, and the SNR drop.

**SPEAK:**
"Now, if I switch to **Over-modulated AM (`m = 1.5`)**, the interface flags an over-modulation warning. Because the envelope detector tracks magnitude via full-wave rectification and zero-phase low-pass filtering, negative carrier phase reversals fold upward—causing visible distortion in the emerald demodulated curve and dropping the demodulated SNR sharply from `32.4 dB` down to **`10.49 dB`**. If I switch the AM demodulator button from `Envelope Det.` to `Coherent Sync.`, synchronous mixing preserves the phase sign and immediately restores clean recovery."

---

## [1:15 – 2:10] AM DSB-SC & SSB via FFT Hilbert Transform

> **[SCREEN ACTION]:** Click **`DSB-SC Coherent`**, point to the Multi-tone spectrum (carrier suppressed at `10 kHz`, two sideband pairs). Then click **`SSB-USB (Hilbert)`**, and briefly toggle **`LSB (fc - fm)`** and back to **`USB (fc + fm)`** while looking at the FFT Spectrum.

**SPEAK:**
"Next, let's look at **AM DSB-SC** with a two-tone message signal. In the FFT spectrum, the `10 kHz` carrier is completely suppressed, leaving only the upper and lower sideband pairs, while coherent synchronous demodulation recovers the multi-tone message at **`36.85 dB`** SNR.

Moving to **Single Sideband (SSB)**, our engine computes a discrete **Hilbert transform** using an in-place Radix-2 FFT analytic signal method to isolate either the Upper Sideband or Lower Sideband. Right now with **USB** selected, only the `10.6 kHz` upper sideband appears above `fc`, cutting our required transmission bandwidth in half to **`600 Hz`** while achieving **`35.62 dB`** demodulated SNR. Switching to **LSB** cleanly flips the sideband below `fc` to `9.4 kHz`."

---

## [2:10 – 3:10] FM Modulation: Narrowband vs. Wideband & Index Sweep

> **[SCREEN ACTION]:** Click **`Narrowband FM (β=0.5)`**. Point out `Δf = 250 Hz`, `Carson's Rule BW = 1.50 kHz`, and `Demod SNR = 24.70 dB`. Then click **`Wideband FM (β=5.0)`** and scroll to show the **FFT Spectrum** (Bessel sidebands) and the **Modulation Index Sweep** chart.

**SPEAK:**
"Now let's switch to **Frequency Modulation**, implemented via discrete-time trapezoidal phase integration and demodulated using a complex baseband I/Q quadrature frequency discriminator with symmetric phase differencing.

With **Narrowband FM (`β = 0.5`)** at `25 dB` channel AWGN, the frequency deviation is `250 Hz`, Carson's rule bandwidth is `1.50 kHz`, and the demodulated SNR is **`24.70 dB`**.

When I switch to **Wideband FM (`β = 5.0`)**, peak deviation increases to `2.5 kHz`, Carson's bandwidth expands to `6.00 kHz` with rich Bessel sidebands visible in the FFT plot, and our demodulated SNR improves by over `8 dB` up to **`33.10 dB`**—clearly demonstrating FM's bandwidth-for-noise-immunity trade-off.

Looking at the **Modulation Index Sweep** chart at the bottom, the green curve plots this exact SNR gain across `β` from `0.2` to `10.0` alongside the dashed amber Carson bandwidth curve, and clicking any point on the curve updates the simulation live."

---

## [3:10 – 4:05] Channel Noise Stress Test, Audio Preview, Export & Mobile Responsiveness

> **[SCREEN ACTION]:** Drag the **Target Channel SNR** slider down from `25 dB` to `10 dB` and back to `25 dB`, then point to the **Active DSP Mathematical Pipeline** card (`Play Message`, `Play Demodulated`, `Export CSV`). Optionally resize the browser window briefly (or open DevTools responsive mobile view) to show the Android/iOS responsive layout.

**SPEAK:**
"Users can also stress-test demodulation under noisy channels by varying the AWGN SNR slider down to `10 dB` or toggling ideal noiseless mode. At the bottom, the DSP pipeline panel displays the exact substituted modulator and demodulator equations, allows Web Audio playback of both the original and demodulated signals, and lets users export the waveforms to CSV for external analysis.

Finally, the entire layout adapts cleanly to mobile screen widths for Android and iOS use with a collapsible control panel."

---

## [4:05 – 4:25] Remaining Work & Closing

> **[SCREEN ACTION]:** Return to desktop full view showing the clean SP22 dashboard.

**SPEAK:**
"So far, all core AM and FM modulation-demodulation engines, FFT spectrum analysis, zero-phase Butterworth filtering, SNR metrics, and interactive charts are complete and verified. For the remaining timeline before the final submission on December 25th, I will add real WAV/audio file modulation, FM pre-emphasis/de-emphasis with a PLL demodulator benchmark, installable Android and iOS PWA support, and automated DSP unit tests. Thank you!"
