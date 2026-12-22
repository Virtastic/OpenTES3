// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1630 (OT3-1063 finding 210, OT3-1696): AN ESCORT COPY FOLLOWS THE CHARACTER, NOT THE SESSION.
// A and B party in Seyda Neen (social:). A asks a phase-relevant NPC to escort them (s340's
// escort: chain); the server forks A's private copy, shared with B (phase.escort). Then:
//   1. A LOGS OUT while B stands by. Within 10 s the server hands the copy to B (phase.escort_rebound,
//      player = B's id); it is not ended, and it leads B on (at least 100 u nearer the destination).
//   2. A LOGS IN AGAIN, a new session id. The escort is A's: the copy goes back to A, under the NEW
//      session (finding 741: within a sweep or two of A being beside it, B still there).
//   3. B LOGS OUT. The copy is still A's, not ended, and it leads A on.
// Before 502cad277 the copy kept following A's dead session id and stood frozen in every beat.
// The guide walks up to 480 u ahead of its charge and waits there, so each beat costs about 400 u of
// the 1500 u road: the walkers start behind it, or it arrives before the last beat.
import assert from 'node:assert/strict';
import { pickUntil } from './_probe.mjs';
import { FARGOTH, VODUNIUS, srvEvents } from './_phase.mjs';
import { joinFresh } from './_journey.mjs';

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
const acct = (ctx, label) => `${label}-${ctx.runId}`;
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const dist2 = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const DEST = { x: -12288, y: -69632, z: 87 }; // s123/s340's dry spawn point
const PICK = [VODUNIUS.id, FARGOTH.id]; // the phase-relevant walkers of Seyda Neen (phase-refs.json): any other NPC gets no private copy

/** c walks on with the guide, and the copy must get `want` u nearer DEST on c's screen within `ms`
 *  (or arrive). An AiEscort copy never comes to its charge: it walks to DEST while the charge is
 *  within about 450 u and stands otherwise, so c strides after it, behind it (s340). */
