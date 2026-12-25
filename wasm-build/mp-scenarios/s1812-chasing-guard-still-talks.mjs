// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1812: THE GUARD WHO CHASED A THIEF STILL TALKS TO EVERYONE ELSE (finding 561). A steals in front of the
// guard of Fort Frostmoth's supply room (the place of a live arrest, 2026-12-18); the chase is relayed to
// every viewer. Put on B's AI-off copy it never ended, and Npc::activate answered B "in combat" for the rest
// of the visit.
//   * A takes an owned item with the guard in the room: A is wanted;
//   * B, wanted for nothing, walks up to that guard and talks to him while A is wanted, twice, ten seconds
//     apart: a dialogue opens both times and offers no jail-or-resist choice.
// RETAIL DATA (Bloodmoon) + sim peer + TEST_HOOKS. Unrun at commit time (node --check only).
import assert from 'node:assert/strict';
import { bot, talkTo } from './_dialogue.mjs';
import { scriptMove } from './_contract.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;
export const managedPeer = true;
export const serverRules = `
[content]
enforce = "off"
`;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const ROOM = 'Fort Frostmoth, Supply Room';
export const GUARD = 'bm_imperial guard';
const RESIST = 3;
const isArrest = (r) => Array.isArray(r.choices) && r.choices.includes(RESIST);

export default async function run(ctx) {
  const peer = ctx.startSimPeer('-2,-9');
  if (!peer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset)'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('lightfinger', '', BOOT), ctx.launchClient('bystander', '', BOOT)]);
  const via = async (c) => {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: the peer holds the cell`);
    return Object.keys(JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"')))[0];
  };
  await scriptMove(ctx, a, await via(a), `Player->PositionCell 3760 4060 15110 0 "${ROOM}"`, '/supply room/i', 'into the supply room');
  await scriptMove(ctx, b, await via(b), `Player->PositionCell 3800 4180 15110 0 "${ROOM}"`, '/supply room/i', 'into the supply room');
  for (const c of [a, b]) {
    await c.waitFor(`Object.keys(JSON.parse(window.omw.state.actorProbe||"{}")).includes(${JSON.stringify(GUARD)})`, 90_000, `${c.name} sees the guard`);
  }
  await ctx.sleep(3_000);
  await a.cmd('takeowned');
  await a.waitFor('String(window.omw.state.takeOwned||"") !== ""', 30_000, 'A picked something to steal');
  const what = String(await a.eval('window.omw.state.takeOwned'));
  assert.ok(!what.startsWith('none'), `nothing loose and owned in this room: ${what}`);
  await a.waitFor('Number(window.omw.state.bounty||"0") > 0', 60_000, 'A is wanted (the guard saw it)');
  ctx.log(`A stole ${what}; bounty ${await a.eval('window.omw.state.bounty')}`);
  await ctx.sleep(3_000); // the chase has been relayed

  for (const when of ['while A is wanted', 'ten seconds later']) {
    const r = await talkTo(ctx, b, GUARD).catch((e) => { throw new Error(`B could not talk to the guard ${when} (finding 561): ${e.message}`); });
    assert.ok(r.info || (r.topics || []).length > 0, `the guard would not talk to B ${when} (finding 561)`);
    assert.ok(!isArrest(r), `B, wanted for nothing, was offered the arrest ${when} (choices ${JSON.stringify(r.choices)})`);
    await bot(b, 'bye', { allowFail: true });
    await ctx.sleep(10_000);
  }
  assert.equal(String(await b.eval('window.omw.state.bounty||"0"')), '0', 'B is wanted for nothing');
  assert.deepEqual(b.luaErrors(), [], 'no Lua error on the bystander (live: "target must be a player")');
  ctx.log('ok: the guard chased the thief and still talked to the bystander');
}
