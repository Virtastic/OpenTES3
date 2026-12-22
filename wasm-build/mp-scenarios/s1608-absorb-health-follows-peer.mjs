// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1608: ABSORB HEALTH HEALS THE CASTER ONCE, AND ONLY WHEN THE PEER'S HIT LANDS. OT3-1063 findings
// 264 (OT3-1725, b25c015f7) and 265 (the double heal). The player's Absorb at a puppet is forwarded
// to the peer, which applies it with the player's AVATAR as caster; the peer's engine moves the
// points to the avatar (spelleffects.cpp adjustDynamicStat(caster)), and the avatar's report
// (SelfStats) is the player's bar. Finding 264 also added the reported points on the owner, which
// the server then added to the avatar again: twice the heal. A reflected hit must heal nothing.
//
// What it proves:
//   1. A is wounded by a legal +60 health base step with no fill (60 points of headroom, no fight).
//   2. A casts the retail "absorb health" (touch, 5-52 points once) at B, who drank a Potion of
//      Reflection (p_reflection_s, 10 points for 30 s). A's health does not rise (mostly the PvP
//      veto, at times the reflection). First, while nothing fights A.
//   3. A casts it at Creeper (Caldera, Ghorak Manor: Fight 0, 60 health, so one hit cannot
//      overkill) until its health falls. A's peer-reported health rises by about what Creeper
//      lost, NOT twice that (within the loss + 3); so step 2's casts were real ones too.
// Creeper strikes back, so A's gain is the sum of the bar's rises (watchRises), not end minus start.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1 + a peer image with
// b25c015f7 and the finding 265 commit. Not run at commit time.
import assert from 'node:assert/strict';
import { RETAIL, BOOT, STEP } from './_phase.mjs';
import { toughen } from './_journey.mjs';
import { barsOf, poseOf } from './_dayone.mjs';
import { castAt, prepareCast } from './_spell.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;

const SPELL = 'absorb health'; // Morrowind.esm SPEL: Absorb Health, touch
const REFLECT = 'p_reflection_s';
const HOME = 'Caldera, Ghorak Manor', VICTIM = 'scamp_creeper'; // Morrowind.esm: upper floor, no quest ref

const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));

/** The health bar's rises from now on, summed (looked at every 200 ms): a blow in between never hides a heal. */
async function watchRises(ctx, c) {
  let on = true, up = 0, last = (await barsOf(c)).c;
  const run = (async () => {
    while (on) {
      await ctx.sleep(200);
      const b = await barsOf(c).catch(() => null);
      if (!b) continue;
      if (b.c > last) up += b.c - last;
      last = b.c;
    }
  })();
  return async () => { on = false; await run; return up; };
}

async function wound(ctx, c) {
  const b0 = await barsOf(c);
  await c.cmd(`sethpbase:${b0.b + 60}`); // the maximum rises, the bar does not: 60 points to heal
  await c.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[1]) >= ${b0.b + 58}`, STEP, `${c.name}: the raised maximum`);
  await ctx.sleep(11_000); // the server's base-step window, before any later step
  return barsOf(c);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: HOME };
  const a = await ctx.launchClient('ab-a', '', boot);
  const b = await ctx.launchClient('ab-b', '', boot);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppeted the manor (the peer holds it)');
  for (const c of [a, b]) await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, `${c.name}: the peer reports the bars`);

  await toughen(ctx, a, 2); // Creeper fights back once struck
  await ctx.sleep(11_000); // the server's base-step window after the last rung

  // --- 1. wounded, no fight.
  const w1 = await wound(ctx, a);
  assert.ok(w1 && w1.c <= w1.b - 40, `A is not wounded after the base step: ${JSON.stringify(w1)}`);
  ctx.log(`ok: 1. A wounded at ${w1.c}/${w1.b}`);

  // --- 2. a vetoed (or reflected) cast at a friend gives nothing.
  const ap = await poseOf(a);
  await b.cmd(`snapto:${Math.round(ap.x + 90)},${Math.round(ap.y)},${Math.round(ap.z + 8)}`);
  await prepareCast(a, ctx, SPELL, 'mysticism'); // the school of Absorb Health
  await b.cmd(`give:${REFLECT}`);
  await ctx.sleep(2_000);
  await b.cmd(`use:${REFLECT}`);
  await ctx.sleep(2_000);
  const stopB = await watchRises(ctx, a);
  for (let i = 0; i < 3; i++) await castAt(a, ctx, await poseOf(b));
  await ctx.sleep(5_000);
  const upB = await stopB();
  assert.ok(upB <= 1, `A's health rose by ${upB} from casts B reflected (or the veto refused)`);
  ctx.log('ok: 2. a cast at a friend healed A by nothing');

  // --- 3. the real cast at a creature; A gains what it lost, once.
  const victim = VICTIM;
  await a.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(victim)}];return !!r&&!r.dead&&r.hp>=55;})()`, 60_000, `A sees ${victim} unhurt`);
  let p = (await probeOf(a))[victim];
  await a.cmd(`snapto:${Math.round(p.x + 70)},${Math.round(p.y)},${Math.round(p.z + 8)}`);
  await ctx.sleep(3_000);
  const hp0 = (await probeOf(a))[victim]?.hp;
  const stop = await watchRises(ctx, a);
  for (let i = 0; i < 6; i++) {
    p = (await probeOf(a))[victim];
    if (!p || p.dead || p.hp < hp0 - 1) break;
    await castAt(a, ctx, p);
    await ctx.sleep(2_500); // one hit at a time: the second could overkill, and a heal is the full roll
  }
  await ctx.sleep(4_000); // the effect's second runs out; the avatar reports at 4 Hz
  const gained = await stop();
  const end = (await probeOf(a))[victim], hp1 = end?.hp ?? 0;
  const lost = Math.max(0, hp0 - hp1);
  ctx.log(`${victim}: ${hp0} -> ${hp1} (lost ${lost}); A gained ${gained}`);
  assert.ok(end && !end.dead && hp1 > 0, `${victim} died: its loss no longer measures the roll`);
  assert.ok(lost >= 1, `A's ${SPELL} never drained the creature on the peer`);
  assert.ok(gained >= 1, `A's health did not rise from the absorb (finding 264: the gain stayed on the avatar)`);
  assert.ok(gained <= lost + 3, `A gained ${gained} from a ${lost}-point drain: paid twice (finding 265)`);
  ctx.log('ok: 3. Absorb Health healed A by what the creature lost, once');

  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, `${c.name}: Lua errors:\n` + c.luaErrors().join('\n'));
  ctx.log(`PASS: Absorb Health healed A once by what the peer drained, and a reflected cast healed nothing`);
}
