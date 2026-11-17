// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s660: THE MAIN QUEST'S BACK PATH STARTS WITH A PRIVATE KILL OF VIVEC (OT3-644).
//
// Vanilla lets a player kill Vivec at any time, take Wraithguard from his body and have Yagrum
// Bagarn make it usable (CX_BackPath). In the shared world `vivec_god` is a protected story actor
// and no journal stage ever licenses the blow (OT3-164: "spared"), so the back path could not
// start. Decision (DECISIONS-V2 OT3-644, [phases] storyUnlicensedFork = true, the default): an
// unlicensed blow on a story actor forks into the attacker's own world like a licensed one.
//
//   1. A (no main-quest stage) strikes Vivec once: the peer withholds the blow and asks for the
//      fork ("vivec_god: blow from ... withheld, fight forks"), never "spared"; the server forks
//      (phase.fork refId=vivec_god, attacker A).
//   2. A's next blows land on A's copy until Vivec is dead (or gone) on A's screen; the fork ends
//      with the kill and A holds a `dead` fact on his ref.
//   3. B, beside A the whole time, never saw Vivec lose health or die, still talks to him, holds
//      no fact on him, and the shared world recorded no death of him (no world.kill). B's kill
//      tally did not move.
//   4. LOGGED, NOT ASSERTED (needs a run to know): whether the server filed Wraithguard as A's
//      quest loot from the body (quest.loot_* lines: wraithguard is a quest item vivec_god carries
//      only if the generated content table says so) and whether A's screen showed the essential
//      kill notice. CX_BackPath with Yagrum Bagarn, equipping the fixed Wraithguard, and the death
//      surviving a relog and a restart (s242 covers the dead fact surviving both) are not driven.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Vivec, Palace of Vivec" is a valid ?start= cell and the managed peer anchors it.
//   - the hitn: hook's damage reaches a story original through the same onHit chain as melee
//     (s200 step 4), and a level-1 character with +60 health outlasts Vivec's copy for the four
//     blows of 900 the kill takes (a death of A is reported in the failure text).
// RETAIL DATA + the managed sim peer + TEST_HOOKS.
// FIRST SWEEP (1d545cd5): the fork worked (phase.fork vivec_god, attacker A; A's copy at 2999
// after the 1-point blow), but every 3000-point blow was refused by the server's sanity bound
// (combat.dropped "damage.health over cap": [limits] maxHitDamage = 1000), so Vivec never died;
// and the +400 health raise was refused as one base step (MAX_BASE_STEP 60: "refused base_step:
// implausible"). Now blows of 900 (Vivec has 3000: four do it) and the default +60 raise.
import assert from 'node:assert/strict';
import { raisePool } from './_dayone.mjs';
import { closeAll } from './_dialogue.mjs';
import { BOOT, RETAIL, STEP, acctName, factsOf, hasFact, ownerToken, peerLines, srvEvents, waitSrv } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n[phases]\nstoryUnlicensedFork = true\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const CELL = 'Vivec, Palace of Vivec';
const NPC = 'vivec_god';
const DMG = 900; // under [limits] maxHitDamage (1000), the server's bound on a relayed blow

