// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1754: THE FIGHTERS GUILD'S TWO ESCORTS FOR TWO PLAYERS: FG_Telasero (Hrundi: Sondaale of Shimmerene out of Telasero)
// and FG_Vas (Persius Mercius: Ulyne Henim against Daris Adram in the tower of Vas). OT3-1906 (docs/quest-audit/
// guilds.md): the Fighters' middle had no scenario with a follower. Both followers are shown by the job, follow the one
// who asked, and write a stage from their own script on that player's client (sondaaleFollow 70 once the two are out of
// the stronghold; ulyneFollow 70 once Daris Adram is dead for that player). Each player must get a follower of their own,
// and one player's escort must neither use up nor move the other's. The skeleton is _guildline.mjs.
// Ids: server/test/scenarios1906.test.ts pins every speaker, topic, INFO and choice against the retail masters.
// What it proves, per character: every INFO is the plan's; the other's journals never move; B's follower stands at her
// place after A's escort is over; Ulyne is gone for the one who handed in; the records and a relog keep each one's stages.
// SEAMS (logged): rank (faction:), the trips (PositionCell: the walk out of the stronghold is not played, so a follower
// left behind is fetched), Daris Adram's death by hitn: (a hostile: a shared body for B, waited out), toughen. A
// follower's script that does not write its stage by itself is logged as a seam, not a finding, for the same reason.
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1. Unrun at commit time.
import playLine, { clearOf, goTo, view, viewUntil } from './_guildline.mjs';
import { toughen } from './_journey.mjs';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 90 * 60_000;

/** The plan steps (server/tools/quest-plans.mjs on the retail masters). act 'move' and 'script', and the place of
 *  FG_Telasero 75 (she speaks wherever the escort ended), are this scenario's. */
