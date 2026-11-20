// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s490: THE HORTATOR AND NEREVARINE CHAINS FOR TWO PLAYERS (OT3-854; Phase 1 audit gap 2: no
// scenario referenced any B1_ to B8_ quest id). These chains carry the most shared-world risk in
// the main quest. A councillor's vote is a journal stage of the character who earned it. A
// councillor may be killed instead of persuaded, and he must still stand for everyone else. A
// Great House membership is exclusive, per character. Every id below is read from Morrowind.esm
// (INFO ids, filters and result scripts), from the scanner's phase tables (phase-quests.json,
// phase-stages.json, story-kills.json) and from the cells' placed refs.
//
// One beat per chain, A ahead and B behind, the beats played by the quest bot's clicks
// (_dialogue.mjs; every topic, choice and goodbye is the dialogue window's own handler):
//   0. SEAM: both at A2_6_Incarnate 50 (the Cavern of the Incarnate is not played; every B-chain
//      INFO below filters on it). Each is marked for players.db with a story global (s445).
//   1. ASHLANDER NAMING, B1_UnifyUrshilaku, Sul-Matuul ("Urshilaku Camp, Ashkhan's Yurt", ref
//      146607). A asks need (INFO 16141241131273120260, Journal 5), curse of Dagoth Ur
//      (28951235932104245, 10), False Gods (411894133082222078, 15), Moon-and-Star
//      (15768297661664816899, 20), duty (2154429080250047345, 25) and Urshilaku Nerevarine
//      (31000125462503519757: Journal 50, AddItem "Teeth"). B asks only need and curse of Dagoth
//      Ur (10), then Urshilaku Nerevarine, and must get the not-yet line (1973532583132638276, the
//      B1 >= 1 INFO with no result). B has no Teeth and stays at 10; B's journal and globals did
//      not move while A was named.
//      The topics open in turn, as in the game: at B1 0 Sul-Matuul answers only need (filter
//      A2_6_Incarnate >= 1) and urshilaku nerevarine (17854953246811355, A2_6_Incarnate >= 50);
//      curse of Dagoth Ur, False Gods, Moon-and-Star and duty each filter on B1_UnifyUrshilaku
//      >= 1, so they are offered only once need wrote 5 (OT3-854: the first run asked for curse
//      of Dagoth Ur at the opening greeting, before need, and Sul-Matuul rightly did not offer it).
//   2. GREAT HOUSE EXCLUSIVITY, Balmora, Hlaalu Council Manor (Nileno Dorvayn, ref 67633).
//      SEAM: B joins Redoran with the faction: hook. The real join is closed to B: Neminda
//      answers anyone at A2_6_Incarnate >= 50 with B5_SarethiHort < 50 "You are a fraud ..."
//      (INFO 9950264823186126056, Goodbye). Then:
//        - A asks "join house hlaalu". A must NOT get "you already belong to House Redoran"
//          (462621715288623534), which would mean B's membership leaked. A gets the menu
//          (1585629843039518751) and answers 1 (1733911399141146687, PCJoinFaction "Hlaalu"). If
//          the rank-0 requirements refusal (21822175281023014429) answers, the scenario falls back
//          to the faction: hook, logged as WARN (s457).
//        - B asks the same and gets the Redoran refusal (462621715288623534). B's mirror holds no
//          hlaalu; A's holds no redoran; A asked again gets "You already belong to House Hlaalu"
//          (6525111911556514201).
//   3. A HORTATOR VOTE, B6_BeroHort, Dram Bero ("Vivec, St. Olms Haunted Manor", ref 241623).
//      SEAM: the move is PositionCell; the walk through the haunted manor is not played. A asks
//      "hlaalu hortator" (the menu 1522865202890528796, choices 1/2) and answers 2
//      (14934261861041514041: Journal B6_BeroHort 50, "Yngling is a fool. You may bribe him or
//      kill him"). B stands beside A and does not ask: B has no B6_BeroHort.
//   4. A KILLED COUNCILLOR, B6_YnglingHort, Yngling Half-Troll ("Vivec, St. Olms Yngling
//      Manor", ref 359949). SEAM: gold by an AddItem line (the mwscript: hook), enough for the
//      bribe lines' gold filters.
//        - Membership shows in his price, per character. A (Hlaalu): menu 1012715110102487156
//          (3/4), choice 4, then 2154967222546614335 (pcfac Hlaalu, the 1000-drake line, Journal
//          10), then choice 2, stall. B (Redoran, so an outsider to Hlaalu): the same menu, then
//          15453111042561911734 (the 2000-drake line, Journal 20), then choice 2, stall.
//        - A kills him (hitn: blows). The blow forks him into A's world (phase.fork, an ordinary
//          NPC: not in the story-actor list). ynglingScript's OnDeath on A's engine writes
//          B6_YnglingHort 70 ("I have killed the Hlaalu councilor"; B6_HlaaluHort needs >= 50, so
//          the kill is one of the chain's own routes). The fork ends killed, and A holds a dead
//          fact on him.
//        - For B he stands, his health is untouched, and B holds no fact on him. B's
//          B6_YnglingHort is still 20 and B's kill tally and bounty did not move. B talks to him:
//          770010187245969709 ("when I get my 2000 drakes", choices 1/2), choice 1
//          (5302263431359230587: RemoveItem 2000, Journal B6_YnglingHort 50). B's gold drops
//          by 2000.
//   5. THE SERVER'S RECORDS (players.db): A has B1 50, B6_BeroHort 50, B6_YnglingHort 70, the
//      Teeth and hlaalu (no redoran). B has B1 10, no B6_BeroHort, B6_YnglingHort 50, no Teeth
//      and redoran (no hlaalu).
// A product answer that is wrong but lets the rest of the run say something is collected as a
// FINDING (_trib.mjs findings), and the run fails at the end with all of them.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Urshilaku Camp, Ashkhan's Yurt" is a valid ?start= cell and the managed peer takes it.
//   - A ?start= character knows none of these topics. Each one not offered is taught with the
//     topic: hook (the line that names it is not played), logged as a SEAM.
//   - The PositionCell spots (beside each NPC's placed position) stand on a floor. Dram Bero
//     (7129,601,-501) stands in the manor's hidden part; the spot is beside him.
//   - Each player can talk to each NPC (disposition: Bero's and Yngling's lines have no
//     disposition filter; Sul-Matuul's have none either).
//   - A with three toughen steps outlasts Yngling (a melee councillor) for the blows of 150 the
//     kill takes. A death of A is reported as such (killUntil).
// SERVER CONFIG: [sharing] scriptClasses = false, killEffectCheck = "enforce" (s445: the OnDeath
// stage is the killer's only), [rules] respawnCellKey = "", the scanner's real tables.
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time
// (node --check only).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP, acctName, deadExpr, factsOf, hasFact, killUntil, ownerToken, realTables, srvEvents, standingExpr, waitSrv } from './_phase.mjs';
import { choose, goodbye, goldOf, pickTopic, stageExpr, talkTo, teachTopic } from './_dialogue.mjs';
import { countOf, factionOf, hasExpr, mirror, pick, toughen } from './_journey.mjs';
import { MARK, findings, jump, runLine, seam, stageByHook, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = '\n[sharing]\nscriptClasses = false\nkillEffectCheck = "enforce"\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;

const MARKS = { a: 71, b: 72 };
const INCARNATE = 'a2_6_incarnate';
// 1. Urshilaku (Morrowind.esm, CELL "Urshilaku Camp, Ashkhan's Yurt", exterior -4,18).
const YURT = "Urshilaku Camp, Ashkhan's Yurt";
const SUL = 'sul-matuul';
const B1 = 'b1_unifyurshilaku';
const TEETH = 'teeth';
const NAMING = [ // [topic, stage, INFO]
  ['need', 5, '16141241131273120260'],
  ['curse of dagoth ur', 10, '28951235932104245'],
  ['false gods', 15, '411894133082222078'],
  ['moon-and-star', 20, '15768297661664816899'],
  ['duty', 25, '2154429080250047345'],
  ['urshilaku nerevarine', 50, '31000125462503519757'],
];
const NOT_YET = '1973532583132638276';
// 2. Balmora (Nileno Dorvayn at -25,267,15).
const MANOR = 'Balmora, Hlaalu Council Manor';
const NILENO = 'nileno dorvayn';
const BESIDE_NILENO = { x: 75, y: 267, z: 40 };
const JOIN = 'join house hlaalu';
const JOIN_MENU = '1585629843039518751', JOIN_YES = '1733911399141146687', JOIN_REQS = '21822175281023014429';
const REFUSE_REDORAN = '462621715288623534', ALREADY_HLAALU = '6525111911556514201';
// 3. Dram Bero (7129,601,-501).
const HAUNTED = 'Vivec, St. Olms Haunted Manor';
const BERO = 'dram bero';
const BESIDE_BERO = { x: 7029, y: 601, z: -480 };
const HORT = 'hlaalu hortator';
const BERO_Q = 'b6_berohort';
const BERO_MENU = '1522865202890528796', BERO_VOTE = '14934261861041514041';
// 4. Yngling Half-Troll (365,-301,-232).
const YMANOR = 'Vivec, St. Olms Yngling Manor';
const YNGLING = 'yngling half-troll';
const BESIDE_YNGLING = { x: 265, y: -301, z: -210 };
const YNG_Q = 'b6_ynglinghort';
const YNG_MENU = '1012715110102487156', YNG_MEMBER_1000 = '2154967222546614335', YNG_OUTSIDER_2000 = '15453111042561911734';
const YNG_STALL = '6250291203204426951', YNG_ASK_2000 = '770010187245969709', YNG_PAID_2000 = '5302263431359230587';
const DMG = 150; // under [limits] maxHitDamage (1000)

const inFaction = async (c, f) => { const v = await factionOf(c, f); return v !== undefined && v !== null && String(v) !== ''; };
const journalOf = (c) => mirror(c, 'journalEngine');
const globalsOf = (c) => mirror(c, 'globalVars');
const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);
const CLOCK = /^(gamehour|day|month|year|dayspassed|timescale)$/i;
/** Key by key (never one big deepEqual): what moved in `who`'s journal and story globals. */
function moved(j0, j1, g0, g1) {
  const out = [];
  for (const k of new Set([...Object.keys(j0), ...Object.keys(j1)])) if (j0[k] !== j1[k]) out.push(`journal.${k}: ${j0[k]} -> ${j1[k]}`);
  for (const k of new Set([...Object.keys(g0), ...Object.keys(g1)])) {
    if (CLOCK.test(k) || k.toLowerCase() === MARK.toLowerCase()) continue;
    if (g0[k] !== g1[k]) out.push(`global.${k}: ${g0[k]} -> ${g1[k]}`);
  }
  return out;
}

