// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2402 (OT3-3510, finding 2588): MY FRIEND'S CUE WAS MINE TOO, AND I MISSED IT. "A Star is Born" (MS_Performers), the play in Mournhold's Great Bazaar. Two new players, one part, one line
// for each player (PLAYER ... HELD or FAIL) and one verdict.
//   258801  Two friends in a party have both taken the part (10, each by their own answer to Meryn, each with the script of the play). A tells her that A is ready (30) and stands on the mark.
//           B stands beside Meryn, away from the mark, for longer than the fifteen seconds the mark gives: B stays at 10, or 20, which is Meryn's impatience. A plays all eight lines, kills the
//           assassin (50) and is paid (120). B leaves the party, goes out and comes back: the assassin is alive for B, and B plays the same to the same end.
//           RED WITHOUT THE MEND: B is given 30 beside A, and fifteen seconds later 150, the cue missed: no play and no pay for B, ever.
//           NOT JUDGED: the two did not both take the part, or A was not sent on the stage, or B stayed where they were and the server never said that it kept 30 from B: the credit was not at work.
// TWO CONTROLS: S2402_ONLY=258801 on server images without the mend, the Christmas ones; and S2402_RED=1 S2402_ONLY=258801 on any image, on the tables without the mark that the mend puts on 30.
// The line of B must be red in both with "150", and that of A held.
// The Christmas images are a control only when the harness runs from the release's tree: it builds the quest tables from the tree it stands in, and they win over the image's own. From a January
// tree 30 has the mark on those images too, and B holds: there only S2402_RED=1 is a control.
// READING A RUN: B plays after A in the same cell. "0 of 8 lines" for B is not finding 2588 come back: look first whether playScript's own numbers (control, disabled, questionAsked) came over from A.
// WHAT OTHER SCENARIOS PLAY: nothing of this quest (s1453 leaves it out).
// SEAMS (logged): the step on to the mark by snapto:, more health, the assassin killed by hitn: blows, the way out and back by PositionCell.
// RETAIL DATA with Tribunal, real tables, managed peer, TEST_HOOKS. About 14 minutes, a guess: her partner speaks all of her lines, twice. Unrun at commit time. Pinned by server/test/s2402plan.test.ts.
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SCRIPT_CLASSES_RULES, killUntil, partyUp, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, countOf, partySizeExpr } from './_journey.mjs';
import { closeAll } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { W } from './_realfight.mjs';
import { STORY_RULES } from './_story.mjs';
import { boxOf, pressBox, talkLines } from './_solstheim.mjs';
import { converse, jump, seam, stageNow, stageWithin } from './_trib.mjs';
import { Unjudged, inTree, low, ofPlayer, players, runParts, strong, until } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const Q = 'ms_performers', TAKEN = 10, WAITED = 20, CUE = 30, KILLED = 50, PAID = 120, MISSED = 150;
/** The tables before finding 2588: the cue is a stage like any other. */
export const uncued = (quests) => Object.fromEntries(Object.entries(quests).map(([id, q]) => {
  if (low(id) !== Q || !q.journey) return [id, q];
  const { journey, ...rest } = q, left = journey.filter((n) => n !== CUE);
  return [id, left.length ? { ...rest, journey: left } : rest];
}));
export function serverEnv() {
  const real = realTables();
  if (!real || !process.env.S2402_RED) return real ? { OMW_PHASE_TABLES: real } : {};
  const dir = mkdtempSync(join(tmpdir(), 'ot3-3510-tables-')), f = join(dir, 'phase-quests.json');
  cpSync(real, dir, { recursive: true });
  writeFileSync(f, JSON.stringify(uncued(JSON.parse(readFileSync(f, 'utf8')))));
  return { OMW_PHASE_TABLES: dir };
}
export const CLAIMS = { 258801: 'two friends with the same part each go on the stage on their own cue, and each play it to the pay' };
export const NEEDS = { 258801: ['server/tools/scan-quests.mjs', 'export const OWN_CUE_STAGES = {'] };
export const { ORDER, EXTRA } = inTree([258801], NEEDS);
export const LIMIT_MS = { 258801: 24 * 60_000 };
export const timeoutMs = 34 * 60_000;

