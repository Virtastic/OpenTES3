// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2396 (OT3-3509, finding 2587): SIX NORDS A FRIEND COULD NEVER MEET. "Drastic Measures" (CO_13a, the East Empire Company, Carnius's side). Two new players, one part, one line for each
// player (PLAYER ... HELD or FAIL) and one verdict.
//   258701  Both have CO_13a 10 and are in no party. At noon both stand in the camp of Toralf and his men and see nobody: the six show themselves at 10 only, between 20:00 and 22:00. A rests
//           until the evening: all six for A, still nobody for B, whose own day is as it was. Then A takes B into a party and talks to Toralf about the equipment (20); B stands beside and
//           is credited with 20. B leaves the party. In B's own world, by day, the six must stand there, and again after a login. Then B gives the other five their equipment alone, and the
//           quest goes on (25). A keeps 20 and the six.
//           RED WITHOUT THE MEND: the camp is empty for B, by day and at 21:00: their scripts show them at exactly 10, and B's journal says 20. A sees all six at the same moment.
//           NOT JUDGED: somebody stood there at noon, A never met the six, B saw them come before the party, B was not credited with 20, or A does not see them either in the end.
// THE CONTROL: S2396_ONLY=258701 on server images without the mend, the Christmas ones. The line of B must be red there with "0 of 6", and that of A held.
// WHAT OTHER SCENARIOS PLAY: 10 and 20 for two strangers in turns, with Toralf shown by a hook when he is not there (s1418).
// SEAMS (logged): the stage 10 and Carnius's side by hooks, the way to the camp by Position, the armour and the axes by give:, more health. TR_DBAttack 50, or the Dark Brotherhood comes when A rests.
// NOT PLAYED: Toralf's own equipment (30) and the fight against the six (40): the same six, past the step this is about.
// RETAIL DATA with Bloodmoon, real tables, managed peer, TEST_HOOKS. About 13 minutes, a guess. Unrun at commit time. Pinned by server/test/s2396plan.test.ts.
import { SCRIPT_CLASSES_RULES, partyUp, standingExpr } from './_phase.mjs';
import { LONG, STEP, give, partySizeExpr, relogFresh } from './_journey.mjs';
import { hourOf, restTo } from './_bm2.mjs';
import { closeAll } from './_dialogue.mjs';
import { W } from './_realfight.mjs';
import { STORY_RULES } from './_story.mjs';
import { goOut, seamGlobal } from './_solstheim.mjs';
import { converse, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { Unjudged, inTree, ofPlayer, players, runParts, strong, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = { 258701: 'Toralf and his five men are there for the friend who was given the step beside the other and then left the party' };
export const NEEDS = { 258701: ['server/src/phase/effectcheck.ts', 'const metAt = new Map'] };
export const { ORDER, EXTRA } = inTree([258701], NEEDS);
export const LIMIT_MS = { 258701: 22 * 60_000 };
export const timeoutMs = 32 * 60_000;

export const START = 'Fort Frostmoth, Imperial Cult Shrine', CARNIUS = 'carnius magius';
export const Q = 'co_13a', MET = 10, TOLD = 20, EQUIPPED = 25, TOPIC = 'equipment';
export const CAMP = { cell: '-20,17', at: { x: -156640, y: 144350, z: 240 } };
export const TORALF = { rec: 'toralf', info: '173913733139984782' };
/** The five to be equipped, and the line in which each takes the three things. */
export const MEN = { bryngrim: '18514303861634115078', valgeir: '5586917362432642', alfbrand: '14802639329022405', ormvard: '14460177561093910276', audmund: '23352196048784222' };
export const SIX = [TORALF.rec, ...Object.keys(MEN)];
export const GEAR = ['bm bear cuirass', 'bm bear greaves', 'bm huntsman war axe'];
export const LOOKS = { 258701: [[Q], SIX, /co_13a|party_credit|toralf|player\.death/i] };

/** How B's camp is judged. noon: how many of the six stood there for A and for B; met, early: how many A saw in the evening, and B at that moment, before the party; credited: B has 20 by A's talk;
 *  a, b: how many each of them sees after B has left the party, b's by day; late: how many B sees at 21:00. null = held, or [is it a verdict?, why]. */
export function judgeCamp({ noon, met, early, credited, a, b, late }) {
  if (noon.some((n) => n > 0)) return [false, `at noon ${noon.join(' and ')} of the six stood there: they did not wait for the evening`];
  if (met !== SIX.length) return [false, `A met ${met} of 6 in the evening: nothing to share`];
  if (early > 0) return [false, `B saw ${early} of them come before the two were a party`];
  if (!credited) return [false, `B was not credited with ${Q} ${TOLD} beside A`];
  if (b === SIX.length) return null;
  if (a !== SIX.length) return [false, `A sees ${a} of 6 as well: it says nothing about B`];
  return [true, `at ${Q} ${TOLD}, out of the party, sees ${b} of 6 by day and ${late ?? '?'} of 6 at 21:00, while A sees all of them`];
}

/** Who of the six stands on this page, and who is there and hidden. */
const look = async (c) => JSON.parse(await c.eval(`(function(){var s=window.omw.state,p=JSON.parse(s.actorProbe||"{}"),o=JSON.parse(s.actorProbeOff||"{}"),six=${JSON.stringify(SIX)};
  return JSON.stringify({up:six.filter(function(r){return p[r]&&p[r].dead!==true;}),off:six.filter(function(r){return o[r]&&o[r].enabled===false;})});})()`));
const standing = async (c) => (await look(c)).up.length;
/** All six within `ms`: how many it was in the end. */
const sixWithin = async (ctx, c, ms) => { await until(ctx, async () => await standing(c) === SIX.length, ms); return standing(c); };
const judged = (wrong) => { if (wrong && !wrong[0]) throw new Unjudged(wrong[1]); return wrong?.[1] ?? null; };

export const PARTS = {
  async 258701(ctx, P) {
    const tag = 's96nords', n = 258701, s = { noon: [0, 0], met: SIX.length, early: 0, credited: true, a: SIX.length, b: SIX.length };
    const { cs: [a, b], boot } = await P.setup('two players, Carnius has told both of the Nords', async () => {
      const r = await players(ctx, P, tag, START);
      await strong(ctx, P, r.cs, 4);
      for (const c of r.cs) {
        await c.waitFor(standingExpr(CARNIUS), LONG, `${c.name} sees ${CARNIUS}`);
        await stageByHook(ctx, c, 'tr_dbattack', 50, 'no ambush in the night');
        await seamGlobal(ctx, c, 'colonyside', 2, "Carnius's side");
        await stageByHook(ctx, c, Q, MET, "Carnius's line (s1418)");
        await restTo(ctx, c, 12);
      }
      return r;
    });
    await P.setup('both in the camp at noon', async () => {
      for (const [i, c] of [a, b].entries()) await goOut(ctx, c, CARNIUS, { ...CAMP.at, x: CAMP.at.x + 50 * i }, CAMP.cell);
      for (const c of [a, b]) if (!await until(ctx, async () => { const l = await look(c); return l.up.length + l.off.length > 0; }, LONG)) throw new Error(`${c.name}'s page knows nothing of the six, not even that they hide`);
      await ctx.sleep(5_000);
      s.noon = [await standing(a), await standing(b)];
      ctx.log(`   at ${(await hourOf(a)).toFixed(1)} and ${(await hourOf(b)).toFixed(1)}: ${s.noon.join(' and ')} of the six`);
    });
    judged(judgeCamp(s));
    await P.setup('A waits for the evening', async () => {
      await restTo(ctx, a, 20); // to the full hour, give or take half of one: the page's own clock does the rest
      s.met = await sixWithin(ctx, a, 150_000);
      s.early = await standing(b);
      ctx.log(`   A at ${(await hourOf(a)).toFixed(1)}: ${s.met} of 6; B at ${(await hourOf(b)).toFixed(1)}: ${s.early} of 6`);
    });
    judged(judgeCamp(s));
    await P.setup('a party, and A talks to Toralf with B beside', async () => {
      await partyUp(ctx, a, [[b, `${tag}-b`]]);
      await Promise.all([a, b].map((c) => c.keyHold(W, 250).catch(() => {}))); // credit asks for a friend at the keyboard
      await converse(ctx, a, TORALF.rec, [{ topic: TOPIC, expectInfo: TORALF.info }]);
      await closeAll(a).catch(() => {});
      if (!await stageWithin(a, Q, TOLD, STEP)) throw new Error(`A's journal has ${await stageNow(a, Q)} after his line`);
      s.credited = await stageWithin(b, Q, TOLD, 20_000);
    });
    judged(judgeCamp(s));
    await P.setup('B leaves the party', async () => {
      ctx.log(`   beside A in the party B sees ${await standing(b)} of 6`);
      await b.cmd('social:PartyLeave:');
      for (const c of [a, b]) await c.waitFor(partySizeExpr(0), STEP, `${c.name} is in no party`);
      await ctx.sleep(8_000); // the server lets go of A's world for B
    });
    s.b = await sixWithin(ctx, b, 40_000);
    s.a = await standing(a);
    ctx.log(`   B at ${(await hourOf(b)).toFixed(1)}: ${s.b} of 6; A at ${(await hourOf(a)).toFixed(1)}: ${s.a} of 6`);
    if (s.b !== SIX.length) {
      await restTo(ctx, b, 21).catch((e) => ctx.log(`   (B could not rest: ${String(e.message).split('\n')[0]})`));
      s.late = await sixWithin(ctx, b, 60_000);
      ctx.log(`   B at ${(await hourOf(b)).toFixed(1)}: ${s.late} of 6`);
    }
    const wrong = judged(judgeCamp(s));
    ofPlayer(ctx, P, n, b, wrong, 'the six stand in the camp by day, out of the party');
    ofPlayer(ctx, P, n, a, s.a === SIX.length ? null : `sees ${s.a} of 6 after the friend has gone`, 'met them in the evening, and still has all six');
    if (wrong) return;

    // The same after a login, and the next step is B's own.
    const b2 = await P.setup('B logs in again', async () => {
      P.off(b);
      const c = await relogFresh(ctx, b, `${tag}-b`, boot);
      P.on(c);
      await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(CAMP.cell)}`, LONG, 'B is in the camp again');
      await strong(ctx, P, [c], 4);
      return c;
    });
    const back = await sixWithin(ctx, b2, LONG);
    ofPlayer(ctx, P, n, b2, back === SIX.length ? null : `sees ${back} of 6 after a login`, 'and after a login');
    if (back !== SIX.length) return;
    // Toralf's own axe is carried too, as in the game: Audmund ends the talk with whoever carries exactly ONE axe (his greeting asks for that instead of his own note; the others' ask for theirs).
    await P.setup("B has Toralf's axe", async () => { await give(ctx, b2, GEAR[2]); });
    for (const [rec, info] of Object.entries(MEN)) {
      await P.setup(`B has the things for ${rec}`, async () => { for (const id of GEAR) await give(ctx, b2, id); });
      await converse(ctx, b2, rec, [{ topic: TOPIC, expectInfo: info }]);
      await closeAll(b2).catch(() => {});
    }
    const done = await stageWithin(b2, Q, EQUIPPED, STEP);
    ofPlayer(ctx, P, n, b2, done ? null : `gave the five their equipment and the journal has ${await stageNow(b2, Q)} instead of ${EQUIPPED}`, `gave the five their equipment alone, ${EQUIPPED}`);
    const [at, six] = [await stageNow(a, Q), await standing(a)];
    ofPlayer(ctx, P, n, a, at === TOLD && six === SIX.length ? null : `has ${at} and sees ${six} of 6 by what B did alone`, `still at ${TOLD}, nothing of theirs moved`);
  },
};

export default (ctx) => runParts(ctx, CAMP.cell, { id: 's2396', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2396_ONLY);
