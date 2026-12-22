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
//   2. The copy follows B (B strides, the copy closes >= 100 u on B's screen).
//   3. B can still finish it: B leads the copy toward the destination in 300 u strides and the
//      copy gains >= 600 u toward it on B's screen; the escort is never ended as abandoned.
// Before OT3-1777 the copy kept following A's live session across the world, and B, beside it,
// had a frozen escort that never counted as abandoned.
import assert from 'node:assert/strict';
import { pickUntil } from './_probe.mjs';
import { srvEvents } from './_phase.mjs';
import { drown } from './_death.mjs';
import { scriptMove } from './_contract.mjs';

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

  // A dies by drowning (a real cause), B stays beside the copy.
  const q0 = (await probeOf(b))[rec] || s;
  await b.cmd(`snapto:${Math.round(q0.x - 80)},${Math.round(q0.y)},${Math.round(q0.z + 8)}`);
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
  const bId = String(await b.eval('window.omw.state.playerId||window.omw.state.selfId||""'));
  const bChar = String(await b.eval('window.omw.state.characterId||""'));
  const toB = () => rebinds().filter((e) => (bId && String(e.player) === bId) || (bChar && String(e.charId) === bChar) || (!bId && !bChar));
  const nB0 = toB().length;
  for (const until = Date.now() + 20_000; toB().length === nB0 && Date.now() < until;) await ctx.sleep(500);
  assert.ok(toB().length > nB0, `escort ${escId} was not rebound to B within 20 s of A arriving far away (rebinds: ${JSON.stringify(rebinds().slice(-3))}): the copy still follows A's live session (finding 296)`);

  // 2. It follows B.
  await follows(ctx, b, rec, 15_000, 'after A respawned far away, B beside the copy');

  // 3. B leads it toward the destination.
  const start = (await probeOf(b))[rec];
  assert.ok(start, `"${rec}" is not on B's screen`);
  let gain = 0;
  for (let i = 0; i < 12 && gain < 600; i++) {
    const q = (await probeOf(b))[rec] || start;
    const dx = DEST.x - q.x, dy = DEST.y - q.y, l = Math.hypot(dx, dy) || 1;
    if (l < 300) { gain = Math.max(gain, dist2(start, DEST) - l); break; }
    await b.cmd(`snapto:${Math.round(q.x + dx * 300 / l)},${Math.round(q.y + dy * 300 / l)},${Math.round(q.z + 8)}`);
    await ctx.sleep(4_000);
    const r = (await probeOf(b))[rec];
    if (r) gain = Math.max(gain, dist2(start, DEST) - dist2(r, DEST));
  }
  ctx.log(`B led "${rec}" ${Math.round(gain)} u toward the destination`);
  assert.ok(gain >= 600, `"${rec}" gained only ${Math.round(gain)} u toward the destination with B leading: B cannot finish the escort`);
  const ended = srvEvents(ctx, 'phase.escort_end', 1e9).filter((e) => e.id === escId && e.why === 'abandoned');
  assert.equal(ended.length, 0, `the copy was ended as abandoned while B led it: ${JSON.stringify(ended)}`);
  ctx.log(`PASS: escort ${escId} of "${rec}" went over to B after A died and respawned far away, and B led it on`);
}
