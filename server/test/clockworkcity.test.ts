// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3707: half of the Clockwork City's walls had the material of weapons (a third of their highlight, because gear has its shine
// painted in) and its lead and pipes that of clay, all by their names. Every texture of its fourteen cells is on a side here. And
// wasm-build/material-kinds.mjs, the list of all retail textures whose material was meant for another kind of thing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const YAML = join(ROOT, 'openmw', 'files', 'data', 'materials', 'materials.yaml');
const TOOL = join(ROOT, 'wasm-build', 'material-kinds.mjs');
const DATA = process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata');
const opts = existsSync(YAML) && existsSync(TOOL) ? {} : { skip: 'openmw/ is not part of the server image' };
const retail = !('skip' in opts) && ['Morrowind', 'Tribunal', 'Bloodmoon'].flatMap((m) => [`${m}.esm`, `${m}.bsa`]).every((f) => existsSync(join(DATA, f)))
  ? {} : { skip: 'no Morrowind files here (OMW_MWDATA)' };
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const some = (stem: string, n: number, from = 0) => Array.from({ length: n }, (_, i) => `${stem}${String(i + from).padStart(2, '0')}`);

const METAL = [...some('tx_brassmech', 2), ...some('tx_coilcopper', 3), 'tx_copper_inset00', 'tx_copperarm00', 'tx_copperpipe00', ...some('tx_oldcopper', 5),
  ...some('tx_scraped_copper', 4), ...some('tx_swampycopper', 4), ...some('tx_scraped_metal', 3), 'tx_rawsteel00', ...some('tx_rawsteel_oil', 2), ...some('tx_rawsteel_trim', 2),
  ...some('tx_steelgrid', 2), ...some('tx_steel_inset', 12), 'tx_steelspike00', 'tx_leadtrim00', ...some('tx_dark_lead', 2), 'tx_stl_cop_pipe00'];

const tool = async () => {
  const k = await import(TOOL) as Any;
  return { ...k, table: k.parseTable(readFileSync(YAML, 'utf8')), guess: k.guesser(readFileSync(join(ROOT, 'openmw', 'components', 'resource', 'normalgen.cpp'), 'utf8')) };
};

test('the city\'s walls and pipes are metal that is not painted, and the skin on its oil is nothing, like the oil', opts, async () => {
  const { materialOf, table, guess } = await tool();
  for (const n of [...METAL, 'tx_brassmech_ceil00', 'tx_brassmech_arch']) assert.equal(materialOf(n, table, guess).cls, 'arch-metal', n);
  for (const n of ['tx_hot_oil', 'tx_oil_crust']) assert.deepEqual([materialOf(n, table, guess).cls, materialOf(n, table, guess).normal], ['none', 'off'], n);
  assert.equal(table.classes.get('arch-metal').painted, 1);
  assert.equal(table.classes.get('steel').painted, 0.35);
  for (const [n, c] of [['tx_w_steel_sword', 'steel'], ['tx_a_steel_shield', 'steel'], ['tx_dwe_steel00', 'dwemer'], ['tx_amulet_chain', 'steel']]) assert.equal(materialOf(n, table, guess).cls, c, n);
});

test('the list\'s program: names, words inside other words, and what is suspicious', opts, async () => {
  const { materialOf, insideAnother, suspicious, table, guess } = await tool();
  const word = (n: string) => materialOf(n, table, guess).by;
  assert.equal(guess('tx_oil_crust').word, 'rust');
  assert.equal(guess('tx_wall_brick').cls, 'stone');
  assert.equal(guess('tx_ma_lava').cls, 'off');
  assert.equal(guess('tx_ma_rock04').cls, 'stone');
  assert.equal(word('tx_w_steel_x'), '*steel*', 'the first glob that fits');
  assert.equal(word('tx_w_x'), 'tx_w_*');
  assert.equal(insideAnother('tx_oil_crust', 'rust'), true);
  assert.equal(insideAnother('tx_metal_rust002', 'rust'), false);
  assert.equal(insideAnother('tx_rawsteel00', 'steel'), false);
  const why = (n: string, kinds: [string, number][], of = kinds) => suspicious(n, materialOf(n, table, guess), new Map(kinds), new Map(of));
  assert.deepEqual(why('tx_metal ring_01', [['building', 3]]), ['gear'], 'steel by the guess, on something that stands in a room');
  assert.deepEqual(why('tx_brassmech00', [['building', 500]]), []);
  assert.deepEqual(why('tx_ma_lava', [['ground', 0]]), ['flat']);
  assert.deepEqual(why('tx_amulet_chain', [['gear', 1]]), ['worn'], 'no line in the list');
  assert.deepEqual(why('tx_w_steel_x', [['building', 2]], [['gear', 99], ['building', 1]]), ['gear', 'others']);
});

test('the names are the game\'s, no weapon, armour or creature wears one, and every texture of the city has a side', retail, async () => {
  const { readUsers, judge, table, guess } = await tool();
  const rows = judge(await readUsers(DATA, 'Sotha Sil'), table, guess) as { name: string; here: number; kinds: Map<string, number>; m: { cls: string; painted: number; by: string } }[];
  const of = new Map(rows.map((r) => [r.name, r]));
  const taken = rows.filter((r) => r.m.cls === 'arch-metal' && !/^tx_(metal|daed_metal|rustedmetal|mh_metal|brassmech_)/.test(r.name) && !/^atlad_/.test(r.name)).map((r) => r.name).sort();
  assert.deepEqual(taken.filter((n) => !METAL.includes(n)), [], 'the globs take more than the names above');
  assert.deepEqual(METAL.filter((n) => ['gear', 'creature', 'skin'].some((k) => of.get(n)?.kinds.has(k))), [], 'worn by somebody');
  const city = rows.filter((r) => r.here);
  assert.ok(city.length > 40, `${city.length} textures in the city`);
  const cut = city.filter((r) => r.m.painted < 1 && r.m.cls !== 'dwemer-machine' && r.kinds.has('building')).map((r) => `${r.name} = ${r.m.cls} by ${r.m.by}, ${r.here} here`);
  assert.deepEqual(cut, [], 'shaded like gear');
});
