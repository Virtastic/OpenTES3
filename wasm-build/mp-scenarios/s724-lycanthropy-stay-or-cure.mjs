// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s724: AFTER THE SIEGE: THE CURE OR THE WOLF, AND THE WEREWOLF'S SLEEP DREAM. Ticket OT3-646
// (Bloodmoon beats 3b and 4: the choice to stay a werewolf or be cured; the scripted sleep dreams,
// OT3-344/OT3-416). Bloodmoon.esm: the siege leaves the player with "werewolf blood" (a common
// disease). Korst's "been infected" answers INFO 605190083225324351 (BM_SkaalAttack 50). Cured
// within three days (any Cure Common Disease), Korst's next answer is INFO 18268146551167123180
// (100: Blodskaal). Kept, WereCheckScript (a global script BMStartUpScript starts) counts changes
// of the Day global while the disease is in the spellbook and at three sets PCWerewolf 1 and starts
// WereChangeScript, which turns the player into the wolf each night; on the second change (first
// dream played) with BM_SkaalAttack >= 30 and BM_Ceremony1 0 it writes BM_Ceremony2 10 -- the first
// Hircine dream. Korst's greeting to a werewolf is a goodbye (INFO 14886229411303327677).
// The open questions of OT3-466/OT3-346 are exactly here: which clock counts the three days, and
// does a dream or a form reach anyone else.
//
// What it proves (A and B in the Shaman's Hut, both at BM_SkaalAttack 30 with the blood: SEAMS for
// s723's fight):
//   1. Both ask Korst "been infected" by real clicks: 50 each.
//   2. B CHOOSES THE CURE: drinks p_cure_common_s (use:): the blood leaves B's stored spellbook; Korst's
//      answer is the Blodskaal one (100). A's journal and disease are untouched.
//   3. A CHOOSES THE WOLF: sleeps 24 h at a time (sleep:, the engine's rest, under restSky "personal"
//      so A's own calendar moves) until A's PCWerewolf reads 1 (at most 6 sleeps; three in vanilla);
//      B's PCWerewolf stays 0.
//   4. Both move to the empty Blodskaal's House (out of Korst's sight). Night on A's clock (rest: to 22:00): A becomes the wolf (identity; B's puppet row of A reads
//      were=true, s459's mirror). Day again (rest: to 08:00): human. Night again, by sleeping: the
//      second change writes BM_Ceremony2 10 on A only; B's journal has none.
//   5. By day A carries no bounty (nobody saw the changes) and goes back to the hut, where Korst greets A with the werewolf's goodbye; the stored records agree (A: PCWerewolf 1,
//      BM_Ceremony2 10; B: 100, no blood) and survive A's relog.
// THE HOOKS, plainly: quest: and mwscript:Player->AddSpell "werewolf blood" (wereskaalScript's own
// line) for the siege (SEAMS), give:/use: for the potion, sleep:/rest: for the nights.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - WereCheckScript runs on the client (a startup-started global script) and sees Day move on a
//     24 h sleep under restSky "personal";
//   - WereChangeScript's FadeOut/timer path completes within 60 s of the night arriving (the wolf
//     change is not gated on a menu), and sleep: of 1 h at night counts as the sleeping branch;
//   - PlayBink is a no-op on the harness page (?novid) and does not hold the script.
// SKIPS without Bloodmoon.esm. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, srvEvents } from './_phase.mjs';
import { LONG, STEP, give, hasExpr, relogFresh, toughen } from './_journey.mjs';
import { stageOf, talkTo, goodbye } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import {
  globalsOf, goInto, noLuaErrors, pairIn, seam, seamStage, skipWithoutBloodmoon, stageIs, storedGlobal, storedOf, storedSpells, storedStage,
  storedUntil, tablesEnv,
} from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = 'restSky = "personal"';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
const HUT = "Skaal Village, Shaman's Hut", KORST = 'korst wind-eye';
// d28601ee (diag/s724.md): KORST KILLS THE WOLF. He is the hut's one actor (level 60, a silver
// mace, summons), he saw both changes (two werewolf crimes, 2000 bounty) and fought the wolf on
// the peer: A died in the second night or the morning, and the untoughened B, caught in the
// fight, before it. The nights are played in an empty Skaal interior instead (The Blodskaal's
// House has no actors in Bloodmoon.esm), with nobody to see the change; A goes back to Korst
// by day for the werewolf's goodbye.
const HOUSE = "Skaal Village, The Blodskaal's House", VIA = 'furn_com_cauldron_02'; // one in each room
const IN_HOUSE = { x: 0, y: 200, z: 40 }, IN_HUT = { x: 0, y: 60, z: -200 };
const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);
const noDeath = (ctx, name, when) => {
  const d = srvEvents(ctx, 'player.death').filter((e) => e.name === name);
  assert.equal(d.length, 0, `${name} died ${when} (${d.length}x, last ${JSON.stringify(d.slice(-1)[0] ?? null)})`);
};
const QUEST = 'bm_skaalattack', DREAM = 'bm_ceremony2', BLOOD = 'werewolf blood', CURE = 'p_cure_common_s';
const MARKS = [728, 729];
const hourOf = async (c) => Number(JSON.parse(await c.eval('window.omw.state.gameTime||"{}"')).gameHour);
const isNight = (h) => h >= 21 || h <= 6;
async function restTo(ctx, c, hour, cmd = 'rest') {
  const h0 = await hourOf(c);
  const by = Math.max(1, Math.round((hour - h0 + 24) % 24));
  await c.cmd(`${cmd}:${by}`);
  await ctx.sleep(4_000);
  ctx.log(`  ${c.name}: ${cmd} ${by} h: hour ${h0.toFixed(1)} -> ${(await hourOf(c)).toFixed(1)}`);
}
/** WereChangeScript as this engine holds it (gscript:, OT3-614): {present, running, vars}. */
async function wereChange(ctx, c) {
  const nonce = String(Date.now() % 1e9);
  for (const until = Date.now() + 30_000; Date.now() < until;) {
    await c.cmd(`gscript:werechangescript:${nonce}`);
    for (const again = Math.min(until, Date.now() + 6_000); Date.now() < again;) {
      const raw = String(await c.eval('window.omw.state.globalScript||""'));
      if (raw) { const p = JSON.parse(raw); if (String(p.id).toLowerCase() === 'werechangescript' && String(p.nonce) === nonce) return p; }
      await ctx.sleep(500);
    }
  }
  return null;
}
const wolfRow = (idA) => `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idA)}]||{})`;

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer('-20,25')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await pairIn(ctx, HUT, 'ly', MARKS);
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    // Rerun (diag/s724.md, try 1): Tribunal's dbattackScript ambush woke A at once from the 14 h
    // sleep ("hour 8.5 -> 8.5"). Past its first stage, as s453 and s728 do, it rolls no more.
    await seamStage(ctx, c, 'tr_dbattack', 50, "the Dark Brotherhood's first ambush, past (Tribunal's sleep attack)");
    await seamStage(ctx, c, QUEST, 30, 'the siege of the village, s723');
    seam(ctx, c, `"${BLOOD}" added with mwscript: (wereskaalScript's AddSpell on the second hall werewolf's death)`);
    await c.cmd(`mwscript:${KORST}:Player->AddSpell "${BLOOD}"`);
    await ctx.sleep(3_000);
    // --- 1. Korst's diagnosis.
    await converse(ctx, c, KORST, [{ topic: 'been infected', expectInfo: '605190083225324351' }], { side });
    await stageIs(c, QUEST, 50, "Korst's diagnosis");
  }
  for (const m of MARKS) {
    const d = await storedUntil(ctx, m, (x) => storedSpells(x).includes(BLOOD));
    assert.ok(storedSpells(d).includes(BLOOD), `the stored spellbook (mark ${m}) has no "${BLOOD}" after the seam: ${JSON.stringify(storedSpells(d))}`);
  }

  // --- 2. B takes the cure.
  await give(ctx, b, CURE, 1);
  await b.cmd(`use:${CURE}`);
  const cured = await storedUntil(ctx, MARKS[1], (x) => !storedSpells(x).includes(BLOOD), 30_000);
  assert.ok(!storedSpells(cured).includes(BLOOD), `the potion did not take the blood out of B's stored spellbook: ${JSON.stringify(storedSpells(cured))}`);
  await ctx.sleep(2_000); // korstScript's hasdisease reads the spellbook on the next frame
  await converse(ctx, b, KORST, [{ topic: 'been infected', expectInfo: '18268146551167123180' }], { side: Math.PI });
  await stageIs(b, QUEST, 100, 'the cured outlander is Blodskaal');
  assert.equal(await stageOf(a, QUEST), 50, "B's cure moved A's journal");
  assert.ok(storedSpells(await storedOf(ctx, MARKS[0])).includes(BLOOD), "B's cure took A's blood");
  ctx.log('ok: B was cured and named Blodskaal (BM_SkaalAttack 100); A still carries the blood');

  // --- 3. A keeps it: three days by sleeping.
  // A WEREWOLF IN THE SHAMAN'S HUT IS ATTACKED (Korst and the Skaal fight the beast, as in
  // vanilla). Sweep of 468af73c: the dream came (bm_ceremony1.bik), but A, a fresh character with
  // 35 health, died as the wolf in the hut and respawned away from it ("avatar #2 dead-latch
  // mismatch: isDead=true hp=17.5/35", a weakened respawn), so "A sees korst wind-eye" timed out
  // in the morning. A is toughened first so the wolf outlives its two nights beside Korst.
  await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 5)]); // B stands beside a wolf all night
  let sleeps = 0;
  for (; sleeps < 6 && !(await a.eval(hasExpr('globalVars', 'PCWerewolf', 1))); sleeps++) {
    await a.eval("window.omw.state.slept = ''; 1");
    await a.cmd('sleep:24');
    await a.waitFor('String(window.omw.state.slept||"") !== ""', STEP, 'the engine answered the sleep');
    await ctx.sleep(4_000); // WereCheckScript sees the new Day on a frame
  }
  await a.waitFor(hasExpr('globalVars', 'PCWerewolf', 1), STEP, `A's PCWerewolf never reached 1 after ${sleeps} day-long sleeps (WereCheckScript; days counted on which clock?)`);
  ctx.log(`ok: A became a werewolf after ${sleeps} day-long sleeps (vanilla: 3)`);
  assert.equal((await globalsOf(b, ['PCWerewolf'])).pcwerewolf, 0, "A's lycanthropy set B's PCWerewolf");

  // --- 4. the first night, the day, the second night and its dream, out of Korst's sight.
  for (const [c, dx] of [[a, 0], [b, 150]]) {
    seam(ctx, c, `into "${HOUSE}" by PositionCell on ${VIA} (out of Korst's sight for the wolf nights)`);
    await goInto(ctx, c, VIA, HOUSE, { ...IN_HOUSE, x: IN_HOUSE.x + dx });
  }
  const idA = String(await a.eval('window.omw.state.playerId'));
  await b.waitFor(`${wolfRow(idA)}.x !== undefined`, LONG, 'B draws A');
  if (!isNight(await hourOf(a))) await restTo(ctx, a, 22);
  await b.waitFor(`${wolfRow(idA)}.were === true`, 90_000, "B never saw A turn into the wolf on A's night (WereChangeScript; puppets[].were)");
  ctx.log('ok: A turned at night and B saw the wolf');
  await restTo(ctx, a, 8);
  noDeath(ctx, a.name, 'in the first wolf night'); // OT3-1028: a death fails by name, not as B's view of a respawned A
  await b.waitFor(`${wolfRow(idA)}.were === false`, 90_000, 'A stayed a wolf by day');
  assert.equal(await stageOf(a, DREAM), undefined, `the first change already wrote ${DREAM}`);
  // The change back leaves WereChangeScript at fadecontrol 2 until it has seen 5 real seconds of
  // DAYTIME frames (then EnablePlayerControls, fadecontrol 0), and its night branch acts only at
  // fadecontrol 0 or 1. Sleeping at once (sweep of 1d545cd5: the sleep began ~1 s after A was
  // human again) runs the day's hours in a dozen frames, so the night set makewolf 1 with
  // fadecontrol still 2 and the script stood still: no dream, no wolf. A player would have looked
  // around first; so does A: the script back at rest (makewolf 0, fadecontrol 0) before the sleep.
  let wc = await wereChange(ctx, a);
  for (const until = Date.now() + 60_000; Date.now() < until && !(wc?.vars?.makewolf === 0 && wc?.vars?.fadecontrol === 0); await ctx.sleep(2_000)) wc = await wereChange(ctx, a);
  assert.ok(wc?.vars?.makewolf === 0 && wc?.vars?.fadecontrol === 0, `A's WereChangeScript did not settle by day: ${JSON.stringify(wc)}`);
  await restTo(ctx, a, 22, 'sleep');
  await stageIs(a, DREAM, 10, 'the second night\'s dream (WereChangeScript, firstdream 1)', 90_000)
    .catch(async (e) => { throw new Error(`${e.message}; WereChangeScript: ${JSON.stringify(await wereChange(ctx, a))}`); });
  await restTo(ctx, a, 8);
  assert.equal(await stageOf(b, DREAM), undefined, `A's dream wrote B's ${DREAM}`);
  // OT3-1028 (88b3e8a1, try 1): A DIED IN THE EMPTY HOUSE 0.3 s into this rest (player.death,
  // respawned at -2,-9), B's puppet row of A went with the respawn, and the wait below timed out as
  // "A is still a wolf in the morning". The deaths are checked first, so one fails by name.
  noDeath(ctx, a.name, 'during the wolf nights');
  noDeath(ctx, b.name, 'during the wolf nights');

  // --- 5. Korst turns the wolf away; the records; the relog.
  await b.waitFor(`${wolfRow(idA)}.were === false`, 90_000, 'B sees A human again in the morning (puppets[].were false)');
  assert.equal((await a.eval('String(window.omw.state.cell||"")')).toLowerCase(), HOUSE.toLowerCase(),
    `A is not in ${HOUSE} in the morning`);
  wc = await wereChange(ctx, a);
  for (const until = Date.now() + 60_000; Date.now() < until && !(wc?.vars?.makewolf === 0 && wc?.vars?.fadecontrol === 0); await ctx.sleep(2_000)) wc = await wereChange(ctx, a);
  assert.equal(await bountyOf(a), 0, `A carries a bounty of ${await bountyOf(a)} after two unwitnessed changes in the empty house`);
  seam(ctx, a, `into "${HUT}" by PositionCell on ${VIA} (back to Korst by day)`);
  await goInto(ctx, a, VIA, HUT, IN_HUT);
  const hello = await talkTo(ctx, a, KORST, { side: 0 });
  assert.equal(String(hello.info), '14886229411303327677', `Korst greeted the werewolf A with INFO ${hello.info}, not the werewolf's goodbye`);
  await goodbye(a).catch(() => {});
  await ctx.sleep(5_000);
  const da = await storedUntil(ctx, MARKS[0], (d) => storedGlobal(d, 'PCWerewolf') === 1 && storedStage(d, DREAM) === 10);
  assert.deepEqual([storedGlobal(da, 'PCWerewolf'), storedStage(da, DREAM), storedStage(da, QUEST)], [1, 10, 50], "A's stored record is not the werewolf who dreamt");
  const db = await storedOf(ctx, MARKS[1]);
  assert.deepEqual([storedGlobal(db, 'PCWerewolf') ?? 0, storedStage(db, DREAM), storedStage(db, QUEST), storedSpells(db).includes(BLOOD)], [0, undefined, 100, false], "B's stored record is not the cured Blodskaal");
  a = await relogFresh(ctx, a, 'ly-a', { ...BOOT, startCell: HUT });
  await a.waitFor(hasExpr('globalVars', 'PCWerewolf', 1), STEP, 'A came back without PCWerewolf 1');
  await stageIs(a, DREAM, 10, 'after the relog');
  // OT3-772: the night change and the change back are explained causes, never an implausible step.
  const steps = String(ctx.serverLogTail(1e9)).split('\n').filter((l) => /state\.implausible_gain/.test(l) && /base_step/.test(l));
  assert.equal(steps.length, 0, `an honest lycanthrope was refused base_step ${steps.length}x: ${steps.slice(-3).map((l) => l.slice(0, 300)).join(' | ')}`);
  noDeath(ctx, a.name, 'during the run');
  noDeath(ctx, b.name, 'during the run');
  noLuaErrors(a, b);
  ctx.log('PASS: one character took the cure, the other kept the wolf and dreamt; neither choice reached the other');
}
