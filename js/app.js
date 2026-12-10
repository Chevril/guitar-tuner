import { detectPitch, freqToMidi, midiToFreq, centsBetween } from './pitch.js?v=12';
import { INSTRUMENTS, SCALES, noteName, noteOctave } from './tunings.js?v=12';
import { IntonationCheck, PLUCKS } from './intonation.js?v=12';

const VERSION = 12;
const IN_TUNE_CENTS = 3;
const STEP_HINTS = {
  open: 'Step 1: pluck the open string',
  fretted: 'Step 2: pluck the fretted 12th',
};
const SETTINGS_KEY = 'tuner-settings-v1';

const state = {
  instrument: 'guitar',
  tuningId: 'standard',
  a4: 440,
  lockedString: null, // index into tuning notes, or null for auto
  mode: 'tune', // or 'intonation'
  sound: true,
  scale: { guitar: 648, guitar7: 648, bass: 864, bass5: 864 }, // mm
  listening: false,
};

const audio = { ctx: null, analyser: null, stream: null, buf: null, wakeLock: null };
const recent = []; // recent detected frequencies, for a median filter
let lastHeard = 0;
let shownCents = 0;
let lastCompute = 0;
let check = null;
let startedAt = 0;
let loudest = 0;
// Each pluck: its loudest level, the quietest level since, and whether we've
// already called it in tune (then the display holds until the next pluck).
const pluck = { peak: 0, quietest: Infinity, latched: false, latchedAt: 0, inTuneFrames: 0 };
const IN_TUNE_FRAMES = 4; // about 0.16 s steady within ±3 cents
const TAIL = 0.15;        // below 15% of the pluck's peak, the note is fading: ignore it
let noiseFloor = 0; // slowly tracked background level, so quiet mics still work // highest input level seen since starting // IntonationCheck while in intonation mode

const $ = (id) => document.getElementById(id);
const els = {
  start: $('start'),
  instrument: $('instrument'),
  tuning: $('tuning'),
  strings: $('strings'),
  note: $('note'),
  octave: $('octave'),
  cents: $('cents'),
  hint: $('hint'),
  needle: $('needle'),
  freq: $('freq'),
  a4: $('a4'),
  a4Down: $('a4-down'),
  a4Up: $('a4-up'),
  gauge: $('gauge'),
  level: $('level'),
  debug: $('debug'),
  sound: $('sound'),
  advance: $('into-advance'),
  mode: $('mode'),
  into: $('into'),
  steps: $('into-steps'),
  result: $('into-result'),
  redo: $('into-redo'),
  next: $('into-next'),
  scale: $('scale'),
  scaleRow: $('scale-row'),
};

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    if (saved.instrument in INSTRUMENTS) state.instrument = saved.instrument;
    if (currentTunings().some((t) => t.id === saved.tuningId)) state.tuningId = saved.tuningId;
    if (saved.a4 >= 415 && saved.a4 <= 466) state.a4 = saved.a4;
    if (saved.scale) Object.assign(state.scale, saved.scale);
    if (saved.sound === false) state.sound = false;
  } catch { /* ignore bad saved data */ }
}

function saveSettings() {
  const { instrument, tuningId, a4, scale, sound } = state;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({ instrument, tuningId, a4, scale, sound }));
}

const currentTunings = () => INSTRUMENTS[state.instrument].tunings;
const currentTuning = () => currentTunings().find((t) => t.id === state.tuningId) || currentTunings()[0];

