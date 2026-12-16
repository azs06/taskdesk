// One Settings for every app (.claude/rules/settings-parity.md): the web's list and pages against web/settings.cases.json.
// The iPhone (ios/TaskdeskTests) and Android (android/app/src/test) check theirs against the same file.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { SETTINGS_SPEC, labelKey, specIdOf, specListSections, specPage, specSections, webSettingsSections, type Platform } from "./settingstree.ts";
import { SETTINGS_INDEX } from "./settingssearch.ts";
import { DE } from "./i18n/de.ts";
import { englishOf } from "./i18n.ts";

const ALL: Platform[] = ["web", "ios", "android"];
const src = (f: string) => readFileSync(new URL(f, import.meta.url), "utf8");

test("the web's Settings list is the spec's: same sections, order, labels and groups", () => {
  const list = webSettingsSections((k) => englishOf(k), {});
  const top = list.filter((s) => !s.parent);
  const want = [{ id: SETTINGS_SPEC.profile.id, label: SETTINGS_SPEC.profile.label, group: SETTINGS_SPEC.groups[0] }, ...specListSections("web").map((s) => ({ id: s.id, label: s.label, group: s.group }))];
  assert.deepEqual(top.map((s) => ({ id: s.id, label: s.label, group: s.group })), want);
  // Groups come in the spec's order, each one block.
  const groups = [...new Set(top.map((s) => s.group))];
  assert.deepEqual(groups, SETTINGS_SPEC.groups.filter((g) => groups.includes(g)));
  assert.deepEqual(top.map((s) => s.group), [...top.map((s) => s.group)].sort((a, b) => SETTINGS_SPEC.groups.indexOf(a) - SETTINGS_SPEC.groups.indexOf(b)));
});

test("a section with a parent is a page inside it, and goes with it", () => {
  const list = webSettingsSections((k) => k, {});
  for (const s of specSections("web").filter((x) => x.parent)) {
    const at = list.findIndex((x) => x.id === s.id);
    assert.ok(at > 0, `${s.id} is missing`);
    assert.equal(list[at].parent, s.parent);
    // Its parent's page has the row that opens it (the spec's row with the child's label).
    assert.ok(specPage(s.parent!, "web").some((b) => b.rows.includes(s.label)), `${s.parent} has no row “${s.label}”`);
  }
  // Keys is inside Passwords and keys on every app: one entry in the list, never two.
  const keys = SETTINGS_SPEC.sections.find((s) => s.id === "secrets");
  assert.equal(keys?.parent, "passwords");
  const hidden = webSettingsSections((k) => k, { passwords: false });
  assert.ok(!hidden.some((s) => s.id === "secrets"), "a page inside a hidden section stays hidden too");
});

test("a runtime condition hides a section, never moves or renames it", () => {
  const list = webSettingsSections((k) => k, { memory: false, connectors: { id: "logins", keys: "⇧M" } }, { connectors: [{ id: "folders", label: "Per folder" }] });
  assert.ok(!list.some((s) => s.id === "memory"));
  const at = list.findIndex((s) => s.id === "logins");
  assert.equal(list[at].label, "Connectors");
  assert.equal(list[at].group, "Connections");
  assert.deepEqual({ ...list[at + 1] }, { id: "folders", label: "Per folder", group: "Connections", parent: "logins" });
});

