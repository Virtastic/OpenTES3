// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2015: A FRIEND'S SHIELD OUTLIVES THE SIMULATOR (OT3-1063, finding 865). What another player or an NPC puts on
// a player runs on that player's body on the sim peer. The peer told the player's own screen and nobody else, so
// a restarted peer built the body without it: the icon ran on, the protection was gone.
//
// The play: H throws a real spell, Shield for 240 s, at A. The peer is killed like a crash and comes back. The
// new engine must list the Shield on A's body with less than the full time left ("carries on under", read from the
// engine's own list of active spells one beat after it was handed over). A's screen shows it all along.
//
// Needs the peer image with finding 865 (peer Lua, server) and the engine bake (TEST_HOOKS). First run 28 December: H stood 60 units away, and this
// spell is no touch: it is thrown (range 2), and the two were strangers,
// whose bodies nothing thrown touches (scripts/mp/ghosts.lua). A party now, and 400 units, as in s520.
import assert from 'node:assert/strict';
import { holderOf, restartPeer, until } from './_peerdown.mjs';
import { BOOT, partyUp, srvEvents } from './_phase.mjs';
import { castAt, prepareCast } from './_spell.mjs';

export const managedPeer = true;
export const timeoutMs = 20 * 60_000;
const SHIELD = 'sp_touchprotect'; // Morrowind.esm: on target (thrown), Shield 20 to 40, 240 s, cost 1
const FULL_S = 240;

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, h] = await Promise.all([ctx.launchClient('sh-a', '', BOOT), ctx.launchClient('sh-h', '', BOOT)]);
  await a.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'the peer drives A');
  await a.waitFor('Number(window.omw.state.playerId||0) > 0', 30_000, 'A knows its id');
  await until(ctx, 300_000, 'the server never brought its peer up', async () => (await holderOf(a)) !== 'none');
  const id = Number(await a.eval('window.omw.state.playerId'));
  const puppet = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(id))}]||null)`;
  const at = await until(ctx, 30_000, 'H never saw A', async () => JSON.parse(await h.eval(`JSON.stringify(${puppet})`)));
  const under = async () => { await a.cmd('actives'); await ctx.sleep(400); return String(await a.eval('window.omw.state.actives||""')).toLowerCase().includes(SHIELD); };

  // Friends: what is thrown flies past a stranger's body (scripts/mp/ghosts.lua), and help lands on a party member.
  await partyUp(ctx, a, [[h, 'sh-h']]);

  // 1. The Shield, by a real cast.
  await h.cmd(`snapto:${Math.round(at.x + 400)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
  await ctx.sleep(3_000);
  await prepareCast(h, ctx, SHIELD, 'alteration');
  let casts = 0;
  await until(ctx, 60_000, `H's ${SHIELD} never landed on A`, async () => {
    await castAt(h, ctx, JSON.parse(await h.eval(`JSON.stringify(${puppet})`)) ?? at);
    casts++;
    const landed = srvEvents(ctx, 'state.peer_effects').some((e) => (e.add ?? []).includes(SHIELD));
    if (landed || casts % 5 === 0) ctx.log(`   cast ${casts}: ${landed ? 'landed' : 'nothing yet'}; H threw ${await h.eval('window.omw.state.projSent||0')}, last hit passed on: ${await h.eval('String(window.omw.state.spellFwd||"none")')}`);
    return landed;
  });
  await until(ctx, 15_000, 'A never showed the Shield', under);

  // 2. The peer dies like a crash and comes back.
  const { lines, stillMs } = await restartPeer(ctx, a);
  const said = lines.filter((l) => l.includes(`avatar #${id} carries on under:`));
  ctx.log(`peer: ${said.map((l) => l.trim()).join(' / ') || 'nothing about what A is under'}`);
  const m = said.map((l) => new RegExp(`${SHIELD} (\\d+)s`, 'i').exec(l)).find(Boolean);
  assert.ok(m, 'the new engine does not have the Shield on A\'s body');
  assert.ok(Number(m[1]) > 0 && Number(m[1]) <= FULL_S - stillMs / 1000, `it should run on, not start again: ${m[1]} s left of ${FULL_S} after ${(stillMs / 1000).toFixed(0)} s of standstill`);
  assert.ok(await under(), 'A\'s own screen lost the Shield');
  ctx.log('ok: the friend\'s Shield is on the new body for the time it had left');
}
