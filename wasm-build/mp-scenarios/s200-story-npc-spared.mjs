// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s200: THE PLAYER AHEAD CANNOT TAKE FARGOTH AWAY FROM THE PLAYER BEHIND (OT3-164, OT3-155;
// gate module 14 "grief locks", QA-PLAYTEST-V2 section 1). In one shared world a player who
// finished a quest could kill its NPC -- or stand in his dialogue -- and the next player's
// story was over. v2's answers, each asserted here on the real path:
//
//   1. STORY ACTORS TAKE NO PLAYER DAMAGE WITHOUT A LICENCE (OT3-164). The server pushes the
//      peer a StoryLicense every 2 s (server.ts pushStoryLicence, content-table storyActors:
//      Fargoth is one, licensed by no quest). A, who has FINISHED MS_FargothRing, hits Fargoth
//      five times. Each blow reaches the peer that holds him (its "CombatHit on peer ... fargoth"
//      line), the peer's veto spares it (companion.lua: "story actor fargoth spared a hit"), and
//      on B's screen -- the holder's mirrored health -- Fargoth neither loses health nor dies.
//   2. NOBODY LOCKS HIM (OT3-155): while A holds a conversation with Fargoth, B (behind, at
//      stage 10) is granted one too.
//   3. B's journal is untouched by A's being done (OT3-51).
//   4. A LICENSED FIGHT FORKS INTO THE KILLER'S PHASE (OT3-269, replacing OT3-164's respawning
//      shared death). The licence comes from the game data's kill stages (scan-quests.mjs
//      story-kills.json). Retail has no stage that needs Fargoth dead, so this scenario hands the
//      server a one-line table (OMW_PHASE_TABLES) saying the death reaches ms_fargothring 100: B,
//      on the quest at 10, is licensed; A, at 100, is not (step 1 still holds). B's FIRST blow is
//      withheld on the peer ("fargoth: blow from ... withheld, fight forks") and the server forks
//      (phase/fork.ts): B gets a phase of their own with a variant of Fargoth (variants.lua
//      "variant ... standing up"), and B's next blows land on it. Fargoth dies on B's screen;
//      on A's -- standing beside B -- he never loses health, never dies, and still talks to A.
//
// The hit is the hitn: test hook: real melee on the peer is the avatar's own swing (Phase 4C),
// and the hook's blow rides the relay to the same onHit handler chain the veto sits in, with the
// server-stamped attacker mapped to A's avatar (combat.lua attackInfoFrom).
// RETAIL DATA + a simulating sim peer required.
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Step 4's licence: a kill-stage table as the image build writes it, for this run's server only.
const PHASE = mkdtempSync(join(tmpdir(), 's200-phase-'));
writeFileSync(join(PHASE, 'story-kills.json'), JSON.stringify({ fargoth: [{ quest: 'ms_fargothring', index: 100, source: 's200' }] }));
export const serverEnv = { OMW_PHASE_TABLES: PHASE };
// OT3-644: step 1 is the spare rule, which is now [phases] storyUnlicensedFork = false (the default
// forks an unlicensed blow into the attacker's own world: s660).
export const serverRules = '\n[phases]\nstoryUnlicensedFork = false\n';
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
const NPC = 'fargoth';
const QUEST = 'ms_fargothring';
const HITS = 5, DMG = 40; // 200 damage: several times a level-2 bosmer's health

