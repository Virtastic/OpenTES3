// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1430: THE MAGES GUILD'S ESCORTS FOR TWO PLAYERS: MG_EscortScholar1 (Skink-in-Trees'-Shade's Tenyeminwe, Sadrith
// Mora) and MG_EscortScholar2 (Ranis Athrys's Itermerel, Balmora to Pelagiad). OT3-1046 (the guild-line gaps left after
// s1120-s1124). Each is an ESCORT: the scholar follows the character who asked, so in one shared world an escort for
// A must not be a follower for B, and the hand-in's "->Disable" ('Tenyeminwe'->Disable, 'Itermerel'->Disable) is the
// character's own. Ids read from Morrowind.esm (server/test/guildline1046.test.ts):
//   ES1: Skink "tenyeminwe" 275056352678631704 (MG_Potion 100: seam): MG_EscortScholar1 10, Tenyeminwe enabled; he follows
//        (script tenyeminwefollow writes 70); Tenyeminwe "travel together" 1623231102222405384: 80 and two scrolls;
//        Skink 3537108143220331174: 100, Tenyeminwe disabled.
//   ES2: Ranis "itermerel's notes" 12070206672109722296 (MG_StopCompetition 100: seam): 10, Itermerel enabled; Itermerel
//        "travel together" (menu 3064612252858131527, choice 1 = 12984269792024714940): 50, AiFollowCell the Halfway Tavern;
//        itermerelscript 70 on arrival; "itermerel's notes" 281951452092615360: 80 + his notes; Ranis (menu
//        25219264602223818737, choice 1 = 205323496148075561): 100, Itermerel disabled.
// What it proves, per character (A plays the whole line while B stands by, a relog, then B plays it):
//   - every step's INFO is the one the plan names, and no journal of the other character moves (lib: _guildline.mjs);
//   - Tenyeminwe and Itermerel stand for the character who took the job and are NOT disabled for B by A's hand-in
//     (the disables are per character), and are gone for the character who handed in;
//   - the records and a relog keep each one's own stages.
// SEAMS (logged): the guild rank (faction:), MG_Potion and MG_StopCompetition (quest:), the trips (PositionCell), the
// escorts' arrival when the scripts do not write 70 themselves, Itermerel fetched to the tavern if he did not follow.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the follow packages hold through a script cell change; a follower fetched by
// PositionCell still answers "itermerel's notes".
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, quest:, mwscript:, snapto:). Unrun at commit time.
import playLine, { goTo, view, viewUntil } from './_guildline.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

/** The plan steps (server/tools/quest-plans.mjs on the retail masters; server/test/guildline1046.test.ts pins
 *  every npc, topic, choice and INFO id against them). act 'move' and 'script' are this scenario's additions. */
export const STEPS = [
  {"quest":"mg_escortscholar1","act":"talk","stage":10,"npc":"skinkintreesshade","cell":"sadrith mora, wolverine hall: mage's guild","pos":[11,900,80],"topic":"tenyeminwe","expectInfo":"275056352678631704","choices":[],"seams":[{"k":"journal","quest":"mg_potion","value":100}]},
  {"quest":"mg_escortscholar1","act":"script","stage":70,"script":"tenyeminwefollow","seams":[],"cell":"sadrith mora, dirty muriel's cornerclub","pos":[-257,-276,139],"expectScript":false},
  {"quest":"mg_escortscholar1","act":"talk","stage":80,"npc":"tenyeminwe","cell":"sadrith mora, dirty muriel's cornerclub","pos":[-257,-276,139],"topic":"travel together","expectInfo":"1623231102222405384","choices":[],"seams":[],"enableable":true,"escort":true},
  {"quest":"mg_escortscholar1","act":"talk","stage":100,"npc":"skinkintreesshade","cell":"sadrith mora, wolverine hall: mage's guild","pos":[11,900,80],"topic":"tenyeminwe","expectInfo":"3537108143220331174","choices":[],"seams":[]},
  {"quest":"mg_escortscholar2","act":"talk","stage":10,"npc":"ranis athrys","cell":"balmora, guild of mages","pos":[-565,-44,-246],"topic":"itermerel's notes","expectInfo":"12070206672109722296","choices":[],"seams":[{"k":"journal","quest":"mg_stopcompetition","value":100}]},
  {"quest":"mg_escortscholar2","act":"talk","stage":50,"npc":"itermerel","cell":"balmora, eight plates","pos":[350,-235,-246],"topic":"travel together","expectInfo":"3064612252858131527","choices":[{"n":1,"expectInfo":"12984269792024714940"}],"seams":[],"enableable":true,"escort":true},
  {"act":"move","quest":"mg_escortscholar2","cell":"pelagiad, halfway tavern","pos":[0,240,-250]},
  {"quest":"mg_escortscholar2","act":"script","stage":70,"script":"itermerelscript","seams":[],"cell":"pelagiad, halfway tavern","pos":[0,240,-250],"expectScript":false},
  {"quest":"mg_escortscholar2","act":"talk","stage":80,"npc":"itermerel","cell":"pelagiad, halfway tavern","pos":[0,240,-250],"topic":"itermerel's notes","expectInfo":"281951452092615360","choices":[],"seams":[],"enableable":true,"escort":true,"fetch":true},
  {"quest":"mg_escortscholar2","act":"talk","stage":100,"npc":"ranis athrys","cell":"balmora, guild of mages","pos":[-565,-44,-246],"topic":"itermerel's notes","expectInfo":"25219264602223818737","choices":[{"n":1,"expectInfo":"205323496148075561"}],"seams":[]},
];
export const CELLS = {
  "pelagiad, halfway tavern": {"name":"Pelagiad, Halfway Tavern","interior":true},
  "sadrith mora, wolverine hall: mage's guild": {"name":"Sadrith Mora, Wolverine Hall: Mage's Guild","interior":true,"via":"in_impsmall_loaddoor_01","viaPos":[452,56,192]},
  "sadrith mora, dirty muriel's cornerclub": {"name":"Sadrith Mora, Dirty Muriel's Cornerclub","interior":true,"via":"in_c_door_wood_square","viaPos":[-312,113,128]},
  "balmora, guild of mages": {"name":"Balmora, Guild of Mages","interior":true,"via":"in_hlaalu_loaddoor_01","viaPos":[-128,0,128]},
  "balmora, eight plates": {"name":"Balmora, Eight Plates","interior":true,"via":"rent_balmora_eight_door","viaPos":[961,1020,-256]},
};
export const WATCH = ["mg_escortscholar1","mg_potion","mg_escortscholar2","mg_stopcompetition"];

