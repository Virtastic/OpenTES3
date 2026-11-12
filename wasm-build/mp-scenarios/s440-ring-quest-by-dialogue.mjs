// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s440: A QUEST PLAYED THROUGH REAL DIALOGUE, END TO END (OT3-404). Every other quest scenario
// sets journal stages with the quest: hook and never clicks a topic, so the 15,710 dialogue
// responses that carry a result script had never run in a harness. This one plays Seyda Neen's
// ring quest (MS_FargothRing, Morrowind.esm) the way a player does: walk up to Fargoth, Activate,
// read the topics he offers, ask about the ring, answer the choice menu, say goodbye -- each step
// through the dialogue window's own click handler (the quest bot, _dialogue.mjs / QUESTBOT.md).
// The stages, the item and the reward are then read where the game put them.
//
// Asserted, in order:
//   1. Activate opens the conversation: a greeting INFO answered and the server granted it.
//   2. The "ring" topic is OFFERED (the greeting taught it), and asking it is answered by the
//      INFO that opens the quest: journal 10, a choice menu with the values 1 and 2.
//   3. A topic cannot be picked while the choice is open (the window's own rule).
//   4. Choice 2 with the ring in the pack is answered by the INFO that ends the quest: journal
//      100, the ring leaves the pack (the result script's RemoveItem), Fargoth likes us more
//      (its ModDisposition: the quest's reward).
//   5. Asking again is answered by the after-quest INFO (the result's `set state to -1` on
//      Fargoth's own script reached his locals), not by the opening one.
//   6. Goodbye closes the window and the conversation is released on the server.
// The ring itself is handed over with give: (finding it in its barrel is not the path under
// test). Ids only: no dialogue text lives in this file.
//
// RETAIL DATA REQUIRED (Fargoth and his quest are Morrowind.esm's). Needs an engine baked with
// TEST_HOOKS=1 that has mp.testDialogue (OT3-404).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP } from './_phase.mjs';
import { choose, countOf, dispositionOf, goodbye, pickTopic, stageExpr, stageOf, talkTo } from './_dialogue.mjs';

export const bootTimeoutMs = 420_000;
export const NPC = 'fargoth';
export const QUEST = 'ms_fargothring';
export const TOPIC = 'ring';
export const RING = 'ring_keley';
// The INFO ids of the "ring" topic for Fargoth (server/tools/scan-quests.mjs over Morrowind.esm).
export const INFO = {
  ask: '2507536232473510507', // no filter: Journal 10 + the choice menu (values 1 and 2)
  kept: '156171272864323892', // Choice = 1
  noRing: '158791326429969956', // Choice = 2 without the ring
  given: '3245423813243151497', // Choice = 2 with the ring: Journal 100, the ring changes hands, disposition
  after: '12942106023022017709', // Fargoth's local `state` = -1 (set by `given`)
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('ring-a', '', BOOT);
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A synced its journal');
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]`, 120_000, 'A sees Fargoth');
  assert.equal(await stageOf(a, QUEST), undefined, 'a fresh character already has the ring quest');
  await a.cmd(`give:${RING}`);
  await ctx.sleep(1_500);
  assert.equal(await countOf(a, RING), 1, 'the ring is in the pack');
  const disp0 = await dispositionOf(a, NPC);

  // --- 1. Activate.
  const hello = await talkTo(ctx, a, NPC);
  ctx.log(`greeting INFO ${hello.info}; topics offered: ${JSON.stringify(hello.topics)}; disposition ${hello.disposition}`);
  assert.ok(hello.responses.some((r) => r.type === 'greeting' && r.actor === NPC), `no greeting from Fargoth was heard: ${JSON.stringify(hello.responses)}`);
  await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'the server granted A the conversation');

  // --- 2. the topic is offered, and opens the quest.
  assert.ok(hello.topics.includes(TOPIC), `Fargoth does not offer "${TOPIC}" to a new character (offered: ${JSON.stringify(hello.topics)})`);
  const asked = await pickTopic(a, TOPIC, { expectInfo: INFO.ask });
  assert.equal(asked.inChoice, true, 'the opening INFO did not open its choice menu');
  assert.deepEqual([...asked.choices].sort(), [1, 2], 'the choice menu holds other values than 1 and 2');
  await a.waitFor(stageExpr(QUEST, 10), STEP, 'the opening INFO wrote journal 10');

  // --- 3. the window's own rule.
  const blocked = await pickTopic(a, TOPIC, { allowFail: true });
  assert.equal(blocked.result, 'in-choice', 'a topic was picked while a choice menu was open');

  // --- 4. hand it over.
  const given = await choose(a, 2, { expectInfo: INFO.given });
  assert.equal(given.inChoice, false, 'the choice menu stayed open after the answer');
  await a.waitFor(stageExpr(QUEST, 100), STEP, 'the closing INFO wrote journal 100');
  assert.equal(await countOf(a, RING), 0, 'the ring is still in the pack after the result script took it');
  ctx.log(`Fargoth's disposition: ${disp0} -> ${given.disposition}`);
  assert.ok(given.disposition > disp0, `the quest's reward did not land: Fargoth's disposition ${disp0} -> ${given.disposition}`);

  // --- 5. his own script variable moved with it.
  const again = await pickTopic(a, TOPIC);
  assert.equal(again.info, INFO.after, `asking again was answered by INFO ${again.info}, not the after-quest one (the result's write to Fargoth's locals did not hold)`);
  assert.equal(await stageOf(a, QUEST), 100, 'asking again moved the journal');

  // --- 6. goodbye.
  await goodbye(a);
  await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted !== true', STEP, 'the conversation was released on goodbye');
  assert.deepEqual(a.luaErrors(), [], 'no Lua error along the way');
  ctx.log('PASS: the ring quest was played from Activate to goodbye through real dialogue');
}
