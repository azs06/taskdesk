import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CLOSED, activeTab, hidePanel, keepOnly, closeTab, filePath, fileTab, instanceFor, instId, instKey, instOf, isNarrow, newTab, nextInstance, openTab, splitKey, toolOf, panelMode, readAll, setOne, showPanel, toggleTab, visibleTabs, writeAll, type PanelTabs, type TabId } from './paneltabs.ts';

const all = () => true;

test('open: a new tab goes to the end and shows; an open one only gets focus (no duplicate)', () => {
  let s = openTab(CLOSED, 'local-browser');
  s = openTab(s, 'changes');
  assert.deepEqual(s, { tabs: ['local-browser', 'changes'], active: 'changes', open: true });
  s = openTab(s, 'local-browser');
  assert.deepEqual(s.tabs, ['local-browser', 'changes']);
  assert.equal(s.active, 'local-browser');
  s = openTab(s, fileTab('a/b.md'));
  assert.deepEqual(s.tabs, ['local-browser', 'changes', 'file:a/b.md']);
  assert.equal(filePath(s.active!), 'a/b.md');
  assert.equal(filePath('changes'), null);
});

test('close: the right neighbour shows, else the left one; the last tab closes the panel', () => {
  const s: PanelTabs = { tabs: ['local-browser', 'changes', 'details'], active: 'changes', open: true };
  assert.equal(closeTab(s, 'changes').active, 'details');
  assert.equal(closeTab({ ...s, active: 'details' }, 'details').active, 'changes');
  // Closing another tab keeps the one on screen.
  assert.equal(closeTab(s, 'local-browser').active, 'changes');
  assert.deepEqual(closeTab(s, 'terminal'), s);
  const one = openTab(CLOSED, 'files');
  assert.deepEqual(closeTab(one, 'files'), { tabs: [], active: null, open: false });
});

test('toggle: a key closes its tab only when that tab is on screen, else opens or focuses it', () => {
  const s: PanelTabs = { tabs: ['local-browser', 'details'], active: 'details', open: true };
  assert.equal(toggleTab(s, 'local-browser', 'details').active, 'local-browser');
  assert.deepEqual(toggleTab(s, 'details', 'details').tabs, ['local-browser']);
  assert.equal(toggleTab(s, 'terminal', 'details').active, 'terminal');
});

test('visible tabs: only tools that are there; the docked browser is added at the end once', () => {
  const s: PanelTabs = { tabs: ['local-browser', 'browser', 'terminal'], active: 'terminal', open: true };
  const noTerm = (id: TabId) => id !== 'terminal';
  assert.deepEqual(visibleTabs(s, noTerm, ['browser']), ['local-browser', 'browser']);
  assert.deepEqual(visibleTabs({ ...s, tabs: ['local-browser'] }, all, ['browser']), ['local-browser', 'browser']);
  assert.deepEqual(visibleTabs({ ...s, tabs: ['local-browser'] }, (id) => id !== 'browser', ['browser']), ['local-browser']);
});

test('active tab: the kept one when it shows, else the newest that shows', () => {
  const s: PanelTabs = { tabs: ['local-browser', 'changes'], active: 'terminal', open: true };
  assert.equal(activeTab(s, ['local-browser', 'changes']), 'changes');
  assert.equal(activeTab({ ...s, active: 'local-browser' }, ['local-browser', 'changes']), 'local-browser');
  assert.equal(activeTab(s, []), null);
});

test('panel mode: tabs, the launcher alone, or no column', () => {
  assert.equal(panelMode(CLOSED, []), null);
  assert.equal(panelMode(showPanel(CLOSED), []), 'empty');
  assert.equal(panelMode(openTab(CLOSED, 'local-browser'), ['local-browser']), 'tabs');
  // A task whose only tab is gone for now (the browser closed): no column, no launcher.
  assert.equal(panelMode(openTab(CLOSED, 'browser'), []), null);
  // The docked browser shows on a task without a panel of its own.
  assert.equal(panelMode(CLOSED, ['browser']), 'tabs');
  // Hidden by the person: no column until the next open, which brings the tabs back.
  const hidden = hidePanel(openTab(CLOSED, 'local-browser'));
  assert.equal(panelMode(hidden, ['local-browser', 'browser']), null);
  assert.deepEqual(showPanel(hidden), openTab(CLOSED, 'local-browser'));
  assert.equal(panelMode(openTab(hidden, 'files'), ['local-browser', 'files']), 'tabs');
});

test('narrow tools take the details width', () => {
  assert.equal(isNarrow('details'), true);
  assert.equal(isNarrow('jobs'), true);
  assert.equal(isNarrow('local-browser'), false);
  assert.equal(isNarrow(null), false);
});

test('storage: broken data is dropped, duplicates and unknown tabs go, the newest tasks stay', () => {
  assert.deepEqual([...readAll(null)], []);
  assert.deepEqual([...readAll('not json')], []);
  assert.deepEqual([...readAll('[1]')], []);
  const got = readAll(JSON.stringify({ a: { tabs: ['local-browser', 'local-browser', 'nope', 'file:', 'file:x'], active: 'nope' }, b: { tabs: [], open: true }, c: 5, d: { tabs: ['files'], active: 'files', open: false } }));
  assert.deepEqual(Object.fromEntries(got), { a: { tabs: ['local-browser', 'files'], active: 'files', open: true }, b: { tabs: [], active: null, open: true }, d: { tabs: ['files'], active: 'files', open: false } });
  let many = new Map<string, PanelTabs>();
  for (let i = 0; i < 5; i++) many = setOne(many, `t${i}`, openTab(CLOSED, 'local-browser'));
  many = setOne(many, 't0', openTab(CLOSED, 'files'));
  assert.deepEqual([...readAll(writeAll(many, 3)).keys()], ['t3', 't4', 't0']);

  // An all-digit task id keeps its place (a plain object would put it first, and it would be dropped first).
  assert.deepEqual([...readAll(writeAll(setOne(many, '12345678', CLOSED), 2)).keys()], ['t0', '12345678']);
});

