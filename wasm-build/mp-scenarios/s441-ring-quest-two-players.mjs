// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s441: TWO PLAYERS, ONE QUEST NPC, TWO STORIES -- THROUGH REAL DIALOGUE (OT3-404). s197 proves
// per-character journals with the quest: hook; nothing proved that the DIALOGUE of a quest stays
// per character: the topics an NPC offers, which INFO answers, the result script's writes to
// the NPC's own variables, the item it takes and the reward it gives. A and B stand in the same
// cell at Fargoth with a ring each and play MS_FargothRing (s440's ids) at different stages.
//
// Asserted, in order:
//   1. A opens the quest and keeps the ring (choice 1): A is at 10, B has no entry.
//   2. Both talk to Fargoth AT ONCE (a conversation is not a lock, OT3-155). A hands the ring
//      over: A is at 100, A's ring is gone, B still has no entry and B's ring is untouched.
//   3. B, still in its own conversation, asks about the ring and is answered by the OPENING
//      INFO -- not the after-quest one A's result script unlocked on Fargoth's locals (a
//      human's write to an NPC's variables is filed on its own character, OT3-113). B is at 10,
//      A stays at 100.
//   4. B hands its own ring over: B is at 100, B's ring is gone, and B's reward (Fargoth's
//      disposition toward B) lands on B's own figure.
//   5. A, asking again, still gets its own after-quest INFO; neither journal moved the other.
// The rings are handed out with give: (not the path under test). Ids only, no dialogue text.
//
// RETAIL DATA REQUIRED. Needs an engine baked with TEST_HOOKS=1 that has mp.testDialogue.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP } from './_phase.mjs';
import { choose, countOf, dispositionOf, goodbye, pickTopic, stageExpr, stageOf, talkTo } from './_dialogue.mjs';
import { INFO, NPC, QUEST, RING, TOPIC } from './s440-ring-quest-by-dialogue.mjs';

export const bootTimeoutMs = 420_000;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('ring2-a', '', BOOT);
  const b = await ctx.launchClient('ring2-b', '', BOOT);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name} synced its journal`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]`, 120_000, `${c.name} sees Fargoth`);
    assert.equal(await stageOf(c, QUEST), undefined, `${c.name} already has the ring quest`);
    await c.cmd(`give:${RING}`);
  }
  await ctx.sleep(2_000);
  for (const c of [a, b]) assert.equal(await countOf(c, RING), 1, `${c.name} carries a ring`);
  const dispA0 = await dispositionOf(a, NPC);
  const dispB0 = await dispositionOf(b, NPC);

  // --- 1. A opens the quest and keeps the ring.
  await talkTo(ctx, a, NPC, { side: 0 });
  await pickTopic(a, TOPIC, { expectInfo: INFO.ask });
  await choose(a, 1, { expectInfo: INFO.kept });
  await a.waitFor(stageExpr(QUEST, 10), STEP, 'A is at stage 10');
  await goodbye(a);
  await ctx.sleep(3_000);
  assert.equal(await stageOf(b, QUEST), undefined, "A's first stage reached B's journal");
  assert.equal(await countOf(a, RING), 1, 'A kept the ring');
  ctx.log('ok: A opened the quest (10) and kept the ring; B has no entry');

  // --- 2. both at once; A finishes.
  await talkTo(ctx, a, NPC, { side: 0 });
  const helloB = await talkTo(ctx, b, NPC, { side: Math.PI });
  for (const c of [a, b]) await c.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, `${c.name} holds a conversation with Fargoth`);
  assert.ok(helloB.topics.includes(TOPIC), `Fargoth does not offer "${TOPIC}" to B (offered: ${JSON.stringify(helloB.topics)})`);
  await pickTopic(a, TOPIC, { expectInfo: INFO.ask });
  const givenA = await choose(a, 2, { expectInfo: INFO.given });
  await a.waitFor(stageExpr(QUEST, 100), STEP, 'A finished the quest');
  await ctx.sleep(4_000); // anything that would leak to B has had time to
  assert.equal(await countOf(a, RING), 0, "A's ring was not taken");
  assert.equal(await stageOf(b, QUEST), undefined, "A finishing wrote B's journal");
  assert.equal(await countOf(b, RING), 1, "A's result script took B's ring");
  assert.equal(String(await b.eval('window.omw.state.botDialogue ? JSON.parse(window.omw.state.botDialogue).mode : ""')), 'Dialogue', "A's quest step closed B's conversation");
  ctx.log(`ok: A finished (100, disposition ${dispA0} -> ${givenA.disposition}) while B kept talking, untouched`);

  // --- 3. B's own story starts where B is, not where A left Fargoth.
  const askedB = await pickTopic(b, TOPIC);
  assert.notEqual(askedB.info, INFO.after, "B was answered by the after-quest INFO: A's write to Fargoth's script variable reached B's world, so B cannot start the quest");
  assert.equal(askedB.info, INFO.ask, `B's question was answered by INFO ${askedB.info}, not the opening one`);
  assert.equal(askedB.inChoice, true, 'B got no choice menu');
  await b.waitFor(stageExpr(QUEST, 10), STEP, 'B is at stage 10');
  assert.equal(await stageOf(a, QUEST), 100, "B opening the quest moved A's journal");

  // --- 4. B finishes with its own ring and gets its own reward.
  const givenB = await choose(b, 2, { expectInfo: INFO.given });
  await b.waitFor(stageExpr(QUEST, 100), STEP, 'B finished the quest');
  assert.equal(await countOf(b, RING), 0, "B's ring was not taken");
  ctx.log(`Fargoth toward B: ${dispB0} -> ${givenB.disposition}; toward A: ${dispA0} -> ${givenA.disposition}`);
  assert.ok(givenA.disposition > dispA0, `A's reward did not land (disposition ${dispA0} -> ${givenA.disposition})`);
  assert.ok(givenB.disposition > dispB0, `B's reward did not land (disposition ${dispB0} -> ${givenB.disposition}; a start already at the cap means A's reward was applied to B's figure)`);

  // --- 5. A's world is still A's.
  const againA = await pickTopic(a, TOPIC);
  assert.equal(againA.info, INFO.after, `A, asking again, was answered by INFO ${againA.info}, not its own after-quest one`);
  assert.equal(await stageOf(a, QUEST), 100, "A's journal moved");
  assert.equal(await stageOf(b, QUEST), 100, "B's journal moved");
  await goodbye(a);
  await goodbye(b);
  const errs = [a, b].flatMap((c) => c.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: two players played the ring quest at Fargoth through real dialogue, each on their own story');
}
