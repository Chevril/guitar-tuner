import { IntonationCheck } from '../js/intonation.js';
import { midiToFreq } from '../js/pitch.js';
import assert from 'node:assert/strict';

const at = (f, cents) => f * Math.pow(2, cents / 1200);
// Simulates a fresh pluck: loud first reading, then slowly decaying.
const feedN = (chk, f, n = 12, jitter = 1) => {
  chk.feed(f, 0.01);
  const out = { captured: false };
  for (let i = 0; i < n + 1; i++) {
    const r = chk.feed(at(f, (i % 3 - 1) * jitter), 0.3 * Math.pow(0.97, i));
    if (r.captured) out.captured = true;
  }
  return out;
};

// Low E, fretted note 10 cents sharp -> saddle back.
{
  const e = midiToFreq(40);
  const chk = new IntonationCheck(40);
  assert.equal(feedN(chk, at(e, 20)).captured, false, 'open string out of tune is not captured');
  assert.equal(chk.step, 'open');
  assert.ok(feedN(chk, at(e, 1)).captured);
  assert.equal(chk.step, 'harmonic');
  assert.equal(chk.feed(e * 1.5).wrongNote, true, 'a fifth is flagged as the wrong note');
  assert.ok(feedN(chk, chk.open * 2).captured);
  assert.ok(feedN(chk, at(chk.harmonic, 10)).captured);
  const r = chk.result(648);
  assert.equal(r.advice, 'back');
  assert.ok(Math.abs(r.cents - 10) < 1, `cents ${r.cents}`);
  assert.ok(r.mm > 3 && r.mm < 4.5, `mm ${r.mm}`);
}
// A ringing harmonic is not mistaken for the fretted note.
{
  const chk = new IntonationCheck(40);
  feedN(chk, midiToFreq(40));
  feedN(chk, chk.open * 2);
  assert.equal(chk.step, 'fretted');
  let r;
  for (let i = 0; i < 30; i++) r = chk.feed(chk.harmonic, 0.2 * Math.pow(0.97, i));
  assert.equal(r.waiting, true);
  assert.equal(chk.step, 'fretted', 'still waiting for the fretted note');
}
// Fretted flat by 6 cents -> forward. Skipping the harmonic uses open x 2.
{
  const chk = new IntonationCheck(64);
  feedN(chk, midiToFreq(64));
  chk.skipHarmonic();
  assert.equal(chk.step, 'fretted');
  feedN(chk, at(chk.open * 2, -6));
  const r = chk.result(648);
  assert.equal(r.advice, 'forward');
  assert.equal(r.usedHarmonic, false);
}
// Within 3 cents -> ok. Unsteady notes are not captured.
{
  const chk = new IntonationCheck(28); // bass low E
  feedN(chk, midiToFreq(28));
  assert.equal(feedN(chk, chk.open * 2, 12, 6).captured, false, 'wobbly note is not captured');
  feedN(chk, chk.open * 2);
  feedN(chk, at(chk.harmonic, 2));
  assert.equal(chk.result(864).advice, 'ok');
}
console.log('ok: intonation tests passed');
