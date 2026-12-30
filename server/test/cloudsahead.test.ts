// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2654 (OT3-1065 pass 332): A STORM'S CLOUDS ARE READ IN THE FRAME IT BEGINS (SkyManager::setWeather). Two pieces of
// 2 MB were in no list: Morrowind.bsa's 4 (ash storm, blight) for a returning player, Bloodmoon.bsa's 48 (snow, blizzard).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';

const ROOT = join(import.meta.dirname, '..', '..');
const HTML = join(ROOT, 'play', 'index.html');
const DATA = process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata');
const skip = existsSync(HTML) ? false : 'play/ is not in this build context';
const noData = skip || (existsSync(join(DATA, 'Morrowind.bsa')) && existsSync(join(DATA, 'Bloodmoon.bsa')) ? false : 'no retail data');
const MB2 = 2 * 1024 * 1024;
const SNOW = ['textures/tx_bm_sky_snow.dds', 'textures/tx_bm_sky_blizzard.dds'];

/** What the page asks for when the engine names these files. */
function asked(text: string, mode: number): string[][] {
  const m = /__omwPrefetch: (function\(text, mode, who\)\{[\s\S]*?\n   \}),\n/.exec(readFileSync(HTML, 'utf8'));
  assert.ok(m, 'index.html: __omwPrefetch not found');
  const calls: string[][] = [], StreamFS = { prefetchPaths: (p: string[]) => { calls.push([...p]); return 1; } };
  vm.runInNewContext(`(${m[1]!})`, { window: { StreamFS }, StreamFS, location: { search: '' }, String, performance })(text, mode);
  return calls;
}

test('OT3-2654: the first thing of Solstheim brings the snow clouds along, by foot or from the Travel window; nothing else does', { skip }, () => {
  for (const mode of [0, 1, 2, 3, 4]) assert.deepEqual(asked('meshes/x/ex_bm_ice_01.nif\n', mode).at(-1), SNOW, `mode ${mode}`);
  assert.deepEqual(asked('meshes/x/ex_hlaalu_b_01.nif\n', 0), [['meshes/x/ex_hlaalu_b_01.nif']]);
});

test('OT3-2654: with the start\'s lists every weather\'s clouds are fetched ahead: neither start pays for the two names', { skip: noData }, async () => {
  const { bsaHead, bsaFiles } = await import(pathToFileURL(join(ROOT, 'wasm-build', 'mp-scenarios', '_bootset.mjs')).href);
  const html = readFileSync(HTML, 'utf8');
  const files = new Map<string, Map<string, { off: number; size: number }>>(['Morrowind.bsa', 'Bloodmoon.bsa'].map((a) => [a, new Map([...bsaFiles(bsaHead(join(DATA, a)))].map(([n, f]) => [n.replaceAll('\\', '/'), f]))]));
  const pieces = (a: string, name: string) => {
    const f = files.get(a)!.get(name);
    assert.ok(f, `${a}: ${name}`);
    return Array.from({ length: Math.floor((f.off + f.size - 1) / MB2) - Math.floor(f.off / MB2) + 1 }, (_, i) => Math.floor(f.off / MB2) + i);
  };
  const list = (flag: string, a: string) => {
    const at = html.indexOf(flag === '__omwNewGame' ? 'var NEW_GAME_SET = [' : `if (window.${flag}) startSet(`);
    return new RegExp(`'/mwdata/${a}', \\[([\\d,]+)\\]`).exec(html.slice(at, html.indexOf('].map(', at)))![1]!.split(',').map(Number);
  };
  const after = /prefetchPaths\(\[('scroll'[\s\S]*?)\]\.map/.exec(html)![1]!.replace(/\/\/.*$/gm, '');
  const clouds = [...after.matchAll(/'(tx_sky_\w+)'/g)].map((m) => `textures/${m[1]}.dds`);
  const extra = (flag: string, names: string[]) => [...new Set(names.flatMap((n) => pieces('Morrowind.bsa', n)))].filter((p) => !list(flag, 'Morrowind.bsa').includes(p)).sort();
  const before = clouds.filter((n) => !/ashstorm|blight/.test(n));
  assert.deepEqual([extra('__omwNewGame', before), extra('__omwNewGame', clouds)], [[1], [1]], 'a first visit: the two names add no piece');
  assert.deepEqual([extra('__omwBootRoom', before), extra('__omwBootRoom', clouds)], [[1], [1]], 'nor a returning start: piece 4 is on its list since OT3-1683');
  for (const flag of ['__omwNewGame', '__omwBootRoom']) {
    const have = new Set([...list(flag, 'Morrowind.bsa'), ...extra(flag, clouds)]);
    for (const n of files.get('Morrowind.bsa')!.keys()) if (/^textures\/tx_sky_\w+\.dds$/.test(n)) assert.ok(pieces('Morrowind.bsa', n).every((p) => have.has(p)), `${flag}: ${n}`);
    const snow = [...new Set(SNOW.flatMap((n) => pieces('Bloodmoon.bsa', n)))];
    assert.equal(snow.filter((p) => !list(flag, 'Bloodmoon.bsa').includes(p)).length, 1, `${flag}: Solstheim costs one piece`);
  }
});
