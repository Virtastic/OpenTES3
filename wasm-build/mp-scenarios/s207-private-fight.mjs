// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s207: A FIGHT WITH A TOWNSPERSON IS PRIVATE (OT3-268 variants, OT3-269 fork, OT3-270 every
// unique content actor). Rule (forkrule.lua): a player's blow on a content NPC that is not
// hostile by default (Fight < 80) and not Respawn-flagged is withheld on the peer and forks the
// fight into the attacker's own phase; the attacker fights a variant, the death becomes their
// `dead` fact, and nobody else ever sees any of it.
//
//   1. B hits a peaceful Seyda Neen townsperson X (Darvame Hleran / Eldafire / ...: Fight 30, no
//      quest names them) standing beside A. The server forks (log phase.fork for X, attacker B).
//   2. On A's screen X stands the whole time, health never drops, never dies; A's kill tally does
//      not move (the shared world saw no ActorDeath: no world.kill for X).
//   3. B kills X (phase.fork_killed, then phase.fork_end: B's fact is `dead`); B's tally names X.
//   4. B walks out of the cell and back (door:enter twice), then relogs: X never stands again. X lies
//      there dead, or is gone (finding 1140: a body whose loot is kept lies where it fell).
//   5. A kills A's own copy (a second fork). Now A and B hold the SAME facts in the cell -- both
//      `dead` on X -- so they share one peer phase: the server's admin listing shows the same fact
//      for both, and omwmp_phase_max_per_cell does not count two phases for them.
//
// The blows are the hitn: relay hook (its hit reaches the peer's onHit chain with the server-
// stamped attacker mapped to the avatar, combat.lua attackInfoFrom, which is where the fork rule
// sits -- s200 relies on the same). RETAIL DATA + a simulating sim peer required.
import assert from 'node:assert/strict';
import { BOOT, METRICS_RULES, PEACEFUL, RETAIL, SEYDA, STEP, deadOrGoneExpr, deadExpr, factsOf, goneExpr, hasFact, hitUntil, killTally,
  metric, ownerToken, pickShared, relog, rowOf, seydaPair, srvEvents, standingExpr, waitSrv } from './_phase.mjs';

