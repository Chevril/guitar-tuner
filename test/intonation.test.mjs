import { IntonationCheck, PLUCKS } from '../js/intonation.js?v=11';
import { midiToFreq, centsBetween } from '../js/pitch.js?v=11';
import assert from 'node:assert/strict';

const at = (f, cents) => f * Math.pow(2, cents / 1200);
const rand = (a) => (Math.random() * 2 - 1) * a;

// Feed one realistic pluck: starts sharp and settles, fades away, slightly noisy.
// Readings every 40 ms, like the app. Returns the last feed() result.
function pluck(chk, freq, clock, { attackCents = 8, noise = 1.5, ms = 2500, peak = 0.05 } = {}) {
  let out = {}, measured = [];
  for (let t = 0; t < ms; t += 40) {
    const level = peak * Math.exp(-t / 1200);
    const f = at(freq, attackCents * Math.exp(-t / 90) + rand(noise));
    out = chk.feed(f, level, clock.now);
    if (out.measured !== undefined) measured.push(out.measured);
    clock.now += 40;
  }
  return { ...out, measuredAny: measured };
}

// Repeat checks on a string whose fretted 12th is really 7 cents sharp agree closely,
// even with a different attack, finger pressure and noise on every pluck.
{
  const results = [];
  for (let trial = 0; trial < 30; trial++) {
    const clock = { now: 0 };
    const chk = new IntonationCheck(59); // B string
    const open = at(midiToFreq(59), rand(2));
    for (let i = 0; i < PLUCKS.open; i++) pluck(chk, open, clock, { attackCents: 4 + Math.random() * 10 });
    assert.equal(chk.step, 'fretted', 'open plucks captured');
    for (let i = 0; i < PLUCKS.fretted; i++) {
      pluck(chk, at(open * 2, 7 + rand(1)), clock, { attackCents: 4 + Math.random() * 12 });
    }
    assert.equal(chk.step, 'done', 'fretted plucks captured');
    results.push(chk.result(648).cents);
  }
  const mean = results.reduce((a, b) => a + b) / results.length;
  const sd = Math.sqrt(results.reduce((a, b) => a + (b - mean) ** 2, 0) / results.length);
  const range = Math.max(...results) - Math.min(...results);
  console.log(`repeatability: mean ${mean.toFixed(2)}¢, sd ${sd.toFixed(2)}¢, range ${range.toFixed(2)}¢ (${(range * 0.374).toFixed(2)} mm)`);
  assert.ok(Math.abs(mean - 7) < 1, `mean ${mean}`);
  assert.ok(sd < 0.8, `sd ${sd}`);
}

// The open string still ringing (its octave overtone, as the narrow search would see
// it) does not count as a fretted pluck.
{
  const clock = { now: 0 };
  const chk = new IntonationCheck(40);
  const open = midiToFreq(40);
  pluck(chk, open, clock, { ms: 1200 });
  // Second open pluck; feed it long so its tail continues after the step changes.
  for (let t = 0, i = 0; t < 6000; t += 40, i++) {
    const level = 0.05 * Math.exp(-t / 1500);
    chk.feed(chk.step === 'open' ? at(open, rand(1)) : at(open * 2, rand(1)), level, clock.now);
    clock.now += 40;
  }
  assert.equal(chk.step, 'fretted');
  assert.equal(chk.measured.fretted.length, 0, 'ringing open string not measured as fretted');
}

// Out-of-tune open string, wrong notes and very short plucks are not counted.
{
  const clock = { now: 0 };
  const chk = new IntonationCheck(40);
  const r = pluck(chk, at(midiToFreq(40), 25), clock);
  assert.equal(chk.measured.open.length, 0);
  assert.ok(r.measuredAny.length === 0);
  pluck(chk, midiToFreq(40) * 1.5, { now: clock.now + 1000 });
  assert.equal(chk.measured.open.length, 0, 'wrong note not counted');
  chk.silence();
  const short = pluck(chk, midiToFreq(40), clock, { ms: 250 });
  chk.silence();
  assert.equal(chk.measured.open.length, 0, 'short pluck not counted');
}

// Skipping forward by hand.
{
  const clock = { now: 0 };
  const chk = new IntonationCheck(64);
  assert.equal(chk.advance(), true, 'skip the open step with nothing measured');
  assert.equal(chk.step, 'fretted');
  assert.equal(chk.advance(), false, 'need at least one fretted pluck');
  pluck(chk, at(chk.open * 2, -9), clock);
  assert.equal(chk.advance(), true);
  const r = chk.result(648);
  assert.equal(r.advice, 'forward');
  assert.ok(Math.abs(r.cents + 9) < 1.5, `cents ${r.cents}`);
  assert.equal(r.plucks, 1);
}

// Within 3 cents -> ok.
{
  const clock = { now: 0 };
  const chk = new IntonationCheck(23); // 5-string bass low B
  for (let i = 0; i < PLUCKS.open; i++) pluck(chk, midiToFreq(23), clock);
  for (let i = 0; i < PLUCKS.fretted; i++) pluck(chk, at(chk.open * 2, 1.5), clock);
  assert.equal(chk.result(864).advice, 'ok');
}
// Fretted notes that die away quickly (high strings, phone mics) still register.
for (const tau of [300, 500]) {
  const clock = { now: 0 };
  const chk = new IntonationCheck(64);
  chk.advance();
  for (let i = 0; i < 3; i++) {
    for (let t = 0; t < 1200; t += 60) {
      chk.feed(at(chk.open * 2, 6 * Math.exp(-t / 90) + rand(1)), 0.08 * Math.exp(-t / tau) + (t < 60 ? 0.1 : 0), clock.now);
      clock.now += 60;
    }
  }
  chk.silence(); // the last pluck is closed when the sound stops
  assert.equal(chk.step, 'done', `fast decay ${tau} ms registers`);
}
console.log('ok: intonation tests passed');
