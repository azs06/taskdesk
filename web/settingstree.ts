// One Settings for every Taskdesk app (web/settings.cases.json, `.claude/rules/settings-parity.md`): the groups, the
// sections in their order and their labels come from the shared spec; the web adds only what is its own at run time
// (a state, a key, a section hidden on this kind of install). An app may hide an entry, never move or rename it.
// settingstree.test.ts checks this list and SETTINGS_INDEX (web/settingssearch.ts) against the spec; the iPhone
// (ios/Taskdesk/SettingsTree.swift) and Android (android/.../SettingsTree.kt) check theirs against the same file.
import spec from "./settings.cases.json" with { type: "json" };
import type { SettingsId, SettingsSection } from "./Settings.tsx";

export type Platform = "web" | "ios" | "android";
export type SpecEntry = { on: Platform[]; why?: string };
/** `parent`: a page inside that section (its row is on the parent's page), not a row of the list. */
export type SpecSection = SpecEntry & { id: string; label: string; group: string; parent?: string };
/** A row without `on` is on every app. */
export type SpecRow = { label: string; on?: Platform[]; why?: string };
export type SpecGroup = { title: string; rows: SpecRow[]; on?: Platform[]; why?: string };
export type SettingsSpec = {
  accountSelection: SpecEntry & { label: string; badge: string };
  groups: string[];
  profile: SpecEntry & { id: string; label: string; sub: string };
  sections: SpecSection[];
  pages: Record<string, SpecGroup[]>;
};

/** Settings › App › Help › Privacy policy, the same page on every app. */
export const PRIVACY_URL = "https://taskdesk.dev/privacy.html";

export const SETTINGS_SPEC = spec as SettingsSpec;

const shownOn = (e: { on?: Platform[] }, p: Platform) => !e.on || e.on.includes(p);

/** The sections of one app, in the spec's order (the profile card is not one of them), the pages inside another
 *  section (`parent`) included. */
export function specSections(p: Platform): SpecSection[] {
  return SETTINGS_SPEC.sections.filter((s) => shownOn(s, p));
}

/** The rows of the list itself on one app: the sections without a parent. */
export function specListSections(p: Platform): SpecSection[] {
  return specSections(p).filter((s) => !s.parent);
}

/** A page's blocks on one app, each with its title ("" for the block without one) and its row labels in order. */
export function specPage(page: string, p: Platform): { title: string; rows: string[] }[] {
  return (SETTINGS_SPEC.pages[page] ?? []).filter((g) => shownOn(g, p)).map((g) => ({ title: g.title, rows: g.rows.filter((r) => shownOn(r, p)).map((r) => r.label) }));
}

/** The web's translation key of a spec label where the plain English key means something else elsewhere
 *  ("Voice" the section, "Keys" the API keys). Its English (before ##) is the spec label. */
const KEY: Record<string, string> = { voice: "Voice##settings section", secrets: "Keys##api keys" };
export const labelKey = (id: string, label: string) => KEY[id] ?? label;

/** What the web adds to a spec section at run time: its own id (Connectors is `logins` with several people), a state,
 *  a key, or a place as a tab of another section (the phone app in Places). Never a label or a group. */
export type SectionExtra = Omit<Partial<SettingsSection>, "label" | "group">;
/** A page inside a section (a messenger in Personal assistant, GitHub in Connectors): not in the list itself. */
export type ChildSection = Omit<SettingsSection, "group" | "parent"> & { group?: string };

/**
 * The web's Settings list: the profile card, then every spec section of the web in the spec's order, each right
 * followed by its child pages. `extra[id] === false` hides a section here (a runtime condition), an object adds what
 * the web shows with it. A spec section with a `parent` is a page inside that section (`parent` set, so not in the
 * list); it goes when its parent is hidden. `tr` translates (identity in tests).
 */
export function webSettingsSections(tr: (key: string) => string, extra: Partial<Record<string, SectionExtra | false>>, children: Partial<Record<string, ChildSection[]>> = {}): SettingsSection[] {
  const out: SettingsSection[] = [];
  const pr = SETTINGS_SPEC.profile;
  const first = SETTINGS_SPEC.groups[0];
  if (extra[pr.id] !== false) out.push({ id: pr.id as SettingsId, label: tr(labelKey(pr.id, pr.label)), group: first, ...(extra[pr.id] || {}) });
  const ids: Record<string, SettingsId> = {};
  for (const s of specSections("web")) {
    const x = extra[s.id];
    if (x === false) continue;
    if (s.parent && !ids[s.parent]) continue;
    const id = (x?.id ?? s.id) as SettingsId;
    ids[s.id] = id;
    out.push({ ...(x || {}), id, label: tr(labelKey(s.id, s.label)), group: s.group, ...(s.parent ? { parent: ids[s.parent] } : {}) });
    for (const c of children[s.id] ?? []) out.push({ ...c, group: s.group, parent: id });
  }
  return out;
}

/** The spec's id of a web section id (with several people Connectors is `logins`). */
export const specIdOf = (id: SettingsId): string => (id === "logins" ? "connectors" : id);
