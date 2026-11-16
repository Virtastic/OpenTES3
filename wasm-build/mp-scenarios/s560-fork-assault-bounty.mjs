// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s560: ASSAULTING A PEACEFUL NPC IN A FORKED FIGHT IS VANILLA'S ASSAULT, ONCE (OT3-540, OT3-548).
//
// A player's first blow on a peaceful content NPC is withheld on the shared original and forks
// the fight into the attacker's own copy (OT3-269/270). Before OT3-540 that blow never ran
// Npc::onHit anywhere, so the fight raised no assault bounty. Now the copy's first stand-up
// replays the blow (mp.forkFirstBlow -> MechanicsManager::actorAttacked): the victim reports it,
// and a witness of the copy's own phase with Alarm >= 100 raises iCrimeAttack for the attacker
// (crime-law F6: bystanders outside the phase saw nothing).
// THE VICTIM: Arrille (Seyda Neen, Arrille's Tradehouse): Fight 30 (forks), Alarm 100 (he reports
// his own assault). Darvame Hleran (s528's) has Alarm 0: vanilla raises no bounty for her unless
// an Alarm 100 witness sees it, and in a fork none can.
//   1. A strikes Arrille once (hitn: relay hook, a small blow): the server forks the fight;
//   2. A is wanted; B, standing in the shop, is not;
//   3. ten seconds on, A's bounty has not moved: the replay ran once (the server re-sends the
//      variant row until the peer reports on it; a re-read or a restarted peer never replays it).
// RETAIL DATA + the managed sim peer required. Unrun at commit time (needs an engine + peer bake).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP, peerLines, srvEvents, waitSrv } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
const CELL = "Seyda Neen, Arrille's Tradehouse";
const NPC = 'arrille';
const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const a = await ctx.launchClient('fa-a', '', boot);
  const b = await ctx.launchClient('fa-b', '', boot);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the shop (the managed peer anchors it)`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]`, 60_000, `${c.name} sees ${NPC}`);
    assert.equal(await bountyOf(c), 0, `${c.name} starts clean`);
  }

  // 1. One small blow: withheld on the original, the fight forks into A's copy.
  await a.cmd(`hitn:${NPC}:2`);
  try {
    await waitSrv(ctx, 'phase.fork', (ev) => ev.find((e) => e.refId === NPC), STEP, `A's blow forked ${NPC}`);
  } catch (e) {
    const capped = srvEvents(ctx, 'phase.fork_capped').map((x) => JSON.stringify(x)).join(' | ') || 'none';
    throw new Error(`${e.message}\n  capped: ${capped}\n  (no fork at all: is ${NPC} a story actor A holds no licence for? the peer spares that blow)`);
  }

  // 2. The copy replayed the blow as an assault: A is wanted, B is not.
  try {
    await a.waitFor('Number(window.omw.state.bounty||"0") > 0', 2 * STEP, 'A is wanted for the assault on the copy');
  } catch (e) {
    const peer = peerLines(ctx).filter((l) => /fork assault|variant .*(ready|first blow)|crime/i.test(l)).slice(-12).join('\n    ') || 'none';
    throw new Error(`${e.message}\n  peer:\n    ${peer}\n  (no "[mp] fork assault" line: the replay never ran -- an old engine without mp.forkFirstBlow, or the row had no blow)`);
  }
  const bounty = await bountyOf(a);
  ctx.log(`A's bounty after one blow: ${bounty}`);
  assert.ok(peerLines(ctx).some((l) => l.includes('[mp] fork assault')), 'the peer never noted that A struck first');

  // 3. Once: no second report while the fight goes on, none for the bystander.
  await ctx.sleep(10_000);
  assert.equal(await bountyOf(a), bounty, `A's bounty moved without another blow (${bounty} -> ${await bountyOf(a)}): the blow was replayed twice`);
  assert.equal(await bountyOf(b), 0, 'B, who struck nobody, is wanted');
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log(`PASS: one assault on the forked ${NPC}, bounty ${bounty} for A only`);
}
