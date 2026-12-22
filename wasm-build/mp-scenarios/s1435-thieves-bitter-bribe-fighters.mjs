// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1435: THE THIEVES' BITTER-CUP BRIBE REACHING THE FIGHTERS GUILD, FOR TWO PLAYERS: TG_BitterBribe (Stacey sends the thief to
// bribe Eydis Fire-Eye of the Fighters with the Bitter Cup) and FG_KillCronies (Persius Mercius pays out only when
// TG_BitterBribe >= 100 AND the cronies' Lorbumol Gro-Aglakh is dead). OT3-1046. One character's bribe is a fact in ITS journal
// and must neither move the other's journal nor pay the other's Persius. Ids (server/test/guildline1046.test.ts): Persius (Ald-ruhn
// Fighters hall) "eydis fire-eye" 120212398643415761 (FG_ElithpalSupply 100 and Fighters rank 8: seams): FG_KillCronies 10;
// "lorbumol gro-aglakh" 4880184866772598: 15; Stacey "bitter cup" 204069051240527734: TG_BitterBribe 10; the cup's script writes
// 25 and 30 (seams when it does not); Eydis (Balmora Fighters hall) 21232238463232921194, choice 1 = 30272251543206015838: 50 (the
// cup is an item seam); Stacey 81581064827739327: 100 and the grandmaster lockpick; Persius "lorbumol gro-aglakh" 419314420283384079
// (needs the bribe and a dead Lorbumol: the kill is a seam, hitn:): FG_KillCronies 100.
// ORDER: the bribe (50) comes before Persius's errand: from FG_KillCronies 10 on Eydis attacks a Fighters member on sight (her
// greeting 298158591472427873), and once TG_BitterBribe reads 100 Persius no longer gives the errand (936319538248841994).
// What it proves, per character: the INFOs are the plan's; the other's journals never move; the cup is given away (A holds none,
// B none before its own); the cronies' pay is answered for each only after ITS own bribe and ITS own Lorbumol kill (he stands
// for B, FINDING otherwise), and B's pay does not need A's; records and a relog.
// SEAMS: ranks (faction:), the supply quest (quest:), the cup (give:), the cup script's 25/30 when it does not write them, Lorbumol's
// death (hitn:), the trips. RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, quest:, give:, hitn:, mwscript:). Unrun at commit time.
import playLine, { goTo, view, viewUntil } from './_guildline.mjs';
import { countOf } from './_journey.mjs';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 90 * 60_000;

/** The plan steps (server/tools/quest-plans.mjs on the retail masters; server/test/guildline1046.test.ts pins
 *  every npc, topic, choice and INFO id against them). act 'move' and 'script' are this scenario's additions. */
export const STEPS = [
  {"quest":"tg_bitterbribe","act":"talk","stage":10,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"bitter cup","expectInfo":"204069051240527734","choices":[],"seams":[{"k":"faction","id":"thieves guild","rank":1}]},
  {"quest":"tg_bitterbribe","act":"script","stage":25,"script":"bittercup","seams":[],"cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"waitMs":15000},
  {"quest":"tg_bitterbribe","act":"script","stage":30,"script":"bittercup","seams":[],"cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"waitMs":15000},
  {"quest":"tg_bitterbribe","act":"talk","stage":50,"npc":"eydis fire-eye","cell":"balmora, guild of fighters","pos":[241,28,140],"topic":"bitter cup","expectInfo":"21232238463232921194","choices":[{"n":1,"expectInfo":"30272251543206015838"}],"seams":[{"k":"item","id":"artifact_bittercup_01","n":1}]},
  {"quest":"fg_killcronies","act":"talk","stage":10,"npc":"persius mercius","cell":"ald-ruhn, guild of fighters","pos":[1493,-322,-752],"topic":"eydis fire-eye","expectInfo":"120212398643415761","choices":[],"seams":[{"k":"journal","quest":"fg_elithpalsupply","value":100},{"k":"faction","id":"fighters guild","rank":8}]},
  {"quest":"fg_killcronies","act":"talk","stage":15,"npc":"persius mercius","cell":"ald-ruhn, guild of fighters","pos":[1493,-322,-752],"topic":"lorbumol gro-aglakh","expectInfo":"4880184866772598","choices":[],"seams":[]},
  {"quest":"tg_bitterbribe","act":"talk","stage":100,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"bitter cup","expectInfo":"81581064827739327","choices":[],"seams":[]},
  {"quest":"fg_killcronies","act":"talk","stage":100,"npc":"persius mercius","cell":"ald-ruhn, guild of fighters","pos":[1493,-322,-752],"topic":"lorbumol gro-aglakh","expectInfo":"419314420283384079","choices":[],"seams":[{"k":"journal","quest":"tg_bitterbribe","value":100},{"k":"dead","npc":"lorbumol gro-aglakh","cell":"vivec, guild of fighters","pos":[-147,-771,-501],"refKey":"c:215280:0"}]},
];
export const CELLS = {
  "ald-ruhn, guild of fighters": {"name":"Ald-ruhn, Guild of Fighters","interior":true,"via":"ex_redoran_hut_01_a","viaPos":[129,361,-69]},
  "vivec, simine fralinie: bookseller": {"name":"Vivec, Simine Fralinie: Bookseller","interior":true,"via":"in_velothismall_ndoor_01","viaPos":[768,-64,-256]},
  "balmora, guild of fighters": {"name":"Balmora, Guild of Fighters","interior":true,"via":"in_hlaalu_door","viaPos":[320,384,0]},
  "vivec, guild of fighters": {"name":"Vivec, Guild of Fighters","interior":true,"via":"in_velothismall_ndoor_01","viaPos":[-320,320,-256]},
};
export const WATCH = ["fg_killcronies","fg_elithpalsupply","tg_bitterbribe"];
export const KILLS = {"lorbumol gro-aglakh":"private"};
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
const CUP = 'artifact_bittercup_01';
async function before(h) {
  if (h.who === 'b' && is(h, 'tg_bitterbribe', 10) && (await countOf(h.c, CUP)) > 0) h.f.add("B holds the Bitter Cup before its own bribe (A's reached B)");
}
async function after(h) {
  if (is(h, 'tg_bitterbribe', 50) && (await countOf(h.c, CUP)) !== 0) h.f.add(`${h.c.name} still holds the Bitter Cup after Eydis took it`);
}
export default (ctx) => playLine(ctx, {
  tag: 'bb', what: "the Thieves' bitter-cup bribe and the Fighters' cronies for two players", steps: STEPS, cells: CELLS, watch: WATCH, members: [{"id":"thieves guild","rank":1},{"id":"fighters guild","rank":1}], kills: KILLS,
  before, after,
});