const probeOf = async (c) => (JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[NPC]) || null;
const stageExpr = (stage) =>
  `Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(QUEST)}&&v===${stage})`;

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('story-a', '', BOOT);
  const b = await ctx.launchClient('story-b', '', BOOT);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors (the peer holds Seyda Neen)`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]`, 60_000, `${c.name} sees Fargoth`);
  }
  // A is done with Fargoth's story; B has just started it.
  await a.cmd(`quest:${QUEST}:100`);
  await b.cmd(`quest:${QUEST}:10`);
  await a.waitFor(stageExpr(100), STEP, 'A finished the quest');
  await b.waitFor(stageExpr(10), STEP, 'B at stage 10');
  await ctx.sleep(5_000); // two StoryLicense pushes: the peer maps both avatars

  // --- 1. A hits him; the peer spares him.
  const hp0 = (await probeOf(b)).hp;
  ctx.log(`Fargoth on B before: hp=${hp0} dead=${(await probeOf(b)).dead}`);
  assert.ok(hp0 > 0, 'Fargoth must be alive with a known health to start');
  const peerLinesBefore = ctx.peerLogTail(200_000).split(String.fromCharCode(10)).length;
  for (let i = 0; i < HITS; i++) { await a.cmd(`hitn:${NPC}:${DMG}`); await ctx.sleep(1_000); }
  await ctx.sleep(4_000);
  const peerNew = ctx.peerLogTail(200_000).split(String.fromCharCode(10)).slice(peerLinesBefore);
  const arrived = peerNew.filter((l) => /CombatHit on peer: .*resolved=fargoth/i.test(l));
  const spared = peerNew.filter((l) => /story actor fargoth spared a hit/i.test(l));
  ctx.log(`peer: ${arrived.length} CombatHit(s) on Fargoth arrived, ${spared.length} spared`);
  assert.ok(arrived.length > 0, `none of A's ${HITS} hits reached the peer holding Fargoth (hitFwd on A: ${await a.eval('window.omw.state.hitFwd')}) -- nothing was measured`);
  // The two lines are counted from the peer's log window, which can cut between a hit's two
  // lines (run 3, 2026-11-12: arrived 4, spared 5): a hit that arrived unspared is the failure.
  assert.ok(spared.length >= arrived.length, `every hit on Fargoth must be spared by the peer's OT3-164 veto (arrived ${arrived.length}, spared ${spared.length})`);
  const after = await probeOf(b);
  ctx.log(`Fargoth on B after ${HITS}x${DMG}: hp=${after.hp} dead=${after.dead}`);
  assert.equal(after.dead, false, 'a player ahead killed a story actor (OT3-164)');
  assert.ok(after.hp >= hp0, `Fargoth lost health to an unlicensed player (${hp0} -> ${after.hp})`);
  ctx.log('ok: the player ahead could not hurt Fargoth');

  // --- 2. A talks to him; B still can.
  await a.cmd(`dlg:${NPC}`);
  await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'A is talking to Fargoth');
  await b.cmd(`dlg:${NPC}`);
  await b.waitFor('(window.omw.state.dialogueLock||"") !== ""', STEP, 'B got an answer');
  await b.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'B is granted a conversation while A holds one (OT3-155)');
  assert.equal(JSON.parse(await a.eval('window.omw.state.dialogueLock')).granted, true, "B's conversation ended A's");
  ctx.log('ok: both talk to Fargoth at once');

  // --- 3. B's story is still B's.
  await ctx.sleep(2_000);
  assert.equal(await b.eval(stageExpr(10)), true, "A's finished quest moved B's journal");
  await a.cmd('dlg:release'); await b.cmd('dlg:release');

  // --- 4. B's quest calls for the kill (the table above): the fight forks into B's phase.
  await ctx.sleep(3_000);
  const hpA4 = (await probeOf(a)).hp;
  const peerBefore4 = ctx.peerLogTail(200_000).split(String.fromCharCode(10)).length;
  // DEAD OR GONE on B's screen: the fork's end writes B's `dead` fact, and its delta can hide the
  // body before a probe tick shows the corpse (applyViewerFacts: a dead fact is a hidden ref).
  const deadOrGoneB = `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}];return !r||r.dead===true;})()`;
  const tallyA4 = String(await a.eval('window.omw.state.killCountOf||""'));
  for (let i = 0; i < HITS * 3 && !(await b.eval(deadOrGoneB)); i++) { await b.cmd(`hitn:${NPC}:${DMG}`); await ctx.sleep(1_500); }
  await b.waitFor(deadOrGoneB, STEP, 'Fargoth died on B\'s screen (B, on the quest below the kill stage, fought their own copy)');
  const peer4 = ctx.peerLogTail(200_000).split(String.fromCharCode(10)).slice(peerBefore4);
  assert.equal(peer4.filter((l) => /story actor fargoth spared a hit/i.test(l)).length, 0, "the licensed player's hits were spared");
  assert.ok(peer4.some((l) => /fargoth: blow from .* withheld, fight forks/i.test(l)), "B's first blow was not withheld for the fork");
  assert.ok(peer4.some((l) => /variant c:\d+:\d+\|f[0-9a-f]+ of fargoth standing up/i.test(l)), 'no variant of Fargoth stood up in B\'s phase');
  // The server's side of the same fight: ONE fork, B's, for Fargoth, ended by the kill; the shared
  // world recorded no death of him (no world.kill), and A's tally did not move.
  const srv = String(ctx.serverLogTail(400_000)).split(String.fromCharCode(10));
  const ev = (name) => srv.filter((l) => l.includes(`"event":"${name}"`)).map((l) => { try { return JSON.parse(l.slice(l.indexOf('{'))); } catch { return {}; } });
  const forks = ev('phase.fork').filter((e) => e.refId === NPC);
  const idB = Number(await b.eval('window.omw.state.playerId'));
  assert.equal(forks.length, 1, `exactly one fork of Fargoth expected (B's): ${JSON.stringify(forks)}`);
  assert.equal(Number(forks[0].attacker), idB, `the fork's attacker is not B (${forks[0].attacker} vs ${idB})`);
  assert.ok(ev('phase.fork_end').some((e) => e.id === forks[0].id && e.why === 'killed'), "B's fork did not end with the kill (phase.fork_end why=killed)");
  assert.equal(ev('world.kill').filter((e) => String(e.refId).toLowerCase() === NPC).length, 0, 'the SHARED world recorded a death of Fargoth (world.kill)');
  assert.equal(String(await a.eval('window.omw.state.killCountOf||""')), tallyA4, "A's kill tally moved for B's private kill");
  ctx.log('ok: the licensed player\'s fight forked and they killed their own Fargoth');
  // A, beside B the whole time: Fargoth never took a blow, never died, and still talks to A.
  await ctx.sleep(3_000);
  const a4 = await probeOf(a);
  ctx.log(`Fargoth on A after B's fight: hp=${a4 && a4.hp} dead=${a4 && a4.dead}`);
  assert.ok(a4 && a4.dead === false, 'Fargoth died on the bystander\'s screen: the fight was not private (OT3-269)');
  assert.ok(a4.hp >= hpA4, `Fargoth lost health on A's screen (${hpA4} -> ${a4.hp})`);
  await a.cmd(`dlg:${NPC}`);
  await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'A still talks to Fargoth after B killed theirs');
  await a.cmd('dlg:release');
  ctx.log('ok: the bystander keeps an untouched Fargoth');
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the player ahead can neither kill nor monopolise the story NPC; the player whose quest needs the kill kills their own');
}
