// Intonation check for one string:
//   1. tune the open string,
//   2. play the 12th-fret harmonic (the reference octave),
//   3. play the fretted note at the 12th fret.
// The fretted note is compared with the harmonic. Sharp means the string is too
// short, so the saddle moves back (away from the neck); flat means it moves forward.

import { midiToFreq, centsBetween } from './pitch.js?v=5';

export const IN_TUNE_CENTS = 3;
const WINDOW = 12;        // readings needed (about half a second)
const MAX_SPREAD = 5;     // cents: how steady the note must be to capture it
const MAX_OFF_TARGET = 80; // cents: further than this is probably the wrong note

export const STEPS = ['open', 'harmonic', 'fretted', 'done'];

export class IntonationCheck {
  constructor(openMidi, a4 = 440) {
    this.openTarget = midiToFreq(openMidi, a4);
    this.reset();
  }

  reset() {
    this.step = 'open';
    this.open = null;
    this.harmonic = null;
    this.fretted = null;
    this.readings = [];
    this.awaitingNewNote = false;
    this.lastRms = 0;
  }

  // The frequency the current step is aiming for.
  target() {
    if (this.step === 'open') return this.openTarget;
    if (this.step === 'harmonic') return (this.open ?? this.openTarget) * 2;
    if (this.step === 'fretted') return this.harmonic ?? (this.open ?? this.openTarget) * 2;
    return null;
  }

  // After a capture the old note may still be ringing (a harmonic sounds just like
  // the fretted note), so wait for silence or a fresh pluck before listening again.
  silence() { this.readings = []; this.awaitingNewNote = false; this.lastRms = 0; }

  skipHarmonic() {
    if (this.step !== 'harmonic') return;
    this.harmonic = null;
    this.readings = [];
    this.awaitingNewNote = false;
    this.step = 'fretted';
  }

  // Feed one detected frequency and its loudness (RMS).
  // Returns { cents, captured, wrongNote, waiting }.
  feed(freq, rms = 0) {
    const target = this.target();
    if (!target) return { cents: 0, captured: false, wrongNote: false };
    const cents = centsBetween(freq, target);
    const plucked = this.lastRms > 0 && rms > this.lastRms * 1.8;
    this.lastRms = rms;
    if (this.awaitingNewNote) {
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

    const centsList = this.readings.map((f) => centsBetween(f, target));
    const spread = Math.max(...centsList) - Math.min(...centsList);
    if (spread > MAX_SPREAD) return { cents, captured: false, wrongNote: false };

    const steady = median(this.readings);
    const steadyCents = centsBetween(steady, target);
    if (this.step === 'open') {
      if (Math.abs(steadyCents) > IN_TUNE_CENTS) return { cents, captured: false, wrongNote: false };
      this.open = steady;
      this.step = 'harmonic';
    } else if (this.step === 'harmonic') {
      this.harmonic = steady;
      this.step = 'fretted';
    } else if (this.step === 'fretted') {
      this.fretted = steady;
      this.step = 'done';
    }
    this.readings = [];
    this.awaitingNewNote = true;
    return { cents: steadyCents, captured: true, wrongNote: false };
  }

  // scaleMm: the guitar's scale length, used to estimate how far to move the saddle.
  result(scaleMm) {
    if (this.step !== 'done') return null;
    const reference = this.harmonic ?? this.open * 2;
    const cents = centsBetween(this.fretted, reference);
    // Moving the saddle by d changes the fretted/open ratio by about d / scale.
    const mm = (scaleMm * Math.abs(cents) * Math.LN2) / 1200;
    let advice;
    if (Math.abs(cents) <= IN_TUNE_CENTS) advice = 'ok';
    else advice = cents > 0 ? 'back' : 'forward';
    return { cents, mm, advice, usedHarmonic: this.harmonic !== null };
  }
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}
