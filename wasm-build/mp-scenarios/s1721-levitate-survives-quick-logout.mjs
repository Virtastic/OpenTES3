// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1721 (OT3-1063 finding 312, OT3-1764): A LEVITATE BEGUN JUST BEFORE THE TAB CLOSES IS STILL ON
// AT THE NEXT LOGIN. The running effects were saved on a 10 s pass, so a cast under 10 s before a
// logout was not in the record: the character came back at the mid-air pose without the effect
// and fell. Now a changed set reaches the record within about a second.
// Proof: drink two potions of Levitation, rise 300 u, close the tab (a reload) within seconds of the last,
// relog: both are active again and the character is still up (no fall, no fall damage).
// A made spell runs as well, a Light: without finding 627 (c40ea8828) a made spell's id is not known yet when the record is
// put back, and the effect is dropped (that is how this failed on 2e333f582, when the Levitate itself was a made spell; the server
// refuses that one since finding 1690, and at its price nobody could cast it).
import assert from 'node:assert/strict';
import { LEVITATION, drinkLevitation, runningOf } from './_journey.mjs';

const BOOT = { retail: true, joinTimeoutMs: 420_000 };

const pose = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));
// Climb on levitation: look steeply up (the face hook sets yaw and pitch toward a point),
// then walk forward for `ms`; a flying body moves along its view direction.
async function climbUp(c, ctx, ms) {
  const p = await pose(c);
  await c.cmd(`face:${p.x},${p.y + 60},${p.z + 100 + 2000}`);
  await ctx.sleep(600);
  await c.cmd(`walk:0,1,${ms}:run`);
}
// The player's own cast path with a minted spell: one effect, cheap, always lands. Learned
// and selected by the engine, then the spell stance and the use key on THIS engine -- a real
// cast is what the effect mirror forwards to the avatar. Returns the spell id.
async function castSelf(c, ctx, effect, magnitude, seconds) {
  await c.eval("if (window.omw.state) { window.omw.state.mintedSpell = null; window.omw.state.actives = null; } 'cleared';");
  await c.cmd(`mintspell:${effect}:${magnitude}:${seconds}`);
  await c.waitFor("typeof window.omw.state.mintedSpell === 'string'", 10_000, 'the spell was minted and selected');
  const id = await c.eval('window.omw.state.mintedSpell');
  // Registered with the server (netRecords maps net id -> local id): the avatar can only
  // receive an effect whose spell it can name.
  await c.waitFor(`Object.values(JSON.parse(window.omw.state.netRecords||"{}")).includes(${JSON.stringify(id)})`, 20_000, 'the minted spell is registered with the server');
  // A fresh character fizzles most self-spells (chance ~ 2 x Alteration + a little - cost);
  // a fizzle is the spell system working, not the thing under test. Within the server's
  // legal base step so the avatar's copy agrees.
  await c.cmd('setskill:illusion:65');
  await c.cmd('setmp:300');
  await c.cmd('stance:spell');
  await ctx.sleep(700);
  await c.cmd('press:500'); // the use key on THIS engine: the cast
  await ctx.sleep(1_800);
  let actives = '';
  for (let attempt = 0; attempt < 5; attempt++) { // 5, not 3: at load 27 three presses took nothing (s147 on the builder beside a sweep)
    await c.eval("if (window.omw.state) window.omw.state.actives = null; 'cleared';");
    await c.cmd('actives');
    await c.waitFor("typeof window.omw.state.actives === 'string'", 10_000, 'actives answered');
    actives = await c.eval('window.omw.state.actives');
    if (String(actives).split(',').includes(id)) break;
    ctx.log(`cast ${id} did not take yet (actives [${actives}]); pressing again`);
    await c.cmd('press:500');
    await ctx.sleep(1_800);
  }
  ctx.log(`cast ${id}: active spells now [${actives}]`);
  if (!String(actives).split(',').includes(id)) throw new Error(`the cast of ${id} did not take (actives: ${actives})`);
  return id;
}

