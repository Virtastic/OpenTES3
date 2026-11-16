// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s444: THE CAIUS PACKAGE BY REAL DIALOGUE CLICKS, FOR TWO PLAYERS AT DIFFERENT STAGES (OT3-436,
// audit journey #4 and #9). Fargoth's ring for two players is s441 (and s433 on the result
// scripts); this is the other half of the day-one story, the main quest's first errand
// (A1_1_FindSpymaster): the captain's "duties" topic hands over the package, the directions and
// 87 gold; Caius Cosades in Balmora takes the package, and a "yes" at his choice menu writes the
// journal and joins the Blades. Every step is a click on the dialogue window's own handler (the
// quest bot, _dialogue.mjs / QUESTBOT.md); nothing sets a stage or moves an item.
//
// The two are at different stages by their own pace: both take the package from the captain, only
// A carries it to Caius, B waits in Seyda Neen with it.
//   1. Both talk to the captain AT ONCE (a conversation is not a lock, OT3-155), each picks
//      "duties": journal 1, one package, one set of directions, +87 gold each.
//   2. A walks to Balmora and talks to Caius. His "report to caius cosades" topic is OFFERED;
//      asking opens the choice (1/2), choice 1 hands the package over (A's pack loses it) and
//      opens the second choice (3/4), choice 3 writes journal 14 and joins A to the Blades.
//   3. While A is done, B (still in Seyda Neen) holds journal 1, its package, its gold: nothing
//      A did reached B; B's stored record (players.db) says the same.
//   4. B then does the same errand: its own package is taken, B ends at 14 in the Blades; A is
//      still at 14 with no second package.
// No dialogue text and no INFO ids are asserted (the stages and items are): ids differ across
// the game's patches and the topic ids are the game's own.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Seyda Neen, Census and Excise Office" is a valid ?start= cell and the chargen captain
//     stands in it.
// HOW "duties" IS LEARNED (OT3-618; sweep 4 failed here with "offered: []" for both runs). In the
// real tutorial the captain's greeting is the papers one (Greeting 1, filter: carries "chargen
// statssheet" 1): "...I'm here to welcome you to Morrowind." names the "Morrowind" topic (the
// chargen class officer's lines name it too), and the captain's "Morrowind" answer ("...I have
// instructions on your duties.") names "duties". A ?start= character skips all of that: it holds
// no papers and knows no topic, so the captain greets it "Who are you? Where are your papers?",
// which names nothing, and the window offers an empty list. That is the game's dialogue doing
// its job, not a sync fault. So this scenario stands in for the papers greeting with ONE taught
// topic ("morrowind", the topic: hook = DialogueManager::addTopic, as that greeting's hyperlink
// does) and then asks the captain about Morrowind by a real click: "duties" must come from his
// own answer's text, the tutorial's real hand-off.
//   - Caius's "report to caius cosades" topic is learned from text the captain says (the
//     engine's keyword highlighting adds topics); otherwise step 2 fails naming the offered list.
//   - the first INFO that answers the topic is the one with no stage filter (a package carried
//     at journal 1: the choice 1/2 menu); the choice values are 1 and 2, then 3 and 4.
//   - snapto: reaches Balmora (-2,-2) from the exterior of Seyda Neen and the nearest load door
//     there is Caius's house (enterDoor).
//   - the faction mirror lists "blades" for a character who joined.
// DEPENDS ON ot3-404 (_dialogue.mjs, the questbot engine binding): not in this branch's base.
// RETAIL DATA + an engine baked with TEST_HOOKS=1.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { choose, countOf, goldOf, goodbye, pickTopic, stageExpr, stageOf, talkTo, teachTopic, topicsOf } from './_dialogue.mjs';
import { STEP, docByGlobal, enterDoor, factionOf, hasExpr, pick } from './_journey.mjs';
import { throughDoor } from './_dayone.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const START = 'Seyda Neen, Census and Excise Office';
const CAPTAIN = 'chargen captain';
const CAIUS = 'caius cosades';
const HOUSE = { cell: "Balmora, Caius Cosades' House", outsideCell: '-2,-2', outside: { x: -15263, y: -12790, z: 541 } }; // the house's own exit destination
const QUEST = 'a1_1_findspymaster';
const PACKAGE = 'bk_a1_1_caiuspackage', DIRECTIONS = 'bk_a1_1_directionscaiuscosades';
const MARK = 'FreedSlavesCounter';
const REPORT = 'report to caius cosades';
const WELCOME = 'morrowind'; // the topic the captain's papers greeting names (see HOW above)

