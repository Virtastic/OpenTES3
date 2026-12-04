// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-999: s304 was FLAKY on 01d9ab99, "timeout (60000ms) waiting for: the save survived the
// reboot": F5, one __omwSync and a fixed 2 s, then a navigation, and the rebooted demo had no
// save. FS.syncfs is asynchronous and a navigation aborts the IndexedDB transaction it has open
// (the failure OT3-753 fixed in s300). The page now says when the flush is idle
// (window.__omwSyncIdle, executed here against a fake FS), the single-player quit waits for it
// before it leaves, and s304 leaves the game page only once the store holds the quicksave.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const s304Url = new URL('../../wasm-build/mp-scenarios/s304-sp-load-order-prompt.mjs', import.meta.url);
const have = existsSync(indexUrl) && existsSync(s304Url);
const opts = have ? {} : { skip: 'play/ and wasm-build/ are not part of the server image' };
const html = have ? readFileSync(indexUrl, 'utf8') : '';
const s304 = have ? readFileSync(s304Url, 'utf8') : '';

type Win = {
  __omwSyncing: boolean; __omwSyncAgain: boolean;
  __omwSyncStats: { started: number; done: number; errors: number; lastMs: number };
  __omwSyncfs: () => void; __omwSyncIdle: (ms: number) => Promise<boolean>;
};
// The SYNCFS block run against a fake FS whose syncfs keeps its callbacks for the test to fire.
function page(): { win: Win; pending: Array<(err?: unknown) => void>; lines: string[] } {
  const m = /\/\*SYNCFS\*\/([\s\S]*?)\/\*END SYNCFS\*\//.exec(html);
  assert.ok(m, 'SYNCFS block present in play/index.html');
  const pending: Array<(err?: unknown) => void> = [];
  const lines: string[] = [];
  const win = {} as Win;
  const FS = { syncfs: (_populate: boolean, cb: (err?: unknown) => void) => { pending.push(cb); }, filesystems: { IDBFS: { dbs: {} } } };
  new Function('window', 'FS', 'append', m[1]!)(win, FS, (l: string) => lines.push(l));
  return { win, pending, lines };
}

test('sync idle: waits for the flush in flight and the one queued behind it, and times out on a stuck one', opts, async () => {
  const { win, pending } = page();
  assert.equal(await win.__omwSyncIdle(100), true, 'idle before any sync');
  win.__omwSyncfs();                        // the save hook's flush
  win.__omwSyncfs();                        // __omwSync while it runs: queued, not a second one
  assert.equal(pending.length, 1, 'one syncfs in flight at a time');
  assert.equal(await win.__omwSyncIdle(120), false, 'not idle while the first flush runs');
  let idle: boolean | undefined;
  const waiting = win.__omwSyncIdle(2000).then((v) => { idle = v; });
  pending.shift()!();                       // the first lands; the queued one starts
  assert.equal(pending.length, 1, 'the queued re-sync started');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(idle, undefined, 'still waiting: the queued flush has not landed');
  pending.shift()!();
  await waiting;
  assert.equal(idle, true, 'idle once both flushes landed');
  assert.equal(win.__omwSyncStats.started, 2);
  assert.equal(win.__omwSyncStats.done, 2);
  assert.equal(win.__omwSyncStats.errors, 0);
  assert.ok(win.__omwSyncStats.lastMs >= 0);
});

test('sync idle: a failed flush is counted and said, and still ends the wait', opts, async () => {
  const { win, pending, lines } = page();
  win.__omwSyncfs();
  pending.shift()!(new Error('QuotaExceededError'));
  assert.equal(await win.__omwSyncIdle(200), true);
  assert.equal(win.__omwSyncStats.errors, 1);
  assert.ok(lines.some((l) => /\[syncfs\].*QuotaExceeded/.test(l)), 'the error goes to the page log');
});

