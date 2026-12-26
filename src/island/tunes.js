// The tunes on the island. All of them were written for it.
// A tune is chords, one string a bar, and a melody: [beat in the bar, note, beats long].
export const TUNES = {
  sunset: {
    name: 'Golden hour',
    about: 'Slow and warm, like the sunset',
    bpm: 72,
    sound: 'keys',
    waves: 0.2,
    chords: [
      'D2 A3 C#4 F#4',
      'G2 B3 D4 F#4',
      'B2 A3 D4 F#4',
      'A2 G3 B3 E4',
      'D2 A3 C#4 F#4',
      'G2 B3 D4 F#4',
      'E2 G3 B3 D4',
      'A2 G3 C#4 E4',
    ],
    melody: [
      [
        [0, 'F#5', 1.5],
        [1.5, 'E5', 0.5],
        [2, 'D5', 2],
      ],
      [
        [1, 'B4', 1],
        [2, 'D5', 2],
      ],
      [
        [0, 'F#5', 1.5],
        [1.5, 'A5', 0.5],
        [2, 'F#5', 2],
      ],
      [[0, 'E5', 3]],
      [
        [0, 'F#5', 1.5],
        [1.5, 'E5', 0.5],
        [2, 'D5', 1],
        [3, 'A4', 1],
      ],
      [
        [0, 'B4', 2],
        [2, 'D5', 2],
      ],
      [
        [0, 'G5', 1],
        [1, 'F#5', 1],
        [2, 'E5', 1],
        [3, 'D5', 1],
      ],
      [
        [0, 'C#5', 1],
        [1, 'E5', 3],
      ],
    ],
  },
  morning: {
    name: 'Island morning',
    about: 'Sunny marimba and strings',
    /** Half steps from the key of D. */
    key: -2,
    bpm: 100,
    sound: 'marimba',
    waves: 0.12,
    chords: [
      'C3 E4 G4 C5',
      'A2 E4 A4 C5',
      'F2 F4 A4 C5',
      'G2 D4 G4 B4',
      'C3 E4 G4 C5',
      'A2 E4 A4 C5',
      'D3 D4 F4 A4',
      'G2 D4 F4 B4',
    ],
    melody: [
      [
        [0, 'G5', 0.5],
        [1, 'E5', 0.5],
        [1.5, 'G5', 0.5],
        [2.5, 'A5', 0.5],
        [3, 'G5', 1],
      ],
      [
        [0, 'E5', 0.5],
        [1, 'C5', 0.5],
        [1.5, 'D5', 0.5],
        [2, 'E5', 1.5],
      ],
      [
        [0, 'F5', 0.5],
        [1, 'A5', 0.5],
        [1.5, 'G5', 0.5],
        [2.5, 'F5', 0.5],
        [3, 'E5', 1],
      ],
      [
        [0, 'D5', 1.5],
        [2, 'G5', 1.5],
      ],
      [
        [0, 'G5', 0.5],
        [1, 'E5', 0.5],
        [1.5, 'G5', 0.5],
        [2.5, 'C6', 0.5],
        [3, 'A5', 1],
      ],
      [
        [0, 'G5', 0.5],
        [1, 'E5', 0.5],
        [2, 'C5', 1.5],
      ],
      [
        [0, 'D5', 0.5],
        [0.5, 'F5', 0.5],
        [1.5, 'A5', 0.5],
        [2.5, 'G5', 0.5],
        [3, 'F5', 1],
      ],
      [
        [0, 'D5', 0.5],
        [1, 'B4', 0.5],
        [2, 'D5', 1.5],
      ],
    ],
  },
  night: {
    name: 'Night walk',
    about: 'Mellow, with a soft beat',
    key: 3,
    bpm: 68,
    sound: 'keys',
    waves: 0.1,
    chords: [
      'F2 A3 C4 E4',
      'E2 G3 B3 D4',
      'D2 F3 A3 C4',
      'C3 G3 B3 E4',
      'F2 A3 C4 E4',
      'E2 G3 B3 D4',
      'D2 F3 A3 E4',
      'G2 F3 A3 B3',
    ],
    melody: [
      [
        [0.5, 'C5', 0.5],
        [1, 'E5', 1.5],
        [3, 'D5', 1],
      ],
      [[0, 'B4', 2.5]],
      [
        [0.5, 'A4', 0.5],
        [1, 'C5', 1.5],
        [3, 'B4', 1],
      ],
      [[0, 'G4', 2.5]],
      [
        [0.5, 'C5', 0.5],
        [1, 'E5', 1],
        [2, 'G5', 1],
        [3, 'E5', 1],
      ],
      [[0, 'D5', 2.5]],
      [
        [0, 'C5', 1],
        [1, 'D5', 1],
        [2, 'E5', 1.5],
      ],
      [
        [0, 'D5', 1],
        [1.5, 'B4', 2],
      ],
    ],
  },
  waves: {
    name: 'Just the waves',
    about: 'The sea and nothing else',
    bpm: 60,
    waves: 0.6,
    chords: [],
    melody: [],
  },
};

