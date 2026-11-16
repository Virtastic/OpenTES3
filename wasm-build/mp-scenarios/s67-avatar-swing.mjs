// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s67 (Phase 4C): THE PLAYER'S ATTACK REACHES THEIR AVATAR ON THE PEER.
//
// Melee is computed on the peer now: the owner's use bit rides the input tier (0x0102),
// the peer routes it to the avatar (avatar.lua maps it onto controls.use), the engine swings,
// and the hit is resolved natively against the actors the peer holds -- no client assertion
// in the loop. The client's real swing is cancel-only while the peer simulates (combat.lua
// onPuppetHit); only the degraded relay and the test hooks still forward.
//
// What this proves is the WIRING, end to end: the held mouse button sets the use bit -> input frames
// carry bit 3 -> the peer's avatar consumes them (global.lua stamps `avatarUsing`) -> the
// authoritative pose stream sets flags bit 3 -> the owner's state batch (0x0103) carries it
// -> player.lua mirrors it as `selfFlags`. The swing itself is stock OpenMW: an actor whose
// controls.use is 1 attacks -- the same code path a single-player character uses.
//
// THE WOW MODEL (OT3-300, [limits] clientAuthority, the default since 1.7.0): the server drops
// the peer's avatar pose stream (connection.ts handleAvatarBatch) and sends the owner no self
// samples -- only a refused move's correction -- so `selfFlags` is never written and the old
// first wait timed out every run (sweep 4, the first sweep s67 ran in). That is by design: the
// avatar is placed on the owner's poses. The use bit still rides the input tier to the peer, and
// the avatar logs each rising and falling edge of its controls.use ("[mp] avatar use press:",
// "+0.3s", "release", avatar.lua pressProbe) with the engine's own `attacking`. Under the WoW
// model the wiring is read there: the press reaches the avatar, the engine swings, it releases.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { armMelee, focus } from './_realfight.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
export const bootTimeoutMs = 420_000;

export const serverRules = `
[content]
enforce = "off"
`;

const STEP_TIMEOUT = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) {
    ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset). '
      + 'Run under wasm-build/Dockerfile.harness-peer.');
    return;
  }
  const a = await ctx.launchClient('swinger', '', BOOT);

  const deadline = Date.now() + 300_000;
  let owner = 'none';
  while (Date.now() < deadline) {
    owner = await a.eval('window.omw.state.authorityHolder');
    if (owner && owner !== 'none') break;
    await ctx.sleep(500);
  }
  assert.notEqual(owner, 'none', 'the simulating peer never took the cell');
  ctx.log(`cell owner=${owner}`);

  await a.waitFor(`window.omw.state.clientAuthority === 'true' || window.omw.state.clientAuthority === 'false'`, STEP_TIMEOUT, 'the movement model is known');
  if (String(await a.eval("String(window.omw.state.clientAuthority||'')")) === 'true') {
    await wowSwing(ctx, a);
    return;
  }

  // The state stream must be flowing before the attack, or a missing flag is ambiguous.
  await a.waitFor('window.omw.state.selfFlags !== undefined', STEP_TIMEOUT,
    'the authoritative self state stream reaches the owner (selfFlags mirror)');
  const idle = Number(await a.eval('window.omw.state.selfFlags'));
  assert.equal(idle & 8, 0, `the avatar must not be attacking before the input says so (flags=${idle})`);

  // Hold the attack for 4 s: at 30 Hz input and a 20 Hz peer, the flag has to appear.
  // THE MOUSE BUTTON, HELD 4 s (it used to be the attack: hook, a use bit with no button):
  // the pointer taken like a player takes it, then the press -- watched while it is held.
  // THE WEAPON DRAWN FIRST, as a player readies one: with nothing in hand a click is not an
  // attack, and the attack: hook this replaced set the use bit regardless (#158: no flag in 30 s).
  await armMelee(a);
  await focus(a);
  const held = a.mouseHold(4000);
  ctx.log('holding attack; waiting for the avatar’s attacking flag to come back');
  await a.waitFor('(Number(window.omw.state.selfFlags||0) & 8) === 8', STEP_TIMEOUT,
    'the peer avatar reports attacking (input use bit -> avatar -> state stream)');
  ctx.log('ok: the attack reached the avatar and came back on the authoritative stream');
  await held;

  // And it RELEASES: a held bit that never clears would be a permanently swinging avatar.
  await a.waitFor('(Number(window.omw.state.selfFlags||0) & 8) === 0', STEP_TIMEOUT,
    'the attacking flag clears once the input stops holding it');
  ctx.log('ok: the attack released');
}

// THE WOW MODEL: the same held button, read on the peer's avatar (its pressProbe lines).
const NL = String.fromCharCode(10);
const useLines = (ctx, edge) => String(ctx.peerLogTail(400_000)).split(NL)
  .filter((l) => l.indexOf('[mp] avatar use ' + edge) >= 0);
async function waitPeer(ctx, pred, ms, what) {
  const until = Date.now() + ms;
  for (;;) {
    const v = pred();
    if (v) return v;
    if (Date.now() >= until) throw new Error(`timeout (${ms}ms) waiting on the peer for: ${what}`);
    await ctx.sleep(250);
  }
}
async function wowSwing(ctx, a) {
  assert.equal(typeof ctx.peerLogTail, 'function', 'the harness exposes the peer log (ctx.peerLogTail)');
  await armMelee(a);
  await focus(a); // its 60 ms click may itself press: let that edge pass before the baseline
  await ctx.sleep(2000);
  const press0 = useLines(ctx, 'press:').length, after0 = useLines(ctx, '+0.3s:').length;
  const release0 = useLines(ctx, 'release:').length;
  const held = a.mouseHold(4000);
  ctx.log('holding attack (WoW model); waiting for the press on the peer\'s avatar');
  const press = await waitPeer(ctx, () => useLines(ctx, 'press:')[press0], STEP_TIMEOUT,
    'the avatar\'s controls.use rises (input use bit -> peer -> avatar)');
  ctx.log('ok: the press reached the avatar: ' + press.slice(press.indexOf('[mp]'), press.indexOf('[mp]') + 160));
  // 0.3 s into the press the engine is swinging: the stock attack path, on the peer's body.
  const swing = await waitPeer(ctx, () => useLines(ctx, '+0.3s:')[after0], STEP_TIMEOUT, 'the avatar\'s +0.3 s probe');
  assert.match(swing, /attacking=true/, `the avatar's engine swings 0.3 s into the press: ${swing.slice(swing.indexOf('[mp]'), swing.indexOf('[mp]') + 200)}`);
  ctx.log('ok: the avatar is attacking 0.3 s into the press');
  await held;
  // And it RELEASES: a held bit that never clears would be a permanently swinging avatar.
  await waitPeer(ctx, () => useLines(ctx, 'release:')[release0], STEP_TIMEOUT,
    'the avatar\'s controls.use falls once the input stops holding it');
  ctx.log('ok: the attack released on the avatar');
}