export const STEPS = [
  {"quest":"fg_telasero","act":"talk","stage":10,"npc":"hrundi","cell":"sadrith mora, wolverine hall: fighter's guild","pos":[55,61,10],"topic":"sondaale of shimmerene","expectInfo":"130541660653534768","choices":[],"seams":[]},
  {"quest":"fg_telasero","act":"talk","stage":30,"npc":"sondaale of shimmerene","cell":"telasero, lower level","pos":[7831,7545,-824],"topic":null,"expectInfo":"1010169941828641","choices":[],"seams":[],"enableable":true,"escort":true},
  {"quest":"fg_telasero","act":"talk","stage":50,"npc":"sondaale of shimmerene","cell":"telasero, lower level","pos":[7831,7545,-824],"topic":"travel together","expectInfo":"9087203292266728231","choices":[{"n":1,"expectInfo":"9473587057001458"}],"seams":[],"enableable":true,"escort":true},
  {"act":"move","quest":"fg_telasero","cell":"sadrith mora, wolverine hall: fighter's guild","pos":[55,61,10]},
  {"quest":"fg_telasero","act":"script","stage":70,"script":"sondaalefollow","seams":[],"expectScript":false},
  {"quest":"fg_telasero","act":"talk","stage":75,"npc":"sondaale of shimmerene","cell":"sadrith mora, wolverine hall: fighter's guild","pos":[55,61,10],"topic":null,"expectInfo":"9287280852144018976","choices":[],"seams":[],"enableable":true,"escort":true,"fetch":true},
  {"quest":"fg_telasero","act":"talk","stage":100,"npc":"hrundi","cell":"sadrith mora, wolverine hall: fighter's guild","pos":[55,61,10],"topic":"sondaale of shimmerene","expectInfo":"19680231976348865","choices":[],"seams":[]},
  {"quest":"fg_vas","act":"talk","stage":10,"npc":"persius mercius","cell":"ald-ruhn, guild of fighters","pos":[1493,-322,-752],"topic":"vas","expectInfo":"4945190022030522086","choices":[],"seams":[{"k":"faction","id":"fighters guild","rank":1}]},
  {"quest":"fg_vas","act":"talk","stage":50,"npc":"ulyne henim","cell":"0,22","pos":[7718,186504,590],"topic":"fight together","expectInfo":"20346204972850912813","choices":[],"seams":[],"enableable":true,"escort":true},
  {"quest":"fg_vas","act":"script","stage":70,"script":"ulynefollow","cell":"vas, tower","pos":[5075,4137,13468],"seams":[{"k":"dead","npc":"daris adram","cell":"vas, tower","pos":[5075,4137,13468]}],"expectScript":false},
  {"quest":"fg_vas","act":"talk","stage":80,"npc":"ulyne henim","cell":"0,22","pos":[7718,186504,590],"topic":null,"expectInfo":"1017267082363630895","choices":[],"seams":[],"enableable":true,"escort":true,"forced":true,"fetch":true},
  {"quest":"fg_vas","act":"talk","stage":100,"npc":"persius mercius","cell":"ald-ruhn, guild of fighters","pos":[1493,-322,-752],"topic":"vas","expectInfo":"90823152810811864","choices":[],"seams":[]},
];
export const CELLS = {
  "sadrith mora, wolverine hall: fighter's guild": {"name":"Sadrith Mora, Wolverine Hall: Fighter's Guild","interior":true,"via":"in_impsmall_loaddoor_01","viaPos":[672,-416,128]},
  "telasero, lower level": {"name":"Telasero, Lower Level","interior":true,"via":"in_strong_vaultdoor00","viaPos":[6719,8064,-832]},
  "ald-ruhn, guild of fighters": {"name":"Ald-ruhn, Guild of Fighters","interior":true,"via":"ex_redoran_hut_01_a","viaPos":[129,361,-69]},
  "0,22": {"name":"Vas","interior":false,"via":"ex_velothi_loaddoor_01","viaPos":[7874,186718,669]},
  "vas, tower": {"name":"Vas, Tower","interior":true,"via":"in_velothismall_ndoor_01","viaPos":[2880,2947,12928]},
};
export const WATCH = ['fg_telasero', 'fg_vas'];
export const KILLS = { 'daris adram': 'shared' };
const is = (h, quest, stage) => h.step.quest === quest && h.step.stage === stage;
async function standsFor(h, rec, why) {
  const v = await viewUntil(h.ctx, h.c, rec, 'standing', 25_000);
  if (v !== 'standing') h.f.add(`${h.c.name}: ${rec} reads ${v}, not standing, ${why}`);
  else h.ctx.log(`ok: ${rec} stands for ${h.c.name} ${why}`);
}
async function goneFor(h, rec, why) {
  let v = await view(h.c, rec);
  for (const until = Date.now() + 25_000; Date.now() < until && v === 'standing';) { await h.ctx.sleep(1_000); v = await view(h.c, rec); }
  if (v === 'standing') h.f.add(`${h.c.name}: ${rec} still stands after ${why}`);
  else h.ctx.log(`ok: ${rec} is ${v} for ${h.c.name} after ${why}`);
}
const at = (stage, quest) => STEPS.find((s) => s.quest === quest && s.stage === stage);
async function before(h) {
  if (is(h, 'fg_telasero', 30) || is(h, 'fg_vas', 50)) {
    await goTo(h.ctx, h.c, CELLS, h.step.cell, h.step.pos, h.who === 'a' ? 0 : Math.PI);
    // The two rats 310 units from Sondaale (Fight 85): a follower drawn into a fight is in Combat, not in Follow, when
    // the character leaves, and her script then writes nothing (OT3-910).
    if (is(h, 'fg_telasero', 30)) await clearOf(h.ctx, h.c, 'rat_cave_fgt');
    await standsFor(h, h.step.npc, h.who === 'a' ? 'once the job is taken' : "at her own place after A's escort was over");
  }
}
async function after(h) {
  if (is(h, 'fg_vas', 100)) {
    const s = at(50, 'fg_vas');
    await goTo(h.ctx, h.c, CELLS, s.cell, s.pos, h.who === 'a' ? 0 : Math.PI);
    await goneFor(h, 'ulyne henim', "Persius's hand-in (Ulyne Henim->Disable)");
  }
}
export default (ctx) => playLine(ctx, {
  tag: 'fe', what: "the Fighters Guild's two escorts for two players", steps: STEPS, cells: CELLS, watch: WATCH, members: [{ id: 'fighters guild', rank: 3 }], kills: KILLS,
  before, after, prepare: (ctx, c) => toughen(ctx, c, 3), // rats and Dreamers around Sondaale in Telasero
});
