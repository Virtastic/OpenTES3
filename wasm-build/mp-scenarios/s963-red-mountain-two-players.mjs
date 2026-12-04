// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s963: RED MOUNTAIN END TO END FOR TWO PLAYERS. DAGOTH UR IS FOUGHT TO HIS DEATH BY A WHILE B IS
// PRESENT, AND THE ENDGAME STATE IS PER CHARACTER (OT3-850; phase 1 audit gap 6). s446 and s860
// start in Akulakhan's Chamber with Sunder and Keening handed over, and nobody kills Dagoth Ur.
// This scenario plays the ending in the order the game does, with B, a character who has not
// progressed, standing in the same rooms the whole time.
//
// WHAT MORROWIND.ESM DOES (scripts and INFOs read from the ESM, refs from the scanner's tables):
//   - "Dagoth Ur, Facility Cavern": dagoth_ur_1 (Fight 40, 300 health, script DagothUrCreature1).
//     His "final questions" choice 17 (INFO 2571748642982115907) runs `setfight 90` and
//     `Journal "C3_DestroyDagoth" 5`. On OnDeath his script enables "dagoth ur death sparkles",
//     swivels "akula door a"/"akula door b" open (Rotate Z +-10 for 4.5 s) and disables himself.
//     The two doors stand between him and door_dwrv_double00/01, the doors to the chamber.
//   - "Akulakhan's Chamber": heart_akulakhan (LorkhanHeart: Sunder once, Keening five times, then
//     the global HeartDestroyed 1) and dagoth_ur_2 (Fight 100, 1000 health, DagothUrCreature2:
//     while HeartDestroyed is 0 he is kept at 1000 health and 1000 magicka; once it is 1 his
//     health is capped at 200 and his magicka at 0, "so he can be killed").
//   - Two DagothDoorDetector buckets start the global EndGame once HeartDestroyed is 1, the player
//     is within 1,200 u and DestroyBlight is 0. EndGame writes C3_DestroyDagoth 20, disables the
//     "blight cloud", ModRegion "Red Mountain Region" 50 50 0 ... and ChangeWeather 0, sets
//     dagoth_ur_2 and the seven ash vampires to health 0, EnableTeleporting, DestroyBlight -1,
//     Player->ModReputation 10. (AzuraEnd in the Facility Cavern then writes 50: not played here.)
//
// WHAT THE PHASE DESIGN SAYS SHOULD HAPPEN (the expectations below; server/src/phase, the tables):
//   - Stage 5 is A's journal fact. dagoth_ur_1 is a unique content actor peaceful by default
//     (Fight 40 < forkrule.HOSTILE_FIGHT 80, not a story actor): A's first blow FORKS him into A's
//     own phase (phase/fork.ts), his death is A's `dead` fact, and B still sees him standing.
//     With [sharing] scriptClasses off (the shipped default) A's `setfight 90` lands on A's puppet
//     only (an unmarked order is refused, OT3-561), so the peer's original keeps Fight 40.
//   - dagoth_ur_2 is hostile by default (Fight 100), so he fights in the SHARED world (fork.ts
//     OT3-270). The Heart's flag is A's story global; with scriptClasses off the peer's copy of
//     DagothUrCreature2 reads the peer's HeartDestroyed, which is A's value while A plays
//     (quests.ts notePeerStory, OT3-278/670): A's Heart caps him at 200 and A can kill him.
//   - He is phase-relevant in the chamber (phase-refs.json: c:262014:0, op kill at
//     c3_destroydagoth:20), so his shared death is STORIED: the kill's owners (the fighters: A)
//     get his `dead` fact (fork.ts sharedDeath, worldstate.ts OT3-812), the shared body is reset
//     for everyone else (back after 2 h), and a bystander (B) gets no fact, no tally (enforce)
//     and no journal. B seeing the shared corpse until the reset is the design, not a leak.
//   - EndGame runs on A's engine only (B's DagothDoorDetector reads B's HeartDestroyed 0). The
//     chamber's phase key is c3_destroydagoth:20 (phase-cells.json): from stage 20 A stands in
//     A's own peer phase there. DestroyBlight is A's story global; the ModRegion is A's own sky
//     ([sharing] weatherOverrides = "character", OT3-278: playerstore weatherOverrides), which B
//     does not get. What the sky should do for B is the open weather decision (OT3-313): this
//     scenario asserts today's rule (B's sky is untouched) and says so.
//
// THE RUN:
//   0. A and B prepare in Arrille's Tradehouse (OT3-620: _heart.mjs toughened: +600 health,
//      the four attributes at 90, the Cuirass of the Savior's Hide), each marked for players.db.
//   1. Facility Cavern (SEAM: both arrive by PositionCell; the climb through the citadel and
//      Dagoth Ur's conversation are not played). A runs choice 17's result lines (mwscript:,
//      SEAM for the conversation) and kills dagoth_ur_1 with hitn: blows. The blow forks him
//      (phase.fork), A holds his `dead` fact, B still sees him standing and holds no fact, B's
//      journal has no C3 entry. The akula doors' rotation on each screen is logged (objpose:).
//   2. A walks through the Facility Cavern's own door into the chamber (door:enter); B, whose
//      Dagoth Ur still keeps the doors shut, is put in by PositionCell (SEAM) at whichever of
//      the door landing or the bridge bucket is further from dagoth_ur_2, so he has no reason
//      to turn on B. A destroys the Heart with real Sunder and Keening swings (_heart.mjs,
//      Wraithguard worn) and stays by it (destroyHeart `stay`): EndGame has not started, and
//      dagoth_ur_2 still stands although B is within 1,200 u of a door bucket (OT3-901: the
//      peer's own DagothDoorDetector, reading A's HeartDestroyed and B's avatar as "Player",
//      used to start EndGame there and kill the shared Dagoth Ur).
//   3. A kills dagoth_ur_2 with 100-point hitn: blows (A kept alive by logged sethp: refills below 85%: a
//      KEPT ALIVE seam, as s718/OT3-892). The 100-point blow is the proof of the cap: uncapped,
//      DagothUrCreature2 puts him back to 1000 every frame and he never dies. The server logs a
//      shared death (world.kill); A holds his `dead` fact; B holds none; A's stored tally rose by
//      one and B's did not; B was not killed.
//   4. A walks back to a door detector (_heart.mjs leaveHeart): EndGame writes A's journal 20,
//      A's DestroyBlight -1 and A's own Red Mountain ModRegion (weatherOverrides
//      "m:red mountain region"); dagoth_ur_2 stays gone on A's screen. B's journal, HeartDestroyed,
//      DestroyBlight, weather overrides and view of the Heart did not move (snapshotOf/sameAs).
//   5. Both relog (fresh browsers): A's engine reads 20, HeartDestroyed 1, DestroyBlight -1; B's
//      reads no C3 entry and neither flag. The stored records agree, and A's record keeps the
//      Red Mountain ModRegion while B's has none.
// Secondary answers (the akula doors on B's screen, B's view of the shared corpse) are collected
// as FINDINGS (_trib.mjs findings) so one run names every seam; the core per-character answers
// are hard asserts.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: the Facility Cavern spots below stand on its floor (its
// room pieces lie at z 14112, Dagoth Ur at 14168); door:enter from beside door_dwrv_double00
// takes A into the chamber even where B's copy of the akula doors would block the walk; the
// peer's DagothUrCreature2 sees A's HeartDestroyed (quest.peer_story_handed or the write itself);
// hitn: reaches both Dagoth Urs from where A stands.
// SERVER CONFIG: the shipped [sharing] scriptClasses = false (with the default peerClientScripts,
// which since OT3-901 keeps DagothDoorDetector and EndGame off the peer), killEffectCheck = "enforce" (the
// bystander's tally is refused, as s445/s718; "observe" counts it by design), the scanner's real
// tables, [rules] respawnCellKey = "".
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1 (give:, equip:, hitn:,
// mwscript:, objpose:, sethp:, snapto:, door:enter). WRITTEN WITHOUT A RUN: unproven until its
// first sweep.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, acctName, factsOf, killUntil, ownerToken, realTables, resolveRef, srvEvents, standingExpr, waitSrv } from './_phase.mjs';
import { LONG, STEP, barsOf, docByGlobal, hasExpr, pick, stageOf } from './_journey.mjs';
import { closeWindows, throughDoor } from './_dayone.mjs';
import { probeOf } from './_realfight.mjs';
import { ARRIVAL, CELL, DETECTORS, FLAG, HEART, PREP_CELL, QUEST, destroyHeart, leaveHeart, toughened } from './_heart.mjs';
import { findings, jump, relogBoth, runLine, sameAs, seam, snapshotOf } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = '\n[sharing]\nscriptClasses = false\nkillEffectCheck = "enforce"\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 55 * 60_000;

const TAG = 'rm';
const MARK = 'FreedSlavesCounter'; // a story global no Red Mountain script reads (s446)
const MARKS = { a: 71, b: 72 };
const CAVERN = 'Dagoth Ur, Facility Cavern';
const PREP_ANCHOR = 'in_c_door_arched'; // a static of Arrille's Tradehouse (_heart.mjs)
const CAVERN_ANCHOR = 'furn_6th_platform'; // a static of the Facility Cavern (ref 258105)
const UR1 = { rec: 'dagoth_ur_1', at: { x: 3866, y: 3952, z: 14168 } }; // Morrowind.esm ref 258093
const UR2 = 'dagoth_ur_2';
const SPOT = { a: { x: 4180, y: 3950, z: 14200 }, b: { x: 4420, y: 3800, z: 14200 } };
const BY_DOOR = { x: 4740, y: 3776, z: 14210 }; // beside door_dwrv_double00 (4832,3776,14210), past the akula doors
const BLIGHT = 'DestroyBlight';
const SKY = 'm:red mountain region';
const REGION = 'red mountain region';
const UR2_BLOW = 100; // below his 200 cap, far below the 1000 the keep-alive restores
const WATCH = { quests: [QUEST], globals: [FLAG, BLIGHT], actors: [HEART] };

const lower = (s) => String(s ?? '').toLowerCase();
/** The fact `who` holds on `refKey` in `cellKey` (the admin facts listing), cell names compared
 *  without case (an interior's key is its name). */
const factOn = (facts, cellKey, refKey) => {
  for (const c of facts?.cells ?? []) if (lower(c.cellKey) === lower(cellKey)) for (const f of c.facts ?? []) if (f.refKey === refKey) return f.fact;
  return undefined;
};
const killsOf = (doc, rec) => Number(pick(doc?.kills ?? {}, rec) ?? 0);
const storedOf = async (ctx, m) => { const d = await docByGlobal(ctx, MARK, m); assert.ok(d, `the server's record marked ${MARK} = ${m} was not found`); return d; };
const deathsOf = (ctx, c) => srvEvents(ctx, 'player.death').filter((e) => e.name === c.name).length;
/** sethp: to `max` whenever the bar is below REFILL_AT of it, polled every REFILL_POLL ms, until the
 *  returned stop() (the KEPT ALIVE seam, logged once). OT3-1611: a 2 s timer refilling only on its
 *  tick left a window for Dagoth Ur's blows (75-100) plus his wrath (5-50 a second) to stack. */
const REFILL_AT = 0.85, REFILL_POLL = 400;
function keepAlive(ctx, c, max, why) {
  seam(ctx, c, `KEPT ALIVE: sethp:${max} whenever below ${Math.round(REFILL_AT * 100)}% (polled every ${REFILL_POLL} ms; ${why})`);
  let on = true, low = Infinity;
  const loop = (async () => {
    while (on) {
      const b = await barsOf(c).catch(() => null);
      if (b && b.c < low) low = b.c;
      if (b && b.c < max * REFILL_AT) await c.cmd(`sethp:${max}`).catch(() => {});
      await ctx.sleep(REFILL_POLL);
    }
  })();
  return async () => { on = false; await loop; ctx.log(`  ${c.name} kept alive: lowest health seen ${low === Infinity ? '?' : low} of ${max}`); };
}
/** The akula door's yaw on this engine (objpose:), in degrees, or null. */
async function doorYaw(ctx, c, rec) {
  await c.eval("window.omw.state.objPose = ''; 1");
  await c.cmd(`objpose:${rec}`);
  const ok = await c.waitFor('String(window.omw.state.objPose||"").length > 0', 10_000, 'objpose').then(() => true, () => false);
  const v = ok ? String(await c.eval('window.omw.state.objPose')) : '';
  const parts = v.split('|');
  return parts.length === 7 ? Math.round(Number(parts[3]) * 180 / Math.PI) : null;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const f = findings(ctx);
  const ur2Ref = resolveRef(UR2, CELL); // c:262014:0 in the scanner's tables, the wire's key c:262014:1
  assert.ok(ur2Ref, `${UR2} is not phase-relevant in ${CELL} in these tables (phase-refs.json): the storied-death expectations below do not hold`);
  const token = await ownerToken(ctx);

  // --- 0. both prepare.
  const boot = { ...BOOT, startCell: PREP_CELL };
  const a = await ctx.launchClient(`${TAG}-a`, '', boot);
  const b = await ctx.launchClient(`${TAG}-b`, '', boot);
  for (const [c, m] of [[a, MARKS.a], [b, MARKS.b]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.cmd(`gvar:${MARK}:${m}`);
    await c.waitFor(hasExpr('globalVars', MARK, m), STEP, `${c.name}: marker global set`);
    await closeWindows(ctx, c).catch(() => {});
  }
  await Promise.all([toughened(ctx, a, 'A'), toughened(ctx, b, 'B')]);
  const maxA = (await barsOf(a))?.b ?? 635;
  const [whoA, whoB] = [acctName(ctx, `${TAG}-a`), acctName(ctx, `${TAG}-b`)];

  // --- 1. the Facility Cavern: the first Dagoth Ur, A's private fight.
  await jump(ctx, a, PREP_ANCHOR, CAVERN, SPOT.a, 'A at the top of the citadel; the climb is not played');
  await jump(ctx, b, PREP_ANCHOR, CAVERN, SPOT.b, 'B beside A, with no main-quest progress');
  for (const c of [a, b]) await c.waitFor(standingExpr(UR1.rec), 300_000, `${c.name} sees ${UR1.rec} standing in the Facility Cavern`);
  const doors0 = { a: await doorYaw(ctx, a, 'akula door a'), b: await doorYaw(ctx, b, 'akula door a') };
  seam(ctx, a, `Dagoth Ur's conversation; choice 17 of "final questions" (INFO 2571748642982115907) run as its result lines`);
  await runLine(ctx, a, UR1.rec, 'setfight 90');
  await runLine(ctx, a, UR1.rec, 'Journal "C3_DestroyDagoth" 5');
  await a.waitFor(hasExpr('journalEngine', QUEST, 5), STEP, `A's journal never read ${QUEST} 5 after choice 17's result`);
  assert.equal(await stageOf(b, QUEST), undefined, `B's journal holds ${QUEST} after A's conversation with Dagoth Ur`);
  const forks0 = srvEvents(ctx, 'phase.fork').length;
  const k1 = await killUntil(ctx, a, UR1.rec, { dmg: 60, budgetMs: 180_000 });
  assert.ok(k1.n >= 0, `${UR1.rec} never died from A's blows (${k1.why ?? k1.how}; A's bars ${JSON.stringify(await barsOf(a))})`);
  const fork1 = srvEvents(ctx, 'phase.fork').slice(forks0).find((e) => lower(e.refId) === UR1.rec);
  ctx.log(`A killed ${UR1.rec} in ${k1.n} blow(s) (${k1.how}); fork: ${JSON.stringify(fork1 ?? null)}`);
  assert.ok(fork1, `A's blows on ${UR1.rec} forked nothing (no phase.fork refId=${UR1.rec}): the fight was in the shared world, and as an actor no table names he is then an open-world mob whose corpse every player meets for 72 h`);
  await waitSrv(ctx, 'phase.fork_end', (ev) => ev.some((e) => e.id === fork1.id && e.why === 'killed'), STEP, `A's fork of ${UR1.rec} ended with the kill`);
  const fa1 = await factsOf(ctx, token, whoA), fb1 = await factsOf(ctx, token, whoB);
  assert.equal(factOn(fa1, fork1.cellKey, fork1.refKey)?.t, 'dead', `A holds no dead fact on ${UR1.rec} (${fork1.refKey}): ${JSON.stringify(fa1).slice(0, 500)}`);
  assert.equal(factOn(fb1, fork1.cellKey, fork1.refKey), undefined, `B holds a fact on ${UR1.rec} after A's private kill: ${JSON.stringify(fb1).slice(0, 500)}`);
  await ctx.sleep(6_000); // DagothUrCreature1's OnDeath door swing (4.5 s) on A's engine
  await b.waitFor(standingExpr(UR1.rec), STEP, `B no longer sees ${UR1.rec} standing after A's private kill`);
  const doors1 = { a: await doorYaw(ctx, a, 'akula door a'), b: await doorYaw(ctx, b, 'akula door a') };
  ctx.log(`akula door a yaw (deg): A ${doors0.a} -> ${doors1.a}, B ${doors0.b} -> ${doors1.b}`);
  if (doors0.a !== null && doors1.a !== null && Math.abs(doors1.a - doors0.a) < 20) f.add(`A killed ${UR1.rec} but A's akula door a did not swing open (${doors0.a} -> ${doors1.a} deg): DagothUrCreature1's OnDeath did not run on A's engine`);
  if (doors0.b !== null && doors1.b !== null && Math.abs(doors1.b - doors0.b) >= 20) f.add(`B's akula door a swung open (${doors0.b} -> ${doors1.b} deg) though B's Dagoth Ur stands: A's private death of ${UR1.rec} moved B's world`);

  // --- 2. the chamber: A by the door, B by a seam; A destroys the Heart and stays by it.
  await a.cmd(`snapto:${BY_DOOR.x},${BY_DOOR.y},${BY_DOOR.z}`);
  await ctx.sleep(2_000);
  await throughDoor(ctx, a, /akulakhan/i, CELL).catch(async (e) => {
    ctx.log(`  A: the Facility Cavern's door did not take A into the chamber (${e.message}); PositionCell instead`);
    await jump(ctx, a, CAVERN_ANCHOR, CELL, ARRIVAL, 'A into the chamber after the door failed');
  });
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(HEART)}]`, 300_000, 'A sees the Heart');
  await closeWindows(ctx, a).catch(() => {});
  // B arrives where dagoth_ur_2 is not: he answers A's approach to the Heart (LorkhanHeart's
  // PositionCell to -40,2590,-180) or keeps his post 700 u from the door landing.
  const ur2At = (await probeOf(a, UR2)) ?? { x: -61, y: 1975, z: 1751 };
  const far = [ARRIVAL, DETECTORS[1]].map((p) => ({ p, d: Math.hypot(p.x - ur2At.x, p.y - ur2At.y, p.z - ur2At.z) })).sort((l, r) => r.d - l.d)[0];
  ctx.log(`dagoth_ur_2 on A's screen at ${JSON.stringify(ur2At)}; B lands ${Math.round(far.d)} u from him`);
  await jump(ctx, b, CAVERN_ANCHOR, CELL, far.p, "B, whose Dagoth Ur keeps the akula doors shut, is put in the chamber to be present");
  await b.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(HEART)}]`, 300_000, 'B sees the Heart');
  await closeWindows(ctx, b).catch(() => {});
  const heartB = await probeOf(b, HEART);
  assert.ok(heartB && heartB.dead !== true, `the Heart is dead on B's screen on arrival (${JSON.stringify(heartB)})`);
  const bBars0 = await barsOf(b), deathsB0 = deathsOf(ctx, b);
  // Taken before the Heart: Dagoth Ur can die before A's blows (the chasm, below), and the
  // per-character answers about his death are read against these.
  const docA0 = await storedOf(ctx, MARKS.a), docB0 = await storedOf(ctx, MARKS.b);
  const kills0 = srvEvents(ctx, 'world.kill').filter((k) => lower(k.refId) === UR2).length;
  const start = await destroyHeart(ctx, a, 'A', 0, { stay: true });
  assert.notEqual(await b.eval(hasExpr('globalVars', FLAG, 1)), true, `B's ${FLAG} became 1 when A destroyed the Heart`);
  // OT3-901: B stands within 1,200 u of a door bucket (the landing is 250 u from one). Before the
  // fix the peer's own DagothDoorDetector read A's HeartDestroyed 1 and B's avatar as "Player" and
  // started EndGame on the peer, whose SetHealth 0 killed the shared Dagoth Ur here, before A
  // walked out. Nobody's EndGame may have run yet: no EndGame / DagothDoorDetector effect from
  // anyone, and A's journal still at 5.
  // f8a771dc try 1 (OT3-901 in the image): he WAS dead here, at z -3263, ~3,000 u under the
  // Heart's platform, killed by the fall ("world.kill by simpeer-world", no EndGame or detector
  // effect anywhere in the log): chasing A he went off the bridge into Akulakhan's chasm on the
  // peer. That is not an ending, so it is told apart: a death far below the floor with no
  // EndGame is a FINDING (the fight to his death was not played) and the run goes on to the
  // per-character answers about his death; any EndGame effect fails at once.
  // OT3-1611 (finding 144; 2cdbf4ea, f694ab05 try 1): the leg that walked him off was pathTo's last
  // straight leg to A, standing at the Heart off his navmesh; mwmp/ledgeguard.hpp now stops a walker
  // at the edge, so the fall stays a FINDING (a regression), never an accepted ending.
  await ctx.sleep(10_000);
  const endgameFx = srvEvents(ctx, 'world.script_effect').filter((e) => /^(endgame|dagothdoordetector)$/i.test(String(e.script ?? '')));
  assert.equal(endgameFx.length, 0, `an EndGame / DagothDoorDetector effect before anyone walked out (OT3-901, [sharing] peerClientScripts): ${JSON.stringify(endgameFx.slice(0, 3))}`);
  assert.equal(await stageOf(a, QUEST), 5, `A's ${QUEST} moved before A walked out to a door detector`);
  const urStill = await probeOf(a, UR2);
  const fell = !!urStill && urStill.dead === true && Number(urStill.z) < -1500;
  if (fell) f.add(`${UR2} died before A's blows by falling into Akulakhan's chasm (${JSON.stringify(urStill)}), with no EndGame: the fight to his death was not played (the peer's Dagoth Ur left the bridge chasing A)`);
  else assert.ok(urStill && urStill.dead !== true, `${UR2} is dead or gone on A's screen right after the Heart fell, with A still by it, and not by a fall (${JSON.stringify(urStill)})`);
  const b0 = await snapshotOf(b, WATCH);
  ctx.log(`B before Dagoth Ur's death and EndGame: ${JSON.stringify(b0)}`);

  // --- 3. A kills dagoth_ur_2, with B in the chamber.
  const handed = srvEvents(ctx, 'quest.peer_story_handed').filter((e) => lower(e.name) === lower(FLAG));
  ctx.log(`the peer's ${FLAG} handovers so far: ${JSON.stringify(handed.map((e) => [e.value, e.why]))}`);
  const ur2Before = await probeOf(a, UR2);
  ctx.log(`dagoth_ur_2 before A's blows: ${JSON.stringify(ur2Before)}`);
  const forksBefore = srvEvents(ctx, 'phase.fork').length;
  const deathsA0 = deathsOf(ctx, a);
  let k2 = { n: 0, how: 'fell' };
  if (!fell) {
    const stopAlive = keepAlive(ctx, a, maxA, "Dagoth Ur's blows and wrath while A strikes him");
    k2 = await killUntil(ctx, a, UR2, { dmg: UR2_BLOW, every: 1_500, budgetMs: 180_000 });
    await stopAlive();
  }
  assert.equal(deathsOf(ctx, a) - deathsA0, 0, "A died in Dagoth Ur's fight despite the refills");
  assert.ok(k2.n >= 0, `${UR2} never died from A's ${UR2_BLOW}-point blows (${k2.why ?? k2.how}; his row on A's screen ${JSON.stringify(await probeOf(a, UR2))}): `
    + `if his health keeps returning to 1000 the peer's DagothUrCreature2 did not see A's ${FLAG} = 1 (handovers: ${JSON.stringify(srvEvents(ctx, 'quest.peer_story_handed').filter((e) => lower(e.name) === lower(FLAG)).map((e) => [e.value, e.why]))})`);
  const fork2 = srvEvents(ctx, 'phase.fork').slice(forksBefore).find((e) => lower(e.refId) === UR2);
  const kill2 = await waitSrv(ctx, 'world.kill', (ev) => { const mine = ev.filter((k) => lower(k.refId) === UR2); return mine.length > kills0 && mine.at(-1); }, STEP,
    `the server logged no death of ${UR2} (world.kill)${fork2 ? `; it was forked: ${JSON.stringify(fork2)}` : ''}`).catch((e) => { if (fork2) return null; throw e; });
  ctx.log(`A killed ${UR2} in ${k2.n} blow(s) (${k2.how}); world.kill ${JSON.stringify(kill2)}; fork ${JSON.stringify(fork2 ?? null)}`);
  await ctx.sleep(8_000); // the dead fact, the tally, the progress flush
  const fa2 = await factsOf(ctx, token, whoA), fb2 = await factsOf(ctx, token, whoB);
  const ur2Key = fork2?.refKey ?? ur2Ref.key;
  assert.equal(factOn(fa2, CELL, ur2Key)?.t, 'dead', `A, who killed ${UR2}, holds no dead fact on him (${ur2Key}; f8a771dc try 2: A's same-cell moved fact from LorkhanHeart's PositionCell blocked it, fork.ts sharedDeath, OT3-901): ${JSON.stringify(fa2).slice(0, 600)}`);
  const bBars1 = await barsOf(b);
  assert.equal(factOn(fb2, CELL, ur2Key), undefined,
    `B, present but not fighting, holds a fact on ${UR2} (${JSON.stringify(factOn(fb2, CELL, ur2Key))}): A's kill was credited to a bystander (B's health ${bBars0?.c} -> ${bBars1?.c}: if it fell, he turned on B and B was one of the kill's fighters)`);
  assert.equal(deathsOf(ctx, b) - deathsB0, 0, `B died in the chamber during A's fight with ${UR2}`);
  const docA1 = await storedOf(ctx, MARKS.a), docB1 = await storedOf(ctx, MARKS.b);
  ctx.log(`stored tallies of ${UR2}: A ${killsOf(docA0, UR2)} -> ${killsOf(docA1, UR2)}, B ${killsOf(docB0, UR2)} -> ${killsOf(docB1, UR2)}`);
  assert.equal(killsOf(docA1, UR2), killsOf(docA0, UR2) + 1, `the killer's stored tally of ${UR2} did not rise by one`);
  assert.equal(killsOf(docB1, UR2), killsOf(docB0, UR2), `B's stored tally of ${UR2} rose for A's kill (killEffectCheck enforce)`);
  const urOnB = await probeOf(b, UR2);
  ctx.log(`${UR2} on B's screen after A's kill: ${JSON.stringify(urOnB)} (a shared corpse until the 2 h reset is the design for a hostile-by-default unique; B holds no fact, so he stands again for B)`);

  // --- 4. EndGame: A walks back to a door detector.
  await leaveHeart(ctx, a, 'A', start);
  await a.waitFor(hasExpr('journalEngine', QUEST, 20), 120_000, `A: ${QUEST} never reached 20 near a door detector (EndGame did not start)`);
  await a.waitFor(hasExpr('globalVars', BLIGHT, -1), STEP, `A: EndGame's ${BLIGHT} -1 is not on A's engine`);
  await a.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf(${JSON.stringify(SKY)}) >= 0`, LONG, 'x')
    .catch(async () => f.add(`A: EndGame's ModRegion "Red Mountain Region" is not in A's weather overrides ("${await a.eval('window.omw.state.weatherOverrides||""')}")`));
  await ctx.sleep(10_000);
  const urOnA = await probeOf(a, UR2);
  assert.ok(!urOnA || urOnA.dead === true, `${UR2} stands again on A's screen after EndGame (${JSON.stringify(urOnA)}): A's dead fact / stage-20 kill did not hold`);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', "A killed Dagoth Ur and EndGame ran on A's engine"));
  assert.equal(await stageOf(b, QUEST), undefined, `B's journal holds ${QUEST} after A's EndGame`);
  assert.notEqual(await b.eval(hasExpr('globalVars', BLIGHT, -1)), true, `B's ${BLIGHT} is -1 after A's EndGame`);
  const skyB = String(await b.eval('window.omw.state.weatherOverrides||""'));
  assert.ok(!skyB.split(',').includes(SKY), `B's sky took A's EndGame ModRegion (weatherOverrides "${skyB}"): under weatherOverrides = "character" it is A's own (the rule for B is the open decision OT3-313)`);

  // --- 5. both relog; the stored records.
  const errs = a.luaErrors().concat(b.luaErrors());
  const [a2, b2] = await relogBoth(ctx, a, b, TAG, boot);
  assert.equal(await stageOf(a2, QUEST), 20, `A's journal after the relog: ${await stageOf(a2, QUEST)}`);
  assert.equal(await a2.eval(hasExpr('globalVars', FLAG, 1)), true, `A's ${FLAG} after the relog is not 1`);
  assert.equal(await a2.eval(hasExpr('globalVars', BLIGHT, -1)), true, `A's ${BLIGHT} after the relog is not -1`);
  assert.equal(await stageOf(b2, QUEST), undefined, `B's journal after the relog holds ${QUEST} ${await stageOf(b2, QUEST)}`);
  assert.notEqual(await b2.eval(hasExpr('globalVars', FLAG, 1)), true, `B's ${FLAG} is 1 after the relog`);
  const sa = await storedOf(ctx, MARKS.a), sb = await storedOf(ctx, MARKS.b);
  assert.equal(pick(sa.journal ?? {}, QUEST), 20, `A's stored ${QUEST}: ${pick(sa.journal ?? {}, QUEST)}`);
  assert.equal(pick(sa.globals ?? {}, FLAG), 1, `A's stored ${FLAG}: ${pick(sa.globals ?? {}, FLAG)}`);
  assert.equal(pick(sa.globals ?? {}, BLIGHT), -1, `A's stored ${BLIGHT}: ${pick(sa.globals ?? {}, BLIGHT)}`);
  assert.equal(pick(sb.journal ?? {}, QUEST), undefined, `B's stored journal holds ${QUEST} ${pick(sb.journal ?? {}, QUEST)}`);
  assert.ok(!pick(sb.globals ?? {}, FLAG), `B's stored ${FLAG}: ${pick(sb.globals ?? {}, FLAG)}`);
  assert.ok(!pick(sb.globals ?? {}, BLIGHT), `B's stored ${BLIGHT}: ${pick(sb.globals ?? {}, BLIGHT)}`);
  const modA = pick(sa.weatherOverrides?.modRegions ?? {}, REGION), modB = pick(sb.weatherOverrides?.modRegions ?? {}, REGION);
  if (!modA) f.add(`A's stored record keeps no Red Mountain ModRegion (weatherOverrides ${JSON.stringify(sa.weatherOverrides ?? null)})`);
  assert.ok(!modB, `B's stored record holds A's Red Mountain ModRegion ${JSON.stringify(modB)}`);
  errs.push(...a2.luaErrors(), ...b2.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('Red Mountain for two players');
  ctx.log("PASS: A killed both forms of Dagoth Ur and destroyed the Heart with B present; the deaths, the journal 20, DestroyBlight and the Red Mountain sky are A's; B's world, journal, globals, tally and sky did not move");
}
