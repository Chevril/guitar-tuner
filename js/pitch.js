// Pitch detection using the McLeod Pitch Method (normalised square difference).
// Works on a Float32Array of audio samples. Returns { freq, clarity } or null.

export function detectPitch(input, inputRate, opts = {}) {
  // Optional decimation (e.g. 2 for bass) makes low notes much cheaper to analyse.
  const factor = opts.downsample ?? 1;
  const buf = factor > 1 ? decimate(input, factor) : input;
  const sampleRate = inputRate / factor;
  const minFreq = opts.minFreq ?? 30;
  const maxFreq = opts.maxFreq ?? 1200;
  const minRms = opts.minRms ?? 0.01;
  const minClarity = opts.minClarity ?? 0.8;
  const k = opts.peakThreshold ?? 0.9;

  const n = buf.length;
  let sumSq = 0;
  for (let i = 0; i < n; i++) sumSq += buf[i] * buf[i];
  const rms = Math.sqrt(sumSq / n);
  if (rms < minRms) return null;

  const maxLag = Math.min(Math.floor(sampleRate / minFreq), Math.floor(n / 2));
  const minLag = Math.max(2, Math.floor(sampleRate / maxFreq));
  const w = n - maxLag; // fixed window so every lag uses the same number of terms
  const nsdf = new Float32Array(maxLag + 1);

  for (let tau = 0; tau <= maxLag; tau++) {
    let acf = 0, m = 0;
    for (let i = 0; i < w; i++) {
      const a = buf[i], b = buf[i + tau];
      acf += a * b;
      m += a * a + b * b;
    }
    nsdf[tau] = m > 0 ? (2 * acf) / m : 0;
  }

  // When the caller knows roughly which note to expect (a narrow range), just take the
  // strongest peak inside that range. The zero-crossing search below can run off the
  // end of a short range.
  if (opts.narrow) {
    let best = -1;
    for (let t = minLag + 1; t < maxLag; t++) {
      if (nsdf[t] > nsdf[t - 1] && nsdf[t] >= nsdf[t + 1] && (best < 0 || nsdf[t] > nsdf[best])) best = t;
    }
    if (best < 0) return null;
    return finish(nsdf, best, maxLag, sampleRate, minClarity, rms);
  }

  // Collect the highest point between each positive-going and negative-going zero crossing.
  const peaks = [];
  let tau = 1;
  while (tau < maxLag && nsdf[tau] > 0) tau++; // skip the initial lobe around lag 0
  while (tau < maxLag) {
    while (tau < maxLag && nsdf[tau] <= 0) tau++;
    let best = -1;
    while (tau < maxLag && nsdf[tau] > 0) {
      if (best < 0 || nsdf[tau] > nsdf[best]) best = tau;
      tau++;
    }
    if (best > 0) peaks.push(best);
  }
  if (!peaks.length) return null;

  let highest = 0;
  for (const p of peaks) highest = Math.max(highest, nsdf[p]);
  const pick = peaks.find((p) => p >= minLag && nsdf[p] >= k * highest);
  if (pick === undefined) return null;

  return finish(nsdf, pick, maxLag, sampleRate, minClarity, rms);
}

function finish(nsdf, pick, maxLag, sampleRate, minClarity, rms) {
  // Parabolic interpolation for sub-sample accuracy.
  let lag = pick, clarity = nsdf[pick];
  if (pick > 0 && pick < maxLag) {
    const a = nsdf[pick - 1], b = nsdf[pick], c = nsdf[pick + 1];
    const denom = a - 2 * b + c;
    if (denom !== 0) {
      const shift = (0.5 * (a - c)) / denom;
      lag = pick + shift;
      clarity = b - 0.25 * (a - c) * shift;
    }
  }
  if (clarity < minClarity) return null;
  return { freq: sampleRate / lag, clarity, rms };
}

export function freqToMidi(freq, a4 = 440) {
  return 69 + 12 * Math.log2(freq / a4);
}

export function midiToFreq(midi, a4 = 440) {
  return a4 * Math.pow(2, (midi - 69) / 12);
}

export function centsBetween(freq, target) {
  return 1200 * Math.log2(freq / target);
}

function decimate(input, factor) {
  const out = new Float32Array(Math.floor(input.length / factor));
  for (let i = 0; i < out.length; i++) {
    let sum = 0;
    for (let j = 0; j < factor; j++) sum += input[i * factor + j];
    out[i] = sum / factor;
  }
  return out;
}
