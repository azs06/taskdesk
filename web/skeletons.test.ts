import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), "utf8");

type WebSurface = { file: string; skeletonFile: string; skeleton: string; reuses: string[] };
type PhoneSurface = { file: string; skeleton: string };
type Surface = { id: string; description: string; web?: WebSurface; ios?: PhoneSurface; android?: PhoneSurface };
const manifest = JSON.parse(read("design/skeletons.json")) as { surfaces: Surface[] };

test("every surface in design/skeletons.json exists on its declared platforms and reuses real layout classes", () => {
  for (const s of manifest.surfaces) {
    if (s.web) {
      const page = read(s.web.file);
      assert.ok(page.includes(s.web.skeleton), `${s.id}: ${s.web.file} must render ${s.web.skeleton}`);
      const skel = read(s.web.skeletonFile);
      assert.ok(skel.includes(s.web.skeleton), `${s.id}: ${s.web.skeletonFile} must define ${s.web.skeleton}`);
      for (const cls of s.web.reuses) {
        const bare = cls.replace(/^\./, "");
        assert.ok(skel.includes(bare), `${s.id}: ${s.web.skeletonFile} must reuse real layout class ${cls}`);
      }
    }
    if (s.ios) {
      const src = read(s.ios.file);
      assert.ok(src.includes(s.ios.skeleton), `${s.id}: ${s.ios.file} must contain ${s.ios.skeleton}`);
    }
    if (s.android) {
      const src = read(s.android.file);
      assert.ok(src.includes(s.android.skeleton), `${s.id}: ${s.android.file} must contain ${s.android.skeleton}`);
    }
  }
});

test("structured web pages do not fall back to unshaped generic SkeletonRows", () => {
  const structured = [
    "web/Issues.tsx",
    "web/InboxPage.tsx",
    "web/InboxCalendar.tsx",
    "web/Chat.tsx",
    "web/Usage.tsx",
    "web/Load.tsx",
    "web/SidePane.tsx",
    "web/ModelPicker.tsx",
  ];
  for (const file of structured) {
    const src = read(file);
    assert.ok(!src.includes("<SkeletonRows"), `${file} must use its layout-coupled skeleton from web/skeletons.tsx, not generic <SkeletonRows>`);
  }
});

test("no legacy hand-rolled shimmer classes remain in web styles or components", () => {
  const legacy = /\b(?:skeleton-rows|skeleton-lines|skeleton-line|skeleton-drawer|skel-line|skel-bar)\b/;
  for (const rel of ["web/styles.css", "web/css/motion.css", "web/css/sidebar-sections.css", "web/App.tsx", "web/Chat.tsx", "web/Environments.tsx"]) {
    const src = read(rel);
    assert.equal(legacy.test(src), false, `${rel} still contains legacy skeleton class matching ${legacy}`);
  }
});

test("Issues.tsx shows no open count in the header", () => {
  const src = read("web/Issues.tsx");
  assert.equal(src.includes("is-count"), false, "the To-dos header has no open count");
});
