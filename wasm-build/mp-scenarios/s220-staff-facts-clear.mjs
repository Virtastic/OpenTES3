// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s220: STAFF CAN GIVE A PLAYER THEIR NPC BACK, LIVE (OT3-277, phase/factadmin.ts, `/facts` in
// core/admin.ts). "The NPC is gone for me": the fact lives on the character, and a staff clear goes
// through phaseFacts.clear, so an ONLINE player's screen changes at once (a fact delta) with no
// disconnect and no relog.
//
//   1. B kills a peaceful townsperson X (a private fight, s207): B holds dead:X and X is gone from
//      B's screen.
//   2. Staff (this server's first-run owner, through POST /admin/api/command -- the one door
//      operator commands use) lists B's facts (`/facts <B>`: dead on X) and clears that one
//      (`/facts <B> clear -2,-9 <ref> -- <reason>`); the server logs admin.facts_cleared.
//   3. X stands on B's screen again within 10 s; B never left Joined and never reconnected.
import assert from 'node:assert/strict';
import { PEACEFUL, RETAIL, SEYDA, STEP, deadOrGoneExpr, deadExpr, factsOf, goneExpr, hasFact, hitUntil, ownerToken, pickShared, seydaPair,
  srvEvents, staffCommand, standingExpr, waitSrv } from './_phase.mjs';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['fc-a', 'fc-b']);
  const X = await pickShared(ctx, [a, b], PEACEFUL);
  const nameB = `fc-b-${ctx.runId}`;
  const token = await ownerToken(ctx);

  // --- 1. B's private kill.
  assert.ok(await hitUntil(ctx, b, X, deadOrGoneExpr(X), { budgetMs: 120_000 }) >= 0, `B never killed "${X}"`);
  const fork = await waitSrv(ctx, 'phase.fork_end', (es) => es.find((e) => e.why === 'killed'), STEP, "B's fork ended with the kill");
  const ref = srvEvents(ctx, 'phase.fork').find((e) => e.id === fork.id)?.refKey;
  assert.ok(ref, 'no phase.fork line names the ref B killed');
  await b.waitFor(deadOrGoneExpr(X), STEP, `"${X}" is dead or gone on B's screen`);
  // Let B's last blows drain first. hitUntil checks B's screen, which lags the kill, so it can send
  // one more hitn: after the variant died; that blow reaches the server ~1 s later (dropped
  // absent_in_phase while B is dead-phased). Cleared before it lands, it meets the restored
  // original and FORKS again (run target-2: a CombatHit at 22.32 s, 0.7 s after the clear, wrote a
  // fresh `forked` fact, so "B still holds a fact" failed). The race is the hook's, not the clear's.
  await ctx.sleep(6_000);
  const fb = await factsOf(ctx, token, nameB);
  assert.ok(hasFact(fb, SEYDA, ref, 'dead'), `B holds no dead fact on ${ref}: ${JSON.stringify(fb).slice(0, 500)}`);

  // --- 2. staff list + clear.
  const listed = await staffCommand(ctx, token, `/facts ${nameB}`);
  ctx.log(`/facts ${nameB} -> ${JSON.stringify(listed).slice(0, 400)}`);
  assert.ok(JSON.stringify(listed).includes(ref), `the staff listing of B's facts does not show ${ref}`);
  const reconnects0 = String(await b.eval('window.omw.state.reconnectTotal||"0"'));
  const cleared = await staffCommand(ctx, token, `/facts ${nameB} clear ${SEYDA} ${ref} -- s220: player reports the NPC missing`);
  ctx.log(`/facts clear -> ${JSON.stringify(cleared).slice(0, 400)}`);
  assert.equal(cleared.status, 200, `the command route answered ${cleared.status}`);
  await waitSrv(ctx, 'admin.facts_cleared', (es) => es.find((e) => String(e.what).includes(ref)), STEP, 'the clear was audited (admin.facts_cleared)');

  // --- 3. live on B's screen.
  await b.waitFor(standingExpr(X), 10_000, `"${X}" stands on B's screen again after the staff clear (no relog)`);
  assert.equal(await b.eval('window.omw.state.state'), 'Joined', 'B left Joined during the clear');
  assert.equal(String(await b.eval('window.omw.state.reconnectTotal||"0"')), reconnects0, 'B reconnected during the clear');
  const after = await factsOf(ctx, token, nameB);
  assert.ok(!hasFact(after, SEYDA, ref), `B still holds a fact on ${ref} after the clear (a later phase.fork on it: ${JSON.stringify(srvEvents(ctx, 'phase.fork').filter((e) => e.refKey === ref && e.id !== fork.id))}): ${JSON.stringify(after).slice(0, 500)}`);
  assert.equal(await a.eval(standingExpr(X)), true, `"${X}" is not standing on A's screen`);
  // OT3-278 probe: the restored NPC is the content one, enabled and as peaceful as A's copy (not a
  // hostile fork left behind).
  const [rb, ra] = [JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[X], JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'))[X]];
  assert.ok(rb && rb.enabled === true && typeof rb.fight === 'number' && rb.fight === ra?.fight,
    `"${X}" came back on B's screen but not as A's peaceful copy: B=${JSON.stringify(rb)} A=${JSON.stringify(ra)}`);
  ctx.log('PASS: a staff /facts clear brought the NPC back on the online player\'s screen at once, without a disconnect');
}
