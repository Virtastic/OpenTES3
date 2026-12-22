// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1787: THE BRAWL IN THE NEXT ROOM STARTS WHEN YOU WALK IN (OT3-2354, OT3-1063 finding 729).
// In Ald Daedroth's inner shrine a witch and an Ordinator set on each other on the first CellChanged. The sim peer
// runs both scripts and its CellChanged followed the exteriors it holds, so coming from the antechamber they stood
// side by side. One player, alone on the server, starts in the antechamber and goes on to the shrine; the
// Ordinator (Fight 30, the player touches nobody) must lose health within a minute.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the first blow lands within 60 s; the witch, who attacks players on sight,
// still takes the Ordinator on. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, SCRIPT_CLASSES_RULES, rowOf } from './_phase.mjs';
import { STEP } from './_journey.mjs';
import { RETAIL, besideNpc, goTo, keepStanding, sees, toughenFor } from './_mqk.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const NALS = 'nals indrano';
export const FIRST = 'Ald Daedroth, Antechamber';
export const SHRINE = besideNpc('Ald Daedroth, Inner Shrine', [3904, 3424, -24]);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('brawl-a', '', { ...BOOT, startCell: FIRST });
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'journal synced');
  await a.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 180_000, `"${FIRST}" has a holder`);
  await toughenFor(ctx, a, 3);
  const stop = await keepStanding(ctx, a, 'the witches attack on sight');
  await goTo(ctx, a, SHRINE, 'the walk through the shrine is not played', { i: 0 });
  await sees(a, NALS, 'in the inner shrine');
  const first = (await rowOf(a, NALS))?.hp;
  assert.ok(first > 0, `Nals Indrano's health is not readable (${first})`);
  let now = first;
  for (let i = 0; i < 60 && now >= first; i++) {
    await ctx.sleep(1_000);
    const r = await rowOf(a, NALS);
    if (r) now = r.dead === true ? 0 : r.hp;
  }
  await stop();
  ctx.log(`Nals Indrano: ${first} -> ${now}`);
  assert.ok(now < first, 'the witch and the Ordinator stood side by side for a minute (finding 729)');
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log('PASS: the brawl in the next room started when the player walked in');
}
