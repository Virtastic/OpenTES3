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
//   2. A casts the retail "absorb health" (touch) at a named creature on the peer until the
//      creature's health falls. A's peer-reported health rises by about what the creature lost,
//      NOT twice that (the gain stays within the creature's loss + 3).
//   3. B drinks a Potion of Reflection (p_reflection_s); A, wounded again, casts the same spell at
//      B. A's health does not rise (reflected, or refused by the PvP veto: either way no gain).
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1 + a peer image with
// b25c015f7 and the finding 265 commit. Not run at commit time.
import assert from 'node:assert/strict';
import { RETAIL, BOOT, STEP } from './_phase.mjs';
import { pickUntil } from './_probe.mjs';
import { barsOf, poseOf } from './_dayone.mjs';
import { castAt, prepareCast } from './_spell.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;

const SPELL = 'absorb health'; // Morrowind.esm SPEL: Absorb Health, touch
const REFLECT = 'p_reflection_s';
const SPOT = '-12500,-53100,512'; // s112's creatures, cell -2,-7

const probeOf = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
const netObjs = async (c) => JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'));

async function wound(ctx, c) {
  const b0 = await barsOf(c);
  await c.cmd(`sethpbase:${b0.b + 60}`); // the maximum rises, the bar does not: 60 points to heal
  await c.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[1]) >= ${b0.b + 58}`, STEP, `${c.name}: the raised maximum`);
  await ctx.sleep(11_000); // the server's base-step window, before any later step
  return barsOf(c);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-7')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('ab-a', '', BOOT);
  await a.cmd('snapto:' + SPOT);
  await a.waitFor('Object.keys(JSON.parse(window.omw.state.netObjects||"{}")).length > 0', 120_000, 'A built a named creature');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 30_000, 'A puppeted the cell actors');
  await a.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'the peer reports the bars');

  // --- 1. wounded, no fight.
  const w1 = await wound(ctx, a);
  assert.ok(w1 && w1.c <= w1.b - 40, `A is not wounded after the base step: ${JSON.stringify(w1)}`);
  ctx.log(`ok: 1. A wounded at ${w1.c}/${w1.b}`);

  // --- 2. the real cast at a creature; A gains what it lost, once.
  const { found: victim } = await pickUntil(ctx, async () => [Object.values(await netObjs(a)), await probeOf(a)],
    (names, probe) => names.find((r) => probe[r] && !probe[r].dead && probe[r].hp >= 30));
  assert.ok(victim, 'no living named creature with 30+ health');
  let p = (await probeOf(a))[victim];
  await a.cmd(`snapto:${Math.round(p.x + 70)},${Math.round(p.y)},${Math.round(p.z + 8)}`);
  await ctx.sleep(3_000);
  await prepareCast(a, ctx, SPELL, 'destruction');
  const hp0 = (await probeOf(a))[victim]?.hp;
  const a0 = await barsOf(a);
  for (let i = 0; i < 6; i++) {
    p = (await probeOf(a))[victim];
    if (!p || p.dead || p.hp < hp0 - 1) break;
    await castAt(a, ctx, p);
  }
  await ctx.sleep(8_000); // the effect's duration runs out; the avatar reports at 4 Hz
  const hp1 = (await probeOf(a))[victim]?.hp ?? 0;
  const a1 = await barsOf(a);
  const lost = Math.max(0, hp0 - hp1), gained = a1.c - a0.c;
  ctx.log(`creature ${victim}: ${hp0} -> ${hp1} (lost ${lost}); A ${a0.c} -> ${a1.c} (gained ${gained})`);
  assert.ok(lost >= 1, `A's ${SPELL} never drained the creature on the peer`);
  assert.ok(gained >= 1, `A's health did not rise from the absorb (finding 264: the gain stayed on the avatar)`);
  assert.ok(gained <= lost + 3, `A gained ${gained} from a ${lost}-point drain: paid twice (finding 265)`);
  ctx.log('ok: 2. Absorb Health healed A by what the creature lost, once');

  // --- 3. a reflected (or vetoed) cast at a friend gives nothing.
  const b = await ctx.launchClient('ab-b', '', BOOT);
  const ap = await poseOf(a);
  await b.cmd(`snapto:${Math.round(ap.x + 90)},${Math.round(ap.y)},${Math.round(ap.z + 8)}`);
  await b.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'B: the peer reports the bars');
  await b.cmd(`give:${REFLECT}`);
  await ctx.sleep(2_000);
  await b.cmd(`use:${REFLECT}`);
  await ctx.sleep(4_000);
  const w3 = await wound(ctx, a);
  for (let i = 0; i < 3; i++) await castAt(a, ctx, await poseOf(b));
  await ctx.sleep(8_000);
  const a3 = await barsOf(a);
  assert.ok(a3.c <= w3.c + 1, `A's health rose ${w3.c} -> ${a3.c} from a cast B reflected (or the veto refused)`);
  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, `${c.name}: Lua errors:\n` + c.luaErrors().join('\n'));
  ctx.log(`PASS: Absorb Health healed A once by what the peer drained, and a reflected cast healed nothing`);
}
