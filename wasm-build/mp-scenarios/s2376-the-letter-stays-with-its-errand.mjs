// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2376: WHAT THE GAME ONLY HANDS OUT STAYS WITH WHOEVER'S ERRAND IT IS (finding 791, OT3-2360), [economy] bindHandedOut = true. B has the notes of Sharn gra-Muzgob from her own mouth
// (A1_4_MuzgobInformant 15 -> 20; there is one of them in the whole game, and Caius asks for them). A, a friend, has nothing to do with it.
//   OFF (the control, what players have): B gives A the notes in a trade, and they are gone. When that is refused, the part is NOT JUDGED.
//   ON, with the notes already given away: A cannot lay them down; A gives them back to B in a trade, for they are B's. From then on B can neither lay them down nor trade them away again,
//   and Caius takes them by his own line ("orders") and writes 25.
// RED: they leave B once more; or A cannot give them back; or Caius does not get them.
// HOOKED (logged as SEAM): the stage before her line (her errand is s1100's), the Blades, the trips, A's one gold. The laying down is the player's own drop, the trade the Social panel's own requests.
// THE SWITCH IS ON ot3-jan-items AND NOT YET HERE: until then the scenario is a SKIP, and red when it is named (S2376_ONLY=79101).
// NOT PLAYED: a merchant, one's own chest, one laid down before the switch, the other 64 things (bindhandedout.test.ts).
// Pinned to the retail files by server/test/s2376plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 7 minutes, a guess from s1100. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, srvEvents } from './_phase.mjs';
import { STEP, countOf, countUntil, give, mirror, trade } from './_journey.mjs';
import { seamRank } from './_contract.mjs';
import { CAIUS, CAIUS_HOUSE, goTo } from './_mq.mjs';
import { converse, reaches, stageByHook } from './_trib.mjs';
import { Unjudged, first, inTree, players, runParts, tablesEnv, until } from './_parts.mjs';
import { control, rulesOff, turn } from './_switch.mjs';
import { SHARN } from './s2362-you-still-have-to-talk-to-her.mjs';

export const BOUND = [['economy', 'bindHandedOut', 'false', 'true']];
export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n${rulesOff(BOUND)}`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = { 79101: "the one letter of an errand cannot be laid down or given away, and one given away before finds its way back" };
export const NEEDS = { 79101: ['server/src/core/binding.ts', 'private comesHome('] };
export const { ORDER, EXTRA } = inTree([79101], NEEDS);
export const LIMIT_MS = { 79101: 13 * 60_000 };
export const timeoutMs = 15 * 60_000;

export const NOTES = SHARN.gives, COIN = 'gold_001';
export const HAND_IN = { topic: 'orders', info: '2581185871472231536', stage: 25 }; // s1100

/** `c` lets the notes fall: do they stay in the pack? */
async function keepsThem(ctx, c) {
  const n = srvEvents(ctx, 'world.bound_drop_refused').length;
  await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `${c.name}: the server has the pack`);
  await c.cmd(`drop:${NOTES}`);
  const refused = await until(ctx, () => srvEvents(ctx, 'world.bound_drop_refused').length > n, 15_000) === true;
  const kept = await countUntil(ctx, c, NOTES, (k) => k === 1, 15_000) === 1;
  if (kept && !refused) throw new Unjudged(`${c.name} still has the notes, and the server refused nothing: they were not laid down at all`);
  return kept;
}
/** How often `c` was told that something cannot be traded. A refused offer leaves the trade open: the reason (bound:<id>) is in the notice only, not in the trade mirror. */
const toldBound = async (c) => JSON.parse(await c.eval('window.omw.state.chatLog||"[]"') || '[]').filter((l) => l.channel === 'server' && /cannot be traded/i.test(l.text)).length;
/** `from` offers `to` the notes; do they lie on the table? The trade is ended again. */
async function onTheTable(ctx, from, to) {
  const told = await toldBound(from);
  try { await trade(ctx, from, to, from.name, to.name, [{ id: NOTES, n: 1 }], [], { offerMs: 12_000 }); return 'given'; } catch (e) {
    const why = first(e);
    if ((await mirror(from, 'trade')).phase === 'open') await from.cmd('social:TradeCancel:');
    if (await toldBound(from) <= told && !/bound:/.test(why)) throw new Unjudged(`the trade failed, and not because they are bound: ${why}`);
    ctx.log(`   ${from.name} cannot offer them: ${why}`);
    return 'refused';
  }
}

export const PARTS = {
  async 79101(ctx, P) {
    const S = SHARN;
    const [a, b] = await P.setup('B has the notes from her', async () => {
      await turn(ctx, BOUND, false);
      const { cs } = await players(ctx, P, 's76', S.cell);
      await seamRank(ctx, cs[1], 'blades', 0, 'Caius takes B on in s1100');
      await stageByHook(ctx, cs[1], S.quest, S.open, 'her errand is played in s1100');
      await converse(ctx, cs[1], S.who, [{ topic: S.topic, expectInfo: S.info }]);
      await reaches(cs[1], S.quest, S.done, `her "${S.topic}"`);
      if (await countUntil(ctx, cs[1], NOTES, (n) => n === 1, STEP) !== 1) throw new Error('B did not get the notes');
      await give(ctx, cs[0], COIN);
      await ctx.sleep(6_000); // the server has both packs
      return cs;
    });
    await control(P, 'B gives them away', async () => {
      await trade(ctx, b, a, b.name, a.name, [{ id: NOTES, n: 1 }], [{ id: COIN, n: 1 }]);
      return (await countUntil(ctx, a, NOTES, (n) => n === 1, STEP)) === 1 && (await countOf(b, NOTES)) === 0 || 'the trade went through, and A does not have them';
    });
    await P.setup('the switch on', async () => { await turn(ctx, BOUND, true, [a, b]); await ctx.sleep(8_000); });
    if (await countOf(a, NOTES) !== 1) throw new Unjudged('A does not have the notes after the restart');
    if (!(await keepsThem(ctx, a))) P.fault('A could lay down the notes B needs');
    if (await countOf(a, NOTES) !== 1) throw new Unjudged('A does not have the notes any more');
    await ctx.sleep(11_000); // the pause between two asks for a trade
    if (await onTheTable(ctx, a, b) !== 'given') assert.fail('A has the notes of B, whose errand is open, and cannot give them back');
    assert.equal(await countUntil(ctx, b, NOTES, (n) => n === 1, STEP), 1, 'A gave them back, and B does not have them');
    if (!(await keepsThem(ctx, b))) P.fault("B could lay down B's only notes");
    await ctx.sleep(11_000);
    if (await countOf(b, NOTES) === 1 && await onTheTable(ctx, b, a) === 'given') P.fault("B could give B's only notes away");
    if (await countOf(b, NOTES) !== 1) return P.fault('B has no notes to bring');
    await P.setup('B before Caius, who asks for them', async () => {
      await goTo(ctx, b, CAIUS_HOUSE, 'the walk across Balmora is not played', { via: S.via });
      await converse(ctx, b, CAIUS, [{ topic: HAND_IN.topic, expectInfo: HAND_IN.info }]);
    });
    await reaches(b, S.quest, HAND_IN.stage, 'Caius has the notes');
    if (await countUntil(ctx, b, NOTES, (n) => n === 0, STEP) !== 0) P.fault('Caius took the report and the notes are still in the pack');
  },
};
export const LOOKS = { 79101: [[SHARN.quest], [SHARN.who], /bound|trade\.|quest\.dropped/i] };

export default (ctx) => runParts(ctx, '-3,-2', { id: 's2376', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2376_ONLY);
