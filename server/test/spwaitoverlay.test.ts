// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1083: the waiting notice (play/waitoverlay.js) knew the online game only. A single player
// read "your character is saved and you rejoin where you were" beside a Reload button that dropped
// everything since the last save, and "You are offline" for the whole of a game that needs no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = new URL('../../play/waitoverlay.js', import.meta.url);
const opts = existsSync(src) ? {} : { skip: 'play/ is not part of the server image' };
type Node = { id?: string; textContent: string; style: { display?: string; cssText?: string }; click?: () => void };

/** The page with its poller: set what the network and the reads do, step the clock, read the notice. */
function page(mp: boolean) {
  let now = 1_000_000;
  let poll = (): void => {};
  let reloads = 0;
  const made: Node[] = [];
  const reads = { n: 0, sinceMs: 0, retries: 0, readErrors: 0 };
  const nav = { onLine: true };
  const g: Record<string, unknown> = {
    __omwSpSource: mp ? undefined : 'mw', navigator: nav, StreamFS: { waiting: () => reads }, location: { reload: () => { reloads++; } },
    Date: { now: () => now }, setInterval: (f: () => void) => { poll = f; }, addEventListener() {},
    document: {
      visibilityState: 'visible', addEventListener() {}, getElementById: () => null, body: { appendChild() {} },
      createElement: () => {
        const e: Node & Record<string, unknown> = { textContent: '', style: {}, setAttribute() {}, appendChild() {} };
        e.addEventListener = (_t: string, f: () => void) => { e.click = f; };
        made.push(e);
        return e;
      },
    },
  };
  g.globalThis = g;
  vm.runInNewContext(readFileSync(src, 'utf8'), g);
  const at = (i: number): Node | undefined => { const k = made.findIndex((e) => e.id === 'omw-wait'); return k < 0 ? undefined : made[k + i]; };
  return {
    g, reads, nav, reloads: () => reloads,
    step(ms: number) { now += ms; poll(); },
    text: () => (at(0)?.style.display === 'block' ? at(1)!.textContent : ''),
    button: () => at(0)?.style.display === 'block' && at(2)!.style.display !== 'none',
    press: () => at(2)!.click!(),
  };
}

test('1083: single player offline: nothing is said while the game needs nothing', opts, () => {
  const p = page(false);
  p.nav.onLine = false;
  for (let i = 0; i < 20; i++) p.step(10_000);
  assert.equal(p.text(), '');
  Object.assign(p.reads, { n: 1, sinceMs: 4000 }); // the hosted copy: a read waits for the network
  p.step(500);
  assert.match(p.text(), /You are offline\. The game will carry on when your connection returns/);
  for (let i = 0; i < 20; i++) p.step(10_000);
  assert.equal(p.button(), false, 'a reload without a network helps nobody and costs the progress');
  p.nav.onLine = true;
  Object.assign(p.reads, { n: 0, sinceMs: 0 });
  p.step(500); p.step(2000);
  assert.equal(p.text(), '');
});

test('1083: single player, lost data: no promise that anything is saved, and Reload asks first', opts, () => {
  const p = page(false);
  p.step(500);
  p.reads.readErrors = 1;
  p.step(500);
  assert.match(p.text(), /Save your game/);
  assert.doesNotMatch(p.text(), /is saved|rejoin/);
  assert.equal(p.button(), true);
  p.press();
  assert.equal(p.reloads(), 1);
  assert.notEqual(p.g.__omwAllowLeave, true, 'the unsaved-progress question stays on');
});

test('1083: online keeps its words and its reload', opts, () => {
  const p = page(true);
  p.nav.onLine = false;
  p.step(500);
  assert.match(p.text(), /You are offline/);
  p.step(100_000);
  assert.equal(p.button(), true);
  p.nav.onLine = true;
  p.reads.readErrors = 1;
  p.step(500);
  assert.match(p.text(), /your character is saved and you rejoin where you were/);
  p.press();
  assert.equal(p.g.__omwAllowLeave, true);
});
