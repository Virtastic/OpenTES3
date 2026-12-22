// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1482: A SUMMON COMES THROUGH THE DOOR WITH ITS CONJURER (OT3-1063 finding 084, OT3-1527).
// Vanilla's ActionTeleport carries the player's summons (getActorsFollowing). On the peer the
// summoner is the avatar, which moves by a Lua teleport that carries nobody: global.lua's door
// carry took the recruited followers but not the summons, so a Scamp stood at the door outside
// while A went in alone. A casts Summon Scamp in Seyda Neen (s115's real cast), walks through
// the nearest load door, and the scamp must be in the peer-held interior with A -- and gone from
// the door on B's screen outside.
import assert from 'node:assert/strict';
import { prepareCast, SUMMON_SCAMP } from './_spell.mjs';

// THE SERVER'S OWN PEER: only the production lifecycle anchors an interior (s117, s118).
export const managedPeer = true;
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const SPELL = SUMMON_SCAMP;
const netObjs = async (c) => JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'));
const scampNet = (objs) => Object.entries(objs).find(([, rec]) => /scamp/i.test(String(rec)));
const probeHasScamp = 'Object.keys(JSON.parse(window.omw.state.actorProbe||"{}")).some((k) => /scamp/i.test(k))';
const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-b', '', BOOT)]);
  for (const c of [a, b]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);
  await a.waitFor('window.omw.state.localSpawns === "off"', 60_000, 'A spawns no creature of its own (simulated world)');
  assert.ok(!scampNet(await netObjs(a)), 'a scamp is already named before the cast');

  // The real cast (s115): learned, selected, spell stance, the use key; pressed until it takes.
  await prepareCast(a, ctx, SPELL, 'conjuration');
  let actives = '';
  for (let attempt = 0; attempt < 4 && !actives.split(',').includes(SPELL); attempt++) {
    await a.cmd('press:500');
    await ctx.sleep(1_800);
    await a.eval("if (window.omw.state) window.omw.state.actives = null; 'cleared';");
    await a.cmd('actives');
    await a.waitFor("typeof window.omw.state.actives === 'string'", 10_000, 'actives answered');
    actives = String(await a.eval('window.omw.state.actives'));
  }
  assert.ok(actives.split(',').includes(SPELL), `the cast of ${SPELL} never took on A (actives: ${actives})`);
  let summon = null;
  for (const until = Date.now() + 60_000; !summon && Date.now() < until;) {
    summon = scampNet(await netObjs(a)) && scampNet(await netObjs(b)) ? scampNet(await netObjs(a)) : null;
    if (!summon) await ctx.sleep(1_000);
  }
  assert.ok(summon, 'the peer never summoned a scamp both players see (s115 covers this hop)');
  ctx.log(`A's scamp: net ${summon[0]} ("${summon[1]}")`);
  // Within FOLLOW_RANGE of the avatar before the door: it spawns beside the caster; give it a
  // moment to settle.
  await a.waitFor(probeHasScamp, STEP, 'the scamp is an active actor beside A');
  await ctx.sleep(2_000);

  // Through the nearest load door, while the summon is still running.
  const outside = await cellOf(a);
  await a.cmd('door:enter');
  await a.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(outside)}`, STEP, 'A changed cell through the door');
  const inside = await cellOf(a);
  ctx.log(`A went ${outside} -> ${inside} via ${await a.eval('window.omw.state.doorEnter')}`);
  await a.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 120_000, 'the interior has a holder');
  await a.waitFor('window.omw.state.isHolder === "false"', STEP, 'A does not hold it (the peer does)');

  // THE ASSERTION (finding 084): the scamp is in the room with A.
  await a.waitFor(probeHasScamp, 60_000, `A's scamp came through the door into ${inside} (finding 084: it stayed outside)`);
  const net = await netObjs(a);
  assert.ok(scampNet(net), `the scamp in ${inside} is not the peer's named summon: ${JSON.stringify(net)}`);
  ctx.log(`scamp inside with A: ${JSON.stringify(scampNet(net))}`);

  // ...and not left standing at the door on B's screen outside.
  await b.waitFor(`!(${probeHasScamp})`, 60_000, 'B outside no longer sees the scamp at the door');
  ctx.log(`ok: A's summon came through the door into ${inside}, and the door outside is empty for B`);
}