function renderControls() {
  pluck.latched = false;
  for (const btn of els.instrument.querySelectorAll('button')) {
    btn.setAttribute('aria-pressed', btn.dataset.instrument === state.instrument);
  }
  els.tuning.innerHTML = '';
  for (const t of currentTunings()) {
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = `${t.label}  (${t.notes.map((n) => noteName(n, t.flats)).join(' ')})`;
    els.tuning.append(opt);
  }
  els.tuning.value = currentTuning().id;
  els.a4.textContent = `A4 = ${state.a4} Hz`;
  for (const btn of els.mode.querySelectorAll('button')) {
    btn.setAttribute('aria-pressed', btn.dataset.mode === state.mode);
  }
  els.scale.innerHTML = '';
  for (const sc of SCALES[state.instrument]) {
    const opt = document.createElement('option');
    opt.value = sc.mm;
    opt.textContent = sc.label;
    els.scale.append(opt);
  }
  els.scale.value = state.scale[state.instrument];
  els.into.hidden = state.mode !== 'intonation';
  els.scaleRow.hidden = state.mode !== 'intonation';
  if (state.mode === 'intonation') startCheck();
  else check = null;
  renderStrings();
}

function renderStrings(activeIndex = null) {
  const t = currentTuning();
  els.strings.innerHTML = '';
  t.notes.forEach((midi, i) => {
    const b = document.createElement('button');
    b.className = 'string';
    b.innerHTML = `${noteName(midi, t.flats)}<sub>${noteOctave(midi)}</sub>`;
    b.title = `${midiToFreq(midi, state.a4).toFixed(1)} Hz`;
    if (state.lockedString === i) b.classList.add('locked');
    if (activeIndex === i) b.classList.add('active');
    b.addEventListener('click', () => {
      if (state.mode === 'intonation') {
        state.lockedString = i;
        startCheck();
      } else {
        state.lockedString = state.lockedString === i ? null : i;
      }
      renderStrings();
      updateHintIdle();
    });
    els.strings.append(b);
  });
}

function updateHintIdle() {
  if (!state.listening) return;
  if (check) {
    els.hint.textContent = check.step === 'done' ? 'Done. Adjust, retune and check again' : STEP_HINTS[check.step];
    return;
  }
  const t = currentTuning();
  els.hint.textContent = state.lockedString === null
    ? 'Auto: play any string'
    : `Locked to ${noteName(t.notes[state.lockedString], t.flats)}. Tap it again for auto`;
}

// Choose which string we are tuning: the locked one, or the closest by pitch.
function pickString(freq) {
  const t = currentTuning();
  if (state.lockedString !== null) return state.lockedString;
  let best = 0, bestDist = Infinity;
  t.notes.forEach((midi, i) => {
    const d = Math.abs(centsBetween(freq, midiToFreq(midi, state.a4)));
    if (d < bestDist) { bestDist = d; best = i; }
  });
  return best;
}

// Ease the needle towards the reading so it glides instead of jumping. A big change
// (a new string) snaps straight there; tiny wobbles under half a cent are ignored.
function moveNeedle(cents) {
  const diff = cents - shownCents;
  if (Math.abs(diff) > 40) shownCents = cents;
  else if (Math.abs(diff) > 0.5) shownCents += diff * 0.18;
  const clamped = Math.max(-50, Math.min(50, shownCents));
  els.needle.style.transform = `rotate(${clamped * 1.2}deg)`;
  return shownCents;
}