/**
 * Plays as the camera goes through the gate. Each part is a list of [beat, notes, beats long],
 * counting from the first big chord, or [beat, how loud]. It's written in D, and is moved to
 * the key of the tune that follows.
 */
export const FANFARE = {
  /** The slowest tune's pace, so there's no lurch when it takes over. */
  bpm: 72,
  /** The tune comes in on this beat, under the last of the strings. */
  beats: 12,
  /** Low notes held under the sea outside the gate. */
  drone: 'D2 A2 D3',
  /** Strings that lead in, and then carry the last chord over into the tune. */
  leadIn: [
    [-6.2, 'D3 A3', 3.2],
    [-3.4, 'A3 D4 E4', 2],
    [-1.7, 'A3 C#4 E4 A4', 1.6],
  ],
  strings: [
    [0, 'D3 A3 F#4', 3.6],
    [4, 'A#2 F3 D4', 1.8],
    [6, 'C3 G3 E4', 1.8],
    [8, 'D3 A3 D4 F#4', 6],
  ],
  trumpets: [
    [-0.75, 'A4', 0.25],
    [-0.5, 'A4', 0.25],
    [-0.25, 'A4', 0.25],
    [0, 'F#4 A4 D5', 1.5],
    [1.5, 'A4 D5', 0.25],
    [1.75, 'A4 D5', 0.25],
    [2, 'D5 F#5 A5', 2],
    [4, 'D5 F5 A#5', 1.5],
    [5.5, 'D5 F5 A5', 0.5],
    [6, 'C5 E5 G5', 1.5],
    [7.5, 'E5 G5', 0.25],
    [7.75, 'E5 G5', 0.25],
    [8, 'D5 F#5 A5', 2.6],
  ],
  horns: [
    [0, 'D2 D3 A3 D4', 3.8],
    [4, 'A#2 F3 A#3 D4', 1.9],
    [6, 'C3 G3 C4 E4', 1.9],
    [8, 'D2 D3 A3 D4 F#4', 3.2],
  ],
  drums: [
    // A roll that starts from nothing.
    ...Array.from({ length: 12 }, (_, i) => [i / 6 - 2, 0.03 + 0.02 * i]),
    [0, 0.5],
    [2, 0.3],
    [4, 0.45],
    [6, 0.4],
    [7, 0.2],
    [7.25, 0.24],
    [7.5, 0.3],
    [7.75, 0.36],
    [8, 0.55],
  ],
  cymbals: [
    [0, 0.13],
    [4, 0.08],
    [8, 0.17],
  ],
};

/** A note's frequency, from a name such as C#4. */
export const pitch = (note) => {
  const [, letter, sharp, octave] = /^([A-G])(#?)(\d)$/.exec(note);
  return (
    440 *
    2 **
      (({ C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[letter] +
        (sharp ? 1 : 0) +
        12 * (Number(octave) - 4) -
        9) /
        12)
  );
};