export const serverRules = METRICS_RULES + '\n[rules]\nrespawnCellKey = ""\n';
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const peer = ctx.startSimPeer(SEYDA);
  if (!peer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await seydaPair(ctx, ['pf-a', 'pf-b']);
  const X = await pickShared(ctx, [a, b], PEACEFUL);
  ctx.log(`the mark: "${X}" (peaceful, unique, no quest)`);
  const token = await ownerToken(ctx);
  const hpA0 = (await rowOf(a, X)).hp;
  const fightA0 = (await rowOf(a, X)).fight; // OT3-278 probe: A's copy must never turn hostile
  const tallyA0 = await killTally(a);

  // A watches X over the whole of B's fight, every 500 ms, in its own page.
  await a.eval(`(function(){ window.__s207 = []; window.__s207t = setInterval(function(){ var r = JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(X)}]; window.__s207.push(r ? (r.dead ? 'dead' : Math.round(r.hp)) : 'gone'); window.__s207f = (window.__s207f||[]).concat(r && r.fight !== undefined ? [r.fight] : []); }, 500); return 'ok'; })()`);

  // --- 1 + 3. B's fight.
  const n = await hitUntil(ctx, b, X, deadOrGoneExpr(X), { dmg: 60, budgetMs: 120_000 });
  assert.ok(n >= 0, `"${X}" never died on B's screen after 120 s of hits`);
  const forks = srvEvents(ctx, 'phase.fork').filter((e) => e.refId === X);
  assert.equal(forks.length, 1, `B's blows on "${X}" must fork exactly once (phase.fork lines: ${JSON.stringify(forks)})`);
  await waitSrv(ctx, 'phase.fork_end', (es) => es.find((e) => e.id === forks[0].id && e.why === 'killed'), STEP, "B's fork ended with the kill");
  ctx.log(`B killed "${X}" in ${n} blow(s) inside fork ${forks[0].id}`);
  await b.waitFor(`String(window.omw.state.killCountOf||"").toLowerCase().indexOf(${JSON.stringify(X + '=')}) === 0`, STEP, "B's own tally names X");

  // --- 2. A saw nothing.
  await ctx.sleep(3_000);
  const seen = JSON.parse(await a.eval('(function(){ clearInterval(window.__s207t); return JSON.stringify(window.__s207); })()'));
  ctx.log(`X on A's screen during B's fight: ${seen.join(' ')}`);
  assert.ok(seen.length > 4 && seen.every((s) => typeof s === 'number'), `"${X}" died or vanished on the bystander's screen: ${seen.join(' ')}`);
  assert.ok(seen.every((hp) => hp >= hpA0 - 0.5), `"${X}" lost health on A's screen (${hpA0} -> min ${Math.min(...seen)}): the fight was not private`);
  assert.deepEqual(await killTally(a), tallyA0, "A's kill tally moved for B's private kill");
  const fights = JSON.parse(await a.eval('JSON.stringify(window.__s207f||[])'));
  assert.ok(typeof fightA0 === 'number' && fights.length > 4 && fights.every((f) => f === fightA0),
    `"${X}"'s Fight changed on the bystander's screen during B's private fight (start ${fightA0}): ${fights.join(' ')}`);
  assert.equal(srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === X).length, 0, `the SHARED world recorded a kill of "${X}" (world.kill): the death was not private`);
  ctx.log('ok: A saw no fight, no wound, no death, no tally');

  // --- 4. X never stands again for B: out of the cell and back, then a relog.
  const outside = await cellOf(b);
  await b.cmd('door:enter');
  await b.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(outside)}`, STEP, 'B went through a door');
  await ctx.sleep(3_000);
  await b.cmd('door:enter');
  await b.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(outside)}`, STEP, 'B came back out');
  await b.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 120_000, 'B puppets the street again');
  await ctx.sleep(5_000);
  assert.equal(await b.eval(deadOrGoneExpr(X)), true, `"${X}" stands again on B's screen after B re-entered the cell: ${JSON.stringify(await rowOf(b, X))}`);
  b = await relog(ctx, b, 'pf-b', BOOT);
  await ctx.sleep(5_000);
  assert.equal(await b.eval(deadOrGoneExpr(X)), true, `"${X}" stands again on B's screen after a relog: ${JSON.stringify(await rowOf(b, X))}`);
  assert.equal(await a.eval(standingExpr(X)), true, `"${X}" is gone on A's screen after B's relog`);
  ctx.log('ok: X stays dead for B (re-entry, relog) and stands for A');

  // --- 5. A kills A's own copy; the two now share the phase.
  const n2 = await hitUntil(ctx, a, X, deadOrGoneExpr(X), { dmg: 60, budgetMs: 120_000 });
  assert.ok(n2 >= 0, `"${X}" never died on A's screen`);
  const forks2 = srvEvents(ctx, 'phase.fork').filter((e) => e.refId === X);
  assert.equal(forks2.length, 2, `A's fight must be its OWN fork (B's fact is dead, so B is not in it): ${JSON.stringify(forks2)}`);
  await waitSrv(ctx, 'phase.fork_end', (es) => es.find((e) => e.id === forks2[1].id && e.why === 'killed'), STEP, "A's fork ended with the kill");
  await ctx.sleep(3_000);
  const [fa, fb] = [await factsOf(ctx, token, `pf-a-${ctx.runId}`), await factsOf(ctx, token, `pf-b-${ctx.runId}`)];
  const xRef = forks[0].refKey;
  assert.ok(hasFact(fa, SEYDA, xRef, 'dead') && hasFact(fb, SEYDA, xRef, 'dead'), `both should hold 'dead' on ${xRef}: A=${JSON.stringify(fa).slice(0, 400)} B=${JSON.stringify(fb).slice(0, 400)}`);
  const cellsA = (fa.cells ?? []).find((c) => c.cellKey === SEYDA)?.facts?.length;
  const cellsB = (fb.cells ?? []).find((c) => c.cellKey === SEYDA)?.facts?.length;
  assert.equal(cellsA, cellsB, `A and B hold different fact sets in ${SEYDA} (${cellsA} vs ${cellsB}): they cannot share a phase`);
  // Per cell, not over the region: a phase key is made from one cell's facts, and since finding 1587 every character has its
  // own facts in the two cells next door too (CharGenDisable takes the walls round the prison ship away for each player).
  // Three cells with one shared phase each are 3 in the region (gate 1 on 36aaf16f6, 2026-12-24, was red on that).
  const [perCell, inRegion] = [await metric(ctx, 'omwmp_phase_max_per_cell'), await metric(ctx, 'omwmp_phase_active_peer_phases')];
  ctx.log(`omwmp_phase_max_per_cell = ${perCell} (in the region: ${inRegion})`);
  assert.equal(perCell, 1, `two characters with the same facts in ${SEYDA} must share one peer phase; the fullest cell holds ${perCell}`);
  ctx.log('PASS: a townsperson\'s fight and death are private; two players who both killed him share one world again');
}