// A short two-note chime through the speaker.
function ping() {
  if (!state.sound || !audio.ctx) return;
  const ctx = audio.ctx, t0 = ctx.currentTime;
  [[1568, 0], [2093, 0.09]].forEach(([freq, delay]) => {
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t0 + delay);
    gain.gain.exponentialRampToValueAtTime(0.5, t0 + delay + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + delay + 0.45);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t0 + delay);
    osc.stop(t0 + delay + 0.5);
  });
}

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function showReading(freq, now) {
  const t = currentTuning();
  const idx = pickString(freq);
  const target = midiToFreq(t.notes[idx], state.a4);
  const cents = centsBetween(freq, target);
  const heardMidi = freqToMidi(freq, state.a4);

  // Show the smoothed value so the number and colour settle with the needle.
  const shown = moveNeedle(cents);

  const inTune = Math.abs(shown) <= IN_TUNE_CENTS;
  els.gauge.classList.toggle('in-tune', inTune);
  els.gauge.classList.toggle('off', !inTune);

  els.note.textContent = noteName(heardMidi, t.flats);
  els.octave.textContent = noteOctave(heardMidi);
  els.cents.textContent = `${shown > 0.5 ? '+' : ''}${Math.round(shown)}¢`;
  els.freq.textContent = `${freq.toFixed(2)} Hz → ${target.toFixed(2)} Hz`;

  const targetName = noteName(t.notes[idx], t.flats);
  pluck.inTuneFrames = Math.abs(cents) <= IN_TUNE_CENTS ? pluck.inTuneFrames + 1 : 0;
  if (pluck.inTuneFrames >= IN_TUNE_FRAMES) {
    // Steady and in tune: call it, ping, and hold the result.
    Object.assign(pluck, { latched: true, latchedAt: now });
    shownCents = cents;
    moveNeedle(cents);
    els.gauge.classList.add('in-tune');
    els.gauge.classList.remove('off');
    els.cents.textContent = `${cents > 0.5 ? '+' : ''}${Math.round(cents)}¢`;
    els.hint.textContent = `✓ ${targetName} is in tune`;
    ping();
    renderStringsActive(idx);
    return;
  }
  if (inTune) els.hint.textContent = `${targetName} is in tune`;
  else if (cents < -50) els.hint.textContent = `Well below ${targetName}. Tighten`;
  else if (cents > 50) els.hint.textContent = `Well above ${targetName}. Loosen`;
  else els.hint.textContent = shown < 0 ? `Flat. Tighten towards ${targetName}` : `Sharp. Loosen towards ${targetName}`;

  renderStringsActive(idx);
}

function renderStringsActive(idx) {
  [...els.strings.children].forEach((b, i) => b.classList.toggle('active', i === idx));
}

function showSilence() {
  pluck.latched = false;
  pluck.inTuneFrames = 0;
  els.gauge.classList.remove('in-tune', 'off');
  els.needle.style.transform = 'rotate(0deg)';
  shownCents = 0;
  els.cents.textContent = '';
  els.freq.textContent = '';
  els.note.textContent = '–';
  els.octave.textContent = '';
  renderStringsActive(-1);
  updateHintIdle();
}

