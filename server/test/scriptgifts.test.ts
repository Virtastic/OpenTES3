// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: WHAT SCRIPTS GIVE, WITH A FRIEND BESIDE. Dialogue gifts are finding 1620's page; here the shrines' (a script that gives and
// writes the stage) through the credit code, and what a script lays on a body or into a chest: each friend's page runs the
// script for itself and reports it, so each has to find it once, and nobody twice. The scripts themselves are not run here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { MW } from './esmfacts';
import { creditServer } from './creditserver';
import { buildEffectTables } from '../src/phase/effectcheck';
import { contentRef, eventsOf, groupWorld, settle, until, GROUP_CELL as CELL, type Body, type Friend, type GroupWorld } from './partygroup';

const skip = MW === undefined || !existsSync(join(MW, 'Bloodmoon.esm')) ? 'no retail Data Files' : false;
// Not in the list: DA_MolagBal 10 (the key to Menta Na) and TT_RuddyMan 100 are a quest's first stage, which credit leaves to each one's own click.
const SHRINES: [string, number, string, number?][] = [
  ['da_azura', 30, 'misc_soulgem_azura'], ['da_boethiah', 70, 'katana_goldbrand_unique'], ['da_malacath', 70, 'helm_bearclaw_unique'],
  ['da_mehrunes', 40, "mehrunes'_razor_unique"], ['da_mephala', 60, 'ring_khajiit_unique', 50],
  ['da_molagbal', 30, 'mace of molag bal_unique'], ['da_sheogorath', 70, 'spear_mercy_unique'], ['tt_assarnibibi', 100, 'ebon_plate_cuirass_unique'],
  ['bm_wildhunt', 69, 'bm_ring_hircine'],
];
test('what a script gives with its stage reaches the friend once', { skip }, async () => {
  // @ts-ignore -- plain .mjs tools, no types
  const [{ scan }, { defaultContentList }] = await Promise.all([import('../tools/scan-quests.mjs'), import('../tools/content-args.mjs')]);
  const scanned = scan(defaultContentList(MW!)) as { quests: Record<string, { stages: number[] }> };
  const tables = buildEffectTables(scanned as never, scanned.quests as never), wrong: string[] = [];
  for (const [q, stage, item, from] of SHRINES) {
    const before = from ?? Math.max(0, ...scanned.quests[q]!.stages.filter((s) => s < stage));
    const s = creditServer(['first', 'friend'], tables);
    if (before > 0) for (const who of ['first', 'friend']) s.setJournal(who, q, before);
    const got = s.write('first', q, stage).friend, want = JSON.stringify({ [item]: 1 });
    if (got?.stage !== stage || JSON.stringify(got.items) !== want) wrong.push(`${q} ${before} -> ${stage}: ${JSON.stringify(got)}`);
  }
  assert.deepEqual(wrong, []);
});

