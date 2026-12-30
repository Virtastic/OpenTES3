// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2492: DOES ANYBODY BEGIN A SECOND LINE OVER THEIR FIRST? (finding 2906, OT3-3825). One player strikes four peaceful people of Seyda Neen, one after the other, until they are dead.
//   290601 the page's own engine shouts as the fight starts and as they die, and the simulator's roll for the same moment comes a round trip later. WANTED: whoever is speaking is not begun anew.
// HOW: actors.lua writes "voice told for" for each rolled line that arrives: "begun" or "speaking already" (the engine was
//   asked the moment before). The proof is that at least one line was held.
// WHERE IT IS RED: nowhere: an engine without the mend writes no such line, and that is NOT JUDGED; so is a fight in which no two lines met (dice: iVoiceAttackOdds, iVoiceHitOdds).
//   What it adds to the Lua runner's test is that the case does come in a real fight, and how often.
// NOT SEEN HERE: whether a line sounds cut or doubled to the ear; a voice that stutters because the page is slow is another matter (one line, one start).
// SEAMS (logged): health, skill, bounty:6000 so that no arrest window opens.
// RETAIL DATA, real tables, managed peer, TEST_HOOKS. About 5 minutes, a guess. Unrun at commit time. Pinned by server/test/s2492plan.test.ts.
import { PEACEFUL, SCRIPT_CLASSES_RULES, SEYDA, deadOrGoneExpr, rowOf } from './_phase.mjs';
import { Unjudged, inTree, ofPlayer, players, runParts, strong, tablesEnv } from './_parts.mjs';
import { armMelee, focus, swingUntil } from './_realfight.mjs';
import { seam } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 18 * 60_000;
export const CLAIMS = { 290601: 'whoever is speaking does not begin a second line over the first' };
export const NEEDS = { 290601: ['openmw/files/data/scripts/mp/actors.lua', 'local held = data.about == nil and okS and speaking == true'] };
export const { ORDER, EXTRA } = inTree([290601], NEEDS);
export const LIMIT_MS = { 290601: 15 * 60_000 };
export const LOOKS = { 290601: [[], PEACEFUL.slice(0, 2), /world\.kill|variant|bounty/] };
export const LINE = /\[mp\] voice told for "([^"]+)": (begun|speaking already)/;

/** null = as wanted; throws when nothing can be said. */
export function judge(lines) {
  const said = lines.map((l) => LINE.exec(l)?.[2]).filter(Boolean), held = said.filter((x) => x !== 'begun').length;
  if (!said.length) throw new Unjudged('no line of the simulator reached the page, or an engine that does not write it');
  if (!held) throw new Unjudged(`${said.length} lines came, and none while its speaker was speaking`);
  return null;
}

export const PARTS = {
  async 290601(ctx, P) {
    const a = await P.setup('A with a sword in Seyda Neen', async () => {
      const { cs: [c] } = await players(ctx, P, 'voice', SEYDA, 1, { startCell: undefined });
      await strong(ctx, P, [c], 3);
      seam(ctx, c, 'bounty:6000');
      await c.cmd('bounty:6000');
      await focus(c);
      await armMelee(c);
      return c;
    });
    for (const who of PEACEFUL.slice(0, 4)) {
      if (!await rowOf(a, who)) { ctx.log(`   ${who} is not there`); continue; }
      const r = await swingUntil(ctx, a, () => rowOf(a, who), async () => await a.eval(deadOrGoneExpr(who)) === true, { budgetMs: 90_000, holdMs: 900 }).catch((e) => ({ swings: String(e?.message ?? e).split('\n')[0] }));
      ctx.log(`   ${who}: ${r.swings} swings`);
      await ctx.sleep(3_000);
    }
    const lines = a.logMatches(LINE);
    ctx.log(`   ${lines.map((l) => { const m = LINE.exec(l); return `${m[1]}: ${m[2]}`; }).join('; ') || 'no line'}`);
    ofPlayer(ctx, P, 290601, a, judge(lines), `${lines.length} lines came, those for somebody speaking were held`);
  },
};

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2492', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2492_ONLY);
