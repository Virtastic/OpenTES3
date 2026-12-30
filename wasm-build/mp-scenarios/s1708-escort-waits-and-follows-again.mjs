// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1708 (OT3-1063 finding 414, OT3-1816): AN ESCORT LEFT BEHIND FOLLOWS AGAIN. In vanilla an escorted NPC
// keeps its package: walk away for an hour, save, load, and it walks on when you are back. The
// server used to end the escort for good after 120 s with nobody near, on a logout and on every
// restart, and 28 retail speakers have a start their dialogue never orders again.
//
// A and B are a party in Seyda Neen. A asks Vodunius Nuccius (phase-relevant, so the escort is a
// private copy, phase.escort) to lead them to the spawn point (s123's destination, dry land; an
// earlier sweep saw this very copy arrive there). Nobody ever talks to him again. Then:
//   1. WALK AWAY. Both leave for Balmora's Guild of Mages, each from over 800 u off him (closer, a
//      leader's jump carries its followers). After the 120 s grace the server ends the copy
//      (phase.escort_end why=abandoned). A comes back beside him: phase.escort_resumed, a new copy,
//      and it leads A at least 100 u nearer the destination.
//   2. RELOG. Both log out (the copy ends, nobody holds it) and come back in fresh browsers, A
//      first: resumed for A, and it walks again.
//   3. SERVER RESTART (SIGTERM, a deploy; the server's own peer comes back with it). Both redial by
//      themselves: resumed, and the one A's copy follows is led all the way: he stands within
//      400 u of the destination on BOTH screens (B, near A, sees A's world).
// Before 94c3ab935 no phase.escort_resumed exists and beat 1 stops there.
// RETAIL DATA + the managed sim peer + an engine with TEST_HOOKS (dlg, escort, snapto, mwscript).
// Written without a run.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP, VODUNIUS, partyUp, srvEvents } from './_phase.mjs';
import { joinFresh, poseOf, rejoinedAfter } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';

const REC = VODUNIUS.id;
const DEST = { x: -12288, y: -69632, z: 87 };
const FAR = { cell: 'Balmora, Guild of Mages', x: -254, y: 8, z: 40 }; // s1335's hall
const GRACE_MS = 120_000; // escort.ts ESCORT_GRACE_MS
const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const npcOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[REC] ?? null;
const idOf = async (c) => Number(await c.eval('window.omw.state.playerId||0'));
/** The server's `event` lines about Vodunius written after `since` (ms). */
const said = (ctx, event, since) => srvEvents(ctx, event, 1e9).filter((e) => e.refKey === VODUNIUS.key && Date.parse(e.ts) >= since);

async function waitSaid(ctx, event, since, pred, ms, what) {
  for (const until = Date.now() + ms; ;) {
    const hit = said(ctx, event, since).find(pred);
    if (hit) return hit;
    if (Date.now() > until) {
      const last = ['phase.escort', 'phase.escort_resumed', 'phase.escort_end', 'phase.escort_capped', 'phase.escort_refused'].flatMap((n) => said(ctx, n, 0)).slice(-8);
      throw new Error(`${what}: no ${event} in ${ms / 1000} s; the server's last escort lines: ${JSON.stringify(last)}`);
    }
    await ctx.sleep(500);
  }
}

async function waitNpc(ctx, c, ms, what) {
  for (const until = Date.now() + ms; Date.now() < until;) {
    const q = await npcOf(c);
    if (q && q.dead !== true) return q;
    await ctx.sleep(1_000);
  }
  throw new Error(`${what}: "${REC}" is not on ${c.name}'s screen`);
}

const snap = (c, x, y, z) => c.cmd(`snapto:${Math.round(x)},${Math.round(y)},${Math.round(z)}`);

