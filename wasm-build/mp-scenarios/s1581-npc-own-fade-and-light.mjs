// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1581 (OT3-1538, pass 199's missing NPC case; WRITTEN WITHOUT A RUN): A PEER-HELD NPC'S OWN
// INVISIBILITY AND LIGHT REACH BOTH WATCHERS' DRAW.
//
// b756c7363: actors.lua MP_ActorEffects adds the holder's ACTOR_VISIBLE_EFFECT set to an NPC puppet
// from Lua with the puppet as caster (like a friend's MP_AvatarActiveSpells), but the spelleffects.cpp
// puppet seam let only PLAYER puppets' mirrors through (isPlayerPuppet): an NPC the peer made
// invisible was drawn solid on every client, a lit one lit nothing, and each add went back to the
// server as a hit. s1545 proves the friend case; this is the NPC case.
//
// Two retail clients in Seyda Neen (seydaPair), the managed sim peer, both at night (pinHour 23, each
// character's own rest clock) so the light shows. Fargoth (peer-held, walks the village) is the NPC:
//   1. before   both watchers' rows of Fargoth: inv 0, alpha ~1, light 0.
//   2. invis    A orders him (mwscriptas:, a client-class script's ExplodeSpell on a puppet = a cast
//               ORDER for the holder, s1481 leg 7's seam) to cast retail "invisibility" (self, 30 s).
//               Both rows: inv > 0 (the effect is in the PUPPET's MagicEffects) and alpha <= 0.1
//               (mp.testActorFade: what CharacterController::setVisibility gave the Animation).
//   3. expiry   after the 30 s, both rows inv 0 and alpha >= 0.99 (no stuck fade).
//   4. light    retail "light" is a TARGET spell (Light 20, area 30, 30 s; no retail spell carries
//               Light on Self), so an ordered cast fires a bolt away from Fargoth and he never has it
//               (proof 13: light 0 on both, a measurement fault, docs/graphics-overhaul/
//               effects-s1581-npc-light-root-cause.md). Instead A casts it AT him (castspellat:, the
//               castat: magic path with the named shared spell): the peer applies it to the NPC it
//               holds (combat.lua MP_CombatSpellHit, activeSpells:add). Discriminator first: the
//               peer's own `[npcfx] peer fargoth light=N` line (actors.lua @testhook); peer 0 = the
//               setup failed, peer > 0 and a watcher 0 = a real replication bug. Then both rows:
//               light > 0 (the engine's setLightEffect reads exactly this magnitude).
// Every step faces Fargoth in first person on both watchers and saves a frame (frameStats on the
// centre box, harness-out/s1581/), recorded with its mean colour: the frames are the picture, the
// rows are the verdict (Fargoth walks, so a plate-free pixel bound would judge his path, not the fade).
// Before b756c7363 step 2 reads inv 0 alpha 1 and step 4 light 0 on both: that is also why s1481 leg 7
// (OT3-1578) never saw its slaver's Invisibility (its row reads the same MagicEffects).
// Needs a TEST_HOOKS engine with 035b41b31 + b756c7363 and this commit's probe fields (row.light,
// row.alpha); an older engine fails step 2 with "row has no alpha".
//
//   SCENARIOS="s1581" ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { RETAIL, ROOT, SCRIPT_CLASSES_RULES, peerLines, scriptClassesEnv, seydaPair, waitClasses } from './_phase.mjs';
import { pinHour, setupCamera } from './_fixedpose.mjs';

export const managedPeer = true;
// The order is a client-class script's (ordersPuppet: the class table on the client, and the server's
// acceptScriptOrders): both need [sharing] scriptClasses, which defaults off. Proof 16cdd7c5
// (OT3-1538): without it the client never classed matchmakefons, ExplodeSpell ran on A's own puppet
// copy, no ScriptOrder reached the server, and Fargoth never cast (inv 0 / light 0 on both).
export const serverEnv = scriptClassesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const timeoutMs = 20 * 60_000;

export const NPC = 'fargoth';
export const ORDER_SCRIPT = 'matchmakefons'; // client-class, no server special case (s1481 leg 7)
export const SPELLS = { invis: 'invisibility', light: 'light' }; // retail, 30 s each
/** Each retail spell's range (Morrowind.esm SPEL). Only a Self spell may go through ExplodeSpell: a
 *  caster never receives its own Target/Touch spell (pinned by server/test/s1581plan.test.ts). */
export const SPELL_RANGE = { invisibility: 'self', light: 'target' };
/** The spells the scenario orders through ExplodeSpell (all Self). */
export const EXPLODE_SPELLS = [SPELLS.invis];
export const EFFECT_S = 30;
const SEE_MS = 20_000;
const SHOTS = join(ROOT, 'wasm-build', 'harness-out', 's1581');

/** The verdicts, pure (pinned by server/test/s1581plan.test.ts). null = as wanted, else why not. */
export const CHECKS = {
  before: (r) => (!r ? 'no row' : Number(r.inv) > 0 ? `inv ${r.inv} before any cast` : null),
  invis: (r) => (!r ? 'no row'
    : !(Number(r.inv) > 0) ? `inv ${r.inv ?? '-'}: the peer's Invisibility never reached the puppet's MagicEffects`
      : r.alpha === undefined ? 'row has no alpha (engine without mp.testActorFade / this probe)'
        : !(r.alpha >= 0 && r.alpha <= 0.1) ? `alpha ${r.alpha}: in MagicEffects but not drawn faded` : null),
  expired: (r) => (!r ? 'no row' : Number(r.inv) > 0 ? `inv ${r.inv} after ${EFFECT_S} s`
    : r.alpha !== undefined && !(r.alpha >= 0.99) ? `alpha ${r.alpha}: the fade stuck` : null),
  light: (r) => (!r ? 'no row' : !(Number(r.light) > 0) ? `light ${r.light ?? '-'}: the peer's Light never reached the puppet` : null),
};

