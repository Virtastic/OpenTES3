// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 2130: the Logs page with auto-refresh on. A search through everything the world has kept can take up to ten seconds,
// and the page started the next one every three, each of them taking turns from the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const app = readFileSync(join(import.meta.dirname, '..', 'web', 'app.js'), 'utf8');
const page = /async function pageLogs\([\s\S]*?\n\}\n/.exec(app)![0];

test('2130: auto-refresh waits for the answer before it asks again, and goes on after one that failed', async () => {
  const els = new Map<string, Record<string, unknown>>();
  const $ = (s: string) => { if (!els.has(s)) els.set(s, { value: '' }); return els.get(s); };
  const open: { ok: (v: unknown) => void; no: (e: Error) => void }[] = [];
  let tick = () => {}, most = 0, running = 0;
  const fromApi = () => { most = Math.max(most, ++running); return new Promise((ok, no) => open.push({ ok, no })).finally(() => running--); };
  const settle = () => new Promise((r) => setTimeout(r, 5));
  const html = () => '', raw = String;
  const run = new Function('$', 'fromApi', 'setInterval', 'clearInterval', 'setTitle', 'view', 'html', 'raw', 'esc', 'fromSelect', `let logFrom; ${page}; return pageLogs();`)(
    $, fromApi, (f: () => void) => { tick = f; return 1; }, () => {}, () => {}, () => ({}), html, raw, raw, () => '') as Promise<void>;
  open[0]!.ok({ entries: [] }); await run;
  ($('#logAuto') as { onchange: (e: unknown) => void }).onchange({ target: { checked: true } });
  for (let i = 0; i < 5; i++) tick();
  assert.deepEqual([open.length, most], [2, 1], 'five ticks, one question on its way');
  open[1]!.no(new Error('no answer')); await settle();
  tick(); assert.equal(open.length, 3, 'a question that failed does not end the refresh');
  open[2]!.ok({ entries: [] }); await settle();
});
