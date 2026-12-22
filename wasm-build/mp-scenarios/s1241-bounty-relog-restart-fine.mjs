// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1241: A PRICE ON ONE PLAYER'S HEAD OUTLIVES A RELOG AND A SERVER RESTART, STAYS THAT PLAYER'S,
// AND IS PAID OFF IN GOLD AT A GUARD (OT3-1030, the "crime, bounty, guards, paying fines" system).
// s182 and s652 end a bounty with the jail; s652 relogs a wanted player, but nothing restarted the
// server under a bounty (the record is doc.bounty, the live figure player.bounty: OT3-51, OT3-115)
// and nobody had ever PAID a fine: the guard's "Pay Gold." choice (Morrowind.esm Greeting 0, class
// Guard: "You violated the law ... Pay the court %PCCrimeLevel gold", Choice "Pay Gold." 1), whose
// answer runs `Player->RemoveItem Gold_001 GetPCCrimeLevel | SetPCCrimeLevel 0 | PayFine`.
//
//   1. A and B in Seyda Neen with 200 gold each (the server has seen it); both start clean.
//   2. A becomes wanted for BOUNTY (60) (bounty:, the engine's crime level: the claim a theft or a
//      trespass makes, quest.crime_client_report); B stays at 0; A's stored record says 60.
//   3. A RELOGS: still wanted for 60 on A's engine; B still 0.
//   4. A SERVER RESTART (SIGTERM; both rejoin by themselves): A still wanted for 60, B 0, and the
//      stored records agree.
//   5. A pays at an imperial guard through the real dialogue (A talks to the guard: a turn-in,
//      "Pay Gold." 5, CrimeGoldTurnIn = 54; a guard that came to arrest A on its own is answered in
//      its arrest conversation, "Pay Gold." 1, 60): A's bounty goes to 0 on the engine and on the
//      server (no crime_drop_refused), A's gold falls by exactly that fine, the peer hears CrimeCleared (the guards forgive A); B's gold and bounty do not move.
//   6. A RELOGS AGAIN: the paid crime does not come back and the gold stays paid.
//   7. No refusal, anomaly, rubber-band or kick naming either player; no Lua errors.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - with 200 gold and a 60 bounty the guard's greeting offers "Pay Gold." (PCHasTurnIn when A
//     talks, PCHasCrimeGold when the guard arrests: confirmed on 91d737a5, choices [5,2,3]);
//   - a peer guard that arrests A opens the conversation on A's client (s652's "a guard may come
//     for A by itself"), and the bot answers a forced greeting's choice (QUESTBOT.md);
//   - a 60 bounty does not make the guards attack (iCrimeThreshold 1000): they arrest.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, bounty:, give:, gvar:). Unrun at commit time.
// Scenario only: no client Lua or engine change, no rebake.
import assert from 'node:assert/strict';
import { RETAIL, STEP, peerLines, relog, seydaPair, srvEvents } from './_phase.mjs';
import { GOLD } from './_journey.mjs';
import { choose, closeAll, dialogueOf, goldOf, talkTo } from './_dialogue.mjs';
import { uiModeOf } from './_dayone.mjs';
import { bountyOf, markAs, nameOf, noiseFor, recordUntil, restartAndRejoin, invCount } from './_systems.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

export const GUARD = 'imperial guard';
export const BOUNTY = 60;
export const PAY = 1; // Choice "Pay Gold." 1: the ARREST greeting (the guard is Alarmed: it came for A)
// OT3-1467: a player who walks up and talks to a guard is not arrested, they TURN THEMSELVES IN:
// the guard is not Alarmed, so the arrest lines (filter Alarmed == 1) fail and the next match is
// "Since you turned yourself in voluntarily ... Pay %CrimeGoldTurnIn gold" (INFO
// 28453202671042816107, PCHasTurnIn == 1), whose menu is "Pay Gold." 5, "Go to Jail." 2,
// "Resist Arrest." 3 -- the choices=[5,2,3] of 91d737a5 and 2cdbf4ea. Vanilla, and the cheaper fine.
export const PAY_TURNIN = 5;
export const TURNIN_MULT = Math.fround(0.9); // GMST fCrimeGoldTurnInMult (Morrowind.esm, a float)
/** The gold a "Pay Gold." choice takes: the whole bounty (1), or CrimeGoldTurnIn (5): the engine's
 *  static_cast<int>(bounty * fCrimeGoldTurnInMult), at least 1 (World::updateDialogueGlobals). */