function tick(now) {
  if (!state.listening) return;
  requestAnimationFrame(tick);
  if (now - lastCompute < 40) return;
  lastCompute = now;

  audio.analyser.getFloatTimeDomainData(audio.buf);
  let sumSq = 0;
  for (let i = 0; i < audio.buf.length; i++) sumSq += audio.buf[i] * audio.buf[i];
  const level = Math.sqrt(sumSq / audio.buf.length);
  loudest = Math.max(loudest, level);
  const track = audio.stream.getAudioTracks()[0];
  els.debug.textContent = `v${VERSION} · audio ${audio.ctx.state} · ${audio.ctx.sampleRate} Hz · mic ${track?.readyState}${track?.muted ? ' (muted)' : ''} · level ${level.toFixed(4)} · peak ${loudest.toFixed(4)} · gate ${Math.max(0.00015, noiseFloor * 2.5).toFixed(4)}${check?.lastPluck ? ` · last pluck ${check.lastPluck.readings} readings, ${check.lastPluck.ms} ms` : ''}`;
  // Track the background level: drop quickly to quiet moments, rise slowly.
  noiseFloor = noiseFloor === 0 ? level : (level < noiseFloor ? level : noiseFloor * 0.995 + level * 0.005);
  const threshold = Math.max(0.00015, noiseFloor * 2.5);
  // Meter in decibels, -80 dB to -10 dB, so quiet phone mics still show movement.
  const db = 20 * Math.log10(Math.max(level, 1e-6));
  els.level.style.width = `${Math.max(0, Math.min(100, ((db + 80) / 70) * 100))}%`;
  if (loudest < 1e-5 && now - startedAt > 3000) {
    els.hint.textContent = audio.ctx.state !== 'running'
      ? 'Audio is paused. Tap Stop, then Start again'
      : 'No sound is reaching the tuner. Check the mic isn\'t blocked or in use by another app';
    return;
  }
  const inst = INSTRUMENTS[state.instrument];
  const isBass = !!inst.bass;
  const lowest = midiToFreq(Math.min(...currentTuning().notes), state.a4);
  // In intonation mode we know the note to expect, so only search around it. This
  // stops the reading flipping to the octave below (the open string ringing along)
  // or above (an overtone), which made the 12th fret jumpy.
  const target = check?.target();
  const result = detectPitch(audio.buf, audio.ctx.sampleRate, target ? {
    minRms: threshold,
    minClarity: 0.75,
    narrow: true,
    minFreq: target * 0.75,
    maxFreq: target * 1.33,
    downsample: isBass ? 2 : 1,
  } : {
    minRms: threshold,
    minClarity: 0.85,
    minFreq: Math.min(isBass ? 30 : 60, lowest * 0.8),
    maxFreq: isBass ? 450 : 1400,
    downsample: isBass ? 2 : 1,
  });

  // Spot a fresh pluck: a clear jump above the quietest level since the last one.
  if (level > threshold * 2 && level > pluck.quietest * 2) {
    Object.assign(pluck, { peak: level, quietest: level, latched: false, inTuneFrames: 0 });
    recent.length = 0; // forget the previous note
  } else {
    pluck.peak = Math.max(pluck.peak, level);
    pluck.quietest = Math.min(pluck.quietest, level);
  }
  const fading = level < pluck.peak * TAIL;

  // Once a string has been called in tune, hold that result until the next pluck
  // (or a few seconds), instead of following the note as it dies away.
  if (pluck.latched) {
    if (now - pluck.latchedAt > 4000) { pluck.latched = false; showSilence(); }
    return;
  }

  if (result && check) {
    lastHeard = now;
    recent.push(result.freq);
    if (recent.length > 5) recent.shift();
    showIntonationReading(median(recent), result.freq, level, now);
  } else if (result && !fading) {
    lastHeard = now;
    recent.push(result.freq);
    if (recent.length > 5) recent.shift();
    const freq = median(recent);
    showReading(freq, now);
  } else if (now - lastHeard > 600) {
    recent.length = 0;
    if (check) {
      const before = check.step;
      const out = check.silence();
      afterIntonationFeed(out, before);
    }
    showSilence();
  }
}

function startCheck() {
  if (state.lockedString === null) state.lockedString = 0;
  const t = currentTuning();
  check = new IntonationCheck(t.notes[state.lockedString], state.a4);
  renderSteps();
  updateHintIdle();
}

function renderSteps() {
  if (!check) return;
  const order = ['open', 'fretted'];
  const cur = order.indexOf(check.step);
  [...els.steps.children].forEach((li, i) => {
    const step = order[i];
    li.classList.toggle('current', i === cur);
    li.classList.toggle('done', check.step === 'done' || i < cur);
    li.querySelector('.got')?.remove();
    const cents = check.pluckCents(step);
    const span = document.createElement('span');
    span.className = 'got';
    const dots = Array.from({ length: PLUCKS[step] }, (_, k) =>
      k < cents.length ? `${cents[k] > 0 ? '+' : ''}${cents[k].toFixed(1)}` : '○');
    span.textContent = dots.join('  ');
    li.prepend(span);
  });
  els.advance.disabled = check.step === 'done';
  els.advance.textContent = check.step === 'open' ? 'Skip to 12th fret' : 'Finish now';
  const r = check.result(state.scale[state.instrument]);
  els.result.hidden = !r;
  if (!r) return;
  const t = currentTuning();
  const name = noteName(t.notes[state.lockedString], t.flats);
  const c = `${r.cents > 0 ? '+' : ''}${r.cents.toFixed(1)}¢`;
  // The distance is only an estimate, so round it to the nearest half millimetre.
  const mm = Math.max(0.5, Math.round(r.mm * 2) / 2);
  const shaky = r.variation > 4
    ? ` <span class="note-small">Your plucks varied by ${r.variation.toFixed(0)}¢, so this is less certain. Pluck the same way each time, with steady finger pressure.</span>`
    : '';
  els.result.className = `result ${r.advice === 'ok' ? 'ok' : 'adjust'}`;
  if (r.advice === 'ok') {
    els.result.innerHTML = `<strong>${name} string is spot on</strong>The fretted 12th is ${c} from the open string's octave. Nothing to adjust.${shaky}`;
  } else {
    const dir = r.advice === 'back'
      ? 'Move the saddle <b>back</b>, away from the neck (makes the string longer).'
      : 'Move the saddle <b>forward</b>, towards the neck (makes the string shorter).';
    const sharpFlat = r.advice === 'back' ? 'sharp' : 'flat';
    els.result.innerHTML = `<strong>Fretted 12th is ${c} ${sharpFlat}</strong>${dir} About ${mm.toFixed(1)} mm. Then retune and check again.${shaky}`;
  }
}