async function hp(c) {
  await c.eval("if (window.omw.state) window.omw.state.body = null; 'c';");
  await c.cmd('body');
  await c.waitFor("typeof window.omw.state.body === 'string'", 5000, 'body');
  return String(await c.eval('window.omw.state.body'));
}

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('bot-a', '', BOOT);
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'the character is settled');
  // The quick save starts once the first scheduled one has gone, 10 s after the character settled.
  await ctx.sleep(12_000);
  const ground = (await pose(a)).z;
  ctx.log(`on the ground at z=${ground.toFixed(0)}`);

  const id = await castSelf(a, ctx, 'light', 10, 120); // the made spell: two minutes, still running after the relog
  await drinkLevitation(ctx, a, 2); // 40 points for 60 s of game time; the time away does not count
  const castAt = Date.now();
  // The spell's shared name: the next page makes the record anew, under an id of its own.
  const net = await a.eval(`(Object.entries(JSON.parse(window.omw.state.netRecords||"{}")).find(function (e) { return e[1] === ${JSON.stringify(id)}; })||[])[0]||''`);
  assert.ok(net, `the minted spell ${id} has no shared record`);
  await climbUp(a, ctx, 3000);
  await a.waitFor(`JSON.parse(window.omw.state.pose||"{}").z > ${ground + 300}`, 15_000, 'risen 300 u');
  const up = (await pose(a)).z;
  ctx.log(`risen to z=${up.toFixed(0)}; body ${await hp(a)}`);
  // Close the tab within seconds of the last potion taking.
  const since = Date.now() - castAt;
  ctx.log(`closing the tab ${since} ms after the last potion took`);
  assert.ok(since < 6_000, `the climb took too long (${since} ms): the 10 s pass may have saved it anyway, not a proof`);
  await a.reload();
  await a.waitFor('window.omw.state.state === "Joined"', 300_000, 'back in the world after the relog');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 60_000, 'the character is restored');
  await a.waitFor(`!!JSON.parse(window.omw.state.netRecords||"{}")[${JSON.stringify(net)}]`, 30_000, 'the spell\'s record is back');
  const back = await a.eval(`JSON.parse(window.omw.state.netRecords)[${JSON.stringify(net)}]`);
  let actives = '', up2 = 0;
  for (const until = Date.now() + 10_000; Date.now() < until;) {
    await a.eval("if (window.omw.state) window.omw.state.actives = null; 'c';");
    await a.cmd('actives');
    await a.waitFor("typeof window.omw.state.actives === 'string'", 10_000, 'actives answered');
    actives = String(await a.eval('window.omw.state.actives'));
    up2 = await runningOf(a, LEVITATION.id);
    if (up2 >= 2 && actives.split(',').includes(back)) break;
    await ctx.sleep(500);
  }
  // identity.lua says how many saved effects it put back; no line at all means the record had none.
  const resumed = a.logMatches(/\[mp\] restore: \d+\/\d+ active effect/).slice(-1)[0] ?? 'no saved effect in the record';
  ctx.log(`after the relog: ${net} is ${back}; actives [${actives}]; ${resumed}`);
  assert.equal(up2, 2, `the two potions of Levitation are not both on after the relog: actives [${actives}]; ${resumed}`);
  assert.ok(actives.split(',').includes(back), `the made Light (${net}) is not on after the relog (finding 627): actives [${actives}]; ${resumed}`);
  await ctx.sleep(6_000); // a body without the effect falls in well under this
  const after = (await pose(a)).z;
  ctx.log(`6 s after the restore: z=${after.toFixed(0)} (logged out at ${up.toFixed(0)}, ground ${ground.toFixed(0)}); body ${await hp(a)}`);
  assert.ok(after > ground + 200, `the character fell after the relog (${up.toFixed(0)} -> ${after.toFixed(0)})`);
  ctx.log('PASS: a Levitate begun seconds before the tab closed is on at the next login, and the character stays up');
}
