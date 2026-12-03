// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1221: THE TOTEM OF CLAW AND FANG, THE SKAAL PATH AND THE WEREWOLF PATH IN ONE TOMB. Ticket
// OT3-1030 (multiplayer end to end, Bloodmoon: the werewolf path versus the Skaal path). s724 plays
// the fork itself (B cured: Blodskaal; A keeps the wolf: Hircine's first dream, BM_Ceremony2 10);
// nothing followed the two characters past it. They meet again here: the same tomb, the same totem,
// opposite quests.
//
// Bloodmoon.esm (every INFO below is pinned by server/test/bloodmoon-lines.test.ts, LINES):
//   THE SKAAL PATH (BM_Ceremony1, "The Totem of Claw and Fang"): Korst greets the Blodskaal with the
//     Ristaag (240861350657846783); "Ristaag" (212221359119662936) writes 10, "Totem of Claw and
//     Fang" (3617189622590827468) 20. In "Solstheim, Tombs of Skaalara" ten werewolf_ceremony NPCs
//     (wereCeremonyScript) hide below BM_Ceremony1 10 and stand, as wolves, from it; the totem lies
//     in chest_clawfang_unique (totemchestScript: a PCWerewolf 1 player is refused with a message;
//     the totem in the pack writes 30). Back with Korst: the greeting 18275261532012623029, the topic
//     253583915584114124 takes the totem, gives BM_summonwolf and writes 100, and "please the
//     All-Maker" (2749520910868810387) opens the Ristaag (BM_BearHunt1 10).
//   THE WEREWOLF PATH (BM_Ceremony2, "Dream of Hircine"): the dream sends the wolf to DEFEND the
//     totem. Five skaal_hunter2 (hunter3Script) hide below BM_Ceremony2 10 and stand from it, each
//     death raising the global huntersdead; from 4 deaths active_BM_huntercentral (hunterScript)
//     places a skaal_hunter every 18 s at the pop spot farthest from the player (up to 3 at a time,
//     until 12 dead); a placed hunter (hunter2Script) runs for the totem and, out of the door with
//     it, fails the quest (105); at 12 dead and none left it writes BM_Ceremony2 50. Korst turns
//     the werewolf away (14886229411303327677, Goodbye).
// The two paths are the same refs seen through two journals: A must never see B's wolves or B's
// open chest, B never A's hunters, and neither side's blows may land on the other player.
//
// What it proves (A: BM_SkaalAttack 50, PCWerewolf 1, BM_Ceremony2 10; B: BM_SkaalAttack 100:
// SEAMS for s723/s724):
//   1. In the Shaman's Hut B takes the Ristaag and the totem errand by real clicks (10, 20); Korst
//      greets A, beside B, with the werewolf's goodbye. A's journal has no BM_Ceremony1.
//   2. In the tomb A sees the skaal_hunter2 and none of the werewolf_ceremony; B the reverse.
//   3. A opens the totem chest: refused (no container window), no totem. B takes the totem from the
//      same chest (loot:): B holds it and reads 30; world.db's chest row (A's world) still holds the
//      totem and no character's view of it does (A's chest keeps A's totem, for A's hunters).
//   4. B goes back to Korst: the totem is taken, BM_summonwolf is B's, 100, then the Ristaag (10).
//   5. A, alone in the tomb, kills the hunters with real blows (hitn:, the nearest living
//      skaal_hunter2 or placed skaal_hunter) until BM_Ceremony2 50; B's huntersdead and journal
//      never move. The peer's log shows no hunter blow on B's avatar and no werewolf blow on A's.
//   6. The stored records agree (A: 50, huntersdead >= 12, no BM_Ceremony1; B: 100, BearHunt1 10,
//      BM_summonwolf, no totem, no BM_Ceremony2); A relogs in the tomb and keeps 50 with no hunter
//      standing; B relogs and keeps 100.
// THE HOOKS, plainly: quest:/gvar:/mwscript: AddSpell for the SEAMS; mwscript: PositionCell between
// the hut and the tomb (scriptMove); snapto: inside the tomb; activate: for A's hand on the chest
// (s211); loot: for B's take (s429); hitn: for the blows; sethpbase:/sethp: (toughen, keepFull).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - PositionCell 0 -150 -60 lands inside the tomb's first hall, and snapto: (-16,-7180,-111)
//     beside the chest;
//   - wereCeremonyScript and hunter3Script run on the client of the character whose journal they
//     read, so the Enable/Disable are that character's facts (s723's werewolves did);
//   - hunterScript's PlaceAtMe skaal_hunter makes a net actor on A's screen only (s725's
//     PlaceAtPC werewolves did) that hitn: can strike, and hunter2Script's OnDeath counts it;
//   - A in human form at PCWerewolf 1 is a target for the hunters, not for the Skaal of the hut.
// The dream that closes A's quest (BM_Ceremony2 100, WereChangeScript's dreamcount 1, a werewolf
// night) is not played: it needs s724's whole three-day chain first (a gap, filed).
// SKIPS without Bloodmoon.esm or the phase tables. RETAIL DATA + managed peer + TEST_HOOKS.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, goneExpr, probeAll, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { rowStacks } from './s1030-item-states-honest-paths.mjs';
import { LONG, countOf, countUntil, relogFresh, toughen } from './_journey.mjs';
import { stageOf } from './_dialogue.mjs';
import { runLine } from './_trib.mjs';
import { snapTo, uiModeOf } from './_dayone.mjs';
import {
  gOf, goInto, noLuaErrors, pairIn, seam, seamGlobal, seamStage, skipWithoutBloodmoon, stageIs, storedGlobal,
  storedOf, storedSpells, storedStage, storedUntil, tablesEnv, talkLines,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

export const HUT = "Skaal Village, Shaman's Hut", TOMB = 'Solstheim, Tombs of Skaalara';
const KORST = 'korst wind-eye', HUT_VIA = 'furn_com_cauldron_02', TOMB_VIA = 'ex_bm_tomb_door_skaalara';
const IN_HUT = { x: 0, y: 60, z: -200 }, IN_TOMB = { x: 0, y: -150, z: -60 }, BY_CHEST = { x: -16, y: -7180, z: -111 };
export const CHEST_LOCK = 30; // Bloodmoon.esm, Tombs of Skaalara ref 13953
export const CHEST = 'chest_clawfang_unique', TOTEM = 'misc_bm_clawfang_unique', WOLVES = 'werewolf_ceremony';
export const HUNTERS = ['skaal_hunter2', 'skaal_hunter'];
const SPELL = 'bm_summonwolf', MARKS = [12210, 12211], SIDES = [0, Math.PI];
/** The seams each one starts from. */
export const START = {
  a: { journal: { bm_skaalattack: 50, bm_ceremony2: 10 }, globals: { pcwerewolf: 1 } },
  b: { journal: { bm_skaalattack: 100 }, globals: {} },
};
const SB = (journal = {}, extra = {}) => ({ journal: { ...START.b.journal, ...journal }, globals: START.b.globals, ...extra });
export const LINES = [
  { who: 'b', npc: KORST, cell: HUT, topic: 'greeting', info: '240861350657846783', state: SB() },
  { who: 'b', npc: KORST, cell: HUT, topic: 'ristaag', info: '212221359119662936', state: SB(), sets: { bm_ceremony1: 10 } },
  { who: 'b', npc: KORST, cell: HUT, topic: 'totem of claw and fang', info: '3617189622590827468', state: SB({ bm_ceremony1: 10 }), sets: { bm_ceremony1: 20 } },
  { who: 'a', npc: KORST, cell: HUT, topic: 'greeting', info: '14886229411303327677', state: { journal: START.a.journal, globals: START.a.globals } },
  { who: 'b', npc: KORST, cell: HUT, topic: 'greeting', info: '18275261532012623029', state: SB({ bm_ceremony1: 30 }, { items: { [TOTEM]: 1 } }) },
  { who: 'b', npc: KORST, cell: HUT, topic: 'totem of claw and fang', info: '253583915584114124', state: SB({ bm_ceremony1: 30 }, { items: { [TOTEM]: 1 } }), sets: { bm_ceremony1: 100 } },
  { who: 'b', npc: KORST, cell: HUT, topic: 'please the all-maker', info: '2749520910868810387', state: SB({ bm_ceremony1: 100 }), sets: { bm_bearhunt1: 10 } },
];
const L = (who, topic, nth = 0) => {
  const hits = LINES.filter((l) => l.who === who && l.topic === topic);
  assert.ok(hits[nth], `s1221: no LINES entry for ${who} ${topic} #${nth}`);
  return hits[nth].info;
};

const maxHp = {};
function keepFull(ctx, c) {
  let on = true;
  const run = (async () => { while (on) { if (maxHp[c.name]) await c.cmd(`sethp:${maxHp[c.name]}`).catch(() => {}); await ctx.sleep(1_500); } })();
  return async () => { on = false; await run; };
}
const noDeath = (ctx, name, when) => {
  const d = srvEvents(ctx, 'player.death').filter((e) => e.name === name);
  assert.equal(d.length, 0, `${name} died ${when} (${d.length}x, last ${JSON.stringify(d.slice(-1)[0] ?? null)})`);
};
/** The peer's blows on avatars by each family of attacker: { hunters: Set(victim), wolves: Set(victim) }. */
function blowsOnAvatars(ctx) {
  const out = { hunters: new Set(), wolves: new Set() };
  for (const l of String(ctx.serverLogTail(1e9)).split('\n')) {
    const m = /hit on peer: (Generated:\w+) by (\S+)/.exec(l);
    if (!m) continue;
    if (/^skaal_hunter/i.test(m[2])) out.hunters.add(m[1]);
    else if (/^werewolf_ceremony/i.test(m[2])) out.wolves.add(m[1]);
  }
  return out;
}
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
/** OT3-1468: a hunter record that may still stand. The probe keeps ONE row per record, the
 *  NEAREST body (OT3-897), and n of them: after two kills the nearest skaal_hunter2 was a corpse
 *  while three more stood in the tomb, and the defence stopped swinging (59a34a14: huntersdead
 *  stuck at 2, so hunterScript, which pops from 4 dead, never placed a skaal_hunter). hitn: takes
 *  the nearest LIVE body of the record itself, so a dead nearest row with n > 1 is still a target. */
export const mayStand = (row) => !!row && (row.dead !== true || Number(row.n ?? 1) > 1);
/** A record whose nearest row stands first; else, by turns, one with more bodies behind a corpse
 *  (a re-run fixed on skaal_hunter2's corpse row while hunterScript's three skaal_hunter stood). */
let turn = 0;
export const pickHunter = (p, n = turn++) => {
  const live = HUNTERS.find((r) => p[r] && p[r].dead !== true);
  if (live) return live;
  const maybe = HUNTERS.filter((r) => mayStand(p[r]));
  return maybe.length ? maybe[n % maybe.length] : null;
};
const livingHunter = async (c) => pickHunter(await probeAll(c));
/** A hunter whose nearest body is alive and enabled (the relog check: no guesses). */
export const standingHunter = (p) => HUNTERS.find((r) => p[r] && p[r].dead !== true && p[r].enabled !== false && Number(p[r].hp ?? 1) > 0);

/** A defends the totem: real blows on the nearest living hunter until BM_Ceremony2 50. */
async function defend(ctx, a, budgetMs = 10 * 60_000) {
  let blows = 0, last = '';
  for (const until = Date.now() + budgetMs; Date.now() < until;) {
    const j = Number(await stageOf(a, 'bm_ceremony2') ?? 0);
    if (j === 105) assert.fail(`A failed the defence: a Skaal hunter left with A's totem (BM_Ceremony2 105; huntersdead ${await gOf(a, 'huntersdead')})`);
    if (j >= 50) return blows;
    const rec = await livingHunter(a);
    const now = `huntersdead ${await gOf(a, 'huntersdead')}, huntercount ${await gOf(a, 'huntercount')}, living ${rec ?? '-'}`;
    if (now !== last) { ctx.log(`  A: ${now}`); last = now; }
    if (rec) { await a.cmd(`hitn:${rec}:900`); blows++; await ctx.sleep(1_000); } else await ctx.sleep(2_000);
    noDeath(ctx, a.name, 'defending the totem');
    assert.equal((await cellOf(a)).toLowerCase(), TOMB.toLowerCase(), `A left the tomb during the defence (now "${await cellOf(a)}")`);
  }
  assert.fail(`A's defence did not reach BM_Ceremony2 50 in ${budgetMs / 60_000} min (${last}; netObjects ${await a.eval('window.omw.state.netObjects||"{}"')})`);
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs retail data)'); return; }
  if (!ctx.startSimPeer('-20,25')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await pairIn(ctx, HUT, 'tz', MARKS);

  // --- 0. the fork of s724, as seams.
  for (const [c, who] of [[a, 'a'], [b, 'b']]) {
    for (const [q, n] of Object.entries(START[who].journal)) await seamStage(ctx, c, q, n, who === 'a' ? 's723 (the siege) and s724 (the wolf kept, the first dream)' : 's723 and s724 (cured: Blodskaal)');
    for (const [g, v] of Object.entries(START[who].globals)) await seamGlobal(ctx, c, g, v, 's724 (WereCheckScript after three days)');
  }
  seam(ctx, a, '"werewolf blood" is not added: the disease turned into PCWerewolf 1 (s724); A stays in human form by day');

  // --- 1. Korst: B's errand, A's goodbye.
  await talkLines(ctx, b, KORST, { greeting: L('b', 'greeting'), side: SIDES[1], steps: [{ topic: 'ristaag', info: L('b', 'ristaag') }, { topic: 'totem of claw and fang', info: L('b', 'totem of claw and fang') }] });
  await stageIs(b, 'bm_ceremony1', 20, "Korst's errand");
  await talkLines(ctx, a, KORST, { greeting: L('a', 'greeting'), side: SIDES[0] });
  assert.equal(await stageOf(a, 'bm_ceremony1'), undefined, "B's errand reached A's journal");
  assert.equal(Number(await stageOf(b, 'bm_ceremony2') ?? 0), 0, "A's dream reached B's journal");
  ctx.log('ok 1: B took the Ristaag and the totem errand (BM_Ceremony1 20); Korst turned the werewolf A away');

  // --- 2. One tomb, two quests.
  [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);
  const stops = [keepFull(ctx, a), keepFull(ctx, b)];
  try {
    for (const [c, dx] of [[a, 0], [b, 160]]) await goInto(ctx, c, HUT_VIA, TOMB, { ...IN_TOMB, x: IN_TOMB.x + dx });
    await a.waitFor(standingExpr(HUNTERS[0]), LONG, `A (BM_Ceremony2 10) never saw a ${HUNTERS[0]} standing in the tomb (hunter3Script's Enable)`);
    await b.waitFor(standingExpr(WOLVES), LONG, `B (BM_Ceremony1 20) never saw a ${WOLVES} standing in the tomb (wereCeremonyScript's Enable)`);
    await ctx.sleep(5_000);
    assert.ok(await a.eval(goneExpr(WOLVES)), `A sees B's ${WOLVES}: ${JSON.stringify((await probeAll(a))[WOLVES])}`);
    assert.ok(await b.eval(goneExpr(HUNTERS[0])), `B sees A's ${HUNTERS[0]}: ${JSON.stringify((await probeAll(b))[HUNTERS[0]])}`);
    ctx.log(`ok 2: A sees ${(await probeAll(a))[HUNTERS[0]]?.n ?? '?'} hunters and no wolf; B sees ${(await probeAll(b))[WOLVES]?.n ?? '?'} wolves and no hunter`);

    // --- 3. The chest: A refused, B takes the totem.
    await snapTo(ctx, a, BY_CHEST, { cell: TOMB, within: 300, what: 'the totem chest' });
    await a.cmd(`activate:${CHEST}`);
    await ctx.sleep(3_000);
    assert.notEqual((await uiModeOf(a)).toLowerCase(), 'container', 'the totem chest opened for the werewolf A (totemchestScript refuses PCWerewolf 1)');
    assert.equal(await countOf(a, TOTEM), 0, 'the werewolf A got the totem');
    await snapTo(ctx, a, IN_TOMB, { cell: TOMB, within: 300, what: "the tomb's first hall" });
    await snapTo(ctx, b, BY_CHEST, { cell: TOMB, within: 300, what: 'the totem chest' });
    // OT3-1468: the chest is LOCKED in Bloodmoon.esm (ref 13953, lock level 30). A player picks it or
    // casts Open; the loot: hook alone opened it on B's engine while the server, rightly, sent B no
    // contents (world.container_locked_for_viewer, 91d737a5 x2): "moved:1" and no totem kept.
    seam(ctx, b, `${CHEST}'s lock 30 opened by Unlock (lockpicking is not played): B's own unlock (OT3-576)`);
    await runLine(ctx, b, CHEST, 'Unlock');
    await ctx.sleep(2_000); // the cell poll reports the script's Unlock as B's own (ObjectLock)
    await b.cmd(`loot:${CHEST}:${TOTEM}`);
    assert.ok(await countUntil(ctx, b, TOTEM, (n) => n > 0) > 0, `B did not get the totem from the chest (lootTest ${await b.eval('window.omw.state.lootTest||""')})`);
    await stageIs(b, 'bm_ceremony1', 30, 'the totem in the pack (totemScript)');
    // Per-character loot (OT3-82): B's take empties B's view of the chest; the chest's own row,
    // which A's world reads (A never opened it), keeps the totem (world.db, written behind: polled).
    let rows = [];
    for (const until = Date.now() + 90_000; Date.now() < until; await ctx.sleep(3_000)) {
      rows = await rowStacks(ctx.serverDataDir, TOMB.toLowerCase(), TOTEM).catch((e) => [{ error: String(e?.message ?? e) }]);
      if (rows.some((r) => r.who === 'row' && r.n >= 1)) break;
    }
    assert.ok(rows.some((r) => r.who === 'row' && r.n >= 1), `world.db's chest row in the tomb no longer holds the totem after B's take (A's copy is gone): ${JSON.stringify(rows)}`);
    assert.ok(!rows.some((r) => r.who.startsWith('view:') && r.n >= 1), `a character's view of the chest still holds the totem after B's take: ${JSON.stringify(rows)}`);
    assert.equal(await countOf(a, TOTEM), 0, "B's totem reached A's pack");
    ctx.log('ok 3: the chest refused the werewolf; B took the totem from B\'s chest (30) and A\'s copy still holds it');

    // --- 4. B home to Korst; the Ristaag.
    await goInto(ctx, b, TOMB_VIA, HUT, IN_HUT);
    await talkLines(ctx, b, KORST, { greeting: L('b', 'greeting', 1), side: SIDES[1], steps: [{ topic: 'totem of claw and fang', info: L('b', 'totem of claw and fang', 1) }, { topic: 'please the all-maker', info: L('b', 'please the all-maker') }] });
    await stageIs(b, 'bm_ceremony1', 100, 'the totem returned');
    await stageIs(b, 'bm_bearhunt1', 10, 'the Ristaag');
    assert.equal(await countOf(b, TOTEM), 0, 'Korst did not take the totem');
    ctx.log('ok 4: B returned the totem (100, BM_summonwolf) and was given the Ristaag (BM_BearHunt1 10)');

    // --- 5. A defends A's totem.
    const blows = await defend(ctx, a);
    ctx.log(`ok 5: A held the tomb: BM_Ceremony2 50 after ${blows} blows (huntersdead ${await gOf(a, 'huntersdead')})`);
    assert.equal(Number(await stageOf(b, 'bm_ceremony2') ?? 0), 0, "A's defence wrote B's BM_Ceremony2");
    assert.equal(await gOf(b, 'huntersdead'), 0, "A's kills counted on B's huntersdead");
    noDeath(ctx, a.name, 'in the tomb');
    noDeath(ctx, b.name, 'in the tomb or the hut');
  } finally { for (const s of stops) await s(); }
  const blows = blowsOnAvatars(ctx);
  ctx.log(`  the peer's blows on avatars: hunters on ${JSON.stringify([...blows.hunters])}, wolves on ${JSON.stringify([...blows.wolves])}`);
  assert.deepEqual([...blows.hunters].filter((v) => blows.wolves.has(v)), [], "one avatar was struck by A's hunters AND by B's wolves: a phase's actors fought the other player");
  assert.ok(blows.hunters.size <= 1 && blows.wolves.size <= 1, `the hunters or the wolves struck more than one avatar: ${JSON.stringify({ hunters: [...blows.hunters], wolves: [...blows.wolves] })}`);

  // --- 6. Records and relogs.
  const da = await storedUntil(ctx, MARKS[0], (d) => storedStage(d, 'bm_ceremony2') === 50);
  assert.equal(storedStage(da, 'bm_ceremony2'), 50, "A's stored BM_Ceremony2 is not 50");
  assert.ok(Number(storedGlobal(da, 'huntersdead') ?? 0) >= 12, `A's stored huntersdead is ${storedGlobal(da, 'huntersdead')}`);
  assert.equal(storedStage(da, 'bm_ceremony1'), undefined, "A's record holds B's Skaal errand");
  const db = await storedUntil(ctx, MARKS[1], (d) => storedStage(d, 'bm_bearhunt1') === 10);
  assert.deepEqual([storedStage(db, 'bm_ceremony1'), storedStage(db, 'bm_bearhunt1'), storedSpells(db).includes(SPELL), storedStage(db, 'bm_ceremony2'), Number(storedGlobal(db, 'huntersdead') ?? 0)],
    [100, 10, true, undefined, 0], "B's stored record is not the Skaal path's");
  a = await relogFresh(ctx, a, 'tz-a', { ...BOOT, startCell: TOMB });
  await stageIs(a, 'bm_ceremony2', 50, 'after the relog');
  await ctx.sleep(8_000);
  // OT3-1481: a killed hunter comes back as a corpse (dead, enabled), not hidden. Only a body that is
  // alive counts here: pickHunter's mayStand guess is for choosing a target in the defence, not evidence.
  const after = await probeAll(a);
  assert.equal(standingHunter(after), undefined, `a hunter stands again for A after the relog: ${JSON.stringify(HUNTERS.map((r) => after[r]))}`);
  b = await relogFresh(ctx, b, 'tz-b', { ...BOOT, startCell: HUT });
  await stageIs(b, 'bm_ceremony1', 100, 'after the relog');
  noLuaErrors(a, b);
  ctx.log('PASS: one tomb, two quests: the Skaal took their totem home and the wolf defended its own, neither seeing the other\'s foes');
}
