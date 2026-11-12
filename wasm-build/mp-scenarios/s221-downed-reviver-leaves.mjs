// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s221 (OT3-294): THE REVIVER LEAVES MID-HOLD. [rules] downed = true.
//   A is downed by B; B holds Activate on the body and disconnects 2 s into the hold. The server
//   cancels the hold (downed.revive_cancel reason reviver_left), A's client sees the hold end
//   and the bleed run again, with the held seconds not bled. C, a third player in the cell,
//   then walks up and holds the full 5 s: A stands up. Going down was ONE death event: the
//   server logs player.death for A once per down, not every 5 s (the client's resend).
// Written without a run (no client bake in the authoring session).
import assert from 'node:assert/strict';
import { DOWNED_RULES, BOOT, SPACE, STEP, twoPlayers, downA, bToBody, downedOf, reviverState } from './_downed.mjs';

export const serverRules = DOWNED_RULES;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;

const deathsOf = (ctx, id) => (ctx.serverLogTail(1e9).match(new RegExp(`"event":"player\\.death","id":${id}[,}]`, 'g')) || []).length;
const heldOnA = '(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.self&&d.self.held);})()';

export default async function run(ctx) {
  const p = await twoPlayers(ctx, 'leavea', 'leaveb');
  const { a, b, idA } = p;
  const c = await ctx.launchClient('leavec', '', BOOT);
  await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'C: the peer reports the bars (driving)');
  await c.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(String(${idA}))`, STEP, 'C puppets A');
  await b.waitFor('window.omw.state.pvp === "true"', STEP, 'pvp on (the kill is a player blow)');

  const deaths0 = deathsOf(ctx, idA);
  await downA(ctx, p);
  // C stands well away for now (not in reach of the body) but in the cell: A is not alone.
  const pa = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  await c.cmd(`snapto:${Math.round(pa.x - 600)},${Math.round(pa.y)},${Math.round(pa.z + 8)}`);

  // ---- B starts the hold and drops out 2 s in --------------------------------------------
  await bToBody(ctx, p);
  const hold = b.keyHold(SPACE, 5_600).catch(() => {}); // B's page goes away under the hold
  await a.waitFor(heldOnA, 5_000, 'A sees "<B> is reviving you"')
    .catch(async (e) => { throw new Error(`${e.message}\n${await reviverState(b)}`); });
  await ctx.sleep(2_000);
  const before = (await downedOf(a)).self.bleedMs;
  b.close(); // abrupt disconnect mid-hold
  await hold;
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.self&&!d.self.held&&!d.self.paused);})()', 15_000, 'the hold ended on A and the bleed runs again');
  assert.ok(/downed\.revive_cancel[^\n]*"reason":"reviver_left"/.test(ctx.serverLogTail(1e9)), 'the server cancelled the hold as reviver_left');
  assert.ok(!/downed\.revived/.test(ctx.serverLogTail(1e9)), 'the abandoned hold did not complete');
  const after = (await downedOf(a)).self;
  ctx.log(`A's bleed at B's drop ${before} ms, after the cancel ${after.bleedMs} ms`);
  assert.ok(after.bleedMs > before - 6_000, `the held seconds were not bled (${before} -> ${after.bleedMs})`);
  assert.equal(await a.eval('document.getElementById("omw-downed").classList.contains("on")'), true, 'A stays down');

  // ---- C revives A ---------------------------------------------------------------------
  await bToBody(ctx, { a, b: c, idA });
  await c.keyHold(SPACE, 5_600);
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return d.on&&!d.self;})()', 8_000, 'A is up: C revived them');
  assert.ok(/downed\.revived[^\n]*"method":"hold"/.test(ctx.serverLogTail(1e9)), 'the server logged the hold revive');
  await a.waitFor('Number(window.omw.state.hp||"0") > 0', 8_000, 'A alive');

  // ---- one death event per down --------------------------------------------------------
  const deaths = deathsOf(ctx, idA) - deaths0;
  ctx.log(`player.death lines for A during the down: ${deaths}`);
  assert.equal(deaths, 1, 'going down was one player.death, not one per 5 s resend');
  for (const x of [a, c]) assert.equal(x.luaErrors().length, 0, 'Lua errors:\n' + x.luaErrors().join('\n'));
}
