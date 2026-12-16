import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { buttonClass, iconButtonClass, badgeClass, noticeClass, BUTTON_VARIANTS, BUTTON_SIZES, BADGE_TONES, NOTICE_TONES, ICON_BUTTON_SIZES, DOT_TONES, dotClass, PROGRESS_TONES, PROGRESS_SIZES, progressClass, emptyClass, chipClass, menuClass, cardClass, countClass, statusMarkClass, iconRowClass, sidebarRowClass, COUNT_TONES, SIDEBAR_ROW_SIZES, STATUS_STATES, STATUS_MARK_SIZES, ICON_SIZES } from "./classes.ts";

test("buttonClass: the classes web/styles.css styles", () => {
  assert.equal(buttonClass(), "btn");
  assert.equal(buttonClass("primary"), "btn primary");
  assert.equal(buttonClass("ghost", "sm"), "btn ghost sm");
  assert.equal(buttonClass("danger-solid", "lg", "x"), "btn danger solid lg x");
});

test("iconButtonClass and badgeClass", () => {
  assert.equal(iconButtonClass(), "icon-btn");
  assert.equal(iconButtonClass("sm", { on: true, danger: true }), "icon-btn sm on danger");
  assert.equal(iconButtonClass("sm", {}, "bp-x"), "icon-btn sm bp-x");
  assert.deepEqual(ICON_BUTTON_SIZES, ["sm", "md"]);
  assert.equal(badgeClass(), "badge");
  assert.equal(badgeClass("ok"), "badge ok");
  assert.equal(badgeClass("warn", "x", "sm"), "badge warn sm x");
});

test("every variant, size and tone has its CSS rule", () => {
  const dir = new URL("../css/", import.meta.url);
  const css = [fs.readFileSync(new URL("../styles.css", import.meta.url), "utf8"), ...fs.readdirSync(dir).filter((f) => f.endsWith(".css")).map((f) => fs.readFileSync(new URL(f, dir), "utf8"))].join("\n");
  const has = (sel: string) => css.includes(sel);
  for (const v of BUTTON_VARIANTS) if (v !== "outline") assert.ok(has("." + buttonClass(v).split(" ").join(".")), buttonClass(v));
  for (const s of BUTTON_SIZES) if (s !== "md") assert.ok(has(`.btn.${s}`), `.btn.${s}`);
  for (const t of BADGE_TONES) if (t !== "neutral") assert.ok(has(`.badge.${t}`), `.badge.${t}`);
  for (const t of NOTICE_TONES) assert.ok(has(`.notice.${t}`), `.notice.${t}`);
  for (const t of DOT_TONES) assert.ok(has(`.dot.${t}`), `.dot.${t}`);
  for (const t of PROGRESS_TONES) if (t !== "neutral") assert.ok(has(`.progress.${t}`), `.progress.${t}`);
  for (const c of ["on", "sm", "square"]) assert.ok(has(`.chip-btn.${c}`), `.chip-btn.${c}`);
  assert.ok(has(".icon-btn.glass"), ".icon-btn.glass");
  for (const c of ["sm", "interactive", "selected"]) assert.ok(has(`.card.${c}`), `.card.${c}`);
  for (const c of [".menu,", ".menu.up", ".menu-sep", ".menu-group", ".menu-label"]) assert.ok(has(c), c);
  for (const c of ["sm", "center", "boxed", "page"]) assert.ok(has(`.empty.${c}`), `.empty.${c}`);
  for (const z of PROGRESS_SIZES) if (z !== "md") assert.ok(has(`.progress.${z}`), `.progress.${z}`);
  for (const z of ICON_BUTTON_SIZES) if (z !== "md") assert.ok(has(`.icon-btn.${z}`), `.icon-btn.${z}`);
  for (const t of COUNT_TONES) if (t !== "neutral") assert.ok(has(`.count.${t}`), `.count.${t}`);
  assert.ok(has(".smark.lg"), ".smark.lg");
  for (const t of ["question", "error", "passkey", "working", "ok"]) assert.ok(has(`.smark[data-state="${t}"]`), t);
  for (const z of ICON_SIZES) assert.ok(has(`.icon.s${z} > svg`), `.icon.s${z}`);
  assert.ok(has(".icon-row.wrap > .icon-row-lead"), ".icon-row.wrap");
  for (const c of [".side-row ", ".side-row.sm", ".side-row.sel", ".side-row.open"]) assert.ok(has(c), c);
});

test("countClass, statusMarkClass, iconRowClass", () => {
  assert.equal(countClass(), "count");
  assert.equal(countClass("strong", "x"), "count strong x");
  assert.equal(statusMarkClass(), "smark");
  assert.equal(statusMarkClass(20, "x"), "smark lg x");
  assert.deepEqual(STATUS_MARK_SIZES, [16, 20]);
  assert.deepEqual(ICON_SIZES, [12, 16, 20]);
  assert.ok(STATUS_STATES.includes("done") && STATUS_STATES.includes("working"));
  assert.equal(iconRowClass(), "icon-row");
  assert.equal(iconRowClass(true, "x"), "icon-row wrap x");
});

test("noticeClass: a tone always, inline for text alone", () => {
  assert.equal(noticeClass(), "notice neutral");
  assert.equal(noticeClass("danger", true), "notice danger inline");
  assert.equal(noticeClass("info", false, "mrow"), "notice info mrow");
  assert.deepEqual(NOTICE_TONES, ["neutral", "info", "warn", "danger"]);
});

test("dotClass: a tone, small and pulsing when asked", () => {
  assert.equal(dotClass(), "dot muted");
  assert.equal(dotClass("ok", "sm", true, "x"), "dot ok sm pulse x");
});

test("progressClass: tone, size and the moving shine", () => {
  assert.equal(progressClass(), "progress neutral");
  assert.equal(progressClass("ok", "sm", true, "sc-bar"), "progress ok sm moving sc-bar");
});

test("emptyClass: size and layout flags", () => {
  assert.equal(emptyClass(), "empty");
  assert.equal(emptyClass("sm", { center: true, boxed: true }, "x"), "empty sm center boxed x");
  assert.equal(emptyClass("md", { page: true }), "empty page");
});

test("iconButtonClass: glass", () => {
  assert.equal(iconButtonClass("md", { glass: true }, "x"), "icon-btn glass x");
});

test("cardClass: size, interactive, selected", () => {
  assert.equal(cardClass(), "card");
  assert.equal(cardClass("sm", { interactive: true, selected: true }, "x"), "card sm interactive selected x");
});

test("menuClass: up and extra", () => {
  assert.equal(menuClass(), "menu");
  assert.equal(menuClass(true, "side-sort-menu"), "menu up side-sort-menu");
});

test("chipClass: picked, size and square", () => {
  assert.equal(chipClass(), "chip-btn");
  assert.equal(chipClass(true, "sm", true, "x"), "chip-btn on sm square x");
});

test("sidebarRowClass: size, selected and open", () => {
  assert.deepEqual(SIDEBAR_ROW_SIZES, ["sm", "md"]);
  assert.equal(sidebarRowClass(), "side-row");
  assert.equal(sidebarRowClass({ selected: true }, "todos-head"), "side-row sel todos-head");
  assert.equal(sidebarRowClass({ size: "sm", open: true }), "side-row sm open");
});
