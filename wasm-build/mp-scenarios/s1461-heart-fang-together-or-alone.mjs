// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1461: HIRCINE'S HUNT, THE INNER RING: HEART-FANG, "TOGETHER" FOR ONE PLAYER AND "ONLY ONE OF US"
// FOR THE OTHER. Ticket OT3-1043 (the Bloodmoon gaps left after s1220-s1222; same pattern as s1222's
// Captain Carius, one ring further in). s725 plays the abduction, s1222 the Outer Ring, s726 the
// aspect; the Inner Ring's choice had no two-player scenario.
//
// Bloodmoon.esm (every INFO below is pinned by server/test/bloodmoon-lines.test.ts, LINES): in
// "Solstheim, Mortrag Glacier: Inner Ring" Tharsten Heart-Fang (tharsten heart-fang2, script
// heartfanghuntScript, client class) is the chieftain who hunts with Hircine's ring. At
// BM_WildHunt >= 30, within 1024 u, a player in human form gets his ForceGreeting
// (288091779322294097: BM_WildHunt 60, StopCombat, SetFight 0, local playerwolf 0). His "fight
// through" topic (9077233123202717270) offers the choice: 1 "Let us go together"
// (66232099776423208: AiFollow Player, BM_WildHunt 62) or 2 "Only one may survive the Hunt. Me."
// (31349130311423327956: fangtalk 4, BM_WildHunt 64; the script then BecomeWerewolf and StartCombat
// Player). Together is no safe road: at 62, once he targets the player, his script sets fangtalk 2
// and the greeting 1233013037240165527 writes 65 and fangtalk 3 -> 4 (he turns wolf and attacks).
// OnDeath, either way: the Ring of Hircine (bm_ring_hircine) goes into the killer's pack and
// BM_WildHunt 69 is written. The scanner lists his ref as phase-relevant: ONE NPC that follows one
// player and fights the other, in the same cell, at the same time.
//
// What it proves (A and B in the Inner Ring at BM_WildHunt 30: SEAM for s725/s1222):
//   1. A kills the ring's Hounds below stage 30, hears his greeting (60), asks "fight through" and
//      goes together (62) by real clicks. B has no 60 and no Heart-Fang talk yet.
//   2. Heart-Fang follows A on A's screen; on B's he stands at his place, not hostile.
//   3. B hears the same greeting and answers alone (64): his script's StartCombat splits off B's own
//      copy (phase.fork naming B; the puppet's AI Fight on B's screen stays the shared 30, as s1222
//      found of Carius); on A's he is still A's companion (Fight below 100) unless his own betrayal
//      (65) came first (logged).
//   4. B kills B's Heart-Fang: 69 and B's ring; on A's screen he still stands; A's journal is
//      unmoved; the server holds a `dead` fact of B's on his ref and none for A.
//   5. A, in turn, kills A's Heart-Fang: 69 and A's own ring; B holds exactly one ring.
//   6. The stored records agree (both 70, one ring each); both relog and keep them.
// [sharing] scriptClasses is on, as production will have it: his BecomeWerewolf and StartCombat are orders of
// a client class script, which the server drops with the switch off (finding 184).
// THE HOOKS, plainly: quest: for the SEAM; mwscript: PositionCell into the ring (as s1222: ?start= has no
// door back in to find, so it would land on the maze's first static among the Hounds); snapto: inside the ring; hitn: for the blows on the
// Hounds and on Heart-Fang; sethpbase:/sethp: (toughen, keepFull).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - snapto: (854+-,-1485,-244) is on the floor beside Heart-Fang's place;
//   - the ring's fourteen Hounds (BM_werewolf_maze1) die to 900-point blows;
//   - the peer runs Heart-Fang once per phase, so A's AiFollow and B's StartCombat are each their own;
//   - hitn: on a following companion is not a crime for A.
// SKIPS without Bloodmoon.esm or the phase tables. RETAIL DATA + managed peer + TEST_HOOKS.
// First run 28 December: right up to B's kill, where 70 (his key) had followed 69 within the second.
import assert from 'node:assert/strict';
import { BOOT, SCRIPT_CLASSES_RULES, killUntil, ownerToken, probeAll, realTables, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { countOf, relogFresh, toughen } from './_journey.mjs';
import { seam } from './_contract.mjs';
import { snapTo } from './_dayone.mjs';
import { distTo, keepFull, linesOf, maxHp, noDeath, stage0 } from './_bm2.mjs';
import {
  factSet, goInto, noLuaErrors, pairIn, refsOf, seamStage, skipWithoutBloodmoon, stageIs, storedStage, storedUntil, tablesEnv, talkLines,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

export const INNER = 'Solstheim, Mortrag Glacier: Inner Ring', OUTER = 'Solstheim, Mortrag Glacier: Outer Ring';
export const HUT = "Skaal Village, Shaman's Hut", HUT_VIA = 'furn_com_cauldron_02';
/** Where the Outer Ring's gate puts a player. */
export const ARRIVE = { x: 382, y: -1712, z: -208 };
export const FANG = 'tharsten heart-fang2', HOUND = 'bm_werewolf_maze1', RING = 'bm_ring_hircine';
/** His body holds key_hircine2, whose script writes 70 as soon as it is in a pack; the server hands it to the killer at once
 *  (quest.corpse_loot), so 69 stands for a moment only. */
const KEY = 'key_hircine2', DONE = 70;
const HUNT = 'bm_wildhunt';
export const FANG_AT = { x: 854, y: -1485, z: -244 };
const BY_FANG = { x: 1020, y: -1330, z: -250 }, FAR = { x: 1800, y: -265, z: -280 };
const MARKS = [12230, 12231], SIDES = [0, Math.PI];
const S = (stage, extra = {}) => ({ journal: { [HUNT]: stage }, globals: {}, ...extra });
export const LINES = [
  { who: 'a,b', npc: FANG, cell: INNER, topic: 'greeting', info: '288091779322294097', state: S(30, { locals: { playerwolf: 0 } }), sets: { [HUNT]: 60 } },
  { who: 'a,b', npc: FANG, cell: INNER, topic: 'fight through', info: '9077233123202717270', state: S(60) },
  { who: 'a', npc: FANG, cell: INNER, choice: 1, info: '66232099776423208', state: S(60, { choice: 1 }), sets: { [HUNT]: 62 } },
  { who: 'b', npc: FANG, cell: INNER, choice: 2, info: '31349130311423327956', state: S(60, { choice: 2 }), sets: { [HUNT]: 64 } },
  { who: 'a', npc: FANG, cell: INNER, topic: 'greeting', info: '1233013037240165527', state: S(62, { locals: { fangtalk: 2 } }), sets: { [HUNT]: 65 } },
];
const L = linesOf('s1461', LINES);
const fang = async (c) => (await probeAll(c))[FANG] ?? null;

/** The ring's Hounds (they hunt every player; alive they would break his talks) by `c`'s blows: hitn: takes the nearest
 *  living one wherever it stands. The kills are counted by the server: the probe's one row per record is a corpse after the first. */
async function clearHounds(ctx, c, n) {
  const dead = () => srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === HOUND).length;
  const d0 = dead();
  for (const until = Date.now() + 150_000; dead() - d0 < n && Date.now() < until; await ctx.sleep(1_000)) await c.cmd(`hitn:${HOUND}:900`);
  ctx.log(`  ${c.name} killed ${dead() - d0} of the ring's ${n} Hounds`);
}
/** His ForceGreeting is adopted (or an ordinary talk greets with the same line), then "fight through" and the choice. */
async function hear(ctx, c, who, choice, side) {
  await c.waitFor('/^Dialogue$/i.test(String(window.omw.state.uiMode||""))', 20_000, 'x')
    .catch(() => ctx.log(`  (${c.name}: no ForceGreeting from Heart-Fang within 20 s; talking to him)`));
  await talkLines(ctx, c, FANG, { greeting: L(who, 'greeting'), side, firstTalk: true,
    steps: [{ topic: 'fight through', info: L(who, 'fight through') }, { choice, info: L(who, choice) }] });
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs retail data)'); return; }
  if (!ctx.startSimPeer('-26,26')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const keys = refsOf(INNER, FANG);
  assert.equal(keys.length, 1, `the phase tables list ${keys.length} ${FANG} refs in the Inner Ring, not 1`);
  let [a, b] = await pairIn(ctx, HUT, 'hf', MARKS);
  for (const c of [a, b]) await waitClasses(c);
  const token = await ownerToken(ctx);
  [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);
  const stops = [keepFull(ctx, a), keepFull(ctx, b)];
  try {
    for (const [c, at, what] of [[a, BY_FANG, 'beside Heart-Fang'], [b, FAR, 'away from Heart-Fang']]) {
      seam(ctx, c, "into the Inner Ring where the Outer Ring's gate puts a player (the gate asks for a key or a wolf)");
      await goInto(ctx, c, HUT_VIA, INNER, ARRIVE);
      await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 180_000, `${c.name}: the ring is simulated (puppetedActors)`);
      await snapTo(ctx, c, at, { cell: INNER, within: 300, what });
    }
    // Below stage 30 his script returns at once: no ForceGreeting in the middle of the fight (s1222).
    await clearHounds(ctx, a, 14);
    for (const c of [a, b]) noDeath(ctx, c.name, 'among the Hounds');
    for (const c of [a, b]) await seamStage(ctx, c, HUNT, 30, "s725's abduction and s1222's Outer Ring (Carius) are not played here");

    // --- 1. A goes together.
    await snapTo(ctx, a, BY_FANG, { cell: INNER, within: 300, what: 'beside Heart-Fang' });
    await hear(ctx, a, 'a', 1, SIDES[0]);
    await stageIs(a, HUNT, 62, 'A chose to go together');
    assert.ok(![60, 62, 64, 65].includes(await stage0(b, HUNT)), "A's talk wrote B's journal");
    ctx.log('ok 1: A heard Heart-Fang (60) and went together (62); B still at 30');

    // --- 2. He follows A; B's stands.
    // He starts to follow once he has seen A near him (AiFollow: followDistance + 384 u and in sight, looked at twice a second).
    // A's own copy of him stands up half a second after the talk: a jump at once left him where he was (28 December).
    await ctx.sleep(4_000);
    await snapTo(ctx, a, { x: FANG_AT.x + 700, y: FANG_AT.y + 500, z: FANG_AT.z }, { cell: INNER, within: 300, what: 'away from his place' });
    await a.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(FANG)}];var p=JSON.parse(window.omw.state.pose||"null");return !!r&&!!p&&Math.hypot(r.x-p.x,r.y-p.y)<400;})()`,
      90_000, `Heart-Fang never followed A (Heart-Fang on A's screen ${JSON.stringify(await fang(a))})`);
    const fb = await fang(b);
    assert.ok(fb && fb.dead !== true, `B does not see a living Heart-Fang: ${JSON.stringify(fb)}`);
    assert.ok(distTo(fb, FANG_AT) < 400, `B's Heart-Fang left his place (${JSON.stringify(fb)}): he followed A in B's world too`);
    assert.ok(!(Number(fb.fight) >= 100), `B's Heart-Fang is hostile before B spoke to him (fight ${fb.fight})`);
    ctx.log(`ok 2: Heart-Fang follows A on A's screen; on B's he stands ${Math.round(distTo(fb, FANG_AT))} u from his place`);

    // --- 3. B goes alone.
    const idB = Number(await b.eval('window.omw.state.playerId||0'));
    await snapTo(ctx, b, BY_FANG, { cell: INNER, within: 300, what: 'beside Heart-Fang' });
    await hear(ctx, b, 'b', 2, SIDES[1]);
    await stageIs(b, HUNT, 64, 'B said only one may survive');
    let own = null;
    for (const until = Date.now() + 30_000; Date.now() < until && !own; await ctx.sleep(1_000)) own = srvEvents(ctx, 'phase.fork').find((e) => e.refKey === keys[0] && e.attacker === idB) ?? null;
    assert.ok(own, `B's answer did not turn B's Heart-Fang on B (no phase.fork of ${keys[0]} for player ${idB}: heartfanghuntScript's StartCombat; B's puppet ${JSON.stringify(await fang(b))})`);
    const aStage = await stage0(a, HUNT), fa = await fang(a);
    assert.ok(fa && fa.dead !== true, `A's Heart-Fang is gone after B's refusal: ${JSON.stringify(fa)}`);
    if (aStage === 62) assert.ok(!(Number(fa.fight) >= 100), `B's refusal turned A's companion (fight ${fa.fight})`);
    else ctx.log(`  (A reached ${aStage} meanwhile: his own betrayal, 65; A's Heart-Fang fight ${fa.fight})`);
    assert.notEqual(aStage, 64, "B's answer moved A's journal");
    ctx.log(`ok 3: B said alone (64): B's own copy fights B; A at ${aStage}`);

    // --- 4. B kills B's Heart-Fang.
    const kb = await killUntil(ctx, b, FANG, { dmg: 900, every: 1_000, budgetMs: 120_000 });
    assert.ok(kb.n >= 0, `B never killed Heart-Fang (${kb.why ?? kb.how})`);
    noDeath(ctx, b.name, 'fighting Heart-Fang');
    await stageIs(b, HUNT, DONE, "Heart-Fang's death (heartfanghuntScript OnDeath 69) and his key (hircinekey2Script 70)");
    assert.equal(await countOf(b, KEY), 1, 'B did not get his key from the body');
    assert.equal(await countOf(b, RING), 1, "B did not get the Ring of Hircine from B's kill");
    await ctx.sleep(4_000);
    assert.ok(await a.eval(standingExpr(FANG)), `Heart-Fang died on A's screen too: ${JSON.stringify(await fang(a))}`);
    assert.ok(Number(await stage0(a, HUNT)) < 69, "B's kill wrote A's journal");
    assert.equal(await countOf(a, KEY), 0, "B's kill gave A the key");
    assert.equal(await countOf(a, RING), 0, "B's kill gave A the ring");
    let da = new Set(), db = new Set();
    for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
      [da, db] = [await factSet(ctx, token, 'hf-a', INNER, 'dead'), await factSet(ctx, token, 'hf-b', INNER, 'dead')];
      if (db.has(keys[0])) break;
    }
    assert.ok(db.has(keys[0]), `the server holds no dead fact of B's on Heart-Fang ${keys[0]} (B's: ${JSON.stringify([...db])})`);
    assert.ok(!da.has(keys[0]), "B's kill of Heart-Fang was filed on A too");
    ctx.log("ok 4: B killed B's Heart-Fang (69 and 70, B's ring and key, B's dead fact); A's still stands");

    // --- 5. A kills A's.
    await snapTo(ctx, a, BY_FANG, { cell: INNER, within: 400, what: 'beside Heart-Fang' });
    const ka = await killUntil(ctx, a, FANG, { dmg: 900, every: 1_000, budgetMs: 120_000 });
    assert.ok(ka.n >= 0, `A never killed Heart-Fang (${ka.why ?? ka.how})`);
    noDeath(ctx, a.name, 'fighting Heart-Fang');
    await stageIs(a, HUNT, DONE, "A's Heart-Fang's death and his key");
    assert.equal(await countOf(a, RING), 1, "A did not get the Ring of Hircine");
    assert.equal(await countOf(b, RING), 1, "A's kill changed B's ring count");
    ctx.log('ok 5: A killed A\'s Heart-Fang (69 and 70, A\'s ring); B holds one ring');
  } finally { for (const s of stops) await s(); }

  // --- 6. Records and relogs.
  for (const m of MARKS) {
    const d = await storedUntil(ctx, m, (x) => storedStage(x, HUNT) === DONE);
    assert.equal(storedStage(d, HUNT), DONE, `the stored record marked ${m} does not hold BM_WildHunt ${DONE}`);
  }
  a = await relogFresh(ctx, a, 'hf-a', { ...BOOT, startCell: HUT });
  b = await relogFresh(ctx, b, 'hf-b', { ...BOOT, startCell: HUT });
  await stageIs(a, HUNT, DONE, 'after the relog');
  await stageIs(b, HUNT, DONE, 'after the relog');
  assert.deepEqual([await countOf(a, RING), await countOf(b, RING)], [1, 1], 'a ring was lost or doubled across the relogs');
  noLuaErrors(a, b);
  ctx.log("PASS: one Heart-Fang, two hunts: A's companion and B's rival, each dead by its own hand, each with its own ring");
}