const stored = async (ctx, mark) => {
  const d = await docByGlobal(ctx, MARK, mark);
  assert.ok(d, `the server's record of the character marked ${MARK} = ${mark} was not found`);
  return { stage: pick(d.journal ?? {}, QUEST), pack: (id) => (d.inventory ?? []).filter((i) => String(i.id).toLowerCase() === id).reduce((s, i) => s + Number(i.n || 0), 0), doc: d };
};
const inBlades = async (c) => { const f = await factionOf(c, 'blades'); return f !== undefined && f !== null && String(f) !== ''; };
// THE FACTIONS MIRROR IS A BEAT BEHIND THE JOURNAL'S (OT3-618, bake-9 sweep: 'A did not join the
// Blades (factions mirror)' twice, at 60 fps, right after journal 14 was seen). One INFO writes
// both (Journal A1_1_FindSpymaster 14 + PCJoinFaction "Blades"), but quests.lua publishes them
// on different beats: journalEngine is read from the engine on every mirror (0.5 s), while
// `factions` is the cache that diffFactions fills once a second (DIFF_INTERVAL, the poll that
// also sends FactionUpdate). So journal 14 is visible up to a second before the membership.
// Wait for it, as _contract.mjs joinFaction and s457 do.
const BLADES_EXPR = '(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f)if(k.toLowerCase()==="blades"&&f[k]!==null&&String(f[k])!=="")return true;return false;})()';
const joinsBlades = async (c, who) => {
  try { await c.waitFor(BLADES_EXPR, STEP, `${who} joined the Blades (factions mirror)`); }
  catch (e) { throw new Error(`${who} did not join the Blades: the factions mirror reads ${await c.eval('window.omw.state.factions||""')} ${STEP / 1000} s after journal 14 (${e.message})`); }
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const boot = { ...BOOT, startCell: START };
  const a = await ctx.launchClient('cp-a', '', boot);
  const b = await ctx.launchClient('cp-b', '', boot);
  const mark = new Map([[a, 41], [b, 42]]);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.cmd(`gvar:${MARK}:${mark.get(c)}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark.get(c)), STEP, `${c.name}: marker global set`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CAPTAIN)}]`, 120_000, `${c.name} sees the captain in "${START}"`);
    assert.equal(await stageOf(c, QUEST), undefined, `${c.name} already has ${QUEST}`);
    assert.equal(await countOf(c, PACKAGE), 0, `${c.name} already carries the package`);
  }
  const gold0 = new Map([[a, await goldOf(a)], [b, await goldOf(b)]]);

  // --- 1. both at the captain at once.
  // The papers greeting's hyperlink, which a ?start= character never heard (HOW above). Taught
  // BEFORE talkTo: the window reads its list when it opens.
  for (const c of [a, b]) await teachTopic(c, WELCOME);
  const helloA = await talkTo(ctx, a, CAPTAIN, { side: 0 });
  const helloB = await talkTo(ctx, b, CAPTAIN, { side: Math.PI });
  for (const c of [a, b]) await c.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, `${c.name} holds a conversation with the captain`);
  for (const [c, h] of [[a, helloA], [b, helloB]]) {
    assert.ok(h.topics.includes(WELCOME), `${c.name}: the captain does not offer "${WELCOME}" (offered: ${JSON.stringify(h.topics)}; greeting INFO ${h.info})`);
    assert.ok(!h.topics.includes('duties'), `${c.name}: "duties" is offered before the captain named it (offered: ${JSON.stringify(h.topics)})`);
  }
  // Both ask about Morrowind (the other's conversation is still open): his answer names "duties".
  for (const c of [a, b]) {
    const told = await pickTopic(c, WELCOME);
    assert.ok(told.topics.includes('duties'), `${c.name}: the captain's "${WELCOME}" answer (INFO ${told.info}) did not teach "duties" (offered: ${JSON.stringify(told.topics)})`);
  }
  await pickTopic(a, 'duties');
  await a.waitFor(stageExpr(QUEST, 1), STEP, 'A: duties wrote A1_1_FindSpymaster 1');
  await pickTopic(b, 'duties');
  await b.waitFor(stageExpr(QUEST, 1), STEP, 'B: duties wrote A1_1_FindSpymaster 1');
  for (const c of [a, b]) {
    assert.equal(await countOf(c, PACKAGE), 1, `${c.name}: the package was not handed over once`);
    assert.equal(await countOf(c, DIRECTIONS), 1, `${c.name}: the directions were not handed over`);
    assert.equal(await goldOf(c), gold0.get(c) + 87, `${c.name}: the 87 gold of the errand did not arrive`);
    await goodbye(c);
  }
  ctx.log('ok: both took the package from the captain (journal 1, 87 gold each)');
  await ctx.sleep(4_000);

  // --- 2. A goes to Caius.
  await throughDoor(ctx, a, /^-?\d+,-?\d+$|^seyda neen$/i, 'Seyda Neen outside').catch((e) => { throw new Error(`A could not leave the census office: ${e.message}`); });
  await enterDoor(ctx, a, HOUSE);
  const hello = await talkTo(ctx, a, CAIUS, { side: 0 });
  assert.ok(hello.topics.includes(REPORT), `Caius does not offer "${REPORT}" to a courier at journal 1 (offered: ${JSON.stringify(await topicsOf(a))})`);
  const asked = await pickTopic(a, REPORT);
  assert.equal(asked.inChoice, true, 'asking Caius to take the package opened no choice menu');
  assert.deepEqual([...asked.choices].sort(), [1, 2], 'the package choice menu holds other values than 1 and 2');
  const handed = await choose(a, 1);
  assert.equal(await countOf(a, PACKAGE), 0, 'the package is still in A\'s pack after Caius took it');
  assert.equal(handed.inChoice, true, 'the package hand-over opened no second (join) choice menu');
  assert.deepEqual([...handed.choices].sort(), [3, 4], 'the join choice menu holds other values than 3 and 4');
  const sworn = await choose(a, 3);
  await a.waitFor(stageExpr(QUEST, 14), STEP, 'A: the join INFO wrote A1_1_FindSpymaster 14');
  await joinsBlades(a, 'A');
  ctx.log(`A: join INFO ${sworn.info}; factions mirror ${await a.eval('window.omw.state.factions||""')}`);
  await goodbye(a);
  ctx.log('ok: A handed the package over and joined the Blades (journal 14)');

  // --- 3. B was not touched.
  await ctx.sleep(8_000);
  assert.equal(await stageOf(b, QUEST), 1, "A's delivery moved B's journal");
  assert.equal(await countOf(b, PACKAGE), 1, "A's hand-over took B's package");
  assert.ok(!(await inBlades(b)), 'B is in the Blades: A joining reached B');
  const sb = await stored(ctx, mark.get(b));
  assert.equal(sb.stage, 1, `B's stored journal reads ${sb.stage}, not 1`);
  assert.equal(sb.pack(PACKAGE), 1, "B's stored pack lost the package");
  const sa = await stored(ctx, mark.get(a));
  assert.equal(sa.stage, 14, `A's stored journal reads ${sa.stage}, not 14`);
  assert.equal(sa.pack(PACKAGE), 0, "A's stored pack still holds the package");
  // The membership reached the server (FactionUpdate, the same one-second poll) and only A's record.
  assert.ok(pick(sa.doc.factions ?? {}, 'blades') !== undefined, `A's stored record holds no Blades membership (factions: ${JSON.stringify(sa.doc.factions ?? {})})`);
  assert.ok(pick(sb.doc.factions ?? {}, 'blades') === undefined, `B's stored record holds a Blades membership: ${JSON.stringify(sb.doc.factions ?? {})}`);

  // --- 4. B does the same errand, on B's own pack.
  await throughDoor(ctx, b, /^-?\d+,-?\d+$|^seyda neen$/i, 'Seyda Neen outside').catch((e) => { throw new Error(`B could not leave the census office: ${e.message}`); });
  await enterDoor(ctx, b, HOUSE);
  const helloB2 = await talkTo(ctx, b, CAIUS, { side: Math.PI });
  assert.ok(helloB2.topics.includes(REPORT), `Caius does not offer "${REPORT}" to B (offered: ${JSON.stringify(helloB2.topics)})`);
  await pickTopic(b, REPORT);
  await choose(b, 1);
  assert.equal(await countOf(b, PACKAGE), 0, "B's package was not taken");
  await choose(b, 3);
  await b.waitFor(stageExpr(QUEST, 14), STEP, 'B: the join INFO wrote A1_1_FindSpymaster 14');
  await joinsBlades(b, 'B');
  assert.equal(await stageOf(a, QUEST), 14, "B's delivery moved A's journal");
  assert.equal(await countOf(a, PACKAGE), 0, 'A holds a package again');
  await goodbye(b);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: two players ran the Caius package errand by real dialogue clicks, each at their own stage, each with their own pack, journal and Blades membership');
}
