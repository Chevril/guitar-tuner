import { detectPitch, midiToFreq, centsBetween } from '../js/pitch.js';
import { INSTRUMENTS } from '../js/tunings.js';
import assert from 'node:assert/strict';

const SR = 48000;
// A plucked-string-like tone: strong harmonics, decaying, with a little noise.
function pluck(freq, n, { fundamental = 1, noise = 0.01, phase = 0 } = {}) {
  const buf = new Float32Array(n);
  const amps = [fundamental, 0.8, 0.6, 0.45, 0.3, 0.2, 0.15, 0.1];
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let v = 0;
    amps.forEach((a, h) => { v += a * Math.sin(2 * Math.PI * freq * (h + 1) * t + phase * h); });
    buf[i] = 0.2 * v * Math.exp(-t * 2) + noise * (Math.random() * 2 - 1);
  }
  return buf;
}

let worst = 0, count = 0;
for (const [instName, inst] of Object.entries(INSTRUMENTS)) {
  // Mirrors the settings in app.js.
  const n = inst.bass || instName === 'guitar7' ? 8192 : 4096;
  const lowest = midiToFreq(Math.min(...inst.tunings.flatMap((t) => t.notes)));
  const minFreq = Math.min(inst.bass ? 30 : 60, lowest * 0.8);
  const opts = inst.bass ? { minFreq, maxFreq: 450, downsample: 2 } : { minFreq, maxFreq: 1400 };
  const midis = new Set(inst.tunings.flatMap((t) => t.notes));
  for (const midi of midis) {
    for (const detune of [-30, -7, 0, 4, 25]) {
      const f = midiToFreq(midi) * Math.pow(2, detune / 1200);
      for (const fundamental of [1, 0.3, 0.1]) { // also a weak fundamental, as on low bass strings
        const r = detectPitch(pluck(f, n, { fundamental, phase: 0.7 }), SR, opts);
        assert.ok(r, `${instName} midi ${midi} detune ${detune} fund ${fundamental}: no pitch`);
        const err = Math.abs(centsBetween(r.freq, f));
        worst = Math.max(worst, err); count++;
        assert.ok(err < 1, `${instName} midi ${midi} detune ${detune} fund ${fundamental}: ${err.toFixed(2)} cents off (${r.freq.toFixed(2)} vs ${f.toFixed(2)})`);
      }
    }
  }
}
// 12th-fret notes (up to E5 on guitar) for intonation mode later.
for (const midi of [52, 76, 40 + 12]) {
  const f = midiToFreq(midi);
  const r = detectPitch(pluck(f, 4096), SR, { minFreq: 60, maxFreq: 1400 });
  assert.ok(r && Math.abs(centsBetween(r.freq, f)) < 1, `12th fret midi ${midi}`);
}
// Silence and noise give nothing.
assert.equal(detectPitch(new Float32Array(4096), SR), null);
const noise = Float32Array.from({ length: 4096 }, () => 0.2 * (Math.random() * 2 - 1));
assert.equal(detectPitch(noise, SR), null);

console.log(`ok: ${count} cases, worst error ${worst.toFixed(3)} cents`);

// Very quiet input (like an iPhone mic with gain control off) still works with a low gate.
{
  const f = midiToFreq(40);
  const quiet = pluck(f, 4096, { noise: 0.0001 }).map((v) => v * 0.004);
  const r = detectPitch(quiet, SR, { minRms: 0.00015, minClarity: 0.85, minFreq: 60, maxFreq: 1400 });
  assert.ok(r && Math.abs(centsBetween(r.freq, f)) < 1, 'quiet low E detected');
  const hiss = Float32Array.from({ length: 4096 }, () => 0.001 * (Math.random() * 2 - 1));
  assert.equal(detectPitch(hiss, SR, { minRms: 0.00015, minClarity: 0.85 }), null, 'quiet hiss ignored');
  console.log('ok: quiet input');
}
