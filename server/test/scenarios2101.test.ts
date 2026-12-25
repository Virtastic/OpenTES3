// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s2101-s2104 (BM_Lycanthropycure, findings 983, 985, 987, 989) are pinned without a browser: each imports, has its
// JOURNEY.md row, and on the retail masters every script line, INFO, NPC, item and number they rely on is what the game has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const skip = existsSync(join(DIR, '_vampclan.mjs')) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].every((f) => existsSync(join(d, f))));
const FILES = { s2101: 's2101-wolf-ender-cures-one-of-two.mjs', s2102: 's2102-the-one-a-vampire-greeted-still-fights.mjs',
  s2103: 's2103-clan-war-target-stands-for-the-next.mjs', s2104: 's2104-reload-in-the-middle-of-a-change.mjs' };
type At = { x: number; y: number; z: number };
type Points = Record<string, number>;
type Mod = { default: unknown; managedPeer: boolean; QUEST: string; STAGE: number; SCROLL: string; ICICLE: string; CAVE: string; HOUND: { quest: string; stage: number };
  WHO: string; HOME: string; GREETING: string; TOMB: string; VIA: string; COUNT: string; AT: At & { a: At; b: At };
  TURN: string; CURE: string; CURED: number; ABILITIES: string[]; POINTS: { attributes: Points; skills: Points } };
const load = async (f: string): Promise<Mod> => await import(join(DIR, f)) as Mod;
const ATTRIBUTES = ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck'];
const SKILLS = ['block', 'armorer', 'mediumarmor', 'heavyarmor', 'bluntweapon', 'longblade', 'axe', 'spear', 'athletics', 'enchant', 'destruction', 'alteration',
  'illusion', 'conjuration', 'mysticism', 'restoration', 'alchemy', 'unarmored', 'security', 'sneak', 'acrobatics', 'lightarmor', 'shortblade', 'marksman',
  'mercantile', 'speechcraft', 'handtohand'];
const FORTIFY_ATTRIBUTE = 79, FORTIFY_SKILL = 83;

test('s2101-s2104 import, have unique ids and a JOURNEY.md row each', { skip }, async () => {
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8'), all = readdirSync(DIR);
  for (const [id, f] of Object.entries(FILES)) {
    assert.deepEqual(all.filter((x) => x.startsWith(`${id}-`)), [f], `${id} is unique`);
    assert.ok(journey.includes(`\n| ${id} | ${f} |`), `${id} has a row`);
    const m = await load(f);
    assert.equal(typeof m.default, 'function', id);
    assert.equal(m.managedPeer, true, id);
  }
});

