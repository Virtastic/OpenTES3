// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s456: THE BOAT TO SOLSTHEIM. Ticket OT3-439 ("Solstheim boat trip, Bloodmoon"). In Khuul
// S'virr's ship (Bloodmoon.esm, travel destination (-174024,136824,458)) is the only way to the
// island; at Fort Frostmoth Basks In The Sun takes you back to Khuul (-69201,142118,214) or on to
// Raven Rock. The crossing moves a player ~100 000 units in one step between cells that belong to
// another content file, and the Travel window takes the fare. (The ticket says "Khartag Point":
// that is the Morrowind.esm cell at -9,4 further down the coast; the Bloodmoon boat leaves from
// Khuul, -9,17, and lands at Fort Frostmoth, -22,16, as read from the ESM.) s181/s435 cover a
// silt strider on the mainland; nothing crossed the water.
//
// What it proves (two players, each by the Travel window's own handler, the quest bot):
//   1. A and B walk out of a Khuul shack with 300 gold each and talk to S'virr; the Travel window lists a
//      destination (service:Travel, row 1).
//   2. A takes the boat: A lands within 4000 u of the Fort Frostmoth dock, far (>50 000 u) from
//      Khuul; A's fare left A's pack; B (still in Khuul) paid nothing and did not move.
//   3. B takes the boat too and lands in the same place; each paid its own fare.
//   4. A and B see each other on the island (B's puppet of A within 3000 u of B), and are still
//      there 10 s later.
//   5. A sails back with Basks In The Sun (row naming Khuul): A is in Khuul again, B still on
//      the island, and A paid a second fare. No server rubber-band/kick lines, no Lua errors.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the shack's only load door (door:enter) lands at its DODT (-68892,141077,300), ~1100 u
//     from S'virr, with him loaded (talkTo snaps up the rest).
// NOT ?start=-9,17: Khuul has no cocmarkerheading/xmarkerheading, so the engine places a
// grid start at the cell centre (-69632,143360) and adjustPosition drops the player onto the
// LAND there, which is SEABED at z=-728 (Morrowind.esm VHGT). Both players drowned and the
// respawn plugin put them at the harness's [rules] respawn point, Seyda Neen -2,-9 (the
// 2026-11-16 sweep's "sees s'virr (cell -2,-9)" timeout). They start indoors and walk out.
//   - the first row of S'virr's Travel list is Fort Frostmoth (his only destination); Basks In
//     The Sun's list has a Khuul row the bot finds by that name ("khuul"), else row 1.
//   - fares are positive and paid out of the pack, as for a strider.
// SKIPS without Bloodmoon.esm. RETAIL DATA + sim peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, ROOT } from './_phase.mjs';
import { STEP, LONG, cellOf, dist, give, poseOf, countOf, GOLD, srvMatching } from './_journey.mjs';
import { closeAll, goodbye, openService, talkTo, travelTo } from './_dialogue.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;
const START = '-9,17', SHACK = "Khuul, Nelmyne Andules's Shack", SVIRR = "s'virr", BASKS = 'basks_in_the_sun';
const DOCK = { x: -174024, y: 136824, z: 458 }, KHUUL = { x: -69201, y: 142118, z: 214 };
const PURSE = 300;

async function sail(ctx, c, npc, dest) {
  await talkTo(ctx, c, npc, { side: 0 });
  await openService(c, 'Travel');
  await travelTo(c, dest);
  await goodbye(c).catch(() => {});
  await closeAll(c);
}

