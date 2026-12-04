// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1576: A FREED SLAVE'S BRACER FALLS ON THE PEER, SO EVERY FRIEND SEES IT AND ONE TAKES IT.
// Ticket OT3-1659 (OT3-1063 finding 177).
// slaveScript (scanner: run=client) at slaveStatus 3 ("Freed") runs `Drop Slave_Bracer_Right 1` on the
// slave. Before the fix OpDrop changed only the client's puppet: the bracer left the puppet, a local copy
// appeared and was refused as the PLAYER's own drop, and the peer's slave kept it, so no friend saw it.
// Now OpDrop on a puppet is a `drop` ScriptOrder; the holder's mp.dropItem drops it at the peer's actor.
// THE TARGET (ESM, checked): S'Vandra, "Hlormaren, Dome", NPC_ script slaveScript, inventory
// common_pants_01 + slave_bracer_right (one bracer only). The mvar: hook sets slaveStatus 3 on A's copy
// exactly as the freeing dialogue's `Set slaveStatus to 3` does (s213 uses the same hook for 2).
// What it proves:
//   1. A's freeing yields a forwarded `drop` script order (omwmp_script_orders_total kind="drop").
//   2. A and B both see slave_bracer_right as a net (server) object on the ground.
//   3. B takes it (takenet): it leaves A's world too, and B holds it; A never got a copy in its pack.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the peer holds the dome's actors (s213 says so); the bracer the
// peer drops is reported as a net object to both clients within 45 s.
// RETAIL DATA + managed peer + script classes + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, METRICS_RULES, RETAIL, SCRIPT_CLASSES_RULES, STEP, metric, scriptClassesEnv, srvEvents, waitClasses } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + METRICS_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
const CELL = 'Hlormaren, Dome';
const NPC = "s'vandra";
const BRACER = 'slave_bracer_right';
const boot = { ...BOOT, startCell: CELL };
const netIdsOf = async (c) => Object.entries(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"')))
  .filter(([, rec]) => String(rec).toLowerCase() === BRACER).map(([id]) => id);
const bracerNet = (n) => `Object.values(JSON.parse(window.omw.state.netObjects||"{}")).filter(function(r){return String(r).toLowerCase()===${JSON.stringify(BRACER)};}).length === ${n}`;
async function countOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.count = undefined; 'cleared';");
  await c.cmd(`count:${id}`);
  await c.waitFor("window.omw.state.count !== undefined", 10_000, `${c.name}: count reported`);
  return Number(await c.eval('window.omw.state.count'));
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('sl-a', '', boot);
  const b = await ctx.launchClient('sl-b', '', boot);
  for (const c of [a, b]) {
    ctx.log(`${c.name}: ${await waitClasses(c)}`);
    await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 300_000, `${c.name}: the dome has a holder`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]`, 120_000, `${c.name} sees ${NPC}`);
    await c.waitFor(bracerNet(0), STEP, `${c.name}: no bracer on the ground before the freeing`);
  }

  // --- 1. A frees her: slaveScript's Drop is ordered to the peer.
  await a.cmd(`mvar:${NPC}:slavestatus:3`);
  let fwd = 0;
  for (const until = Date.now() + 45_000; Date.now() < until && !(fwd > 0); await ctx.sleep(1_000)) {
    fwd = await metric(ctx, 'omwmp_script_orders_total', /kind="drop".*result="forwarded"|result="forwarded".*kind="drop"/) ?? 0;
  }
  ctx.log(`drop orders: ${JSON.stringify(srvEvents(ctx, 'world.script_order').filter((e) => e.kind === 'drop')).slice(0, 300)}`);
  assert.ok(fwd > 0, `GAME BUG (finding 177): A's slaveScript Drop never reached the peer as a ScriptOrder (drop forwarded = ${fwd})`);

  // --- 2. Both friends see the bracer on the ground.
  for (const c of [a, b]) await c.waitFor(bracerNet(1), 45_000, `GAME BUG (finding 177): ${c.name} does not see the freed slave's ${BRACER} on the ground`);
  ctx.log('ok: A and B both see the dropped bracer');
  assert.equal(await countOf(a, BRACER), 0, 'A got the bracer in its own pack (a local drop copy taken as the player\'s)');

  // --- 3. B picks it up; A no longer sees it.
  const [netId] = await netIdsOf(b);
  assert.ok(netId, 'B has no net id for the bracer');
  await b.cmd(`takenet:${netId}`);
  await b.waitFor(bracerNet(0), STEP, 'B took the bracer');
  await a.waitFor(bracerNet(0), STEP, 'GAME BUG: A still sees the bracer B picked up');
  assert.equal(await countOf(b, BRACER), 1, 'B does not hold the bracer it picked up');
  ctx.log('PASS: the freed slave\'s bracer fell for every friend; one took it and it left the other\'s world');
}
