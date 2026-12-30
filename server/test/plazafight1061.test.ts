// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1061: THE MACHINES IN PLAZA BRINDISI DOROM (TR_MHAttack 30, Tribunal's main quest). Four of each kind must be dead by
// anybody's hand (GetDeadCount), and the plaza's guards fight them with or without the player: in the shared world they do so
// before anybody's attack has begun. Whoever killed them, the character's own count must come to four and four.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WorldState } from '../src/core/worldstate';
import { groupWorld, settle, until, contentRef, eventsOf, GROUP_CELL as CELL, type Friend, type Body } from './partygroup';
// @ts-expect-error a plain script without types
import { killStages, scan } from '../tools/scan-quests.mjs';

const HULKIN = 'fabricant_hulkin_attack', VERM = 'fabricant_verm_attack', Q = 'tr_mhattack';
const KIND = new Map<number, string>([[50, HULKIN], [51, HULKIN], [52, HULKIN], [53, HULKIN], [60, VERM], [61, VERM], [62, VERM], [63, VERM]]);
const ALL = [...KIND.keys()];
const REFS = { [CELL]: Object.fromEntries([...KIND].map(([i, id]) => [`c:${i}:0`, { id, stages: [], ops: ['disable', 'enable', 'startcombat'] }])) };
// The shape of TribFabAttackCheck, in our own words.
const SCRIPT = `begin check
if ( fight == 1 )
 if ( GetJournalIndex "TR_MHAttack" < 30 )
  if ( GetDeadCount "${HULKIN}" >= 4 )
   if ( GetDeadCount "${VERM}" >= 4 )
    Journal "TR_MHAttack" 30
   endif
  endif
 endif
endif
end`;
const kills = (killStages(SCRIPT) as { actor: string; quest: string; index: number; n?: number }[]);
const TABLES = { 'story-kills.json': Object.fromEntries(kills.map((k) => [k.actor, [{ quest: k.quest, index: k.index, source: 'script:check', ...(k.n ? { n: k.n } : {}) }]])) };

/** The table as it was before finding 1061: one dead of each kind is enough. */
const OLD = { 'story-kills.json': Object.fromEntries(kills.map((k) => [k.actor, [{ quest: k.quest, index: k.index, source: 'script:check' }]])) };

async function plaza(t: Parameters<typeof groupWorld>[0], tables: Record<string, unknown> = TABLES, again?: string, rules: Record<string, unknown> = {}) {
  const w = await groupWorld(t, { rules: { partyCredit: 'adjacent', ...rules } }, REFS, tables, again);
  w.server.world.peerHolds = (ck) => ck === CELL;
  const lying = (): Record<string, { reset?: boolean }> => (w.server.world as unknown as { cells: { getCached(c: string): { actorDeaths?: Record<string, { reset?: boolean }> } | undefined } }).cells.getCached(CELL)?.actorDeaths ?? {};
  const up = new Set(ALL.filter((i) => !again || lying()[`c:${i}:1`] === undefined)); let stood = 0, no = again ? 100 : 0;
  const timer = setInterval(() => { // the simulator stands up whom it is asked to, and says so
    const asks = eventsOf(w.peer, 'ActorRevive');
    for (; stood < asks.length; stood++) {
      const ref = asks[stood]!['ref'] as { __refnum: { index: number } } | undefined ?? (asks[stood] as { __refnum: { index: number } });
      up.add(ref.__refnum.index);
      w.peer.sendEvent('ActorRevive', { ref: contentRef(ref.__refnum.index), cellKey: CELL, epoch: w.epoch });
    }
  }, 50);
  t.after(() => clearInterval(timer));
  const count = (f: Friend, rec: string): number => w.server.playerStore.getCached(f.charId)?.kills?.[rec] ?? 0;
  return {
    w, up, count, lying,
    /** How often the simulator was asked to stand one of them up. A character's own copy that falls is one of these too: it stands again for
     *  everybody else, not for them. */
    rises: (): number => eventsOf(w.peer, 'ActorRevive').length,
    /** How often one of them stood up on this character's own screen. */
    seen: (f: Friend): number => eventsOf(f.c, 'ActorRevive').length,
    both: (f: Friend): number[] => [count(f, HULKIN), count(f, VERM)],
    /** Their own page runs the fabricants' scripts: gone while there is no attack, there once it has begun. */
    show: (f: Friend, enabled: boolean): void => { for (const i of ALL) f.c.sendEvent('ObjectEnabled', { ref: contentRef(i), cellKey: CELL, enabled, script: 'fab_attack_1' }); },
    fall: (i: number, by?: Friend): void => {
      assert.ok(up.delete(i), `${i} stands`);
      w.peer.sendEvent('ActorDeath', { ref: contentRef(i), cellKey: CELL, epoch: w.epoch, deathNo: ++no, killedRecordId: KIND.get(i)!, ...(by ? { killerPlayerId: by.id, hitters: [by.id] } : {}), x: 4096, y: 4096, z: 0, rotZ: 0 });
    },
    attack: async (f: Friend): Promise<void> => {
      f.c.sendEvent('JournalEntry', { questId: Q, index: 10 });
      await until(() => w.server.playerStore.getCached(f.charId)?.journal?.[Q] === 10, `${f.name}: the attack`);
    },
  };
}
type Plaza = Awaited<ReturnType<typeof plaza>>;
/** The fight goes on until nobody stands any more: the guards strike whoever is up, the friend now and then. */
async function fight(p: Plaza, done: () => boolean, friend?: Friend, ms = 40_000): Promise<void> {
  const end = Date.now() + ms;
  for (let n = 0; !done() && Date.now() < end; n++) {
    const next = ALL.find((i) => p.up.has(i));
    if (next !== undefined) p.fall(next, friend && n % 3 === 2 ? friend : undefined);
    await settle(400);
  }
}
const full = (p: Plaza, f: Friend): boolean => p.both(f).every((n) => n >= 4);
const said = (f: Friend, rec: string): unknown => eventsOf(f.c, 'WorldKillCount').filter((v) => v['refId'] === rec).at(-1)?.['count'];

