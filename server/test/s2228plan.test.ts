// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2228 judges a fight by the lines two pages write: the lines it looks for are the ones puppet.lua and actors.lua print, each judge tells
// shown from told, a die that did not fall is no fault, and the people it fights carry what it says they do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR } from './esmfacts';
import { fightOf, off, readEsm, type P } from './esmrooms';

const NAME = 's2228-a-fight-seen-by-two.mjs', FILE = join(SCEN_DIR, NAME);
type Page = { told: object[]; shown: object[]; blocks: object[]; gear: Record<string, object>; given: object[] };
type Verdict = [string, string];
interface Plan {
  CLAIMS: Record<string, string>; GUARD: string; BANDIT: string; SHIELD: string; CAVE: string; AT: { a: P; b: P }; AT_SHIELD: { a: P; b: P }; FIGHT_MS: Record<string, number>; ORDERS: Record<string, string[]>; LINES: RegExp; timeoutMs: number;
  parse(lines: string[]): Page; judge(n: number, pages: Record<string, Page>): Verdict; nearlyAll(n: number, of: number): boolean; pictureOf(line: string): number | null;
}
const plan = async () => await import(FILE) as Plan;
const noScen = !existsSync(FILE) ? 'wasm-build/ is not part of the server image' : false;
const noData = noScen || (!MW ? 'no retail Morrowind.esm' : false);

/** The format strings of the scripts themselves, filled in: a changed line fails here and not in the run. */
const LUA = join(ROOT, 'openmw', 'files', 'data', 'scripts', 'mp');
const fmt = (file: string, head: string): string => {
  const m = new RegExp(`'(\\[mp\\] ${head}[^']*)'`).exec(readFileSync(join(LUA, file), 'utf8'));
  assert.ok(m, `${file} prints "${head}"`);
  return m[1]!;
};
const fill = (f: string, v: (string | number)[]): string => {
  const out = f.replace(/%(?:\.\d)?[a-z]/g, () => { assert.ok(v.length, `too few values for ${f}`); return String(v.shift()); });
  assert.equal(v.length, 0, `too many values for ${f}`);
  return `[log] ${out}`;
};
const ID = '"golar omoran" 0x1041a15'; // friend.whoIs()
const told = (o: { n?: number; drop?: boolean; kd?: boolean; pn?: boolean; arm?: string; gap?: number | string; wound?: number; ring?: number; thud?: number; quiet?: number }): string =>
  fill(fmt('puppet.lua', 'blow told'), [ID, `${900 - (o.n ?? 0)}.0`, '300.0', String(o.drop ?? true), String(!!o.kd), String(!!o.pn), o.arm ?? 'nil', o.gap ?? 90, o.wound ?? 1, o.ring ?? (o.arm ? 1 : 0), o.thud ?? 0, o.quiet ?? 5]);
const shown = (what: string, floored: boolean, legs: string, left: string): string => fill(fmt('puppet.lua', 'blow shown'), [ID, what, String(floored), legs, left]);
const block = (ring = 1): string => fill(fmt('puppet.lua', 'block told'), [ID, 'Heavy_Armor_Hit', ring]);
const gear = (who: string, want: string, has: string): string => fill(fmt('puppet.lua', 'gear on'), [who, want, has]);
const given = (): string => fill(fmt('actors.lua', 'gear given'), ['imperial guard', '0x1', 'steel_mace']);
const times = <T>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));

