// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1222: HIRCINE'S HUNT, THE MAZE: CAPTAIN CARIUS AS ONE PLAYER'S ALLY AND THE OTHER'S RIVAL.
// Ticket OT3-1030 (multiplayer end to end, Bloodmoon: Hircine's hunt). s725 plays the abduction
// into the glacier and s726 Hircine's aspect at the end; the maze between them, where the hunt's
// exclusive choices are, had no two-player scenario.
//
// Bloodmoon.esm (every INFO below is pinned by server/test/bloodmoon-lines.test.ts, LINES): in
// "Solstheim, Mortrag Glacier: Outer Ring" Falx Carius (falx carius2, cariushuntScript, client
// class) ForceGreets a player at BM_WildHunt 30 within 512 u (INFO 29774176462541616508). "find our
// way" (1223925555317134583) asks: Choice 1 "Let us go together" is 2476326893296078206 (AiFollow
// Player, BM_WildHunt 42); Choice 2 "Only one of us can survive" is 25870232672445614525 (SetFight
// 100, StartCombat Player, 44). His OnDeath writes 49. The ally who brings him (following, near
// active_BM_carius) within 800 u of the first maze gate gets his ForceGreeting 1950232247104372727
// (the story global cariustalk 1 -> 2, BM_WildHunt 55: he stays to guard the gate). The scanner
// lists his ref as phase-relevant (ops aifollow, enable, startcombat at 30/42/44): ONE NPC that
// must follow one player and fight the other, in the same cell, at the same time.
//
// What it proves (A and B in the Outer Ring at BM_WildHunt 30: SEAM for s725's abduction and
// Hircine's speech in the Entry):
//   1. A, beside Carius, hears his greeting and takes him along by real clicks (42); B, by the
//      ring door, has no entry and no Carius talk.
//   2. Carius follows A (A's screen: he stays within reach as A moves 600 u); B's Carius still
//      stands at his place, not hostile.
//   3. B goes to Carius, hears the same greeting and refuses him (44): the peer forks him into
//      B's fight (his variant, Fight 100, strikes B); on A's screen he is still A's companion
//      (Fight below 100). B's puppet's own Fight is the shared base and is not read (OT3-1466).
//   4. B kills B's Carius with real blows: 49 for B; on A's screen Carius stands and A reads 42.
//      The server holds B's `dead` fact on his ref and none for A.
//   5. A brings Carius to the first maze gate: his ForceGreeting gives A 55 and cariustalk 2;
//      B's cariustalk stays 0.
//   6. The stored records agree (A 55, B 49) and both relogs keep them: Carius stands for A, not B.
// THE HOOKS, plainly: quest: for the SEAM; snapto: inside the ring; hitn: for the blows on the
// Hounds near Carius and on B's Carius; sethpbase:/sethp: (toughen, keepFull).
// HOW THEY GET IN (OT3-1466): NOT by ?start= into the ring. The ring has no COC marker and no
// teleport door whose far side leads back in (its only one, BM_mazegate_01, goes on to the Inner
// Ring; the way in is the Entry's ex_dae_door_load_oval), so the engine's --start falls back to its
// first static, In_maze01 at (0,0,0), above the maze's centre. Both players died there 1.2-1.9 s
// after arriving, every time (91d737a5 x2, 2cdbf4ea: player.death, respawn to -2,-9), and every
// later snapto ran in Seyda Neen's exterior ("stands at the ring door" timed out in cell 0,0). They
// boot in Skaal Village's Shaman's Hut (s725's and s1221's start) and arrive by PositionCell where
// the Entry's door puts a player (ARRIVE, the door's destination): the abduction and the walk from
// the Entry are a SEAM. The relogs boot there too (the restore puts them back in the ring).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - snapto: (1180,180,-300),
//     (1700,620,-236) and (40,450,-250) are on its floor (beside Carius, by the ring door, by the
//     first gate's Carius marker);
//   - the peer runs Carius once per phase, so A's AiFollow and B's StartCombat are each their own;
//   - A's engine reads his AI package as Follow (GetCurrentAiPackage 3) for the gate greeting;
//   - the two Hounds nearest Carius (BM_werewolf_maze1) die to 900-point blows before the talk.
// SKIPS without Bloodmoon.esm or the phase tables. RETAIL DATA + managed peer + TEST_HOOKS.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, deadExpr, killUntil, ownerToken, probeAll, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { poseOf, relogFresh, toughen } from './_journey.mjs';
import { goodbye, stageOf } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import {
  factSet, gOf, goInto, noLuaErrors, pairIn, refsOf, seam, seamStage, skipWithoutBloodmoon, stageIs, storedGlobal, storedOf, storedStage,
  storedUntil, tablesEnv, talkLines,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

export const RING = 'Solstheim, Mortrag Glacier: Outer Ring';
// The start (s725, s1221) and the ring's way in: the Entry's load door's destination (Bloodmoon.esm).
export const HUT = "Skaal Village, Shaman's Hut", HUT_VIA = 'furn_com_cauldron_02', ENTRY = 'Solstheim, Mortrag Glacier: Entry';
export const ARRIVE = { x: 1604, y: 481, z: -170 };
export const CARIUS = 'falx carius2', HOUND = 'bm_werewolf_maze1';
const HUNT = 'bm_wildhunt';
export const BY_CARIUS = { x: 1180, y: 180, z: -300 }, BY_DOOR = { x: 1700, y: 620, z: -236 }, BY_GATE = { x: 40, y: 450, z: -250 };
const MARKS = [12220, 12221], SIDES = [0, Math.PI];
const S = (stage, globals = {}, extra = {}) => ({ journal: { [HUNT]: stage }, globals, ...extra });
export const LINES = [
  { who: 'a,b', npc: CARIUS, cell: RING, topic: 'greeting', info: '29774176462541616508', state: S(30) },
  { who: 'a,b', npc: CARIUS, cell: RING, topic: 'find our way', info: '1223925555317134583', state: S(30) },
  { who: 'a', npc: CARIUS, cell: RING, choice: 1, info: '2476326893296078206', state: S(30, {}, { choice: 1 }), sets: { [HUNT]: 42 } },
  { who: 'b', npc: CARIUS, cell: RING, choice: 2, info: '25870232672445614525', state: S(30, {}, { choice: 2 }), sets: { [HUNT]: 44 } },
  { who: 'a', npc: CARIUS, cell: RING, topic: 'greeting', info: '1950232247104372727', state: S(42, { cariustalk: 1 }), sets: { [HUNT]: 55, cariustalk: 2 } },
];
const L = (who, key, nth = 0) => {
  const hits = LINES.filter((l) => l.who.split(',').includes(who) && (l.topic === key || l.choice === key));
  assert.ok(hits[nth], `s1222: no LINES entry for ${who} ${key} #${nth}`);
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
const carius = async (c) => (await probeAll(c))[CARIUS] ?? null;
/** OT3-1466: the server's fork of `refKey` into `who`'s fight (a dialogue StartCombat), or null. */
export const hostileFork = (ctx, who, refKey) => srvEvents(ctx, 'actor.talker_fight_fork')
  .find((e) => e.from === who && e.key === refKey && /^(forked|already)$/.test(String(e.fork))) ?? null;
const distTo = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
/** A Hound that may stand within `near` u of `c`, by c's probe. The probe keeps ONE row per record,
 *  the NEAREST body, with n of them (OT3-897): a corpse row with n > 1 may still hide a living
 *  Hound further off (OT3-1482, s1222 on 9e83068c: after the first kill the nearest row was its
 *  corpse, the loop stopped, and Hound 3:31766 killed A's 30-hp body 4 s after the relog). */
export const houndNearExpr = (near) => `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(HOUND)}];var p=JSON.parse(window.omw.state.pose||"null");return !!r&&(r.dead!==true||Number(r.n)>1)&&!!p&&Math.hypot(r.x-p.x,r.y-p.y)<${Number(near)};})()`;
/** `c` kills the Hounds that may stand within 4000 u of it (at most 6: the ring's), so a relog at
 *  its spot is not a fight; it stops when a strike finds no living Hound (killUntil: missed). */
async function clearHounds(ctx, c) {
  for (let i = 0; i < 6 && (await c.eval(houndNearExpr(4000))); i++) {
    const k = await killUntil(ctx, c, HOUND, { dmg: 900, every: 1_000, budgetMs: i === 0 ? 60_000 : 20_000 });
    ctx.log(`  ${c.name} cleared a Hound before the relog: ${k.n >= 0 ? `${k.n} blows (${k.how})` : `not killed (${k.why ?? k.how})`}`);
    if (k.n < 0) break; // no living Hound left in reach
  }
}

/** Carius's conversation: the ForceGreeting (cariushuntScript, 1.5 s within 512 u) is waited for and
 *  adopted; if it never opens, an ordinary talk greets with the same line. */
async function hearCarius(ctx, c, who, choice, side) {
  await c.waitFor('/^Dialogue$/i.test(String(window.omw.state.uiMode||""))', 15_000, 'x')
    .catch(() => ctx.log(`  (${c.name}: no ForceGreeting from Carius within 15 s; talking to him)`));
  await talkLines(ctx, c, CARIUS, { greeting: L(who, 'greeting'), side, firstTalk: true,
    steps: [{ topic: 'find our way', info: L(who, 'find our way') }, { choice, info: L(who, choice) }] });
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (the scanner needs retail data)'); return; }
  if (!ctx.startSimPeer('-26,26')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const cariusKeys = refsOf(RING, CARIUS);
  assert.equal(cariusKeys.length, 1, `the phase tables list ${cariusKeys.length} ${CARIUS} refs in the ring, not 1`);
  let [a, b] = await pairIn(ctx, HUT, 'cx', MARKS);
  for (const [c, dx] of [[a, 0], [b, 120]]) {
    seam(ctx, c, `into the Outer Ring where the Entry's door puts a player (s725's abduction and the walk from the Entry are not played)`);
    await goInto(ctx, c, HUT_VIA, RING, { ...ARRIVE, x: ARRIVE.x + dx });
  }
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 180_000, `${c.name}: the ring is simulated (puppetedActors)`);
  for (const c of [a, b]) noDeath(ctx, c.name, 'arriving in the ring');
  const token = await ownerToken(ctx);
  [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);
  const stops = [keepFull(ctx, a), keepFull(ctx, b)];
  try {
    // --- 0. the hunt's start (SEAM) and the Hounds beside Carius.
    await snapTo(ctx, b, BY_DOOR, { cell: RING, within: 300, what: 'the ring door' });
    await snapTo(ctx, a, BY_DOOR, { cell: RING, within: 300, what: 'the ring door' });
    // The Hounds first, below stage 30 (cariushuntScript returns there: no ForceGreeting mid-fight).
    seam(ctx, a, `the two ${HOUND} nearest Carius killed by A's blows first (the maze's Hounds hunt every player; alive beside him they would fight his talk)`);
    await snapTo(ctx, a, { x: 1000, y: -50, z: -290 }, { cell: RING, within: 300, what: 'between the Hounds by Carius' });
    for (let i = 0; i < 2; i++) {
      const k = await killUntil(ctx, a, HOUND, { dmg: 900, every: 1_000, budgetMs: 60_000 });
      ctx.log(`  Hound ${i + 1}: ${k.n >= 0 ? `${k.n} blows (${k.how})` : `not killed (${k.why ?? k.how})`}`);
    }
    noDeath(ctx, a.name, 'fighting the Hounds');

    // --- 1. A takes Carius along.
    await snapTo(ctx, a, BY_CARIUS, { cell: RING, within: 300, what: 'beside Carius' });
    for (const c of [a, b]) await seamStage(ctx, c, HUNT, 30, "s725's abduction into the glacier and Hircine's speech in the Entry (hircine1Script) are not played here");
    await hearCarius(ctx, a, 'a', 1, SIDES[0]);
    await stageIs(a, HUNT, 42, 'A took Carius along');
    assert.equal(await stageOf(b, HUNT), 30, "A's companion wrote B's journal");
    ctx.log('ok 1: A took Carius along (42); B, by the door, still at 30');

    // --- 2. He follows A; B's still stands at his place.
    await snapTo(ctx, a, { ...BY_DOOR, y: BY_DOOR.y - 200 }, { cell: RING, within: 300, what: 'by the ring door, away from Carius' });
    const me = await poseOf(a);
    await a.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CARIUS)}];var p=JSON.parse(window.omw.state.pose||"null");return !!r&&!!p&&Math.hypot(r.x-p.x,r.y-p.y)<400;})()`,
      90_000, `Carius never followed A (A at ${JSON.stringify(me)}, Carius on A's screen ${JSON.stringify(await carius(a))})`);
    const cb = await carius(b);
    assert.ok(cb && cb.dead !== true, `B does not see a living Carius: ${JSON.stringify(cb)}`);
    assert.ok(distTo(cb, { x: 1285, y: 106 }) < 400, `B's Carius left his place (${JSON.stringify(cb)}): he followed A in B's world too`);
    assert.ok(!(Number(cb.fight) >= 100), `B's Carius is hostile before B refused him (fight ${cb.fight})`);
    ctx.log(`ok 2: Carius follows A on A's screen; on B's he stands at his place (${Math.round(distTo(cb, { x: 1285, y: 106 }))} u)`);

    // --- 3. B refuses him.
    await snapTo(ctx, b, BY_CARIUS, { cell: RING, within: 300, what: 'beside Carius' });
    await hearCarius(ctx, b, 'b', 2, SIDES[1]);
    await stageIs(b, HUNT, 44, 'B refused Carius');
    // OT3-1466: B's hostile Carius is the PEER's: the refusal's StartCombat forks him into B's phase
    // (actor.talker_fight_fork), and that variant is the one with Fight 100 that swings at B. B's
    // screen draws it on its puppet of the ref, whose own AI Fight is the shared base (30, the one
    // A's companion keeps: DECISIONS-V2 OT3-412), never the variant's: 59a34a14 read "fight 30"
    // on B's puppet while the peer's variant struck B's avatar every 1-2 s.
    let forked = null;
    for (const until = Date.now() + 30_000; Date.now() < until && !forked; await ctx.sleep(1_000)) forked = hostileFork(ctx, b.name, cariusKeys[0]);
    assert.ok(forked, `B's refusal did not fork Carius into B's fight (no actor.talker_fight_fork from ${b.name} on ${cariusKeys[0]}; B's puppet ${JSON.stringify(await carius(b))})`);
    const ca = await carius(a);
    assert.ok(ca && ca.dead !== true && !(Number(ca.fight) >= 100), `B's refusal turned A's companion: ${JSON.stringify(ca)}`);
    assert.equal(await stageOf(a, HUNT), 42, "B's refusal moved A's journal");
    ctx.log(`ok 3: B refused Carius (44): the peer forked him into B's fight (${forked.fork}), A's companion on A's (fight ${ca.fight})`);

    // --- 4. B kills B's Carius.
    const k = await killUntil(ctx, b, CARIUS, { dmg: 900, every: 1_000, budgetMs: 90_000 });
    assert.ok(k.n >= 0, `B never killed Carius (${k.why ?? k.how})`);
    noDeath(ctx, b.name, 'fighting Carius');
    await stageIs(b, HUNT, 49, "Carius's death (cariushuntScript OnDeath)");
    await ctx.sleep(4_000);
    assert.ok(await a.eval(standingExpr(CARIUS)), `Carius died on A's screen too: ${JSON.stringify(await carius(a))}`);
    assert.equal(await stageOf(a, HUNT), 42, "B's kill wrote A's journal");
    let da = new Set(), db = new Set();
    for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
      [da, db] = [await factSet(ctx, token, 'cx-a', RING, 'dead'), await factSet(ctx, token, 'cx-b', RING, 'dead')];
      if (db.has(cariusKeys[0])) break;
    }
    assert.ok(db.has(cariusKeys[0]), `the server holds no dead fact of B's on Carius ${cariusKeys[0]} (B's: ${JSON.stringify([...db])})`);
    assert.ok(!da.has(cariusKeys[0]), "B's kill of Carius was filed on A too");
    ctx.log('ok 4: B killed B\'s Carius (49, B\'s dead fact); A\'s companion stands');

    // --- 5. A brings him to the gate.
    await snapTo(ctx, b, BY_DOOR, { cell: RING, within: 300, what: 'the ring door' });
    await snapTo(ctx, a, BY_GATE, { cell: RING, within: 300, what: "the first gate's Carius marker" });
    try { await stageIs(a, HUNT, 55, "Carius's farewell at the first gate (cariushuntScript: following, by the marker, within 800 u of the gate)", 120_000); }
    catch (e) { throw new Error(`${e.message}; cariustalk ${await gOf(a, 'cariustalk')}; Carius on A's screen ${JSON.stringify(await carius(a))}; A at ${JSON.stringify(await poseOf(a))}`); }
    await goodbye(a).catch(() => {});
    assert.equal(await gOf(a, 'cariustalk'), 2, "A's cariustalk is not 2 after the farewell");
    assert.equal(await gOf(b, 'cariustalk'), 0, "A's farewell set B's cariustalk");
    ctx.log('ok 5: Carius saw A to the first gate (55, cariustalk 2); B\'s cariustalk 0');
    // OT3-1466 (27d39a14, both tries): the relog lands each player where they left, as the game's
    // load does, but at the record's own maximum: the server repairs the test-raised base (515)
    // back to the level's (players.bases_repaired hp 515 -> 30). A Hound still hunting A at the
    // gate struck that 30-hp body 2 s after the restore, A died and woke in Seyda Neen. A clears
    // the Hounds about each of them first, while keepFull still holds.
    for (const c of [a, b]) await clearHounds(ctx, c);
    noDeath(ctx, a.name, 'in the maze');
    noDeath(ctx, b.name, 'in the maze');
  } finally { for (const s of stops) await s(); }

  // --- 6. Records and relogs.
  const ra = await storedUntil(ctx, MARKS[0], (d) => storedStage(d, HUNT) === 55);
  assert.deepEqual([storedStage(ra, HUNT), Number(storedGlobal(ra, 'cariustalk') ?? 0)], [55, 2], "A's stored record is not the ally's");
  const rb = await storedOf(ctx, MARKS[1]);
  assert.deepEqual([storedStage(rb, HUNT), Number(storedGlobal(rb, 'cariustalk') ?? 0)], [49, 0], "B's stored record is not the rival's");
  a = await relogFresh(ctx, a, 'cx-a', { ...BOOT, startCell: HUT });
  b = await relogFresh(ctx, b, 'cx-b', { ...BOOT, startCell: HUT });
  for (const c of [a, b]) await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(RING.toLowerCase())}`, 60_000, `${c.name}: the relog put them back in the ring`);
  await stageIs(a, HUNT, 55, 'after the relog');
  await stageIs(b, HUNT, 49, 'after the relog');
  await ctx.sleep(8_000);
  assert.ok(await a.eval(standingExpr(CARIUS)), `Carius is gone for A after the relog: ${JSON.stringify(await carius(a))}`);
  assert.ok(!(await b.eval(standingExpr(CARIUS))) || (await b.eval(deadExpr(CARIUS))), `Carius stands again for B after the relog: ${JSON.stringify(await carius(b))}`);
  noLuaErrors(a, b);
  ctx.log('PASS: one Carius, two hunts: A\'s ally to the first gate, B\'s rival dead by B\'s hand, each on its own screen and record');
}
