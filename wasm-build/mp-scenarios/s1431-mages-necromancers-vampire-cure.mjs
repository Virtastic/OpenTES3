// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1431: THE MAGES GUILD'S NECROMANCER CONTRACTS AND THE VAMPIRE CURE FOR TWO PLAYERS: MG_KillNecro1 (Telura Ulver in
// Shal, for Skink-in-Trees'-Shade), MG_KillNecro2 (Tashpi Ashibael in Maar Gan, for Ranis Athrys) and MG_VampireCure
// (Galur Rithari's papers, Skink). OT3-1046. The kills are the quests' proof: each character's own GetDeadCount
// (Telura's INFO needs Dead telura ulver >= 1), and the hand-ins' "->Disable" lines are per character. Telura is a
// hostile quest victim: her death is a SHARED reset death for B (OT3-270, OT3-933: forgotten after 2 game hours), so B's
// kill waits for the reset exactly as s710's pair run does; Tashpi's end (Ranis disables him) is A's own.
// Ids (server/test/guildline1046.test.ts): Skink "necromancy" 6333276543878090 (MG_WiseWoman 100 and a rank: seams): 10;
// Skink 173721191397023906 (Dead telura ulver): 100; Ranis "necromancy" 2207819035236046612 (MG_EscortScholar2 100: seam):
// 10; Tashpi "plan" 12418299592592317393: 50; Ranis (menu 22613110382082613249, choice 1 = 19887164801415920631): 100, two
// scrolls each, Tashpi disabled; Skink "galur rithari's papers" 30258310671584713696 (MG_SoulGem2 100: seam): 10, then
// 1033029041915110883 (the papers in the pack: seam) menu and choice 1 = 659726566320879542: 100, the unique amulet.
// What it proves, per character: the INFOs are the plan's; the other's journals never move; B's pack holds no amulet
// before B's own hand-in; Tashpi stands for B though A's hand-in disabled him for A, and is gone for each after its own;
// Telura's death is waited out for B (a FINDING if she is not back after the reset); records and a relog.
// SEAMS (logged): ranks (faction:), earlier quests (quest:), the papers (give:), the trips (PositionCell), both kills by
// hitn: through the holder, toughen. RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, quest:, give:, hitn:, mwscript:).
// Unrun at commit time.
import playLine, { goTo, view, viewUntil } from './_guildline.mjs';
import { countOf } from './_journey.mjs';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 90 * 60_000;

/** The plan steps (server/tools/quest-plans.mjs on the retail masters; server/test/guildline1046.test.ts pins
 *  every npc, topic, choice and INFO id against them). act 'move' and 'script' are this scenario's additions. */
