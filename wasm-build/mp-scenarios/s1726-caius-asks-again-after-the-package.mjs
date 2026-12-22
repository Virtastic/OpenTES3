// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1726: CAIUS TOOK THE PACKAGE AND THE PAGE CLOSED (finding 436, OT3-1849). The first step of the main quest, for one
// player alone. "report to caius cosades": the package? choice 1 = 43741759216181215, which takes it and then asks
// "Yes" 3 / "No" 4. Closed there, the package was gone and his only line for a player without it is a Goodbye
// (15425327421904220202): no Blades, no main quest, no save to load. He must open with the second question instead:
// choice 3 = 1987530856903725209 (A1_1_FindSpymaster 14, the Blades).
// The first run (0bc4bf81, 2026-12-22) stopped on "the package came back": quests.lua repairChargenExit gives it again
// 2 s after a login at stage 1 without it. That says nothing about the menu: with or without the package Caius's own
// lines at stage 1 open with a greeting, and only the kept menu opens with the second question. The page is closed once
// the server knows the package is gone (its avatar sheds it): before that the menu does not stand (finding 884).
// The ids are pinned by server/test/openmenu436.test.ts. SEAMS (logged): journal 1 and the package by hook (the captain's
// half is s444). RETAIL DATA + managed peer + TEST_HOOKS (bot:, topic:, quest:, give:). Needs the engine bake and the
// server build of finding 436. Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, countOf, countUntil, give, relogFresh } from './_journey.mjs';
import { BOOT, RETAIL, peerLines, standingExpr } from './_phase.mjs';
import { converse } from './_contract.mjs';
import { reaches, seam, stageByHook, stageNow } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;

export const CAIUS = 'caius cosades', TOPIC = 'report to caius cosades', QUEST = 'a1_1_findspymaster', PACKAGE = 'bk_a1_1_caiuspackage';
export const INFO = { first: '26751152351377319357', takes: '43741759216181215', joins: '1987530856903725209', nothing: '15425327421904220202' };
const HOUSE = "Balmora, Caius Cosades' House";
const BLADES = `Object.entries(JSON.parse(window.omw.state.factions||"{}")).some(([k, v]) => k.toLowerCase() === "blades" && v !== null && String(v) !== "")`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: HOUSE };
  let a = await ctx.launchClient('pkg-a', '', boot);
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
  await a.waitFor(standingExpr(CAIUS), 180_000, `A sees ${CAIUS}`);
  await stageByHook(ctx, a, QUEST, 1, "the captain's orders");
  seam(ctx, a, 'the package by the give: hook');
  await give(ctx, a, PACKAGE);
  const server = async (verb, why) => {
    const re = new RegExp(`avatar #\\d+ ${verb} \\d+ x ${PACKAGE}`, 'i');
    for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(500)) if (peerLines(ctx).some((l) => re.test(l))) return;
    throw new Error(`the server never saw the package ${why}: no "avatar #n ${verb} 1 x ${PACKAGE}" from the peer in ${STEP / 1000} s`);
  };
  await server('adds', 'in the pack');

  // --- 1. he takes the package and asks; the page closes on the question.
  const r = await converse(ctx, a, CAIUS, [{ topic: TOPIC, expectInfo: INFO.first }, { choice: 1, expectInfo: INFO.takes }], { keepOpen: true });
  assert.equal((r.choices ?? []).length, 2, `Caius asked no second question: ${JSON.stringify(r.choices)}`);
  assert.equal(await countUntil(ctx, a, PACKAGE, (n) => n === 0), 0, 'Caius did not take the package');
  await server('sheds', 'leave the pack');
  await ctx.sleep(1_000);
  a = await relogFresh(ctx, a, 'pkg-a', boot);
  await a.waitFor(standingExpr(CAIUS), 180_000, `A sees ${CAIUS} after the relog`);
  assert.equal(await stageNow(a, QUEST), 1, "A's stage after the relog");
  await ctx.sleep(4_000); // the login repair (2 s after the restore) has run
  ctx.log(`  packages after the relog: ${await countOf(a, PACKAGE)} (1 = the login repair gave it again)`);

  // --- 2. he asks again, and the answer is the vanilla one.
  await converse(ctx, a, CAIUS, [{ greets: INFO.takes }, { choice: 3, expectInfo: INFO.joins }]);
  await reaches(a, QUEST, 14, `Caius took A on (INFO ${INFO.joins})`);
  await a.waitFor(BLADES, STEP, 'A joined the Blades (factions mirror)');

  // --- 3. and only once.
  const again = await converse(ctx, a, CAIUS, []);
  assert.deepEqual(again.choices ?? [], [], 'Caius asked again after the answer');
  assert.equal(await stageNow(a, QUEST), 14, "A's stage after the second talk");
  const errs = a.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the page closed after Caius took the package; he asked again and A joined the Blades (A1_1_FindSpymaster 14)');
}
