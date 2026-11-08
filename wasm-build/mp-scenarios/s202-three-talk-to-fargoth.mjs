// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s202: THREE NEW PLAYERS TALK TO FARGOTH AT ONCE (OT3-155, OT3-160; gate module 14 "20 bots
// talk to Fargoth", QA-PLAYTEST-V2 section 1 "talk to the same quest NPC at the same time").
// Every new character steps off the boat into Seyda Neen and the first NPC they want is the
// same one. v1 gave one player at a time a dialogue LOCK and refused everyone else with "X is
// talking to him" (s61, retired). Since OT3-155 a conversation is not a lock: DialogueLock
// grants every requester, each conversation runs on its talker's own client against their own
// character, and the NPC stays parked until the last talker leaves (core/quests.ts dialogueLock).
//
// Asserted:
//   1. A, B and C ask for Fargoth in the same instant; all three are GRANTED (none is refused,
//      none is told someone else holds him).
//   2. All three conversations stay open together -- a later grant does not end an earlier one.
//   3. Each talker's quest step during the conversation is their own (OT3-51): A, B and C each
//      set a different stage of MS_FargothRing while talking, and each engine journal holds
//      only its own stage afterwards.
//   4. One talker leaving does not close the others' conversations, and a fourth request (A
//      again, after leaving) is granted while B and C still talk.
// RETAIL DATA REQUIRED (Fargoth is in Seyda Neen, Morrowind.esm).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const bootTimeoutMs = 420_000;
const NPC = 'fargoth';
const QUEST = 'ms_fargothring';

const lockOf = async (c) => { const raw = await c.eval('window.omw.state.dialogueLock'); return raw ? JSON.parse(raw) : null; };
const granted = 'JSON.parse(window.omw.state.dialogueLock||"{}").granted === true';
const stageOf = async (c) => {
  for (const [k, v] of Object.entries(JSON.parse(await c.eval('window.omw.state.journalEngine||"{}"')))) if (k.toLowerCase() === QUEST) return v;
  return undefined;
};

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const a = await ctx.launchClient('talk-a', '', BOOT);
  const b = await ctx.launchClient('talk-b', '', BOOT);
  const c = await ctx.launchClient('talk-c', '', BOOT);
  const all = [a, b, c];
  for (const x of all) {
    await x.waitFor('window.omw.state.journalSynced === "true"', STEP, `${x.name} synced`);
    await x.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]`, 120_000, `${x.name} sees Fargoth`);
  }

  // --- 1. all at once.
  await Promise.all(all.map((x) => x.cmd(`dlg:${NPC}`)));
  for (const x of all) await x.waitFor('(window.omw.state.dialogueLock||"") !== ""', STEP, `${x.name} got an answer`);
  const results = await Promise.all(all.map(lockOf));
  ctx.log(`answers: ${results.map((r, i) => `${all[i].name}=${JSON.stringify(r)}`).join(' ')}`);
  for (const x of all) await x.waitFor(granted, STEP, `${x.name} was granted a conversation with Fargoth (OT3-155: not a lock)`);
  for (const r of await Promise.all(all.map(lockOf))) {
    assert.equal(r.ref, NPC, `a grant named the wrong NPC: ${JSON.stringify(r)}`);
    assert.equal(r.holder, undefined, `a talker was told someone else holds Fargoth: ${JSON.stringify(r)}`);
  }
  ctx.log('ok: three simultaneous conversations granted');

  // --- 2 + 3. still all open; each sets its own stage meanwhile.
  const STAGES = [10, 50, 100];
  await Promise.all(all.map((x, i) => x.cmd(`quest:${QUEST}:${STAGES[i]}`)));
  await ctx.sleep(4_000);
  for (const x of all) assert.equal((await lockOf(x)).granted, true, `${x.name}'s conversation was ended by another talker`);
  const stages = await Promise.all(all.map(stageOf));
  ctx.log(`stages while talking: A=${stages[0]} B=${stages[1]} C=${stages[2]}`);
  assert.deepEqual(stages, STAGES, 'each talker must hold only their own quest stage (journals are per character)');

  // --- 4. A leaves and comes back while B and C keep talking.
  await a.cmd('dlg:release');
  await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === false', STEP, 'A left the conversation');
  await ctx.sleep(2_000);
  for (const x of [b, c]) assert.equal((await lockOf(x)).granted, true, `A leaving ended ${x.name}'s conversation`);
  await a.cmd(`dlg:${NPC}`);
  await a.waitFor(granted, STEP, 'A is granted again while B and C still talk');
  for (const x of all) await x.cmd('dlg:release');
  const errs = all.flatMap((x) => x.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: three players talked to Fargoth together, each on their own story');
}
