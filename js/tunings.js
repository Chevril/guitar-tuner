// Strings listed low to high as MIDI note numbers (E2 = 40, A4 = 69).
export const INSTRUMENTS = {
  guitar: {
    label: 'Guitar',
    tunings: [
      { id: 'standard', label: 'Standard', notes: [40, 45, 50, 55, 59, 64] },
      { id: 'drop-d', label: 'Drop D', notes: [38, 45, 50, 55, 59, 64] },
      { id: 'eb', label: 'E♭ Standard', notes: [39, 44, 49, 54, 58, 63], flats: true },
      { id: 'd-standard', label: 'D Standard', notes: [38, 43, 48, 53, 57, 62] },
      { id: 'drop-c', label: 'Drop C', notes: [36, 43, 48, 53, 57, 62] },
      { id: 'dadgad', label: 'DADGAD', notes: [38, 45, 50, 55, 57, 62] },
      { id: 'open-g', label: 'Open G', notes: [38, 43, 50, 55, 59, 62] },
    ],
  },
  bass: {
    label: 'Bass',
    tunings: [
      { id: 'standard', label: 'Standard', notes: [28, 33, 38, 43] },
      { id: 'drop-d', label: 'Drop D', notes: [26, 33, 38, 43] },
      { id: 'eb', label: 'E♭ Standard', notes: [27, 32, 37, 42], flats: true },
      { id: 'd-standard', label: 'D Standard', notes: [26, 31, 36, 41] },
    ],
  },
};

const SHARPS = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLATS = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

export function noteName(midi, flats = false) {
  const m = Math.round(midi);
  return (flats ? FLATS : SHARPS)[((m % 12) + 12) % 12];
}

export function noteOctave(midi) {
  return Math.floor(Math.round(midi) / 12) - 1;
}
