// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s436: TWO FRIENDS JOIN THE FIGHTERS GUILD TOGETHER and take the same first contract. One
// finishes it and is promoted; the other's contract and rank do not move; a relog keeps both.
// Ticket OT3-158 (audit player-journey-and-test-coverage.md, missing scenario #10); OT3-51
// (per-character journal and faction standing), OT3-155 (a conversation is not a lock),
// OT3-382 (rank is client-declared: the server keeps what each character declared).
// s197 (journals), s202 (shared conversation) and s203 (faction after a relog) each cover one
// piece in Seyda Neen with unrelated quests. This is the guild hall on day one: the same NPC,
// the same faction, the same contract, at the same time.
//
// What it proves:
//   1. Both start in the Balmora Guild of Fighters and talk to Eydis Fire-Eye AT ONCE: both
//      conversations are granted and stay open together.
//   2. Both join (rank 1) and both take the rat contract (fg_rathunt 10) while talking.
//   3. A finishes the contract (100) and is promoted (rank 2). B, standing beside A and not in
//      a party: journal still 10, rank still 1, and no gold appeared in B's pack.
//   4. THE SERVER'S RECORD (players.db) holds A: fg_rathunt 100, rank 2 and B: fg_rathunt 10,
//      rank 1.
//   5. Both log out and in with fresh browsers: each engine shows its own stage and rank.
//   6. B then finishes too (100, rank 2): B's own contract was still open for B, and A's
//      finished state does not change.
// THE HOOKS, plainly: joining, the contract's stages and the promotion are the faction: and
// quest: test hooks (what Eydis's dialogue results do with PCJoinFaction / Journal /
// PCRaiseRank), because no driver can click dialogue topics yet (OT3-404). The conversations
// themselves are real activations (dlg:). The rats are not killed here (s223/s430 cover kill
// credit); this scenario is about who the journal and the rank belong to.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - ?start=Balmora, Guild of Fighters places both players in the hall with Eydis loaded.
//   - the faction: hook's rank numbers are the engine's (1 = joined, 2 = one promotion) and the
//     factions mirror reads "<rank>|<reputation>|<expelled>".
//   - under [limits] harness the server takes the declared ranks without the plausibility
//     check; with production checks the promotion needs its journal cause (the stage-100 write
//     comes first here for that reason).
// SERVER CONFIG: the harness default plus the server's own sim peer (managedPeer: an interior).
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { GOLD, STEP, LONG, countOf, docByGlobal, factionOf, hasExpr, pick, relogFresh, stageOf } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const HALL = 'Balmora, Guild of Fighters', EYDIS = 'eydis fire-eye';
const FACTION = 'fighters guild', CONTRACT = 'fg_rathunt';
const MARK = 'FreedSlavesCounter', MARK_A = 31, MARK_B = 32; // tells the two stored records apart
const rankOf = async (c) => { const f = await factionOf(c, FACTION); return f === undefined ? 0 : Number(String(f).split('|')[0]); };
const lockOf = async (c) => { const raw = await c.eval('window.omw.state.dialogueLock'); return raw ? JSON.parse(raw) : {}; };
async function setRank(ctx, c, rank) {
  await c.cmd(`faction:${FACTION}:${rank}`);
  for (const until = Date.now() + STEP; Date.now() < until;) { if (await rankOf(c) === rank) return; await ctx.sleep(500); }
  throw new Error(`${c.name}: the ${FACTION} rank never read ${rank} (factions mirror: ${JSON.stringify(await factionOf(c, FACTION))})`);
}
async function setStage(c, stage) {
  await c.cmd(`quest:${CONTRACT}:${stage}`);
  await c.waitFor(hasExpr('journalEngine', CONTRACT, stage), STEP, `${c.name}: the journal never read ${CONTRACT} ${stage}`);
}
const stored = (d) => ({ stage: pick(d?.journal ?? {}, CONTRACT), rank: pick(d?.factions ?? {}, FACTION)?.rank ?? 0 });

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: HALL };
  let a = await ctx.launchClient('fg-a', '', boot);
  let b = await ctx.launchClient('fg-b', '', boot);
  for (const [c, mark] of [[a, MARK_A], [b, MARK_B]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: JournalSync consumed`);
    await c.waitFor(`JSON.parse(window.omw.state.cellNpcs||"[]").indexOf(${JSON.stringify(EYDIS)}) >= 0`, LONG, `${c.name}: ${EYDIS} is not in the cell (cellNpcs); the start cell is "${await c.eval('String(window.omw.state.cell||"")')}"`);
    await c.cmd(`gvar:${MARK}:${mark}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: marker global set`);
    assert.equal(await rankOf(c), 0, `${c.name} starts in ${FACTION}`);
  }

  // --- 1. both talk to Eydis at once.
  await Promise.all([a.cmd(`dlg:${EYDIS}`), b.cmd(`dlg:${EYDIS}`)]);
  for (const c of [a, b]) await c.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, `${c.name} was not granted a conversation with ${EYDIS} while the other talks to her`);
  ctx.log('ok: both are talking to Eydis');

  // --- 2. both join and take the same contract.
  for (const c of [a, b]) { await setRank(ctx, c, 1); await setStage(c, 10); }
  assert.equal((await lockOf(a)).granted, true, "A's conversation ended while B joined");
  const goldB = await countOf(b, GOLD);

  // --- 3. A finishes and is promoted; B is untouched.
  await setStage(a, 100);
  await setRank(ctx, a, 2);
  await ctx.sleep(6_000);
  assert.equal(await stageOf(b, CONTRACT), 10, `A finishing the contract moved B's journal to ${await stageOf(b, CONTRACT)} (they are not in a party)`);
  assert.equal(await rankOf(b), 1, `A's promotion moved B's rank to ${await rankOf(b)}`);
  assert.equal(await countOf(b, GOLD), goldB, "B was paid for A's contract");
  for (const c of [a, b]) await c.cmd('dlg:release');

  // --- 4. the server's record.
  const [sa, sb] = [stored(await docByGlobal(ctx, MARK, MARK_A)), stored(await docByGlobal(ctx, MARK, MARK_B))];
  ctx.log(`stored: A ${JSON.stringify(sa)}, B ${JSON.stringify(sb)}`);
  assert.deepEqual(sa, { stage: 100, rank: 2 }, "the server's record of A is not the finished contract at rank 2");
  assert.deepEqual(sb, { stage: 10, rank: 1 }, "the server's record of B is not the open contract at rank 1");

  // --- 5. fresh logins.
  a = await relogFresh(ctx, a, 'fg-a', boot);
  b = await relogFresh(ctx, b, 'fg-b', boot);
  assert.deepEqual({ stage: await stageOf(a, CONTRACT), rank: await rankOf(a) }, { stage: 100, rank: 2 }, 'A came back without the finished contract or the promotion');
  assert.deepEqual({ stage: await stageOf(b, CONTRACT), rank: await rankOf(b) }, { stage: 10, rank: 1 }, "B came back with A's progress, or lost its own");
  ctx.log('ok: both came back with their own contract and rank');

  // --- 6. B's contract was still B's to finish.
  await setStage(b, 100);
  await setRank(ctx, b, 2);
  await ctx.sleep(5_000);
  assert.deepEqual(stored(await docByGlobal(ctx, MARK, MARK_B)), { stage: 100, rank: 2 }, 'B finished its own contract and the server did not keep it');
  assert.deepEqual({ stage: await stageOf(a, CONTRACT), rank: await rankOf(a) }, { stage: 100, rank: 2 }, "B's finish changed A's finished state");
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: both joined, both took the contract, each finished and was promoted on their own, and a relog kept both');
}
