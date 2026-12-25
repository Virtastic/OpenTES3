// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s208: A PARTY SEES ONE WORLD, THE ANCHOR'S (OT3-273, phase/partyphase.ts).
//
//   0. B kills a peaceful townsperson X privately (s207's fork) and so holds dead:X; A is fresh.
//   1. A invites B: A leads and is the anchor. B, co-present, FOLLOWS A's world: X stands on
//      both screens (server: phase.party_shift for B, reason joined).
//   2. A (the leader) syncs the party to B (PartySync B): B is the anchor, A follows B's world:
//      X is gone on both screens (phase.party_shift for A, reason anchor_changed).
//   3. A leaves the party: A is back in A's own world and sees X again within 2 s, with no
//      load screen: the server sends per-ref deltas (one ref differs, far under SHIFT_DIFF_CAP),
//      never a whole-cell CellSnapshotReplace (no world.cell_snapshot_replace for the cell),
//      and the page's #loading stays hidden. phase.party_shift for A, reason left_party.
//
// Every shift is asserted twice: on the server's phase.party_shift line (it names the player:
// id, name, reason, viewing, anchorName) and on THAT client's own mirror of the PhaseShift event
// (player.lua -> window.omw.state.phaseShift = {viewing, anchorName, reason, at}).
// RETAIL DATA + a simulating sim peer required.
import assert from 'node:assert/strict';
import { PEACEFUL, RETAIL, SEYDA, STEP, deadOrGoneExpr, deadExpr, goneExpr, hitUntil, partyUp, pickShared, seydaPair, srvEvents, standingExpr, waitSrv } from './_phase.mjs';

const loadingShown = "(function(){var el=document.getElementById('loading');return !!el && !el.classList.contains('hide') && el.style.display !== 'none';})()";

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const peer = ctx.startSimPeer(SEYDA);
  if (!peer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['pp-a', 'pp-b']);
  const X = await pickShared(ctx, [a, b], PEACEFUL);
  const nameA = `pp-a-${ctx.runId}`, nameB = `pp-b-${ctx.runId}`;
  const shiftsOf = (name) => srvEvents(ctx, 'phase.party_shift').filter((e) => String(e.name).toLowerCase() === name.toLowerCase());
  // The client's own record of its last PhaseShift: viewing / reason, and whose world (anchorName
  // holds the anchor's display name, which contains their launch label).
  const shiftOn = (c, viewing, reason, anchorLabel) => c.waitFor(`(function(){var s=JSON.parse(window.omw.state.phaseShift||'{}');`
    + `return s.viewing===${JSON.stringify(viewing)}&&s.reason===${JSON.stringify(reason)}`
    + (anchorLabel ? `&&String(s.anchorName||'').toLowerCase().indexOf(${JSON.stringify(anchorLabel)})>=0` : '')
    + ';})()', STEP, `${c.name}'s page recorded PhaseShift ${viewing}/${reason}${anchorLabel ? ' anchored on ' + anchorLabel : ''}`);

  // --- 0. B's private kill: B holds dead:X, A does not.
  assert.ok(await hitUntil(ctx, b, X, deadOrGoneExpr(X), { budgetMs: 120_000 }) >= 0, `B never killed "${X}"`);
  await waitSrv(ctx, 'phase.fork_end', (es) => es.find((e) => e.why === 'killed'), STEP, "B's fork ended with the kill");
  await ctx.sleep(3_000);
  assert.equal(await a.eval(standingExpr(X)), true, `"${X}" is not standing on A's screen after B's private kill`);
  ctx.log(`B holds dead:${X}; A sees him standing`);

  // --- 1. A's party: A anchors, B follows A's world.
  await partyUp(ctx, a, [[b, 'pp-b']]);
  await waitSrv(ctx, 'phase.party_shift', () => shiftsOf(nameB).find((e) => e.reason === 'joined'), STEP, 'B started following A\'s world');
  await shiftOn(b, 'party', 'joined', 'pp-a');
  await b.waitFor(standingExpr(X), STEP, `B, following A, sees "${X}" again`);
  assert.equal(await a.eval(standingExpr(X)), true, `"${X}" vanished on the anchor's screen`);
  ctx.log('ok: following A, B sees A\'s world (X stands)');

  // --- 2. B becomes the anchor: both see B's world.
  const party = JSON.parse(await a.eval("window.omw.state.party||'{}'"));
  const acctB = (party.members || []).find((m) => String(m.name).toLowerCase() === nameB.toLowerCase())?.acct
    ?? (party.members || []).find((m) => String(m.name).toLowerCase() !== nameA.toLowerCase())?.acct;
  assert.ok(acctB, `B is not in A's party listing: ${JSON.stringify(party)}`);
  await a.eval("window.omw.state.socialResult = ''; 'cleared'");
  await a.cmd(`social:PartySync:${acctB}`);
  await a.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartySync'`, STEP, 'PartySync answered');
  const sync = JSON.parse(await a.eval('window.omw.state.socialResult'));
  assert.ok(sync.ok, `PartySync to B refused: ${sync.detail}`);
  await waitSrv(ctx, 'phase.party_shift', () => shiftsOf(nameA).find((e) => e.reason === 'anchor_changed'), STEP, 'A started following B\'s world');
  await shiftOn(a, 'party', 'anchor_changed', 'pp-b');
  await a.waitFor(goneExpr(X), STEP, `A, following B, no longer sees "${X}"`);
  await b.waitFor(deadOrGoneExpr(X), STEP, `B, the anchor, sees "${X}" dead or gone (B's own world; finding 1140: B's own kill lies there)`);
  ctx.log('ok: B anchors, both see B\'s world (X gone)');

  // --- 3. A leaves: back to A's own world within 2 s, without a reload.
  const replacesBefore = srvEvents(ctx, 'world.cell_snapshot_replace').length;
  await a.eval(`(function(){ window.__s208 = { load: false }; window.__s208t = setInterval(function(){ if (${loadingShown}) window.__s208.load = true; }, 100); return 'ok'; })()`);
  const t0 = Date.now();
  await a.cmd('social:PartyLeave:');
  await a.waitFor(standingExpr(X), 2_000 + 1_500, `A sees "${X}" again within 2 s of leaving the party`); // +1.5 s: the 250 ms poll and the CDP round trips
  const took = Date.now() - t0;
  const load = JSON.parse(await a.eval('(function(){ clearInterval(window.__s208t); return JSON.stringify(window.__s208); })()')).load;
  ctx.log(`A saw X again ${took} ms after leaving; loading screen shown: ${load}`);
  assert.equal(load, false, 'a loading screen came up when A left the party (the shift must be per-ref deltas, not a reload)');
  await waitSrv(ctx, 'phase.party_shift', () => shiftsOf(nameA).find((e) => e.reason === 'left_party' && e.viewing === 'own'), STEP, 'A stopped following');
  await shiftOn(a, 'own', 'left_party');
  // The log line names the cell, not the viewer; nothing else changes anybody's view of Seyda Neen here.
  const replaces = srvEvents(ctx, 'world.cell_snapshot_replace').slice(replacesBefore).filter((e) => e.cellKey === SEYDA);
  assert.equal(replaces.length, 0, `leaving the party sent A a whole-cell CellSnapshotReplace for a one-ref difference: ${JSON.stringify(replaces)}`);
  assert.equal(await b.eval(deadOrGoneExpr(X)), true, `"${X}" came back on B's screen when A left`);
  ctx.log('PASS: a party sees its anchor\'s world; changing the anchor and leaving move the view at once, without a reload');
}