export const STAGE = { cell: 'Mournhold, Great Bazaar', mark: { x: -1680, y: 10, z: 118 }, rec: 'script_playscript', near: 100, seconds: 15 };
export const MERYN = { rec: 'meryn othralas', at: { x: -1290, y: -200, z: 100 }, part: 'looks like Tarvus', partInfo: '3138894153266221655', yes: 1, yesInfo: '28382180941312210499', script: 'bk_playscript',
  ready: ['2437984541039226907', '2822525885819324367'], pay: 'assassin would attack', payInfo: '86818051913518217', on: 1, onInfo: '29636257241097910053', end: 5 };
export const DRAVIL = 'dravil indrano';
/** The buttons of the eight lines that are no mistake, in the order they are asked. */
export const RIGHT = [0, 2, 1, 2, 0, 1, 0, 2];
export const OUT = { cell: 'Mournhold, Godsreach', at: { x: 364, y: -626, z: 212 }, via: 'high_pockets' };
export const WATCH_MS = 45_000;
export const LOOKS = { 258801: [[Q], [MERYN.rec, DRAVIL, 'gureryne selvilo'], /performers|party_credit|dravil|player\.death/i] };

/** B, who was told nothing: the stage before A's cue and WATCH_MS after it; `kept`: the server said that it kept 30 from B. null = held, or [is it a verdict?, why]. */
export function judgeWaiting({ had, now, kept }) {
  if (had !== TAKEN && had !== WAITED) return [false, `B stood at ${had} before A's cue`];
  if (now === MISSED) return [true, `sent on the stage by A's cue and has missed it: ${MISSED}, no play and no pay`];
  if (now !== TAKEN && now !== WAITED) return [true, `went from ${had} to ${now} by A's cue`];
  return kept ? null : [false, `B stayed at ${now}, but the server never had ${CUE} to keep from B: the credit was not at work`];
}
/** The end of one player's own play. */
export function judgePlay({ lines, killed, stage, gold }) {
  if (lines !== RIGHT.length) return `the play stopped after ${lines} of ${RIGHT.length} lines`;
  if (!killed) return `all lines said, and the assassin's death did not come into the journal (${stage ?? 'nothing'})`;
  if (stage !== PAID) return `the assassin is dead, and the journal has ${stage ?? 'nothing'} instead of ${PAID}`;
  return gold > 0 ? null : `at ${PAID}, and no gold came`;
}

const num = async (c) => Number((await stageNow(c, Q)) ?? 0);
const kept = (ctx, c) => srvEvents(ctx, 'quest.party_credit_journey').filter((e) => low(e.questId) === Q && Number(e.index) === CUE && e.to === c.name).length;
/** Meryn sends `c` on the stage, and `c` stands on the mark before the seconds are over. */
async function onStage(ctx, c) {
  const r = await talkLines(ctx, c, MERYN.rec, { keepOpen: true }); // her greeting is the cue, and it says Goodbye
  if (!await stageWithin(c, Q, CUE, 10_000)) throw new Error(`${c.name}: she greeted with ${r.info} and the journal has ${await num(c)}`);
  await closeAll(c).catch(() => {});
  seam(ctx, c, 'on to the mark by snapto:');
  await snapTo(ctx, c, STAGE.mark, { within: STAGE.near - 20, what: 'the mark on the stage', timeoutMs: 10_000 });
}
/** The eight lines, the fight and the pay of `c`, who stands on the mark. What came of it. */
async function theirPlay(ctx, c) {
  const s = { lines: 0, killed: false, gold: 0 };
  for (const button of RIGHT) {
    const asked = await until(ctx, async () => { const b = await boxOf(c); return b.msgbox && (b.msgboxButtons ?? []).length === 3; }, 60_000); // her partner speaks in between
    if (!asked) break;
    await pressBox(c, button);
    s.lines++;
    await until(ctx, async () => !(await boxOf(c)).msgbox, 5_000, 250); // the same box is not answered twice
  }
  if (s.lines === RIGHT.length) {
    await ctx.sleep(2_000); // he draws
    seam(ctx, c, 'the assassin killed by hitn: blows');
    const k = await killUntil(ctx, c, DRAVIL, { dmg: 400, every: 1_500, budgetMs: 90_000 }).catch((e) => ({ how: String(e.message).split('\n')[0] }));
    s.killed = await stageWithin(c, Q, KILLED, 20_000);
    ctx.log(`   ${c.name}: ${DRAVIL}: ${k.how}, the journal has ${await num(c)}`);
  }
  if (s.killed) {
    const had = await countOf(c, 'gold_001');
    await converse(ctx, c, MERYN.rec, [{ topic: MERYN.pay, expectInfo: MERYN.payInfo }, { choice: MERYN.on, expectInfo: MERYN.onInfo }, { choice: MERYN.end }]);
    await closeAll(c).catch(() => {});
    await stageWithin(c, Q, PAID, STEP);
    await ctx.sleep(3_000);
    s.gold = await countOf(c, 'gold_001') - had;
  }
  s.stage = await num(c);
  return s;
}

