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
  guitar7: {
    label: '7-string',
    tunings: [
      { id: 'standard', label: 'Standard', notes: [35, 40, 45, 50, 55, 59, 64] },
      { id: 'drop-a', label: 'Drop A', notes: [33, 40, 45, 50, 55, 59, 64] },
      { id: 'bb', label: 'B♭ Standard', notes: [34, 39, 44, 49, 54, 58, 63], flats: true },
      { id: 'a-standard', label: 'A Standard', notes: [33, 38, 43, 48, 53, 57, 62] },
    ],
  },
  bass: {
    label: 'Bass',
    bass: true,
    tunings: [
      { id: 'standard', label: 'Standard', notes: [28, 33, 38, 43] },
      { id: 'drop-d', label: 'Drop D', notes: [26, 33, 38, 43] },
      { id: 'eb', label: 'E♭ Standard', notes: [27, 32, 37, 42], flats: true },
      { id: 'd-standard', label: 'D Standard', notes: [26, 31, 36, 41] },
    ],
  },
  bass5: {
    label: '5-string',
    bass: true,
    tunings: [
      { id: 'standard', label: 'Standard', notes: [23, 28, 33, 38, 43] },
      { id: 'drop-a', label: 'Drop A', notes: [21, 28, 33, 38, 43] },
      { id: 'bb', label: 'B♭ Standard', notes: [22, 27, 32, 37, 42], flats: true },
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

// Common scale lengths, used to estimate how far to move a saddle.
export const SCALES = {
  guitar: [
    { label: '25.5" (Fender style)', mm: 648 },
    { label: '25" (PRS style)', mm: 635 },
    { label: '24.75" (Gibson style)', mm: 629 },
    { label: '24" (short scale)', mm: 610 },
    { label: '27" (baritone)', mm: 686 },
  ],
  guitar7: [
    { label: '25.5"', mm: 648 },
    { label: '26.5"', mm: 673 },
    { label: '27"', mm: 686 },
    { label: '25"', mm: 635 },
  ],
  bass: [
    { label: '34" (long scale)', mm: 864 },
    { label: '35" (extra long)', mm: 889 },
    { label: '32" (medium)', mm: 813 },
    { label: '30" (short scale)', mm: 762 },
  ],
  bass5: [
    { label: '34"', mm: 864 },
    { label: '35"', mm: 889 },
    { label: '35.5"', mm: 902 },
    { label: '37"', mm: 940 },
  ],
};
