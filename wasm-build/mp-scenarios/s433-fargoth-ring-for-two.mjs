// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s433: FARGOTH'S RING, FOR TWO PLAYERS AT DIFFERENT STAGES. The first quest every new
// character meets, played by two friends who are not at the same point of it: one hands the
// ring in while the other has only just been asked about it; later the second hands in their
// own. Ticket OT3-158 (audit player-journey-and-test-coverage.md, missing scenario #4).
//
// *** NOT YET WHAT THE AUDIT ASKED FOR. *** Item #4 wants the conversation driven by real
// clicks on the topic and the choice. No driver can read or click the dialogue window yet
// (OT3-404, package N404). Until it exists this scenario runs THE REAL DIALOGUE RESULT
// SCRIPTS, read from Morrowind.esm, one line at a time through the test-build mwscript: hook
// (the line runs as Fargoth's own dialogue result, s209), inside a conversation opened by a
// real activation (dlg:). So everything AFTER the click is the game's own path; the click is
// not. Replace talk()/handIn() with _dialogue.mjs when it lands and delete this paragraph.
//   topic "ring", first answer:    Journal MS_FargothRing 10  (+ a choice)
//   choice "Yes, I found it!" (needs ring_keley in the pack):
//       Journal MS_FargothRing 100 / additem "ring_keley" 1 / player->removeitem "ring_keley" 1
//       / moddisposition 50   (the lines that touch only Fargoth and the player are run;
//       `set state to -1` and "arrille"->moddisposition 40 are left out: his local variable
//       and an NPC in another cell prove nothing here and can fail in the hook)
//
// What it proves:
//   1. Both talk to Fargoth at once and both are asked about the ring: each journal reads 10.
//   2. A finds the ring (the census courtyard barrel, the game window's take: loot: hook).
//      B has not looked: B holds no ring.
//   3. A hands it in: A's journal 100, A's ring gone. The server captures Fargoth's additem as
//      A's fact (phase.capture, from A's engine, script @dialogue:fargoth) and for nobody else.
//      B, in the same conversation: journal still 10, no ring, no fact on Fargoth.
//   4. B then finds the ring in THE SAME barrel (it is still there for B) and hands it in:
//      B's journal 100, B's ring gone, B's own capture. A is still at 100 and gets nothing.
//   5. The server's record of each character holds ms_fargothring 100 exactly once in its
//      journal log (nobody's hand-in was written twice or onto the other).
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the barrel holds the ring for a ?start= character (the chargen sequence is bypassed).
//   - `additem` / `player->removeitem` / `moddisposition` compile as single lines in the hook.
//   - the per-character barrel needs no quest-item table (OT3-82 per-character loot, as s320's
//     barrel); with the table (s429) the same holds.
// SERVER CONFIG: the scanner's real phase tables (Fargoth is phase-relevant there);
// [sharing] questEffectCheck = "observe" (as s209).
// RETAIL DATA + a simulating sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { FARGOTH, RETAIL, SEYDA, STEP, factsOf, ownerToken, realTables, seydaPair, srvEvents, tablesNote, waitSrv, acctName } from './_phase.mjs';
import { countOf, countUntil, hasExpr, pick, stageOf, storedDocs } from './_journey.mjs';

export const serverRules = '\n[sharing]\nquestEffectCheck = "observe"\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const QUEST = 'ms_fargothring', RING = 'ring_keley', BARREL = 'chargen barrel fatigue';
const BARREL_AT = '-10700,-71800,200';
const F = FARGOTH.id;
const factOn = (facts, ref) => {
  for (const c of (facts?.cells ?? [])) if (c.cellKey === SEYDA) for (const f of (c.facts ?? [])) if (f.refKey === ref) return f.fact;
  return undefined;
};
const result = async (c, line) => { await c.cmd(`mwscript:${F}:${line}`); };

