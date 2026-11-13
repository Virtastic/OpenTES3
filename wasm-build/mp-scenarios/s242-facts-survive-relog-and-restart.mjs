// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s242: WHAT MY CHARACTER DID TO THE WORLD IS STILL TRUE AFTER A RELOG AND A SERVER RESTART, AND
// STILL ONLY FOR ME (OT3-278 gate line "relog and server restart keep facts"; facts.ts, fork.ts).
// A per-character fact lives on the character (CellDoc facts), not in a running fork or a peer's
// memory, so neither leaving nor a deploy may bring a dead NPC back -- or kill him for someone else.
//
//   1. B kills a peaceful Seyda Neen townsperson X privately (s207's fork): the fork ends with
//      the kill (phase.fork_end why=killed), B holds `dead` on X (the staff listing, s220's
//      route), X is dead or gone on B's screen and standing on A's.
//   2. RELOG: B closes the tab and comes back on the same account (s203's relog). X is still
//      dead or gone for B; still standing for A.
//   3. SERVER RESTART (SIGTERM, a deploy, s178's ctx.serverRestart; the server's own peer comes
//      back with it): both clients redial and rejoin by themselves. X is still dead or gone for
//      B, still standing for A, and B's fact is still listed (staff log in again: a dashboard
//      session does not outlive the process).
//
// The server's own peer (managedPeer): a restart takes it down and the server brings it back,
// as on the playtest box. RETAIL DATA. Written without a run (OT3-278 follow-up).
import assert from 'node:assert/strict';
import { PEACEFUL, RETAIL, SEYDA, STEP, deadOrGoneExpr, factsOf, hasFact, hitUntil, ownerToken, pickShared, relog, seydaPair,
  srvEvents, standingExpr, waitSrv } from './_phase.mjs';

export const managedPeer = true;
export const timeoutMs = 30 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';

const OWNER_PASS = 'a-long-enough-passphrase'; // _phase.mjs ownerToken's
async function ownerLogin(ctx) {
  const r = await fetch(`http://127.0.0.1:${ctx.serverPort}/admin/api/login`, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: `owner-${ctx.runId}@example.com`, password: OWNER_PASS }) });
  if (r.status !== 200) throw new Error(`the owner could not sign in again after the restart (${r.status}: ${await r.text()})`);
  return (await r.json()).token;
}

async function screens(ctx, a, b, X, when) {
  await b.waitFor(deadOrGoneExpr(X), 60_000, `${when}: "${X}" is dead or gone on B's screen (B's fact)`);
  await a.waitFor(standingExpr(X), 60_000, `${when}: "${X}" stands on A's screen (not A's fact)`);
  ctx.log(`ok (${when}): "${X}" gone for B, standing for A`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await seydaPair(ctx, ['fk-a', 'fk-b']);
  const X = await pickShared(ctx, [a, b], PEACEFUL);
  const nameB = `fk-b-${ctx.runId}`;
  let token = await ownerToken(ctx);

  // --- 1. B's private kill.
  assert.ok(await hitUntil(ctx, b, X, deadOrGoneExpr(X), { budgetMs: 120_000 }) >= 0, `B never killed "${X}"`);
  const fork = await waitSrv(ctx, 'phase.fork_end', (es) => es.find((e) => e.why === 'killed'), STEP, "B's fork ended with the kill");
  const ref = srvEvents(ctx, 'phase.fork').find((e) => e.id === fork.id)?.refKey;
  assert.ok(ref, 'no phase.fork line names the ref B killed');
  await ctx.sleep(6_000); // B's last hook blows drain (s220: a late blow after the kill re-forks)
  assert.ok(hasFact(await factsOf(ctx, token, nameB), SEYDA, ref, 'dead'), `B holds no dead fact on ${ref}`);
  await screens(ctx, a, b, X, 'after the kill');

  // --- 2. relog.
  b = await relog(ctx, b, 'fk-b');
  await screens(ctx, a, b, X, 'after B relogged');

  // --- 3. a server restart, the world kept.
  const before = { a: Number(await a.eval('window.omw.state.reconnectTotal||0')), b: Number(await b.eval('window.omw.state.reconnectTotal||0')) };
  await ctx.serverRestart({ downMs: 4_000 });
  for (const [c, k] of [[a, 'a'], [b, 'b']]) {
    await c.waitFor(`Number(window.omw.state.reconnectTotal || 0) > ${before[k]}`, 60_000, `${c.name} noticed the restart and redialled`);
    await c.waitFor('window.omw.state.state === "Joined"', 180_000, `${c.name} rejoined by itself`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets Seyda Neen again (the server's peer is back)`);
  }
  await screens(ctx, a, b, X, 'after the server restart');
  token = await ownerLogin(ctx);
  const fb = await factsOf(ctx, token, nameB);
  assert.ok(hasFact(fb, SEYDA, ref, 'dead'), `B's dead fact on ${ref} did not survive the restart: ${JSON.stringify(fb).slice(0, 500)}`);
  const fa = await factsOf(ctx, token, `fk-a-${ctx.runId}`);
  assert.ok(!hasFact(fa, SEYDA, ref), `A holds a fact on ${ref} after the restart: ${JSON.stringify(fa).slice(0, 500)}`);

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a private kill stayed true for the killer only, across a relog and a server restart');
}