/** `c` keeps up with the guide (s123's strides: beside its road, never on it) until done(distance to DEST). */
async function led(ctx, c, ms, done) {
  const q0 = await waitNpc(ctx, c, 60_000, 'before the walk');
  let q = q0;
  let stood = (await poseOf(c)) ?? { x: q0.x + 80, y: q0.y, z: q0.z };
  for (const until = Date.now() + ms; Date.now() < until;) {
    q = (await npcOf(c)) ?? q;
    if (await done(flat(q, DEST), flat(q0, DEST) - flat(q, DEST))) break;
    if (Math.hypot(q.x - stood.x, q.y - stood.y, q.z - stood.z) >= 460) {
      const l = flat(q, DEST) || 1, ux = (DEST.x - q.x) / l, uy = (DEST.y - q.y) / l;
      let land;
      for (let f = -60; f <= 200; f += 20) {
        land = { x: q.x + f * ux - 200 * uy, y: q.y + f * uy + 200 * ux, z: q.z + 8 };
        if (flat(land, stood) >= 520) break;
      }
      stood = land;
      await snap(c, land.x, land.y, land.z);
    }
    await ctx.sleep(2_000);
  }
  return { left: flat(q, DEST), gained: flat(q0, DEST) - flat(q, DEST) };
}
async function walksOn(ctx, c, why) {
  const r = await led(ctx, c, 60_000, (_left, gained) => gained >= 100);
  ctx.log(`${why}: "${REC}" led ${c.name} ${Math.round(r.gained)} u nearer the destination (${Math.round(r.left)} u left)`);
  assert.ok(r.gained >= 100, `${why}: the resumed copy of "${REC}" does not walk (${Math.round(r.gained)} u in 60 s)`);
}

