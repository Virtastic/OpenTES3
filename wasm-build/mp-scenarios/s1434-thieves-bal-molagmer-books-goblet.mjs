// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1434: THE THIEVES' BAL MOLAGMER CHAIN, LAST LINKS, FOR TWO PLAYERS: TG_SS_Plutocrats (the Brief History of the Empire
// books, given to Vala Catraso in the Ald-ruhn MAGES guild, a guild line reaching into another guild's hall) and
// TG_SS_ChurchPolice (Danso Indules and the Dwemer goblet, Vivec). OT3-1046. Vala is a Mages Guild steward the thieves
// bribe: her INFOs rewrite her disposition and take BOTH sets of books (the stolen ones, then Odral's originals), which
// must come out of the character who gave them. Ids (server/test/guildline1046.test.ts): Stacey "history books"
// 1626491201979523650 (TG_SS_GreedySlaver 100: seam): Plutocrats 10; Vala 251322602913615762, choice 2 = 2008153441680414409: 30
// (the four bk_BriefHistoryEmpire1-4 items, seams); Vala 226069333213615017, choices 1 = 2181631253136617506, 10 =
// 23345157991826127550: 50 (the four _oh books); Stacey 1060016751210971810: 100. Stacey "dwemer goblet" 23560146351223629101:
// ChurchPolice 10; Danso Indules (Vivec Temple plaza, 4,-13) 6289156743095632520, choices 3 = 220406661291426414, 2 =
// 1277013791444324431: 50, takes the goblet (an item seam); Stacey 12110311893013414604: 100. Danso's other answer (choice 1,
// 1978688501139224731: 60) is NOT played: at 60 Stacey only ever says 1714528609101821248 and the errand never ends.
// What it proves, per character: every INFO is the plan's; the other's journals never move; after Vala's takes the other
// thief's pack keeps its own books (the removal is the giver's); records and a relog.
// SEAMS: rank, GreedySlaver (quest:), the books and the goblet (give:, AddItem), the trips (PositionCell, Position).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, quest:, give:, mwscript:). Unrun at commit time.
import playLine, { applySeam, goTo, view, viewUntil } from './_guildline.mjs';
import { countOf } from './_journey.mjs';
import { converse, reaches } from './_trib.mjs';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 90 * 60_000;

/** The plan steps (server/tools/quest-plans.mjs on the retail masters; server/test/guildline1046.test.ts pins
 *  every npc, topic, choice and INFO id against them). act 'move' and 'script' are this scenario's additions. */
export const STEPS = [
  {"quest":"tg_ss_plutocrats","act":"talk","stage":10,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"history books","expectInfo":"1626491201979523650","choices":[],"seams":[{"k":"journal","quest":"tg_ss_greedyslaver","value":100},{"k":"faction","id":"thieves guild","rank":1}]},
  {"quest":"tg_ss_plutocrats","act":"talk","stage":30,"npc":"vala catraso","cell":"ald-ruhn, guild of mages","pos":[1673,1053,-632],"topic":"history books","expectInfo":"251322602913615762","choices":[{"n":2,"expectInfo":"2008153441680414409"}],"seams":[{"k":"item","id":"bk_briefhistoryempire1","n":1},{"k":"item","id":"bk_briefhistoryempire2","n":1},{"k":"item","id":"bk_briefhistoryempire3","n":1},{"k":"item","id":"bk_briefhistoryempire4","n":1}],"enableable":true},
  {"quest":"tg_ss_plutocrats","act":"talk","stage":50,"npc":"vala catraso","cell":"ald-ruhn, guild of mages","pos":[1673,1053,-632],"topic":"history books","expectInfo":"226069333213615017","choices":[{"n":1,"expectInfo":"2181631253136617506"},{"n":10,"expectInfo":"23345157991826127550"}],"seams":[{"k":"item","id":"bk_briefhistoryempire1_oh","n":1},{"k":"item","id":"bk_briefhistoryempire2_oh","n":1},{"k":"item","id":"bk_briefhistoryempire3_oh","n":1},{"k":"item","id":"bk_briefhistoryempire4_oh","n":1}],"enableable":true},
  {"quest":"tg_ss_plutocrats","act":"talk","stage":100,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"history books","expectInfo":"1060016751210971810","choices":[],"seams":[]},
  {"quest":"tg_ss_churchpolice","act":"talk","stage":10,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"dwemer goblet","expectInfo":"23560146351223629101","choices":[],"seams":[{"k":"journal","quest":"tg_ss_plutocrats","value":100},{"k":"faction","id":"thieves guild","rank":1}]},
  {"quest":"tg_ss_churchpolice","act":"talk","stage":100,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"dwemer goblet","expectInfo":"12110311893013414604","choices":[],"seams":[]},
];
export const CELLS = {
  "vivec, simine fralinie: bookseller": {"name":"Vivec, Simine Fralinie: Bookseller","interior":true,"via":"in_velothismall_ndoor_01","viaPos":[768,-64,-256]},
  "ald-ruhn, guild of mages": {"name":"Ald-ruhn, Guild of Mages","interior":true,"via":"in_redoran_hut_door_01","viaPos":[-514,-175,16]},
  "4,-13": {"name":"Vivec, Temple","interior":false,"via":"ex_velothi_loaddoor_01","viaPos":[33874,-102991,669]},
};
export const WATCH = ["tg_ss_plutocrats","tg_ss_greedyslaver","tg_ss_churchpolice"];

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
const OH = ['bk_briefhistoryempire1_oh', 'bk_briefhistoryempire2_oh', 'bk_briefhistoryempire3_oh', 'bk_briefhistoryempire4_oh'];
const GOBLET = 'misc_dwrv_goblet10_tgcp';
/** ChurchPolice 50, by hand: the plan's own Danso step takes the answer that ends the errand at 60. */
async function giveGoblet(h) {
  const side = h.who === 'a' ? 0 : Math.PI, step = { quest: 'tg_ss_churchpolice', stage: 50, npc: 'danso indules' };
  await applySeam(h.ctx, h.c, { cells: CELLS, steps: STEPS }, { k: 'item', id: GOBLET, n: 1 }, step, h);
  await goTo(h.ctx, h.c, CELLS, '4,-13', [32874, -99485, 1091], side);
  await converse(h.ctx, h.c, 'danso indules', [
    { topic: 'dwemer goblet', expectInfo: '6289156743095632520' },
    { choice: 3, expectInfo: '220406661291426414' },
    { choice: 2, expectInfo: '1277013791444324431' },
  ], { side });
  await reaches(h.c, 'tg_ss_churchpolice', 50, "Danso's answer 2");
  await h.ctx.sleep(1_500);
  if ((await countOf(h.c, GOBLET)) !== 0) h.f.add(`${h.c.name} still holds the goblet after Danso took it`);
}
async function before(h) {
  if (h.who === 'b' && is(h, 'tg_ss_plutocrats', 30)) {
    for (const r of OH) if ((await countOf(h.c, r)) > 0) h.f.add(`B holds ${r} before its own Vala errand (A's reached B)`);
  }
  if (is(h, 'tg_ss_churchpolice', 100)) await giveGoblet(h);
}
async function after(h) {
  if (is(h, 'tg_ss_plutocrats', 50)) {
    for (const r of OH) if ((await countOf(h.c, r)) !== 0) h.f.add(`${h.c.name} still holds ${r} after Vala took them`);
  }
}
export default (ctx) => playLine(ctx, {
  tag: 'pc', what: "Stacey's history books and Dwemer goblet for two thieves", steps: STEPS, cells: CELLS, watch: WATCH, members: [{"id":"thieves guild","rank":1}],
  before, after,
});