export const PARTS = {
  async 258801(ctx, P) {
    const tag = 's02play', n = 258801;
    const { cs: [a, b] } = await P.setup('two friends take the part', async () => {
      const r = await players(ctx, P, tag, STAGE.cell);
      await strong(ctx, P, r.cs, 4);
      await partyUp(ctx, r.cs[0], [[r.cs[1], `${tag}-b`]]);
      for (const c of r.cs) {
        await converse(ctx, c, MERYN.rec, [{ topic: MERYN.part, expectInfo: MERYN.partInfo }, { choice: MERYN.yes, expectInfo: MERYN.yesInfo }]);
        await closeAll(c).catch(() => {});
        if (!await stageWithin(c, Q, TAKEN, STEP)) throw new Error(`${c.name} has ${await num(c)} after taking the part`);
        if (!await until(ctx, async () => await countOf(c, MERYN.script) > 0, 10_000)) throw new Error(`${c.name} has no script of the play`);
      }
      return r;
    });
    const w = await P.setup('A is sent on the stage, B stands beside her', async () => {
      await snapTo(ctx, b, MERYN.at, { within: 150, what: 'beside Meryn, off the stage' });
      await Promise.all([a, b].map((c) => c.keyHold(W, 250).catch(() => {}))); // credit asks for a friend at the keyboard
      const s = { had: await num(b), k0: kept(ctx, b) };
      await onStage(ctx, a);
      return s;
    });
    // Both at once: A's lines are asked while B waits.
    const [mine, now] = await Promise.all([theirPlay(ctx, a), (async () => {
      await until(ctx, async () => await num(b) === MISSED, WATCH_MS, 1_000);
      return num(b);
    })()]);
    const wrong = judgeWaiting({ had: w.had, now, kept: kept(ctx, b) > w.k0 });
    ofPlayer(ctx, P, n, a, judgePlay(mine), `played, killed the assassin, ${PAID} and ${mine.gold} gold`);
    if (wrong && !wrong[0]) throw new Unjudged(wrong[1]);
    ofPlayer(ctx, P, n, b, wrong?.[1] ?? null, `stood by at ${now}, the own play still to come`);
    if (wrong) return;
    const after = await num(b);
    if (after !== TAKEN && after !== WAITED) { ofPlayer(ctx, P, n, b, `has ${after} by the end of A's play`, ''); return; }

    await P.setup('B leaves the party, goes out and comes back', async () => {
      await b.cmd('social:PartyLeave:');
      for (const c of [a, b]) await c.waitFor(partySizeExpr(0), STEP, `${c.name} is in no party`);
      await jump(ctx, b, MERYN.rec, OUT.cell, OUT.at, 'out of the bazaar');
      await b.waitFor(standingExpr(OUT.via), LONG, 'B sees the people of Godsreach');
      await ctx.sleep(5_000);
      await jump(ctx, b, OUT.via, STAGE.cell, MERYN.at, 'and back');
      await b.waitFor(standingExpr(MERYN.rec), LONG, 'B sees Meryn');
    });
    if (!await b.waitFor(standingExpr(DRAVIL), STEP, 'the assassin').then(() => true, () => false)) { ofPlayer(ctx, P, n, b, "the assassin who fell in A's play is dead for B too: she sends nobody on the stage any more", ''); return; }
    await onStage(ctx, b);
    const theirs = await theirPlay(ctx, b);
    ofPlayer(ctx, P, n, b, judgePlay(theirs), `the same play a second time, ${PAID} and ${theirs.gold} gold`);
  },
};

export default (ctx) => runParts(ctx, '2,-13', { id: 's2402', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2402_ONLY);
