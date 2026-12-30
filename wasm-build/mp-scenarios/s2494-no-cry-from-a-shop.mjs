// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2494: TARHIEL IS HEARD WHERE HE FALLS AND NOWHERE ELSE (finding 2907, OT3-3827). One player.
//   290701 in Ra'virr's shop in Balmora with a journal of his that was made anew (give:, as the network makes one for a trader's goods or a chest). WANTED: its script stands still: no cry, and nobody
//          takes the platform from under him in the other town. Read from the server's record of the journal's variables: fellonce stays 0 (it is -1 or more once it cried).
//   290702 the control: the same player walks up to the journal outside Seyda Neen: he falls and dies, as ever.
// WHERE IT IS RED: 290701 on every engine without the mend, the live one too (by reading). It waits for the mend and is played before that only by name.
// NOT JUDGED: the journal is not in the pack, or the record never names it. For 290702: he is dead already when we come.
// NOT SEEN HERE: a journal in the trader's own goods (the same rule, server/test/cryfaraway2907.test.ts); the sound itself.
// SEAMS (logged): give:, snapto.
// RETAIL DATA, real tables, managed peer, TEST_HOOKS. About 4 minutes, a guess. Unrun at commit time. Pinned by server/test/s2494plan.test.ts.
import { SCRIPT_CLASSES_RULES, SEYDA, deadExpr, rowOf, srvEvents } from './_phase.mjs';
import { STEP, give } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { Unjudged, inTree, ofPlayer, players, recordOf, runParts, strong, tablesEnv } from './_parts.mjs';
import { seam } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 22 * 60_000;
export const CLAIMS = { 290701: 'his journal in a pack or a shop makes no cry and does not let him fall', 290702: 'he still falls and dies for whoever comes to the place' };
export const NEEDS = { 290701: ['openmw/apps/openmw/engine.cpp', 'if (MWMP::isAwayFromItsPlace(script.first, script.second))'] };
export const { ORDER, EXTRA } = inTree([290701, 290702], NEEDS);
export const LIMIT_MS = { 290701: 9 * 60_000, 290702: 9 * 60_000 };
export const HIM = 'agronian guy', JOURNAL = 'bk_falljournal_unique', SHOP = "Balmora, Ra'Virr: Trader";
export const NEAR = { x: -16500, y: -58557, z: 900 }; // west of x -16384: he falls in -3,-8, and the page lists the people of the player's own cell only
export const LOOKS = { 290701: [[], ["ra'virr"], /agronian|falljournal/], 290702: [[], [HIM], /agronian|enabled_by_server/] };
const falls = (ctx) => srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === HIM).length;

/** null = as wanted; a text = what is wrong. `vars`: the journal's variables in the record. */
export function judge(vars, fell) {
  const f = vars?.fellonce;
  if (f === undefined) throw new Unjudged('the record does not name the journal');
  if (f !== 0) return `the journal in the pack began its script (fellonce ${f}): the cry was heard here`;
  return fell > 0 ? `he fell and died outside Seyda Neen, ${fell} times, with nobody there` : null;
}

export const PARTS = {
  async 290701(ctx, P) {
    const before = falls(ctx);
    const a = await P.setup("A in Ra'virr's shop with a journal", async () => {
      const { cs: [c] } = await players(ctx, P, 'cry', SHOP, 1);
      seam(ctx, c, `give:${JOURNAL}`);
      await give(ctx, c, JOURNAL);
      return c;
    });
    await ctx.sleep(20_000); // the cries come at two and at four seconds; the record is told every five
    const doc = await recordOf(ctx, a.name, (d) => d.itemVars?.[JOURNAL]?.fellonce !== undefined);
    ctx.log(`   the journal's variables: ${JSON.stringify(doc?.itemVars?.[JOURNAL])}`);
    ofPlayer(ctx, P, 290701, a, judge(doc?.itemVars?.[JOURNAL], falls(ctx) - before), 'the journal in the pack kept still');
  },
  async 290702(ctx, P) {
    const a = await P.setup('A comes to the journal outside Seyda Neen', async () => {
      const { cs: [c] } = await players(ctx, P, 'fall', SEYDA, 1, { startCell: undefined });
      await strong(ctx, P, [c], 2);
      if (falls(ctx) > 0) throw new Unjudged('he has fallen in this world already');
      await snapTo(ctx, c, NEAR, { what: "Tarhiel's journal", within: 900 });
      return c;
    });
    const fell = await a.waitFor(deadExpr(HIM), 2 * STEP, 'he fell').then(() => true, () => false);
    ofPlayer(ctx, P, 290702, a, fell ? null : `he did not fall within a minute: ${JSON.stringify(await rowOf(a, HIM))}`, 'he fell and died');
  },
};

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2494', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2494_ONLY);
