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
console.log('ok: intonation tests passed');
