// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1994: FOLLOW A LEADER WHO IS IN THE AIR (OT3-1063 finding 803). The party's Follow put a friend on the
// leader's exact spot, so under a levitating leader they appeared in mid-air and fell, from high enough to die.
//   1. A (leader) and B are a party in Seyda Neen with a purse each. A has learned a Levitate spell.
//   2. A takes the silt strider (a real click on the Travel list, as s1565), then casts Levitate at the far end
//      and rises at least 600 u, inside the 60 s the offer stands.
//   3. B says yes. B lands beside A's spot on the ground: at least 300 u below A, no sample more than 150 u
//      above where B ends up, and no health lost.
// The cast comes after the trip: a trip's hours end a running spell.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM: s1565's click finds a destination; the ground below A is land, or water that
// B is set on the surface of; cast and climb fit into the offer (asserted).
// Retail data, managed peer, TEST_HOOKS engine. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, partyUp } from './_phase.mjs';
import { GOLD, STEP, LONG, cellOf, countOf, countUntil, dist, mirror, poseOf } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
const CARAVANER = 'darvame hleran', PURSE = 200, FOLLOW_TTL_MS = 60_000; // server/src/core/social.ts
export const RISE = 600, BELOW = 300, DROP = 150, BESIDE = 700;

/** null when B was set down on the ground under A, else why not. `samples`: B's poses from the landing on. */
export function setDown(up, samples, hpBefore, hpAfter) {
  if (!samples.length) return 'no pose of B after the Follow';
  const end = samples.at(-1), top = Math.max(...samples.map((s) => s.z));
  if (top - end.z > DROP) return `B appeared ${Math.round(top - end.z)} u above the ground and fell (finding 803)`;
  if (up.z - end.z < BELOW) return `B is only ${Math.round(up.z - end.z)} u below A: still in the air, or A was not up`;
  const flat = dist({ ...end, z: 0 }, { ...up, z: 0 });
  if (flat > BESIDE) return `B landed ${Math.round(flat)} u beside A (limit ${BESIDE})`;
  if (hpAfter < hpBefore) return `B lost health on the way: ${hpBefore} -> ${hpAfter}`;
  return null;
}

async function purse(ctx, c) {
  const had = await countOf(c, GOLD);
  await c.evalAsync(`Promise.all(Array.from({ length: ${PURSE} }, () => window.omw.send('give:gold_001'))).then(() => 'sent')`);
  const now = await countUntil(ctx, c, GOLD, (n) => n >= had + PURSE, 20_000);
  assert.ok(now >= had + PURSE, `${c.name}: the purse did not arrive (${had} -> ${now})`);
  await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `the server acknowledged ${c.name}'s purse`);
}

async function strider(ctx, a) {
  const cell0 = await cellOf(a), pose0 = await poseOf(a);
  for (let i = 0; i < 12; i++) {
    if (String(await a.eval('window.omw.state.uiMode||""')) !== 'Travel') {
      await a.cmd(`svc:open:Travel:${CARAVANER}`);
      await a.waitFor(`window.omw.state.uiMode === 'Travel' || window.omw.state.barterGold === 'no-npc'`, 15_000, 'the Travel window opened');
      assert.notEqual(await a.eval('window.omw.state.barterGold'), 'no-npc', `no living ${CARAVANER} near the leader`);
      await ctx.sleep(600);
    }
    const at = await a.eval(`(function(){ var c = document.getElementById('canvas'), r = c.getBoundingClientRect();
      var top = (c.height - 250) / 2, y = top + 40 + ${i} * 5;
      return { x: r.left + r.width / 2, y: r.top + y * r.height / c.height }; })()`);
    await a.eval(`document.getElementById('canvas').focus()`);
    await a.clickAt(at.x, at.y);
    await ctx.sleep(2_500);
    const p = await poseOf(a);
    if ((await cellOf(a)) !== cell0 || (p && dist(p, pose0) > 4096)) return;
  }
  assert.fail('no click on the destination list took the strider');
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('upfollow-a', '', BOOT), b = await ctx.launchClient('upfollow-b', '', BOOT);
  for (const c of [a, b]) {
    await c.dismissTour().catch(() => {});
    await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, `${c.name}: the peer reports the bars`);
  }

  // --- 1. party, purses, the spell.
  await partyUp(ctx, a, [[b, 'upfollow-b']]);
  for (const c of [a, b]) await purse(ctx, c);
  await a.eval('window.omw.state.mintedSpell = null; 1');
  await a.cmd('mintspell:levitate:80:240');
  await a.waitFor("typeof window.omw.state.mintedSpell === 'string'", 10_000, 'the Levitate spell is learned and selected');
  const spell = await a.eval('window.omw.state.mintedSpell');
  await a.waitFor(`Object.values(JSON.parse(window.omw.state.netRecords||"{}")).includes(${JSON.stringify(spell)})`, 20_000, 'the spell is registered with the server');
  await a.cmd('setskill:alteration:100');
  const seq0 = Number((await mirror(b, 'partyFollow')).seq || 0);

  // --- 2. the trip, then up.
  await strider(ctx, a);
  await b.waitFor(`Number(JSON.parse(window.omw.state.partyFollow||'{}').seq||0) > ${seq0}`, STEP, 'B is asked to follow');
  const asked = Date.now(), ask = await mirror(b, 'partyFollow');
  const ground = await poseOf(a);
  await a.cmd('stance:spell');
  await a.waitFor('window.omw.state.stance === "spell"', 10_000, 'the spell stance is up');
  let on = false;
  for (let i = 0; i < 6 && !on; i++) {
    await a.cmd('setmp:300');
    await a.cmd('press:500');
    await ctx.sleep(1_800);
    await a.eval('window.omw.state.actives = null; 1');
    await a.cmd('actives');
    await a.waitFor("typeof window.omw.state.actives === 'string'", 10_000, 'actives answered');
    on = String(await a.eval('window.omw.state.actives')).split(',').includes(spell);
  }
  assert.ok(on, 'the Levitate cast never took');
  await a.cmd(`face:${ground.x},${ground.y + 60},${ground.z + 2100}`);
  await ctx.sleep(600);
  await a.cmd('walk:0,1,8000:run');
  await a.waitFor(`JSON.parse(window.omw.state.pose||"{}").z > ${ground.z + RISE}`, 20_000, `A rose ${RISE} u`);
  await a.cmd('walk:0,0,100');
  await ctx.sleep(1_500); // the server has the height
  const up = await poseOf(a);
  ctx.log(`ok 2: A is ${Math.round(up.z - ground.z)} u above the strider's landing in ${await cellOf(a)}`);

  // --- 3. the Follow.
  const left = FOLLOW_TTL_MS - (Date.now() - asked);
  assert.ok(left > 5_000, `only ${left} ms of the offer were left (the run is too slow for this check)`);
  const hp = async () => Number(await b.eval('Number(window.omw.state.hp||"0")'));
  const hp0 = await hp(), from = await poseOf(b);
  await b.cmd(`social:PartyFollow:${ask.acct}`);
  await b.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${from.x}),p.y-(${from.y}))>4096;})()`, LONG, 'B followed');
  const samples = [];
  for (const t0 = Date.now(); Date.now() - t0 < 8_000; await ctx.sleep(100)) samples.push(await poseOf(b));
  const why = setDown(up, samples, hp0, await hp());
  assert.equal(why, null, why ?? '');
  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log(`PASS: B stands on the ground ${Math.round(up.z - samples.at(-1).z)} u under A, unhurt`);
}
