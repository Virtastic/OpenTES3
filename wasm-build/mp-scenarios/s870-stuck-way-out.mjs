// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s870 (OT3-647): /STUCK, THE PLAYER'S OWN WAY OUT. The console is off online and there are no
// saves, so a character wedged in geometry was lost until staff answered a report. The page's
// /stuck sends StuckRequest (player.lua page command `stuck`); the server (core/stuck.ts) refuses
// it in a fight, or holds the player still for [rules] stuckChannelSec and moves them, by the
// staff /send path, to a safe place they have stood; one use per [rules] stuckCooldownMin.
// test/stuck.test.ts proves the rules on a bot; this is the ticket's acceptance in real clients:
//   1. REFUSED IN A FIGHT. A strikes the Seyda Neen mudcrab (the hitn: relay hook: a real
//      CombatHit, so the server marks A as attacking) and asks at once: "You cannot use /stuck in
//      a fight". No channel starts and no cooldown is spent.
//   2. INSIDE A WALL. A is put inside Terurise Girvayne's house in Seyda Neen (the exterior
//      shell ex_nord_house_03, at its mesh origin, Morrowind.esm -2,-9) and must be unable to
//      walk out (walk: in four directions leaves A within WEDGE_R of where it was put).
//   3. THE WAY OUT. Out of the fight, A asks: the channel starts, A holds still, and the server
//      moves A (stuck.moved). A stands where that line says (the safe point; this world's respawn
//      point is set below, so there is always one: Arrille's Tradehouse, the inside of its front
//      door, a spot every character can stand), far from the wall.
//   4. PACK, JOURNAL AND PARTY INTACT. A's gold and its journal mirror are what they were before
//      the move, and A and B are still a party of two on both screens.
//   5. THE COOLDOWN. A second /stuck at once is refused with the time left ("it works again in").
//   6. NO CHEAT FLAG FOR THE MOVE. No refusal counter moves between the ask and the landing
//      (omwmp_refused_total, omwmp_cell_change_refused_total) and the server logs no refusal or
//      anomaly naming A in that window.
// LIMIT: the harness boots with [limits] harness (the test hooks' own teleports would trip the
// same-cell jump check), which also skips that check for the /stuck move. The move here crosses
// cells, so the same-cell check is not what judges it; test/stuck.test.ts covers a same-cell
// landing with the check ON (no same_cell_jump refusal).
// RETAIL DATA + an engine baked with TEST_HOOKS=1 from a tree with player.lua's `stuck` page
// command. WRITTEN WITHOUT A HARNESS RUN: the wedge spot (the house's mesh origin, lifted 40 u)
// is from the ESM, not from a look; if section 2 fails, the spot is what to fix, not /stuck.
import assert from 'node:assert/strict';
import { METRICS_RULES, metric, partyUp } from './_phase.mjs';
import { NL, cellOf, countOf, dist, give, poseOf, srv, srvMatching } from './_journey.mjs';

export const managedPeer = true; // the server's own sim peer holds Seyda Neen (the mudcrab, the bodies)
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const ARRILLE = { cell: "Seyda Neen, Arrille's Tradehouse", x: -242, y: -12, z: 218 }; // DODT of its front door
export const serverRules = `
[content]
enforce = "off"
[rules]
stuck = true
stuckChannelSec = 10
stuckCooldownMin = 15
respawnCellKey = "${ARRILLE.cell}"
respawnX = ${ARRILLE.x}.0
respawnY = ${ARRILLE.y}.0
respawnZ = ${ARRILLE.z}.0
${METRICS_RULES}`;

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const STEP = 30_000;
const WEDGE = { x: -11880, y: -70899, z: 377 }; // ex_nord_house_03 origin (337) + 40
const WEDGE_R = 300; // a walk that ends further than this from the wedge left the house
const MARK_GOLD = 3; // give: grants one at a time
const IN_FIGHT = /^You cannot use \/stuck in a fight/;
const STARTED = /^Hold still for /;
const COOLDOWN = /^You used \/stuck recently: it works again in /;