async function leads(ctx, c, rec, ms, why, want = 100) {
  let q0; // read until it stands still: a copy just handed over may still pop to its place
  for (const until = Date.now() + 30_000; Date.now() < until;) {
    const r = (await probeOf(c))[rec], still = r && q0 && dist2(r, q0) < 30;
    q0 = r ?? q0;
    if (still) break;
    await ctx.sleep(1_500);
  }
  assert.ok(q0, `${why}: "${rec}" is not on ${c.name}'s screen`);
  const behind = (q, k) => { const dx = q.x - DEST.x, dy = q.y - DEST.y, l = Math.hypot(dx, dy) || 1; return { x: q.x + dx * k / l, y: q.y + dy * k / l }; };
  let q = q0, stood = null, gained = 0;
  for (const until = Date.now() + ms; Date.now() < until;) {
    q = (await probeOf(c))[rec] ?? q;
    gained = dist2(q0, DEST) - dist2(q, DEST);
    if (gained >= want || dist2(q, DEST) < 300) break;
    if (!stood || dist2(q, stood) >= 330) {
      let land = behind(q, 100);
      for (let k = 100; stood && k <= 220 && dist2(land, stood) < 300; k += 30) land = behind(q, k);
      stood = land;
      await c.cmd(`snapto:${Math.round(land.x)},${Math.round(land.y)},${Math.round(q.z + 8)}`);
    }
    await ctx.sleep(2_000);
  }
  ctx.log(`${why}: "${rec}" led ${c.name} ${Math.round(gained)} u toward the destination (${Math.round(dist2(q, DEST))} u left)`);
  assert.ok(gained >= want || dist2(q, DEST) < 300, `${why}: "${rec}" got only ${Math.round(gained)} u nearer the destination in ${ms / 1000} s with ${c.name} beside it: the copy does not follow ${c.name}'s session (finding 210)`);
}

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await Promise.all([ctx.launchClient('sc-a', '', BOOT), ctx.launchClient('sc-b', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);

  await a.cmd(`social:PartyInvite:${acct(ctx, 'sc-b')}`);
  await a.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'`, 30_000, 'the party invite was answered');
  assert.ok(JSON.parse(await a.eval('window.omw.state.socialResult')).ok, 'PartyInvite refused');
  await b.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, 30_000, 'B saw the invite');
  await b.cmd(`social:PartyAccept:${JSON.parse(await b.eval("window.omw.state.partyInvites||'[]'"))[0].acct}`);
  await ctx.sleep(3_000);

  // A recruits a phase-relevant NPC both see, far enough from DEST for three walks.
  const { found: rec, probes: [pa] } = await pickUntil(ctx, () => Promise.all([probeOf(a), probeOf(b)]),
    (pa, pb) => PICK.find((r) => pa[r] && pb[r] && !pa[r].dead && dist2(pa[r], DEST) > 1_300), 120_000);
  assert.ok(rec, `need one of ${PICK.join(', ')} visible to both, over 1300 u from the destination`);
  const s = pa[rec];
  // Both behind him on his road (away from DEST), 80 u apart.
  const l = dist2(s, DEST) || 1, ux = (s.x - DEST.x) / l, uy = (s.y - DEST.y) / l;
  await a.cmd(`snapto:${Math.round(s.x + 90 * ux)},${Math.round(s.y + 90 * uy)},${Math.round(s.z + 8)}`);
  await b.cmd(`snapto:${Math.round(s.x + 90 * ux - 80 * uy)},${Math.round(s.y + 90 * uy + 80 * ux)},${Math.round(s.z + 8)}`);
  await ctx.sleep(4_000);
  await a.cmd(`dlg:${rec}`);
  await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `A: the dialogue lock on "${rec}" was granted`);
  await ctx.sleep(500);
  await a.cmd(`escort:${rec}:${DEST.x},${DEST.y},${DEST.z}`);
  await a.waitFor('/^sent:/.test(window.omw.state.followClaim||"")', 30_000, 'A: the escort claim went out');
  await a.cmd('dlg:release');
  await ctx.sleep(3_000);
  // By the player who asked: the event's refKey is the content key (c:N:N), never the record's name.
  const claimant = String(await a.eval('window.omw.state.playerId||""'));
  const started = srvEvents(ctx, 'phase.escort', 1e9).filter((e) => String(e.player) === claimant);
  assert.ok(started.length, `"${rec}" got no phase.escort fork: pick a phase-relevant NPC`);
  const { id: escId, members } = started[started.length - 1];
  assert.equal(members, 2, `B does not share A's escort (${JSON.stringify(started[started.length - 1])})`);
  const since = (event, t) => srvEvents(ctx, event, 1e9).filter((e) => Date.parse(e.ts) >= t);

  const rebound = async (t, player, ms) => {
    for (const until = Date.now() + ms; ;) {
      const hit = since('phase.escort_rebound', t).find((e) => e.id === escId && String(e.player) === player);
      if (hit || Date.now() > until) return hit;
      await ctx.sleep(500);
    }
  };
  const lines = (t) => JSON.stringify(['phase.escort_rebound', 'phase.escort_rejoined', 'phase.escort_end', 'phase.escort_resumed', 'phase.escort_stale'].flatMap((n) => since(n, t)));
  const notEnded = (t, when) => assert.equal(since('phase.escort_end', t).filter((e) => e.id === escId).length, 0, `the copy was ended ${when}: ${lines(t)}`);

  // Beat 1: A logs out, B walks on with the copy.
  const bId = String(await b.eval('window.omw.state.playerId||""'));
  const t1 = Date.now();
  a.close();
  const r1 = await rebound(t1, bId, 30_000);
  assert.ok(r1, `the copy (escort ${escId}) did not go to B (${bId}), who stood by, after A's logout (old session ${claimant}): ${lines(t1)}`);
  assert.ok(Date.parse(r1.ts) - t1 < 10_000, `the copy was rebound only ${Math.round((Date.parse(r1.ts) - t1) / 1000)} s after A's logout`);
  await leads(ctx, b, rec, 45_000, 'A logged out, B walks on');
  notEnded(t1, 'while B walked with it');

  // Beat 2: A is back, B beside the copy: it is A's escort again, under the new session.
  const t2 = Date.now();
  a = await joinFresh(ctx, 'sc-a', BOOT);
  const aId = String(await a.eval('window.omw.state.playerId||""'));
  assert.notEqual(aId, claimant, 'SCENARIO ASSUMPTION: the relog gave A a new session id');
  assert.ok(await rebound(t2, aId, 30_000), `A is back and the copy did not go back to A's new session ${aId} within 30 s (finding 741): ${lines(t2)}`);

  // Beat 3: B logs out; it leads A on.
  b.close();
  await ctx.sleep(6_000); // two sweeps
  notEnded(t2, "when A came back or B logged out");
  await leads(ctx, a, rec, 60_000, 'B logged out, A walks on under the new session');
  ctx.log(`PASS: escort ${escId} of "${rec}" went to B while A was away, back to A's new session when A returned, and stayed A's when B left`);
}
