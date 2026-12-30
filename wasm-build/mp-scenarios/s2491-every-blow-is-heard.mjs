// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2491: EVERY BLOW OF OURS THAT LANDS IS HEARD AND BLEEDS, ONCE, THE LAST ONE TOO (finding 2905, OT3-3824). One player with a sword.
//   290501 a bandit of the cave Sanabi, an ordinary page.
//   290502 the same with another bandit there, the page slowed to a quarter (a slow laptop): the simulator's answer comes long after the swing.
//   290503 somebody peaceful of Arrille's shop, where no guard stands: the first blow of a player without a party makes a copy of their own, which dies without a bar report.
// HOW: puppet.lua writes one line for each wound it plays ("wound on"): whether they were dying, whether it had a place for the blood, whether the sound runs. WANTED: at least one wound before the
//   last (the bandits; one sword blow may kill the peaceful one), each with a place and heard, and exactly one while dying.
// WHERE IT IS RED: every engine without the mend, the live one too: no line at all there; 290501 to 290503 are played only by name until the mend is in the tree.
// NOT JUDGED: they did not die by our hand in time; no wound at all before the death. A page on which no wound at all is heard has no sound: said, and the sound is not judged.
// SEAMS (logged): health, skill 100, orders to the enemy (health 60, 30 for 290502, their skills 0), the way into the cave (PositionCell, once the health is up: at 35 the bandits kill in six seconds); Emulation.setCPUThrottlingRate.
// NOT SEEN HERE: whether it looks right; a friend's blow (s1580, s2228).
// RETAIL DATA, real tables, managed peer, TEST_HOOKS. About 6 minutes, a guess. Unrun at commit time. Pinned by server/test/s2491plan.test.ts.
import { SCRIPT_CLASSES_RULES, SEYDA, deadOrGoneExpr, rowOf } from './_phase.mjs';
import { Unjudged, inTree, ofPlayer, players, runParts, strong, tablesEnv } from './_parts.mjs';
import { goTo, room } from './_mq.mjs';
import { armMelee, focus, swingUntil } from './_realfight.mjs';
import { seam } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 32 * 60_000;
export const CLAIMS = {
  290501: 'every blow that lands on a bandit is heard and bleeds, once, the killing one too',
  290502: '... on a page four times as slow',
  290503: '... on somebody peaceful, who is a copy of the striker\'s own',
};
const MEND = ['openmw/files/data/scripts/mp/puppet.lua', 'function friend.wound(data, resync)'];
export const NEEDS = { 290501: MEND, 290502: MEND, 290503: MEND };
export const { ORDER, EXTRA } = inTree([290501, 290502, 290503], NEEDS);
export const LIMIT_MS = { 290501: 10 * 60_000, 290502: 11 * 60_000, 290503: 10 * 60_000 };
export const WHO = { 290501: 'dredyni salvani', 290502: 'golar omoran', 290503: 'raflod the braggart' };
export const CAVE = 'Sanabi', SHOP = "Seyda Neen, Arrille's Tradehouse", SLOW = 4, ORDER_SCRIPT = 'matchmakefons';
export const ORDERS = ['SetHealth 60', 'SetAgility 0', 'SetLongBlade 0', 'SetShortBlade 0', 'SetAxe 0', 'SetBluntWeapon 0', 'SetSpear 0', 'SetHandToHand 0'];
export const SLOW_HEALTH = 'SetHealth 30'; // on the slowed page our breath is gone after some 11 wounds of 4 each (26 December, three runs)
export const LOOKS = Object.fromEntries(Object.entries(WHO).map(([n, w]) => [n, [[], [w], /world\.kill|variant|script_order/]]));

export const LINE = /\[mp\] wound on "([^"]+)" (\S+) dying=(\w+) ours=(\w+) point=(\w+) ring=(\d)/;
export const woundsOf = (lines, who) => lines.map((l) => LINE.exec(l)).filter((m) => m?.[1] === who)
  .map((m) => ({ dying: m[3] === 'true', ours: m[4] === 'true', point: m[5] === 'true', ring: m[6] === '1' }));
