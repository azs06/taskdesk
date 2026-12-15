// Writes the built-in "Sound when a task needs you" sounds (web/soundtones.ts) as WAV files into both phone apps:
// ios/Taskdesk/Sounds (bundled into the app; a notification names the file) and Android's res/raw (its notification
// channels). Run after a change to a tone: `node scripts/phone-sounds.ts`. web/soundwav.test.ts checks they match.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { phoneSounds } from "../web/soundwav.ts";

const root = fileURLToPath(new URL("..", import.meta.url));
export const PHONE_SOUND_DIRS = ["ios/Taskdesk/Sounds", "android/app/src/main/res/raw"];

for (const dir of PHONE_SOUND_DIRS) {
  const at = join(root, dir);
  mkdirSync(at, { recursive: true });
  const sounds = phoneSounds();
  // A sound that is no longer a built-in goes too.
  for (const f of readdirSync(at)) if (/^needs_\w+\.wav$/.test(f) && !sounds.some((s) => s.file === f)) rmSync(join(at, f));
  for (const s of sounds) writeFileSync(join(at, s.file), s.bytes);
  console.log(`${dir}: ${sounds.map((s) => s.file).join(", ")}`);
}