test('keep only: tools that cannot show go; with none left the panel closes, so + shows the launcher', () => {
  const s: PanelTabs = { tabs: ['details', 'files'], active: 'files', open: true };
  const noDetails = (id: TabId) => id !== 'details';
  assert.deepEqual(keepOnly(s, noDetails), { tabs: ['files'], active: 'files', open: true });
  assert.equal(keepOnly(s, all), s);
  const left = keepOnly(closeTab(s, 'files'), noDetails);
  assert.deepEqual(left, CLOSED);
  assert.equal(panelMode(showPanel(left), []), 'empty');
});

test('several tabs of one tool: "+" always adds a new one with the lowest free number', () => {
  let s = newTab(CLOSED, 'local-browser');
  assert.deepEqual(s, { tabs: ['local-browser'], active: 'local-browser', open: true });
  s = newTab(s, 'local-browser');
  s = newTab(s, 'files');
  s = newTab(s, 'local-browser');
  assert.deepEqual(s.tabs, ['local-browser', 'local-browser~2', 'files', 'local-browser~3']);
  assert.equal(s.active, 'local-browser~3');
  // A closed tab's number comes free again, and the new tab still goes to the end.
  s = closeTab(s, 'local-browser~2');
  assert.equal(nextInstance(s, 'local-browser'), 'local-browser~2');
  assert.deepEqual(newTab(s, 'local-browser').tabs, ['local-browser', 'files', 'local-browser~3', 'local-browser~2']);
  // Without the first one, the next new tab is the first again.
  assert.equal(nextInstance(closeTab(s, 'local-browser'), 'local-browser'), 'local-browser');
});

test('tool, number and state key of a tab', () => {
  assert.equal(toolOf('local-browser~3'), 'local-browser');
  assert.equal(toolOf('terminal'), 'terminal');
  assert.equal(toolOf(fileTab('a/b~2.md')), 'files');
  assert.equal(instOf('local-browser'), 1);
  assert.equal(instOf('files~2'), 2);
  assert.equal(instOf(fileTab('a~5')), 1);
  assert.equal(instId('files', 1), 'files');
  assert.equal(instId('files', 4), 'files~4');
  // The first tab keeps the task's own key, so state kept before several tabs stays valid.
  assert.equal(instKey('abc123', 'local-browser'), 'abc123');
  assert.equal(instKey('abc123', 'local-browser~2'), 'abc123~2');
  assert.deepEqual(splitKey('abc123~2'), { taskId: 'abc123', n: 2 });
  assert.deepEqual(splitKey('abc123'), { taskId: 'abc123', n: 1 });
  assert.equal(isNarrow('details~2'), true);
  assert.equal(isNarrow('local-browser~2'), false);
});

test('keys and the agent act on the tool tab on screen, else the one shown last, else the first', () => {
  const s: PanelTabs = { tabs: ['local-browser', 'files', 'local-browser~2'], active: 'local-browser~2', open: true };
  assert.equal(instanceFor(s, 'local-browser'), 'local-browser~2');
  assert.equal(instanceFor({ ...s, active: 'files' }, 'local-browser'), 'local-browser');
  assert.equal(instanceFor({ ...s, active: 'files' }, 'local-browser', 'local-browser~2'), 'local-browser~2');
  // A last one that is closed no longer counts.
  assert.equal(instanceFor({ ...s, active: 'files' }, 'local-browser', 'local-browser~5'), 'local-browser');
  assert.equal(instanceFor(s, 'terminal'), 'terminal');
  // V while the second preview shows closes that one; F while it shows opens Files.
  assert.deepEqual(toggleTab(s, 'local-browser', 'local-browser~2').tabs, ['local-browser', 'files']);
  assert.equal(toggleTab(s, 'files', 'local-browser~2').active, 'files');
  // The plain id's toggle is as before.
  assert.deepEqual(toggleTab({ ...s, active: 'local-browser' }, 'local-browser', 'local-browser').tabs, ['files', 'local-browser~2']);
});

test('readAll keeps the tabs of several instances and drops broken ones', () => {
  const raw = JSON.stringify({ t1: { tabs: ['local-browser', 'local-browser~2', 'files~3', 'local-browser~1', 'local-browser~x', 'bogus~2', 'file:a.md'], active: 'files~3', open: true } });
  assert.deepEqual(readAll(raw).get('t1'), { tabs: ['local-browser', 'local-browser~2', 'files~3', 'files'], active: 'files~3', open: true });
});

test('the Side chat tool has one tab only: "+" focuses it, never a second one; a stored chat~2 is dropped', () => {
  const s = newTab(CLOSED, 'chat');
  assert.deepEqual(s.tabs, ['chat']);
  const again = newTab({ ...s, active: null }, 'chat');
  assert.deepEqual(again.tabs, ['chat']);
  assert.equal(again.active, 'chat');
  assert.equal(nextInstance(s, 'browser'), 'browser');
  const read = readAll(JSON.stringify([['t1', { tabs: ['chat', 'chat~2', 'files'], active: 'chat~2' }]]));
  assert.deepEqual(read.get('t1')?.tabs, ['chat', 'files']);
  assert.equal(read.get('t1')?.active, 'files');
});