// Handle what a feed or silence returned: chime and refresh when a pluck counts.
function afterIntonationFeed(out, before) {
  if (out.measured !== undefined || check.step !== before) {
    if (check.step !== before) recent.length = 0;
    ping();
    renderSteps();
  }
  if (out.rejected) els.hint.textContent = 'That one was too short. Pluck again and let it ring';
}

function showIntonationReading(freq, rawFreq, level, now) {
  const before = check.step;
  const out = check.feed(rawFreq, level, now);
  afterIntonationFeed(out, before);

  const target = check.target() ?? check.open * 2;
  const cents = centsBetween(freq, target);
  const shown = moveNeedle(cents);
  const inTune = Math.abs(shown) <= IN_TUNE_CENTS;
  const measuring = out.phase === 'measuring';
  els.gauge.classList.toggle('in-tune', inTune && check.step !== 'done');
  els.gauge.classList.toggle('off', !inTune && check.step !== 'done');

  const heardMidi = freqToMidi(freq, state.a4);
  const t = currentTuning();
  els.note.textContent = noteName(heardMidi, t.flats);
  els.octave.textContent = noteOctave(heardMidi);
  els.cents.textContent = `${shown > 0 ? '+' : ''}${shown.toFixed(1)}¢`;
  els.freq.textContent = `${freq.toFixed(2)} Hz → ${target.toFixed(2)} Hz`;
  renderStringsActive(state.lockedString);

  if (check.step === 'done') { updateHintIdle(); return; }
  if (out.rejected) return;
  const n = check.measured[check.step].length + 1;
  const which = `${STEP_HINTS[check.step]} (${n} of ${PLUCKS[check.step]})`;
  if (out.measured !== undefined || check.step !== before) els.hint.textContent = `Got it. ${which}`;
  else if (out.phase === 'wrong-note') {
    els.hint.textContent = `That sounds like ${noteName(heardMidi, t.flats)}. Expecting ${noteName(freqToMidi(target, state.a4), t.flats)}`;
  } else if (out.phase === 'tune-first') {
    els.hint.textContent = cents < 0 ? 'Open string is flat. Tune it up first' : 'Open string is sharp. Tune it down first';
  } else if (measuring || out.phase === 'attack') els.hint.textContent = `${which}: measuring, let it ring…`;
  else els.hint.textContent = which;
}

function setBufferSize() {
  if (!audio.analyser) return;
  // Low bass notes need a longer window to see at least two full cycles.
  audio.analyser.fftSize = INSTRUMENTS[state.instrument].bass || state.instrument === 'guitar7' ? 8192 : 4096;
  audio.buf = new Float32Array(audio.analyser.fftSize);
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) audio.wakeLock = await navigator.wakeLock.request('screen');
  } catch { /* not critical */ }
}

