// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s561: A STRAY BLOW AT YOUR OWN COMPANION IS A FRIENDLY HIT, NOT A PRIVATE FIGHT (OT3-551).
//
// Every avatar blow on a peaceful content NPC used to fork the fight into the attacker's copy
// before the engine saw it, so vanilla's friendlyHit (a follower forgives its leader's first
// hits and complains) never ran: one stray swing and the companion's copy fought you. The peer
// now leaves the leader's first three blows to the engine.
//   1. A recruits a Seyda Neen NPC (dlg: + follow:, as s114 does) and stands beside it;
//   2. A strikes it once (hitn:, a small blow);
//   3. the server forks nothing for it, it is not fighting A, and it still follows A.
// RETAIL DATA + the managed sim peer required. Unrun at commit time (needs an engine + peer bake).
import assert from 'node:assert/strict';
import { goToCompanion } from './_companion.mjs';
import { PEACEFUL, STEP, RETAIL, peerLines, pickShared, seydaPair, srvEvents } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, ['fh-a', 'fh-b']);
  const rec = await pickShared(ctx, [a, b], PEACEFUL);
  const start = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'))[rec];
  ctx.log(`A recruits ${rec}`);
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await ctx.sleep(4_000);
  for (let attempt = 1; ; attempt++) {
    await a.cmd(`dlg:${rec}`);
    const granted = await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${rec}"`).then(() => true).catch(() => false);
    if (granted) break;
    if (attempt >= 3) throw new Error(`the dialogue lock on "${rec}" was never granted (${await a.eval('window.omw.state.dialogueLock')})`);
    await ctx.sleep(3_000);
  }
  await ctx.sleep(500);
  await a.cmd(`follow:${rec}`);
  await a.cmd('dlg:release');
  await ctx.sleep(2_500);
  await goToCompanion(ctx, a, rec, start);
  await a.cmd(`followprobe:${rec}`);
  await ctx.sleep(1_000);
  const before = String(await a.eval('window.omw.state.followProbe||""'));
  ctx.log(`followProbe before the blow: ${before}`);

  const forksBefore = srvEvents(ctx, 'phase.fork').filter((e) => e.refId === rec).length;
  await a.cmd(`hitn:${rec}:2`);
  await ctx.sleep(8_000);
  const forks = srvEvents(ctx, 'phase.fork').filter((e) => e.refId === rec);
  if (forks.length !== forksBefore) {
    const peer = peerLines(ctx).filter((l) => l.includes(rec)).slice(-10).join('\n    ');
    throw new Error(`A's stray blow forked the companion into a private fight: ${JSON.stringify(forks.at(-1))}\n  peer:\n    ${peer}`);
  }
  assert.ok(peerLines(ctx).some((l) => l.includes(`hit on peer: ${rec}`) || l.toLowerCase().includes(`hit on peer: ${rec}`)),
    'the blow never reached the companion on the peer (nothing was tested)');
  await a.cmd(`followprobe:${rec}`);
  await ctx.sleep(1_000);
  const after = String(await a.eval('window.omw.state.followProbe||""'));
  ctx.log(`followProbe after the blow: ${after}`);
  assert.ok(!/combat/i.test(after), `the companion is fighting A after one stray blow: ${after}`);
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log(`PASS: ${rec} forgave A's stray blow (no fork, still following)`);
}