test('s2101-s2104 use what the retail game has', { skip: skip || (MW ? false : 'no retail masters under play/mwdata') }, async () => {
  const tool = async (f: string) => await import(join(import.meta.dirname, '..', 'tools', f)) as Record<string, (...a: unknown[]) => unknown>;
  const { readRecords, zstr, sub, decode } = await tool('esm-reader.mjs') as unknown as { readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>;
    zstr: (b?: Buffer) => string; sub: (r: unknown, k: string) => Buffer | undefined; decode: (b: Buffer) => string };
  const [scroll, fled, war, change] = await Promise.all(Object.values(FILES).map(load)) as [Mod, Mod, Mod, Mod];
  const infos = new Map<string, { topic: string; text: string; result: string }>(), scriptOf = new Map<string, string>(), scripts = new Map<string, string>();
  const abilities = new Map<string, { effect: number; skill: number; attribute: number; min: number; max: number }[]>();
  const placed: { id: string; cell: string; at: number[] }[] = [];
  let level = 0, icicle: string[] = [];
  for (const f of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) {
    let dial = '';
    for (const r of readRecords(join(MW!, f))) {
      const id = zstr(sub(r, 'NAME')).toLowerCase();
      if (r.type === 'DIAL') dial = id;
      else if (r.type === 'INFO') infos.set(zstr(sub(r, 'INAM')), { topic: dial, text: sub(r, 'NAME') ? decode(sub(r, 'NAME')!) : '', result: sub(r, 'BNAM') ? decode(sub(r, 'BNAM')!) : '' });
      else if (r.type === 'SCPT') scripts.set(sub(r, 'SCHD')!.subarray(0, 32).toString('latin1').replace(/\0.*$/s, '').toLowerCase(), decode(sub(r, 'SCTX')!));
      else if (r.type === 'SPEL') abilities.set(id, r.subs.filter(([k]) => k === 'ENAM').map(([, b]) => ({ effect: b.readInt16LE(0), skill: b.readInt8(2), attribute: b.readInt8(3), min: b.readInt32LE(16), max: b.readInt32LE(20) })));
      else if (r.type === 'NPC_' || r.type === 'BOOK' || r.type === 'CONT') {
        scriptOf.set(id, zstr(sub(r, 'SCRI')).toLowerCase());
        if (id === fled.WHO) level = sub(r, 'NPDT')!.readInt16LE(0);
        if (id === scroll.ICICLE) icicle = r.subs.filter(([k]) => k === 'NPCO').map(([, b]) => zstr(b.subarray(4)).toLowerCase());
      } else if (r.type === 'CELL') {
        let ref = '';
        for (const [k, b] of r.subs) {
          if (k === 'FRMR') ref = '?';
          else if (k === 'NAME' && ref === '?') ref = zstr(b).toLowerCase();
          else if (k === 'DATA' && b.length === 24 && ref) { placed.push({ id: ref, cell: id, at: [0, 4, 8].map((o) => b.readFloatLE(o)) }); ref = ''; }
        }
      }
    }
  }
  const beside = (id: string, cell: string, at: At, within: number): void => {
    const near = placed.filter((p) => p.id === id && p.cell === cell.toLowerCase()).map((p) => Math.hypot(p.at[0]! - at.x, p.at[1]! - at.y));
    assert.ok(near.length > 0, `${id} is in ${cell}`);
    assert.ok(Math.min(...near) < within, `${id} is ${Math.round(Math.min(...near))} from the place`);
  };

  // s2101: the scroll, its icicle, and the two ways its script goes.
  assert.deepEqual(icicle, [scroll.SCROLL]);
  assert.equal(scriptOf.get(scroll.SCROLL), 'lycanthropycure');
  const wolfender = scripts.get('lycanthropycure')!;
  assert.match(wolfender, new RegExp(`Journal "${scroll.QUEST}" ${scroll.STAGE}\\s+Set PCWerewolf to -1\\s+Set PCKnownWerewolf to 0`, 'i'));
  assert.match(wolfender, new RegExp(`GetJournalIndex ${scroll.HOUND.quest} < ${scroll.HOUND.stage} \\)\\s+set mqstatus to 0\\s+elseif \\( GetJournalIndex BM_WildHunt >= 100 \\)`, 'i'));
  assert.match(scripts.get('werecheckscript')!, /StartScript WereChangeScript\s+set PCWereWolf to 1/i);
  beside(scroll.ICICLE, scroll.CAVE, scroll.AT.a, 200);

  // s2102: the line she says, and why she says that one (below level 10).
  assert.equal(infos.get(fled.GREETING)?.topic, 'greeting 2');
  assert.match(infos.get(fled.GREETING)!.result, /ModFlee 100/i);
  assert.ok(level > 0 && level < 10, `${fled.WHO} is of level ${level}`);
  for (const at of [fled.AT.a, fled.AT.b]) beside(fled.WHO, fled.HOME, at, 160);

  // s2103: the rival, and what counts him.
  assert.equal(scriptOf.get(war.WHO), 'vampire_quarra');
  assert.match(scripts.get('vampire_quarra')!, new RegExp(`GetJournalIndex "${war.QUEST}" == ${war.STAGE} \\)\\s+if \\( VampClan == 1 \\)\\s+set ${war.COUNT} to \\( ${war.COUNT} \\+ 1 \\)`, 'i'));
  beside(war.WHO, war.TOMB, war.AT, 200);
  beside(war.VIA, war.TOMB, war.AT, 400);

  // s2104: the six abilities and their points; the cure takes the same six.
  const turn = scripts.get(change.TURN.toLowerCase())!;
  assert.deepEqual([...turn.matchAll(/^\s*Player->AddSpell, "([^"]+)"/gim)].map((m) => m[1]!.toLowerCase()), change.ABILITIES);
  for (const s of change.ABILITIES) assert.match(scripts.get(change.CURE.toLowerCase())!, new RegExp(`RemoveSpell, "${s}"`, 'i'));
  const sums: { attributes: Points; skills: Points } = { attributes: {}, skills: {} };
  for (const e of change.ABILITIES.flatMap((s) => abilities.get(s)!)) {
    const [map, stat] = e.effect === FORTIFY_ATTRIBUTE ? ['attributes', ATTRIBUTES[e.attribute]!] as const : e.effect === FORTIFY_SKILL ? ['skills', SKILLS[e.skill]!] as const : [null, ''] as const;
    if (!map) continue;
    assert.equal(e.min, e.max, stat);
    sums[map][stat] = (sums[map][stat] ?? 0) + e.min;
  }
  assert.deepEqual(sums, change.POINTS);
  assert.match(scripts.get('vampiremolag')!, new RegExp(`StartScript "?${change.CURE}`, 'i'));
});
