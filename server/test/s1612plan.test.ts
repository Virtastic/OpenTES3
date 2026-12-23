// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1697 (OT3-1065 T0+T1+T2): s1612's shape, its T0 line parser and its verdict. A strider trip
// after DWELL_S with the Travel window open must land with no unnamed slow read; ?pftravel=0 is the A/B.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const FILE = join(DIR, 's1612-travel-prefetch-strider.mjs');
const skip = existsSync(DIR) ? false : 'wasm-build/ is not in this build context';
type Load = { to: string; ms: number; sfsStallMs: number };
type Mod = {
  PASSES: string[];
  SLOW_MS: number;
  LOAD_MS_MAX: number;
  cellLoadsOf: (l: string[]) => Load[];
  slowOf: (rows: unknown[][]) => { slow: number; named: number; unnamed: number; unnamedFiles: string[] };
  SCREEN_WATCH: string;
  verdict: (p: { screen?: { gap: number; up: boolean | null }; cellLoad: Load | null; misses: { unnamed: number; unnamedFiles: string[] } }) => string | null;
};

test('s1612: one scenario of that id; window, dwell, click, T0 line, verdict on pf', { skip }, () => {
  assert.deepEqual(readdirSync(DIR).filter((f) => /^s1612-/.test(f)), ['s1612-travel-prefetch-strider.mjs']);
  const s = readFileSync(FILE, 'utf8');
  srcMatch(s, /&pftravel=0/);
  srcMatch(s, /T0 not in this build/);
  const pass = s.slice(s.indexOf('async function onePass'));
  const at = (x: string) => pass.indexOf(x);
  const order = [at('svc:open:Travel'), at('DWELL_S * 1000'), at('clickGui('), at('cellLoadsOf('), at('StreamFS.missLog(')];
  assert.ok(order.every((v, i) => v > 0 && (i === 0 || v > order[i - 1]!)), `out of order: ${order}`);
  srcMatch(s.slice(s.indexOf('export default async function run')), /p\.pass === 'pf'[\s\S]*verdict\(pf\)/);
});

test('s1612: T0 parser, slow-read split and verdict', { skip }, async () => {
  const m = await import(pathToFileURL(FILE).href) as Mod;
  assert.deepEqual(m.PASSES, ['pf', 'nopf']);
  assert.equal(m.SLOW_MS, 50);
  const loads = m.cellLoadsOf(['x', 'Info: [cell] load to=(-3,-2) ms=2140 sfsStallMs=310 nifMs=900 texMs=600 physMs=40',
    '[cell] load to=balmora, guild of mages ms=10 sfsStallMs=0']);
  assert.deepEqual(loads[0], { to: '(-3,-2)', ms: 2140, sfsStallMs: 310 });
  assert.deepEqual(loads[1], { to: 'balmora, guild of mages', ms: 10, sfsStallMs: 0 }, 'an interior name with spaces');
  const rows = [[1, 30, 'meshes/x/a.nif', 0, 10, 0], [2, 400, 'meshes/b/b_n_dark elf_m_skins.nif', 0, 10, 0], [3, 90, 'textures/t.dds', 0, 10, 1]];
  const s = m.slowOf(rows);
  assert.deepEqual([s.slow, s.named, s.unnamed], [2, 1, 1]);
  assert.deepEqual(s.unnamedFiles, ['b_n_dark elf_m_skins.nif']);
  assert.match(m.verdict({ cellLoad: null, misses: { unnamed: 0, unnamedFiles: [] } })!, /T0 not in this build/);
  assert.match(m.verdict({ cellLoad: loads[0]!, misses: s })!, /1 unnamed slow reads/);
  assert.match(m.verdict({ cellLoad: { ...loads[0]!, ms: m.LOAD_MS_MAX + 1 }, misses: { unnamed: 0, unnamedFiles: [] } })!, /limit/);
  const clean = { cellLoad: loads[0]!, misses: { unnamed: 0, unnamedFiles: [] } };
  assert.equal(m.verdict(clean), null);
  // OT3-3175: a freeze that began without the page's loading screen; a short trip needs none.
  assert.match(m.verdict({ ...clean, screen: { gap: 900, up: false } })!, /900 ms with no loading screen/);
  assert.equal(m.verdict({ ...clean, screen: { gap: 900, up: true } }), null);
  assert.equal(m.verdict({ ...clean, screen: { gap: 200, up: false } }), null);
  // The watch itself: frames at 0, 16, 32, the screen raised in the third, then a load of 5 s.
  let q: ((t: number) => void)[] = [];
  const cls = new Set(['hide']), el = { style: { display: 'none' }, classList: { contains: (c: string) => cls.has(c) } };
  const window: { __s1612?: unknown } = {};
  new Function('window', 'document', 'requestAnimationFrame', m.SCREEN_WATCH)(window, { getElementById: () => el }, (f: (t: number) => void) => q.push(f));
  for (const t of [16, 32, 48, 5048, 5064]) {
    if (t === 48) { el.style.display = ''; cls.delete('hide'); }
    const now = q; q = []; for (const f of now) f(t);
  }
  assert.deepEqual(window.__s1612, { gap: 5000, up: true });
});

test('s1612: the engine writes the line it reads', { skip: skip || (existsSync(join(ROOT, 'openmw')) ? false : 'openmw/ is not in this build context') }, () => {
  srcMatch(readFileSync(join(ROOT, 'openmw', 'apps', 'openmw', 'mwworld', 'scene.cpp'), 'utf8'),
    /"\[cell\] load to=" << mTo << " ms=" << static_cast<int>\(ms\)\s*<< " sfsStallMs="/);
});
