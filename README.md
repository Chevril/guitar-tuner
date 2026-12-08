# Guitar & bass tuner

A mobile web tuner for 6-string guitar and 4-string bass, with an intonation helper planned.

- **Guitar tunings:** Standard, Drop D, E♭ Standard, D Standard, Drop C, DADGAD, Open G
- **Bass tunings:** Standard, Drop D, E♭ Standard, D Standard
- Auto string detection, or tap a string to lock to it
- Adjustable reference pitch (A4 = 415–466 Hz)

Pitch detection uses the McLeod Pitch Method (`js/pitch.js`).

## Run locally

Any static server works, e.g. `python3 -m http.server`, then open http://localhost:8000.
Phones only allow the microphone on https (or localhost).

## Tests

`node test/pitch.test.mjs` checks detection on synthetic plucked tones for every string in every tuning.