test('single-player quit leaves for the front page only after the flush is idle', opts, () => {
  const m = /window\.__omwOnQuit = function\(\)\{([\s\S]*?)\n \};/.exec(html);
  assert.ok(m, '__omwOnQuit found');
  const sp = m[1]!.slice(0, m[1]!.indexOf("append('[quit] engine exited — restarting')"));
  const wait = sp.indexOf('__omwSyncIdle(');
  assert.ok(wait >= 0, 'the single-player quit waits for __omwSyncIdle');
  assert.ok(wait < sp.indexOf("location.href = '/'"), 'and navigates after it');
  assert.match(sp, /\.then\(function\(idle\)\{[\s\S]*location\.href = '\/';/, 'the navigation is in the idle callback');
});

test('s304 leaves the game page only once IndexedDB holds the quicksave', opts, () => {
  const run = s304.slice(s304.indexOf('export default async function run'));
  const f5 = run.indexOf('c.key(F5)');
  const leave = run.indexOf("goTo(c, ctx, '/')");
  assert.ok(f5 > 0 && leave > f5, 'F5, then back to the front page');
  const between = run.slice(f5, leave);
  assert.match(between, /await savesInStore\(c, ctx\)/, 'the store is checked between the quicksave and the navigation');
  assert.doesNotMatch(between, /setTimeout\(function\(\)\{ r\('synced'\); \}, 2000\)/, 'no fixed 2 s after one sync');
  const fn = /async function savesInStore\([\s\S]*?\n\}/.exec(s304);
  assert.ok(fn, 'savesInStore defined');
  assert.match(fn[0], /fsSaves/, 'it takes every save in the running FS');
  assert.match(fn[0], /dbSaves/, 'and reads the store back');
  assert.match(fn[0], /have\[k\] === want\[k\]/, 'each at the same size');
  assert.match(fn[0], /__omwSync\(\)/, 'syncing again until it lands');
  assert.match(fn[0], /throw new Error\(`the quicksave never reached IndexedDB/, 'and fails there, not after the reboot');
  assert.match(s304, /listSaves\('demo'\)/, 'the store read is spsaves.js listSaves');
  assert.match(s304, /the save survived the reboot[\s\S]{0,200}catch \(e\)[\s\S]{0,300}IndexedDB \/omwsp\/demo holds/, 'a reboot that finds no save says what the store holds');
});

// OT3-1063 finding 089: a flush that failed (a full store) was said only in the page log, so a
// single-player game kept "saving" into memory and the next reload had none of the saves.
test('a failed flush is handed to the page (__omwSyncFailed), a good one too', opts, () => {
  const { win, pending } = page();
  const seen: unknown[] = [];
  (win as unknown as { __omwSyncFailed: (e: unknown) => void }).__omwSyncFailed = (e) => seen.push(e);
  win.__omwSyncfs();
  pending.shift()!(new Error('QuotaExceededError'));
  win.__omwSyncfs();
  pending.shift()!();
  assert.equal(seen.length, 2);
  assert.match(String(seen[0]), /QuotaExceeded/);
  assert.equal(seen[1], null, 'a flush that landed says so (ends the failing run)');
});

test('single player tells the player once per failing run of flushes, naming a full store', opts, () => {
  const m = /\/\*SPSYNCFAIL\*\/([\s\S]*?)\/\*END SPSYNCFAIL\*\//.exec(html);
  assert.ok(m, 'SPSYNCFAIL block present in play/index.html');
  const make = new Function(m[1]! + '\nreturn __spSyncFailedHandler;')() as (t: (s: string) => void) => (e: unknown) => void;
  const toasts: string[] = [];
  const h = make((s) => toasts.push(s));
  const quota = Object.assign(new Error('The quota has been exceeded.'), { name: 'QuotaExceededError' });
  h(quota); h(quota); h(quota);
  assert.equal(toasts.length, 1, 'said once, not on every flush');
  assert.match(toasts[0]!, /no space left/);
  assert.match(toasts[0]!, /not stored/);
  h(null);
  h(new Error('UnknownError'));
  assert.equal(toasts.length, 2, 'a new failing run after a good flush is said again');
  assert.match(toasts[1]!, /could not be stored/);
  assert.ok(/window\.__omwSyncFailed = __spSyncFailedHandler\(__spToast\)/.test(html), 'wired in the single-player boot');
});
