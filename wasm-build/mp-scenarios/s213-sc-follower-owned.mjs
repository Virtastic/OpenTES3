// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s213: WITH SCRIPT CLASSES ON, A SCRIPTED FOLLOWER FOLLOWS THE PLAYER WHOSE SCRIPT ASKED, AND A
// SECOND PLAYER IS REFUSED (OT3-291 ScriptOrder ai/follow, the recruit's one-owner rule OT3-119:
// ScriptOrderRefused why=follower_owned).
//
// THE SWITCH: `[sharing] scriptClasses = true` with the scanner's real tables (_phase.mjs), and
// /metrics on (omwmp_script_orders_total result=follower_owned).
// THE TARGET: S'Vandra, "Hlormaren, Dome". slaveScript (scanner: run=client) is the game's own
// bought-slave follower: `if slaveStatus == 2 -> AIFollow Player` once. slaveStatus is the slave's
// member variable, which the mvar: hook sets through the engine bridge exactly as the "buy"
// dialogue result does -- so each player's OWN engine runs the script and asks for the follow:
//   1. A sets slaveStatus = 2: A's engine issues AIFollow Player -> ScriptOrder {kind=ai} ->
//      the peer makes S'Vandra follow A's avatar (followClaim / the server's follow claim);
//   2. B does the same on B's copy: refused, follower_owned, on B's screen (scriptOrderRefused).
// An interior: ?start= lands both there and the managed peer anchors the room.
import assert from 'node:assert/strict';
import { BOOT, METRICS_RULES, RETAIL, SCRIPT_CLASSES_RULES, STEP, metric, scriptClassesEnv, srvEvents, waitClasses } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + METRICS_RULES;
export const serverEnv = scriptClassesEnv;
const CELL = 'Hlormaren, Dome';
const NPC = "s'vandra";
const boot = { ...BOOT, startCell: CELL };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('sc4-a', '', boot);
  const b = await ctx.launchClient('sc4-b', '', boot);
  for (const c of [a, b]) {
    ctx.log(`${c.name}: ${await waitClasses(c)}`);
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 300_000, `${c.name}: the dome has a holder`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]`, 120_000, `${c.name} sees ${NPC}`);
  }

  // --- 1. A's script recruits her.
  const idA = Number(await a.eval('window.omw.state.playerId'));
  await a.cmd(`mvar:${NPC}:slavestatus:2`);
  let fwd = 0;
  for (const until = Date.now() + 45_000; Date.now() < until && !(fwd > 0); await ctx.sleep(1_000)) {
    fwd = await metric(ctx, 'omwmp_script_orders_total', /kind="ai".*result="forwarded"|result="forwarded".*kind="ai"/) ?? 0;
  }
  assert.ok(fwd > 0, `A's slaveScript AIFollow never reached the peer as a ScriptOrder (ai forwarded = ${fwd})`);
  const claims = await (async () => { for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
    // The holder's ActorAI follow names the followed PLAYER by id (worldstate.ts actor.follow_claim).
    const c = srvEvents(ctx, 'actor.follow_claim').filter((e) => Number(e.follow) === idA);
    if (c.length) return c; } return []; })();
  ctx.log(`follow claims: ${JSON.stringify(claims).slice(0, 300)}`);
  assert.ok(claims.length > 0, `no follow claim for ${NPC} by A on the server (actor.follow_claim)`);

  // --- 2. B's script asks for her too: refused, she is A's.
  await b.cmd(`mvar:${NPC}:slavestatus:2`);
  await b.waitFor(`/follower_owned/.test(String(window.omw.state.scriptOrderRefused||""))`, STEP, 'B is told she already follows someone (ScriptOrderRefused follower_owned)');
  const owned = await metric(ctx, 'omwmp_script_orders_total', /result="follower_owned"/);
  assert.ok(owned > 0, `the server did not count a follower_owned refusal (${owned})`);
  ctx.log('PASS: a scripted follower follows the player whose script asked; the second is refused follower_owned');
}
