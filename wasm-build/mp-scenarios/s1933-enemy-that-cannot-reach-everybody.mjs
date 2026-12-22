// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1933: AN ENEMY THAT CANNOT GET AT THE PLAYER IT HATES MOST FIGHTS THE ONE IN FRONT OF IT (OT3-2426;
// OT3-1063 finding 1144). The peer's threat table named the target by threat alone. With a friend in the
// air, over a drop or behind the fighter in a corridor, a melee enemy that could reach only the fighter
// struck nobody at all.
// Three friends in one party; blows are 1 hp and [aggro] makes a health point worth 10 threat (s1310).
//   1. IN THE AIR. A stands beside a shore mudcrab and strikes it once. B hovers 400 u or more above the ground
//      and strikes it five times: far more threat. In the 40 s after, the crab's last named target is A
//      and A is hurt; B is not.
//   2. IN THE CAVE. Tanisie Verethi (Addamasartus, by the entrance): A at her side, B and C at the
//      entrance behind A, each with three times A's threat. For 60 s somebody is hurt at least twice, and
//      no stretch without a blow landed is longer than QUIET_MS.
//   3. No Lua error on any client.
// SEAMS (logged): blows are hitn: relay blows; B's Levitate is a minted spell, really cast.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: B gets 400 u up in the 9 s climb; B's hitn: finds the crab from there;
// the straight line from the entrance to her is walkable where A is set down. Leg 2 does not know how
// wide the tunnel is: where she can walk round A she reaches B or C, and that passes too.
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, partyUp, peerLines, rowOf, seydaPair } from './_phase.mjs';
import { CAVE, barsOf, enterCave, poseOf, toughen } from './_journey.mjs';
import { findings, seam, skipped } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n\n[aggro]\ndamage = 10.0\nmagic = 10.0\n';
export const QUIET_MS = 30_000, HOVER_U = 400;
const CRAB = 'mudcrab', SHE = CAVE.slavers[0];

/** The enemy the peer says `pid` struck, and whom that one body was last said to fight. Pure. */
export function lastTarget(lines, rec, pid) {
  const of = lines.map((l) => l.match(new RegExp(`\\[mp\\] aggro (target|hit|reset): ${rec} ref=(-?\\d+:\\d+)(.*)$`))).filter(Boolean)
    .map((m) => ({ kind: m[1], ref: m[2], pid: Number((m[3].match(m[1] === 'target' ? /-> pid=(\d+)/ : /pid=(\d+)/) ?? [])[1] ?? 0) }));
  const ref = of.find((e) => e.kind !== 'reset' && e.pid === pid)?.ref;
  let target = null;
  for (const e of of) if (e.ref === ref) { if (e.kind === 'target') target = e.pid; else if (e.kind === 'reset') target = null; }
  return { ref: ref ?? null, target };
}
/** Samples {t, hp: [..]} -> how often each one's health fell, and the longest time nobody's did. Pure. */
export function blows(samples) {
  const fell = (samples[0]?.hp ?? []).map(() => 0);
  let last = samples[0]?.t ?? 0, quiet = 0;
  for (let i = 1; i < samples.length; i++) {
    const { t, hp } = samples[i];
    hp.forEach((h, k) => { const was = samples[i - 1].hp[k]; if (h !== null && was !== null && h < was - 0.5) { fell[k]++; quiet = Math.max(quiet, t - last); last = t; } });
  }
  return { fell, quiet: Math.max(quiet, (samples.at(-1)?.t ?? 0) - last) };
}

