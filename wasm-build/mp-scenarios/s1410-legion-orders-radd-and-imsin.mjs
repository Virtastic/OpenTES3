// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1410: THE IMPERIAL LEGION'S FORT ORDERS FOR TWO PLAYERS: Radd Hard-Heart's scrap metal and
// Dandsa (IL_ScrapMetal, IL_Damsel's offer) in the Moonmoth fort and Imsin the Dreamer's smuggler
// and maiden's token (IL_Smuggler, IL_RescueKnight's follow-up IL_MaidenToken) in the Buckmoth
// fort. Ticket OT3-1056 (the full-game two-player gap "Imperial Legion: the escort rescues and
// orders"). Runs on _chain2p.mjs: after EVERY step it checks the other player's journal stage of
// every tracked quest and the items the step moved did not change.
// What it proves beyond the skeleton: A and B are out of step on purpose. A hands Radd the scrap
// metal and is paid 500 gold, +5 Legion reputation and Dandsa's job (needs IL_ScrapMetal 100) while
// B holds the order at 10 and no Dandsa job; B hands it in later and gets its own pay. The
// smuggler hand-in runs B FIRST (Imsin's pay line removes misc_dwrv_artifact_ILS from the hand-in
// player's pack alone). The maiden's token (IL_RescueKnight is a seam: Joncis's rescue is its own
// scenario) is taken by both and finished by A alone: B stays at 10.
// The ids, read from Morrowind.esm (pinned by server/test/s1410plan.test.ts):
//   Radd: "scrap metal" = 23499284311320161: IL_ScrapMetal 10; at the scrap metal 3147212018232354118
//         ("Do you have the scrap metal?", IL_ScrapMetal >= 10) offers 1 / 2; choice 1 =
//         30513273241457424703: IL_ScrapMetal 100, the scrap leaves the pack, 500 gold, ModPCFacRep 5.
//         "dandsa" = 142989632957814351 (IL_ScrapMetal >= 100): IL_Damsel 10.
//   Imsin: "drinar varyon" = 1276329144286092223: IL_Smuggler 10; 1445911535144414564 (holds
//         misc_dwrv_artifact_ILS) offers 1 / 2; choice 1 = 32226176311314830510: IL_Smuggler 100,
//         the artifact leaves the pack, ModPCFacRep 5. "maiden's token" = 1296039112203820838
//         (IL_RescueKnight >= 100): IL_MaidenToken 10; with the glove 158754466219649698 offers
//         1 / 2; choice 1 = 20849587027259109: IL_MaidenToken 100, the glove leaves the pack, 5 rep.
// SEAMS (logged): Legion rank 1 (Darius's join is s482's), the uniform, the scrap metal, the
// artifact, IL_RescueKnight 100, IL_MaidenToken 50 and the glove (Varona Nelas's blackmail, a
// Telvanni dungeon, is not played).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: both NPCs stand at their placed spots (the plan test pins
// them); the Legion uniform is all Radd and Imsin ask of a rank-1 member; the topics are taught with
// topic: when a ?start= character has not heard them.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, give:, quest:, topic:). Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP } from './_journey.mjs';
import { legionDress, repOf, runChain } from './_chain2p.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

const FACTION = 'imperial legion';
export const SPEC = {
  tag: 'lro', what: "the Legion's fort orders, out of step", marks: [1410, 1411],
  start: { cell: 'Moonmoth Legion Fort, Interior', npc: 'radd hard-heart' },
  places: {
    radd: { npc: 'radd hard-heart', cell: 'Moonmoth Legion Fort, Interior', x: -113, y: 694, z: -110 },
    imsin: { npc: 'imsin the dreamer', cell: 'Buckmoth Legion Fort, Interior', x: -506, y: 454, z: -495 },
  },
  quests: ['il_scrapmetal', 'il_damsel', 'il_smuggler', 'il_rescueknight', 'il_maidentoken'],
  joins: [{ faction: FACTION, seam: 1, why: "Darius's join is s482's" }],
  dress: legionDress,
};
const rep = { a: 0, b: 0 };
const snapRep = (ctx, { a, b }) => Promise.all([repOf(a, FACTION), repOf(b, FACTION)]).then(([x, y]) => { rep.a = x; rep.b = y; });
const repMoved = (who, by) => async (ctx, h) => {
  const c = h[who], o = h[who === 'a' ? 'b' : 'a'];
  const want = rep[who] + by;
  for (const until = Date.now() + STEP; Date.now() < until && (await repOf(c, FACTION)) !== want;) await ctx.sleep(1_000);
  assert.equal(await repOf(c, FACTION), want, `${who.toUpperCase()}'s Legion reputation after the hand-in`);
  assert.equal(await repOf(o, FACTION), rep[who === 'a' ? 'b' : 'a'], `${who.toUpperCase()}'s hand-in moved the other's Legion reputation`);
  rep[who] = want;
};

