import { detectPitch, freqToMidi, midiToFreq, centsBetween } from './pitch.js';
import { INSTRUMENTS, noteName, noteOctave } from './tunings.js';

const IN_TUNE_CENTS = 3;
const SETTINGS_KEY = 'tuner-settings-v1';

const state = {
  instrument: 'guitar',
  tuningId: 'standard',
  a4: 440,
  lockedString: null, // index into tuning notes, or null for auto
  listening: false,
};

const audio = { ctx: null, analyser: null, stream: null, buf: null, wakeLock: null };
const recent = []; // recent detected frequencies, for a median filter
let lastHeard = 0;
let shownCents = 0;
let lastCompute = 0;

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
};

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
    if (saved.instrument in INSTRUMENTS) state.instrument = saved.instrument;
    if (currentTunings().some((t) => t.id === saved.tuningId)) state.tuningId = saved.tuningId;
    if (saved.a4 >= 415 && saved.a4 <= 466) state.a4 = saved.a4;
  } catch { /* ignore bad saved data */ }
}

function saveSettings() {
  const { instrument, tuningId, a4 } = state;
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({ instrument, tuningId, a4 }));
}

const currentTunings = () => INSTRUMENTS[state.instrument].tunings;
const currentTuning = () => currentTunings().find((t) => t.id === state.tuningId) || currentTunings()[0];

function renderControls() {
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
      state.lockedString = state.lockedString === i ? null : i;
      renderStrings();
      updateHintIdle();
    });
    els.strings.append(b);
  });
}

function updateHintIdle() {
  if (!state.listening) return;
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

function median(arr) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

function showReading(freq) {
  const t = currentTuning();
  const idx = pickString(freq);
  const target = midiToFreq(t.notes[idx], state.a4);
  const cents = centsBetween(freq, target);
  const heardMidi = freqToMidi(freq, state.a4);

  shownCents += (cents - shownCents) * 0.35;
  const clamped = Math.max(-50, Math.min(50, shownCents));
  els.needle.style.transform = `rotate(${clamped * 1.2}deg)`;

  const inTune = Math.abs(cents) <= IN_TUNE_CENTS;
  els.gauge.classList.toggle('in-tune', inTune);
  els.gauge.classList.toggle('off', !inTune);

  els.note.textContent = noteName(heardMidi, t.flats);
  els.octave.textContent = noteOctave(heardMidi);
  els.cents.textContent = `${cents > 0 ? '+' : ''}${cents.toFixed(1)}¢`;
  els.freq.textContent = `${freq.toFixed(2)} Hz → ${target.toFixed(2)} Hz`;

  const targetName = noteName(t.notes[idx], t.flats);
  if (inTune) els.hint.textContent = `${targetName} is in tune`;
  else if (cents < -50) els.hint.textContent = `Well below ${targetName}. Tighten`;
  else if (cents > 50) els.hint.textContent = `Well above ${targetName}. Loosen`;
  else els.hint.textContent = cents < 0 ? `Flat. Tighten towards ${targetName}` : `Sharp. Loosen towards ${targetName}`;

  renderStringsActive(idx);
}

function renderStringsActive(idx) {
  [...els.strings.children].forEach((b, i) => b.classList.toggle('active', i === idx));
}

function showSilence() {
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
  const isBass = state.instrument === 'bass';
  const result = detectPitch(audio.buf, audio.ctx.sampleRate, {
    minFreq: isBass ? 30 : 60,
    maxFreq: isBass ? 450 : 1400,
    downsample: isBass ? 2 : 1,
  });

  if (result) {
    lastHeard = now;
    recent.push(result.freq);
    if (recent.length > 5) recent.shift();
    showReading(median(recent));
  } else if (now - lastHeard > 600) {
    recent.length = 0;
    showSilence();
  }
}

function setBufferSize() {
  if (!audio.analyser) return;
  // Low bass notes need a longer window to see at least two full cycles.
  audio.analyser.fftSize = state.instrument === 'bass' ? 8192 : 4096;
  audio.buf = new Float32Array(audio.analyser.fftSize);
}

async function requestWakeLock() {
  try {
    if ('wakeLock' in navigator) audio.wakeLock = await navigator.wakeLock.request('screen');
  } catch { /* not critical */ }
}

async function start() {
  try {
    audio.stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
  } catch (err) {
    els.hint.textContent = 'Microphone access was blocked. Allow it in your browser settings and try again.';
    return;
  }
  audio.ctx = new (window.AudioContext || window.webkitAudioContext)();
  await audio.ctx.resume();
  const src = audio.ctx.createMediaStreamSource(audio.stream);
  audio.analyser = audio.ctx.createAnalyser();
  setBufferSize();
  src.connect(audio.analyser);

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
  els.start.textContent = 'Start tuning';
  els.start.classList.remove('on');
  showSilence();
  els.hint.textContent = 'Tap Start and allow the microphone';
}

els.start.addEventListener('click', () => (state.listening ? stop() : start()));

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
  if (document.visibilityState === 'visible' && state.listening) requestWakeLock();
});

loadSettings();
renderControls();
