// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2187 judges OT3-2679, OT3-2695 and OT3-2705 from the engine's lines on the looker's page: a good run passes, each fault fails by
// name, a run without the thing to look at is not judged; the engine writes those lines, in test builds only; the places are retail ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { MW, ROOT, SCEN_DIR, morrowind } from './esmfacts';

const NAME = 's2187-the-dead-lie-the-door-stands.mjs', FILE = join(SCEN_DIR, NAME);
const opts = { skip: !existsSync(FILE) };
type At = { x: number; y: number; z: number };
interface Plan { judgeBody: (k: object) => string | null; judgeDoor: (k: object) => string | null; judgeAim: (k: object) => string | null;
  judgeFriend: (k: object) => string | null; judgeThrow: (k: object) => string | null; STAR: string;
  VICTIM: string; DOOR: string; HOUSE: string; AWAY: string; IN_HOUSE: string; IN_AWAY: string; timeoutMs: number;
  AT_DOOR: At; PASSAGE: At; BODY_A: At; BODY_B: At; ELSEWHERE: At }
const plan = async () => await import(FILE) as Plan;

test('s2187: passes on a good run, fails on each fault, judges nothing it did not see', opts, async () => {
  const p = await plan();
  const lies = '[info] [mp] death lies "hickim"', falls = '[info] [mp] death falls "hickim"';
  assert.equal(p.judgeBody({ lines: [lies], dead: true }), null);
  assert.throws(() => p.judgeBody({ lines: [falls], dead: true }), /fell once more/, 'OT3-2679');
  assert.throws(() => p.judgeBody({ lines: [lies, falls], dead: true }), /fell once more/);
  assert.match(p.judgeBody({ lines: [], dead: true })!, /said nothing/);
  assert.match(p.judgeBody({ lines: [], dead: false })!, /never had hickim dead/);
  assert.match(p.judgeBody({ lines: ['[mp] death lies "chuna"'], dead: true })!, /said nothing/, 'somebody else\'s death');
  const stands = '[mp] door stands "in_hlaalu_door" open', swings = '[mp] door swings "in_hlaalu_door" open';
  assert.equal(p.judgeDoor({ lines: [stands], open: true }), null);
  assert.throws(() => p.judgeDoor({ lines: [swings], open: true }), /swung open/, 'OT3-2695');
  assert.throws(() => p.judgeDoor({ lines: [], open: true }), /it swung/, 'OT3-2695, the page from before: no line');
  assert.match(p.judgeDoor({ lines: [], open: false })!, /not open on this page/);
  const copy = { stance: 1, eq: ['long bow', 'iron arrow'] };
  assert.equal(p.judgeAim({ lines: ['[mp] copy aims bowandarrow -44.7'], pitch: -45, copy }), null);
  assert.match(p.judgeAim({ lines: [], pitch: -45, copy: { stance: 0, eq: ['long bow'] } })!, /no bow in its hands/);
  assert.match(p.judgeAim({ lines: [], pitch: -45, copy: null })!, /no bow in its hands/);
  assert.throws(() => p.judgeAim({ lines: [], pitch: -45, copy }), /45 degrees up and the copy holds the bow level/, 'OT3-2705');
  assert.throws(() => p.judgeAim({ lines: ['[mp] copy aims bowandarrow 2.1e-05'], pitch: 45 }), /leans by 0/);
  assert.throws(() => p.judgeAim({ lines: ['[mp] copy aims bowandarrow 45'], pitch: -45 }), /leans by 45/, 'the wrong way');
  const his = '[mp] death falls "Generated:0x1f"', lay = '[mp] death lies "Generated:0x22"';
  assert.equal(p.judgeFriend({ before: [his], lines: [lies, lay], dead: true }), null);
  assert.throws(() => p.judgeFriend({ before: [his], lines: [his], dead: true }), /A fell once more/, 'OT3-2718');
  assert.match(p.judgeFriend({ before: [falls], lines: [lay], dead: true })!, /did not say that A fell/, "Hickim's death is not A's");
  assert.match(p.judgeFriend({ before: [his], lines: [lies], dead: true })!, /said nothing/);
  assert.match(p.judgeFriend({ before: [his], lines: [], dead: false })!, /never had A dead/);
  const star = { stance: 1, eq: [p.STAR] }, empty = '[mp] copy hand empty', filled = '[mp] copy hand filled';
  assert.equal(p.judgeThrow({ lines: [empty, filled], copy: star, thrown: true }), null);
  assert.throws(() => p.judgeThrow({ lines: [], copy: star, thrown: true }), /still in the hand/, 'OT3-2733');
  assert.throws(() => p.judgeThrow({ lines: [empty], copy: star, thrown: true }), /never came into the hand/);
  assert.match(p.judgeThrow({ lines: [], copy: star, thrown: false })!, /threw nothing/);
  assert.match(p.judgeThrow({ lines: [], copy: null, thrown: true })!, /no star in its hand/);
  assert.ok(p.timeoutMs <= 20 * 60_000);
  assert.deepEqual(readdirSync(SCEN_DIR).filter((f) => f.startsWith('s2187-')), [NAME]);
  assert.ok(readFileSync(join(SCEN_DIR, 'JOURNEY.md'), 'utf8').includes(`\n| s2187 | ${NAME} |`), 'a row in JOURNEY.md');
});