SPEC.steps = [
  { run: snapRep },
  // Radd: A takes and hands in the scrap metal and Dandsa's job; B holds the order at 10.
  { talk: 'radd hard-heart', topic: 'scrap metal', expectInfo: '23499284311320161', reaches: ['il_scrapmetal', 10] },
  { seam: 'item', id: 'ingred_scrap_metal_01', n: 1, who: 'a', why: 'the Ordinators hunt: the scrap metal is not found in the wild' },
  { talk: 'radd hard-heart', topic: 'scrap metal', expectInfo: '3147212018232354118', choices: [{ n: 1, expectInfo: '30513273241457424703' }], who: 'a',
    reaches: ['il_scrapmetal', 100], gets: [['gold_001', 500]], takes: [['ingred_scrap_metal_01', 1]], log: "A handed Radd the scrap metal; B's order stays at 10" },
  { run: repMoved('a', 5) },
  { talk: 'radd hard-heart', topic: 'dandsa', expectInfo: '142989632957814351', reaches: ['il_damsel', 10], who: 'a', log: "A has Dandsa's job, B does not" },
  { seam: 'item', id: 'ingred_scrap_metal_01', n: 1, who: 'b', why: 'the same scrap metal for B' },
  { talk: 'radd hard-heart', topic: 'scrap metal', expectInfo: '3147212018232354118', choices: [{ n: 1, expectInfo: '30513273241457424703' }], who: 'b',
    reaches: ['il_scrapmetal', 100], gets: [['gold_001', 500]], takes: [['ingred_scrap_metal_01', 1]] },
  { run: repMoved('b', 5) },
  { talk: 'radd hard-heart', topic: 'dandsa', expectInfo: '142989632957814351', reaches: ['il_damsel', 10], who: 'b', log: "B has its own Dandsa job after A's" },
  // Imsin: B hands in the smuggler first.
  { move: 'imsin' },
  { talk: 'imsin the dreamer', topic: 'drinar varyon', expectInfo: '1276329144286092223', reaches: ['il_smuggler', 10] },
  { run: snapRep },
  { seam: 'item', id: 'misc_dwrv_artifact_ils', n: 1, who: 'b', why: "the evidence in Drinar Varyon's home is not searched" },
  { talk: 'imsin the dreamer', topic: 'drinar varyon', expectInfo: '1445911535144414564', choices: [{ n: 1, expectInfo: '32226176311314830510' }], who: 'b',
    reaches: ['il_smuggler', 100], takes: [['misc_dwrv_artifact_ils', 1]], log: "B (not A) handed Imsin the smuggler's evidence" },
  { run: repMoved('b', 5) },
  { seam: 'item', id: 'misc_dwrv_artifact_ils', n: 1, who: 'a', why: 'the same evidence for A' },
  { talk: 'imsin the dreamer', topic: 'drinar varyon', expectInfo: '1445911535144414564', choices: [{ n: 1, expectInfo: '32226176311314830510' }], who: 'a',
    reaches: ['il_smuggler', 100], takes: [['misc_dwrv_artifact_ils', 1]] },
  { run: repMoved('a', 5) },
  // The maiden's token: both take it, A alone finishes.
  { seam: 'quest', quest: 'il_rescueknight', stage: 100, why: "Joncis Dalomax's rescue is not played here" },
  { talk: 'imsin the dreamer', topic: "maiden's token", expectInfo: '1296039112203820838', reaches: ['il_maidentoken', 10] },
  { seam: 'quest', quest: 'il_maidentoken', stage: 50, who: 'a', why: "Varona Nelas's blackmail (a Telvanni dungeon) is not played" },
  { seam: 'item', id: 'expensive_glove_left_ilmeni', n: 1, who: 'a', why: "the glove Varona gives" },
  { talk: 'imsin the dreamer', topic: "maiden's token", expectInfo: '158754466219649698', choices: [{ n: 1, expectInfo: '20849587027259109' }], who: 'a',
    reaches: ['il_maidentoken', 100], takes: [['expensive_glove_left_ilmeni', 1]], log: "A finished the maiden's token; B stays at 10" },
];
SPEC.pass = "A and B ran Radd's and Imsin's orders out of step (A ahead at Radd's, B first at Imsin's); each hand-in paid and moved its own player only, through the record and a relog";

export default (ctx) => runChain(ctx, SPEC);
