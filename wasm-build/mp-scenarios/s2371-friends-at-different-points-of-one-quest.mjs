// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2371: FRIENDS AT DIFFERENT POINTS OF ONE QUEST: the three switches that go on together, [rules] partyTarget = "story", partyAway = "together", partyFailure = "killer".
//   227001. Finding 2270 (OT3-3369, OT3-2380). A leads and has long been done with Sharn gra-Muzgob (A1_4_MuzgobInformant 20), who is dead in A's story. B still has to ask her (15) and comes along.
//           ON: she stands there for both, B asks and gets the notes, nothing moves for A; when B has gone A's own story is back. OFF: B finds her dead for as long as A leads.
//   68401.  Finding 684 (OT3-2032). Three friends; the leader is elsewhere, B and C are in the guild, and Sharn is dead in B's story alone. B strikes Ranis Athrys.
//           ON: C is in B's story, sees her wounded by that blow, strikes her too, and she falls for both. OFF: C sees her stand there unhurt.
//   233202. Finding 2332 (OT3-3381). Both are to cure Lette (TT_CuringTouch 10); A, who leads, kills her beside B. Both leave and come back together.
//           ON: for B she stands there, is cured, and thanks B (50); her death counts for A alone. OFF, played by two others: she is dead for B too, who comes back alone.
// THE CONTROL: each part is played with "leader", "own", "shared" first (what players have today). When that does not show what is said under OFF, the part is NOT JUDGED: a pass would not show the switch.
// RED: with the switches on it is still as under OFF.
// HOOKED (logged as SEAM): the stages, the potion, the trips, the blows (hitn:), more health. The setting is written into config.toml and the server started anew; the pages come back by themselves.
// partyAway AND partyFailure ARE ON ot3-jan-quest AND NOT YET HERE: until then their parts are a SKIP, and red when they are named (S2371_ONLY=68401); 227001 is played here with its own switch alone.
// NOT PLAYED: two beginners at different steps, a talk or a fight when the party parts, the lead handed on (server tests lentroom2270, awaytogether684, mustlive2332).
// Pinned to the retail files by server/test/s2371plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. A guess from s2362 and s2366: 6, 7 and 9 minutes. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, deadOrGoneExpr, killUntil, partyUp, rowOf, standingExpr } from './_phase.mjs';
import { LONG, STEP, countOf, give, pick } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { CAIUS_HOUSE, besideNpc, goTo } from './_mq.mjs';
import { converse, reaches, stageByHook, stageNow } from './_trib.mjs';
import { Unjudged, inTree, players, recordOf, runParts, strong, tablesEnv, until } from './_parts.mjs';
import { control, rulesOff, turn } from './_switch.mjs';
import { SHARN } from './s2362-you-still-have-to-talk-to-her.mjs';
import { NEEDED, before } from './s2366-the-one-i-still-need.mjs';