// The body or chest, what its script lays there, its row in phase-refs.json (as the retail tables have it), and `shared`: Fight 80 or
// more, so it is fought and dies in the world everybody shares.
interface Laid { id: string; item: string; n: number; script: string; own?: { ops: string[]; stages: string[] }; shared?: true }
const BODIES: Laid[] = [
  { id: 'rabinna', item: 'ingred_moon_sugar_01', n: 20, script: 'rabinna_death', own: { ops: ['aifollow'], stages: ['mv_slavemule:30'] } },
  { id: 'antonius nuncius', item: 'key_nuncius', n: 1, script: 'nunciuskeyscript', own: { ops: ['additem'], stages: [] } },
  { id: 'wolfgiver_f_nord', item: 'ingred_innocent_heart', n: 1, script: 'wolfenderinnocent', own: { ops: ['additem', 'disable', 'enable', 'resurrect', 'startcombat'], stages: ['bm_wolfgiver:110', 'bm_wolfgiver:80'] } },
  { id: 'stacey', item: 'skeleton_key', n: 1, script: 'staceyscript', own: { ops: ['additem', 'disable'], stages: ['tg_killhardheart:100'] } },
  { id: 'raxle berne', item: 'ingred_vampire_dust_01', n: 1, script: 'vampire_berne', own: { ops: ['additem'], stages: ['va_vampblood:50'] } },
  { id: 'gergio', item: 'ingred_vampire_dust_01', n: 1, script: 'vampire_berne', own: { ops: ['additem'], stages: [] }, shared: true },
];
const X = 'c:50:1';
let ops = 0;
async function hall(t: test.TestContext, l: Laid, classes: boolean): Promise<{ w: GroupWorld; all: Friend[] }> {
  const w = await groupWorld(t, { sharing: { scriptClasses: classes } }, { [CELL]: l.own ? { 'c:50:0': { id: l.id, ...l.own } } : {} }, {
    'script-classes.json': { [l.script]: { run: 'client', why: ['reads-player'], attachedTo: [l.id], analysis: { onDeath: true, readsPlayer: ['journal'], journalRead: [], globalsWritten: [], refWrites: [] } } },
  });
  const all = [await w.join('Avis'), await w.join('Bela')];
  w.party(all[0]!, all[1]!);
  await settle(300);
  return { w, all };
}
/** As the page does: the script's effect, and its own report of the same item (objects.lua flushScriptItemOps). */
async function lays(f: Friend, l: Laid): Promise<void> {
  f.c.sendEvent('ScriptEffect', { kind: 'additem', ref: contentRef(50), cellKey: CELL, script: l.script, args: { item: l.item, count: l.n } });
  f.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [] });
  f.c.sendEvent('ContainerOpRequest', { ref: contentRef(50), cellKey: CELL, opId: ++ops, op: 'put', itemId: l.item, n: l.n });
  await settle(200);
}
async function answer(w: GroupWorld, contents: { id: string; n: number }[]): Promise<void> {
  for (const e of w.peer.inbox.events.splice(0)) {
    if (e.name !== 'ContainerSeedAsk') continue;
    const ask = e.value as Body;
    w.peer.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents, ...(ask['vphase'] ? { vphase: ask['vphase'] as string } : {}), ...(ask['corpse'] ? { corpse: ask['corpse'] as string } : {}) });
  }
  await settle(300);
}
/** How many of the thing this friend can take, one by one kind of take: all there are, then one more. */
async function finds(w: GroupWorld, f: Friend, l: Laid): Promise<number> {
  f.c.inbox.events = f.c.inbox.events.filter((e) => e.name !== 'ContainerState');
  f.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [] });
  await settle(250);
  await answer(w, [{ id: 'iron dagger', n: 1 }]);
  const n = ((eventsOf(f.c, 'ContainerState').pop()?.['items'] ?? []) as { id: string; n: number }[]).filter((i) => i.id.toLowerCase() === l.item).reduce((a, i) => a + i.n, 0);
  if (n === 0) return 0;
  const opId = ++ops;
  f.c.sendEvent('ContainerOpRequest', { ref: contentRef(50), cellKey: CELL, opId, op: 'take', itemId: l.item, n });
  for (let i = 0; i < 60 && !eventsOf(f.c, 'ContainerOpResult').some((r) => r['opId'] === opId); i++) await settle(50);
  return eventsOf(f.c, 'ContainerOpResult').find((r) => r['opId'] === opId)?.['ok'] === true ? n : -n;
}
for (const l of BODIES) for (const classes of [true, false]) test(`${l.id}, script classes ${classes ? 'on' : 'off'}: both friends who struck find ${l.n} ${l.item} on the body`, async (t) => {
  const { w, all } = await hall(t, l, classes);
  if (l.own && !l.shared) { w.blow(all[0]!, 50, l.id); await settle(500); }
  const v = w.server.world.variantRouteFor(all[0]!.me, CELL, X);
  w.peer.inbox.events.length = 0;
  w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, ...(v ? { vphase: v } : {}), deathNo: 1, killedRecordId: l.id, killerPlayerId: all[0]!.id, hitters: all.map((f) => f.id) });
  await settle(400);
  await answer(w, [{ id: 'iron dagger', n: 1 }]);
  for (const f of all) await lays(f, l);
  assert.deepEqual([await finds(w, all[0]!, l), await finds(w, all[1]!, l)], [l.n, l.n]);
});

test('script classes off: the holder ran the same script, and its body holds the dust already: one, not two; nor a second for a second report', async (t) => {
  const l = BODIES.find((b) => b.shared)!, { w, all } = await hall(t, l, false);
  w.peer.sendEvent('ActorDeath', { ref: contentRef(50), cellKey: CELL, epoch: w.epoch, deathNo: 1, killedRecordId: l.id, killerPlayerId: all[0]!.id, hitters: all.map((f) => f.id) });
  await settle(400);
  await lays(all[0]!, l);
  await answer(w, [{ id: l.item, n: l.n }]);
  assert.equal(await finds(w, all[0]!, l), 1);
  await lays(all[0]!, l);
  assert.equal(await finds(w, all[0]!, l), 0);
});

const CHEST: Laid = { id: 'com_chest_02_maryn', item: 'ingred_raw_ebony_01', n: 5, script: 'colonychestmaryn', own: { ops: ['additem', 'disable', 'enable'], stages: ['co_6:10', 'co_6a:10'] } };
for (const classes of [true, false]) test(`Maryn's chest, script classes ${classes ? 'on' : 'off'}: each friend finds the five their own script put in, the second once the party has parted`, async (t) => {
  const { w, all } = await hall(t, CHEST, classes);
  for (const f of all) { f.c.sendEvent('ContainerOpen', { ref: contentRef(50), cellKey: CELL, contents: [] }); await settle(200); await answer(w, []); await lays(f, CHEST); }
  // Together they look into the leader's chest (the party's world): what the leader took is gone from it. Their own waits in their own.
  assert.equal(await finds(w, all[0]!, CHEST), 5);
  w.server.social.partyLeave(all[1]!.me.accountKey);
  await until(() => w.server.partyPhase.partyWorldOf(all[1]!.me, CELL) === undefined, 'each in their own world');
  await settle(300);
  assert.equal(await finds(w, all[1]!, CHEST), 5);
});
