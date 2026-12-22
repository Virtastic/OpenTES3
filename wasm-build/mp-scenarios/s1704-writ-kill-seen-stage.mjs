// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1704 (OT3-1063 finding 398, OT3-1786): A WRIT KILL SEEN BY A WITNESS READS "SEEN" (80), NOT
// "UNSEEN" (90). BILL_MT_WritSaren's OnDeath writes MT_WritSaren 80 when the killer's crime level
// rose (the murder was witnessed) and 90 otherwise. On the peer the victim dies there, and the
// killer's murder bounty (PlayerCrime) must reach A's client before the victim's ActorDeath (which
// runs the OnDeath on A's engine); before OT3-1786 PlayerCrime left the peer after ActorDeath in the
// same frame, so A's OnDeath read the pre-murder crime level and wrote 90 for a witnessed murder.
// Steps (ids and lines from s1162, pinned by server/test/s1162plan.test.ts):
//   1. A and B (a friend, not a party member: nothing is shared) are Morag Tong members (seam);
//      A takes the Saren writ by real dialogue with Eno Hlaalu (10, writ_saren).
//   2. A and B are placed in Saren Manor (seam). A witness: a living NPC of the manor other than
//      Toris Saren, on A's screen; A stands beside it so the murder is in its sight (FINDING if the
//      manor has no other NPC: the scenario then cannot judge, logged, not a pass).
//   3. A kills Toris Saren (hitn: through the peer). A's bounty rises (state.bounty > 0), and A's
//      journal reads MT_WritSaren 80, never 90 (finding 398: 90 = the OnDeath ran before the bounty).
//   4. B, who never struck, gets no bounty and no MT_WritSaren stage.
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, killUntil, standingExpr } from './_phase.mjs';
import { countOf, factionOf, toughen } from './_journey.mjs';
import { converse, findings, pair, reaches, seam, stageNow } from './_trib.mjs';
import { scriptMove } from './_contract.mjs';
import { CELL, ENO, INFO, MANOR, SAREN, TORIS } from './s1162-morag-tong-writ-party.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

const member = async (c) => { const f = await factionOf(c, 'morag tong'); return f !== undefined && f !== null && String(f) !== ''; };
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"')) || 0;

export default async function run(ctx) {
  // Toris dies as A's private copy, and an untagged NPC is no witness of that (mechanicsmanagerimp.cpp
  // canReportCrime, crime-law F6): the "seen" stage 80 cannot be reached here, by design.
  if (process.env.OMW_TRY_UNREACHABLE !== '1') { ctx.log('SKIP: nobody can witness the death of a private copy (canReportCrime, F6), so stage 80 is out of reach; OMW_TRY_UNREACHABLE=1 runs it'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const { a, b } = await pair(ctx, 'mts', CELL);

  // --- 1. members; A takes the writ.
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(ENO), 180_000, `${c.name} sees ${ENO} in "${CELL}"`);
    seam(ctx, c, 'a Morag Tong member by the faction: hook (s485 plays the real join)');
    await c.cmd('faction:morag tong:1');
    for (const until = Date.now() + 30_000; Date.now() < until && !(await member(c));) await ctx.sleep(500);
    assert.ok(await member(c), `${c.name} is not a Morag Tong member after the faction: hook`);
  }
  await converse(ctx, a, ENO, [{ topic: 'toris saren', expectInfo: INFO.take }], { side: 0 });
  await reaches(a, SAREN, 10, `Eno's "toris saren" (INFO ${INFO.take})`);
  assert.ok((await countOf(a, 'writ_saren')) >= 1, 'A holds no writ_saren');

  // --- 2. the manor; a witness.
  for (const c of [a, b]) {
    seam(ctx, c, `the walk to Saren Manor is not played: ${MANOR.line}`);
    await scriptMove(ctx, c, ENO, MANOR.line, MANOR.re, 'placed in Saren Manor');
    await c.waitFor(standingExpr(TORIS), 120_000, `${c.name} sees ${TORIS}`);
  }
  await ctx.sleep(3_000);
  const pa = await probeOf(a);
  const far = (r) => (pa[TORIS] ? Math.hypot(pa[r].x - pa[TORIS].x, pa[r].y - pa[TORIS].y, 4 * (pa[r].z - pa[TORIS].z)) : 0); // same floor first
  const witness = Object.keys(pa).filter((r) => r !== 'player' && r !== TORIS && !pa[r].dead && !/^(rat|scrib|mudcrab)/.test(r)).sort((x, y) => far(x) - far(y))[0];
  if (!witness) { f.add(`no living NPC besides ${TORIS} on A's screen in Saren Manor: no witness, the "seen" stage cannot be judged here`); f.check('s1704'); }
  const w = pa[witness], t = pa[TORIS];
  ctx.log(`witness: "${witness}" at ${Math.round(w.x)},${Math.round(w.y)}`);
  // A between the witness and Toris, close to both, so the blows are in the witness's sight.
  await a.cmd(`snapto:${Math.round((w.x + t.x) / 2)},${Math.round((w.y + t.y) / 2)},${Math.round(Math.max(w.z, t.z) + 8)}`);
  await ctx.sleep(2_000);
  assert.equal(await bountyOf(a), 0, 'A is wanted before the murder');

  // --- 3. the murder.
  await toughen(ctx, a, 3);
  const k = await killUntil(ctx, a, TORIS, { dmg: 60, every: 1_500, budgetMs: 180_000 });
  assert.ok(k.n >= 0, `A never killed ${TORIS} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  for (const until = Date.now() + 30_000; Date.now() < until && ![80, 90].includes(await stageNow(a, SAREN));) await ctx.sleep(1_000);
  const st = await stageNow(a, SAREN), bounty = await bountyOf(a);
  ctx.log(`A killed ${TORIS} in sight of "${witness}": ${SAREN} ${st}, bounty ${bounty}`);
  if (bounty <= 0) { f.add(`the witness "${witness}" did not report the murder (bounty ${bounty}): the scenario cannot judge 80 vs 90`); f.check('s1704'); }
  assert.notEqual(st, 90, `A's murder was witnessed (bounty ${bounty}) but ${SAREN} reads 90 ("unseen"): the OnDeath ran before the murder bounty reached A (finding 398)`);
  assert.equal(st, 80, `A killed ${TORIS} in sight of a witness and ${SAREN} reads ${st}, not 80`);

  // --- 4. B, who never struck.
  assert.equal(await bountyOf(b), 0, 'B, who never struck, got a bounty for A\'s murder');
  assert.equal(await stageNow(b, SAREN), null, `B, who holds no writ, got ${SAREN}`);
  ctx.log(`PASS: a witnessed writ kill reads ${SAREN} 80 with the bounty applied first`);
}
