// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s215: WITH SCRIPT CLASSES ON, NO SCRIPT RUNS THAT THE TABLE DOES NOT CLASSIFY, ACROSS A WALK
// THROUGH SEVERAL CELLS (OT3-282, OT3-95). Every engine prints "[mp] UNCLASSIFIED SCRIPT <id>"
// once per id the shipped table does not name (quests.lua reportUnclassifiedScripts), and the
// harness fails ANY scenario that logs one (mp-harness.mjs, after the scenario). This one gives
// that gate something to see: the real table, the switch on, and a route through Seyda Neen, the
// lighthouse side, the census office and the swamp west of town (-3,-9: Processus Vitellius),
// north (-2,-8: the dreamer) and back, plus the tradehouse interior -- ~60 scripted refs.
//
// THE SWITCH: `[sharing] scriptClasses = true` with the scanner's real tables (_phase.mjs).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, SEYDA, STEP, peerLines, scriptClassesEnv, waitClasses } from './_phase.mjs';

// A HAND-STARTED peer at Seyda Neen, not the managed one: its stdout is what the harness's own
// UNCLASSIFIED gate reads, and its 3x3 already covers every exterior cell of the route.
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
// Cell centres (8192-unit grid) on the ground; snapto lifts onto the terrain.
const ROUTE = [['-3,-9', '-20480,-69632,400'], ['-2,-8', '-12288,-61440,600'], ['-1,-9', '-4096,-69632,300'], [SEYDA, '-11000,-70500,300']];
const cellKeyOf = async (c) => {
  const census = JSON.parse(await c.eval('window.omw.state.actorCensus||"[]"'));
  const me = census.find((e) => e.startsWith('player@'));
  return me ? me.slice('player@'.length) : '';
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('sc6-a', '', BOOT);
  ctx.log(`${a.name}: ${await waitClasses(a)}`);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppets Seyda Neen');
  for (const [cell, at] of ROUTE) {
    await a.cmd(`snapto:${at}`);
    for (const until = Date.now() + STEP; Date.now() < until && (await cellKeyOf(a)) !== cell;) await ctx.sleep(500);
    ctx.log(`  in ${await cellKeyOf(a)} (wanted ${cell})`);
    await a.walk(300, 0, 2500, 40).catch((e) => ctx.log(`  walk: ${e.message.split('\n')[0]}`));
    await ctx.sleep(8_000); // the cell's local scripts get several frames
  }
  const outside = String(await a.eval('window.omw.state.cell||""'));
  await a.cmd('door:enter');
  await a.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(outside)}`, STEP, 'A went indoors');
  await ctx.sleep(8_000);
  const seen = a.logMatches(/UNCLASSIFIED SCRIPT /);
  assert.equal(seen.length, 0, `unclassified scripts ran on A: ${seen.join(' | ')}`);
  const onPeer = peerLines(ctx).filter((l) => l.includes('UNCLASSIFIED SCRIPT '));
  assert.equal(onPeer.length, 0, `unclassified scripts ran on the peer: ${onPeer.slice(0, 10).join(' | ')}`);
  ctx.log('PASS: the walk ran no unclassified script (the harness also checks the peer\'s log after this returns)');
}
