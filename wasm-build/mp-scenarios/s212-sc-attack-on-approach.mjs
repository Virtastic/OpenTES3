// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s212: WITH SCRIPT CLASSES ON, AN "ATTACK ON APPROACH" NPC STILL ATTACKS (OT3-282, OT3-291
// ScriptOrder). The NPC's script is CLIENT-class: it runs on the player's engine, where the NPC is
// a puppet that cannot fight. Its StartCombat becomes a ScriptOrder {kind=combat} the server
// forwards to the peer that holds the actor, and the peer's actor attacks that player's avatar;
// the damage lands on the avatar and comes back as the player's own health.
//
// THE SWITCH: `[sharing] scriptClasses = true` with the scanner's real tables (_phase.mjs), and
// /metrics on to read omwmp_script_orders_total{kind="combat",result="forwarded"}.
// THE TARGET: Drarel Andus, "Vivec, Ralen Tilvur: Smith". drarelAndusScript (scanner: run=client)
// is the plainest attack-on-approach script in the game: every frame, `if GetTarget "Player" == 0
// -> StartCombat Player`, no journal or distance condition -- so the order must flow the moment
// the player is in the room. An interior, so ?start= lands beside him and the managed peer
// anchors the room.
// HE IS DISABLED IN A NEW GAME (OT3-603). Vanilla Startup runs `"drarel andus"->Disable` (for
// HH_GuardMerchant), and since OT3-541 the world runs Startup once, so the base world holds him
// disabled for everyone: correct, a new character must not meet him. The scenario predates
// OT3-541 (when the world never ran Startup and he stood) and had no recorded pass; sweep 4
// (34ad269c) timed out on "A sees drarel andus" while both A and the peer logged "actor drarel
// andus DISABLED via cell state". So A's character is first brought to the quest moment that
// brings him in: HH_GuardMerchant 50 (the stage the scanner lists his enable under), then the
// enable itself through the setenabled: hook (the ObjectEnabled a quest script's Enable sends).
// The server captures it as A's `enabled` fact (phase/capture.ts), which projects onto the
// peer's overlay (facts.ts overlayOf), so A's phase on the peer has him standing too.
import assert from 'node:assert/strict';
import { BOOT, METRICS_RULES, RETAIL, SCRIPT_CLASSES_RULES, STEP, disabledExpr, metric, scriptClassesEnv, standingExpr, waitClasses } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + METRICS_RULES + '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = scriptClassesEnv;
const CELL = 'Vivec, Ralen Tilvur: Smith';
const NPC = 'drarel andus';
const hpOf = async (c) => Number(String(await c.eval('window.omw.state.selfStats||"0/0"')).split('/')[0]);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('sc3-a', '', { ...BOOT, startCell: CELL });
  ctx.log(`${a.name}: ${await waitClasses(a)}`);
  await a.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 300_000, 'the smithy has a holder (the managed peer anchors the interior)');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 120_000, 'A puppets the room');
  // The world's base: Startup's disable (OT3-541), not a missing actor.
  await a.waitFor(disabledExpr(NPC), 60_000, `${NPC} is disabled in A's new-game world (Startup)`);
  await a.cmd('quest:hh_guardmerchant:50');
  await a.waitFor('Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()==="hh_guardmerchant"&&v===50)', STEP, 'A at hh_guardmerchant 50');
  await a.cmd(`setenabled:${NPC}:1`);
  await a.waitFor(standingExpr(NPC), 120_000, `A sees ${NPC} (A's enabled fact; the peer stands him in A's phase)`);
  // A deep pool so the fight is measured, not lost (s118's +60 is the largest raise allowed).
  const base = Number(String(await a.eval('window.omw.state.selfStats||"0/0"')).split('/')[1]);
  await a.cmd(`sethpbase:${base + 60}`);
  await a.cmd(`sethp:${base + 60}`);
  await a.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[0]) >= ${base + 50}`, STEP, "A's pool filled");
  const hp0 = await hpOf(a);

  // The order: StartCombat on A's engine -> ScriptOrder combat -> the peer.
  let fwd = 0;
  for (const until = Date.now() + 60_000; Date.now() < until && !(fwd > 0); await ctx.sleep(1_000)) {
    fwd = await metric(ctx, 'omwmp_script_orders_total', /kind="combat".*result="forwarded"|result="forwarded".*kind="combat"/) ?? 0;
  }
  const all = await metric(ctx, 'omwmp_script_orders_total');
  ctx.log(`script orders: combat forwarded=${fwd}, all=${all}`);
  assert.ok(fwd > 0, `no combat ScriptOrder was forwarded to the peer within 60 s (all orders: ${all}): ${NPC}'s StartCombat never left A's engine, or the server refused it`);

  // The peer's actor attacks A's avatar; the damage comes back as A's health.
  await a.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[0]) < ${hp0}`, 90_000, `${NPC} hurt A (the peer's actor fights A's avatar)`);
  ctx.log(`A's health ${hp0} -> ${await hpOf(a)}`);
  ctx.log('PASS: a client-class attack-on-approach script still makes the NPC attack, through the peer');
}
