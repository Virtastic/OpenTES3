// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s491 (OT3-852): THE MAIN QUEST'S FRONT PATH TO WRAITHGUARD (B8_MeetVivec), TWO PLAYERS.
// Phase 1 audit gap 3: only the back path (s660, Vivec killed) had a scenario. Here Vivec gives
// Wraithguard the way the story intends, to the one character who holds the facts that earn it.
//
// THE CONTENT (Morrowind.esm, read from the ESM and the scanner's tables, not guessed):
//   - vivec_god is a CREA with Greeting infos (s933's dialogue lock). His "Greeting 1":
//       245803040437511662 "I expected you. We have business, you and I." (B8_MeetVivec >= 30,
//         TalkedToPC 0)
//       2239657872789627356 "Was there something else?" (B8_MeetVivec >= 30)
//       166552843338625147 "You have come uninvited. I have nothing to say to you." (no
//         condition, last; its result is Goodbye): what a character without the meeting gets.
//   - Topic "business", first time (B8_MeetVivec below 34): INFO 9654141542779126358, Continue 1.
//       choice 1 -> 781611952132852829 "Yes, I accept Wraithguard" 2 / refuse 3 / maybe 4
//       choice 2 -> 323618749958311718 "Yes, I so swear" 5 / no 6 / maybe 7
//       choice 5 -> 13783146652734014349 "...a brief, momentary sensation of time passing", Continue 8
//       choice 8 -> one of five CHOICE-8 INFOs (they differ in the faction-reaction amounts):
//         Journal "B8_MeetVivec" 50; player->additem "Wraithguard" 1; removeitem
//         misc_wraithguard_no_equip; modFactionReaction ...; wulf->enable; modReputation 5.
//     phase-ref-effects.json lists b8_meetvivec:50 -> additem wraithguard, character:true.
//   - B8_MeetVivec 30 is Saryoni's "Temple's doctrine" stage (he gives key_archcanon_private).
//     B8_All_Hortator 50 and B8_All_Nerevarine 50 are the Hortator/Nerevarine chains' ends
//     (phase-quests.json: b8_nibani_2_vivec requires both).
//   - wraithguard is in the content table's notable items (binding.ts isBound): it is never
//     dropped or put in a container (OT3-178, world.bound_drop_refused).
//
//   1. A and B start in the Palace of Vivec (s933's boot, the managed peer anchors it), each
//      marked by a story global (_trib.mjs pair) so their stored records can be told apart.
//   2. B, with no main-quest facts, talks to Vivec: the "uninvited" greeting, no "business".
//   3. SEAMS for A, by the quest: hook (logged): B8_All_Hortator 50, B8_All_Nerevarine 50 (the
//      B1-B7 chains are not played), B8_MeetVivec 30 (Saryoni's meeting is not played). The
//      topic "business" is taught by topic: (the greeting's hyperlink). B's journal and story
//      globals do not move.
//   4. A talks to Vivec: a B8 greeting, then "business" -> 1 -> 2 (accept) -> 5 (swear) -> 8.
//      A's engine journal reads B8_MeetVivec 50 and A's pack holds one wraithguard.
//   5. B, beside A the whole time, holds no wraithguard and has no B8 entry. B talks to Vivec
//      again and still gets the "uninvited" greeting: A's facts did not reach B's dialogue.
//   6. The bound item: A drops Wraithguard (drop: hook). The server refuses it
//      (world.bound_drop_refused) and A's pack holds it again. B still holds none.
//   7. The server's stored records: A's holds B8_MeetVivec 50 and wraithguard; B's holds neither.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM (WRITTEN WITHOUT A RUN):
//   - the questbot's talk (activateBy) opens Vivec's window as dlg: does in s933 (one path:
//     quests.testActivateNpc);
//   - B's Goodbye greeting leaves the window up in goodbye mode (the engine's Goodbye). If it
//     closes at once instead, the bot answers 'closed-again'; both are accepted, by the INFO.
//   - a dialogue additem of an artifact passes the server's inventory checks (the scanner's
//     character:true ref effect at b8_meetvivec:50 is its licence).
// RETAIL DATA + the managed sim peer + TEST_HOOKS (quest, topic, bot, drop, count).
import assert from 'node:assert/strict';
import { choose, closeAll, goodbye, moveNear, bot, pickTopic, stageOf, talkTo, teachTopic } from './_dialogue.mjs';
import { countOf, countUntil } from './_journey.mjs';
import { RETAIL, STEP, srvEvents, standingExpr, waitSrv } from './_phase.mjs';
import { MARKS, pair, reaches, sameAs, seam, snapshotOf, stageByHook, stored, storedHas, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const CELL = 'Vivec, Palace of Vivec';
const NPC = 'vivec_god';
const QUEST = 'B8_MeetVivec';
const HORTATOR = 'B8_All_Hortator';
const NEREVARINE = 'B8_All_Nerevarine';
const ITEM = 'wraithguard';
const TOPIC = 'business';
const UNINVITED = '166552843338625147';
const B8_GREETINGS = ['245803040437511662', '2239657872789627356'];
const BUSINESS_FIRST = '9654141542779126358';
const OFFER = '781611952132852829';  // choices 2 accept / 3 refuse / 4 maybe
const OATH = '323618749958311718';   // choices 5 swear / 6 no / 7 maybe
const SWORN = '13783146652734014349'; // Continue 8
const GIVEN = ['1915929438198417015', '20571299903066227513', '22053304572540420424', '4715135021278523560', '1389871372227023138'];
const SNAP = { quests: [QUEST, HORTATOR, NEREVARINE], globals: [], actors: [NPC] };

/** B's talk to Vivec: the greeting must be the "uninvited" one, never a B8 line. */
async function uninvited(ctx, c, when) {
  await moveNear(ctx, c, NPC, { side: Math.PI });
  const r = await bot(c, `talk:${NPC}`, { timeoutMs: 45_000, allowFail: true });
  const infos = [String(r.info), ...(r.responses ?? []).map((x) => String(x && x.info))];
  ctx.log(`${c.name} -> Vivec (${when}): ${r.result}, INFO ${r.info}, goodbye=${r.goodbye}, topics ${JSON.stringify(r.topics)}`);
  assert.ok(r.ok || r.result === 'closed-again', `${when}: ${c.name}'s talk to Vivec failed before any greeting: ${r.result} (dialogueLock ${await c.eval('window.omw.state.dialogueLock||""')})`);
  assert.ok(!infos.some((i) => B8_GREETINGS.includes(i)), `${when}: Vivec greeted ${c.name}, who has no ${QUEST}, with a B8 line (INFO ${r.info}): A's meeting leaked into B's dialogue`);
  assert.ok(infos.includes(UNINVITED), `${when}: Vivec did not give ${c.name} the "uninvited" greeting (${UNINVITED}); answered INFO ${r.info}, responses ${JSON.stringify(r.responses)}`);
  assert.ok(!(r.topics ?? []).includes(TOPIC), `${when}: Vivec offers "${TOPIC}" to ${c.name}, who has no ${QUEST}`);
  await closeAll(c);
  await c.cmd('dlg:release');
  await c.waitFor('String(window.omw.state.uiMode||"") !== "Dialogue"', STEP, `${c.name}'s window on Vivec closed (${when})`).catch(() => {});
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('3,-12')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  // --- 1. both in the palace, Vivec standing for both.
  const { a, b } = await pair(ctx, 'wg', CELL);
  for (const c of [a, b]) {
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the Palace of Vivec (the managed peer anchors it)`);
    await c.waitFor(standingExpr(NPC), 120_000, `${c.name} sees Vivec standing in "${await c.eval('String(window.omw.state.cell||"")')}"`);
  }
  for (const c of [a, b]) {
    assert.equal(await stageOf(c, QUEST), undefined, `${c.name} starts with ${QUEST} ${await stageOf(c, QUEST)}: not a fresh character`);
    assert.equal(await countOf(c, ITEM), 0, `${c.name} starts with ${ITEM}`);
  }
  const snapB0 = await snapshotOf(b, SNAP);

  // --- 2. B without the facts: the uninvited greeting.
  await uninvited(ctx, b, 'before A has any facts');

  // --- 3. A's facts by hook (SEAMS); B does not move.
  await stageByHook(ctx, a, HORTATOR, 50, 'the Redoran, Hlaalu and Telvanni Hortator chains B5-B7 are not played');
  await stageByHook(ctx, a, NEREVARINE, 50, 'the Ashlander Nerevarine chains B1-B4 are not played');
  await stageByHook(ctx, a, QUEST, 30, "Saryoni's meeting at the High Fane (Temple's doctrine) is not played");
  seam(ctx, a, `topic "${TOPIC}" taught by topic: (the hyperlink in Vivec's greeting)`);
  await teachTopic(a, TOPIC);
  await ctx.sleep(3_000);
  const leak3 = sameAs(snapB0, await snapshotOf(b, SNAP), 'B', "A's B-chain facts were set");
  assert.equal(leak3, null, leak3);

  // --- 4. A's conversation: Vivec gives Wraithguard.
  const greet = await talkTo(ctx, a, NPC, { side: 0 });
  ctx.log(`Vivec greets A: INFO ${greet.info}, topics ${JSON.stringify(greet.topics)}`);
  assert.ok(B8_GREETINGS.includes(String(greet.info)) || (greet.responses ?? []).some((x) => B8_GREETINGS.includes(String(x && x.info))),
    `Vivec did not greet A (${QUEST} 30) with a B8 line (${B8_GREETINGS.join(' or ')}): INFO ${greet.info}`
    + `${String(greet.info) === UNINVITED ? ' = "uninvited": the quest: hook\'s stage 30 is not what his Greeting filter read' : ''}`);
  const opening = await pickTopic(a, TOPIC, { expectInfo: BUSINESS_FIRST });
  assert.ok((opening.choices ?? []).includes(1), `hop "business": no Continue (1) after INFO ${opening.info}: choices ${JSON.stringify(opening.choices)}`);
  const offer = await choose(a, 1, { expectInfo: OFFER });
  assert.ok((offer.choices ?? []).includes(2), `hop choice 1: Vivec offered no "Yes, I accept Wraithguard" (2): choices ${JSON.stringify(offer.choices)}, INFO ${offer.info}`);
  const oath = await choose(a, 2, { expectInfo: OATH });
  assert.ok((oath.choices ?? []).includes(5), `hop choice 2 (accept): Vivec asked for no oath "Yes, I so swear" (5): choices ${JSON.stringify(oath.choices)}, INFO ${oath.info}`);
  const sworn = await choose(a, 5, { expectInfo: SWORN });
  assert.ok((sworn.choices ?? []).includes(8), `hop choice 5 (swear): no Continue (8) after INFO ${sworn.info}: choices ${JSON.stringify(sworn.choices)}`);
  const given = await choose(a, 8, { expectInfo: GIVEN });
  ctx.log(`hop choice 8: INFO ${given.info} (one of Vivec's five Wraithguard lines)`);
  await reaches(a, QUEST, 50, "hop choice 8: Vivec's Wraithguard line (Journal B8_MeetVivec 50)");
  const held = await countUntil(ctx, a, ITEM, (n) => n >= 1, STEP);
  assert.equal(held, 1, `hop choice 8: Vivec's line wrote ${QUEST} 50 but A holds ${held} ${ITEM} (player->additem "Wraithguard" 1)`);
  await goodbye(a).catch(async () => { await closeAll(a); });
  await a.cmd('dlg:release');


  // --- 5. B: nothing, and Vivec still will not see B.
  assert.equal(await countOf(b, ITEM), 0, `B holds ${ITEM} after A's conversation: Vivec's gift reached the bystander`);
  const leak5 = sameAs(snapB0, await snapshotOf(b, SNAP), 'B', 'Vivec gave A Wraithguard');
  assert.equal(leak5, null, leak5);
  await uninvited(ctx, b, 'after A took Wraithguard');

  // --- 6. the bound item: the drop is refused, A keeps it.
  const refusedBefore = srvEvents(ctx, 'world.bound_drop_refused').length;
  await a.cmd(`drop:${ITEM}`);
  const refusal = await waitSrv(ctx, 'world.bound_drop_refused',
    (ev) => ev.slice(refusedBefore).find((e) => String(e.recordId).toLowerCase() === ITEM), STEP,
    `the server refused A's drop of ${ITEM} (a bound artifact, OT3-178)`);
  ctx.log(`bound drop refused: ${JSON.stringify(refusal)}`);
  assert.equal(await countUntil(ctx, a, ITEM, (n) => n === 1, STEP), 1, `A's pack does not hold ${ITEM} again after the refused drop`);
  assert.equal(await countOf(b, ITEM), 0, `B holds ${ITEM} after A's refused drop`);

  // --- 7. the stored records.
  let dA = null, dB = null;
  for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(3_000)) {
    dA = await stored(ctx, MARKS.a);
    dB = await stored(ctx, MARKS.b);
    if (Number(storedStage(dA, QUEST)) === 50 && storedHas(dA, ITEM)) break;
  }
  assert.equal(Number(storedStage(dA, QUEST)), 50, `A's stored record reads ${QUEST} ${storedStage(dA, QUEST)}, not 50`);
  assert.ok(storedHas(dA, ITEM), `A's stored record holds no ${ITEM}`);
  assert.equal(storedStage(dB, QUEST), undefined, `B's stored record holds ${QUEST} ${storedStage(dB, QUEST)}`);
  assert.equal(storedStage(dB, HORTATOR), undefined, `B's stored record holds ${HORTATOR}`);
  assert.equal(storedStage(dB, NEREVARINE), undefined, `B's stored record holds ${NEREVARINE}`);
  assert.ok(!storedHas(dB, ITEM), `B's stored record holds ${ITEM}`);

  const errs = [...a.luaErrors(), ...b.luaErrors()];
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: Vivec gave Wraithguard to A (B8_MeetVivec 50, real dialogue) and turned B away; the drop was refused; B untouched');
}
