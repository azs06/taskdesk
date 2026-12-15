import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BUILTIN } from "./soundtones.ts";
import { PEAK, SAMPLE_RATE, phoneSoundFile, phoneSounds, renderTones, wavOf } from "./soundwav.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
const DIRS = ["ios/Taskdesk/Sounds", "android/app/src/main/res/raw"];

test("a phone sound's file name works in Android's res/raw and on the iPhone", () => {
  for (const b of BUILTIN) assert.match(phoneSoundFile(b.id), /^[a-z][a-z0-9_]*\.wav$/);
  assert.equal(phoneSoundFile("chime"), "needs_chime.wav");
});

test("a rendered sound: as long as Web Audio plays it, at the same peak, a valid PCM WAV", () => {
  const chime = BUILTIN.find((b) => b.id === "chime")!;
  const s = renderTones(chime.tones);
  // 0.02 lead + 0.12 + 0.6 + 0.05 tail
  assert.equal(s.length, Math.ceil(0.79 * SAMPLE_RATE));
  const wav = wavOf(s);
  const v = new DataView(wav.buffer);
  assert.equal(new TextDecoder().decode(wav.slice(0, 4)), "RIFF");
  assert.equal(new TextDecoder().decode(wav.slice(8, 12)), "WAVE");
  assert.equal(v.getUint16(20, true), 1);
  assert.equal(v.getUint32(24, true), SAMPLE_RATE);
  assert.equal(v.getUint32(40, true), s.length * 2);
  let max = 0;
  for (let i = 44; i < wav.length; i += 2) max = Math.max(max, Math.abs(v.getInt16(i, true)));
  assert.ok(Math.abs(max / 32767 - PEAK) < 0.001);
  // It starts and ends near silence (no click).
  assert.ok(Math.abs(v.getInt16(44, true)) < 50 && Math.abs(v.getInt16(wav.length - 2, true)) < 50);
});

test("every sound stays far below iOS's 30 s limit for a notification sound", () => {
  for (const s of phoneSounds()) assert.ok((s.bytes.length - 44) / 2 / SAMPLE_RATE < 3, s.id);
});

test("the WAV files in both phone apps are the built-ins as rendered now (node scripts/phone-sounds.ts)", () => {
  const want = phoneSounds();
  for (const dir of DIRS) {
    const at = `${root}${dir}`;
    const have = readdirSync(at).filter((f) => /^needs_\w+\.wav$/.test(f)).sort();
    assert.deepEqual(have, want.map((s) => s.file).sort(), `${dir}: run node scripts/phone-sounds.ts`);
    for (const s of want) {
      const file = `${at}/${s.file}`;
      assert.ok(existsSync(file));
      const got = new Uint8Array(readFileSync(file));
      assert.equal(got.length, s.bytes.length, `${dir}/${s.file}: run node scripts/phone-sounds.ts`);
      // Header the same; each sample within 1 step (floating point may round one sample apart on another machine).
      assert.deepEqual([...got.slice(0, 44)], [...s.bytes.slice(0, 44)]);
      const a = new DataView(got.buffer), b = new DataView(s.bytes.buffer);
      for (let i = 44; i < got.length; i += 2) if (Math.abs(a.getInt16(i, true) - b.getInt16(i, true)) > 1) assert.fail(`${dir}/${s.file}: run node scripts/phone-sounds.ts`);
    }
  }
});

test("both phones offer the web's built-ins, in its order (PushSound.swift, NeedsYouSoundRules.kt)", () => {
  const ids = JSON.stringify(BUILTIN.map((b) => b.id));
  const ios = readFileSync(`${root}ios/Taskdesk/PushSound.swift`, "utf8").match(/static let builtins = (\[[^\]]*\])/)?.[1];
  const android = readFileSync(`${root}android/app/src/main/java/dev/taskdesk/mobile/push/NeedsYouSoundRules.kt`, "utf8").match(/val builtins = listOf\(([^)]*)\)/)?.[1];
  assert.equal(ios && JSON.stringify(JSON.parse(ios)), ids);
  assert.equal(android && JSON.stringify(JSON.parse(`[${android}]`)), ids);
});