test('the guards and the friend kill them all: both of the party count four and four, the stranger nothing they do not see', async (t) => {
  const p = await plaza(t), a = await p.w.join('Avis'), b = await p.w.join('Brannoc'), c = await p.w.join('Cleo');
  p.w.party(a, b);
  for (const f of [a, b, c]) p.show(f, false);
  await settle(2500);
  for (const f of [a, b]) { await p.attack(f); p.show(f, true); }
  await settle(1000);
  for (const f of [a, b]) p.w.awake(f);
  await fight(p, () => full(p, a) && full(p, b), b);
  assert.deepEqual({ a: p.both(a), b: p.both(b), c: p.both(c) }, { a: [4, 4], b: [4, 4], c: [0, 0] });
  for (const f of [a, b]) assert.deepEqual([said(f, HULKIN), said(f, VERM)], [4, 4], `${f.name}'s game is told`);
});

for (const [how, before] of [['three', [50, 60, 61]], ['all eight', ALL]] as const) {
  test(`the guards had killed ${how} before the attack began: they stand up for it, and the count still comes to four and four`, async (t) => {
    const p = await plaza(t), a = await p.w.join('Avis'), b = await p.w.join('Brannoc'), c = await p.w.join('Cleo');
    p.w.party(a, b);
    for (const f of [a, b, c]) p.show(f, false);
    await settle(2500);
    for (const i of before) p.fall(i);
    await settle(WorldState.WANTED_RISE_MS + 1500);
    assert.deepEqual(p.both(a), [0, 0], 'fallen where the player could not see them: nothing counted, as nothing was there');
    for (const f of [a, b]) { await p.attack(f); p.show(f, true); }
    for (const f of [a, b]) p.w.awake(f);
    await settle(300);
    await fight(p, () => full(p, a) && full(p, b), b);
    assert.deepEqual({ a: p.both(a), b: p.both(b), c: p.both(c) }, { a: [4, 4], b: [4, 4], c: [0, 0] });
  });
}

/** Three have fallen, then the attack begins for `who` and the fight goes on until they have their four and four. */
async function afterThree(p: Plaza, who: Friend[], ms?: number): Promise<void> {
  for (const f of who) p.show(f, false);
  await settle(2500);
  for (const i of [50, 60, 61]) p.fall(i);
  await settle(WorldState.WANTED_RISE_MS + 1500);
  for (const f of who) { await p.attack(f); p.show(f, true); p.w.awake(f); }
  await settle(300);
  await fight(p, () => who.every((f) => full(p, f)), undefined, ms);
}
const LONG = WorldState.WANTED_RISE_MS + 5000; // two passes of the simulator after the wait

test('once the count is complete nothing stands up any more: not for them, not past the stage, not for somebody without the quest', async (t) => {
  const p = await plaza(t), a = await p.w.join('Avis');
  await afterThree(p, [a]);
  assert.deepEqual(p.both(a), [4, 4]);
  assert.ok(Object.values(p.lying()).every((d) => d.reset === true), 'each lies there for two hours at most, as a quest\'s own');
  await settle(1000);
  const seen = p.seen(a);
  assert.ok(seen <= 3, `before them stand at most the three that had fallen, once each: ${seen}`);
  for (const i of [50, 51, 60]) if (p.up.has(i)) p.fall(i); // the guards go on in the world of all the others
  await settle(1000);
  const had = p.rises();
  await settle(LONG);
  assert.equal(p.rises(), had, 'the count is complete, the journal still at 10');
  a.c.sendEvent('JournalEntry', { questId: Q, index: 30 });
  const c = await p.w.join('Cleo'); // no quest of theirs
  const d = await p.w.join('Dorn');
  d.c.sendEvent('JournalEntry', { questId: Q, index: 30 }); // past it, and never counted one
  await settle(LONG);
  assert.equal(p.rises(), had, 'nobody here needs one');
  assert.deepEqual([p.both(a), p.both(c), p.both(d)], [[4, 4], [0, 0], [0, 0]]);
  assert.equal(p.seen(a), seen, 'nor did one rise on their screen');
});

