// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1682 (OT3-1063 finding 296, OT3-1777): AN ESCORT FOLLOWS THE FRIEND BESIDE IT WHEN ITS LEADER
// DIES AND RESPAWNS FAR AWAY. A and B party in Seyda Neen (social:). A asks a phase-relevant NPC
// to escort them (s1630's escort: chain); the server forks A's copy (phase.escort). B stands
// beside the copy. Then A DIES by a real cause (_death.mjs: drowned on the sea bed beside the
// cell) and respawns (respawn.sent); the respawn point is then made far by moving A to
// Ald-ruhn, Temple (SEAM: the settlement respawn of a Seyda Neen death is Seyda Neen itself; a
// temple respawn far away is what players hit, played here by mwscript: PositionCell).
//   1. Within 20 s of A arriving in the temple (15 s LEAD_AWAY_MS + the 2 s sweep) the copy is
//      rebound to B (phase.escort_rebound with B's charId).
//   2. B can finish it: B walks on with the copy (behind it, s340) and it gets 600 u nearer the
//      destination on B's screen, or arrives; the escort is never ended as abandoned.
// A walks off in two hops of 600 u before going under: a leader's jump from within 800 u of the
// copy carries it along (global.lua MP_PlayerCellChange), and it would drown with A.
// Before OT3-1777 the copy kept following A's live session across the world, and B, beside it,
// had a frozen escort that never counted as abandoned.
import assert from 'node:assert/strict';
import { pickUntil } from './_probe.mjs';
import { FARGOTH, VODUNIUS, srvEvents } from './_phase.mjs';
import { drown } from './_death.mjs';
import { scriptMove } from './_contract.mjs';

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const managedPeer = true; // the drowning cell and the temple are simulated too (s22)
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
  assert.ok(gained >= want || dist2(q, DEST) < 300, `${why}: "${rec}" got only ${Math.round(gained)} u nearer the destination in ${ms / 1000} s with ${c.name} beside it: the copy does not follow ${c.name} (finding 296)`);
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

  // A recruits a phase-relevant NPC both see, far enough from DEST for the walk.
  const { found: rec, probes: [pa] } = await pickUntil(ctx, () => Promise.all([probeOf(a), probeOf(b)]),
    (pa, pb) => PICK.find((r) => pa[r] && pb[r] && !pa[r].dead && dist2(pa[r], DEST) > 1_300), 120_000);
  assert.ok(rec, `need one of ${PICK.join(', ')} visible to both, over 1300 u from the destination`);
  const s = pa[rec];
  await a.cmd(`snapto:${Math.round(s.x + 80)},${Math.round(s.y)},${Math.round(s.z + 8)}`);
  await b.cmd(`snapto:${Math.round(s.x - 80)},${Math.round(s.y)},${Math.round(s.z + 8)}`);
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
  const rebinds = () => srvEvents(ctx, 'phase.escort_rebound', 1e9).filter((e) => e.id === escId);

  // A walks off (the copy waits), then dies by drowning (a real cause); B stays beside the copy.
  const q0 = (await probeOf(b))[rec] || s;
  await b.cmd(`snapto:${Math.round(q0.x - 80)},${Math.round(q0.y)},${Math.round(q0.z + 8)}`);
  const l0 = dist2(q0, DEST) || 1, ux = (q0.x - DEST.x) / l0, uy = (q0.y - DEST.y) / l0;
  for (const k of [600, 1_200]) {
    await a.cmd(`snapto:${Math.round(q0.x + ux * k)},${Math.round(q0.y + uy * k)},${Math.round(q0.z + 300)}`);
    await ctx.sleep(4_000);
  }
  const left = Date.now();
  const nSent = srvEvents(ctx, 'respawn.sent', 1e9).length;
  await drown(a, ctx);
  for (const until = Date.now() + 300_000; srvEvents(ctx, 'respawn.sent', 1e9).length === nSent && Date.now() < until;) await ctx.sleep(2_000);
  const sent = srvEvents(ctx, 'respawn.sent', 1e9).slice(nSent);
  assert.ok(sent.length, 'A never respawned (no respawn.sent within 300 s of going under)');
  ctx.log(`A respawned: ${JSON.stringify(sent[sent.length - 1])}`);
  await a.waitFor('Number(window.omw.state.hp||"0") > 0', 30_000, 'A has health after the respawn');
  await a.cmd('walk:0,0,1'); // stop holding the body under
  ctx.log('SEAM: the temple respawn far away is played by mwscript: PositionCell to Ald-ruhn, Temple');
  await scriptMove(ctx, a, rec, 'Player->PositionCell 3500 4100 14724 0 "Ald-ruhn, Temple"', /^ald-ruhn, temple$/i, 'A placed in Ald-ruhn, Temple');

  // 1. Rebound to B within 20 s.
  const bId = String(await b.eval('window.omw.state.playerId||""'));
  const toB = () => rebinds().filter((e) => String(e.player) === bId && Date.parse(e.ts) >= left);
  for (const until = Date.now() + 20_000; !toB().length && Date.now() < until;) await ctx.sleep(500);
  assert.ok(toB().length, `escort ${escId} was not rebound to B within 20 s of A arriving far away (rebinds: ${JSON.stringify(rebinds().slice(-3))}): the copy still follows A's live session (finding 296)`);

  // 2. B walks on with it.
  await leads(ctx, b, rec, 120_000, 'after A respawned far away', 600);
  const ended = srvEvents(ctx, 'phase.escort_end', 1e9).filter((e) => e.id === escId);
  assert.equal(ended.length, 0, `the copy was ended while B walked with it: ${JSON.stringify(ended)}`);
  ctx.log(`PASS: escort ${escId} of "${rec}" went over to B after A died and respawned far away, and B led it on`);
}
