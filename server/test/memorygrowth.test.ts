// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Goal E: wasm-build/memory-growth.mjs reads a grand tour's lines and says what grew and what never falls again; and the
// two expressions the tour asks the page answer, and never throw, on a page that lacks everything.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../../wasm-build/memory-growth.mjs', import.meta.url));
const TOUR = fileURLToPath(new URL('../../wasm-build/mp-scenarios/_grandtour.mjs', import.meta.url));
const JUDGE = fileURLToPath(new URL('../../wasm-build/tour-judge.mjs', import.meta.url));
const opts = { skip: existsSync(FILE) && existsSync(TOUR) ? false : 'wasm-build/ is not in this build context' };

test('an hour of tour lines: what never falls, what falls again, what is level', opts, async () => {
  const { readLog, growth, report } = await import(pathToFileURL(FILE).href);
  const { tourLine } = await import(pathToFileURL(JUDGE).href);
  const lines: string[] = [];
  for (let i = 0; i < 40; i++) {
    const min = +(i * 1.5).toFixed(1), home = i % 2 === 0;
    lines.push(`[s2069 12:00] ${tourLine({ stop: home ? 'Seyda Neen' : 'Vivec', min, places: i, cells: i * 9, frameMs: 9, draws: 400, heap: 1536, used: 500 + i * 4, js: home ? 200 + (i % 4) : 900, gpu: 300 })}`
      + `; census=cells:${2874 + i},refs:${27000 + i * 1000},luaMb:${i > 20 && i < 28 ? 60 : 30},pics:80,picMb:120,models:6,shapes:3,ground:9,solid:14,left:0 | holds tex 200, buf 40, sfs 48, files 9, state 30.5, sound ${i}`);
  }
  const all = readLog(['noise', ...lines, 'more noise'].join('\n'));
  assert.deepEqual([...all.keys()], ['s2069']);
  const g = growth(all.get('s2069'), 5), row = (k: string) => g.rows.find((r: { key: string }) => r.key === k);
  assert.equal(g.slots.length, 12);
  assert.ok(row('used').grew && !row('used').falls);
  assert.ok(Math.abs(row('used').perHour - 160) < 30, `4 MB in 1.5 min is 160 an hour, read ${row('used').perHour}`);
  assert.equal(row('js').grew, false, 'at home only: the 900 MB of Vivec is not in it');
  assert.equal(row('lua').grew, false); assert.equal(row('lua').falls, true);
  assert.equal(row('sfs').grew, false);
  assert.equal(row('tex').to, 200); assert.equal(row('state').to, 30.5);
  const text = report('s2069', all.get('s2069'));
  assert.match(text, /wasm heap in use, MB .*NEVER FALLS \(a high-water mark\)/);
  assert.match(text, /sounds decoded, MB .*NEVER FALLS, /);
});

test('server logs and [census] lines: clients apart, a new page starts anew, a wrong reading is left out', opts, async () => {
  const { readLog, report } = await import(pathToFileURL(FILE).href);
  const tel = (s: string, sec: number, used: number, js: number) => JSON.stringify({ ts: new Date(1e12 + sec * 1000).toISOString(), session: s,
    text: `[telemetry] fps=60 tier=low heapMb=1536 jsMb=${js} usedMb=${used} gpuMb=300 gpuBufMb=50 sfsLru=48/48 raw={}` });
  const all = readLog([tel('a', 0, 500, 100), tel('b', 5, 17592186044415, 90), tel('a', 1500, 700, 160),
    '[census] s2217-x.mjs a-1 so far: 5.1 min, Lua 37.1 MB, 2874 cells, 30008 refs, pictures 12 MB',
    '[census] s2217-x.mjs a-1 at the end: 5.4 min, Lua 38.9 MB, 2874 cells, 30008 refs, pictures 12 MB',
    '[census] s2217-x.mjs a-1 at the end: 1.4 min, Lua 12.9 MB, 2874 cells, 30008 refs, pictures 12 MB'].join('\n'));
  assert.deepEqual([...all.keys()], ['a', 'b', 's2217 a-1', 's2217 a-1 #2']);
  assert.equal(all.get('b')[0].v.used, undefined);
  assert.equal(all.get('a')[1].v.tex, 250);
  assert.match(report('x', all.get('s2217 a-1')), /Lua, MB .*37\.1 -> 38\.9, too short to say/);
});

test('what the tour asks the page', opts, () => {
  const src = readFileSync(TOUR, 'utf8'), expr = (n: string) => new RegExp(`const ${n} = \`([\\s\\S]*?)\`;`).exec(src)![1]!;
  assert.equal(new Function('window', `return ${expr('HOLDS')}`)({}), '{}', 'a page without any of it: nothing, no error');
  class BaseAudioContext { createBuffer(n: number, length: number) { return { numberOfChannels: n, length }; } }
  const win: Record<string, unknown> = { BaseAudioContext, WeakRef, omw: { state: { a: 'x' } } };
  assert.equal(new Function('window', 'BaseAudioContext', `return ${expr('HEAR')}`)(win, BaseAudioContext), 1);
  const kept = new BaseAudioContext().createBuffer(2, 1310720);
  const h = JSON.parse(new Function('window', 'omwGpuMem', 'StreamFS', 'Module', `return ${expr('HOLDS')}`)(win,
    { on: true, tex: 200 * 1048576, buf: 50 * 1048576 }, { stats: () => ({ cached: 48 }) }, { FS: { streams: [1, null, 1] } }));
  assert.equal(kept.length, 1310720);
  assert.deepEqual(h, { tex: 200, buf: 50, sfs: 48, files: 2, state: 0, sound: 10 });
});