export function fineFor(bounty, choice) {
  if (choice !== PAY_TURNIN) return bounty;
  return bounty > 0 ? Math.max(1, Math.trunc(Math.fround(bounty * TURNIN_MULT))) : 0;
}
/** Which "Pay Gold." the menu offers: 1 (arrest) or 5 (turn-in), else null. */
export const payChoiceOf = (choices) => [PAY, PAY_TURNIN].find((n) => (choices ?? []).map(Number).includes(n)) ?? null;
// Greeting 0, class Guard, the answers to "Pay Gold.": the fine (GetPCCrimeLevel) or, for a
// player who turned themselves in, the reduced one (CrimeGoldTurnIn). Both end SetPCCrimeLevel 0.
export const PAY_INFOS = ['2768210666929210763', '1553958902285827759'];
export const MA = 1241, MB = 1242;

const storedBounty = (d) => Number(d?.bounty ?? 0);

/** A pays its fine: in the arrest conversation a guard opened, or by talking to one (a turn-in).
 *  Resolves with the bot's report and the gold that choice takes. */
async function payFine(ctx, c) {
  if (/^Dialogue$/i.test(await uiModeOf(c))) {
    ctx.log(`  ${c.name}: a conversation is already open (a guard came to arrest): answering it`);
  } else {
    // Seyda Neen's three imperial guards walk their rounds: one can outpace an approach (91d737a5:
    // 220 u ahead after three snaps and a warp). Another try re-aims at the nearest one.
    for (let i = 0; ; i++) {
      try { await talkTo(ctx, c, GUARD, { side: i }); break; } catch (e) {
        if (i >= 2 || !/could not get within/.test(String(e?.message))) throw e;
        ctx.log(`  (${c.name}: ${e.message}: trying again)`);
      }
    }
  }
  const offered = (await dialogueOf(c))?.choices ?? [];
  const pay = payChoiceOf(offered);
  assert.ok(pay != null, `the guard offered no "Pay Gold." (choices ${JSON.stringify(offered)}): A's gold or bounty did not reach the dialogue globals`);
  const r = await choose(c, pay, { expectInfo: PAY_INFOS });
  await closeAll(c);
  return { r, fine: fineFor(BOUNTY, pay), pay };
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await seydaPair(ctx, ['bn-a', 'bn-b']);
  const names = [nameOf(ctx, 'bn-a'), nameOf(ctx, 'bn-b')];

  // --- 1. clean, with gold.
  for (const [c, m] of [[a, MA], [b, MB]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await markAs(c, m);
    assert.equal(await bountyOf(c), 0, `${c.name} starts wanted`);
    await c.cmd('give:gold_100');
    await c.cmd('give:gold_100');
  }
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${c.name}'s gold`);
  }
  const gold0 = { a: await goldOf(a), b: await goldOf(b) };
  assert.ok(gold0.a >= 200 && gold0.b >= 200, `the gold did not arrive (A ${gold0.a}, B ${gold0.b})`);
  await recordUntil(ctx, MA, (d) => invCount(d, GOLD) === gold0.a);

  // --- 2. A is wanted.
  await a.cmd(`bounty:${BOUNTY}`);
  await a.waitFor(`window.omw.state.bounty === "${BOUNTY}"`, STEP, `A is wanted for ${BOUNTY}`);
  let dA = await recordUntil(ctx, MA, (d) => storedBounty(d) === BOUNTY);
  assert.equal(storedBounty(dA), BOUNTY, `A's stored bounty is ${storedBounty(dA)}, not ${BOUNTY}`);
  await ctx.sleep(3_000);
  assert.equal(await bountyOf(b), 0, 'A\'s crime put a price on B\'s head');
  assert.equal(storedBounty(await recordUntil(ctx, MB, () => true, 0)), 0, 'B\'s stored record holds A\'s bounty');
  ctx.log(`ok: A wanted for ${BOUNTY}, B clean`);

  // --- 3. A relogs.
  a = await relog(ctx, a, 'bn-a');
  await a.waitFor(`window.omw.state.bounty === "${BOUNTY}"`, STEP, `A is still wanted for ${BOUNTY} after the relog`);
  assert.equal(await bountyOf(b), 0, 'B became wanted across A\'s relog');
  ctx.log('ok: the bounty came back with A\'s relog');

  // --- 4. the server restarts.
  await restartAndRejoin(ctx, [a, b]);
  await a.waitFor(`window.omw.state.bounty === "${BOUNTY}"`, STEP, `A is still wanted for ${BOUNTY} after the restart`)
    .catch(async (e) => { throw new Error(`${e.message} (bounty mirror "${await a.eval('window.omw.state.bounty||""')}")`); });
  assert.equal(await bountyOf(b), 0, 'B became wanted across the restart');
  assert.equal(storedBounty(await recordUntil(ctx, MA, (d) => storedBounty(d) === BOUNTY, 10_000)), BOUNTY, 'A\'s stored bounty after the restart');
  assert.equal(storedBounty(await recordUntil(ctx, MB, () => true, 0)), 0, 'B\'s stored bounty after the restart');
  ctx.log('ok: the bounty survived the restart, on A only');

  // --- 5. A pays the fine at a guard.
  const goldA = await goldOf(a), goldB = await goldOf(b);
  const refused0 = srvEvents(ctx, 'quest.crime_drop_refused').length;
  const cleared0 = peerLines(ctx).filter((l) => l.includes('[mp] peer CrimeCleared')).length;
  const { r, fine, pay } = await payFine(ctx, a);
  ctx.log(`  A paid (choice ${pay}, fine ${fine}): INFO ${r.info}, goldDelta ${r.goldDelta}`);
  await a.waitFor('window.omw.state.bounty === "0"', STEP, 'A\'s bounty went to 0 on the server after the fine')
    .catch(async (e) => {
      const refused = srvEvents(ctx, 'quest.crime_drop_refused').slice(refused0).map((x) => JSON.stringify(x)).join(' | ') || 'none';
      throw new Error(`${e.message} (bounty mirror "${await a.eval('window.omw.state.bounty||""')}"; refused drops: ${refused})`);
    });
  await ctx.sleep(5_000);
  assert.equal(await goldOf(a), goldA - fine, `A paid ${goldA - await goldOf(a)} gold, the fine was ${fine}`);
  assert.equal(srvEvents(ctx, 'quest.crime_drop_refused').slice(refused0).length, 0, 'the server refused the paid fine');
  dA = await recordUntil(ctx, MA, (d) => storedBounty(d) === 0 && invCount(d, GOLD) === goldA - fine);
  assert.equal(storedBounty(dA), 0, `A's stored bounty after paying is ${storedBounty(dA)}`);
  assert.equal(invCount(dA, GOLD), goldA - fine, `A's stored gold after paying is ${invCount(dA, GOLD)}, not ${goldA - fine}`);
  for (const until = Date.now() + STEP; Date.now() < until && peerLines(ctx).filter((l) => l.includes('[mp] peer CrimeCleared')).length <= cleared0;) await ctx.sleep(1_000);
  assert.ok(peerLines(ctx).filter((l) => l.includes('[mp] peer CrimeCleared')).length > cleared0, 'the peer never heard CrimeCleared for A\'s paid fine (its guards would keep hunting A)');
  assert.equal(await goldOf(b), goldB, 'B paid towards A\'s fine');
  assert.equal(await bountyOf(b), 0, 'B is wanted after A paid');
  ctx.log(`ok: A paid ${fine} at a guard; bounty 0 everywhere; B untouched`);

  // --- 6. A relogs: the paid crime stays paid.
  a = await relog(ctx, a, 'bn-a');
  await ctx.sleep(4_000);
  assert.equal(await bountyOf(a), 0, 'the paid crime came back with the relog');
  assert.equal(await goldOf(a), goldA - fine, 'the fine was given back (or taken twice) by the relog');

  // --- 7. quiet.
  const noise = noiseFor(ctx, names);
  assert.deepEqual(noise.map((e) => e.event), [], `the server objected: ${JSON.stringify(noise).slice(0, 800)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a bounty stayed on its player through a relog and a restart, and paying it at a guard cleared it for good');
}