const serverLines = async (c) => (JSON.parse(String(await c.eval("window.omw.state.chatLog||'[]'"))) || [])
  .filter((l) => l && l.channel === 'server').map((l) => String(l.text));
/** Sends /stuck (the page command the chat line and the Stuck? button send) and returns the
 *  first server line matching one of `res` that arrives after it. */
async function ask(ctx, c, res, timeoutMs = 15_000) {
  const before = (await serverLines(c)).length;
  await c.cmd('stuck');
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    const fresh = (await serverLines(c)).slice(before);
    const hit = fresh.find((t) => res.some((re) => re.test(t)));
    if (hit) return hit;
    await ctx.sleep(500);
  }
  return `(no answer; server lines since: ${JSON.stringify((await serverLines(c)).slice(before))})`;
}
const flags = async (ctx) => ({
  refused: (await metric(ctx, 'omwmp_refused_total')) ?? 0,
  cellChange: (await metric(ctx, 'omwmp_cell_change_refused_total')) ?? 0,
});

export default async function run(ctx) {
  const [a, b] = await Promise.all([ctx.launchClient('s870a', '', BOOT), ctx.launchClient('s870b', '', BOOT)]);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.state === "Joined"', 300_000, `${c.name} joined`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: the peer holds Seyda Neen`);
  }
  await partyUp(ctx, a, [[b, 's870b']]);
  await give(ctx, a, 'gold_001', MARK_GOLD);
  await ctx.sleep(3_000); // the inventory declaration reaches the server (it lags the pack by up to 2 s)
  const gold0 = await countOf(a, 'gold_001');
  const journal0 = String(await a.eval("window.omw.state.journalEngine||'{}'"));
  ctx.log(`A: party of 2, gold ${gold0}, journal ${journal0.length} chars`);

  // 1. Refused in a fight.
  let said = '';
  for (let i = 0; i < 3 && !IN_FIGHT.test(said); i++) {
    await a.cmd('hitn:mudcrab:1');
    await ctx.sleep(1_000);
    said = await ask(ctx, a, [IN_FIGHT, STARTED]);
    ctx.log(`in a fight, try ${i + 1}: ${said}`);
    if (STARTED.test(said)) { await a.walk(1, 0, 1_500, 100, 2); await ctx.sleep(2_000); } // walk to cancel the channel at no cost
  }
  assert.match(said, IN_FIGHT, `/stuck right after A struck the mudcrab was not refused as a fight: ${said}`);

  // 2. Inside a wall.
  await a.cmd(`snapto:${WEDGE.x},${WEDGE.y},${WEDGE.z}`);
  await a.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${WEDGE.x}),p.y-(${WEDGE.y}))<80;})()`, STEP, 'A stands at the wedge spot (snap landed)');
  await ctx.sleep(3_000);
  const put = await poseOf(a);
  let far = 0;
  for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
    // strict (OT3-1026): each heading is the test, so a body nearby must not turn the walk aside.
    await a.walk(dx, dy, 2_500, 400, 1, { strict: true }).catch(() => null); // throws when blocked: that is the point
    far = Math.max(far, Math.hypot((await poseOf(a)).x - WEDGE.x, (await poseOf(a)).y - WEDGE.y));
  }
  const wedged = await poseOf(a);
  ctx.log(`wedge: put at ${JSON.stringify(put)}, furthest walk ${Math.round(far)} u, now ${JSON.stringify(wedged)}`);
  assert.ok(far < WEDGE_R, `A walked ${Math.round(far)} u from the wedge spot: the spot is not inside the house (fix WEDGE, not /stuck)`);

  // 3. The way out. Out of the fight first: refusals cost nothing, so ask until the channel starts.
  const flags0 = await flags(ctx);
  const moves0 = srv(ctx, 'stuck.moved').length;
  const logAt = String(ctx.serverLogTail(1e9)).split(NL).length;
  const until = Date.now() + 90_000;
  said = '';
  while (!STARTED.test(said) && Date.now() < until) {
    said = await ask(ctx, a, [STARTED, IN_FIGHT, /^You cannot use \/stuck/, /^No safe place/]);
    if (!STARTED.test(said)) { ctx.log(`waiting out the fight: ${said}`); await ctx.sleep(4_000); }
  }
  assert.match(said, STARTED, `/stuck never started a channel: ${said}`);
  const from = await poseOf(a);
  const moveDeadline = Date.now() + 45_000;
  while (srv(ctx, 'stuck.moved').length <= moves0 && Date.now() < moveDeadline) await ctx.sleep(1_000);
  const moved = srv(ctx, 'stuck.moved').slice(moves0).find((e) => String(e.player ?? '').includes('s870a'));
  assert.ok(moved, `the server never moved A (no stuck.moved); A's server lines: ${JSON.stringify((await serverLines(a)).slice(-4))}`);
  ctx.log(`stuck.moved: via ${moved.via}, ${JSON.stringify(moved.from)} -> ${JSON.stringify(moved.to)}`);
  const to = moved.to;
  const there = to.cellKey.toLowerCase();
  await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(there)}`, 60_000, `A arrives in ${to.cellKey}`);
  await ctx.sleep(4_000); // settle on the floor
  const landed = await poseOf(a);
  ctx.log(`A landed in "${await cellOf(a)}" at ${JSON.stringify(landed)}`);
  assert.ok(Math.hypot(landed.x - to.x, landed.y - to.y) < 150, `A is ${Math.round(Math.hypot(landed.x - to.x, landed.y - to.y))} u from the safe point ${JSON.stringify(to)}`);
  assert.ok(to.cellKey.toLowerCase() !== '-2,-9' || dist(from, to) > 256, 'the safe point is the wall A was stuck in');

  // 6. No cheat flag for the move (read before anything else can move a counter).
  const flags1 = await flags(ctx);
  const span = String(ctx.serverLogTail(1e9)).split(NL).slice(logAt).join(NL);
  const bad = span.split(NL).filter((l) => /"event":"[^"]*(refus|anomal|cell_jump|quarantin)[^"]*"/.test(l) && l.includes('s870a') && !l.includes('stuck.refused'));
  ctx.log(`counters ${JSON.stringify(flags0)} -> ${JSON.stringify(flags1)}`);
  assert.equal(flags1.refused, flags0.refused, `a refusal was counted while /stuck moved A: ${JSON.stringify(flags0)} -> ${JSON.stringify(flags1)}`);
  assert.equal(flags1.cellChange, flags0.cellChange, 'the server refused a cell change during the /stuck move');
  assert.deepEqual(bad.slice(0, 5), [], 'the server logged a refusal or anomaly for A during the /stuck move');

  // 4. Pack, journal, party.
  const gold1 = await countOf(a, 'gold_001');
  assert.equal(gold1, gold0, `A's gold changed across the move: ${gold0} -> ${gold1}`);
  assert.equal(String(await a.eval("window.omw.state.journalEngine||'{}'")), journal0, "A's journal changed across the move");
  for (const c of [a, b]) {
    await c.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2`, STEP, `${c.name} is still in a party of two`);
  }

  // 5. The cooldown.
  said = await ask(ctx, a, [COOLDOWN, STARTED, /^You cannot use \/stuck/]);
  ctx.log(`second /stuck: ${said}`);
  assert.match(said, COOLDOWN, `a second /stuck at once was not refused by the cooldown: ${said}`);
  assert.ok(/\d/.test(said), `the cooldown answer does not say how long is left: ${said}`);
  ctx.log('PASS: refused in a fight; out of the wall to the safe point with pack, journal and party; cooldown; no cheat flag');
}
