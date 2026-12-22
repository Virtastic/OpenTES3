// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1432: THE THIEVES' BAL MOLAGMER CHAIN, FIRST HALF, FOR TWO PLAYERS: TG_SS_Generosity1 (the Hlervu locket) and
// TG_SS_Yngling (the corrupt Yngling's ledger). OT3-1046. Stacey's errands move Bolvyn Venim's inventory (his
// AddItem of the amulet), give each character the Bal Molagmer gloves, and Yngling's needs the character to have KILLED
// Braynas Hlervu (Dead braynas hlervu >= 1): in one shared world one thief's kill ends the other's errand, or the
// reverse. Ids (server/test/guildline1046.test.ts):
//   Stacey "bal molagmer" 26301293161474010072: Generosity1 1 + the two gloves; "hlervu locket" 2436329922181731048: 10;
//   Bolvyn Venim (Venim Manor private quarters) "hlervu locket" 139475263152307134 (item: the amulet), choice 1 =
//   585286461490825644: 30; Braynas Hlervu (-1,6) 1719688832395121359, choices 3 = 2172211501467717141, 2 = 13343236191315282: 55;
//   Stacey 306103232232220533: 100. Then Stacey "corruption" 261112441171928989 (Dead braynas hlervu: seam, a kill): Yngling 10;
//   Yngling Half-troll 2136224039262255990, choice 2 = 127558548199509: 50; Stacey 1553515068270865908, choice 1 =
//   1230026433104975479: 100. "corruption" is answered first by 13253271791963615474 (the same 10) once Generosity1 is done.
// Stacey says 273043401663532546 ("You aren't wearing the gloves", no journal) while TGGlove is 0, and the glove's own script
// writes TGGlove every frame from OnPCEquip: the character WEARS the gloves from step 2 on (equip:).
// What it proves, per character: each INFO is the plan's, the other thief's journals never move; the gloves A got from
// Stacey are not in B's pack before B's own "bal molagmer"; A's kill of Braynas (a non-hostile NPC: the maintainer's rule
// is that such a kill is the killer's own fact, s1120/s1121) leaves her standing for B (a FINDING if B finds her dead),
// B kills her itself and then takes Yngling's errand; records and a relog.
// SEAMS (logged): the guild rank (faction:), the gloves put on (equip: grants a second pair), the amulet and the ledger (give:), Braynas's death (hitn:), the trips.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, give:, hitn:, mwscript:). Unrun at commit time.
import playLine, { goTo, view, viewUntil } from './_guildline.mjs';
import { countOf } from './_journey.mjs';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 90 * 60_000;

/** The plan steps (server/tools/quest-plans.mjs on the retail masters; server/test/guildline1046.test.ts pins
 *  every npc, topic, choice and INFO id against them). act 'move' and 'script' are this scenario's additions. */
