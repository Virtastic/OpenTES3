// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-671 (s405 on 177300fd and 1d545cd5): "no click on ChargenRace's OK button closed it" while
// uiMode read ChargenRace. Once Jiub's name is in, the boat guard's CharGenWalkNPC puts up the
// interactive MessageBox "...move...", "Ok", which is modal: over the hooked race window it takes
// every click, and the uiMode mirror does not show a box over a mode. The chargen helper now
// answers the box (bot:msgbox, the button's own click) before a window and between click rounds.
// A fake client: a modal box swallows clicks; OK closes a window only without a box over it.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const LIB = join(ROOT, 'wasm-build', 'mp-scenarios', '_dayone.mjs');
const opts = existsSync(LIB) ? {} : { skip: 'wasm-build/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const SIZES: Record<string, { w: number; h: number }> = {
  ChargenRace: { w: 640, h: 433 }, ChargenClassPick: { w: 491, h: 316 }, ChargenBirth: { w: 527, h: 378 },
};
const BOX = '^ActionForward and ^ActionBack move forward and back.';

/** `boxOn`: when the walk guard's box comes up: 'before' (already up), 'open:<Mode>' (as that
 *  window opens), or null. `hook`: whether the engine has bot:msgbox (TEST_HOOKS, OT3-626). */
function fakeClient(boxOn: string | null, hook = true) {
  const state: Record<string, unknown> = { uiMode: 'none' };
  let box: string | null = boxOn === 'before' ? BOX : null;
  let seq = 0;
  const clicks: string[] = [];
  const cmds: string[] = [];
  const canvas = { width: 1280, height: 720, getBoundingClientRect: () => ({ left: 0, top: 0, width: 1280, height: 720 }) };
  const document = { getElementById: () => canvas };
  const evalIn = (expr: string): unknown => new Function('window', 'document', `return (${expr});`)({ omw: { state } }, document);
  const report = (cmd: string, extra: Record<string, unknown>) => { state.bot = JSON.stringify({ seq: ++seq, cmd, ...extra }); };
  return {
    name: 'new-a', state, clicks, cmds, boxUp: () => box !== null,
    async cmd(c: string) {
      cmds.push(c);
      const ui = /^ui:(\w+)$/.exec(c);
      if (ui) { state.uiMode = ui[1]; if (boxOn === `open:${ui[1]}`) box = BOX; return; }
      if (!c.startsWith('bot:')) return;
      if (!hook) return report(c, { ok: false, result: 'bad-command' });
      if (c === 'bot:msgbox') return report(c, { ok: true, msgbox: box !== null, msgboxText: box ?? '', msgboxButtons: box ? ['Ok'] : [] });
      const n = /^bot:msgbox:(\d+)$/.exec(c);
      if (n && box) { box = null; return report(c, { ok: true, msgbox: false, msgboxText: '', msgboxButtons: [] }); }
      report(c, { ok: false, result: 'no-msgbox' });
    },
    async eval(expr: string) { return evalIn(expr.replace(/;\s*'cleared';?\s*$/, '')); },
    async waitFor(expr: string, _ms: number, label: string) { if (!evalIn(expr)) throw new Error(`timeout waiting for ${label}`); },
    async key() {},
    async clickAt(x: number, y: number) {
      const mode = String(state.uiMode);
      const win = SIZES[mode];
      if (!win) return;
      const wx = x - Math.floor((1280 - win.w) / 2), wy = y - Math.floor((720 - win.h) / 2);
      clicks.push(`${mode}@${Math.round(wx)},${Math.round(wy)}${box ? ' (box)' : ''}`);
      if (box) return; // the modal box takes it
      // OK: the race window's right-aligned HBox (OK 590-630 x 399-423), the others' bottom-right corner.
      const ok = mode === 'ChargenRace' ? wx >= 590 && wx <= 630 && wy >= 399 && wy <= 423 : wx >= win.w - 40 && wy >= win.h - 30;
      if (ok) state.uiMode = 'none';
    },
  };
}

const ctx = () => { const logs: string[] = []; return { logs, log: (l: string) => logs.push(l), sleep: async () => {} }; };

test('a tutorial box already up is answered before the race window, and every OK then closes its window', opts, async () => {
  const { chargenPicks }: Any = await import(LIB);
  const c = fakeClient('before');
  const x = ctx();
  await chargenPicks(x, c, 0);
  assert.equal(c.boxUp(), false);
  assert.ok(c.cmds.includes('bot:msgbox:0'), 'the box\'s Ok was pressed');
  assert.ok(c.cmds.indexOf('bot:msgbox:0') < c.cmds.indexOf('ui:ChargenRace'), 'before the race window opened');
  assert.equal(c.clicks.filter((k) => k.includes('(box)')).length, 0, 'no click went into the box');
  assert.equal(c.state.uiMode, 'none');
  assert.ok(x.logs.some((l) => l.includes('a message box is up')), 'the answer is logged');
});

test('a box that comes up over the open race window is answered and the window is clicked again', opts, async () => {
  const { chargenPicks }: Any = await import(LIB);
  const c = fakeClient('open:ChargenRace');
  await chargenPicks(ctx(), c, 0);
  assert.ok(c.clicks.some((k) => k.startsWith('ChargenRace') && k.includes('(box)')), 'the first round met the box');
  assert.equal(c.boxUp(), false);
  assert.equal(c.state.uiMode, 'none', 'the race, class and sign windows all closed');
});

test('without a box the helper only reads (no press), and an engine without the hook still clicks', opts, async () => {
  const { chargenPicks }: Any = await import(LIB);
  const c = fakeClient(null);
  await chargenPicks(ctx(), c, 0);
  assert.ok(!c.cmds.some((k) => /^bot:msgbox:\d+$/.test(k)), 'nothing pressed when no box is up');
  const old = fakeClient(null, false);
  await chargenPicks(ctx(), old, 0);
  assert.equal(old.state.uiMode, 'none');
});

test('a box the hook cannot answer fails the step and names the box', opts, async () => {
  const { chargenPicks }: Any = await import(LIB);
  const c = fakeClient('open:ChargenRace', false);
  await assert.rejects(chargenPicks(ctx(), c, 0), /no click on ChargenRace's OK button closed it.*message box on screen/s);
});