const APPS = join(ROOT, 'openmw', 'apps', 'openmw'), CHAR = join(APPS, 'mwmechanics', 'character.cpp');
test('s2187 reads the lines the engine writes, and no release says them', { skip: opts.skip || !existsSync(CHAR) }, () => {
  for (const [file, said] of [[CHAR, '"[mp] death " << (lies ? "lies " : "falls ")'], [CHAR, '"[mp] copy aims " << mCurrentWeapon << " "'],
    [join(APPS, 'mwmp', 'luabindings.cpp'), '"[mp] door " << (inReach ? "swings " : "stands ")']] as const) {
    const s = readFileSync(file, 'utf8'), at = s.indexOf(said);
    assert.ok(at > 0, `not written: ${said}`);
    assert.equal(s.indexOf(said, at + 1), -1, said);
    const hook = s.lastIndexOf('#ifdef OMW_TEST_HOOKS', at);
    assert.ok(hook > 0 && !s.slice(hook, at).includes('#endif'), `outside the test hooks: ${said}`);
  }
  const s = readFileSync(CHAR, 'utf8'), hands = [...s.matchAll(/"\[mp\] copy hand (empty|filled)"/g)];
  assert.deepEqual(hands.map((m) => m[1]), ['empty', 'filled', 'filled']);
  for (const m of hands) assert.ok(!s.slice(s.lastIndexOf('#ifdef OMW_TEST_HOOKS', m.index), m.index).includes('#endif'), `outside the test hooks: ${m[0]}`);
});

test('s2187 on the retail master', { skip: opts.skip || !MW }, async () => {
  const p = await plan(), f = await morrowind();
  const flat = (a: number[], b: At) => Math.hypot(a[0]! - b.x, a[1]! - b.y);
  const one = (id: string, cell: string) => { const all = f.refs.filter((r) => r.id === id); assert.deepEqual(all.map((r) => r.cell), [cell], id); return all[0]!.pos; };
  const him = one(p.VICTIM, p.HOUSE);
  one(p.IN_HOUSE, p.HOUSE); one(p.IN_AWAY, p.AWAY);
  for (const spot of [p.BODY_A, p.BODY_B]) { const d = flat(him, spot); assert.ok(d > 80 && d < 200 && Math.abs(him[2]! - spot.z) < 30, `${Math.round(d)} from him`); }
  const doors = f.refs.filter((r) => r.cell === p.HOUSE && r.id === p.DOOR).map((r) => r.pos), door = doors.find((q) => flat(q, p.AT_DOOR) < 150)!;
  assert.ok(door && flat(door, p.AT_DOOR) > 60, 'the door beside A');
  // Who arrives stands far from every door of that name: none may swing for being in reach.
  for (const q of doors) assert.ok(flat(q, p.BODY_B) > 350, 'too near a door');
  assert.ok(Math.hypot(p.PASSAGE.x - p.AT_DOOR.x, p.PASSAGE.y - p.AT_DOOR.y) > 150, 'A and B stand apart');
  const { readRecords, sub, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs'));
  const star = [...readRecords(join(MW!, 'Morrowind.esm'))].find((r) => r.type === 'WEAP' && zstr(sub(r, 'NAME')).toLowerCase() === p.STAR);
  assert.equal(star && sub(star, 'WPDT')!.readInt16LE(8), 11, 'a thrown weapon');
  // Nobody asks about him: no script and no line of the game names him.
  for (const [id, text] of f.scripts) assert.ok(!text.toLowerCase().includes(p.VICTIM), id);
  for (const i of f.infos) assert.ok(i.actor.toLowerCase() !== p.VICTIM && !i.result.toLowerCase().includes(p.VICTIM), i.id);
});
