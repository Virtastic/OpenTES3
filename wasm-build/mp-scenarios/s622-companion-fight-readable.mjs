// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s622: A COMPANION'S FIGHT WITH A CREATURE IS READABLE ON EVERY SCREEN (battle music). Ticket
// OT3-262 (backlog #351, 6fe372bb). The engine's battle music starts when an actor near the
// player holds a combat target. A client's puppet has its AI off, so it holds a Combat package
// only when its holder says so (actors.lua MP_ActorAI). The holder used to report combat=false
// for every foe that was not a player, so an NPC fighting a creature (a companion defending its
// leader, a guard on a wild animal) never showed a combat target to any client: no battle music.
// Now noteCombat sends the foe's address (foeRef/foeNet) beside combat=false, and the puppet
// stacks a Combat package on that actor.
//
// Music is not observable in the harness; its CAUSE is: the companion's AI stack on a watching
// client (_companion.mjs aiProbe, companion.lua mpTestFollowProbe, test builds).
//   1. A recruits a peaceful Seyda Neen townsperson (s114's chain: dialogue lock, follow:,
//      goToCompanion) and walks to the village's placed mudcrab (s401: ref 341046, Fight 83, a
//      SHARED hostile, never forked) with the companion behind.
//   2. Control: on B's screen (B never fights) the companion holds no Combat package.
//   3. A strikes the mudcrab once, lightly (hitn: relay hook). On the peer the crab fights A's
//      avatar and the follower sides with its leader.
//   4. Within 60 s B's puppet of the companion holds a Combat package (active=Combat or
//      pkg:Combat): the holder reported a non-player foe and B's engine stacked it. The companion
//      fights a creature, never a player, so this Combat package can only come from the #351
//      foeRef/foeNet path (the player path needs combat=<playerId>).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the follower joins its leader's fight on the peer (OpenMW's ally rules apply to an avatar
//     leader as they do to the player); if it never does, step 4 fails with "follower never
//     fought" and the peer's lines on the companion are printed;
//   - the mudcrab is alive and within A's reach at 200 u (s401's assumption);
//   - the companion's copy on B is an active actor (B stands 600 u off).
// RETAIL DATA + the managed sim peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { aiProbe, aiProbeUntil, goToCompanion } from './_companion.mjs';
import { BOOT, PEACEFUL, RETAIL, SEYDA, STEP, peerLines, pickShared, seydaPair } from './_phase.mjs';
import { toughen } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
const CRAB = 'mudcrab';
const CRAB_AT = { x: -15218, y: -67712, z: 200 };
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const dist2 = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const isCombat = (said) => /active=Combat|pkg:Combat/.test(said);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['bm-a', 'bm-b']);
  const rec = await pickShared(ctx, [a, b], PEACEFUL);
  const start = (await probeOf(a))[rec];
  ctx.log(`A recruits "${rec}" at (${Math.round(start.x)},${Math.round(start.y)})`);

  // --- 1. recruit (s114's chain) and take the companion to the crab.
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await a.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.actorProbe||"{}"), ${JSON.stringify(rec)})`, 60_000, `"${rec}" is an active actor on A's client`);
  for (let attempt = 1; ; attempt++) {
    await a.cmd(`dlg:${rec}`);
    const granted = await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${rec}" was granted`).then(() => true).catch(() => false);
    if (granted) break;
    if (attempt >= 3) throw new Error(`the dialogue lock on "${rec}" was never granted (mirror: ${await a.eval('window.omw.state.dialogueLock')})`);
    await ctx.sleep(3_000);
  }
  await ctx.sleep(500);
  await a.cmd(`follow:${rec}`);
  await a.cmd('dlg:release');
  await ctx.sleep(2_500);
  await goToCompanion(ctx, a, rec, start);
  const follow = await aiProbeUntil(ctx, a, rec, (s) => /Follow/.test(s), 30_000);
  assert.ok(follow.ok, `"${rec}" does not follow A after the recruit (A's probe: ${follow.said})`);
  await toughen(ctx, a);

  await b.cmd(`snapto:${CRAB_AT.x + 600},${CRAB_AT.y},${CRAB_AT.z + 100}`);
  await a.cmd(`snapto:${CRAB_AT.x + 200},${CRAB_AT.y},${CRAB_AT.z + 100}`);
  let near = Infinity;
  for (const until = Date.now() + 90_000; Date.now() < until; await ctx.sleep(1_000)) {
    const [qa, qb] = await Promise.all([probeOf(a), probeOf(b)]);
    if (qb[rec] && qb[CRAB] && !qb[CRAB].dead) near = dist2(qb[rec], CRAB_AT);
    if (near < 800 && qa[CRAB] && !qa[CRAB].dead) break;
  }
  assert.ok(near < 800, `on B's screen "${rec}" never came within 800 u of the mudcrab (${Math.round(near)} u), or the crab is not there alive`);
  ctx.log(`"${rec}" is ${Math.round(near)} u from the mudcrab on B's screen`);

  // --- 2. control.
  const calm = await aiProbe(b, rec);
  assert.ok(!isCombat(calm), `"${rec}" already holds a Combat package on B's screen before any fight: ${calm}`);
  ctx.log(`control, B's probe of "${rec}": ${calm}`);

  // --- 3. the fight starts.
  await a.cmd(`hitn:${CRAB}:1`);
  ctx.log('A struck the mudcrab once (hitn, 1 damage)');

  // --- 4. B's puppet of the companion holds a combat target.
  const fight = await aiProbeUntil(ctx, b, rec, isCombat, 60_000);
  if (!fight.ok) {
    const peer = peerLines(ctx).filter((l) => l.toLowerCase().includes(rec)).slice(-8).join('\n    ') || 'none';
    const crabOnB = await aiProbe(b, CRAB).catch((e) => `ERR:${e.message}`);
    assert.fail(`60 s after A struck the mudcrab, B's puppet of "${rec}" holds no Combat package (last probe: ${fight.said}; the crab on B: ${crabOnB}).` +
      ` Either the follower never fought on the peer, or its non-player foe was not reported (ActorAI foeRef/foeNet) or not stacked on B.\n  peer on ${rec}:\n    ${peer}`);
  }
  ctx.log(`B's probe of "${rec}" during the fight: ${fight.said}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: the companion's fight with a creature is a Combat package on a bystander's puppet (what starts the battle music)`);
}
