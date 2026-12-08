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
  assert.equal(chk.step, 'fretted');
  assert.equal(chk.feed(e * 1.5).wrongNote, true, 'a fifth is flagged as the wrong note');
  assert.ok(feedN(chk, at(chk.open * 2, 10)).captured);
  const r = chk.result(648);
  assert.equal(r.advice, 'back');
  assert.ok(Math.abs(r.cents - 10) < 1, `cents ${r.cents}`);
  assert.ok(r.mm > 3 && r.mm < 4.5, `mm ${r.mm}`);
}
// The open string still ringing (or its octave overtone) is not taken as the fretted note.
{
  const chk = new IntonationCheck(40);
  feedN(chk, midiToFreq(40));
  let r;
  for (let i = 0; i < 30; i++) r = chk.feed(chk.open * 2, 0.2 * Math.pow(0.97, i));
  assert.equal(r.waiting, true);
  assert.equal(chk.step, 'fretted', 'still waiting for a fresh pluck');
}
// Fretted flat by 6 cents -> forward.
{
  const chk = new IntonationCheck(64);
  feedN(chk, midiToFreq(64));
  feedN(chk, at(chk.open * 2, -6));
  assert.equal(chk.result(648).advice, 'forward');
}
// 5-string bass low B: within 3 cents -> ok. Unsteady notes are not captured.
{
  const chk = new IntonationCheck(23);
  feedN(chk, midiToFreq(23));
  assert.equal(feedN(chk, chk.open * 2, 12, 6).captured, false, 'wobbly note is not captured');
  feedN(chk, at(chk.open * 2, 2));
  assert.equal(chk.result(864).advice, 'ok');
}
// A pluck that builds up over several readings is still recognised as a new note.
{
  const chk = new IntonationCheck(40);
  feedN(chk, midiToFreq(40));
  const f = at(chk.open * 2, 5);
  for (let i = 0; i < 20; i++) chk.feed(chk.open * 2, 0.05 * Math.pow(0.95, i)); // open string decaying
  for (const rms of [0.04, 0.055, 0.075, 0.1, 0.12]) chk.feed(f, rms); // gradual attack
  for (let i = 0; i < 12; i++) chk.feed(at(f, (i % 3 - 1)), 0.12 * Math.pow(0.97, i));
  assert.equal(chk.step, 'done', 'gradual pluck captured');
  assert.equal(chk.result(648).advice, 'back');
}
// A couple of stray readings don't stop a capture.
{
  const chk = new IntonationCheck(40);
  feedN(chk, midiToFreq(40));
  const f = chk.open * 2;
  chk.feed(f, 0.01);
  const offsets = [0, 1, -1, 25, 0, 1, -30, 0, -1, 1, 0];
  offsets.forEach((c, i) => chk.feed(at(f, c), 0.3 * Math.pow(0.97, i)));
  assert.equal(chk.step, 'done', 'outliers trimmed');
  assert.ok(Math.abs(chk.result(648).cents) < 2);
}
// Skipping forward by hand.
{
  const chk = new IntonationCheck(40);
  chk.advance(null); // nothing heard yet: assume the open string is in tune
  assert.equal(chk.step, 'fretted');
  assert.ok(Math.abs(chk.open - midiToFreq(40)) < 1e-9);
  chk.advance(chk.open * 1.5); // a wrong note can't be used for the fretted step
  assert.equal(chk.step, 'fretted');
  chk.advance(at(chk.open * 2, -9));
  assert.equal(chk.step, 'done');
  assert.equal(chk.result(648).advice, 'forward');

  const chk2 = new IntonationCheck(45);
  chk2.advance(at(midiToFreq(45), 6)); // a slightly sharp open reading is used as-is
  assert.ok(Math.abs(chk2.open - at(midiToFreq(45), 6)) < 1e-9);
}
console.log('ok: intonation tests passed');