/** Open a conversation with `npc`, first teaching (topic: hook, a SEAM) each of `topics` the
 *  NPC would not offer: the window reads its list when it opens. Waits for the grant. */
async function openWith(ctx, c, npc, topics, side = 0) {
  let r = await talkTo(ctx, c, npc, { side });
  const missing = topics.filter((t) => !(r.topics ?? []).includes(t));
  if (missing.length) {
    seam(ctx, c, `topics ${missing.map((t) => `"${t}"`).join(', ')} taught with topic: (${npc} offered ${JSON.stringify(r.topics)}; the lines that name them are not played)`);
    await goodbye(c);
    for (const t of missing) await teachTopic(c, t);
    await ctx.sleep(500);
    r = await talkTo(ctx, c, npc, { side });
  }
  await c.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, `${c.name} was not granted a conversation with ${npc}`)
    .catch(async (e) => { throw new Error(`${e.message} (dialogueLock=${await c.eval('window.omw.state.dialogueLock||""')})`); });
  for (const t of topics) assert.ok((r.topics ?? []).includes(t), `${c.name}: ${npc} does not offer "${t}" even after it was taught (offered ${JSON.stringify(r.topics)}; greeting INFO ${r.info})`);
  return r;
}
/** Asks each [topic, stage, INFO] of `steps` of `npc` in turn and waits for its stage. A topic
 *  whose INFO filters on a stage an earlier answer writes is offered only after that answer
 *  (the window rebuilds its list after each one), so only the first topic is required when the
 *  conversation opens; a later one the list still lacks is taught (a SEAM) and the conversation
 *  reopened (openWith), never asked out of turn. */