async function start() {
  // iOS Safari only lets audio start inside the tap itself, so the AudioContext
  // must be created and resumed before anything is awaited.
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const resumed = ctx.resume();
  audio.ctx = ctx;
  try {
    audio.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (err) {
    ctx.close();
    audio.ctx = null;
    els.hint.textContent = 'Microphone access was blocked. Allow it in your browser settings and try again.';
    return;
  }
  await Promise.race([resumed, new Promise((r) => setTimeout(r, 1000))]);
  if (ctx.state !== 'running') await Promise.race([ctx.resume(), new Promise((r) => setTimeout(r, 1000))]);
  const src = ctx.createMediaStreamSource(audio.stream);
  audio.analyser = ctx.createAnalyser();
  audio.analyser.smoothingTimeConstant = 0;
  setBufferSize();
  src.connect(audio.analyser);
  // Safari only processes nodes that lead to the speakers, so route through a silent gain.
  const mute = ctx.createGain();
  mute.gain.value = 0;
  audio.analyser.connect(mute);
  mute.connect(ctx.destination);
  // iOS can suspend audio (calls, Siri, locking the screen). Try to bring it back.
  ctx.onstatechange = () => { if (state.listening && ctx.state !== 'running') ctx.resume().catch(() => {}); };
  startedAt = performance.now();

  state.listening = true;
  els.start.textContent = 'Stop';
  els.start.classList.add('on');
  requestWakeLock();
  showSilence();
  requestAnimationFrame(tick);
}

function stop() {
  state.listening = false;
  audio.stream?.getTracks().forEach((t) => t.stop());
  audio.ctx?.close();
  audio.wakeLock?.release().catch(() => {});
  Object.assign(audio, { ctx: null, analyser: null, stream: null, wakeLock: null });
  loudest = 0;
  noiseFloor = 0;
  els.level.style.width = '0';
  els.start.textContent = 'Start tuning';
  els.start.classList.remove('on');
  showSilence();
  els.hint.textContent = 'Tap Start and allow the microphone';
}

els.start.addEventListener('click', () => (state.listening ? stop() : start()));

els.mode.addEventListener('click', (e) => {
  const mode = e.target.closest('button')?.dataset.mode;
  if (!mode || mode === state.mode) return;
  state.mode = mode;
  if (mode === 'tune') state.lockedString = null;
  renderControls();
  updateHintIdle();
});
els.redo.addEventListener('click', () => { startCheck(); renderStrings(); });
els.next.addEventListener('click', () => {
  state.lockedString = ((state.lockedString ?? -1) + 1) % currentTuning().notes.length;
  startCheck();
  renderStrings();
});
els.advance.addEventListener('click', () => {
  if (!check || check.step === 'done') return;
  if (!check.advance()) {
    els.hint.textContent = 'Pluck the fretted 12th at least once first';
    return;
  }
  recent.length = 0;
  renderSteps();
  updateHintIdle();
});
els.sound.addEventListener('click', () => {
  state.sound = !state.sound;
  saveSettings();
  renderSound();
  if (state.sound) ping();
});
function renderSound() {
  els.sound.textContent = state.sound ? '🔔 Sound on' : '🔕 Sound off';
  els.sound.setAttribute('aria-pressed', state.sound);
}

els.scale.addEventListener('change', () => {
  state.scale[state.instrument] = Number(els.scale.value);
  saveSettings();
  renderSteps();
});

els.instrument.addEventListener('click', (e) => {
  const inst = e.target.closest('button')?.dataset.instrument;
  if (!inst || inst === state.instrument) return;
  state.instrument = inst;
  state.tuningId = 'standard';
  state.lockedString = null;
  recent.length = 0;
  setBufferSize();
  saveSettings();
  renderControls();
});

els.tuning.addEventListener('change', () => {
  state.tuningId = els.tuning.value;
  state.lockedString = null;
  saveSettings();
  if (state.mode === 'intonation') startCheck();
  renderStrings();
});

function changeA4(delta) {
  state.a4 = Math.max(415, Math.min(466, state.a4 + delta));
  saveSettings();
  renderControls();
}
els.a4Down.addEventListener('click', () => changeA4(-1));
els.a4Up.addEventListener('click', () => changeA4(1));

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && state.listening) {
    requestWakeLock();
    audio.ctx?.resume().catch(() => {});
  }
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js').catch(() => { /* offline support is optional */ });
}

loadSettings();
renderControls();
renderSound();
