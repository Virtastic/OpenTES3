// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s593: A COMPANION ITS LEADER BEAT INTO A FIGHT STOPS FOLLOWING, IN EVERY PHASE (OT3-563).
//
// A leader's first three blows on their own companion are vanilla's friendly hits (OT3-551,
// s561); the 4th forks the fight into the leader's phase (forkrule FRIENDLY_HITS). The copy then
// fights its leader there, but the ORIGINAL kept its AiFollow on the leader's avatar and the
// server kept the claim: every other player saw the NPC still trailing the one who had turned
// on it, and a relog or a peer restart replayed the follow. Now a fork of an actor by the
// character it follows drops the follow as a dismissal does (worldstate dropFollowOnTurn: the
// claim forgotten, a bare ActorAI to the holder and every viewer; server: actor.follow_turned).
//
//   1. A recruits a peaceful Seyda Neen NPC (dlg: + follow:, s114's path). The server admits
//      the claim (actor.follow_claim), the holder aims the NPC at A's avatar ("[mp] follow
//      claim: <npc> -> player <id> target=yes"), and on B's screen (B did nothing) the NPC's AI
//      stack holds a Follow package: B sees a companion of A.
//   2. A strikes it until the fight forks (hitn:, small blows, each waited for on the peer's
//      "hit on peer" line). The fork must not come before the 4th blow.
//   3. The server drops the follow (actor.follow_turned for the claim's ref), the holder is told
//      ("[mp] follow claim: <npc> -> player nil target=NO"), and B's copy of the NPC no longer
//      holds Follow or Escort; neither does A's.
//   4. A walks off to a spot at least 1,200 u away (the farther of the spawn point and the
//      census courtyard: one of the two always is). Over the next 30 s, with B's engine taking
//      the holder's frames, the NPC on B's screen never comes within 350 u of that spot (s114's
//      measure of "it followed", inverted).
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - everything s114/s561 assume about the recruit (the dialogue lock, the follow: hook, the
//     claim reaching the holder).
//   - the peer's engine forgives the first three blows (s561: unrun) and the hook's blows are
//     counted one per command (a blow that never reaches the peer only delays the fork).
//   - a viewer's puppet gets the Follow package on a relayed claim (actors.lua MP_ActorAI aimAt)
//     and loses it on the bare one, readable through the followprobe: hook.
//   - A outlives its own companion's copy for the half minute of the walk (a townsperson,
//     unarmed); A's death would not change what B sees.
// RETAIL DATA + the managed sim peer + TEST_HOOKS. The fix is server only (no bake of its own);
// the fork on the 4th blow needs the engine bake with OT3-551's Lua. Unrun at commit time.
import assert from 'node:assert/strict';
import { aiProbe, aiProbeUntil, goToCompanion } from './_companion.mjs';
import { PEACEFUL, RETAIL, SEYDA, STEP, peerLines, pickShared, rowOf, seydaPair, srvEvents, waitSrv } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const FRIENDLY_HITS = 4; // forkrule.lua: the leader's 4th blow turns a companion
const MAX_BLOWS = 12;
const FAR = [{ x: -12288, y: -69632, z: 87 }, { x: -10700, y: -71800, z: 200 }]; // the spawn point, the census courtyard: dry land
const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const hasFollow = (s) => /followTargets=[1-9]/.test(s) || /pkg:(Follow|Escort)/.test(s);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['ct-a', 'ct-b']);
  const rec = await pickShared(ctx, [a, b], PEACEFUL);
  const start = await rowOf(a, rec);
  ctx.log(`A recruits "${rec}"`);
  const peerSays = (needle) => peerLines(ctx).filter((l) => l.toLowerCase().includes(needle));

  // --- 1. the recruit, as s114 does it; then the claim on the server, the holder and B's screen.
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await a.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.actorProbe||"{}"), ${JSON.stringify(rec)})`, 60_000, `"${rec}" is an active actor on A's client`);
  for (let attempt = 1; ; attempt++) {
    await a.cmd(`dlg:${rec}`);
    const granted = await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${rec}"`).then(() => true).catch(() => false);
    if (granted) break;
    if (attempt >= 3) throw new Error(`the dialogue lock on "${rec}" was never granted (${await a.eval('window.omw.state.dialogueLock')})`);
    await ctx.sleep(3_000); // ask again (s114: the engine may not list the NPC yet)
  }
  const claimsBefore = srvEvents(ctx, 'actor.follow_claim').length;
  await a.cmd(`follow:${rec}`);
  await a.cmd('dlg:release');
  let claim;
  try {
    claim = await waitSrv(ctx, 'actor.follow_claim', (ev) => ev.slice(claimsBefore).find((e) => e.from === a.name && e.follow !== null && e.follow !== undefined), STEP,
      `the server admitted A's claim on "${rec}"`);
  } catch (e) {
    const dropped = srvEvents(ctx, 'actor.dropped').filter((x) => x.from === a.name).slice(-3).map((x) => JSON.stringify(x)).join(' | ') || 'none';
    throw new Error(`${e.message}\n  A: testFollow=${await a.eval('window.omw.state.testFollow')} followClaim=${await a.eval('window.omw.state.followClaim')} companionReport=${await a.eval('window.omw.state.companionReport')}\n  dropped: ${dropped}`);
  }
  ctx.log(`claim: ${claim.key} follows player ${claim.follow} in ${claim.cellKey}`);
  const aimed = `follow claim: ${rec} -> player ${claim.follow} target=yes`;
  for (const until = Date.now() + 60_000; peerSays(aimed).length === 0;) {
    if (Date.now() > until) throw new Error(`the holder never aimed "${rec}" at A's avatar ("[mp] ${aimed}"); it said: ${peerSays(`follow claim: ${rec}`).slice(-3).join(' | ') || 'nothing'}`);
    await ctx.sleep(500);
  }
  await goToCompanion(ctx, a, rec, start); // AiFollow activates with its leader in reach and in sight
  const seenB = await aiProbeUntil(ctx, b, rec, hasFollow, 60_000);
  assert.ok(seenB.ok, `B never saw "${rec}" as A's companion (no Follow on B's copy: ${seenB.said}): nothing to lose later`);
  ctx.log(`before the blows: on A ${await aiProbe(a, rec)} | on B ${seenB.said}`);

  // --- 2. A beats its own companion until the fight forks.
  const forkOf = () => srvEvents(ctx, 'phase.fork').find((e) => e.refId === rec);
  assert.equal(forkOf(), undefined, `"${rec}" was already forked before A struck`);
  const turnedBefore = srvEvents(ctx, 'actor.follow_turned').length;
  const saidNil = () => peerSays(`follow claim: ${rec} -> player nil`).length;
  const nilBefore = saidNil();
  const hitLines = () => peerSays(`hit on peer: ${rec}`).length;
  let sent = 0, fork;
  while (!fork && sent < MAX_BLOWS) {
    const lines = hitLines();
    await a.cmd(`hitn:${rec}:2`);
    sent++;
    // This blow's line on the peer (or the fork it caused) before the next one goes out.
    for (const until = Date.now() + 15_000; Date.now() < until;) {
      fork = forkOf();
      if (fork || hitLines() > lines) break;
      await ctx.sleep(300);
    }
    fork = fork ?? forkOf();
    if (!fork && hitLines() === lines) ctx.log(`  (blow ${sent} left no line on the peer within 15 s)`);
    if (!fork && sent >= FRIENDLY_HITS) fork = await waitSrv(ctx, 'phase.fork', () => forkOf(), 4_000, 'the fork').catch(() => undefined);
  }
  if (!fork) {
    const peer = peerLines(ctx).filter((l) => l.toLowerCase().includes(rec)).slice(-10).join('\n    ') || 'none';
    const capped = srvEvents(ctx, 'phase.fork_capped').map((x) => JSON.stringify(x)).join(' | ') || 'none';
    throw new Error(`${sent} blows on its own companion never forked the fight\n  capped: ${capped}\n  peer on "${rec}":\n    ${peer}`);
  }
  ctx.log(`the fight forked on blow ${sent}: fork ${fork.id}, ref ${fork.refKey}`);
  assert.ok(sent >= FRIENDLY_HITS, `the fight forked on blow ${sent}: a leader's first ${FRIENDLY_HITS - 1} blows are friendly hits (OT3-551)`);
  assert.equal(fork.refKey, claim.key, 'the fork is not of the companion the claim names');

  // --- 3. the follow is dropped: on the server, on the holder, on both screens.
  let turned;
  try {
    turned = await waitSrv(ctx, 'actor.follow_turned', (ev) => ev.slice(turnedBefore).find((e) => e.key === claim.key), STEP, `the server dropped "${rec}"'s follow of the leader who turned it`);
  } catch (e) {
    throw new Error(`${e.message}\n  (the claim: ${JSON.stringify(claim)}; the fork: ${JSON.stringify(fork)}; no drop = a server without OT3-563, or the claim's character is not the attacker's)`);
  }
  assert.equal(turned.cellKey, claim.cellKey, 'the dropped follow is another cell\'s');
  for (const until = Date.now() + STEP; saidNil() === nilBefore;) {
    if (Date.now() > until) throw new Error(`the holder was never told the follow ended ("[mp] follow claim: ${rec} -> player nil"); it said: ${peerSays(`follow claim: ${rec}`).slice(-3).join(' | ')}`);
    await ctx.sleep(500);
  }
  const goneB = await aiProbeUntil(ctx, b, rec, (s) => !s.startsWith('ERR:') && !hasFollow(s), 60_000);
  assert.ok(goneB.ok, `the bystander's copy of "${rec}" still follows A after it turned on A: ${goneB.said}`);
  const goneA = await aiProbeUntil(ctx, a, rec, (s) => !s.startsWith('ERR:') && !hasFollow(s), 30_000);
  assert.ok(goneA.ok, `A's own copy of "${rec}" still holds the follow: ${goneA.said}`);
  ctx.log(`after the turn: on A ${goneA.said} | on B ${goneB.said}`);

  // --- 4. A walks off; on B's screen the NPC does not come along.
  const at = await rowOf(b, rec);
  assert.ok(at && !at.dead, `"${rec}" is gone or dead on the bystander's screen: ${JSON.stringify(at)}`);
  const dest = FAR.slice().sort((p, q) => flat(q, at) - flat(p, at))[0];
  if (flat(dest, at) < 1_200) {
    ctx.log(`NOTE: no walk-off spot 1,200 u from "${rec}" (${Math.round(flat(dest, at))} u): the walk is not measured`);
  } else {
    const batches = async () => Number(await b.eval('Number(window.omw.state.actorBatchesIn||0)'));
    await a.cmd(`snapto:${dest.x},${dest.y},${dest.z}`);
    await a.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${dest.x}),p.y-(${dest.y}))<200;})()`, STEP, 'A stands at the walk-off spot');
    const in0 = await batches();
    let nearest = Infinity;
    for (const until = Date.now() + 30_000; Date.now() < until; await ctx.sleep(1_000)) {
      const q = await rowOf(b, rec);
      if (q) nearest = Math.min(nearest, flat(q, dest));
    }
    const took = (await batches()) - in0;
    ctx.log(`30 s after A walked ${Math.round(flat(dest, at))} u off: "${rec}" on B's screen came no nearer than ${Math.round(nearest)} u; B took ${took} actor frames`);
    assert.ok(took > 0, `B's engine took no actor frame during the walk (actorBatchesIn stuck at ${in0}): its view of "${rec}" is a frozen mirror, nothing was measured`);
    assert.ok(nearest >= 350, `"${rec}" followed A to the walk-off spot on the bystander's screen (${Math.round(nearest)} u from it) after turning on A`);
  }
  assert.equal(srvEvents(ctx, 'actor.follow_claim').slice(claimsBefore).filter((e) => e.key === claim.key && e.follow !== null && e.follow !== undefined).length, 1,
    'the follow was claimed again after the turn');
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log(`PASS: "${rec}" turned on its leader on blow ${sent} and follows nobody: claim dropped, holder told, B sees no follow`);
}