async function watch(ctx, all, ms) {
  const out = [];
  for (const end = Date.now() + ms; Date.now() < end; await ctx.sleep(500)) {
    out.push({ t: Date.now(), hp: (await Promise.all(all.map(barsOf))).map((b) => b?.c ?? null) });
  }
  return blows(out);
}
async function strike(ctx, c, rec, n) {
  for (let i = 0; i < n; i++) { await c.cmd(`hitn:${rec}:1`); await ctx.sleep(1_200); }
}
async function hover(ctx, c) {
  await c.eval("window.omw.state.mintedSpell = null; 'c'");
  await c.cmd('mintspell:levitate:40:120');
  await c.waitFor("typeof window.omw.state.mintedSpell === 'string'", 10_000, 'the Levitate spell was minted');
  const id = await c.eval('window.omw.state.mintedSpell');
  await c.waitFor(`Object.values(JSON.parse(window.omw.state.netRecords||"{}")).includes(${JSON.stringify(id)})`, 20_000, 'the minted spell is registered');
  for (const x of ['setskill:alteration:65', 'setmp:300', 'stance:spell']) await c.cmd(x);
  await ctx.sleep(700);
  let up = false;
  for (let i = 0; i < 5 && !up; i++) {
    await c.cmd('press:500');
    await ctx.sleep(1_800);
    await c.eval("window.omw.state.actives = null; 'c'");
    await c.cmd('actives');
    await c.waitFor("typeof window.omw.state.actives === 'string'", 10_000, 'actives answered');
    up = String(await c.eval('window.omw.state.actives')).split(',').includes(id);
  }
  assert.ok(up, `${c.name}'s Levitate did not take`);
  const p = await poseOf(c);
  await c.cmd(`face:${Math.round(p.x)},${Math.round(p.y + 10)},${Math.round(p.z + 2000)}`);
  await ctx.sleep(600);
  await c.cmd('walk:0,1,9000:run');
  await c.waitFor(`JSON.parse(window.omw.state.pose||"{}").z > ${Math.round(p.z + HOVER_U)}`, 30_000, `${c.name} rose ${HOVER_U} u`);
  await ctx.sleep(3_000);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  const [a, b] = await seydaPair(ctx, ['tr-a', 'tr-b']);
  const c = await ctx.launchClient('tr-c', '', BOOT);
  await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);
  const all = [a, b, c];
  for (const x of all) await toughen(ctx, x, 2);
  await partyUp(ctx, a, [[b, 'tr-b'], [c, 'tr-c']]);
  const [pa, pb] = await Promise.all([a, b].map(async (x) => Number(await x.eval('window.omw.state.playerId||0'))));

  // --- 1. In the air.
  const crab = await rowOf(a, CRAB);
  assert.ok(crab && !crab.dead, `${a.name} sees no living ${CRAB}`);
  await b.cmd(`snapto:${Math.round(crab.x + 200)},${Math.round(crab.y)},${Math.round(crab.z + 8)}`);
  await ctx.sleep(2_000);
  await hover(ctx, b);
  const near = (await rowOf(a, CRAB)) ?? crab;
  await a.cmd(`snapto:${Math.round(near.x - 100)},${Math.round(near.y)},${Math.round(near.z + 8)}`);
  await ctx.sleep(2_000);
  const m1 = peerLines(ctx).length;
  seam(ctx, a, `strikes the ${CRAB} once, ${b.name} five times from the air, by hitn:`);
  await strike(ctx, a, CRAB, 1);
  await strike(ctx, b, CRAB, 5);
  const air = await watch(ctx, all, 40_000);
  const { ref, target } = lastTarget(peerLines(ctx).slice(m1), CRAB, pa);
  const credited = peerLines(ctx).slice(m1).filter((l) => l.includes(`aggro hit: ${CRAB} ref=${ref}`) && l.includes(`pid=${pb}`)).length;
  ctx.log(`1: crab ${ref}: ${credited} of B's blows credited, last target pid ${target} (A ${pa}, B ${pb}); health fell A ${air.fell[0]}x, B ${air.fell[1]}x`);
  assert.ok(ref && credited >= 3, `the setup: A and B did not strike the same ${CRAB} (${ref}, ${credited} of B's blows)`);
  if (target !== pa) f.add(`the ${CRAB} keeps to pid ${target}, not to ${a.name} beside it, while ${b.name} hovers out of its reach`);
  if (air.fell[0] === 0) f.add(`the ${CRAB} never hurt ${a.name} in 40 s, who stood beside it`);

  // --- 2. In the cave.
  await b.cmd(`snapto:${Math.round(near.x)},${Math.round(near.y)},${Math.round(near.z + 8)}`); // down again
  for (const x of all) await enterCave(ctx, x);
  const door = await poseOf(b);
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(SHE)}]`, 60_000, `${a.name} sees ${SHE}`);
  const her = await rowOf(a, SHE), d = Math.hypot(her.x - door.x, her.y - door.y) || 1;
  const k = Math.max(0, d - 100) / d;
  await a.cmd(`snapto:${Math.round(door.x + (her.x - door.x) * k)},${Math.round(door.y + (her.y - door.y) * k)},${Math.round(her.z + 8)}`);
  await ctx.sleep(1_500);
  seam(ctx, a, `strikes ${SHE} once, ${b.name} and ${c.name} three times each from the entrance ${Math.round(d)} u off, by hitn:`);
  await strike(ctx, a, SHE, 1);
  await Promise.all([strike(ctx, b, SHE, 3), strike(ctx, c, SHE, 3)]);
  const cave = await watch(ctx, all, 60_000);
  ctx.log(`2: health fell A ${cave.fell[0]}x, B ${cave.fell[1]}x, C ${cave.fell[2]}x; longest quiet ${Math.round(cave.quiet / 1000)} s`);
  const left = await rowOf(a, SHE);
  assert.ok(left && !left.dead, `the setup: ${SHE} died of 1 hp blows`);
  if (cave.fell.reduce((s, n) => s + n, 0) < 2 || cave.quiet > QUIET_MS) f.add(`${SHE} stood ${Math.round(cave.quiet / 1000)} s without hurting anybody (${cave.fell.join('/')})`);

  for (const x of all) { const errs = x.luaErrors(); if (errs.length) f.add(`${x.name}: Lua errors:\n${errs.join('\n')}`); }
  f.check('s1933 an enemy that cannot reach everybody');
  ctx.log('PASS: the enemy fought whom it could reach');
}