/** null = as wanted; a text = what is wrong; throws when nothing can be said. */
export function judge(wounds, died, atOnce = false) {
  const before = wounds.filter((w) => !w.dying), last = wounds.length - before.length;
  if (!died) throw new Unjudged('they did not die by our hand in time');
  if (!before.length && !atOnce) throw new Unjudged(`no wound before the death (${last} at it)`);
  if (last !== 1) return `the killing blow was played ${last} times, after ${before.length} wounds`;
  const bare = wounds.filter((w) => !w.point).length, quiet = wounds.filter((w) => !w.ring).length;
  if (bare) return `${bare} of ${wounds.length} wounds had no place for the blood`;
  return quiet && quiet < wounds.length ? `${quiet} of ${wounds.length} wounds were not heard` : null;
}

const BESIDE = { x: 1584, y: -1956, z: 312 }; // a point of the cave's own paths, some 200 units from both bandits (s2228)

async function kill(ctx, P, n, cell) {
  const who = WHO[n];
  const a = await P.setup(`A with a sword beside ${who}`, async () => {
    const { cs: [c] } = await players(ctx, P, `blow${n % 10}`, cell === CAVE ? SEYDA : cell, 1, cell === CAVE ? { startCell: undefined } : {});
    await strong(ctx, P, [c], 3);
    if (cell === CAVE) await goTo(ctx, c, room(CAVE, BESIDE), 'the way there is not played');
    await c.waitFor(`!!(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(who)}]||{}).puppet`, 60_000, `${who} is there`);
    if (cell === CAVE) {
      seam(ctx, c, `orders to ${who}: ${(n === 290502 ? [SLOW_HEALTH, ...ORDERS.slice(1)] : ORDERS).join(', ')}`);
      for (const line of n === 290502 ? [SLOW_HEALTH, ...ORDERS.slice(1)] : ORDERS) { await c.cmd(`mwscriptas:${ORDER_SCRIPT}:${who}:${line}`); await ctx.sleep(250); }
    }
    await focus(c);
    await armMelee(c);
    await ctx.sleep(3_000);
    c.before = c.logMatches(LINE).length; // the bar that fell with SetHealth is no blow of ours
    if (n === 290502) { seam(ctx, c, `the page ${SLOW} times as slow`); await c.cdp('Emulation.setCPUThrottlingRate', { rate: SLOW }); }
    return c;
  });
  const died = await P.setup('the fight', async () => {
    const r = await swingUntil(ctx, a, () => rowOf(a, who), async () => await a.eval(deadOrGoneExpr(who)) === true, { budgetMs: n === 290502 ? 240_000 : 150_000, holdMs: 900 });
    await ctx.sleep(3_000); // the last report, and a page that is slow to write its line
    ctx.log(`   ${r.swings} swings at ${who}`);
    return await a.eval(deadOrGoneExpr(who)) === true;
  });
  const w = woundsOf(a.logMatches(LINE).slice(a.before), who);
  ctx.log(`   ${w.length} wounds: ${w.map((x) => `${x.dying ? 'dying' : 'wound'}${x.ours ? '' : ' late'}${x.point ? '' : ' no place'}${x.ring ? '' : ' silent'}`).join(', ')}`);
  if (w.length && !w.some((x) => x.ring)) ctx.log('   NO SOUND AT ALL on this page: the sound is not judged');
  ofPlayer(ctx, P, n, a, judge(w, died, cell === SHOP), `${w.length} wounds, the killing one once`);
}

export const PARTS = {
  290501: (ctx, P) => kill(ctx, P, 290501, CAVE),
  290502: (ctx, P) => kill(ctx, P, 290502, CAVE),
  290503: (ctx, P) => kill(ctx, P, 290503, SHOP),
};

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2491', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2491_ONLY);
