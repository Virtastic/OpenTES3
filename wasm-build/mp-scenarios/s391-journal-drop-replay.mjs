// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s391 (OT3-278 outbox): A QUEST STEP DONE AS THE CONNECTION DIES IS NOT UNDONE.
//   A's journal is at stage 10 on the server. A advances the quest to 20 and, in the same
//   moment, the transport drops (the `netdrop` test hook: the page stays, the socket goes, the
//   client's own redial resumes on its parked token). The JournalEntry for 20 was handed to a
//   socket that was closing, so the server may never have seen it.
//   Asserted: after the resume A's engine is still at 20 (the JournalSync, at 10 if the server
//   missed it, did not regress it), the outbox drains (the server acknowledged the replay), and
//   a full relog (tab closed, a fresh page) brings 20 back from the SERVER's doc.
// RETAIL DATA REQUIRED. Written without a run (no client bake in the authoring session).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
const QUEST = 'a1_2_antabolisinformant';

const stageExpr = (stage) =>
  `Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(QUEST)}&&v===${JSON.stringify(stage)})`;
const stageOf = async (c) => {
  const j = JSON.parse(await c.eval('window.omw.state.journalEngine||"{}"'));
  for (const [k, v] of Object.entries(j)) if (k.toLowerCase() === QUEST) return v;
  return undefined;
};

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  let a = await ctx.launchClient('obx-a', '', BOOT);
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A synced');
  await a.cmd(`quest:${QUEST}:10`);
  await a.waitFor(stageExpr(10), STEP, 'A journal at 10');
  await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'stage 10 acknowledged by the server');
  const id0 = Number(await a.eval('window.omw.state.playerId'));

  // ---- the step and the drop, back to back -------------------------------------------------
  await a.cmd(`quest:${QUEST}:20`);
  await a.cmd('netdrop');
  await a.waitFor(`window.omw.state.state === "Joined" && Number(window.omw.state.playerId||0) > 0 && Number(window.omw.state.playerId) !== ${JSON.stringify(id0)}`, 90_000, 'A is back in the world on a new session')
    .catch(async (e) => { throw new Error(`${e.message}\nA: state=${await a.eval('window.omw.state.state')} auth=${await a.eval('window.omw.state.authPath')} err=${await a.eval('window.omw.state.lastError')}`); });
  ctx.log(`A resumed (road: ${await a.eval('window.omw.state.authPath')}), outbox depth ${await a.eval('window.omw.state.outboxDepth')}`);
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A consumed the resume JournalSync');
  await ctx.sleep(2_000);
  assert.equal(await stageOf(a), 20, 'the resume sync regressed the step done at the drop');
  await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'the replay was acknowledged (outbox drained)');

  // ---- the server kept it: a fresh page reads it back --------------------------------------
  a.close();
  await ctx.sleep(3_000);
  a = await ctx.launchClient('obx-a', '', BOOT);
  await a.waitFor('window.omw.state.journalSynced === "true"', 120_000, 'A rejoined on a fresh page');
  await a.waitFor(stageExpr(20), STEP, "the server's doc has stage 20 (the replayed JournalEntry landed)")
    .catch(async (e) => { throw new Error(`${e.message}\nengine stage after relog: ${await stageOf(a)}`); });
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log('PASS: a quest step written as the connection died survived the resume and reached the server');
}