/** Leaves for Balmora from over 800 u off the guide: within 800 u the jump would carry him along. */
async function goFar(ctx, c, side) {
  // Hops of 450 u, the way he does not go (away from DEST), 100 u apart for the two players, measured after each one: a hop the
  // peer takes for travel (over 800 u with the drop) brings him along, and r-s1708 left from 670 u and took him to Balmora.
  let off = 0;
  for (let hop = 0; hop < 8 && off < 1_000; hop++) {
    const q = await waitNpc(ctx, c, 30_000, 'before leaving'), me = (await poseOf(c)) ?? q;
    const l = flat(q, DEST) || 1, ux = (q.x - DEST.x) / l, uy = (q.y - DEST.y) / l;
    const along = Math.max(0, (me.x - q.x) * ux + (me.y - q.y) * uy) + 450;
    await snap(c, q.x + ux * along - uy * side, q.y + uy * along + ux * side, me.z + 200);
    await ctx.sleep(4_000);
    const there = await waitNpc(ctx, c, 30_000, 'before leaving'), pose = await poseOf(c);
    off = pose ? flat(there, pose) : 0;
  }
  ctx.log(`${c.name} leaves from ${Math.round(off)} u off "${REC}"`);
  assert.ok(off > 850, `SCENARIO: ${c.name} is only ${Math.round(off)} u off "${REC}": the jump would carry him along`);
  await c.cmd(`mwscript:${REC}:Player->PositionCell ${FAR.x + side} ${FAR.y} ${FAR.z} 0 ${JSON.stringify(FAR.cell)}`);
  await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(FAR.cell.toLowerCase())}`, 60_000, `${c.name} went to "${FAR.cell}"`);
}
async function comeBack(c, at) {
  await c.cmd(`mwscript:estirdalin:Player->Position ${Math.round(at.x)} ${Math.round(at.y)} ${Math.round(at.z + 20)} 0`);
  await c.waitFor('String(window.omw.state.cell||"") === "-2,-9"', 60_000, `${c.name} came back to Seyda Neen`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let a = await ctx.launchClient('ew-a', '', BOOT);
  let b = await ctx.launchClient('ew-b', '', BOOT);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);
  await partyUp(ctx, a, [[b, 'ew-b']]);

  // --- 0. A asks him; nobody talks to him again.
  const home = await waitNpc(ctx, a, 60_000, 'at the start');
  await snap(a, home.x + 80, home.y, home.z + 8);
  await snap(b, home.x + 80, home.y + 120, home.z + 8);
  await ctx.sleep(4_000);
  const t0 = Date.now();
  await a.cmd(`dlg:${REC}`);
  await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, `the dialogue lock on "${REC}" was granted`);
  await ctx.sleep(500);
  await a.cmd(`escort:${REC}:${DEST.x},${DEST.y},${DEST.z}`);
  await a.waitFor('/^sent:/.test(window.omw.state.followClaim||"")', STEP, 'the escort claim went out');
  await a.cmd('dlg:release');
  const first = await waitSaid(ctx, 'phase.escort', t0, () => true, STEP, 'A asked for the escort');
  assert.equal(first.members, 2, `the party shares the escort (${JSON.stringify(first)})`);

  // --- 1. walk away for longer than the grace.
  let since = Date.now();
  await goFar(ctx, a, 0);
  await goFar(ctx, b, 100);
  assert.equal(said(ctx, 'phase.escort_crossed', since).length, 0, `SCENARIO ASSUMPTION: he was not carried along (${JSON.stringify(said(ctx, 'phase.escort_crossed', since))})`);
  await waitSaid(ctx, 'phase.escort_end', since, (e) => e.why === 'abandoned', GRACE_MS + 60_000, 'both are in Balmora');
  since = Date.now();
  await comeBack(a, { x: home.x + 80, y: home.y, z: home.z });
  const r1 = await waitSaid(ctx, 'phase.escort_resumed', since, () => true, STEP, 'A is back beside him (finding 414)');
  await walksOn(ctx, a, 'after 120 s away');
  const here = await poseOf(a);
  await comeBack(b, { x: here.x, y: here.y + 120, z: here.z + 40 });
  await waitNpc(ctx, b, 60_000, 'B is back too');

  // --- 2. both log out, and come back in fresh browsers.
  since = Date.now();
  a.close(); b.close();
  await waitSaid(ctx, 'phase.escort_end', since, () => true, 60_000, 'both logged out');
  since = Date.now();
  a = await joinFresh(ctx, 'ew-a', BOOT);
  // He stands where A left him along the road (finding 745; before it he was home again): in this cell, near enough to walk on.
  await snap(a, home.x + 80, home.y, home.z + 8);
  const r2 = await waitSaid(ctx, 'phase.escort_resumed', since, () => true, 60_000, 'A logged in again (finding 414)');
  assert.equal(r2.charId, r1.charId, 'it follows the same character');
  await walksOn(ctx, a, 'after a relog');
  b = await joinFresh(ctx, 'ew-b', BOOT);
  const at = await poseOf(a);
  await snap(b, at.x, at.y + 120, at.z + 40);
  await waitNpc(ctx, b, 120_000, 'B logged in again');

  // --- 3. the server restarts under them.
  const n = [];
  for (const c of [a, b]) n.push(await c.eval('window.omw.state.reconnectTotal||0'));
  since = Date.now();
  await ctx.serverRestart({ downMs: 4_000 });
  await rejoinedAfter(ctx, a, n[0], 'server restart');
  await rejoinedAfter(ctx, b, n[1], 'server restart');
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets Seyda Neen again (the server's peer is back)`);
  await snap(a, home.x + 80, home.y, home.z + 8);
  await snap(b, home.x + 80, home.y + 120, home.z + 8);
  // Both rejoin before the server's peer holds the town again (puppetedActors is the old session's until
  // then), and a start refused for want of it is tried again every 15 s: the peer's boot is in this wait.
  await waitSaid(ctx, 'phase.escort_resumed', since, () => true, 240_000, 'the server restarted (finding 414)');
  // Only A has the wait (B, without the quest, was a guest: finding 496); B is in the new escort when near.
  // B, near A, sees the party leader A's world, so the copy both see is the one A is in.
  const idA = await idOf(a);
  const last = await waitSaid(ctx, 'phase.escort', since, (e) => e.player === idA || e.members === 2, 60_000, 'A is back in the escort after the restart');
  const lead = last.player === idA ? a : b;
  const other = lead === a ? b : a;
  ctx.log(`after the restart he leads ${lead.name}: ${JSON.stringify(last)}`);
  const end = await led(ctx, lead, 180_000, (left) => left < 400);
  assert.ok(end.left < 400, `"${REC}" did not reach the destination on ${lead.name}'s screen (${Math.round(end.left)} u left)`);
  await snap(other, DEST.x + 150, DEST.y + 150, DEST.z + 40);
  await ctx.sleep(6_000);
  const seen = await waitNpc(ctx, other, 30_000, 'at the destination');
  assert.ok(flat(seen, DEST) < 400, `${other.name} sees "${REC}" ${Math.round(flat(seen, DEST))} u from the destination`);

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the escort waited through a long absence, a relog and a server restart, and arrived');
}
