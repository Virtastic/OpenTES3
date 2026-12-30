// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2377: THE DAYS I WAS NOT THERE (finding 748, OT3-2383), [rules] offlineDays = "own". A day of the game is a minute here. A logs out for AWAY_MS and comes back; B stays and shows the world's clock.
//   OFF ("world", the control, what players have): A's calendar has moved as far as B's, by three days or more. Otherwise the part is NOT JUDGED.
//   ON: A comes back with the whole days taken off that A was away (two at least), at the same hour as B, not earlier than A left; and then A's calendar goes on like B's.
// RED: the days have passed for A too; or A's hour is another than B's; or A's calendar stands still or goes back.
// Read from both pages' own clocks (gameTime.abs), which every script and every line of the game reads; and from the server's line time.away.
// THE SWITCH IS ON ot3-jan-items AND NOT YET HERE: until then the scenario is a SKIP, and red when it is named (S2377_ONLY=74801).
// NOT PLAYED: what hangs on the days (a mercenary's month, a rented bed, Corprus), a server that was killed, the switch off again (offlinedays748.test.ts).
// server/test/s2377plan.test.ts has the sums. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. SERVER CONFIG: [time] scale = 1440. About 12 minutes, a guess. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, srvEvents } from './_phase.mjs';
import { joinFresh, mirror } from './_journey.mjs';
import { Unjudged, inTree, players, runParts, tablesEnv } from './_parts.mjs';
import { control, rulesOff, turn } from './_switch.mjs';

export const DAYS = [['rules', 'offlineDays', '"world"', '"own"']];
export const SCALE = 1_440, AWAY_MS = 200_000;
export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n[time]\nscale = ${SCALE}\n${rulesOff(DAYS)}`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = { 74801: 'the whole days a character was logged out do not pass for them, and the hour is the same for everybody' };
export const NEEDS = { 74801: ['server/src/core/m7.ts', 'private settleAway('] };
export const { ORDER, EXTRA } = inTree([74801], NEEDS);
export const LIMIT_MS = { 74801: 18 * 60_000 };
export const timeoutMs = 20 * 60_000;

const START = "Seyda Neen, Arrille's Tradehouse";
/** Two pages asked one after the other, a moment of the wire and of the page's own rounding: hours of the game. */
export const SLACK_H = 3;
/** What A's absence cost, from both clocks (hours) before and after it: the days that did not pass for A, how far that is from whole days, and A's own hours. */
export function spared([a0, b0], [a1, b1]) {
  const own = a1 - a0, world = b1 - b0, days = Math.round((world - own) / 24);
  return { own, world, days, rest: Math.abs(world - own - 24 * days) };
}

async function clocks(a, b) {
  const [ta, tb] = await Promise.all([a, b].map((c) => mirror(c, 'gameTime')));
  if (!(ta.abs > 0 && tb.abs > 0)) throw new Unjudged(`a page shows no clock: ${JSON.stringify([ta, tb])}`);
  return [ta.abs, tb.abs];
}
/** A is away for AWAY_MS; the new page and what it cost. */
async function away(ctx, P, a, b, boot) {
  const before = await clocks(a, b);
  P.off(a);
  await a.close();
  await ctx.sleep(AWAY_MS);
  const back = await joinFresh(ctx, 's77-a', boot);
  P.on(back);
  await ctx.sleep(5_000);
  const cost = spared(before, await clocks(back, b));
  ctx.log(`   ${Math.round(cost.world)} hours for the world, ${Math.round(cost.own)} for A: ${cost.days} days did not pass for A (${cost.rest.toFixed(1)} h beside whole days)`);
  if (cost.world < 72) throw new Unjudged(`only ${Math.round(cost.world)} hours of the world went by`);
  return { back, cost };
}

export const PARTS = {
  async 74801(ctx, P) {
    let { cs: [a, b], boot } = await P.setup('two players', async () => { await turn(ctx, DAYS, false); return await players(ctx, P, 's77', START); });
    await control(P, 'the days pass for A too', async () => {
      const r = await away(ctx, P, a, b, boot);
      a = r.back;
      return (r.cost.days === 0 && r.cost.rest < SLACK_H) || `${r.cost.days} days did not pass`;
    });
    await P.setup('the switch on', async () => { await turn(ctx, DAYS, true, [a, b]); await ctx.sleep(10_000); });
    const said = srvEvents(ctx, 'time.away').length;
    const { back, cost } = await P.setup('A away and back', () => away(ctx, P, a, b, boot));
    const told = srvEvents(ctx, 'time.away').slice(said).filter((e) => e.player === back.name);
    ctx.log(`   the server: ${JSON.stringify(told)}`);
    assert.ok(cost.days >= 2, `${cost.days} days did not pass for A, of ${(cost.world / 24).toFixed(1)}`);
    if (cost.rest >= SLACK_H) P.fault(`A's hour is ${cost.rest.toFixed(1)} from the world's`);
    if (cost.own < -SLACK_H) P.fault(`A's calendar went back by ${Math.round(-cost.own)} hours`);
    if (told.length !== 1 || told[0].days !== cost.days) P.fault(`the server took off ${JSON.stringify(told.map((e) => e.days))} days, and the page shows ${cost.days}`);
    const from = await clocks(back, b);
    await ctx.sleep(45_000);
    const on = spared(from, await clocks(back, b));
    if (on.days !== 0 || on.rest >= SLACK_H || on.own < 6) P.fault(`since then ${on.own.toFixed(1)} hours went by for A and ${on.world.toFixed(1)} for the world`);
  },
};
export const LOOKS = { 74801: [[], [], /time\.|player\.(join|leave)/] };

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2377', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2377_ONLY);