export const SWITCHES = [['rules', 'partyTarget', '"leader"', '"story"'], ['rules', 'partyAway', '"own"', '"together"'], ['rules', 'partyFailure', '"shared"', '"killer"']];
export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n[rules]\npartyCredit = "adjacent"\n${rulesOff(SWITCHES)}`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  227001: 'the leader is long done with her and she is dead in their story, and she stands there for the friend who has to ask her',
  68401: 'two friends away from the leader are in one story: the one sees the fight of the other',
  233202: 'both were to cure her and one killed her: only the killer has failed',
};
const CONFIG = 'server/src/config.ts';
export const NEEDS = { 227001: [CONFIG, "'needed', 'story'"], 68401: [CONFIG, "'own', 'together'"], 233202: [CONFIG, "'shared', 'killer'"] };
export const { ORDER, EXTRA } = inTree([227001, 68401, 233202], NEEDS);
export const LIMIT_MS = { 227001: 10 * 60_000, 68401: 11 * 60_000, 233202: 14 * 60_000 };
export const timeoutMs = 38 * 60_000;

export const RANIS = { who: 'ranis athrys', at: { x: -565, y: -44, z: -246 } };
export const BLOW = 12; // a wound she lives with; C must see at least half of it
const GUILD = besideNpc(SHARN.cell, SHARN.at);
const viewing = (what) => `JSON.parse(window.omw.state.phaseShift||"{}").viewing === ${JSON.stringify(what)}`;
const killsOf = async (ctx, c, who) => { const d = await recordOf(ctx, c.name); return d ? pick(d.kills ?? {}, who) ?? 0 : undefined; };
const comes = (c, expr, ms) => c.waitFor(expr, ms, 'it').then(() => true, () => false);

/** `n` friends in the guild; whoever is in `dead` has killed Sharn there, alone and before the party. */
async function inGuild(ctx, P, tag, n, dead, stages) {
  const { cs } = await players(ctx, P, tag, SHARN.cell, n);
  await strong(ctx, P, cs, 4);
  for (const [i, c] of cs.entries()) if (stages[i]) await stageByHook(ctx, c, SHARN.quest, stages[i], 'her errand is played in s1100');
  const k = await killUntil(ctx, cs[dead], SHARN.who, { dmg: 900, every: 1_000, budgetMs: 60_000 });
  if (!(k.n >= 0)) throw new Unjudged(`she never died from the blows (${k.why ?? k.how})`);
  await ctx.sleep(4_000);
  return cs;
}
/** B strikes Ranis once; how much of it C sees within 15 s. */
async function oneBlow(ctx, b, c) {
  const hp = async (x) => Number((await rowOf(x, RANIS.who))?.hp);
  const full = await hp(c), own = await hp(b);
  await b.cmd(`hitn:${RANIS.who}:${BLOW}`);
  if (!(await until(ctx, async () => (await hp(b)) <= own - BLOW / 2, 15_000))) throw new Unjudged(`B's blow did not land (${own} -> ${await hp(b)})`);
  await until(ctx, async () => (await hp(c)) <= full - BLOW / 2, 15_000);
  return full - await hp(c);
}
/** A kills Lette beside B, both on her quest; both leave. */
async function letteDies(ctx, P, tag) {
  const W = NEEDED[233201], [q, at] = W.needs;
  return await P.setup(`${tag}: A kills her beside B, both leave`, async () => {
    const { cs: [a, b] } = await players(ctx, P, tag, W.cell);
    for (const [i, c] of [a, b].entries()) await before(ctx, c, W, i, W.via);
    for (const c of [a, b]) await c.waitFor(standingExpr(W.who), LONG, `${c.name} sees ${W.who}`);
    await strong(ctx, P, [a, b], 5);
    for (const c of [a, b]) await stageByHook(ctx, c, q, at, 'the way to this step is not played');
    await give(ctx, b, W.item);
    await partyUp(ctx, a, [[b, `${tag}-b`]]);
    await b.waitFor(viewing('party'), LONG, "B stands in A's story");
    const k = await killUntil(ctx, a, W.who, { dmg: 900, every: 1_000, budgetMs: 60_000 });
    if (!(k.n >= 0)) throw new Unjudged(`never died from A's blows (${k.why ?? k.how})`);
    await b.waitFor(deadOrGoneExpr(W.who), 20_000, 'B sees the body');
    await ctx.sleep(4_000);
    for (const [i, c] of [a, b].entries()) await goTo(ctx, c, CAIUS_HOUSE, 'away', { via: W.away, i });
    await ctx.sleep(4_000);
    return [a, b];
  });
}