test("App.tsx builds its list from the spec, not by hand", () => {
  const app = src("./App.tsx");
  assert.match(app, /const settingsSections: SettingsSection\[\] = webSettingsSections\(/);
  assert.ok(!/SettingsSection\[\] = \[/.test(app), "a Settings list written by hand in App.tsx");
  // Every spec id is a section id of the web.
  const ids = src("./Settings.tsx").match(/export type SettingsId =([^;]+);/)?.[1] ?? "";
  for (const s of specSections("web")) assert.ok(ids.includes(`"${s.id}"`), `SettingsId lacks ${s.id}`);
});

test("every section label of the spec has German", () => {
  for (const s of [SETTINGS_SPEC.profile, ...specSections("web")]) {
    const key = labelKey(s.id, s.label);
    assert.equal(englishOf(key), s.label);
    assert.ok(key in DE, `no German for ${key}`);
  }
});

test("each page's rows and blocks on the web follow the spec's order (SETTINGS_INDEX in page order)", () => {
  for (const page of Object.keys(SETTINGS_SPEC.pages)) {
    // Several people: Connectors is `logins` on the web (specIdOf).
    const entries = SETTINGS_INDEX.filter((e) => specIdOf(e.section) === page);
    assert.ok(entries.length, `no SETTINGS_INDEX rows for ${page}`);
    const blocks = specPage(page, "web");
    // Rows: each spec row of the web is in the index, in its block, and the rows come in the spec's order (a label may
    // be in two blocks, like Agent browser's “Add a site”: each is the entry of its own block).
    let last = -1;
    for (const b of blocks) {
      for (const label of b.rows) {
        const i = entries.findIndex((e, j) => j > last && englishOf(e.label) === label && (e.group ?? "") === b.title);
        if (i < 0) {
          const any = entries.findIndex((e) => englishOf(e.label) === label);
          assert.ok(any >= 0, `${page}: the row “${label}” is not in SETTINGS_INDEX`);
          assert.equal(entries[any].group ?? "", b.title, `${page}: “${label}” sits in the block “${b.title}”`);
          assert.fail(`${page}: “${label}” comes before the row above it in the spec`);
        }
        last = i;
      }
    }
    // Blocks: each titled block is in the index (as its own entry or as the block of its rows), in the spec's order.
    let prev = -1;
    for (const b of blocks.filter((x) => x.title)) {
      const i = entries.findIndex((e) => e.label === b.title || e.group === b.title);
      assert.ok(i >= 0, `${page}: the block “${b.title}” is not in SETTINGS_INDEX`);
      assert.ok(i > prev, `${page}: the block “${b.title}” comes before the block above it in the spec`);
      prev = i;
    }
  }
});

test("every page row of the spec on the web is a label in web/", () => {
  // The UI's files: .tsx, and the .ts lists a page translates at render (Optional features' FEATURES); not the
  // search index itself or the tests.
  const files = readdirSync(new URL(".", import.meta.url))
    .filter((f) => f.endsWith(".tsx") || (f.endsWith(".ts") && !f.endsWith(".test.ts") && !["settingssearch.ts", "settingstree.ts"].includes(f)))
    .map((f) => src(`./${f}`))
    .join("\n");
  for (const page of Object.keys(SETTINGS_SPEC.pages))
    for (const b of specPage(page, "web"))
      for (const label of [b.title, ...b.rows].filter(Boolean)) {
        // The computer's word is a placeholder in the source (“Run on my {cw} without asking”: computer, Mac or PC).
        const esc = label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/computer/g, "(?:computer|\\{cw\\})");
        assert.ok(new RegExp(`(?:label|title)="${esc}"|\\b(?:tr|t)\\(\\s*["']${esc}(?:##[^"']*)?["']|title = "${esc}"|\\blabel: ["']${esc}["']`).test(files), `${page}: “${label}” is not shown in web/`);
      }
});

test("every entry not on all three apps says why", () => {
  const missing: string[] = [];
  const check = (what: string, e: { on?: Platform[]; why?: string }) => {
    if (e.on && !ALL.every((p) => e.on!.includes(p)) && !e.why) missing.push(what);
  };
  check("profile", SETTINGS_SPEC.profile);
  for (const s of SETTINGS_SPEC.sections) check(`section ${s.id}`, s);
  for (const [page, blocks] of Object.entries(SETTINGS_SPEC.pages))
    for (const b of blocks) {
      check(`${page} › ${b.title || "(top)"}`, b);
      // A row of a block that is not on every app says why through its block.
      for (const r of b.rows) check(`${page} › ${r.label}`, b.why ? { ...r, why: b.why } : r);
    }
  assert.deepEqual(missing, []);
  for (const s of SETTINGS_SPEC.sections) assert.ok(SETTINGS_SPEC.groups.includes(s.group), `${s.id}: unknown group ${s.group}`);
  // A parent is a list row of the same group, and on every app its child is on.
  for (const s of SETTINGS_SPEC.sections.filter((x) => x.parent)) {
    const p = SETTINGS_SPEC.sections.find((x) => x.id === s.parent);
    assert.ok(p && !p.parent && p.group === s.group, `${s.id}: parent ${s.parent}`);
    for (const app of s.on) assert.ok(p!.on.includes(app), `${s.id}: on ${app} but its parent is not`);
  }
  assert.equal(new Set(SETTINGS_SPEC.sections.map((s) => s.id)).size, SETTINGS_SPEC.sections.length, "a section id twice");
});

test("every app offers the same account action and status for new tasks", () => {
  const { label, badge, on } = SETTINGS_SPEC.accountSelection;
  assert.deepEqual(on, ALL);
  const mobile = "../android/app/src/main/java/dev/taskdesk/mobile";
  for (const files of [
    ["ModelsPage.tsx", "ProviderAccounts.tsx", "dialogs.tsx"],
    ["../ios/Taskdesk/ProviderWizard.swift", "../ios/Taskdesk/AccountMenu.swift"],
    [mobile + "/ProviderWizardRules.kt", mobile + "/ui/SettingsPages.kt", mobile + "/SettingsRules.kt"],
  ]) {
    const source = files.map(src).join("\n");
    for (const text of [label, badge]) assert.ok(source.includes("tr('" + text + "')") || source.includes('tr("' + text + '")'), text);
  }
});