test('the leader lacks two of each, the friend has four of each: they stand up for the leader until those have fallen, and the friend counts none twice', async (t) => {
  const p = await plaza(t), b = await p.w.join('Brannoc');
  await p.attack(b); p.show(b, true);
  await settle(500);
  await fight(p, () => full(p, b), b);
  assert.deepEqual(p.both(b), [4, 4]);
  await settle(LONG);
  const before = p.rises();
  await settle(LONG);
  assert.equal(p.rises(), before, 'the friend alone wakes nobody');
  const a = await p.w.join('Avis');
  p.w.server.playerStore.getCached(a.charId)!.kills = { [HULKIN]: 2, [VERM]: 2 };
  p.w.party(a, b);
  await p.attack(a); p.show(a, true);
  for (const f of [a, b]) p.w.awake(f);
  await fight(p, () => full(p, a), b);
  await settle(1000);
  const had = p.rises(), seen = p.seen(a), friend = p.seen(b);
  assert.ok(p.both(a).every((n) => n >= 4), `the leader: ${p.both(a).join()}`);
  assert.deepEqual(p.both(b), [4, 4], 'the friend');
  assert.ok(seen <= ALL.length, `each once at most: ${seen}`);
  await settle(LONG);
  assert.deepEqual([p.rises(), p.seen(a), p.seen(b)], [had, seen, friend], 'and then no more');
});

for (const partyTarget of ['leader', 'needed', 'story']) test(`the leader has four of each and the friend lacks two: with partyTarget "${partyTarget}" they ${partyTarget === 'leader' ? 'do not stand up, and the friend stays below four' : 'stand up for the friend'}, and the leader counts none twice`, async (t) => {
  const p = await plaza(t, { ...TABLES, 'victim-refs.json': { [CELL]: Object.fromEntries([...KIND].map(([i, id]) => [`c:${i}:0`, id])) } }, undefined, { partyTarget });
  const a = await p.w.join('Avis');
  await p.attack(a); p.show(a, true);
  await settle(500);
  await fight(p, () => full(p, a), a);
  assert.deepEqual(p.both(a), [4, 4]);
  const b = await p.w.join('Brannoc');
  p.w.server.playerStore.getCached(b.charId)!.kills = { [HULKIN]: 2, [VERM]: 2 };
  p.w.party(a, b);
  await p.attack(b); p.show(b, true);
  for (const f of [a, b]) p.w.awake(f);
  await fight(p, () => full(p, b), a, partyTarget === 'leader' ? 15_000 : undefined);
  assert.ok(p.both(b).every((n) => (partyTarget === 'leader' ? n < 4 : n >= 4)), `the friend: ${p.both(b).join()}`);
  assert.deepEqual(p.both(a), [4, 4], 'the leader');
});

test('a character who is stuck at three of four when the new table comes goes on without a repair', async (t) => {
  const old = await plaza(t, OLD), a = await old.w.join('Avis');
  await afterThree(old, [a], 15_000);
  const stuck = old.both(a);
  assert.ok(stuck.some((n) => n > 0 && n < 4), `stuck with the old table: ${stuck.join()}`);
  await old.w.stop();
  const p = await plaza(t, TABLES, old.w.dataDir), back = await p.w.join('Avis', true);
  assert.deepEqual(p.both(back), stuck, 'their record is as it was');
  await fight(p, () => full(p, back));
  assert.deepEqual(p.both(back), [4, 4]);
});

const D = process.env.OMW_MWDATA ?? join(fileURLToPath(new URL('../../', import.meta.url)), 'play', 'mwdata');
const FILES = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(D, f));
test('retail: the stages for which a script counts several dead, all of them', { skip: !FILES.every((f) => existsSync(f)) && 'retail masters absent' }, () => {
  const rows = Object.entries((scan(FILES) as { storyKills: Record<string, { quest: string; index: number; source: string; n?: number }[]> }).storyKills)
    .flatMap(([actor, ks]) => ks.filter((k) => k.source?.startsWith('script:') && k.n !== undefined).map((k) => `${actor} ${k.n} ${k.quest} ${k.index}`));
  assert.deepEqual(rows.sort(), ['bm_werewolf_skaal2a 2 bm_skaalattack 30', 'fabricant_hulkin_attack 4 tr_mhattack 30', 'fabricant_verm_attack 4 tr_mhattack 30',
    'lich_profane_unique 5 tr_shrinedead 50', 'wolfgiver_f_nord 2 bm_wolfgiver 120']);
});