const rowOf = async (c) => JSON.parse(String(await c.eval(`JSON.stringify(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]||null)`)));

/** Wait until CHECKS[step] holds for `c`'s row (or SEE_MS); then face him and keep a frame. */
async function see(ctx, c, step, out) {
  let r = null, why = 'never read';
  for (const until = Date.now() + SEE_MS; Date.now() < until; await ctx.sleep(500)) {
    r = await rowOf(c);
    why = CHECKS[step](r);
    if (!why) break;
  }
  let frame = null;
  if (r) {
    try {
      await c.cmd(`face:${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.z + 60)}`);
      await ctx.sleep(800);
      const file = join(SHOTS, `${step}-${c.name}.png`);
      frame = await c.frameStats({ x: 0.4, y: 0.3, w: 0.2, h: 0.4 }, file);
    } catch (e) { frame = `no frame: ${String(e.message || e).split('\n')[0]}`; }
  }
  const line = `${step}: ${c.name} row ${r ? JSON.stringify({ inv: r.inv, cham: r.cham, light: r.light, alpha: r.alpha, puppet: r.puppet }) : '-'} -- ${why || 'ok'}; frame ${JSON.stringify(frame)}`;
  ctx.log('  ' + line);
  if (why) out.push(line);
}

async function order(ctx, a, spell) {
  if (SPELL_RANGE[spell] !== 'self') throw new Error(`${spell} is ${SPELL_RANGE[spell]}-range: an ordered cast never lands on the caster`);
  const n = a.logMatches(/\[mp\] mpTestRunScript/).length;
  await a.cmd(`mwscriptas:${ORDER_SCRIPT}:${NPC}:ExplodeSpell "${spell}"`);
  await ctx.sleep(1_500);
  ctx.log(`  ordered ${NPC} to cast ${spell}: ${a.logMatches(/\[mp\] mpTestRunScript/).slice(n).join(' | ') || 'no mpTestRunScript line'}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  mkdirSync(SHOTS, { recursive: true });
  const [a, b] = await seydaPair(ctx, ['npcfx-a', 'npcfx-b']);
  for (const c of [a, b]) ctx.log(`  ${c.name}: ${await waitClasses(c)}`);
  for (const c of [a, b]) {
    await c.dismissTour(3000).catch(() => {});
    ctx.log(`  ${c.name}: camera ${await setupCamera(ctx, c).catch((e) => 'NOT first person: ' + String(e.message || e).split('\n')[0])}`);
    const h = await pinHour(ctx, c, 23);
    ctx.log(`  ${c.name}: hour ${h.hour}${h.problem ? ' (' + h.problem + ': the light frames are daylight)' : ''}`);
  }
  const findings = [];
  for (const c of [a, b]) await see(ctx, c, 'before', findings);
  assert.equal(findings.length, 0, `Fargoth not seen plainly before any cast:\n  ${findings.join('\n  ')}`);

  await order(ctx, a, SPELLS.invis);
  for (const c of [a, b]) await see(ctx, c, 'invis', findings);
  const invisOk = findings.length === 0;
  if (invisOk) {
    await ctx.sleep(EFFECT_S * 1000);
    for (const c of [a, b]) await see(ctx, c, 'expired', findings);
  }

  // Light: A's cast AT Fargoth; the peer applies it. The peer's own value is read first.
  const peerLight = () => peerLines(ctx).map((l) => /\[npcfx\] peer (\S+) light=([\d.]+)/.exec(l))
    .filter((m) => m && m[1].toLowerCase() === NPC).map((m) => Number(m[2]));
  const before = peerLight().length;
  await a.cmd(`castspellat:${SPELLS.light}:${NPC}`);
  let peerMag = null;
  for (const until = Date.now() + SEE_MS; Date.now() < until; await ctx.sleep(500)) {
    const seen = peerLight().slice(before).filter((v) => v > 0);
    if (seen.length) { peerMag = seen[seen.length - 1]; break; }
  }
  ctx.log(`  light: castAt ${await a.eval('String(window.omw.state.castAt||"")')}; peer light ${peerMag ?? '0 / no line'}`);
  assert.ok(peerMag > 0, `MEASUREMENT: the peer never had Light on ${NPC} (no [npcfx] peer line > 0), so the watchers cannot be judged`);
  for (const c of [a, b]) await see(ctx, c, 'light', findings);

  if (findings.length) {
    const peer = peerLines(ctx).filter((l) => /cast|ScriptOrder|script_order|ActorEffects/i.test(l)).slice(-10);
    if (peer.length) ctx.log('  peer lines:\n    ' + peer.join('\n    '));
  }
  assert.equal(findings.length, 0, `the peer's own effects on ${NPC} did not reach both watchers (OT3-1538):\n  ${findings.join('\n  ')}`);
}