test('s2228: every judge tells shown from told, and a die that did not fall from a fault', { skip: noScen }, async () => {
  const p = await plan();
  const how = (n: number, a: string[], b: string[]): string => {
    for (const l of [...a, ...b]) assert.match(l, p.LINES);
    return p.judge(n, { A: p.parse(a), B: p.parse(b) })[0];
  };
  const wounds = times(4, (n) => told({ n: 50 + n }));
  // 1977
  const fall = (n: number) => [told({ n, kd: true }), shown('fall', true, 'knockdown', 'knockdown')], stands = (n: number) => [told({ n, kd: true }), shown('fall', false, 'idle1h', 'idle1h')];
  assert.equal(how(1977, fall(1), fall(1)), 'ok');
  assert.equal(how(1977, fall(1), stands(1)), 'bad', 'the watcher sees them on their feet');
  assert.equal(how(1977, fall(1), wounds), 'bad', 'the watcher was never told');
  assert.equal(how(1977, wounds, wounds), 'skip');
  // 1978
  const up = [block(), shown('block', false, 'idle1h', 'shield')];
  assert.equal(how(1978, up, up), 'ok');
  assert.equal(how(1978, up, [block(), shown('block', false, 'idle1h', 'idle1h')]), 'bad');
  assert.equal(how(1978, up, [block(0), shown('block', false, 'idle1h', 'shield')]), 'bad', 'silent');
  assert.equal(how(1978, wounds, wounds), 'skip');
  // 1979
  const punch = told({ drop: false, pn: true, thud: 1, wound: 0 });
  assert.equal(how(1979, [punch], [punch]), 'ok');
  assert.equal(how(1979, [punch], [told({ drop: false, pn: true, thud: 0, wound: 0 })]), 'bad');
  assert.equal(how(1979, [...wounds, told({ drop: false, thud: 1, wound: 0 })], wounds), 'bad', 'a punch nobody told of');
  assert.equal(how(1979, [punch, told({ thud: 1 })], [punch, told({ thud: 1 })]), 'ok', 'the sound of the punch before');
  assert.equal(how(1979, [told({ drop: false, pn: true, thud: 1, quiet: 0 })], [punch]), 'skip', 'no control');
  assert.equal(how(1979, wounds, wounds), 'skip');
  // 2100, and a page without any sound
  const rings = times(4, (n) => told({ n, arm: 'Heavy_Armor_Hit' })), mute = times(4, (n) => told({ n, arm: 'Heavy_Armor_Hit', ring: 0 }));
  assert.equal(how(2100, rings, rings), 'ok');
  assert.equal(how(2100, rings, mute), 'bad');
  assert.equal(how(2100, rings, times(4, (n) => told({ n, arm: 'Heavy_Armor_Hit', ring: 0, wound: 0 }))), 'skip', 'not even a wound is heard there');
  assert.equal(how(2100, wounds, wounds), 'skip');
  // 2101
  const paced = (gap: number, n: number) => times(n, (i) => told({ n: i, gap }));
  assert.equal(how(2101, paced(90, 3), paced(90, 3)), 'ok');
  assert.equal(how(2101, paced(260, 12), paced(260, 12)), 'bad');
  assert.equal(how(2101, paced(260, 8), paced(260, 8)), 'skip', 'too few to say');
  assert.equal(how(2101, [told({ gap: 'none' })], []), 'skip');
  assert.equal(how(2101, paced(1200, 30), paced(1200, 30)), 'skip', 'the pause between two blows is no wait');
  assert.equal(how(2101, [...paced(1200, 30), ...paced(260, 11)], paced(1200, 30)), 'skip', 'eleven with a report before them');
  assert.equal(how(2101, [...paced(1200, 30), ...paced(260, 12)], paced(1200, 30)), 'bad');
  for (const o of Object.values(p.ORDERS)) assert.equal(o.indexOf('ModCurrentFatigue -1000'), o.indexOf('SetFatigue 3000') + 1, 'the fatigue climbs, so the reports flow');
  // 2102
  const three = (mace = 'steel_mace') => times(3, (i) => gear(`"imperial guard" 0x${i}`, '16=steel_mace,1=iron_helmet', `16=${mace},1=iron_helmet,7=ring`));
  assert.equal(how(2102, [given(), ...three()], three()), 'ok');
  assert.equal(how(2102, three(), three()), 'skip', 'nobody had to be given anything');
  assert.equal(how(2102, [given(), ...three()], three('iron_club')), 'bad');
  assert.equal(how(2102, [given(), ...three('iron_club'), ...three()], three()), 'ok', 'the last word counts');
  assert.equal(how(2102, [given(), ...three()], []), 'skip');
  assert.ok(p.nearlyAll(4, 5) && !p.nearlyAll(3, 4) && !p.nearlyAll(3, 5) && p.nearlyAll(0, 0));

  // The pictures: each finding's own line asks for its own, a fall only once the body lies.
  const pics = [shown('fall', true, 'knockdown', 'knockdown'), block(), punch, rings[0]!, wounds[0]!, told({ kd: true }), shown('block', false, 'idle1h', 'shield'), given()].map(p.pictureOf);
  assert.deepEqual(pics, [1977, 1978, 1979, 2100, 2101, null, null, null]);

  assert.ok(Object.values(p.FIGHT_MS).reduce((x, y) => x + y, 0) <= 180_000 && p.timeoutMs <= 10 * 60_000, 'six minutes with the start');
  assert.deepEqual(Object.keys(p.CLAIMS).map(Number), [1977, 1978, 1979, 2100, 2101, 2102]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2228 | ${NAME} |`));
});

test('s2228: the three carry what it says, and the cave is where it says', { skip: noData }, async () => {
  const p = await plan(), { rooms, recs } = readEsm(join(MW!, 'Morrowind.esm'), [p.CAVE], ['NPC_', 'LEVI', 'ARMO']);
  const npc = (id: string) => { const r = recs.get(`NPC_:${id}`); assert.ok(r, `${id} exists`); return r; };
  const pack = (id: string) => npc(id).subs.filter(([k]) => k === 'NPCO').map(([, b]) => b.subarray(4).toString('latin1').split('\0')[0]!.toLowerCase());
  const lists = (id: string) => pack(id).filter((x) => recs.has(`LEVI:${x}`));
  const shield = (id: string) => pack(id).some((x) => recs.get(`ARMO:${x}`)?.subs.find(([k]) => k === 'AODT')![1].readUInt32LE(0) === 8);
  for (const what of ['helmet', 'shield', 'weapon']) assert.ok(lists(p.GUARD).some((x) => x.endsWith(`random ${what}`)), `the guard's ${what} is drawn from a list`);
  assert.ok(lists(p.BANDIT).some((x) => /wpn/.test(x)), 'the bandit\'s blade too');
  assert.ok(shield(p.SHIELD), 'the shield bearer has a shield');
  for (const id of [p.BANDIT, p.SHIELD]) assert.ok(fightOf(npc(id)) >= 80, `${id} is everybody's enemy: no private copy`);
  const at = (id: string): P => rooms.get(p.CAVE)!.find((r) => r.id === id)!.at!;
  // r-s2228b, 28 December 2026: 36 swings at one who had drawn a two-handed sword, and no block: nobody blocks with those.
  assert.deepEqual(lists(p.SHIELD).filter((x) => /wpn|weapon/.test(x)), [], 'the shield bearer never draws a two-handed weapon');
  for (const [id, spot] of [[p.BANDIT, p.AT], [p.SHIELD, p.AT_SHIELD]] as const) {
    const far = Math.round(off(at(id), spot.a));
    assert.ok(far > 100 && far < 350, `${id} is ${far} u from A`);
    assert.ok(off(spot.a, spot.b) > 150 && off(spot.a, spot.b) < 500, 'B stands beside');
  }
});
