// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s312 (OT3-294 resume): A DROP WHILE DOWNED DOES NOT COST THE REVIVE. [rules] downed = true.
//   B downs A. A's transport drops (the `netdrop` test hook: a wifi blip, the page stays) and
//   the client's own redial resumes on the parked token as a NEW player id. The server parked
//   the down (downed.away) and takes it up at the join (downed.taken_up): A is still down,
//   with LESS bleed left than at the drop (the clock ran while away), the overlay is back, B
//   saw the old id's marker go and the new id's come. B then holds Activate 5 s: A stands up.
//   One player.death for the whole down (the resend after the resume is a repeat), and no
//   respawn (downed.end / respawn.sent) on the way.
// Written without a run (no client bake in the authoring session): conservative waits.
import assert from 'node:assert/strict';
import { DOWNED_RULES, SPACE, STEP, twoPlayers, downA, bToBody, downedOf, reviverState } from './_downed.mjs';

export const serverRules = DOWNED_RULES;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;

const tail = (ctx) => ctx.serverLogTail(1e9);
const deathsOf = (ctx, id) => (tail(ctx).match(new RegExp(`"event":"player\\.death","id":${id}[,}]`, 'g')) || []).length;
const bSees = (id) => `(function(){var d=JSON.parse(window.omw.state.downed||"{}");return (d.others||[]).some(function(o){return o.id===${id};});})()`;

export default async function run(ctx) {
  const p = await twoPlayers(ctx, 'dropa', 'dropb');
  const { a, b, idA } = p;
  await b.waitFor('window.omw.state.pvp === "true"', STEP, 'pvp on (the kill is a player blow)');
  const deaths0 = deathsOf(ctx, idA);

  await downA(ctx, p);
  await ctx.sleep(2_000);
  const before = (await downedOf(a)).self;
  ctx.log(`A before the drop: ${JSON.stringify(before)}`);

  // ---- the transport drops; the page stays and redials on its resume token -----------------
  const dropped = Date.now();
  await a.cmd('netdrop');
  await b.waitFor(`!${bSees(idA)}`, 30_000, "B: the old id's marker goes with the body (PlayerDownedEnd disconnect)");
  await a.waitFor(`window.omw.state.state === "Joined" && Number(window.omw.state.playerId||0) > 0 && Number(window.omw.state.playerId) !== ${idA}`, 90_000, 'A is back in the world on a new session id')
    .catch(async (e) => { throw new Error(`${e.message}\nA: state=${await a.eval('window.omw.state.state')} auth=${await a.eval('window.omw.state.authPath')} err=${await a.eval('window.omw.state.lastError')}`); });
  const awayMs = Date.now() - dropped;
  const idA2 = Number(await a.eval('window.omw.state.playerId'));
  ctx.log(`A resumed as #${idA2} after ${(awayMs / 1000).toFixed(1)} s (road: ${await a.eval('window.omw.state.authPath')})`);
  assert.ok(/"event":"downed\.away"/.test(tail(ctx)), 'the server parked the down at the drop (downed.away)');

  // ---- still down, with less bleed ----------------------------------------------------------
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.on&&d.self);})()', 30_000, 'A is still DOWNED after the resume (overlay state)')
    .catch(async (e) => { throw new Error(`${e.message}\nserver: ${(tail(ctx).match(/[^\n]*downed\.(taken_up|away_alive|arrived_dead|straight_respawn)[^\n]*/g) || []).join('\n')}`); });
  await a.waitFor('document.getElementById("omw-downed").classList.contains("on")', 5_000, 'the overlay is back on screen');
  assert.ok(/"event":"downed\.taken_up"/.test(tail(ctx)), 'the server took the parked down up (downed.taken_up)');
  const after = (await downedOf(a)).self;
  ctx.log(`A after the resume: ${JSON.stringify(after)}`);
  assert.ok(after.bleedMs < before.bleedMs - 1_000, `less bleed left: the clock ran while away (${before.bleedMs} -> ${after.bleedMs})`);
  assert.equal(after.bleedTotalMs, before.bleedTotalMs, 'the same down (same ring size), not a new one');
  assert.equal(after.downs, before.downs, 'not counted as another down');
  await b.waitFor(bSees(idA2), 15_000, "B sees A's body downed again under the new id");

  // ---- B revives A --------------------------------------------------------------------------
  const pB = { a, b, idA: idA2 };
  await bToBody(ctx, pB);
  await b.keyHold(SPACE, 5_600).catch(async (e) => { throw new Error(`${e.message}\n${await reviverState(b)}`); });
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return d.on&&!d.self;})()', 8_000, 'A is up: B revived them after the resume')
    .catch(async (e) => { throw new Error(`${e.message}\n${await reviverState(b)}`); });
  assert.ok(new RegExp(`downed\\.revived[^\\n]*"id":${idA2}[^\\n]*"method":"hold"`).test(tail(ctx)), 'the server logged the hold revive of the new id');
  await a.waitFor('Number(window.omw.state.hp||"0") > 0', 8_000, 'A alive');

  // ---- no respawn, one death ----------------------------------------------------------------
  const t = tail(ctx);
  assert.ok(!/"event":"downed\.straight_respawn"/.test(t), 'no straight respawn on the way back');
  assert.ok(!/"event":"downed\.end"/.test(t), 'the down never ended (no bleed-out / give-up / forfeit)');
  const deaths = deathsOf(ctx, idA) + deathsOf(ctx, idA2) - deaths0;
  ctx.log(`player.death lines for A over the down and the resume: ${deaths}`);
  assert.equal(deaths, 1, 'one player.death for the whole down: the resend after the resume is a repeat');
  for (const x of [a, b]) assert.equal(x.luaErrors().length, 0, 'Lua errors:\n' + x.luaErrors().join('\n'));
}
