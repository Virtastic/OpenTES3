// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3695: Molag Amur's black rock was the only rock of the land without relief: its textures are called "lava", and
// NormalGen::classify leaves lava out. Lava that glows stays as it was. Every retail texture with "lava" in its name is on one side here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const LISTS = join(ROOT, 'openmw', 'files', 'data', 'materials');
const DATA = process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata');
const MASTERS = ['Morrowind', 'Tribunal', 'Bloodmoon'];
const opts = existsSync(LISTS) ? {} : { skip: 'openmw/ is not part of the server image' };
const retail = MASTERS.every((m) => existsSync(join(DATA, `${m}.bsa`))) ? opts : { skip: 'no Morrowind files here (OMW_MWDATA)' };
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const list = (file = 'materials.yaml') => readFileSync(join(LISTS, file), 'utf8');
/** The first rule that takes a texture's name, as Resource::MaterialTable::lookup does. */
const ruleOf = (name: string) => [...list().matchAll(/^ {2}- \{class: ([\w-]+), match: \[([\s\S]*?)\]\}/gm)].find((m) =>
  [...m[2]!.matchAll(/"([^"]+)"/g)].some((g) => new RegExp(`^${g[1]!.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(name)))?.[1];
const grain = (file: string) => [.../\ngrain:\n((?: {2}- \S+\n)+)/.exec(list(file))![1]!.matchAll(/- (\S+)/g)].map((m) => m[1]!);

const ROCK = ['tx_ma_lava03', 'tx_ma_lava05', 'tx_ma_lava05a', 'tx_ma_lava06a', 'tx_ma_lavaflow'];
const ROCK_BEFORE = ['tx_cavern_lavawall00', 'tx_ma_lavacrust', 'tx_ma_lavarock']; // stone since OT3-2510, without the grain
const GLOWS = ['tx_lava_alpha00', 'tx_lava_crust', 'tx_lava_molten', 'tx_lavacrust01', 'tx_lavacrust02', 'tx_lavaspark', 'tx_lavaspout_alpha00'];
// Cold too, and still flat: nobody has looked at them.
const FLAT = ['tx_ma_lava', 'tx_ma_lava02', 'tx_ma_lava04', 'tx_ma_lava06', 'tx_ma_lava07', 'tx_ma_lavaridge'];

test('the black rock is stone and has the grain of other rock', opts, () => {
  for (const n of [...ROCK, ...ROCK_BEFORE]) assert.equal(ruleOf(n), 'stone', n);
  for (const f of ['materials.yaml', 'materials-old.yaml']) for (const n of ROCK) assert.ok(grain(f).includes(n), `${n} in ${f}`);
  assert.equal(ruleOf('tx_ma_rock04'), undefined, 'its neighbour is stone by its name');
});

test('lava that glows has no relief, no grain and no wet shine', opts, () => {
  for (const n of [...GLOWS, ...FLAT]) {
    assert.ok([undefined, 'none'].includes(ruleOf(n)), `${n} = ${ruleOf(n)}`);
    assert.ok(!grain('materials.yaml').includes(n), n);
  }
  // No rule for them means the guess, which leaves "lava" out.
  assert.match(readFileSync(join(ROOT, 'openmw', 'components', 'resource', 'normalgen.cpp'), 'utf8'), /"water", "lava", "ocean"/);
  assert.match(list(), /\n {2}off: none\n/);
});

/** The mean colour of a DXT texture's largest picture, from the two end colours of each block. */
function meanColour(b: Buffer): [number, number, number] {
  const h = b.readUInt32LE(12), w = b.readUInt32LE(16), four = b.toString('latin1', 84, 88);
  assert.match(four, /^DXT[135]$/);
  const step = four === 'DXT1' ? 8 : 16, n = Math.ceil(w / 4) * Math.ceil(h / 4), sum: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < n; i++) for (const at of [0, 2]) {
    const c = b.readUInt16LE(128 + i * step + step - 8 + at);
    sum[0] += (c >> 11) * 255 / 31; sum[1] += (c >> 5 & 63) * 255 / 63; sum[2] += (c & 31) * 255 / 31;
  }
  return sum.map((v) => v / (2 * n)) as [number, number, number];
}

test('every retail texture called lava is on one side, and its colour agrees', retail, async () => {
  const { openArchives } = await import(join(ROOT, 'server', 'tools', 'mesh-cost.mjs')) as Any;
  const bsa = openArchives(MASTERS.map((m) => join(DATA, `${m}.bsa`)));
  try {
    const files = new Map<string, string>();
    for (const f of bsa.files.keys()) if (/^textures\\[^\\]*lava[^\\]*$/.test(f)) files.set(f.replace(/^.*\\/, '').replace(/\.\w+$/, ''), f);
    assert.deepEqual([...files.keys()].sort(), [...ROCK, ...ROCK_BEFORE, ...GLOWS, ...FLAT].sort());
    for (const [n, f] of files) {
      const buf = bsa.read(f);
      if (buf.toString('latin1', 0, 4) !== 'DDS ' || buf.toString('latin1', 84, 87) !== 'DXT') { assert.ok(GLOWS.includes(n), `${n} is no DXT picture`); continue; }
      const [r, , blue] = meanColour(buf);
      if (GLOWS.includes(n)) assert.ok(r > 2 * blue, `${n} glows red: ${r.toFixed()} against ${blue.toFixed()}`);
      else assert.ok(r < 1.25 * blue, `${n} is grey rock: ${r.toFixed()} against ${blue.toFixed()}`);
    }
  } finally { bsa.close(); }
});
