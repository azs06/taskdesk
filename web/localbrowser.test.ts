import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localBrowserTabName, mergeSeen, pageToOpen, TAB_NAME_MAX } from './localbrowser.ts';

test('a Local browser tab is named short, like a browser tab', () => {
  const n = (url: string, label = '') => localBrowserTabName({ url, label });
  assert.equal(n('https://www.google.com/search?q=pizza'), 'Google');
  assert.equal(n('https://mail.google.com/'), 'Google');
  assert.equal(n('https://www.bbc.co.uk/news'), 'Bbc');
  assert.equal(n('https://example.org/docs'), 'Example');
  assert.equal(n('http://localhost:5173/'), 'localhost:5173');
  assert.equal(n('/preview/abc/report.html', 'report.html'), 'report');
  assert.equal(n('taskdesk://netshare/0123456789abcdef', 'Automatic mode per chat (test instance)'), 'Automatic mode per chat');
  assert.equal(n('taskdesk://netshare/0123456789abcdef'), 'Shared page');
  const long = n('/preview/abc/x.pdf', 'Taskdesk-Cloud-Status-2026-12-15.pdf');
  assert.equal(long.length, TAB_NAME_MAX);
  assert.ok(long.endsWith('…'));
});

test('a long Preview tab name is never cut through an emoji', () => {
  const name = localBrowserTabName({ url: '/local-browser/abc/x.html', label: '📊'.repeat(20) });
  assert.doesNotMatch(name, /[\uD800-\uDBFF](?![\uDC00-\uDFFF])/);
});

test('mergeSeen: keeps what another window stored, newer time wins, adds the page just shown', () => {
  const other = JSON.stringify({ a: 50, b: 10 });
  assert.deepEqual(mergeSeen({ b: 20, c: 5 }, other, 'c', 30), { a: 50, b: 20, c: 30 });
  assert.deepEqual(mergeSeen({}, null, 'x', 1), { x: 1 });
  assert.deepEqual(mergeSeen({ x: 9 }, 'not json', 'x', 3), { x: 9 });
  assert.deepEqual(mergeSeen({}, JSON.stringify({ x: 'bad', y: 2 }), 'z', 1), { y: 2, z: 1 });
});

test('pageToOpen: a page shown once on this device does not open again', () => {
  const pages = [{ url: '/local-browser/t/w.widget.html', at: 100 }];
  assert.equal(pageToOpen(pages, undefined, 50)?.at, 100);
  const seen = mergeSeen({}, null, 'task', 100);
  assert.equal(pageToOpen(pages, seen.task, 50), null);
  // A new version of the page (the agent opened it again) opens once more.
  assert.equal(pageToOpen([{ ...pages[0], at: 200 }], seen.task, 50)?.at, 200);
});