async function askInTurn(ctx, c, npc, quest, steps, side) {
  let r = await openWith(ctx, c, npc, [steps[0][0]], side);
  for (const [topic, stage, info] of steps) {
    if (!(r.topics ?? []).includes(topic)) {
      await goodbye(c);
      r = await openWith(ctx, c, npc, [topic], side);
    }
    r = await hop(c, `${npc}'s "${topic}"`, { topic, expect: info });
    await reaches(c, quest, stage, `${npc}'s "${topic}" did not write ${quest} ${stage}`);
  }
  await goodbye(c);
}
/** Asks `topic` (or answers `choice`) and checks the INFO that answered; the failure names the hop. */
async function hop(c, what, step) {
  const r = 'topic' in step ? await pickTopic(c, step.topic, { allowFail: true }) : await choose(c, step.choice, { allowFail: true });
  if (!r.ok) throw new Error(`${c.name}: ${what}: the bot could not ${'topic' in step ? `ask "${step.topic}"` : `answer choice ${step.choice}`} (${r.result}; topics ${JSON.stringify(r.topics)}, choices ${JSON.stringify(r.choices)})`);
  const answered = [String(r.info), ...(r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];
  if (step.expect) {
    const want = [].concat(step.expect).map(String);
    if (!answered.some((i) => want.includes(i))) {
      throw new Error(`${c.name}: ${what}: answered by INFO ${r.info}, expected ${want.join(' or ')} (responses ${JSON.stringify(r.responses)}, choices ${JSON.stringify(r.choices)})`);
    }
  }
  r.answered = answered;
  return r;
}
async function reaches(c, quest, stage, what) {
  await c.waitFor(stageExpr(quest, stage), STEP, `${c.name}: ${what}`)
    .catch(async (e) => { throw new Error(`${e.message} (engine journal ${quest}: ${JSON.stringify(pick(await journalOf(c), quest))})`); });
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-4,18')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const found = findings(ctx);
  const boot = { ...BOOT, startCell: YURT };
  const a = await ctx.launchClient('ho-a', '', boot);
  const b = await ctx.launchClient('ho-b', '', boot);
  for (const [c, m] of [[a, MARKS.a], [b, MARKS.b]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(SUL)}]`, 300_000, `${c.name} sees Sul-Matuul in "${YURT}" (cell is "${await c.eval('window.omw.state.cell||""')}")`);
    await c.cmd(`gvar:${MARK}:${m}`);
    await c.waitFor(hasExpr('globalVars', MARK, m), STEP, `${c.name}: marker global set`);
    for (const q of [B1, BERO_Q, YNG_Q]) assert.equal(pick(await journalOf(c), q), undefined, `${c.name} already has ${q}`);
    assert.equal(await countOf(c, TEETH), 0, `${c.name} already carries the Teeth`);
  }

  // --- 0. the Incarnate's stage, for both.
  for (const c of [a, b]) await stageByHook(ctx, c, INCARNATE, 50, 'the Cavern of the Incarnate is not played; every B-chain INFO filters on it');

  // --- 1. Sul-Matuul: B to 10 first, then A all the way.
  await askInTurn(ctx, b, SUL, B1, NAMING.slice(0, 2), Math.PI);
  ctx.log(`ok: B is at ${B1} 10 (need, curse of Dagoth Ur)`);
  const jB0 = await journalOf(b), gB0 = await globalsOf(b);

  await askInTurn(ctx, a, SUL, B1, NAMING, 0);
  const teethA = await countOf(a, TEETH);
  assert.equal(teethA, 1, `A was named Urshilaku Nerevarine (${B1} 50) but holds ${teethA} Teeth, not one`);
  ctx.log('ok: A was named Urshilaku Nerevarine (B1_UnifyUrshilaku 50, the Teeth)');

  await ctx.sleep(8_000); // A's journal, global and item diffs are on the server and every overlay
  const movedB1 = moved(jB0, await journalOf(b), gB0, await globalsOf(b));
  assert.equal(movedB1.length, 0, `A's naming moved B's world: ${movedB1.join('; ')}`);
  assert.equal(await countOf(b, TEETH), 0, "A's naming put the Teeth in B's pack");
  await openWith(ctx, b, SUL, ['urshilaku nerevarine'], Math.PI);
  const notYet = await hop(b, 'Sul-Matuul\'s "urshilaku nerevarine" for B at stage 10', { topic: 'urshilaku nerevarine' });
  if (notYet.answered.includes(NAMING[5][2])) found.add(`Sul-Matuul named B (at ${B1} 10) Urshilaku Nerevarine: INFO ${notYet.info}`);
  else if (!notYet.answered.includes(NOT_YET)) found.add(`Sul-Matuul answered B's "urshilaku nerevarine" with INFO ${notYet.info}, not the not-yet line ${NOT_YET}`);
  await goodbye(b);
  assert.equal(pick(await journalOf(b), B1), 10, `B's ${B1} left 10 after asking Sul-Matuul about the naming`);
  ctx.log('ok: B, one beat behind, was not named and holds no Teeth');

  // --- 2. Great House exclusivity at Nileno Dorvayn.
  for (const c of [a, b]) await jump(ctx, c, SUL, MANOR, BESIDE_NILENO, 'the trip from the Urshilaku camp to Balmora is not played');
  seam(ctx, b, 'joins House Redoran with the faction: hook (Neminda answers a character at A2_6_Incarnate 50 "You are a fraud", INFO 9950264823186126056, Goodbye)');
  await b.cmd('faction:redoran:1');
  await b.waitFor(`(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f)if(k.toLowerCase()==="redoran"&&f[k]!==null&&String(f[k])!=="")return true;return false;})()`,
    STEP, 'B is a member of redoran (factions mirror) after the faction: hook');
  await ctx.sleep(4_000); // the FactionUpdate poll (once a second) and the server's record
  assert.equal(await inFaction(a, 'redoran'), false, "B's Redoran membership reached A's factions mirror");

  await openWith(ctx, a, NILENO, [JOIN], 0);
  const askA = await hop(a, 'Nileno\'s "join house hlaalu" for A', { topic: JOIN });
  assert.ok(!askA.answered.includes(REFUSE_REDORAN), `Nileno refused A as a member of House Redoran (INFO ${askA.info}): B's membership leaked into A's dialogue`);
  if (askA.answered.includes(JOIN_MENU)) {
    await hop(a, 'Nileno\'s join menu, "Yes" (1)', { choice: 1, expect: JOIN_YES });
  } else {
    ctx.log(`WARN: Nileno answered A with INFO ${askA.info}${askA.answered.includes(JOIN_REQS) ? ' (the requirements refusal)' : ''}, not the join menu; A joins through the faction: hook`);
    seam(ctx, a, 'joins House Hlaalu with the faction: hook (the requirements refusal answered)');
    await a.cmd('faction:hlaalu:1');
  }
  await goodbye(a).catch(() => {});
  await a.waitFor(`(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f)if(k.toLowerCase()==="hlaalu"&&f[k]!==null&&String(f[k])!=="")return true;return false;})()`,
    STEP, 'A is a member of hlaalu (factions mirror) after the join');
  await ctx.sleep(4_000);

  await openWith(ctx, b, NILENO, [JOIN], Math.PI);
  const askB = await hop(b, 'Nileno\'s "join house hlaalu" for B (a Redoran)', { topic: JOIN });
  if (!askB.answered.includes(REFUSE_REDORAN)) found.add(`Nileno did not refuse B, a member of House Redoran: INFO ${askB.info} (choices ${JSON.stringify(askB.choices)}), want ${REFUSE_REDORAN}`);
  await goodbye(b).catch(() => {});
  assert.equal(await inFaction(b, 'hlaalu'), false, "B is a member of hlaalu: A's join reached B, or Nileno took a Redoran");
  assert.equal(await inFaction(a, 'redoran'), false, 'A is a member of redoran');
  await openWith(ctx, a, NILENO, [JOIN], 0);
  const againA = await hop(a, 'Nileno\'s "join house hlaalu" for A, a member', { topic: JOIN });
  if (!againA.answered.includes(ALREADY_HLAALU)) found.add(`Nileno did not tell A "You already belong to House Hlaalu": INFO ${againA.info}, want ${ALREADY_HLAALU}`);
  await goodbye(a).catch(() => {});
  ctx.log('ok: one Great House each (A hlaalu by the real join, B redoran), neither leaked');

  // --- 3. Dram Bero votes for A; B does not ask.
  for (const c of [a, b]) await jump(ctx, c, NILENO, HAUNTED, BESIDE_BERO, 'the trip to Vivec and the walk to the haunted manor\'s hidden room are not played');
  for (const c of [a, b]) await c.waitFor(standingExpr(BERO), 120_000, `${c.name} sees Dram Bero standing in "${HAUNTED}"`);
  const jB1 = await journalOf(b), gB1 = await globalsOf(b);
  await openWith(ctx, a, BERO, [HORT], 0);
  await hop(a, 'Dram Bero\'s "hlaalu hortator"', { topic: HORT, expect: BERO_MENU });
  await hop(a, 'Dram Bero\'s menu, "Tell your story and ask to be confirmed" (2)', { choice: 2, expect: BERO_VOTE });
  await reaches(a, BERO_Q, 50, `Dram Bero's vote (INFO ${BERO_VOTE}) did not write ${BERO_Q} 50`);
  await goodbye(a);
  await ctx.sleep(8_000);
  const movedB2 = moved(jB1, await journalOf(b), gB1, await globalsOf(b));
  assert.equal(movedB2.length, 0, `Dram Bero's vote for A moved B's world: ${movedB2.join('; ')}`);
  assert.equal(pick(await journalOf(b), BERO_Q), undefined, `B holds ${BERO_Q}: A's vote reached B`);
  ctx.log('ok: Dram Bero voted for A (B6_BeroHort 50); B, beside A, holds no vote');

  // --- 4. Yngling Half-Troll.
  for (const c of [a, b]) await jump(ctx, c, BERO, YMANOR, BESIDE_YNGLING, 'the walk from the haunted manor to Yngling\'s is not played');
  for (const c of [a, b]) await c.waitFor(standingExpr(YNGLING), 120_000, `${c.name} sees Yngling Half-Troll standing in "${YMANOR}"`);
  for (const [c, n] of [[a, 1200], [b, 2200]]) {
    seam(ctx, c, `${n} gold by "Player->AddItem gold_001 ${n}" (mwscript: hook): the bribe lines filter on 1000 / 2000 drakes in the pack`);
    const had = await goldOf(c);
    await runLine(ctx, c, YNGLING, `Player->AddItem gold_001 ${n}`);
    for (const until = Date.now() + STEP; (await goldOf(c)) < had + n && Date.now() < until;) await ctx.sleep(1_000);
    assert.ok((await goldOf(c)) >= had + n, `${c.name}: the AddItem gold never reached the pack (${had} -> ${await goldOf(c)})`);
  }
  // His price is the character's own membership.
  await openWith(ctx, a, YNGLING, [HORT], 0);
  await hop(a, 'Yngling\'s "hlaalu hortator" for A', { topic: HORT, expect: YNG_MENU });
  const priceA = await hop(a, 'Yngling\'s menu, "Tell your story" (4), for A, a Hlaalu', { choice: 4 });
  if (!priceA.answered.includes(YNG_MEMBER_1000)) found.add(`Yngling did not give A, a Hlaalu member, the 1000-drake line: INFO ${priceA.info}, want ${YNG_MEMBER_1000}`);
  if (priceA.answered.includes(YNG_MEMBER_1000)) await reaches(a, YNG_Q, 10, `Yngling's 1000-drake line did not write ${YNG_Q} 10`);
  if ((priceA.choices ?? []).includes(2)) await hop(a, 'Yngling\'s bribe menu, "Stall for time" (2), for A', { choice: 2, expect: YNG_STALL });
  await goodbye(a).catch(() => {});
  await openWith(ctx, b, YNGLING, [HORT], Math.PI);
  await hop(b, 'Yngling\'s "hlaalu hortator" for B', { topic: HORT, expect: YNG_MENU });
  const priceB = await hop(b, 'Yngling\'s menu, "Tell your story" (4), for B, a Redoran', { choice: 4 });
  if (!priceB.answered.includes(YNG_OUTSIDER_2000)) found.add(`Yngling did not give B, an outsider to Hlaalu, the 2000-drake line: INFO ${priceB.info}, want ${YNG_OUTSIDER_2000} (A's membership leaked into B's dialogue?)`);
  await reaches(b, YNG_Q, 20, `Yngling's 2000-drake line did not write ${YNG_Q} 20 for B`);
  if ((priceB.choices ?? []).includes(2)) await hop(b, 'Yngling\'s bribe menu, "Stall for time" (2), for B', { choice: 2, expect: YNG_STALL });
  await goodbye(b).catch(() => {});
  ctx.log(`ok: Yngling's price follows each character's own House (A ${pick(await journalOf(a), YNG_Q)}, B ${pick(await journalOf(b), YNG_Q)})`);

  // A kills him: the route Dram Bero names.
  await toughen(ctx, a, 3);
  const token = await ownerToken(ctx);
  const hpB0 = (JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[YNGLING] ?? {}).hp;
  const tallyB0 = String(await b.eval('window.omw.state.killCountOf||""'));
  const bountyB0 = await bountyOf(b);
  const jB2 = await journalOf(b), gB2 = await globalsOf(b);
  const forks0 = srvEvents(ctx, 'phase.fork').length;
  const kill = await killUntil(ctx, a, YNGLING, { dmg: DMG, budgetMs: 180_000 });
  assert.ok(kill.n >= 0, `A never killed Yngling Half-Troll (${kill.how}${kill.why ? `: ${kill.why}` : ''}; A's bars ${await a.eval('String(window.omw.state.selfStats||"")')})`);
  const fork = srvEvents(ctx, 'phase.fork').slice(forks0).find((e) => String(e.refId).toLowerCase() === YNGLING);
  assert.ok(fork, `A's blows on Yngling forked nothing (no phase.fork refId=${YNGLING}): the fight was not private`);
  await waitSrv(ctx, 'phase.fork_end', (ev) => ev.some((e) => e.id === fork.id && e.why === 'killed'), STEP, `A's fork of ${YNGLING} ended with the kill`);
  ctx.log(`A killed Yngling in ${kill.n} blow(s) (${kill.how}); fork ${fork.id} ${fork.refKey} in ${fork.cellKey}`);
  await reaches(a, YNG_Q, 70, `ynglingScript's OnDeath did not write ${YNG_Q} 70 on the killer's engine`);
  await ctx.sleep(6_000); // the last blows drain (s242), the OnDeath judgement, the fact on the server
  const fa = await factsOf(ctx, token, acctName(ctx, 'ho-a'));
  assert.ok(hasFact(fa, fork.cellKey, fork.refKey, 'dead'), `A holds no dead fact on Yngling: ${JSON.stringify(fa).slice(0, 500)}`);

  // For B he stands, talks and takes the bribe.
  assert.ok(!(await b.eval(deadExpr(YNGLING))), "Yngling is dead on B's screen: A's kill was not private");
  await b.waitFor(standingExpr(YNGLING), STEP, "Yngling stands on B's screen after A's kill");
  const hpB1 = (JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[YNGLING] ?? {}).hp;
  if (hpB0 != null && hpB1 != null && hpB1 < hpB0) found.add(`Yngling lost health on B's screen during A's private fight (${hpB0} -> ${hpB1})`);
  const fb = await factsOf(ctx, token, acctName(ctx, 'ho-b'));
  assert.ok(!hasFact(fb, fork.cellKey, fork.refKey), `B holds a fact on Yngling: ${JSON.stringify(fb).slice(0, 500)}`);
  const movedB3 = moved(jB2, await journalOf(b), gB2, await globalsOf(b));
  assert.equal(movedB3.length, 0, `A's kill of Yngling moved B's world (the OnDeath stage reached the bystander?): ${movedB3.join('; ')}`);
  assert.equal(String(await b.eval('window.omw.state.killCountOf||""')), tallyB0, "B's kill tally moved for A's kill");
  assert.equal(await bountyOf(b), bountyB0, "B's bounty moved for A's kill");
  const goldB0 = await goldOf(b);
  await openWith(ctx, b, YNGLING, [HORT], Math.PI);
  const ask2 = await hop(b, 'Yngling\'s "hlaalu hortator" for B after A killed him', { topic: HORT, expect: YNG_ASK_2000 });
  assert.ok((ask2.choices ?? []).includes(1), `Yngling offered B no "Give Yngling 2000 drakes" (1): choices ${JSON.stringify(ask2.choices)}`);
  await hop(b, 'Yngling\'s "Give Yngling 2000 drakes" (1)', { choice: 1, expect: YNG_PAID_2000 });
  await reaches(b, YNG_Q, 50, `B's bribe (INFO ${YNG_PAID_2000}) did not write ${YNG_Q} 50`);
  await goodbye(b).catch(() => {});
  const goldB1 = await goldOf(b);
  assert.equal(goldB1, goldB0 - 2000, `B's bribe did not take 2000 drakes (${goldB0} -> ${goldB1})`);
  assert.equal(pick(await journalOf(a), YNG_Q), 70, `B's bribe moved A's ${YNG_Q} off 70`);
  ctx.log('ok: the councillor A killed stood, talked and took B\'s bribe (B6_YnglingHort 50 for B, 70 for A)');

  // --- 5. the server's records.
  await ctx.sleep(10_000);
  const [sa, sb] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  const want = [[sa, 'A', { [B1]: 50, [BERO_Q]: 50, [YNG_Q]: 70 }], [sb, 'B', { [B1]: 10, [BERO_Q]: undefined, [YNG_Q]: 50 }]];
  for (const [d, who, stages] of want) {
    for (const [q, s] of Object.entries(stages)) {
      const got = storedStage(d, q);
      if (got !== s) found.add(`${who}'s stored journal holds ${q} = ${JSON.stringify(got)}, not ${JSON.stringify(s)}`);
    }
  }
  const teethIn = (d) => (d?.inventory ?? []).filter((i) => String(i.id ?? i.refId ?? '').toLowerCase() === TEETH).reduce((s, i) => s + Number(i.n || 1), 0);
  if (teethIn(sa) !== 1) found.add(`A's stored pack holds ${teethIn(sa)} Teeth, not 1`);
  if (teethIn(sb) !== 0) found.add(`B's stored pack holds ${teethIn(sb)} Teeth`);
  const fac = (d, f) => pick(d?.factions ?? {}, f) !== undefined;
  if (!fac(sa, 'hlaalu') || fac(sa, 'redoran')) found.add(`A's stored factions are ${JSON.stringify(sa.factions ?? {})}: want hlaalu and no redoran`);
  if (!fac(sb, 'redoran') || fac(sb, 'hlaalu')) found.add(`B's stored factions are ${JSON.stringify(sb.factions ?? {})}: want redoran and no hlaalu`);

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  found.check('the Hortator and Nerevarine chains for two players');
  ctx.log('PASS: the Ashlander naming and the Hlaalu votes are each character\'s own; one Great House each; the councillor A killed stood for B and took B\'s bribe');
}
