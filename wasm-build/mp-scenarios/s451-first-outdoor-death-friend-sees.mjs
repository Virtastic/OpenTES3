// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s451: THE FIRST DEATH IN THE WILDS, SEEN BY A FRIEND. Ticket OT3-439 ("first outdoor death
// seen by a friend"); OT3-294 (downed / hold-to-revive, revive ON per the playtest decision).
// s204 and s205 prove the downed rules with both players standing in Seyda Neen's town. The
// playtest moment is different: a new player is killed out in open country, away from the
// start, and the friend with them either gets to them or does not. Here both stand in the
// wilderness cell -2,-7 (two cells north of Seyda Neen, s122/s199's spot).
//
// What it proves:
//   1. In -2,-7 (exterior, not the start cell) B's blow takes A to zero: A is downed where they
//      fell (overlay on, no respawn), and B's downed mirror lists A (the marker a friend uses to
//      find the body) -- A is NOT teleported home.
//   2. B walks up, holds Activate for the full 5 s: A is up in the wilds, within 100 u of where
//      they fell, with the pack as it was (gold given before the fall is all still there).
//   3. After the 3 s protection A is downed again and nobody holds: the 30 s bleed-out runs, A
//      respawns at the configured respawn point in cell -2,-9 alive, B's marker clears, and the
//      server logged downed.end bleedout.
// What it does NOT prove: the friendship gate. [rules] reviveBy = "anyone" here (as s204) because
// a friendship needs a front-door handle, and this server has no gateway; the two players are
// strangers in the rules' eyes. The kill is B's hitp: blow in a duel (the downed path does not
// care what killed you), exactly as s204.
// RETAIL DATA + the managed sim peer. Unrun at commit time.
import assert from 'node:assert/strict';
import { DOWNED_RULES, SPACE, STEP, twoPlayers, downA, bToBody, downedOf, reviverState } from './_downed.mjs';
import { countOf, give, GOLD } from './_journey.mjs';

export const serverRules = `${DOWNED_RULES}respawnCellKey = "-2,-9"\nrespawnX = -12288.0\nrespawnY = -69632.0\nrespawnZ = 87.0\n`;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
// OT3-604 (sweep of ee5bc661, both tries): A was downed fine, then B's hold ended at once
// ("downed: our hold ended: knocked") while the peer logged "hit on peer: Generated:0x12 by kwama
// forager" every two seconds: B's avatar was being bitten and knocked down, and a knock ends a
// hold by design (nobody revives a friend while a forager chews on them). The spot is s138's,
// where the peer names a scrib and a kwama forager. So the pair goes to the first of these quiet
// wilderness spots where, for 8 s, no creature lands a blow on either player's avatar (the peer's
// own hit lines); the revive is still a revive in open country, not in town.
const SPOTS = [
  { x: -12500, y: -53100, z: 512, cell: '-2,-7' },
  { x: -10200, y: -50500, z: 900, cell: '-2,-7' },
  { x: -4500, y: -53500, z: 900, cell: '-1,-7' },
];
let WILD = SPOTS[0], WILD_CELL = SPOTS[0].cell;
// OT3-1602 (bada13b8): a MISS is a creature on the pair too. A kwama forager swung at A five times in
// the 8 s window, all misses (ok=false), so the spot read quiet; it then turned on B at the body and
// its hit knocked B's revive ('downed.revive_cancel ... clientCause knocked'). Every swing counts.
const creatureBites = (ctx) => (String(ctx.serverLogTail(1e9)).match(/hit on peer: Generated:0x[0-9a-f]+ by (?!Generated:)[^\n"]*? ok=(true|false)/g) || []).length;
const HOME = { x: -12288, y: -69632 };
const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));
const upExpr = '(function(){var d=JSON.parse(window.omw.state.downed||"{}");return d.on&&!d.self;})()';

export default async function run(ctx) {
  const p = await twoPlayers(ctx, 'wilda', 'wildb');
  const { a, b, idA } = p;
  await b.waitFor('window.omw.state.pvp === "true"', STEP, 'pvp on (the kill is a player blow)');

  // --- out into the wilds, both: the first quiet spot.
  let quiet = false;
  for (const spot of SPOTS) {
    WILD = spot; WILD_CELL = spot.cell;
    await a.cmd(`snapto:${WILD.x},${WILD.y},${WILD.z}`);
    await b.cmd(`snapto:${WILD.x + 250},${WILD.y},${WILD.z}`);
    for (const c of [a, b]) await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(WILD_CELL)}`, 60_000, `${c.name} stands in ${WILD_CELL}`);
    const bites0 = creatureBites(ctx);
    await ctx.sleep(8_000);
    const bites = creatureBites(ctx) - bites0;
    ctx.log(`  ${WILD_CELL} at ${WILD.x},${WILD.y}: ${bites} creature blow(s) on the pair in 8 s`);
    if (bites === 0) { quiet = true; break; }
  }
  assert.ok(quiet, 'no quiet wilderness spot: a creature bit the pair at every one (a knocked reviver cannot hold)');
  await give(ctx, a, GOLD, 7);
  const gold0 = await countOf(a, GOLD);
  await ctx.sleep(4_000);

  // --- 1. the fall, where it happens.
  await downA(ctx, p);
  const fell = await poseOf(a);
  assert.equal(String(await a.eval('window.omw.state.cell||""')), WILD_CELL, 'A was moved out of the wilds when they fell');
  ctx.log(`ok: A is downed in ${WILD_CELL} at ${Math.round(fell.x)},${Math.round(fell.y)}; B sees the marker`);

  // --- 2. B gets to them in time.
  await bToBody(ctx, p);
  const hold = b.keyHold(SPACE, 5_600);
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.self&&d.self.held);})()', 8_000, 'A sees "<B> is reviving you"')
    .catch(async (e) => { throw new Error(`${e.message}\n${await reviverState(b)}`); });
  await hold;
  await a.waitFor(upExpr, 8_000, 'A is up: no overlay');
  const up = await poseOf(a);
  assert.ok(Math.hypot(up.x - fell.x, up.y - fell.y) < 100, `A stood up ${Math.round(Math.hypot(up.x - fell.x, up.y - fell.y))} u from where they fell`);
  assert.equal(String(await a.eval('window.omw.state.cell||""')), WILD_CELL, 'A stood up outside the wilds');
  assert.equal(await countOf(a, GOLD), gold0, "A's pack changed across the fall and the revive");
  ctx.log('ok: revived in place with the pack intact');

  // --- 3. down again, nobody comes: the bleed-out and the usual respawn.
  await ctx.sleep(4_000); // past the 3 s protection window
  await downA(ctx, p);
  const t0 = Date.now();
  await a.waitFor(upExpr, 50_000, 'the overlay clears at the bleed-out');
  ctx.log(`bled out after ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  assert.ok(/downed\.end.*bleedout/.test(ctx.serverLogTail(1e9)), 'the server logged the bleed-out');
  await a.waitFor(`(function(){var q=JSON.parse(window.omw.state.pose||"null");return !!q&&Math.hypot(q.x-(${HOME.x}),q.y-(${HOME.y}))<256;})()`, 30_000, 'A respawned at the respawn point');
  await a.waitFor('Number(window.omw.state.hp||"0") > 0', 10_000, 'A is alive after the respawn');
  await b.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return (d.others||[]).length===0;})()', 20_000, "B's marker for A cleared");
  void downedOf;
  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log('PASS: a death in open country is a downed body the friend can reach and revive in place; left alone it bleeds out to the respawn point');
}