export const PARTS = {
  async 227001(ctx, P) {
    const S = SHARN;
    const [a, b] = await P.setup('she is dead in the story of A, who leads', async () => {
      await turn(ctx, SWITCHES, false);
      const cs = await inGuild(ctx, P, 's71lead', 2, 0, [S.done, S.open]);
      await cs[1].waitFor(standingExpr(S.who), STEP, 'she lives in the story of B, who was no friend yet');
      await partyUp(ctx, cs[0], [[cs[1], 's71lead-b']]);
      return cs;
    });
    await control(P, 'she is dead for B while A leads', async () => {
      await b.waitFor(viewing('party'), LONG, "B stands in A's story");
      const gone = async () => await b.eval(`(${deadOrGoneExpr(S.who)}) && Object.keys(JSON.parse(window.omw.state.actorProbe||"{}")).length > 0`) === true;
      if (!(await until(ctx, gone, STEP))) return 'B sees her stand there, or nobody at all';
      for (const end = Date.now() + 5_000; Date.now() < end; await ctx.sleep(500)) if (!(await gone())) return 'she was away for a moment only';
      return true;
    });
    await P.setup('the switches on', () => turn(ctx, SWITCHES, true, [a, b]));
    assert.ok(await comes(b, standingExpr(S.who), LONG), `${S.who} is still dead for B, who has to ask her, while A leads`);
    if (!(await comes(a, standingExpr(S.who), 20_000))) P.fault('she stands there for B and not for A beside B');
    await converse(ctx, b, S.who, [{ topic: S.topic, expectInfo: S.info }]);
    await reaches(b, S.quest, S.done, `her "${S.topic}"`);
    if (await countOf(b, S.gives) !== 1) P.fault(`B has ${await countOf(b, S.gives)} of ${S.gives}, not one`);
    await goTo(ctx, b, CAIUS_HOUSE, 'B is done there', { via: S.via });
    if (!(await comes(a, deadOrGoneExpr(S.who), LONG))) P.fault("B is gone, and A does not get A's own story back");
    const [ka, kb] = [await killsOf(ctx, a, S.who), await killsOf(ctx, b, S.who)];
    if (ka !== 1 || kb !== 0 || await stageNow(a, S.quest) !== S.done) P.fault(`her death counts ${ka} for A and ${kb} for B (not 1 and 0), and A's ${S.quest} is ${await stageNow(a, S.quest)}`);
  },
  async 68401(ctx, P) {
    const S = SHARN;
    const [a, b, c] = await P.setup('B and C in the guild without the leader, and Sharn dead for B alone', async () => {
      await turn(ctx, SWITCHES, false);
      const cs = await inGuild(ctx, P, 's71away', 3, 1, [0, S.done, S.done]);
      await goTo(ctx, cs[0], CAIUS_HOUSE, 'the leader is elsewhere', { via: S.via });
      await partyUp(ctx, cs[0], [[cs[1], 's71away-b'], [cs[2], 's71away-c']]);
      for (const [i, x] of [cs[1], cs[2]].entries()) await snapTo(ctx, x, { x: RANIS.at.x + 70, y: RANIS.at.y + 50 * i, z: RANIS.at.z + 10 }, { what: `beside ${RANIS.who}` });
      for (const x of [cs[1], cs[2]]) await x.waitFor(standingExpr(RANIS.who), STEP, `${x.name} sees ${RANIS.who}`);
      return cs;
    });
    await control(P, "B's fight is not seen by C", async () => {
      if (!(await comes(c, standingExpr(S.who), STEP))) return 'Sharn is dead for C as well: their stories are one already';
      const seen = await oneBlow(ctx, b, c);
      return seen < BLOW / 2 || `C saw ${seen} of ${BLOW}`;
    });
    await P.setup('the switches on, and the fight is over', async () => { await turn(ctx, SWITCHES, true, [a, b, c]); await ctx.sleep(12_000); });
    assert.ok(await comes(c, viewing('party'), LONG), `C is still in a story of C's own beside B: ${await c.eval('window.omw.state.phaseShift||""')}`);
    if (!(await comes(c, deadOrGoneExpr(S.who), 20_000))) P.fault("Sharn, who is dead in B's story, stands there for C");
    const seen = await oneBlow(ctx, b, c);
    assert.ok(seen >= BLOW / 2, `B's blow at ${RANIS.who} took ${BLOW}, and C sees ${seen} of it`);
    const k = await killUntil(ctx, c, RANIS.who, { dmg: 900, every: 1_000, budgetMs: 60_000 });
    if (!(k.n >= 0)) throw new Unjudged(`she never died from C's blows (${k.why ?? k.how})`);
    if (!(await comes(b, deadOrGoneExpr(RANIS.who), 20_000))) P.fault('she fell for C and stands there for B: two fights');
  },
  async 233202(ctx, P) {
    const W = NEEDED[233201];
    await P.setup('the switches off', () => turn(ctx, SWITCHES, false));
    const first = await letteDies(ctx, P, 's71shared');
    await control(P, 'her death is the death of both quests', async () => {
      await before(ctx, first[1], W, 0, 'in_hlaalu_loaddoor_01');
      if (await comes(first[1], standingExpr(W.who), 40_000)) return 'she stands there for B';
      const kb = await killsOf(ctx, first[1], W.who);
      return kb === 1 || `B does not see her, but the server's record counts her death ${kb} time(s) for B`;
    });
    await P.setup('two others, with the switches on', async () => { for (const x of first) { P.off(x); await x.close(); } await turn(ctx, SWITCHES, true); });
    const [a, b] = await letteDies(ctx, P, 's71killer');
    await P.setup('both come back', async () => { for (const [i, c] of [a, b].entries()) await before(ctx, c, W, i, 'in_hlaalu_loaddoor_01'); });
    assert.ok(await comes(b, standingExpr(W.who), LONG), `${W.who} is dead for B too beside A, who killed her: both have failed`);
    await converse(ctx, b, W.who, W.talk);
    await reaches(b, ...W.brings, `what ${W.who} says`);
    const [ka, kb] = [await killsOf(ctx, a, W.who), await killsOf(ctx, b, W.who)];
    if (ka !== 1 || kb !== 0) P.fault(`the server's records count the death ${ka} time(s) for A and ${kb} for B, not 1 and 0`);
  },
};
const LINES = /party\.|phase\.(fork|kept|copy|phase_copy|refused)|spared|lent|player\.death/i;
export const LOOKS = { 227001: [[SHARN.quest], [SHARN.who], LINES], 68401: [[SHARN.quest], [SHARN.who, RANIS.who], LINES], 233202: [['tt_curingtouch'], ['lette'], LINES] };

export default (ctx) => runParts(ctx, '-3,-2', { id: 's2371', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2371_ONLY);
