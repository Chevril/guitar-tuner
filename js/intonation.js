// Intonation check for one string:
//   1. pluck the open string a couple of times,
//   2. pluck the fretted note at the 12th fret a few times.
// The fretted note should be exactly one octave above the open string. Sharp means
// the string is too short, so the saddle moves back (away from the neck); flat means
// it moves forward.
//
// A plucked string starts a little sharp and settles, and each pluck differs a bit,
// so each pluck is measured only after its attack, over its steady sustain, and the
// plucks are averaged. That's what makes repeat checks agree with each other.

import { midiToFreq, centsBetween } from './pitch.js?v=12';

export const IN_TUNE_CENTS = 3;
export const PLUCKS = { open: 2, fretted: 3 };
const ATTACK_MS = 150;      // ignore the start of each pluck
const MAX_MS = 1500;        // measure at most this long per pluck
const END_LEVEL = 0.08;     // a pluck ends when it fades below 8% of its post-attack level
const MIN_READINGS = 4;     // at least this many readings...
const MIN_SPAN_MS = 150;    // ...covering at least this long
const MAX_OFF_TARGET = 80;  // cents: further than this is probably the wrong note
const OPEN_TOLERANCE = 10;  // cents: the open string must be roughly in tune first

export const STEPS = ['open', 'fretted', 'done'];

export class IntonationCheck {
  constructor(openMidi, a4 = 440) {
    this.openTarget = midiToFreq(openMidi, a4);
    this.reset();
  }

  reset() {
    this.step = 'open';
    this.measured = { open: [], fretted: [] }; // frequencies, one per good pluck
    this.pluck = null;        // the pluck being measured
    this.quietest = Infinity; // quietest level since the last pluck started
    this.open = null;
    this.fretted = null;
    this.lastPluck = null;
  }

  // The frequency the current step is aiming for.
  target() {
    if (this.step === 'open') return this.openTarget;
    if (this.step === 'fretted') return (this.open ?? this.openTarget) * 2;
    return null;
  }

  // Cents of each good pluck so far for a step, against that step's reference.
  pluckCents(step) {
    const ref = step === 'open' ? this.openTarget : (this.open ?? this.openTarget) * 2;
    return this.measured[step].map((f) => centsBetween(f, ref));
  }

  // No sound for a while: finish any pluck that was being measured.
  silence() {
    const out = this.finishPluck();
    this.quietest = Infinity;
    return out;
  }

  // Feed one detected frequency, the input level, and the time in ms.
  // Returns { cents, phase, measured, rejected } where phase is one of
  // 'waiting' (pluck the string), 'attack', 'measuring', 'wrong-note', 'tune-first'.
  feed(freq, level, now) {
    const target = this.target();
    if (!target) return { cents: 0, phase: 'done' };
    const cents = centsBetween(freq, target);
    let finished = null;

    // A fresh pluck: a clear rise above the quietest level since the last one, or the
    // first sound after silence. (The fading tail of a pluck never starts a new one.)
    if (this.quietest === Infinity || level > this.quietest * 2) {
      if (this.pluck) finished = this.finishPluck();
      if (this.step === 'done') return { cents, phase: 'done', ...finished };
      this.pluck = { start: now, peak: 0, cents: [], first: 0, last: 0 };
      this.quietest = level;
    }
    this.quietest = Math.min(this.quietest, level);
    const p = this.pluck;
    if (!p) return { cents, phase: 'waiting', ...finished };
    if (now - p.start < ATTACK_MS) return { cents, phase: 'attack', ...finished };
    // The level is judged from after the attack: the pick's click makes a loud spike
    // that would otherwise make the note seem to fade far too soon.
    p.peak = Math.max(p.peak, level);
    if (level < p.peak * END_LEVEL || now - p.start > MAX_MS) {
      finished = this.finishPluck();
      return { cents, phase: 'waiting', ...finished };
    }
    if (Math.abs(cents) > MAX_OFF_TARGET) return { cents, phase: 'wrong-note', ...finished };
    if (this.step === 'open' && Math.abs(cents) > OPEN_TOLERANCE) {
      return { cents, phase: 'tune-first', ...finished };
    }
    if (!p.cents.length) p.first = now;
    p.last = now;
    p.cents.push(cents);
    return { cents, phase: 'measuring', ...finished };
  }

  // Close the current pluck. Returns { measured: cents } if it was long and steady
  // enough to count, { rejected: true } if not, or {} if there was nothing to close.
  finishPluck() {
    const p = this.pluck;
    this.pluck = null;
    if (!p || this.step === 'done') return {};
    this.lastPluck = { readings: p.cents.length, ms: p.last - p.first };
    if (p.cents.length < MIN_READINGS || p.last - p.first < MIN_SPAN_MS) {
      return p.cents.length ? { rejected: true } : {};
    }
    const c = trimmedMean(p.cents);
    const target = this.target();
    this.measured[this.step].push(target * Math.pow(2, c / 1200));
    if (this.measured[this.step].length >= PLUCKS[this.step]) this.completeStep();
    return { measured: c };
  }

  completeStep() {
    if (this.step === 'open') {
      this.open = meanFreq(this.measured.open);
      this.step = 'fretted';
    } else if (this.step === 'fretted') {
      this.fretted = meanFreq(this.measured.fretted);
      this.step = 'done';
    }
    this.pluck = null;
    // Keep tracking the level, so the last pluck still ringing can't start the next step.
  }

  // Move on by hand with whatever has been measured. On the open step with nothing
  // measured, assume the string is in tune. On the fretted step, at least one pluck
  // (or a pluck in progress with enough sustain) is needed. Returns true if it moved.
  advance() {
    if (this.step === 'done') return false;
    const p = this.pluck;
    if (p && p.cents.length >= 2) {
      this.measured[this.step].push(this.target() * Math.pow(2, trimmedMean(p.cents) / 1200));
    }
    this.pluck = null;
    if (this.step === 'open') {
      if (!this.measured.open.length) this.measured.open.push(this.openTarget);
      this.completeStep();
      return true;
    }
    if (!this.measured.fretted.length) return false;
    this.completeStep();
    return true;
  }

  // scaleMm: the guitar's scale length, used to estimate how far to move the saddle.
  result(scaleMm) {
    if (this.step !== 'done') return null;
    const cents = centsBetween(this.fretted, this.open * 2);
    // Moving the saddle by d changes the fretted/open ratio by about d / scale.
    const mm = (scaleMm * Math.abs(cents) * Math.LN2) / 1200;
    const spread = (list) => (list.length > 1 ? Math.max(...list) - Math.min(...list) : 0);
    const variation = Math.max(spread(this.pluckCents('open')), spread(this.pluckCents('fretted')));
    let advice;
    if (Math.abs(cents) <= IN_TUNE_CENTS) advice = 'ok';
    else advice = cents > 0 ? 'back' : 'forward';
    return { cents, mm, advice, variation, plucks: this.measured.fretted.length };
  }
}

// Average of the middle 60% of the values, which ignores stray readings.
function trimmedMean(values) {
  const s = [...values].sort((a, b) => a - b);
  const cut = Math.floor(s.length * 0.2);
  const core = s.slice(cut, s.length - cut);
  return core.reduce((a, b) => a + b, 0) / core.length;
}

function meanFreq(freqs) {
  // Average in log space (cents), which is how pitch differences add up.
  const ref = freqs[0];
  const c = freqs.reduce((sum, f) => sum + centsBetween(f, ref), 0) / freqs.length;
  return ref * Math.pow(2, c / 1200);
}