/** Out of the shack into Khuul by its one load door (door:enter, s117/s442). */
async function walkOut(ctx, c) {
  for (let i = 0; i < 3; i++) {
    await c.eval('window.omw.state.doorEnter = ""; 1');
    await c.cmd('door:enter');
    if (await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(START)}`, 40_000, 'out').then(() => true, () => false)) return;
    ctx.log(`  ${c.name}: door:enter try ${i + 1} did not reach ${START} (doorEnter="${await c.eval('String(window.omw.state.doorEnter||"")')}", cell="${await cellOf(c)}")`);
  }
  throw new Error(`${c.name}: could not walk out of ${SHACK} into Khuul (${START}); cell is "${await cellOf(c)}"`);
}

export default async function run(ctx) {
  if (!RETAIL || !existsSync(join(ROOT, 'play', 'mwdata', 'Bloodmoon.esm'))) { ctx.log('SKIP: Morrowind.esm + Bloodmoon.esm required in play/mwdata'); return; }
  if (!ctx.startSimPeer(START)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: SHACK };
  const a = await ctx.launchClient('boat-a', '', boot);
  const b = await ctx.launchClient('boat-b', '', boot);
  const noise0 = srvMatching(ctx, /rubber|kick|teleport.*refus/i).length;
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await walkOut(ctx, c);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(SVIRR)}]`, 180_000, `${c.name} sees ${SVIRR} in Khuul (cell "${await cellOf(c)}")`);
    await give(ctx, c, GOLD, PURSE);
  }
  await ctx.sleep(3_000); // the purse is on the server's record before anyone pays out of it
  const start = await poseOf(a), startCell = await cellOf(a);
  const gold0 = new Map([[a, await countOf(a, GOLD)], [b, await countOf(b, GOLD)]]);
  const onIsland = async (c) => { const p = await poseOf(c); return p && dist(p, DOCK) < 4000; };

  // --- 2. A sails.
  await sail(ctx, a, SVIRR, '1');
  await a.waitFor('String(window.omw.state.cell||"") !== ' + JSON.stringify(startCell), LONG, `A never left ${startCell} by boat`);
  await ctx.sleep(3_000);
  assert.ok(await onIsland(a), `A is ${Math.round(dist(await poseOf(a), DOCK))} u from the Fort Frostmoth dock (cell "${await cellOf(a)}")`);
  assert.ok(dist(await poseOf(a), start) > 50_000, 'A did not cross the water');
  const fareA = gold0.get(a) - await countOf(a, GOLD);
  assert.ok(fareA > 0, "A's fare did not leave A's pack");
  assert.equal(await countOf(b, GOLD), gold0.get(b), 'B paid for A\'s boat');
  assert.ok(dist(await poseOf(b), start) < 4000, 'B was moved by A\'s trip');
  ctx.log(`ok: A sailed for ${fareA} gold and landed ${Math.round(dist(await poseOf(a), DOCK))} u from the dock`);

  // --- 3. B sails.
  await sail(ctx, b, SVIRR, '1');
  await b.waitFor('String(window.omw.state.cell||"") !== ' + JSON.stringify(startCell), LONG, `B never left ${startCell} by boat`);
  await ctx.sleep(3_000);
  assert.ok(await onIsland(b), `B is ${Math.round(dist(await poseOf(b), DOCK))} u from the dock`);
  const fareB = gold0.get(b) - await countOf(b, GOLD);
  assert.ok(fareB > 0, "B's fare did not leave B's pack");
  assert.equal(await countOf(a, GOLD), gold0.get(a) - fareA, "B's trip changed A's gold");

  // --- 4. together on the island.
  const idA = String(await a.eval('window.omw.state.playerId'));
  const row = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idA)}]||{})`;
  await b.waitFor(`${row}.x !== undefined`, 120_000, 'B draws A on the island');
  const seen = JSON.parse(await b.eval(`JSON.stringify(${row})`));
  assert.ok(dist(seen, await poseOf(b)) < 3000, `B's puppet of A is ${Math.round(dist(seen, await poseOf(b)))} u from B`);
  await ctx.sleep(10_000);
  for (const c of [a, b]) assert.ok(await onIsland(c), `${c.name} was pulled back off the island`);

  // --- 5. A sails home.
  await ctx.sleep(11_000);
  await sail(ctx, a, BASKS, 'khuul').catch(async () => { await closeAll(a); await sail(ctx, a, BASKS, '1'); });
  await a.waitFor('String(window.omw.state.cell||"") !== ' + JSON.stringify(await cellOf(b)), LONG, 'A never left the island');
  await ctx.sleep(3_000);
  const home = await poseOf(a);
  assert.ok(dist(home, KHUUL) < 6000, `A is ${Math.round(dist(home, KHUUL))} u from Khuul after sailing back`);
  assert.ok(await onIsland(b), 'B was carried home by A\'s trip');
  assert.ok(await countOf(a, GOLD) < gold0.get(a) - fareA, 'the way back was free');
  const noise = srvMatching(ctx, /rubber|kick|teleport.*refus/i).slice(noise0);
  assert.deepEqual(noise.map((e) => e.event), [], `the server flagged a crossing: ${JSON.stringify(noise).slice(0, 500)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: two players crossed to Solstheim by the Khuul boat, each paying a fare, met on the island, and one sailed home');
}
