// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2449 (the light on the struck body) without a browser: its judges, and that the records it uses are in the game.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, journeyRow, journeyText, scenarioExports, scenarioFile, skipWithout } from './sideplan';

interface Light { kind: string; effect?: string; on: string }
interface Verdict { judged: boolean; pass?: boolean; why: string }
interface Scen {
  CLAIMS: Record<string, string>; BLADE: string; GEM: string; TRAP: string; REFLECT: string; ABSORB: string;
  lightsIn(lines: string[]): Light[];
  judgeTouch(s: { landed: number; a: Light[]; b: Light[] }): Verdict;
  judgeBlade(s: { hits: number; misses: number; a: Light[]; b: Light[] }): Verdict;
  judgeSoul(s: { trapped: boolean; a: Light[]; b: Light[] }): Verdict;
  judgeTurned(s: { kind: string; casts: number; a: Light[]; b: Light[] }): Verdict;
}
const file = scenarioFile('s2449'), gone = skipWithout(file);
const scen = async (): Promise<Scen> => await scenarioExports(file!) as unknown as Scen;
const said = (r: Verdict): string => (!r.judged ? 'not judged' : r.pass ? 'pass' : 'fail');
const of = (kind: string, n = 1, on = 'mudcrab'): Light[] => Array.from({ length: n }, () => ({ kind, on }));

test('s2449: its row, and the lines of a page', { skip: gone }, async () => {
  const { lightsIn } = await scen();
  assert.match(journeyText(), journeyRow('s2449'));
  assert.deepEqual(lightsIn(['[12:00] Global[mp]:\t[mp] OT3-3667 light spell restorehealth on mudcrab', '[mp] OT3-3667 light catch on mudcrab',
    '[mp] OT3-3667 light reflect nil on us', '[mp] OT3-3667 light back firedamage on us', '[mp] something else']), [
    { kind: 'spell', effect: 'restorehealth', on: 'mudcrab' }, { kind: 'catch', effect: undefined, on: 'mudcrab' },
    { kind: 'reflect', effect: undefined, on: 'us' }, { kind: 'back', effect: 'firedamage', on: 'us' }]);
});

test('s2449: the judges', { skip: gone }, async () => {
  const s = await scen();
  assert.deepEqual([
    s.judgeTouch({ landed: 0, a: [], b: [] }), s.judgeTouch({ landed: 3, a: [], b: of('spell', 3) }),
    s.judgeTouch({ landed: 3, a: [], b: [] }), s.judgeTouch({ landed: 3, a: of('spell', 3), b: of('spell', 3) }),
  ].map(said), ['not judged', 'pass', 'fail', 'fail'], 'a touch: B sees each, A not a second time');
  assert.deepEqual([
    s.judgeBlade({ hits: 0, misses: 4, a: [], b: [] }), s.judgeBlade({ hits: 3, misses: 1, a: of('strike', 2), b: of('strike', 2) }),
    s.judgeBlade({ hits: 3, misses: 1, a: of('strike', 4), b: of('strike', 4) }), s.judgeBlade({ hits: 3, misses: 1, a: of('strike', 3), b: [] }),
    s.judgeBlade({ hits: 1, misses: 0, a: [], b: [] }), s.judgeBlade({ hits: 12, misses: 0, a: of('strike', 10), b: of('strike', 10) }),
  ].map(said), ['not judged', 'pass', 'fail', 'fail', 'fail', 'not judged'], 'a blade');
  assert.deepEqual([
    s.judgeSoul({ trapped: false, a: [], b: [] }), s.judgeSoul({ trapped: true, a: of('catch'), b: of('catch') }),
    s.judgeSoul({ trapped: true, a: [], b: of('catch') }), s.judgeSoul({ trapped: true, a: of('catch', 2), b: of('catch') }),
  ].map(said), ['not judged', 'pass', 'fail', 'fail'], 'a soul');
  const a = [...of('reflect', 1, 'player'), ...of('back', 1, 'us')], b = [...of('reflect', 1, 'us'), ...of('back', 1, 'player')];
  assert.deepEqual([
    s.judgeTurned({ kind: 'reflect', casts: 0, a: [], b: [] }), s.judgeTurned({ kind: 'reflect', casts: 2, a, b }),
    s.judgeTurned({ kind: 'reflect', casts: 2, a: a.slice(0, 1), b }), s.judgeTurned({ kind: 'reflect', casts: 6, a: [], b: [] }),
    s.judgeTurned({ kind: 'absorb', casts: 1, a: of('absorb', 1, 'player'), b: of('absorb', 1, 'us') }), s.judgeTurned({ kind: 'absorb', casts: 1, a: [], b: of('absorb', 1, 'us') }),
  ].map(said), ['not judged', 'pass', 'fail', 'fail', 'pass', 'fail'], 'thrown back, taken in');
});

test('s2449: the pages say the lights it counts', { skip: gone }, () => {
  const lua = (f: string): string => readFileSync(join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp', f), 'utf8');
  for (const f of ['combat.lua', 'puppet.lua', 'player.lua']) assert.ok(lua(f).includes('[mp] OT3-3667 light '), f);
});

test('s2449: its things are in Morrowind.esm', { skip: gone || (MW ? false : 'no retail data') }, async () => {
  const s = await scen(), esm = readFileSync(join(MW!, 'Morrowind.esm')).toString('latin1').toLowerCase();
  for (const id of [s.BLADE, s.GEM, s.TRAP, s.REFLECT, s.ABSORB]) assert.ok(esm.includes(`${id}\0`), id);
});
