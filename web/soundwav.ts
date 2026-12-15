// The built-in sounds (soundtones.ts) as WAV files for the phone apps: an iPhone notification can only play a sound
// file bundled in the app (APNs `sound`, or the notification service extension's `content.sound`), and an Android
// notification channel takes a file in res/raw. This renders the tones the way Web Audio plays them in sound.ts (an
// oscillator per tone, its pitch gliding exponentially to `to`, a gain that rises in 12 ms and falls exponentially
// over `dur`), mono 16-bit PCM. Each sound is brought to the same peak, so none is much quieter than the system's own.
// scripts/phone-sounds.ts writes the files; web/soundwav.test.ts checks the committed ones still match.
import { BUILTIN, type SoundTone } from "./soundtones.ts";

export const SAMPLE_RATE = 22050;
/** The loudest sample of every sound, as a share of full scale. */
export const PEAK = 0.8;
/** Where Web Audio starts the first tone (sound.ts `t0`) and how long an oscillator runs after its tone (`stop`). */
const LEAD = 0.02;
const TAIL = 0.05;
const FLOOR = 0.0001;

/** The file name of a built-in sound on both phones: Android's res/raw allows only a–z, 0–9 and _. */
export const phoneSoundFile = (id: string) => `needs_${id}.wav`;

/** One sound's samples, -1…1. */
export function renderTones(tones: SoundTone[], rate = SAMPLE_RATE): Float64Array {
  const end = Math.max(...tones.map((t) => LEAD + t.at + t.dur + TAIL));
  const out = new Float64Array(Math.ceil(end * rate));
  for (const t of tones) {
    const start = LEAD + t.at;
    const vol = t.vol ?? 0.25;
    const first = Math.floor(start * rate);
    const last = Math.min(out.length, Math.ceil((start + t.dur + TAIL) * rate));
    let phase = 0;
    for (let i = first; i < last; i++) {
      const x = i / rate - start;
      if (x < 0) continue;
      const k = Math.min(x / t.dur, 1);
      const freq = t.to ? t.freq * Math.pow(t.to / t.freq, k) : t.freq;
      // The gain: exponential ramps 0.0001 → vol in 12 ms, then → 0.0001 at the tone's end (it stays there after).
      const gain = x < 0.012 ? FLOOR * Math.pow(vol / FLOOR, x / 0.012) : x < t.dur ? vol * Math.pow(FLOOR / vol, (x - 0.012) / (t.dur - 0.012)) : FLOOR;
      const wave = t.type === "triangle" ? (2 / Math.PI) * Math.asin(Math.sin(phase)) : Math.sin(phase);
      out[i] += gain * wave;
      phase += (2 * Math.PI * freq) / rate;
    }
  }
  return out;
}

/** A WAV file (RIFF, PCM, mono, 16-bit) of the samples, scaled so the loudest is `PEAK`. */
export function wavOf(samples: Float64Array, rate = SAMPLE_RATE): Uint8Array {
  let max = 0;
  for (const s of samples) max = Math.max(max, Math.abs(s));
  const scale = max > 0 ? PEAK / max : 0;
  const bytes = new Uint8Array(44 + samples.length * 2);
  const v = new DataView(bytes.buffer);
  const text = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  text(0, "RIFF");
  v.setUint32(4, 36 + samples.length * 2, true);
  text(8, "WAVE");
  text(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // PCM
  v.setUint16(22, 1, true); // mono
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  text(36, "data");
  v.setUint32(40, samples.length * 2, true);
  samples.forEach((s, i) => v.setInt16(44 + i * 2, Math.round(Math.max(-1, Math.min(1, s * scale)) * 32767), true));
  return bytes;
}

/** Every built-in as the phones bundle it: file name and bytes. */
export function phoneSounds(): { id: string; file: string; bytes: Uint8Array }[] {
  return BUILTIN.map((b) => ({ id: b.id, file: phoneSoundFile(b.id), bytes: wavOf(renderTones(b.tones)) }));
}
