// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1433: THE THIEVES' BAL MOLAGMER CHAIN, SECOND LINK, FOR TWO PLAYERS: TG_SS_Generosity2 (the forged land deed to Indrele
// Rathryon in Seyda Neen) and TG_SS_Enamor (Stacey's own local: enamorinchest). OT3-1046. TG_SS_Enamor's hand-in INFO is
// filtered on STACEY'S LOCAL variable enamorinchest = 1 (set by Stacey's script when the player puts the Enamor book
// and dagger in the chest): an NPC local is exactly the kind of state a shared world could leak to the other player.
// The line's seams set it with the mvar: hook on A's engine only; B's engine's Stacey must still read it 0. Ids
// (server/test/guildline1046.test.ts): Stacey "forged land deed" 3123625870320926210 (TG_SS_Yngling 100: seam): Generosity2 10;
// Indrele (Seyda Neen, 1107454491077912844) choices 3 = 321094461560110622, 2 = 1538590672597130268: 55 (the deed is an item seam,
// and the global TGGlove = 1 the INFO's filter reads); Stacey 111723425101266659: 100. Stacey "enamor" 17465238702697223042: Enamor 10
// + the book and dagger; Stacey 22344226852161226188 (enamorinchest 1: seam): 100.
// What it proves, per character: the INFOs are the plan's; the other's journals never move; after A's Enamor hand-in B's
// Stacey (B stands in her shop the whole time) reads enamorinchest 0 (a FINDING otherwise: the NPC local is shared);
// the Enamor book and dagger are in A's pack and not in B's before B's own line; records and a relog.
// SEAMS: rank, Yngling (quest:), the deed and TGGlove (give:, gvar:), enamorinchest (mvar:), the trip to Seyda Neen (Position).
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, faction:, quest:, give:, gvar:, mvar:, lscript:, mwscript:). Unrun at commit time.
import playLine, { goTo, view, viewUntil } from './_guildline.mjs';
import { countOf } from './_journey.mjs';
import { localsOf } from './_mwread.mjs';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

/** The plan steps (server/tools/quest-plans.mjs on the retail masters; server/test/guildline1046.test.ts pins
 *  every npc, topic, choice and INFO id against them). act 'move' and 'script' are this scenario's additions. */
export const STEPS = [
  {"quest":"tg_ss_generosity2","act":"talk","stage":10,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"forged land deed","expectInfo":"3123625870320926210","choices":[],"seams":[{"k":"journal","quest":"tg_ss_yngling","value":100},{"k":"faction","id":"thieves guild","rank":1}]},
  {"quest":"tg_ss_generosity2","act":"talk","stage":55,"npc":"indrele rathryon","cell":"-2,-9","pos":[-12181,-71530,98],"topic":"forged land deed","expectInfo":"1107454491077912844","choices":[{"n":3,"expectInfo":"321094461560110622"},{"n":2,"expectInfo":"1538590672597130268"}],"seams":[{"k":"item","id":"bk_indreledeed","n":1},{"k":"global","name":"tgglove","value":1}]},
  {"quest":"tg_ss_generosity2","act":"talk","stage":100,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"forged land deed","expectInfo":"111723425101266659","choices":[],"seams":[]},
  {"quest":"tg_ss_enamor","act":"talk","stage":10,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"enamor","expectInfo":"17465238702697223042","choices":[],"seams":[{"k":"journal","quest":"tg_ss_generosity2","value":100},{"k":"faction","id":"thieves guild","rank":1}]},
  {"quest":"tg_ss_enamor","act":"talk","stage":100,"npc":"stacey","cell":"vivec, simine fralinie: bookseller","pos":[6452,-894,-244],"topic":"enamor","expectInfo":"22344226852161226188","choices":[],"seams":[{"k":"local","npc":"stacey","name":"enamorinchest","value":1}]},
];
export const CELLS = {
  "vivec, simine fralinie: bookseller": {"name":"Vivec, Simine Fralinie: Bookseller","interior":true,"via":"in_velothismall_ndoor_01","viaPos":[768,-64,-256]},
  "-2,-9": {"name":"Seyda Neen","interior":false,"via":"chargen_ship_trapdoor","viaPos":[-8584,-73711,233]},
};
export const WATCH = ["tg_ss_generosity2","tg_ss_yngling","tg_ss_enamor"];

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
/** Stacey's local enamorinchest as another character's engine reads it (null: no ref there). */
async function enamorLocal(c) {
  const l = await localsOf(c, 'stacey', 15_000).catch(() => null);
  if (!l || l.present !== true) return null;
  const v = l.vars?.enamorinchest;
  return v === undefined ? 0 : Number(v);
}
async function before(h) {
  if (h.who === 'b' && is(h, 'tg_ss_enamor', 10)) {
    if ((await countOf(h.c, 'bk_enamor')) > 0) h.f.add("B holds bk_Enamor before its own Enamor errand (A's reached B)");
  }
}
async function after(h) {
  if (is(h, 'tg_ss_enamor', 100)) {
    // the other character stands in Stacey's shop (A played first; B stayed there; after the relog A is the one waiting there)
    const other = await (async () => { try { return String(await h.other.eval('window.omw.state.cell||""')).toLowerCase(); } catch { return ''; } })();
    if (other === 'vivec, simine fralinie: bookseller') {
      const v = await enamorLocal(h.other);
      if (v === null) h.ctx.log(`  (${h.other.name}'s engine has no Stacey ref to read enamorinchest from)`);
      else if (v === 1) h.f.add(`Stacey's local enamorinchest = 1 (set for ${h.c.name}) reads 1 on ${h.other.name}'s engine: an NPC local is shared`);
      else h.ctx.log(`ok: ${h.other.name}'s Stacey reads enamorinchest ${v} after ${h.c.name}'s Enamor`);
    } else h.ctx.log(`  (${h.other.name} is in "${other}", not Stacey's shop: enamorinchest not compared)`);
  }
}
export default (ctx) => playLine(ctx, {
  tag: 'de', what: "Stacey's forged deed and Enamor for two thieves", steps: STEPS, cells: CELLS, watch: WATCH, members: [{"id":"thieves guild","rank":1}],
  before, after,
});