/** Open the conversation (a real activation) and take the topic's first answer. */
async function talk(c) {
  await c.cmd(`dlg:${F}`);
  await c.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, `${c.name} was not granted a conversation with Fargoth`);
  await result(c, 'Journal MS_FargothRing 10');
  await c.waitFor(hasExpr('journalEngine', QUEST, 10), STEP, `${c.name}: asking about the ring did not write ${QUEST} 10 (the mwscript: hook; console: ${c.logMatches(/mpTestRunScript/).slice(-2).join(' | ')})`);
}
/** Walk to the barrel, take the ring the way the container window does, walk back. */
async function findRing(ctx, c, who) {
  const home = JSON.parse(await c.eval('window.omw.state.pose||"null"'));
  const had = await countOf(c, RING);
  await c.cmd(`snapto:${BARREL_AT}`);
  await ctx.sleep(2_000);
  await c.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""; 1');
  await c.cmd(`loot:${BARREL}:${RING}`);
  await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${who}: the loot: hook never answered for the barrel`);
  const res = String(await c.eval('window.omw.state.lootTest'));
  assert.equal(res, 'moved:1', `${who}: the barrel did not hold a ring for ${who} (loot: answered "${res}")`);
  assert.equal(await countUntil(ctx, c, RING, (n) => n === had + 1, 10_000), had + 1, `${who}: the ring is not in the pack after taking it`);
  await ctx.sleep(6_000); // the take's answer and any undo
  assert.equal(await countOf(c, RING), had + 1, `${who}: the ring taken from the barrel was taken back`);
  await c.cmd(`snapto:${Math.round(home.x)},${Math.round(home.y)},${Math.round(home.z + 10)}`);
  await ctx.sleep(2_000);
}
/** The "Yes, I found it!" choice's result script, line by line. */
async function handIn(ctx, c, who) {
  const had = await countOf(c, RING);
  assert.ok(had >= 1, `${who} has no ring to hand in`);
  await result(c, 'Journal MS_FargothRing 100');
  await result(c, `additem "${RING}" 1`);
  await result(c, `player->removeitem "${RING}" 1`);
  await result(c, 'moddisposition 50');
  await c.waitFor(hasExpr('journalEngine', QUEST, 100), STEP, `${who}: the hand-in did not write ${QUEST} 100`);
  assert.equal(await countUntil(ctx, c, RING, (n) => n === had - 1, 10_000), had - 1, `${who}: the ring did not leave the pack at the hand-in`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['ring-a', 'ring-b']);
  const nameA = acctName(ctx, 'ring-a'), nameB = acctName(ctx, 'ring-b');
  const token = await ownerToken(ctx);
  for (const c of [a, b]) await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(F)}]`, 60_000, `${c.name} does not see Fargoth`);

  // --- 1. both are asked about the ring, in the same conversation.
  await talk(a); await talk(b);
  assert.equal(JSON.parse(await a.eval('window.omw.state.dialogueLock||"{}"')).granted, true, "B's conversation ended A's");
  assert.ok(!a.logMatches(/mpTestRunScript: engine built without OMW_TEST_HOOKS/).length, 'the engine has no mp.testRunResult: bake it with TEST_HOOKS=1');

  // --- 2. A finds the ring; B has not looked.
  await a.cmd('dlg:release');
  await findRing(ctx, a, 'A');
  assert.equal(await countOf(b, RING), 0, "B holds a ring B never took: A's find reached B's pack");

  // --- 3. A hands it in.
  await a.cmd(`dlg:${F}`);
  await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'A could not talk to Fargoth again with the ring');
  const caps0 = srvEvents(ctx, 'phase.capture').filter((e) => e.refKey === FARGOTH.key).length;
  await handIn(ctx, a, 'A');
  const capA = await waitSrv(ctx, 'phase.capture', (es) => { const mine = es.filter((e) => e.refKey === FARGOTH.key && e.kind === 'additem'); return mine.length > 0 && mine.at(-1); }, STEP,
    `Fargoth's additem at A's hand-in was not captured as a fact${tablesNote(ctx)}`);
  ctx.log(`A's hand-in captured: ${JSON.stringify(capA)}`);
  assert.equal(capA.from, 'human', `the capture came from the peer, not A's engine: ${JSON.stringify(capA)}`);
  assert.equal(String(capA.script ?? '').toLowerCase(), `@dialogue:${F}`, `the effect did not come from the dialogue-result path: ${JSON.stringify(capA)}`);
  await ctx.sleep(4_000);
  assert.equal(await stageOf(b, QUEST), 10, `A's hand-in moved B's journal to ${await stageOf(b, QUEST)}`);
  assert.equal(await countOf(b, RING), 0, "A's hand-in changed B's pack");
  assert.equal(factOn(await factsOf(ctx, token, nameB), FARGOTH.key), undefined, "B holds a fact on Fargoth that only A's hand-in caused");
  assert.equal(srvEvents(ctx, 'phase.capture').filter((e) => e.refKey === FARGOTH.key && e.charId !== capA.charId).length, 0, "a second character was credited with A's hand-in");
  assert.equal(JSON.parse(await b.eval('window.omw.state.dialogueLock||"{}"')).granted, true, "A's hand-in ended B's conversation");
  ctx.log('ok: A finished; B is still at "asked", with no ring and no fact');
  await a.cmd('dlg:release'); await b.cmd('dlg:release');

  // --- 4. B finds the same barrel's ring and hands in their own.
  await findRing(ctx, b, 'B');
  await b.cmd(`dlg:${F}`);
  await b.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'B could not talk to Fargoth with the ring: A finishing closed him to B');
  const capsBeforeB = srvEvents(ctx, 'phase.capture').filter((e) => e.refKey === FARGOTH.key && e.kind === 'additem').length;
  await handIn(ctx, b, 'B');
  const capB = await waitSrv(ctx, 'phase.capture', (es) => { const mine = es.filter((e) => e.refKey === FARGOTH.key && e.kind === 'additem'); return mine.length > capsBeforeB && mine.at(-1); }, STEP,
    "Fargoth's additem at B's hand-in was not captured");
  assert.notEqual(capB.charId, capA.charId, "B's hand-in was credited to A's character");
  await b.cmd('dlg:release');
  await ctx.sleep(4_000);
  assert.equal(await stageOf(a, QUEST), 100, "B's hand-in changed A's finished quest");
  assert.equal(await countOf(a, RING), 0, "A got a ring back from B's hand-in");

  // --- 5. the server's records.
  const logs = (await storedDocs(ctx)).filter((d) => pick(d.journal ?? {}, QUEST) !== undefined)
    .map((d) => ({ stage: pick(d.journal, QUEST), hundreds: (d.journalLog ?? []).filter((e) => String(e.q).toLowerCase() === QUEST && e.i === 100).length }));
  ctx.log(`stored journals: ${JSON.stringify(logs)} (captures on Fargoth before A: ${caps0})`);
  assert.equal(logs.length, 2, `expected two stored characters on the quest, found ${logs.length}`);
  assert.ok(logs.every((l) => l.stage === 100 && l.hundreds === 1), `a hand-in was stored twice, or on the wrong character: ${JSON.stringify(logs)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: ${nameA} and ${nameB} each found their own ring in the same barrel and each finished Fargoth's quest on their own, at different times`);
}
