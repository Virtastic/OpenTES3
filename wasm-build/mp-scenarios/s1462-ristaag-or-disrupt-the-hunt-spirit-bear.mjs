// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1462: THE SPIRIT BEAR, THE SKAAL'S RISTAAG AGAINST THE WEREWOLF'S "DISRUPT THE HUNT". Ticket
// OT3-1043 (the second meeting of the two paths after s1221's tomb: the same woods, the same bear,
// opposite quests). s1221 ends with B holding the Ristaag at BM_BearHunt1 10 and A the werewolf at
// BM_Ceremony2 50; nothing played the hunt itself.
//
// Bloodmoon.esm (every INFO below is pinned by server/test/bloodmoon-lines.test.ts, LINES):
//   THE SKAAL PATH (BM_BearHunt1): bmStartUpScript disables Rolf Long-Tooth; Korst's "ristaag" with
//     BM_Ceremony1 >= 100 (7585277012213828179) writes 15 and ENABLES Rolf, Sattir the Bold and Grerid
//     Axe-Wife. With them dead (45, 55) Rolf's greeting (2481581481971429807) writes 60: "you and I
//     must continue", the Spirit Bear's turn. rolfScript fails the hunt (105) by daylight once it has
//     seen night after stage 25.
//   THE WEREWOLF PATH (BM_BearHunt2): the dream (10), then the Skaal trackers (weretracker2Script:
//     ten dead, no more alive) write 30: "the Skaal trackers have abandoned their quest".
//   THE BEAR (bm_bear_spr_unique, cell -21,23, spiritBearScript, client class): disabled unless
//     BM_BearHunt1 >= 60 OR BM_BearHunt2 >= 30. Its OnDeath (once): at BearHunt1 >= 60 it adds 30
//     to Rolf's disposition and writes BM_BearHunt1 75; otherwise at BearHunt2 >= 30 it writes
//     BM_BearHunt2 50. Rolf's greeting at 75 is 253293413167023317 ("the Spirit Bear is dead").
// One bear, two dead bears: each character's kill is its own and writes its own quest.
//
// What it proves (A: BM_Ceremony1 100 = SEAM for s1221's Skaal path; B: BM_BearHunt2 30, BM_Ceremony2
// 100, BM_SkaalAttack 50 = SEAMS for the werewolf's chain):
//   1. A asks Korst "ristaag" by real clicks: BM_BearHunt1 15; B has no BM_BearHunt1.
//   2. In the woods A sees Rolf (enabled by Korst's result: A's fact), B does not; at 55 (SEAM:
//      Sattir and Grerid's fights) the bear is NOT there for A and is there for B; Rolf's greeting
//      gives A 60 and the bear appears for A.
//   3. A kills A's bear with real blows: BM_BearHunt1 75, Rolf's "the Spirit Bear is dead" greeting;
//      on B's screen the bear still stands, B's BM_BearHunt2 is still 30, B has no BM_BearHunt1; the
//      server holds A's `dead` fact on the bear and none for B.
//   4. B kills B's bear: BM_BearHunt2 50; A's journal still 75.
//   5. The stored records agree (A 15 -> 75, no BM_BearHunt2; B 50, no BM_BearHunt1); both relog and
//      keep them; the bear is dead for each on its own screen.
// THE HOOKS, plainly: quest: for the SEAMS; mwscript: PositionCell/Position between the hut and the
// woods (scriptMove); hitn: for the blows; rest: (to noon, so rolfScript sees no night); sethpbase:/sethp:.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - Korst's result Enable of Rolf/Sattir/Grerid is captured as A's `enabled` facts (OT3-676) and
//     the three stand on A's screen while B sees none;
//   - Player->Position -171900 196573 1010 lands beside Rolf in -22,23, and -171480 189016 960 beside
//     the bear in -21,23;
//   - the bear dies to 900-point blows.
// SKIPS without Bloodmoon.esm or the phase tables. RETAIL DATA + managed peer + TEST_HOOKS.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, deadOrGoneExpr, goneExpr, killUntil, ownerToken, realTables, standingExpr } from './_phase.mjs';
import { LONG, relogFresh, toughen } from './_journey.mjs';
import { hourOf, isNight, keepFull, linesOf, maxHp, noDeath, restTo, stage0 } from './_bm2.mjs';
import {
  factSet, goOut, noLuaErrors, pairIn, refsOf, seamStage, skipWithoutBloodmoon, stageIs, storedStage, storedUntil, tablesEnv, talkLines,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = 'restSky = "personal"';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

export const HUT = "Skaal Village, Shaman's Hut", ROLF_CELL = '-22,23', BEAR_CELL = '-21,23';
export const KORST = 'korst wind-eye', ROLF = 'rolf long-tooth', GRERID = 'grerid axe-wife', BEAR = 'bm_bear_spr_unique';
const HUT_VIA = 'furn_com_cauldron_02';
const IN_HUT = { x: 0, y: 60, z: -200 }, BY_ROLF = { x: -171900, y: 196573, z: 1010 }, BY_BEAR = { x: -171480, y: 189016, z: 960 };
const MARKS = [12240, 12241], SIDES = [0, Math.PI];
const S = (journal, extra = {}) => ({ journal, globals: {}, ...extra });
export const LINES = [
  { who: 'a', npc: KORST, cell: HUT, topic: 'ristaag', info: '7585277012213828179', state: S({ bm_ceremony1: 100 }), sets: { bm_bearhunt1: 15 } },
  { who: 'a', npc: ROLF, cell: ROLF_CELL, topic: 'greeting', info: '2481581481971429807', state: S({ bm_ceremony1: 100, bm_bearhunt1: 55 }), sets: { bm_bearhunt1: 60 } },
  { who: 'a', npc: ROLF, cell: ROLF_CELL, topic: 'greeting', info: '253293413167023317', state: S({ bm_ceremony1: 100, bm_bearhunt1: 75 }) },
];
const L = linesOf('s1462', LINES);
/** The seams each starts from. */
export const START = {
  a: { bm_ceremony1: 100 },
  b: { bm_skaalattack: 50, bm_ceremony2: 100, bm_bearhunt2: 30 },
};

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs retail data)'); return; }
  if (!ctx.startSimPeer('-22,23')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const bearKeys = refsOf(BEAR_CELL, BEAR);
  assert.equal(bearKeys.length, 1, `the phase tables list ${bearKeys.length} ${BEAR} refs in ${BEAR_CELL}, not 1`);
  let [a, b] = await pairIn(ctx, HUT, 'rb', MARKS);
  const token = await ownerToken(ctx);
  [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);
  const stops = [keepFull(ctx, a), keepFull(ctx, b)];
  try {
    for (const [c, who] of [[a, 'a'], [b, 'b']]) {
      for (const [q, n] of Object.entries(START[who])) await seamStage(ctx, c, q, n, who === 'a' ? "s1221's Skaal path (the totem returned)" : "s724/s1221's werewolf path (the dream, the defence) and the trackers' abandoned hunt");
      // rolfScript fails the Ristaag (105) in daylight once it has seen night after stage 25: noon, so it never saw one.
      if (isNight(await hourOf(c))) await restTo(ctx, c, 12);
    }

    // --- 1. Korst: A's Ristaag.
    await talkLines(ctx, a, KORST, { side: SIDES[0], steps: [{ topic: 'ristaag', info: L('a', 'ristaag') }] });
    await stageIs(a, 'bm_bearhunt1', 15, "Korst's Ristaag (Rolf, Sattir and Grerid enabled)");
    assert.equal(await stage0(b, 'bm_bearhunt1'), 0, "A's Ristaag reached B's journal");
    ctx.log('ok 1: A took the Ristaag by Korst\'s real line (BM_BearHunt1 15); B has none');

    // --- 2. The woods: Rolf for A only; the bear by quest.
    await goOut(ctx, a, HUT_VIA, BY_ROLF, ROLF_CELL);
    await goOut(ctx, b, HUT_VIA, BY_BEAR, BEAR_CELL);
    await a.waitFor(standingExpr(ROLF), LONG, `A does not see ${ROLF} standing (Korst's result Enable: A's fact)`);
    await b.waitFor(standingExpr(BEAR), LONG, `B (BM_BearHunt2 30) does not see ${BEAR} (spiritBearScript enables it at >= 30)`);
    await ctx.sleep(5_000);
    assert.ok(await b.eval(goneExpr(ROLF)), `B sees A's ${ROLF}`);
    await seamStage(ctx, a, 'bm_bearhunt1', 55, "Sattir's and Grerid's deaths (45, 55): the creatures' fights are not played");
    await goOut(ctx, a, ROLF, BY_BEAR, BEAR_CELL);
    await ctx.sleep(8_000);
    assert.ok(await a.eval(goneExpr(BEAR)), `${BEAR} stands for A at BM_BearHunt1 55 (spiritBearScript disables it below 60)`);
    await goOut(ctx, a, GRERID, BY_ROLF, ROLF_CELL);
    await talkLines(ctx, a, ROLF, { greeting: L('a', 'greeting', 0), side: SIDES[0] });
    await stageIs(a, 'bm_bearhunt1', 60, "Rolf's greeting (the Spirit Bear's turn)");
    await goOut(ctx, a, ROLF, BY_BEAR, BEAR_CELL);
    await a.waitFor(standingExpr(BEAR), LONG, `${BEAR} never appeared for A at BM_BearHunt1 60`);
    ctx.log('ok 2: Rolf stands for A and not for B; the bear is B\'s at 30, absent for A at 55, A\'s at 60');

    // --- 3. A kills A's bear.
    const ka = await killUntil(ctx, a, BEAR, { dmg: 900, every: 1_000, budgetMs: 120_000 });
    assert.ok(ka.n >= 0, `A never killed the bear (${ka.why ?? ka.how})`);
    noDeath(ctx, a.name, 'fighting the bear');
    await stageIs(a, 'bm_bearhunt1', 75, "the Spirit Bear's death (spiritBearScript OnDeath, BearHunt1 >= 60)");
    await ctx.sleep(4_000);
    // Both have the bear by the same quest fact, so it may be one body: the server stands the bystander's up again (OT3-803). A
    // shared death would lie there for two game hours.
    await b.waitFor(standingExpr(BEAR), 30_000, `the bear died on B's screen too and stayed down: A's kill was shared`);
    assert.equal(await stage0(b, 'bm_bearhunt2'), 30, "A's kill moved B's BM_BearHunt2");
    assert.equal(await stage0(b, 'bm_bearhunt1'), 0, "A's kill wrote B's BM_BearHunt1");
    let da = new Set(), db = new Set();
    for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
      [da, db] = [await factSet(ctx, token, 'rb-a', BEAR_CELL, 'dead'), await factSet(ctx, token, 'rb-b', BEAR_CELL, 'dead')];
      if (da.has(bearKeys[0])) break;
    }
    assert.ok(da.has(bearKeys[0]), `the server holds no dead fact of A's on the bear ${bearKeys[0]} (A's: ${JSON.stringify([...da])})`);
    assert.ok(!db.has(bearKeys[0]), "A's kill of the bear was filed on B too");
    await goOut(ctx, a, GRERID, BY_ROLF, ROLF_CELL);
    await talkLines(ctx, a, ROLF, { greeting: L('a', 'greeting', 1), side: SIDES[0] });
    ctx.log("ok 3: A killed A's bear (75, A's dead fact, Rolf's line); B's bear stands, B's 30 untouched");

    // --- 4. B kills B's bear.
    const kb = await killUntil(ctx, b, BEAR, { dmg: 900, every: 1_000, budgetMs: 120_000 });
    assert.ok(kb.n >= 0, `B never killed the bear (${kb.why ?? kb.how})`);
    noDeath(ctx, b.name, 'fighting the bear');
    await stageIs(b, 'bm_bearhunt2', 50, "the Spirit Bear's death (spiritBearScript OnDeath, BearHunt2 >= 30)");
    assert.equal(await stage0(b, 'bm_bearhunt1'), 0, "B's kill wrote BM_BearHunt1 (Rolf's quest)");
    assert.equal(await stage0(a, 'bm_bearhunt1'), 75, "B's kill moved A's journal");
    assert.equal(await stage0(a, 'bm_bearhunt2'), 0, "B's kill wrote A's BM_BearHunt2");
    ctx.log("ok 4: B killed B's bear (BM_BearHunt2 50); A still 75");
  } finally { for (const s of stops) await s(); }

  // --- 5. Records and relogs.
  const ra = await storedUntil(ctx, MARKS[0], (d) => storedStage(d, 'bm_bearhunt1') === 75);
  assert.deepEqual([storedStage(ra, 'bm_bearhunt1'), storedStage(ra, 'bm_bearhunt2')], [75, undefined], "A's stored record is not the Skaal's Ristaag");
  const rb = await storedUntil(ctx, MARKS[1], (d) => storedStage(d, 'bm_bearhunt2') === 50);
  assert.deepEqual([storedStage(rb, 'bm_bearhunt2'), storedStage(rb, 'bm_bearhunt1')], [50, undefined], "B's stored record is not the werewolf's hunt");
  a = await relogFresh(ctx, a, 'rb-a', { ...BOOT, startCell: HUT });
  b = await relogFresh(ctx, b, 'rb-b', { ...BOOT, startCell: HUT });
  await stageIs(a, 'bm_bearhunt1', 75, 'after the relog');
  await stageIs(b, 'bm_bearhunt2', 50, 'after the relog');
  for (const c of [a, b]) {
    await goOut(ctx, c, HUT_VIA, BY_BEAR, BEAR_CELL);
    await ctx.sleep(8_000);
    assert.ok(await c.eval(deadOrGoneExpr(BEAR)), `the bear stands again for ${c.name} after the relog`);
  }
  noLuaErrors(a, b);
  ctx.log("PASS: one Spirit Bear, two quests: A's Ristaag and B's Disrupt the Hunt, each ended by its own kill, neither seeing the other's");
}
