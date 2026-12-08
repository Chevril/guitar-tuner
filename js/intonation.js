// Intonation check for one string:
//   1. tune the open string,
//   2. play the fretted note at the 12th fret.
// The fretted note should be exactly one octave above the open string. Sharp means
// the string is too short, so the saddle moves back (away from the neck); flat means
// it moves forward.

import { midiToFreq, centsBetween } from './pitch.js?v=9';

export const IN_TUNE_CENTS = 3;
const WINDOW = 6;         // readings needed (about 0.25 s)
const TRIM = 1;           // ignore this many outliers at each end of the window
const MAX_SPREAD = 8;     // cents: how steady the rest must be to capture it
const MAX_OFF_TARGET = 80; // cents: further than this is probably the wrong note

export const STEPS = ['open', 'fretted', 'done'];

export class IntonationCheck {
  constructor(openMidi, a4 = 440) {
    this.openTarget = midiToFreq(openMidi, a4);
    this.reset();
  }

  reset() {
    this.step = 'open';
    this.open = null;
    this.fretted = null;
    this.readings = [];
    this.awaitingNewNote = false;
    this.quietest = Infinity;
  }

  // The frequency the current step is aiming for.
  target() {
    if (this.step === 'open') return this.openTarget;
    if (this.step === 'fretted') return (this.open ?? this.openTarget) * 2;
    return null;
  }

  // After a capture the old note may still be ringing (a harmonic sounds just like
  // the fretted note), so wait for silence or a fresh pluck before listening again.
  silence() { this.readings = []; this.awaitingNewNote = false; this.quietest = Infinity; }

  // Move on by hand. On the open step, use the given reading if it's close to the
  // open note, otherwise assume the string is in tune. On the fretted step, use the
  // given reading if it's close to the octave.
  advance(freq) {
    const target = this.target();
    const near = freq && Math.abs(centsBetween(freq, target)) <= MAX_OFF_TARGET;
    if (this.step === 'open') {
      this.open = near ? freq : target;
      this.step = 'fretted';
    } else if (this.step === 'fretted' && near) {
      this.fretted = freq;
      this.step = 'done';
    } else return;
    this.readings = [];
    this.awaitingNewNote = true;
    this.quietest = Infinity;
  }

  // Feed one detected frequency and its loudness (RMS).
  // Returns { cents, captured, wrongNote, waiting }.
  feed(freq, rms = 0) {
    const target = this.target();
    if (!target) return { cents: 0, captured: false, wrongNote: false };
    const cents = centsBetween(freq, target);
    if (this.awaitingNewNote) {
      // A fresh pluck is a clear rise above the quietest level since the last capture.
      // (A pluck can take a few readings to build up, so don't compare frame to frame.)
      this.quietest = Math.min(this.quietest, rms);
      const plucked = rms > this.quietest * 2;
      if (!plucked) return { cents, captured: false, wrongNote: Math.abs(cents) > MAX_OFF_TARGET, waiting: true };
      this.awaitingNewNote = false;
    }
    if (Math.abs(cents) > MAX_OFF_TARGET) {
      this.readings = [];
      return { cents, captured: false, wrongNote: true };
    }
    this.readings.push(freq);
    if (this.readings.length > WINDOW) this.readings.shift();
    if (this.readings.length < WINDOW) return { cents, captured: false, wrongNote: false };

    const centsList = this.readings.map((f) => centsBetween(f, target)).sort((a, b) => a - b);
    const core = centsList.slice(TRIM, centsList.length - TRIM);
    const spread = core[core.length - 1] - core[0];
    if (spread > MAX_SPREAD) return { cents, captured: false, wrongNote: false };

    const steady = median(this.readings);
    const steadyCents = centsBetween(steady, target);
    if (this.step === 'open') {
      if (Math.abs(steadyCents) > IN_TUNE_CENTS) return { cents, captured: false, wrongNote: false };
      this.open = steady;
      this.step = 'fretted';
    } else if (this.step === 'fretted') {
      this.fretted = steady;
      this.step = 'done';
    }
    this.readings = [];
    this.awaitingNewNote = true;
    this.quietest = Infinity;
    return { cents: steadyCents, captured: true, wrongNote: false };
  }

  // scaleMm: the guitar's scale length, used to estimate how far to move the saddle.
  result(scaleMm) {
    if (this.step !== 'done') return null;
    const cents = centsBetween(this.fretted, this.open * 2);
    // Moving the saddle by d changes the fretted/open ratio by about d / scale.
    const mm = (scaleMm * Math.abs(cents) * Math.LN2) / 1200;
    let advice;
    if (Math.abs(cents) <= IN_TUNE_CENTS) advice = 'ok';
    else advice = cents > 0 ? 'back' : 'forward';
    return { cents, mm, advice };
  }
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