const probeOf = async (c) => (JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[NPC]) || null;
const deadOrGone = `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}];return !r||r.dead===true;})()`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: CELL };
  const a = await ctx.launchClient('vb-a', '', boot);
  const b = await ctx.launchClient('vb-b', '', boot);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the Palace of Vivec (the managed peer anchors it)`);
    await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}];return !!r&&r.dead!==true;})()`, 120_000,
      `${c.name} sees Vivec standing in "${await c.eval('String(window.omw.state.cell||"")')}"`);
  }
  const token = await ownerToken(ctx);
  await raisePool(a).catch((e) => ctx.log(`  (A's health was not raised: ${e.message})`));
  await ctx.sleep(5_000); // two StoryLicense pushes: the peer maps both avatars and reads `open`
  const hpB0 = (await probeOf(b)).hp;
  const tallyB0 = String(await b.eval('window.omw.state.killCountOf||""'));
  const peerFrom = peerLines(ctx).length;

  // --- 1. one blow: withheld and forked, never spared.
  const forksBefore = srvEvents(ctx, 'phase.fork').length;
  await a.cmd(`hitn:${NPC}:1`);
  let fork;
  try {
    fork = await waitSrv(ctx, 'phase.fork', (ev) => ev.slice(forksBefore).find((e) => String(e.refId).toLowerCase() === NPC), STEP, `A's blow forked ${NPC}`);
  } catch (e) {
    const peer = peerLines(ctx).slice(peerFrom).filter((l) => l.toLowerCase().includes(NPC)).slice(-8).join('\n    ') || 'none';
    throw new Error(`${e.message}\n  peer on ${NPC}:\n    ${peer}\n`
      + '  ("spared a hit" here = the peer did not get StoryLicense open=true, or an engine without OT3-644\'s forkrule.lua)');
  }
  const idA = Number(await a.eval('window.omw.state.playerId'));
  assert.equal(Number(fork.attacker), idA, `the fork's attacker is not A (${fork.attacker} vs ${idA})`);
  ctx.log(`fork ${fork.id}: ${NPC} (${fork.refKey}) in phase ${fork.phase}`);

  // --- 2. A kills their own copy.
  for (let i = 0; i < 12 && !(await a.eval(deadOrGone)); i++) { await a.cmd(`hitn:${NPC}:${DMG}`); await ctx.sleep(1_500); }
  try {
    await a.waitFor(deadOrGone, STEP, 'Vivec is dead on A\'s screen (A\'s own copy)');
  } catch (e) {
    throw new Error(`${e.message}\n  A's bars ${await a.eval('String(window.omw.state.selfStats||"")')}; Vivec on A ${JSON.stringify(await probeOf(a))}`);
  }
  const peerNew = peerLines(ctx).slice(peerFrom);
  assert.equal(peerNew.filter((l) => /story actor vivec_god spared a hit/i.test(l)).length, 0, 'the peer spared an unlicensed blow on Vivec (OT3-644 open licence not applied)');
  await waitSrv(ctx, 'phase.fork_end', (ev) => ev.some((e) => e.id === fork.id && e.why === 'killed'), STEP, `A's fork of ${NPC} ended with the kill`);
  const fa = await factsOf(ctx, token, acctName(ctx, 'vb-a'));
  assert.ok(hasFact(fa, fork.cellKey, fork.refKey, 'dead'), `A holds no dead fact on Vivec: ${JSON.stringify(fa).slice(0, 500)}`);

  // --- 3. B: Vivec untouched, talking, no fact, no shared death, no tally.
  await ctx.sleep(3_000);
  const vb = await probeOf(b);
  ctx.log(`Vivec on B after A's kill: hp=${vb && vb.hp} (before ${hpB0}) dead=${vb && vb.dead}`);
  assert.ok(vb && vb.dead === false, 'Vivec died on the bystander\'s screen: the kill was not private');
  assert.ok(vb.hp >= hpB0, `Vivec lost health on B's screen (${hpB0} -> ${vb.hp})`);
  // vivec_god is a CREA record (OT3-765): the dialogue lock's handler is NPC-only, so no lock is
  // granted for him; the proof that B still talks to the living original is B's own Dialogue
  // window on him (the engine's talk activation of a living creature). The sweep of 58613fc9 failed
  // here only because the dlg: hook took NPC records alone.
  await b.cmd(`dlg:${NPC}`);
  await b.waitFor('String(window.omw.state.uiMode||"") === "Dialogue"', STEP, 'B still talks to Vivec (a Dialogue window opened on B)')
    .catch(async (e) => { throw new Error(`${e.message}\n  B's dialogueLock ${await b.eval('window.omw.state.dialogueLock||""')}; Vivec on B ${JSON.stringify(await probeOf(b))}`); });
  await closeAll(b);
  await b.cmd('dlg:release');
  const fb = await factsOf(ctx, token, acctName(ctx, 'vb-b'));
  assert.ok(!hasFact(fb, fork.cellKey, fork.refKey), `B holds a fact on Vivec: ${JSON.stringify(fb).slice(0, 500)}`);
  assert.equal(srvEvents(ctx, 'world.kill').filter((e) => String(e.refId).toLowerCase() === NPC).length, 0, 'the SHARED world recorded a death of Vivec');
  assert.equal(String(await b.eval('window.omw.state.killCountOf||""')), tallyB0, "B's kill tally moved for A's private kill");

  // --- 4. logged only.
  const loot = srvEvents(ctx, 'quest.corpse_loot').filter((e) => String(e.item).toLowerCase() === 'wraithguard');
  ctx.log(`Wraithguard as A's quest loot from the body: ${loot.length ? JSON.stringify(loot.slice(-2)) : 'no quest.corpse_loot line names it'}`);
  ctx.log(`A's screen, essential-kill notice: ${a.logMatches(/prophecy|sKilledEssential/i).length} line(s)`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: Vivec died for A alone; B keeps him alive and talking');
}
