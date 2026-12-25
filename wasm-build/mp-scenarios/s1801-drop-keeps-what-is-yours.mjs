// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1801 (OT3-1994, OT3-2006, OT3-2023; findings 554, 555, 556): A DROPPED CONNECTION TAKES NOTHING
// FROM THE PLAYER. One player, one page that stays open; the transport goes (the `netdrop` hook) and
// the client's own redial resumes.
//   1. A helmet made on this engine (a player-made record) is worn before the drop and after it. On
//      the old code the resume built a second copy of its record and took the worn one off.
//   2. A skill raised in the moment of the drop, which the server never heard of, is still raised
//      after the resume. On the old code the server's older sheet was written over it.
//   3. A character creation window open at the drop is still the engine's open window after it (its
//      mode on the stack, so it has a cursor). On the old code the mode was closed. The client boots
//      with &autochargen=0, or the QA auto-chargen answers the window the frame it opens.
//   4. A fresh page then reads the skill and the worn helmet back from the SERVER.
// RETAIL DATA REQUIRED. Written without a run (no client bake in the authoring session).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
const SKILL = 'longblade';

async function skillOf(c, ctx) {
  await c.cmd(`skillof:${SKILL}`);
  await ctx.sleep(500);
  return Number(await c.eval('window.omw.state.skillOf'));
}

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  let a = await ctx.launchClient('keep-a', '&autochargen=0', BOOT);
  await a.waitFor('window.omw.state.baselineReady === "1"', 120_000, 'A is in play');
  await a.cmd('equiptest');
  await a.waitFor('(window.omw.state.equippedIds||"").toLowerCase().includes("generated:")', STEP, 'A wears the helmet made here');
  const worn = await a.eval('window.omw.state.equippedIds');
  const before = await skillOf(a, ctx);
  assert.ok(before > 0, `A's ${SKILL} reads ${before}`);
  await ctx.sleep(6_000); // the helmet's record, the pack and the worn slot are the server's by now
  await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'the server has it all');
  const id0 = Number(await a.eval('window.omw.state.playerId'));

  // ---- the window, the skill point and the drop, back to back ------------------------------------
  await a.cmd('ui:ChargenRace');
  await a.waitFor('window.omw.state.uiMode === "ChargenRace"', STEP, 'the race window is open');
  await a.cmd(`setskill:${SKILL}:${before + 1}`);
  await a.cmd('netdrop');
  await a.waitFor(`window.omw.state.state === "Joined" && Number(window.omw.state.playerId||0) > 0 && Number(window.omw.state.playerId) !== ${id0}`, 90_000, 'A is back in the world on a new session');
  const road = await a.eval('window.omw.state.authPath');
  assert.equal(road, 'resume', `the same page resumed (road: ${road})`);
  await a.waitFor('window.omw.state.baselineReady === "1"', STEP, 'the restore is done');
  await ctx.sleep(10_000); // the restored slots are tried for 5 s

  assert.equal(await a.eval('window.omw.state.uiMode'), 'ChargenRace', 'the creation window kept its mode');
  await a.cmd('svc:close:ChargenRace');
  await a.waitFor('window.omw.state.uiMode === "none"', STEP, 'the race window closes');
  assert.equal(await a.eval('window.omw.state.equippedIds'), worn, 'the made helmet is still worn, and is the same one');
  assert.equal(await skillOf(a, ctx), before + 1, 'the skill point of the moment of the drop is kept');
  ctx.log(`resumed: ${worn} worn, ${SKILL} ${before} -> ${before + 1}`);

  // ---- the server has both ---------------------------------------------------------------------
  await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'nothing is waiting for the server');
  await ctx.sleep(4_000);
  a.close();
  await ctx.sleep(3_000);
  a = await ctx.launchClient('keep-a', '&autochargen=0', BOOT);
  await a.waitFor('window.omw.state.restored === "1"', 120_000, 'A rejoined on a fresh page');
  await a.waitFor('(window.omw.state.equippedIds||"").toLowerCase().includes("generated:")', STEP, 'the helmet is worn after a fresh page');
  assert.equal(await skillOf(a, ctx), before + 1, "the server's record has the skill point");
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log('PASS: a dropped connection took nothing: the worn made item, the new skill point and the open creation window');
}
