// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1749: A FRIEND CREDITED A STAGE CAN ASK THE NEXT QUESTION (finding 470, OT3-1911). TR_KillGoblins, Fedris Hler:
// "goblin army" writes 20, and its text is the only line of that stage that links "altmer trainers" (30) and "goblins".
// The engine teaches a linked topic to whoever READS the line; a party member is credited 20 and read nothing.
//   1. A and B each hear of the recruits (10) and party up; A asks about the army (20); B is credited 20.
//   2. B opens Fedris's window: "altmer trainers" is IN ITS LIST. No hook teaches it (converse() would, so the window is
//      read here first). B asks it by a click: 30 by B's own line.
//   3. B logs out and in: Fedris still offers "goblins", the other topic of A's line, and answers it. His own line writes
//      nothing (40 is what the rest of Mournhold says, "Goblins? In Mournhold?", never he).
// THE SEAMS (logged): "new recruits" taught by topic: when the greeting does not link it.
// RETAIL DATA (Morrowind + Tribunal) + the scanner's tables of OT3-1911 (peer rebuild) + managed peer + TEST_HOOKS.
// Pinned by server/test/s1741plan.test.ts. Unrun at commit time.
import assert from 'node:assert/strict';
import { partyUp, realTables, srvEvents } from './_phase.mjs';
import { relogFresh } from './_journey.mjs';
import { converse } from './_contract.mjs';
import { goodbye, pickTopic } from './_dialogue.mjs';
import { pair, reaches, skipped, stageNow } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const ROOM = 'Mournhold Temple: Reception Area', FEDRIS = 'fedris hler', Q = 'tr_killgoblins';
export const ASK = [
  { topic: 'new recruits', info: '12366207102559928084', stage: 10 },
  { topic: 'goblin army', info: '3152315133273668049', stage: 20 },
  { topic: 'altmer trainers', info: '2080483792882917730', stage: 30 },
  { topic: 'goblins', info: '31175272302842530884' },
];

/** Open Fedris's window, require `ask.topic` in the list the player sees, and ask it by a click. */
async function askUntaught(ctx, c, ask, why) {
  const r = await converse(ctx, c, FEDRIS, [], { side: Math.PI, keepOpen: true });
  assert.ok((r.topics ?? []).includes(ask.topic), `${c.name}: Fedris does not offer "${ask.topic}" ${why} (offered ${JSON.stringify(r.topics)}): finding 470`);
  await pickTopic(c, ask.topic, { expectInfo: ask.info });
  if (ask.stage) await reaches(c, Q, ask.stage, `"${ask.topic}" (INFO ${ask.info})`);
  await goodbye(c).catch(() => {});
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  let { a, b, boot } = await pair(ctx, 'cf', ROOM);
  const [recruits, army, trainers, goblins] = ASK;
  for (const [c, side] of [[a, 0], [b, Math.PI]]) {
    await converse(ctx, c, FEDRIS, [{ topic: recruits.topic, expectInfo: recruits.info }], { side });
    await reaches(c, Q, recruits.stage, 'the recruits');
  }
  await partyUp(ctx, a, [[b, 'cf-b']]);
  await converse(ctx, a, FEDRIS, [{ topic: army.topic, expectInfo: army.info }]);
  await reaches(a, Q, army.stage, 'the goblin army');
  await reaches(b, Q, army.stage, "party credit of A's 20");
  assert.ok(srvEvents(ctx, 'quest.party_credit_topics').some((e) => String(e.questId).toLowerCase() === Q && (e.topics ?? []).includes(trainers.topic)), 'the server did not hand the topics of 20 on');
  await ctx.sleep(3_000);

  await askUntaught(ctx, b, trainers, 'after the credited 20');
  await ctx.sleep(6_000);
  b = await relogFresh(ctx, b, 'cf-b', boot);
  assert.equal(await stageNow(b, Q), trainers.stage, 'B after the relog');
  await askUntaught(ctx, b, goblins, 'after the relog');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the friend credited TR_KillGoblins 20 was offered both topics of that line, asked them by clicks and kept them across a relog');
}
