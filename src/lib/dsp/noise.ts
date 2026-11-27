/**
 * Additive White Gaussian Noise (AWGN) channel generator.
 * Uses a fast deterministic PRNG (Mulberry32) + Box-Muller transform
 * so SNR comparisons remain consistent and reproducible across UI interactions.
 */

/**
 * Seeded Mulberry32 uniform PRNG returning values in (0, 1).
 */
function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Computes average signal power P = (1/N) * sum(x[n]^2).
 */
export function computeSignalPower(signal: Float64Array): number {
  const n = signal.length;
  if (n === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    sumSq += signal[i] * signal[i];
  }
  return sumSq / n;
}

/**
 * Adds AWGN to achieve the requested target channel SNR (in dB).
 *   noise_power = signal_power / 10^(targetSnrDb / 10)
 */
export function addAWGN(
  signal: Float64Array,
  targetSnrDb: number,
  enabled: boolean,
  seed = 252100084
): {
  noisySignal: Float64Array;
  measuredSnrDb: number;
} {
  const n = signal.length;
  if (!enabled) {
    return {
      noisySignal: new Float64Array(signal),
      measuredSnrDb: Infinity,
    };
  }

  const signalPower = computeSignalPower(signal);
  if (signalPower <= 1e-18) {
    return {
      noisySignal: new Float64Array(signal),
      measuredSnrDb: 0,
    };
  }

  const targetLinearSnr = Math.pow(10, targetSnrDb / 10);
  const targetNoisePower = signalPower / targetLinearSnr;
  const sigma = Math.sqrt(targetNoisePower);

  const rand = createRng(seed);
  const noisySignal = new Float64Array(n);
  let actualNoisePowerSum = 0;

  // Box-Muller transform generates pairs of independent standard normal variates
  for (let i = 0; i < n; i += 2) {
    const u1 = Math.max(1e-12, rand());
    const u2 = rand();
    const mag = sigma * Math.sqrt(-2 * Math.log(u1));
    const z0 = mag * Math.cos(2 * Math.PI * u2);
    const z1 = mag * Math.sin(2 * Math.PI * u2);

    noisySignal[i] = signal[i] + z0;
    actualNoisePowerSum += z0 * z0;

    if (i + 1 < n) {
      noisySignal[i + 1] = signal[i + 1] + z1;
      actualNoisePowerSum += z1 * z1;
    }
  }

  const actualNoisePower = actualNoisePowerSum / n;
  const measuredSnrDb =
    actualNoisePower > 1e-18
      ? 10 * Math.log10(signalPower / actualNoisePower)
      : 100;

  return { noisySignal, measuredSnrDb };
}