export const STEPS = [
  {"quest":"mg_killnecro1","act":"talk","stage":10,"npc":"skinkintreesshade","cell":"sadrith mora, wolverine hall: mage's guild","pos":[11,900,80],"topic":"necromancy","expectInfo":"6333276543878090","choices":[],"seams":[{"k":"journal","quest":"mg_wisewoman","value":100},{"k":"faction","id":"mages guild","rank":1}]},
  {"quest":"mg_killnecro1","act":"talk","stage":100,"npc":"skinkintreesshade","cell":"sadrith mora, wolverine hall: mage's guild","pos":[11,900,80],"topic":"necromancy","expectInfo":"173721191397023906","choices":[],"seams":[{"k":"dead","npc":"telura ulver","cell":"shal","pos":[1937,1325,-534],"refKey":"c:292285:0"}]},
  {"quest":"mg_killnecro2","act":"talk","stage":10,"npc":"ranis athrys","cell":"balmora, guild of mages","pos":[-565,-44,-246],"topic":"necromancy","expectInfo":"2207819035236046612","choices":[],"seams":[{"k":"journal","quest":"mg_escortscholar2","value":100}]},
  {"quest":"mg_killnecro2","act":"talk","stage":50,"npc":"tashpi ashibael","cell":"maar gan, tashpi ashibael's hut","pos":[13,290,-114],"topic":"plan","expectInfo":"12418299592592317393","choices":[],"seams":[]},
  {"quest":"mg_killnecro2","act":"talk","stage":100,"npc":"ranis athrys","cell":"balmora, guild of mages","pos":[-565,-44,-246],"topic":"necromancy","expectInfo":"22613110382082613249","choices":[{"n":1,"expectInfo":"19887164801415920631"}],"seams":[]},
  {"quest":"mg_vampirecure","act":"talk","stage":10,"npc":"skinkintreesshade","cell":"sadrith mora, wolverine hall: mage's guild","pos":[11,900,80],"topic":"galur rithari's papers","expectInfo":"30258310671584713696","choices":[],"seams":[{"k":"journal","quest":"mg_soulgem2","value":100}]},
  {"quest":"mg_vampirecure","act":"talk","stage":100,"npc":"skinkintreesshade","cell":"sadrith mora, wolverine hall: mage's guild","pos":[11,900,80],"topic":"galur rithari's papers","expectInfo":"1033029041915110883","choices":[{"n":1,"expectInfo":"659726566320879542"}],"seams":[{"k":"item","id":"bk_galur_rithari's_papers","n":1}]},
];
export const CELLS = {
  "sadrith mora, wolverine hall: mage's guild": {"name":"Sadrith Mora, Wolverine Hall: Mage's Guild","interior":true,"via":"in_impsmall_loaddoor_01","viaPos":[452,56,192]},
  "shal": {"name":"Shal","interior":true,"via":"ex_cave_door_01","viaPos":[-1715,-179,325]},
  "balmora, guild of mages": {"name":"Balmora, Guild of Mages","interior":true,"via":"in_hlaalu_loaddoor_01","viaPos":[-128,0,128]},
  "maar gan, tashpi ashibael's hut": {"name":"Maar Gan, Tashpi Ashibael's Hut","interior":true,"via":"in_redoran_hut_door_01","viaPos":[0,-384,0]},
};
export const WATCH = ["mg_killnecro1","mg_wisewoman","mg_killnecro2","mg_escortscholar2","mg_vampirecure","mg_soulgem2"];
export const KILLS = {"telura ulver":"shared"};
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
const AMULET = 'amulet_skink_unique';
async function before(h) {
  if (h.who === 'b' && is(h, 'mg_killnecro2', 50)) {
    await goTo(h.ctx, h.c, CELLS, h.step.cell, h.step.pos, Math.PI);
    await standsFor(h, 'tashpi ashibael', "in his hut after A's hand-in disabled him for A");
  }
  if (h.who === 'b' && is(h, 'mg_vampirecure', 100) && h.step.topic) {
    if ((await countOf(h.c, AMULET)) > 0) h.f.add("B holds the unique amulet before its own hand-in (A's reward reached B)");
  }
}
async function after(h) {
  if (is(h, 'mg_killnecro2', 100)) {
    await goTo(h.ctx, h.c, CELLS, 'maar gan, tashpi ashibael\'s hut', [13, 290, -114], h.who === 'a' ? 0 : Math.PI);
    await goneFor(h, 'tashpi ashibael', "Ranis's hand-in (Tashpi Ashibael->Disable)");
  }
  if (is(h, 'mg_vampirecure', 100) && h.step.choices?.length) {
    if ((await countOf(h.c, AMULET)) !== 1) h.f.add(`${h.c.name} holds ${await countOf(h.c, AMULET)} unique amulets after the cure, not 1`);
    if ((await countOf(h.other, AMULET)) !== (h.who === 'a' ? 0 : 1)) h.f.add(`the other character holds ${await countOf(h.other, AMULET)} amulets after ${h.c.name}'s cure`);
  }
}
export default (ctx) => playLine(ctx, {
  tag: 'nc', what: "the Mages Guild's necromancer contracts and the vampire cure for two players", steps: STEPS, cells: CELLS, watch: WATCH, members: [{"id":"mages guild","rank":1}], kills: KILLS,
  before, after,
});
