// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1630 (OT3-1063 finding 210, OT3-1696): AN ESCORT COPY FOLLOWS THE CHARACTER, NOT THE SESSION.
// A and B party in Seyda Neen (social:). A asks a phase-relevant NPC to escort them (s340's
// escort: chain); the server forks A's private copy (phase.escort). Then:
//   1. A RELOGS (relogFresh: a new session id). Within 5 s of the 2 s sweep the server rebinds
//      the copy to A's new session (phase.escort_rebound, player = A's new id), and the copy walks
//      after A again: A strides 400 u off and the copy closes at least 100 u on A's screen.
//   2. A LOGS OUT while B stands beside the copy. The copy is rebound to B (escort_rebound with
//      B's charId), it follows B (B strides, the copy closes on B's screen), and it is never ended
//      as abandoned (no phase.escort_end why=abandoned) while B walks with it.
// Before 502cad277 the copy kept following A's dead session id and stood frozen in both beats.
import assert from 'node:assert/strict';
import { pickUntil } from './_probe.mjs';
import { srvEvents } from './_phase.mjs';
import { relogFresh } from './_journey.mjs';

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
const acct = (ctx, label) => `${label}-${ctx.runId}`;
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));
const dist2 = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const DEST = { x: -12288, y: -69632, z: 87 }; // s123/s340's dry spawn point

/** c strides 400 u from the copy (away from DEST) and the copy must close >= 100 u on c's screen within `ms`. */
async function follows(ctx, c, rec, ms, why) {
  let q;
  for (const until = Date.now() + 20_000; !q && Date.now() < until;) { q = (await probeOf(c))[rec]; if (!q) await ctx.sleep(1_000); }
  assert.ok(q, `${why}: "${rec}" is not on ${c.name}'s screen`);
  const dx = q.x - DEST.x, dy = q.y - DEST.y, l = Math.hypot(dx, dy) || 1;
  const to = { x: q.x + dx * 400 / l, y: q.y + dy * 400 / l, z: q.z + 8 };
  await c.cmd(`snapto:${Math.round(to.x)},${Math.round(to.y)},${Math.round(to.z)}`);
  const gap0 = dist2(q, to);
  let best = 0;
  for (const until = Date.now() + ms; Date.now() < until;) {
    await ctx.sleep(1_000);
    const r = (await probeOf(c))[rec];
    if (r) best = Math.max(best, gap0 - dist2(r, to));
    if (best >= 100) break;
  }
  ctx.log(`${why}: "${rec}" closed ${Math.round(best)} u on ${c.name}`);
  assert.ok(best >= 100, `${why}: "${rec}" did not follow ${c.name} (closed ${Math.round(best)} u of ${Math.round(gap0)} in ${ms / 1000} s): a copy bound to a dead session stands frozen (finding 210)`);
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

  // A recruits an NPC both see, away from the spawn; only a forked copy is what finding 210 is about.
  const { found: rec, probes: [pa] } = await pickUntil(ctx, () => Promise.all([probeOf(a), probeOf(b)]), (pa, pb) => Object.keys(pa).find((r) => r !== 'player' && pb[r] && !pa[r].dead && !pa[r].guard
    && !/mudcrab|scrib|rat|slaughterfish|kwama|cliff/.test(r) && dist2(pa[r], DEST) > 800));
  assert.ok(rec, 'need a living NPC visible to both, standing away from the spawn');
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
  const escId = started[started.length - 1].id;
  const rebinds = () => srvEvents(ctx, 'phase.escort_rebound', 1e9).filter((e) => e.id === escId);

  // Beat 1: A relogs. The copy follows A's new session within 5 s of the sweep.
  const aOld = String(await a.eval('window.omw.state.playerId||""'));
  const nR0 = rebinds().length;
  a = await relogFresh(ctx, a, 'sc-a', BOOT);
  const pose = await poseOf(a);
  if (pose) await a.cmd(`snapto:${Math.round(s.x + 80)},${Math.round(s.y)},${Math.round(s.z + 8)}`);
  for (const until = Date.now() + 8_000; rebinds().length === nR0 && Date.now() < until;) await ctx.sleep(500);
  const r1 = rebinds().slice(nR0);
  assert.ok(r1.length, `the copy (escort ${escId}) was not rebound after A's relog (old session ${aOld || '?'}) within 8 s`);
  await follows(ctx, a, rec, 5_000 + 10_000, 'after A relogged');

  // Beat 2: B beside the copy, A logs out. The copy is B's to walk on; never abandoned.
  const q = (await probeOf(b))[rec] || s;
  await b.cmd(`snapto:${Math.round(q.x - 80)},${Math.round(q.y)},${Math.round(q.z + 8)}`);
  await ctx.sleep(2_000);
  const nR1 = rebinds().length;
  a.close();
  for (const until = Date.now() + 10_000; rebinds().length === nR1 && Date.now() < until;) await ctx.sleep(500);
  const r2 = rebinds().slice(nR1);
  assert.ok(r2.length, `the copy (escort ${escId}) was not rebound to B after A logged out`);
  await follows(ctx, b, rec, 15_000, 'after A logged out, B walking on');
  const ended = srvEvents(ctx, 'phase.escort_end', 1e9).filter((e) => e.id === escId);
  assert.equal(ended.length, 0, `the copy was ended while B walked with it: ${JSON.stringify(ended)}`);
  ctx.log(`PASS: escort ${escId} of "${rec}" followed A's new session after a relog, then B after A logged out`);
}
