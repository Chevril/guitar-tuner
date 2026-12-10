# Guitar & bass tuner

A mobile web tuner for 6- and 7-string guitar and 4- and 5-string bass, with an intonation helper.

- **Guitar tunings:** Standard, Drop D, E♭ Standard, D Standard, Drop C, DADGAD, Open G
- **7-string tunings:** Standard (low B), Drop A, B♭ Standard, A Standard
- **Bass tunings:** Standard, Drop D, E♭ Standard, D Standard
- **5-string bass tunings:** Standard (low B), Drop A, B♭ Standard
- Auto string detection, or tap a string to lock to it
- Adjustable reference pitch (A4 = 415–466 Hz)
- **Intonation mode:** pluck the open string twice, then the fretted 12th three times.
  Each pluck is measured after its attack, over its sustain, and the plucks are averaged.
  The app compares the fretted note with the octave of the open string and says which way to move the saddle,
  with a rough distance based on your scale length.

Pitch detection uses the McLeod Pitch Method (`js/pitch.js`).

## Run locally

Any static server works, e.g. `python3 -m http.server`, then open http://localhost:8000.
Phones only allow the microphone on https (or localhost).

## Tests

`node test/pitch.test.mjs` checks detection on synthetic plucked tones for every string in every tuning.
`node test/intonation.test.mjs` checks the intonation steps and saddle advice.

## Releasing

Bump the version number everywhere it appears (`?v=N` in `index.html` and the JS imports,
`VERSION` in `js/app.js`, `V` in `sw.js`) so phones fetch fresh files. `sw.js` keeps a copy
for offline use.
