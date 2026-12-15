// The built-in sounds of "Sound when a task needs you" (Settings › Notifications), as tones: the web plays them with Web
// Audio (sound.ts); the phone apps play the same sounds from WAV files made from these tones (soundwav.ts,
// scripts/phone-sounds.ts writes ios/Taskdesk/Sounds and android's res/raw). Change a tone here, then run
// `node scripts/phone-sounds.ts`: web/soundwav.test.ts fails while the files differ.
export type SoundTone = { freq: number; at: number; dur: number; type?: "sine" | "triangle"; to?: number; vol?: number };

// Each built-in: tones with a quick attack and a soft decay (`to`: the pitch it glides to).
export const BUILTIN: { id: string; name: string; tones: SoundTone[] }[] = [
  {
    id: "chime",
    name: "Chime", // i18n-ignore: SoundPick shows the built-in names translated
    tones: [
      { freq: 659.25, at: 0, dur: 0.6 },
      { freq: 880, at: 0.12, dur: 0.6 },
    ],
  },
  { id: "pop", name: "Pop", tones: [{ freq: 880, to: 330, at: 0, dur: 0.12, vol: 0.35 }] },
  {
    id: "ding",
    name: "Ding", // i18n-ignore
    tones: [
      { freq: 1318.5, at: 0, dur: 1.1, type: "triangle" },
      { freq: 2637, at: 0, dur: 0.5, vol: 0.05 },
    ],
  },
  {
    id: "marimba",
    name: "Marimba", // i18n-ignore
    tones: [
      { freq: 523.25, at: 0, dur: 0.3 },
      { freq: 2093, at: 0, dur: 0.08, vol: 0.06 },
      { freq: 783.99, at: 0.14, dur: 0.35 },
      { freq: 3136, at: 0.14, dur: 0.08, vol: 0.06 },
    ],
  },
  {
    id: "arpeggio",
    name: "Arpeggio", // i18n-ignore
    tones: [
      { freq: 523.25, at: 0, dur: 0.35, type: "triangle" },
      { freq: 659.25, at: 0.09, dur: 0.35, type: "triangle" },
      { freq: 783.99, at: 0.18, dur: 0.35, type: "triangle" },
      { freq: 1046.5, at: 0.27, dur: 0.6, type: "triangle" },
    ],
  },
  {
    id: "knock",
    name: "Knock", // i18n-ignore
    tones: [
      { freq: 220, to: 120, at: 0, dur: 0.09, vol: 0.5 },
      { freq: 220, to: 120, at: 0.16, dur: 0.09, vol: 0.5 },
    ],
  },
];
