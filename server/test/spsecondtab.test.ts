// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1080: single player opened in a second tab. The first tab holds the lock on the saves, and
// the second waited for it inside its boot without a word: "Downloading the game engine" for ever.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const PLAY = join(import.meta.dirname, '..', '..', 'play');
const have = existsSync(join(PLAY, 'spsaves.js')) && existsSync(join(PLAY, 'index.html'));
const opts = have ? {} : { skip: 'play/ is not part of the server image' };

/** Web Locks as the browser has them: a second request waits until the first holder is gone. */
function locks() {
  const queue: Array<() => void> = [];
  let busy = false;
  const next = (): void => { busy = false; queue.shift()?.(); };
  return {
    request(_name: string, cb: (l: unknown) => Promise<unknown>) {
      return new Promise((res) => {
        const run = (): void => { busy = true; res(cb({})); };
        if (busy) queue.push(run); else run();
      });
    },
    closeFirstTab: next,
  };
}
type Saves = { holdRunning(s: string, l: unknown, onWait?: () => void): Promise<boolean>; sourceLabel(s: string): string };
function saves(): Saves {
  const g: Record<string, unknown> = { Promise, setTimeout, clearTimeout, Set, Map, Date };
  g.globalThis = g;
  vm.runInNewContext(readFileSync(join(PLAY, 'spsaves.js'), 'utf8'), g);
  return g.OmwSpSaves as Saves;
}

test('1080: a tab that has to wait for another one says so, and one that need not never does', opts, async () => {
  const S = saves(), L = locks();
  let said = 0;
  assert.equal(await S.holdRunning('mw', L, () => { said++; }), true);
  await new Promise((r) => setTimeout(r, 1300));
  assert.equal(said, 0, 'the first tab waits for nobody');
  let in2 = false;
  const second = S.holdRunning('mw', L, () => { said++; }).then((v) => { in2 = v; });
  await new Promise((r) => setTimeout(r, 1300));
  assert.equal(said, 1, 'the second tab is told');
  assert.equal(in2, false);
  L.closeFirstTab();
  await second;
  assert.equal(in2, true, 'and starts by itself when the first is gone');
});

test('1080: the loading screen names the other tab, keeps saying it over the downloads, and stops when it is in', opts, async () => {
  const html = readFileSync(join(PLAY, 'index.html'), 'utf8');
  const cut = /\/\*SPTAB\*\/([\s\S]*?)\/\*END SPTAB\*\//.exec(html);
  assert.ok(cut, 'the page has a way to say it');
  let shown = '';
  const ticks: Array<() => void> = [];
  const win = { OmwSpSaves: saves(), __omwSpSource: 'mw', __omwLoading: { set: (_p: unknown, a: string, b: string) => { shown = `${a} | ${b}`; } } };
  const wait = new Function('window', 'setInterval', 'clearInterval', 'append', `${cut[1]}\nreturn __spTabWait;`)(
    win, (f: () => void) => ticks.push(f), () => { ticks.length = 0; }, () => {}) as { on(): void; off(): void };
  wait.on();
  assert.match(shown, /^Morrowind is open in another tab \| .*[Cc]lose/);
  shown = 'Downloading the game engine | 185 MB received.';
  for (const t of ticks) t();
  assert.match(shown, /another tab/, 'a download line does not wipe it');
  wait.off();
  assert.equal(ticks.length, 0);
  assert.doesNotMatch(shown, /another tab/);
});
