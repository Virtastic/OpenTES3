// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1607: A FRIEND'S CURE COMMON DISEASE OTHER CURES THE PLAYER, AND IT STAYS CURED. OT3-1063
// finding 260 (OT3-1708, ed7d106db). A's touch cure on B is routed to B's AVATAR on the peer
// (combat.ts resolveOwner); the cure is instant, so no active effect is ever relayed, and before
// the fix B's record and spellbook kept the disease while the avatar lost it. The peer now reports
// the spell the world cured (avatars.lua reconcile.worldCuredSpells -> spellsRemove), the server
// drops it from the record and sends SelfSpells remove (playerstate.ts, state.peer_spell_cured).
//
// What it proves:
//   1. B learns a common disease (ataxia); the stored record lists it.
//   2. A, beside B, casts the retail "cure common disease other" (touch) at B, for real (the
//      spell stance and the use key: _spell.mjs), until the server logs state.peer_spell_cured
//      for B.
//   3. B's stored record no longer lists ataxia, and no stale report puts it back (8 s later).
//   4. B relogs (a fresh tab: what it holds came from the server): the record still has no
//      ataxia, and nothing re-adds it after the relog.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1 + a peer image with
// ed7d106db. Not run at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SEYDA, STEP, BOOT, seydaPair } from './_phase.mjs';
import { relogFresh, srvMatching } from './_journey.mjs';
import { markAs, recordUntil } from './_systems.mjs';
import { raisePool, snapTo } from './_dayone.mjs';
import { castAt, prepareCast } from './_spell.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const SPELL = 'cure common disease other'; // Morrowind.esm SPEL: Cure Common Disease, touch
const DISEASE = 'ataxia';
const MA = 1607, MB = 1608;
const SPOT = { x: -15000, y: -67712, z: 200 }; // the shore west of Seyda Neen (s1339), cell -2,-9

const spellsOf = (d) => (d?.spells ?? []).map((s) => String(s).toLowerCase());
const hasDisease = (d) => spellsOf(d).includes(DISEASE);
const curedLines = (ctx) => srvMatching(ctx, /^state\.peer_spell_cured$/).length;
const poseOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let [a, b] = await seydaPair(ctx, ['cd-a', 'cd-b']);

  // --- 1. marks; B catches the disease, and the record says so.
  await markAs(a, MA);
  await markAs(b, MB);
  for (const c of [a, b]) await raisePool(c);
  await b.cmd(`learnspell:${DISEASE}`);
  const d1 = await recordUntil(ctx, MB, hasDisease);
  assert.ok(hasDisease(d1), `B's ${DISEASE} never reached the stored spellbook (spells: ${JSON.stringify(spellsOf(d1))})`);
  ctx.log(`ok: 1. B's record lists ${DISEASE}`);

  // --- 2. side by side, A casts the cure at B (touch range) until the server hears it.
  await snapTo(ctx, a, SPOT, { cell: SEYDA, what: 'open ground in Seyda Neen', within: 600 });
  await snapTo(ctx, b, { x: SPOT.x + 90, y: SPOT.y, z: SPOT.z }, { cell: SEYDA, what: 'beside A', within: 600 });
  await ctx.sleep(4_000); // B's puppet reaches A's screen where B stands
  await prepareCast(a, ctx, SPELL, 'restoration');
  const cured0 = curedLines(ctx);
  for (let i = 0; i < 6 && curedLines(ctx) === cured0; i++) {
    const p = await poseOf(b);
    assert.ok(p, 'B reports no pose');
    await castAt(a, ctx, p);
    await ctx.sleep(3_000); // the avatar tick reports every few seconds
  }
  assert.ok(curedLines(ctx) > cured0, `A's ${SPELL} never cured B on the peer (no state.peer_spell_cured): the cure landed on the avatar only (finding 260), or never landed`);
  ctx.log(`ok: 2. A's ${SPELL} cured B's avatar and the server heard it`);

  // --- 3. the record drops it, and nothing puts it back.
  let d3 = await recordUntil(ctx, MB, (d) => !hasDisease(d));
  assert.ok(!hasDisease(d3), `B's stored spellbook still lists ${DISEASE} after the cure (spells: ${JSON.stringify(spellsOf(d3))})`);
  await ctx.sleep(8_000);
  d3 = await recordUntil(ctx, MB, () => true, 1_000);
  assert.ok(!hasDisease(d3), `${DISEASE} came back to B's stored spellbook 8 s after the cure (a stale report re-added it)`);
  ctx.log('ok: 3. the record dropped the disease and kept it dropped');

  // --- 4. B relogs: still cured.
  b = await relogFresh(ctx, b, 'cd-b', BOOT);
  await b.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'B: the peer reports the bars after the relog');
  await ctx.sleep(10_000); // the avatar's first effects ticks after the rejoin
  const d4 = await recordUntil(ctx, MB, () => true, 1_000);
  assert.ok(!hasDisease(d4), `after B's relog the stored spellbook lists ${DISEASE} again (spells: ${JSON.stringify(spellsOf(d4))})`);
  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, `${c.name}: Lua errors:\n` + c.luaErrors().join('\n'));
  ctx.log(`PASS: A's real ${SPELL} cured B's ${DISEASE} in the record, it stayed cured, and B's relog did not bring it back`);
}
