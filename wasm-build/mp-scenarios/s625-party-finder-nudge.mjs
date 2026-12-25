// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s625: A SOLO NEW CHARACTER STEPPING OUT OF THE CENSUS OFFICE IS NUDGED TO THE PARTY FINDER,
// WHICH LISTS WHO IS LOOKING FOR A GROUP; ONE ALREADY IN A PARTY IS NOT (OT3-73).
//
// The server watches cell changes (social.onCellChange): a character below the Novice level (5)
// with no party, leaving a chargen cell (the prison ship, the census office) for the world, gets
// PartyFinder {nudge:true, players:[...]} once. social.lua mirrors it (window.omw.state.partyFinder
// = {seq, nudge, lfg, players}); since OT3-1063 finding 201 it says nothing in chat (clean HUD);
// the overlay opens the O panel's party finder. The finder lists online players flagged LFG
// (social op SetLfg) who are unpartied or lead a party with room.
//
//   1. A and B start in the census office (new characters, level 1). B flags itself looking for
//      a group (social:SetLfg:on): the server answers it and B's own finder says lfg.
//   2. A walks out through the office's load door (door:enter): A's page gets a fresh nudge
//      (seq moved, nudge true) whose list names B.
//   3. A invites B from the finder and B accepts (a party of two). B walks out the same way: B is
//      in a party, so B gets NO nudge (B's finder seq does not move with nudge true).
// Shared kill credit and own loot for the party in the dungeon the nudge names (Addamasartus) is
// the general party rule, proven by s198 (OT3-82/90).
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without a harness run): door:enter from the office
// picks a load door whose destination is outside (s444 leaves it this way); the server's display
// name of a harness client is its label plus the run id (acctName).
// RETAIL DATA + the managed sim peer.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SEYDA, STEP, acctName } from './_phase.mjs';
import { throughDoor } from './_dayone.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
const OFFICE = 'Seyda Neen, Census and Excise Office';
const OUTSIDE = /^-?\d+,-?\d+$|^seyda neen$/i;
const finderOf = async (c) => JSON.parse(String(await c.eval("window.omw.state.partyFinder||'{}'")));
const seqOf = async (c) => Number((await finderOf(c)).seq || 0);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: OFFICE };
  const a = await ctx.launchClient('pf-a', '', boot);
  const b = await ctx.launchClient('pf-b', '', boot);
  const nameB = acctName(ctx, 'pf-b').toLowerCase();
  for (const c of [a, b]) {
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name} settled`);
    const cell = String(await c.eval('window.omw.state.cell||""'));
    assert.match(cell.toLowerCase(), /census/, `${c.name} must start in the census office (is in "${cell}")`);
  }

  // --- 1. B is looking for a group.
  await b.eval("window.omw.state.socialResult = ''; 'cleared'");
  await b.cmd('social:SetLfg:on');
  await b.waitFor("JSON.parse(window.omw.state.socialResult||'{}').op === 'SetLfg'", STEP, 'the server answered B\'s SetLfg');
  const lfgRes = JSON.parse(String(await b.eval('window.omw.state.socialResult')));
  assert.ok(lfgRes.ok, `SetLfg refused: ${JSON.stringify(lfgRes)}`);
  await b.waitFor("JSON.parse(window.omw.state.partyFinder||'{}').lfg === true", STEP, 'B\'s own finder says B is looking');
  ctx.log('ok: B is flagged looking for a group');

  // --- 2. A, solo and level 1, steps out of the office: nudged, and B is listed.
  const seqA = await seqOf(a);
  const outA = await throughDoor(ctx, a, OUTSIDE, 'Seyda Neen outside');
  ctx.log(`A left the office for "${outA}"`);
  await a.waitFor(`(function(){var f=JSON.parse(window.omw.state.partyFinder||'{}');return f.nudge===true&&Number(f.seq||0)>${seqA};})()`,
    STEP, 'A (solo, below level 5) got the party-finder nudge on leaving the census office');
  const fa = await finderOf(a);
  ctx.log(`A's finder: ${JSON.stringify(fa)}`);
  const listed = (fa.players || []).find((p) => String(p.name || '').toLowerCase().includes(nameB));
  assert.ok(listed, `the nudge does not list B, who is looking for a group: ${JSON.stringify(fa.players)}`);
  assert.ok(Number(listed.level || 0) < 5, `B is listed at level ${listed.level}, not as a new character`);
  ctx.log('ok: A was nudged and the finder names B');

  // --- 3. A party of two: B leaving the office is not nudged.
  await a.eval("window.omw.state.socialResult = ''; 'cleared'");
  await a.cmd(`social:PartyInvite:${acctName(ctx, 'pf-b')}`);
  await a.waitFor("JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'", STEP, 'the invite was answered');
  const inv = JSON.parse(String(await a.eval('window.omw.state.socialResult')));
  assert.ok(inv.ok, `A's invite of B from the finder was refused: ${JSON.stringify(inv)}`);
  await b.waitFor("JSON.parse(window.omw.state.partyInvites||'[]').length > 0", STEP, 'B got the invite');
  const from = JSON.parse(String(await b.eval("window.omw.state.partyInvites||'[]'")))[0].acct;
  await b.cmd(`social:PartyAccept:${from}`);
  for (const c of [a, b]) {
    await c.waitFor("(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2", STEP, `${c.name} sees a party of two`);
  }
  const seqB = await seqOf(b);
  const outB = await throughDoor(ctx, b, OUTSIDE, 'Seyda Neen outside');
  ctx.log(`B left the office for "${outB}"`);
  await ctx.sleep(10_000);
  const fb = await finderOf(b);
  assert.ok(!(Number(fb.seq || 0) > seqB && fb.nudge === true), `B, in a party, was nudged to find one: ${JSON.stringify(fb)}`);
  ctx.log('PASS: a solo sprout leaving the census office is nudged to the party finder, which lists who is looking; a partied one is not');
}