const is = (h, quest, stage) => h.step.quest === quest && h.step.stage === stage;
/** Not standing: disabled or absent from this character's world. */
async function goneFor(h, rec, why) {
  await h.ctx.sleep(8_000); // the cell's actors reach the probe first, else "absent" says nothing
  const v = await (async () => { for (const until = Date.now() + 25_000; Date.now() < until;) { const x = await view(h.c, rec); if (x !== 'standing') return x; await h.ctx.sleep(1_000); } return view(h.c, rec); })();
  if (v === 'standing') h.f.add(`${h.c.name}: ${rec} still stands after ${why}`);
  else h.ctx.log(`ok: ${rec} is ${v} for ${h.c.name} after ${why}`);
}
async function standsFor(h, rec, why) {
  const v = await viewUntil(h.ctx, h.c, rec, 'standing', 25_000);
  if (v !== 'standing') h.f.add(`${h.c.name}: ${rec} reads ${v}, not standing, ${why}`);
  else h.ctx.log(`ok: ${rec} stands for ${h.c.name} ${why}`);
}
async function before(h) {
  // B's Itermerel stands in Eight Plates although A's escort is over (his Disable was A's)
  if (h.who === 'b' && is(h, 'mg_escortscholar2', 50)) {
    await goTo(h.ctx, h.c, CELLS, h.step.cell, h.step.pos, Math.PI);
    await standsFor(h, 'itermerel', "in Eight Plates after A's hand-in disabled him for A");
  }
}
async function after(h) {
  if (h.step.act === 'script' && h.step.quest === 'mg_escortscholar1') await standsFor(h, 'tenyeminwe', 'when the job is taken (Skink enabled him for this character)');
  if (is(h, 'mg_escortscholar1', 100)) {
    await goTo(h.ctx, h.c, CELLS, 'sadrith mora, dirty muriel\'s cornerclub', [-257, -276, 139], h.who === 'a' ? 0 : Math.PI);
    await goneFor(h, 'tenyeminwe', "Skink's hand-in (Tenyeminwe->Disable)");
  }
  if (is(h, 'mg_escortscholar2', 100)) {
    // He was last seen in the Halfway Tavern: "absent" from Eight Plates would prove nothing.
    await goTo(h.ctx, h.c, CELLS, 'pelagiad, halfway tavern', [0, 240, -250], h.who === 'a' ? 0 : Math.PI);
    await goneFor(h, 'itermerel', "Ranis's hand-in (Itermerel->Disable)");
    await goTo(h.ctx, h.c, CELLS, 'balmora, guild of mages', [-565, -44, -246], h.who === 'a' ? 0 : Math.PI);
  }
}
export default (ctx) => playLine(ctx, {
  tag: 'es', what: "the Mages Guild's two escorts for two players", steps: STEPS, cells: CELLS, watch: WATCH, members: [{"id":"mages guild","rank":1}],
  before, after,
});
