// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s661: A CONTROLLER SCRIPT'S TOGGLE OF ANOTHER REF BY NAME NEVER DECIDES THE PEER'S ONE COPY (OT3-665).
//
// With [sharing] scriptClasses off the sim peer runs every quest script against its dummy player
// (a fresh game's journal). OT3-607 stopped the peer applying a script's toggle of its OWN object;
// 73 scripts toggle ANOTHER ref by name. tarenenablescript (on the script_taren_enable activator in
// Mournhold, Godsreach) runs "if GetJournalIndex MS_Adulterer < 10: "taren andoren"->Disable" every
// frame: on the peer's journal 0 it took Taren Andoren out of the scene for every character, so a
// character past the stage saw a body the peer did not simulate (no bars, no fight).
// The server now lists ("script|target") pairs to the peer as ScriptClasses `refGates`; the peer's
// engine skips that script's explicit toggle of that record (mwscript/miscextensions.cpp).
//
//   1. The peer took the list: its "[mp] script classes ..." line says "N ref-gating" (N > 0) and
//      the server logged content_table.peer_script_classes with refGates > 0.
//   2. A, at MS_Adulterer 10 (past the gate), in Godsreach: Taren Andoren stands on A's screen.
//   3. The peer simulates him: A's blows reach the peer ("CombatHit on peer ... taren andoren"),
//      none is "dropped: body disabled", and his peer-mirrored health falls on A's screen.
//   4. Logged: how many of the peer's toggles by tarenenablescript the server dropped
//      (phase.peer_unattributed_dropped); 0 expected now, one per correction before.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Mournhold, Godsreach" is a valid ?start= cell and the managed peer anchors it (s455 goes
//     there by the ferry instead); Taren Andoren (c:7702:1 in the scan) is placed there.
//   - the peer runs the activator's local script once the cell is active there.
// RETAIL DATA (Tribunal) + the managed sim peer + real phase tables + TEST_HOOKS. Unrun at commit
// time (needs the engine bake and a peer build with OT3-665's C++ and quests.lua).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP, peerLines, srvEvents } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
const CELL = 'Mournhold, Godsreach';
const NPC = 'taren andoren';
const QUEST = 'ms_adulterer';

const probeOf = async (c) => (JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[NPC]) || null;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('0,0')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  // --- 1. the list reached the peer.
  const classesLine = () => peerLines(ctx).filter((l) => l.includes('[mp] script classes:')).at(-1) ?? '';
  for (const until = Date.now() + 120_000; !classesLine();) {
    if (Date.now() > until) throw new Error('the peer never logged its script classes (no ScriptClasses table reached it: phase tables off?)');
    await ctx.sleep(1_000);
  }
  const m = /(\d+) ref-gating/.exec(classesLine());
  assert.ok(m && Number(m[1]) > 0, `the peer took no refGates: "${classesLine()}" (OT3-665's quests.lua missing, or no phase-ref-effects table)`);
  const srv = srvEvents(ctx, 'content_table.peer_script_classes').at(-1);
  assert.ok(srv && srv.refGates > 0, `the server listed no refGates for the peer: ${JSON.stringify(srv)}`);
  ctx.log(`peer: ${classesLine()}`);

  const a = await ctx.launchClient('tr-a', '', { ...BOOT, startCell: CELL });
  await a.cmd(`quest:${QUEST}:10`);
  await a.waitFor(`Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(QUEST)}&&v>=10)`, STEP, 'A is past the gate');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppets Godsreach (the managed peer holds it)');

  // --- 2. Taren stands on A's screen.
  await a.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}];return !!r&&r.dead!==true;})()`, 120_000,
    `A sees ${NPC} standing in "${await a.eval('String(window.omw.state.cell||"")')}"`);
  await ctx.sleep(10_000); // several frames of the peer's tarenenablescript on its journal 0
  const hp0 = (await probeOf(a)).hp;

  // --- 3. the peer simulates him: blows land on its copy.
  const from = peerLines(ctx).length;
  for (let i = 0; i < 3; i++) { await a.cmd(`hitn:${NPC}:5`); await ctx.sleep(1_500); }
  await ctx.sleep(3_000);
  const lines = peerLines(ctx).slice(from);
  // Both lines name the target's record as ref=<id>; a dropped one says why instead of resolved=.
  const onHim = lines.filter((l) => /CombatHit on peer: .*ref=taren andoren/i.test(l));
  const arrived = onHim.filter((l) => /resolved=taren andoren/i.test(l));
  const dropped = onHim.filter((l) => l.includes('dropped: body disabled'));
  ctx.log(`peer: ${arrived.length} hit(s) on ${NPC} arrived, ${dropped.length} on a disabled body`);
  assert.equal(dropped.length, 0, `the peer's ${NPC} is disabled: its own tarenenablescript took him out of the scene (OT3-665 gate not applied)\n    ${dropped.slice(-2).join('\n    ')}`);
  assert.ok(arrived.length > 0, `none of A's hits landed on the peer's ${NPC} (hitFwd on A: ${await a.eval('window.omw.state.hitFwd')})`);
  const after = await probeOf(a);
  ctx.log(`${NPC} on A: hp ${hp0} -> ${after && after.hp}`);
  assert.ok(after && after.hp < hp0, `${NPC}'s peer-mirrored health did not move on A's screen (${hp0} -> ${after && after.hp}): the peer is not simulating him`);

  // --- 4. logged only.
  const peerToggles = srvEvents(ctx, 'phase.peer_unattributed_dropped').filter((e) => String(e.script ?? '').toLowerCase() === 'tarenenablescript');
  ctx.log(`peer reports of a toggle of ${NPC} the server dropped: ${peerToggles.length}`);
  const errs = a.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: ${NPC} stands and fights on the peer for a character past the gate`);
}