export const STEPS = [
  {"quest":"tg_ss_generosity1","act":"talk","stage":1,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"bal molagmer","expectInfo":"26301293161474010072","choices":[],"seams":[],"mayAnswerFirst":["6792257962008624827"]},
  {"quest":"tg_ss_generosity1","act":"talk","stage":10,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"hlervu locket","expectInfo":"2436329922181731048","choices":[],"seams":[{"k":"faction","id":"thieves guild","rank":1}]},
  {"quest":"tg_ss_generosity1","act":"talk","stage":30,"npc":"bolvyn venim","cell":"ald-ruhn, venim manor private quarters","pos":[-990,-498,1],"topic":"hlervu locket","expectInfo":"139475263152307134","choices":[{"n":1,"expectInfo":"585286461490825644"}],"seams":[{"k":"item","id":"exquisite_amulet_hlervu1","n":1}]},
  {"quest":"tg_ss_generosity1","act":"talk","stage":55,"npc":"braynas hlervu","cell":"-1,6","pos":[-7301,53067,2379],"topic":"hlervu locket","expectInfo":"1719688832395121359","choices":[{"n":3,"expectInfo":"2172211501467717141"},{"n":2,"expectInfo":"13343236191315282"}],"seams":[{"k":"item","id":"exquisite_amulet_hlervu1","n":1}]},
  {"quest":"tg_ss_generosity1","act":"talk","stage":100,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"hlervu locket","expectInfo":"306103232232220533","choices":[],"seams":[]},
  {"quest":"tg_ss_yngling","act":"talk","stage":10,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"corruption","expectInfo":"261112441171928989","choices":[],"seams":[{"k":"dead","npc":"braynas hlervu","cell":"-1,6","pos":[-7301,53067,2379],"refKey":"c:40124:0"},{"k":"faction","id":"thieves guild","rank":1}],"mayAnswerFirst":["13253271791963615474"]},
  {"quest":"tg_ss_yngling","act":"talk","stage":50,"npc":"yngling half-troll","cell":"vivec, st. olms yngling manor","pos":[365,-301,-232],"topic":"corruption","expectInfo":"2136224039262255990","choices":[{"n":2,"expectInfo":"127558548199509"}],"seams":[{"k":"item","id":"bk_ynglingledger","n":1}]},
  {"quest":"tg_ss_yngling","act":"talk","stage":100,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"corruption","expectInfo":"1553515068270865908","choices":[{"n":1,"expectInfo":"1230026433104975479"}],"seams":[{"k":"item","id":"bk_ynglingledger","n":1}]},
];
export const CELLS = {
  "vivec, simine fralinie: bookseller": {"name":"Vivec, Simine Fralinie: Bookseller","interior":true,"via":"in_velothismall_ndoor_01","viaPos":[768,-64,-256]},
  "ald-ruhn, venim manor private quarters": {"name":"Ald-ruhn, Venim Manor Private Quarters","interior":true,"via":"in_r_s_door_01","viaPos":[448,-2304,128]},
  "-1,6": {"name":"-1,6","interior":false,"via":"ex_redoran_hut_01_a","viaPos":[-7570,52483,2424]},
  "vivec, st. olms yngling manor": {"name":"Vivec, St. Olms Yngling Manor","interior":true,"via":"in_velothismall_ndoor_01","viaPos":[320,-384,-512]},
};
export const WATCH = ["tg_ss_generosity1","tg_ss_yngling"];
export const KILLS = {"braynas hlervu":"private"};
const is = (h, quest, stage) => h.step.quest === quest && h.step.stage === stage;
/** Not standing: disabled or absent from this character's world. */
async function goneFor(h, rec, why) {
  const v = await (async () => { for (const until = Date.now() + 25_000; Date.now() < until;) { const x = await view(h.c, rec); if (x !== 'standing') return x; await h.ctx.sleep(1_000); } return view(h.c, rec); })();
  if (v === 'standing') h.f.add(`${h.c.name}: ${rec} still stands after ${why}`);
  else h.ctx.log(`ok: ${rec} is ${v} for ${h.c.name} after ${why}`);
}
async function standsFor(h, rec, why) {
  const v = await viewUntil(h.ctx, h.c, rec, 'standing', 25_000);
  if (v !== 'standing') h.f.add(`${h.c.name}: ${rec} reads ${v}, not standing, ${why}`);
  else h.ctx.log(`ok: ${rec} stands for ${h.c.name} ${why}`);
}
/** Stacey talks only to a thief who wears the gloves (gloveScript: OnPCEquip -> TGGlove). */
async function wearGloves(h) {
  for (const [g, slot] of [['common_glove_l_balmolagmer', 5], ['common_glove_r_balmolagmer', 6]]) {
    const worn = `(window.omw.state.equippedIds||"").toLowerCase().indexOf(${JSON.stringify(g)}) >= 0`;
    if (await h.c.eval(worn)) continue;
    await h.c.cmd(`equip:${g}:${slot}`);
    await h.c.waitFor(worn, 30_000, `${h.c.name} wears ${g}`);
  }
  await h.ctx.sleep(3_000); // the glove's script runs
}
async function before(h) {
  if (h.who === 'b' && is(h, 'tg_ss_generosity1', 1)) {
    for (const g of ['common_glove_l_balmolagmer', 'common_glove_r_balmolagmer']) if ((await countOf(h.c, g)) > 0) h.f.add(`B holds ${g} before its own "bal molagmer" (A's gloves reached B)`);
  }
  if (is(h, 'tg_ss_generosity1', 10) || is(h, 'tg_ss_generosity1', 100)) await wearGloves(h);
}
async function after(h) {
  if (is(h, 'tg_ss_generosity1', 1)) {
    for (const g of ['common_glove_l_balmolagmer', 'common_glove_r_balmolagmer']) if ((await countOf(h.c, g)) !== 1) h.f.add(`${h.c.name} holds ${await countOf(h.c, g)} ${g} after Stacey's line, not 1`);
    if (h.who === 'a') for (const g of ['common_glove_l_balmolagmer', 'common_glove_r_balmolagmer']) if ((await countOf(h.other, g)) > 0) h.f.add(`B holds ${g} after A's line`);
  }
}
export default (ctx) => playLine(ctx, {
  tag: 'bm', what: "Stacey's Hlervu locket and Yngling's ledger for two thieves", steps: STEPS, cells: CELLS, watch: WATCH, members: [{"id":"thieves guild","rank":1}], kills: KILLS,
  before, after,
});
