// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3710: a stone statue is built of 5 to 15 textures, one for each part, and the name guess took those called face, hair, sun or
// wing for skin and sky: in the rain Azura, Vivec and Malacath got wet up to the neck. Every part of a statue has one material here,
// and nobody who lives gets it.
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

// The parts that were skin or sky, and one part of the same statue that never was.
const STATUES: [string, string[], string][] = [
  ['Azura', ['tx_daed_azura_face', 'tx_daed_azura_headthing', 'tx_daed_azura_sun', 'tx_daed_azura_moon', 'tx_daed_azura_flowerpetal'], 'tx_daed_azura_torso'],
  ['Boethiah', ['tx_daed_boethiah_face', 'tx_daed_boethiah_hair'], 'tx_daed_boethiah_fronttorso'],
  ['Malacath', ['tx_daed_malacath_face', 'tx_daed_malacath_hair'], 'tx_daed_malacath_fronttorso'],
  ['Mehrunes Dagon', ['tx_daed_mehrunesdagon_face', 'tx_daed_mehrunesdagon_cowhead'], 'tx_daed_mehrunesdagon_fronttorso'],
  ['Molag Bal', ['tx_daed_molagbal_head'], 'tx_daed_molagbal_jaw'],
  ['Sheogorath', ['tx_daed_sheogorath_head'], 'tx_daed_sheogorath_torso01'],
  ['Vivec', ['tx_statue_vivechead', 'tx_statue_vivec_n'], 'tx_statue_vivec_c'],
  ['the two of Old Mournhold', ['tx_shrine_statue1_face', 'tx_shrine_statue2__face'], 'tx_shrine_statue1_fronttorso'],
  ['Ebonheart\'s dragon', ['tx_dragonstatue_body', 'tx_dragonstatue_eye', 'tx_dragonstatue_head', 'tx_dragonstatue_wing'], 'tx_dragonstatue_leg'],
  ['the group in Mournhold\'s plaza', ['mehrunesdagon'], 'amalexia_statue'],
];
const PARTS = STATUES.flatMap(([, p]) => p).sort();
const LIVING = ['tx_azurahead', 'tx_b_vivec_n', 'tx_b_n_orc_m_n', 'tx_yagram_face_02', 'tx_atronach_storm_face', 'tx_creature_twilight_face',
  'tx_creature_saint_face3', 'tx_creature_twilight_wing', 'tx_cliffracer_wing_00', 'tx_creature_werewolf'];

const tool = async () => {
  const k = await import(TOOL) as Any, table = k.parseTable(readFileSync(YAML, 'utf8'));
  const guess = k.guesser(readFileSync(join(ROOT, 'openmw', 'components', 'resource', 'normalgen.cpp'), 'utf8'));
  return { ...k, table, guess, of: (n: string) => k.materialOf(n, table, guess) as { cls: string; normal: string } };
};

test('the head of a statue is of the stone of its body', opts, async () => {
  const { of } = await tool();
  // The class says one thing, the relief; all the rest is the default's, and so is a body's.
  assert.match(readFileSync(YAML, 'utf8'), /\n {2}statue:\s+\{normal: default\}/);
  for (const [who, parts, body] of STATUES) {
    assert.deepEqual([of(body).cls, of(body).normal], ['default', 'default'], `${who}: ${body}`);
    for (const p of parts) assert.deepEqual([of(p).cls, of(p).normal], ['statue', of(body).normal], `${who}: ${p}`);
  }
});

test('a living face stays a face', opts, async () => {
  const { of } = await tool();
  for (const n of LIVING) assert.deepEqual([of(n).cls, of(n).normal], ['none', 'off'], n);
});

test('no person, creature or piece of gear has a statue\'s texture, and no part of a statue is left out', retail, async () => {
  const { of, readUsers } = await tool();
  const users = await readUsers(DATA) as Map<string, { kinds: Map<string, number>; meshes: Map<string, number> }>;
  assert.deepEqual([...users.keys()].filter((n) => of(n).cls === 'statue').sort(), PARTS, 'the rule takes these, and all of them are used');
  for (const n of PARTS) for (const k of ['skin', 'creature', 'gear']) assert.ok(!users.get(n)!.kinds.has(k), `${n} is on a ${k}: ${[...users.get(n)!.meshes.keys()]}`);
  // Every texture of every mesh with such a part, and every name of the families. The werewolves are of one texture, painted fur, and stay.
  const meshes = new Set(PARTS.flatMap((n) => [...users.get(n)!.meshes.keys()]));
  const family = /^tx_(daed_(azura|boethiah|malacath|mehrunesdagon|molago?bal|sheogorath)|statue|shrine_statue\d|dragonstatue)_/;
  const dry = [...users].filter(([n, u]) => (family.test(n) || [...u.meshes.keys()].some((m) => meshes.has(m))) && of(n).normal === 'off').map(([n]) => n);
  assert.deepEqual(dry.filter((n) => n !== 'tx_statue_werewolf'), []);
});
