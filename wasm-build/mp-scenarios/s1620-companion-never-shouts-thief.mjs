// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1620 (OT3-1702, finding 200): YOUR OWN COMPANION NEVER SHOUTS "THIEF!" AT YOU. The peer's
// bystander shout (OT3-510, s525) took the live NPC nearest the thief's avatar, and a companion
// stands at its leader's shoulder: it shouted at its own side. Now actors.lua MP_CrimeShout skips
// an NPC whose follow leader is the thief or a party friend. A recruits quest-free townsfolk (s114),
// takes it into Arrille's shop (s117), stands it at A's shoulder, steals (s525): the peer's pick must be a
// bystander, never the companion, and B still hears the shout.
import assert from 'node:assert/strict';
import { goToCompanion } from './_companion.mjs';
import { PEACEFUL, peerLines, pickShared, srvEvents } from './_phase.mjs';

export const managedPeer = true;
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
const num = async (c, k) => Number(await c.eval(`window.omw.state.${k}||"0"`) || 0);
const SHOP = "seyda neen, arrille's tradehouse"; // the cell mirror is lower case indoors
const PORCH = { x: -12415, y: -70046, z: 430 }; // where its street door lands (refs: -2,-9)
const dist2 = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-b', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);

  // Recruit, as s114 does (quest-free, shared claim, lock held across the hook).
  // Not the caravaner: she stands on the silt strider's platform, and A at her side falls off it.
  const rec = await pickShared(ctx, [a, b], PEACEFUL.filter((r) => r !== 'darvame hleran'));
  const start = (await probeOf(a))[rec];
  assert.ok(start, `need "${rec}" on A's probe`);
  await a.cmd(`snapto:${Math.round(start.x + 80)},${Math.round(start.y)},${Math.round(start.z + 8)}`);
  await a.waitFor(`Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.actorProbe||"{}"), ${JSON.stringify(rec)})`, 60_000, `"${rec}" is an active actor on A's client`);
  for (let attempt = 1; ; attempt++) {
    await a.cmd(`dlg:${rec}`);
    if (await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', 15_000, 'lock').then(() => true).catch(() => false)) break;
    if (attempt >= 3) throw new Error(`the dialogue lock on "${rec}" was never granted`);
    await ctx.sleep(3_000);
  }
  const claimsAt = srvEvents(ctx, 'actor.follow_claim').length;
  await a.cmd(`follow:${rec}`);
  await a.cmd('dlg:release');
  let claim = null;
  for (const until = Date.now() + 20_000; !claim && Date.now() < until; await ctx.sleep(500)) {
    claim = srvEvents(ctx, 'actor.follow_claim').slice(claimsAt).find((e) => e.follow !== null && e.follow !== undefined) || null;
  }
  assert.ok(claim && claim.by !== 'fork', `no shared follow claim for "${rec}": ${JSON.stringify(claim)}`);
  await goToCompanion(ctx, a, rec, start);

  // Into the shop, both players; the companion follows A through the door (s117). door:enter takes the
  // NEAREST door, so each stands at Arrille's first: beside the companion it is some townsman's house.
  await a.cmd(`snapto:${PORCH.x},${PORCH.y},${PORCH.z}`);
  for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(1_000)) {
    const q = (await probeOf(a))[rec];
    if (q && dist2(q, PORCH) < 400) break;
  }
  await ctx.sleep(4_000); // the avatar and its follower settle on the peer
  for (const c of [a, b]) {
    if (c === b) { await b.cmd(`snapto:${PORCH.x},${PORCH.y},${PORCH.z}`); await ctx.sleep(3_000); }
    await c.cmd('door:enter');
    await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(SHOP)}`, STEP, `${c.name} went into Arrille's`);
  }
  let near = Infinity;
  for (const until = Date.now() + 90_000; Date.now() < until; await ctx.sleep(1_000)) {
    const q = await probeOf(a);
    const me = JSON.parse(String(await a.eval('window.omw.state.pose||"null"')) || 'null');
    if (q[rec] && me) near = dist2(q[rec], me);
    if (q[rec] && near < 250) break;
  }
  assert.ok(near < 250, `"${rec}" never reached A's shoulder in the shop (${Math.round(near)} u): this run cannot test the pick`);
  ctx.log(`"${rec}" stands ${Math.round(near)} u from A in "${await cellOf(a)}"`);
  await ctx.sleep(3_000);
  const heardBefore = await num(b, 'thiefSays');
  // "[mp] thief shout for #<id>: <record id, may hold spaces> at <n> u" (actors.lua MP_CrimeShout).
  const picksNow = () => peerLines(ctx).map((l) => /\[mp\] thief shout for #\S+: (.+) at \d+ u/.exec(l)?.[1]).filter(Boolean);
  const picksBefore = picksNow().length;

  await a.cmd('takeowned');
  await a.waitFor('String(window.omw.state.takeOwned||"") !== ""', STEP, 'A picked something to steal');
  const what = await a.eval('window.omw.state.takeOwned');
  assert.ok(!String(what).startsWith('none'), `nothing owned in this shop: ${what}`);
  await a.waitFor('Number(window.omw.state.bounty||"0") > 0', 60_000, 'A is wanted (the theft was judged)');
  await b.waitFor(`Number(window.omw.state.thiefSays||"0") > ${heardBefore}`, 20_000, 'B heard a bystander shout "Thief!"')
    .catch((e) => { throw new Error(`${e.message}\n  peer: ${peerLines(ctx).filter((l) => l.includes('[mp] thief shout')).join(' | ') || 'none'}`); });
  const picks = picksNow().slice(picksBefore);
  const q = await probeOf(a), me = JSON.parse(String(await a.eval('window.omw.state.pose||"null"')) || 'null');
  const d3 = (r) => (q[r] && me ? Math.round(Math.hypot(q[r].x - me.x, q[r].y - me.y, q[r].z - me.z)) : null);
  ctx.log(`peer picks: ${picks.join(' | ')} (from A now: ${picks.map(d3).join(', ')} u; the companion ${d3(rec)} u)`);
  if (picks.length && !(d3(rec) < d3(picks[0]))) ctx.log('NOTE: the companion was not the NPC nearest A: a peer without the finding 200 fix would have picked the same one');
  assert.ok(picks.length > 0, 'the peer logged no pick for this theft');
  for (const p of picks) assert.notEqual(p.toLowerCase(), rec, `A's own companion "${rec}" shouted "Thief!" at A (finding 200): ${p}`);
  ctx.log(`ok: a bystander shouted, never "${rec}"`);
}
