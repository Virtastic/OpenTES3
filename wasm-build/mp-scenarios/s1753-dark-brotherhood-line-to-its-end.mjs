// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1753: THE MORAG TONG'S DARK BROTHERHOOD LINE TO ITS END, FOR TWO PLAYERS: MT_DB_Contact, MT_S_Fleetness, MT_DB_Darys,
// MT_DB_Carecalmo, MT_S_Sublime, MT_DB_Assernerairan and MT_DB_AldSotha, the seven quests that have to follow one
// another. OT3-1906 (docs/quest-audit/guilds.md): the line had no scenario past the guild's first writ; s1162 and s1163
// play writs, s494 the Grandmaster's end. The skeleton is _guildline.mjs: the generated plan's steps by real dialogue.
// The three kills are of hostile leaders (Carecalmo, Durus Marius, Severa Magia, AI Fight 90): a shared fight, whose
// body stands again for the other player after 2 game hours; Eno pays on each character's own count of the dead.
// Ids: server/test/scenarios1906.test.ts pins every speaker, topic, INFO and choice against the retail masters. One step
// is not the plan's: MT_DB_Carecalmo is played by the kill (Eno's INFO 33926928773419321, Dead carecalmo >= 1), because the
// plan's talk with him (stage 50) cannot be reached: he attacks on sight (OT3-1929).
// What it proves, per character: every INFO is the plan's; the other's journals never move; Movis Darys hands the belt
// to each of them; each gets one of Eno's daggers; the records and a relog keep each one's stages.
// SEAMS (logged): rank (faction:), the two Sanguine items handed in (give:), the persuasions (ModDisposition), the trips
// (PositionCell), the kills by hitn: through the holder, toughen.
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1. Unrun at commit time.
import playLine, { viewUntil } from './_guildline.mjs';
import { countOf } from './_journey.mjs';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 150 * 60_000; // B waits out three shared bodies

/** The plan steps (server/tools/quest-plans.mjs on the retail masters), except MT_DB_Carecalmo 100, see above. */
export const STEPS = [
  {"quest":"mt_db_contact","act":"talk","stage":10,"npc":"eno hlaalu","cell":"vivec, arena hidden area","pos":[685,299,25],"topic":"dark brotherhood","expectInfo":"2175921259213211577","choices":[],"seams":[{"k":"faction","id":"morag tong","rank":3}]},
  {"quest":"mt_db_contact","act":"talk","stage":50,"npc":"miun_gei","cell":"vivec, miun-gei: enchanter","pos":[50,-229,-104],"topic":"dark brotherhood","expectInfo":"72392188172573143","choices":[],"seams":[{"k":"disposition","npc":"miun_gei","value":70}]},
  {"quest":"mt_db_contact","act":"talk","stage":70,"npc":"tsrazami","cell":"vivec, foreign quarter plaza","pos":[-144,293,266],"topic":"dark brotherhood","expectInfo":"89002161171687025","choices":[{"n":2,"expectInfo":"238622910963088348"}],"seams":[{"k":"disposition","npc":"tsrazami","value":90}]},
  {"quest":"mt_db_contact","act":"talk","stage":100,"npc":"eno hlaalu","cell":"vivec, arena hidden area","pos":[685,299,25],"topic":"dark brotherhood","expectInfo":"100473047913081416","choices":[],"seams":[]},
  {"quest":"mt_s_fleetness","act":"talk","stage":10,"npc":"eno hlaalu","cell":"vivec, arena hidden area","pos":[685,299,25],"topic":"sanguine fleetness","expectInfo":"262208946300554584","choices":[],"seams":[{"k":"journal","quest":"mt_db_contact","value":100},{"k":"faction","id":"morag tong","rank":1}]},
  {"quest":"mt_s_fleetness","act":"talk","stage":100,"npc":"eno hlaalu","cell":"vivec, arena hidden area","pos":[685,299,25],"topic":"sanguine fleetness","expectInfo":"10531282653014606","choices":[{"n":1,"expectInfo":"290953272132517159"}],"seams":[{"k":"item","id":"sanguinebeltfleetness","n":1}]},
  {"quest":"mt_db_darys","act":"talk","stage":10,"npc":"eno hlaalu","cell":"vivec, arena hidden area","pos":[685,299,25],"topic":"movis darys","expectInfo":"1552421146617024192","choices":[],"seams":[{"k":"journal","quest":"mt_s_fleetness","value":100}]},
  {"quest":"mt_db_darys","act":"talk","stage":50,"npc":"movis darys","cell":"ald-ruhn, guild of mages","pos":[1506,684,-640],"topic":"join the morag tong","expectInfo":"275917676943623769","choices":[{"n":1,"expectInfo":"1672228472121934760"}],"seams":[],"enableable":true},
  {"quest":"mt_db_darys","act":"talk","stage":100,"npc":"eno hlaalu","cell":"vivec, arena hidden area","pos":[685,299,25],"topic":"movis darys","expectInfo":"63262514227233924","choices":[],"seams":[]},
  {"quest":"mt_db_carecalmo","act":"talk","stage":10,"npc":"eno hlaalu","cell":"vivec, arena hidden area","pos":[685,299,25],"topic":"ultimatum","expectInfo":"1893215430663610941","choices":[],"seams":[{"k":"journal","quest":"mt_db_darys","value":100}]},
  {"quest":"mt_db_carecalmo","act":"talk","stage":100,"npc":"eno hlaalu","cell":"vivec, arena hidden area","pos":[685,299,25],"topic":"ultimatum","expectInfo":"33926928773419321","choices":[],"seams":[{"k":"dead","npc":"carecalmo","cell":"ashalmimilkala, shrine","pos":[2544,626,-1152]}]},
  {"quest":"mt_s_sublime","act":"talk","stage":10,"npc":"eno hlaalu","cell":"vivec, arena hidden area","pos":[685,299,25],"topic":"sanguine sublime wisdom","expectInfo":"25637956482522538","choices":[],"seams":[{"k":"journal","quest":"mt_s_fleetness","value":100},{"k":"journal","quest":"mt_db_carecalmo","value":100}]},
  {"quest":"mt_s_sublime","act":"talk","stage":100,"npc":"eno hlaalu","cell":"vivec, arena hidden area","pos":[685,299,25],"topic":"sanguine sublime wisdom","expectInfo":"2977472682592913993","choices":[{"n":1,"expectInfo":"25647174842010328702"}],"seams":[{"k":"item","id":"sanguineringsublimew","n":1},{"k":"faction","id":"morag tong","rank":1}]},
  {"quest":"mt_db_assernerairan","act":"talk","stage":10,"npc":"eno hlaalu","cell":"vivec, arena hidden area","pos":[685,299,25],"topic":"assernerairan","expectInfo":"22997706194302552","choices":[],"seams":[{"k":"journal","quest":"mt_s_sublime","value":100}]},
  {"quest":"mt_db_assernerairan","act":"talk","stage":100,"npc":"eno hlaalu","cell":"vivec, arena hidden area","pos":[685,299,25],"topic":"assernerairan","expectInfo":"29393297547330578","choices":[],"seams":[{"k":"dead","npc":"durus marius","cell":"assernerairan, shrine","pos":[-1037,877,-495],"refKey":"c:136512:0"}]},
  {"quest":"mt_db_aldsotha","act":"talk","stage":10,"npc":"eno hlaalu","cell":"vivec, arena hidden area","pos":[685,299,25],"topic":"ald sotha","expectInfo":"138341861636321048","choices":[],"seams":[{"k":"journal","quest":"mt_db_assernerairan","value":100}]},
  {"quest":"mt_db_aldsotha","act":"talk","stage":100,"npc":"eno hlaalu","cell":"vivec, arena hidden area","pos":[685,299,25],"topic":"ald sotha","expectInfo":"26256106351547611924","choices":[],"seams":[{"k":"dead","npc":"severa magia","cell":"ald sotha, lower level","pos":[589,-608,22],"refKey":"c:196676:0"}]},
];
export const CELLS = {
  "vivec, arena hidden area": {"name":"Vivec, Arena Hidden Area","interior":true,"via":"in_v_s_trapdoor_02","viaPos":[224,512,-256]},
  "vivec, miun-gei: enchanter": {"name":"Vivec, Miun-Gei: Enchanter","interior":true,"via":"in_velothismall_ndoor_01","viaPos":[-128,64,-128]},
  "vivec, foreign quarter plaza": {"name":"Vivec, Foreign Quarter Plaza","interior":true,"via":"ex_velothi_loaddoor_01","viaPos":[-823,491,323]},
  "ald-ruhn, guild of mages": {"name":"Ald-ruhn, Guild of Mages","interior":true,"via":"in_redoran_hut_door_01","viaPos":[-514,-175,16]},
  "ashalmimilkala, shrine": {"name":"Ashalmimilkala, Shrine","interior":true,"via":"ex_dae_door_load_oval","viaPos":[256,4512,-920]},
  "assernerairan, shrine": {"name":"Assernerairan, Shrine","interior":true,"via":"in_velothismall_ndoor_01","viaPos":[508,832,-512]},
  "ald sotha, lower level": {"name":"Ald Sotha, Lower Level","interior":true,"via":"in_dae_door_01","viaPos":[-1092,912,628]},
};
export const WATCH = ['mt_db_contact', 'mt_s_fleetness', 'mt_db_darys', 'mt_db_carecalmo', 'mt_s_sublime', 'mt_db_assernerairan', 'mt_db_aldsotha'];
export const KILLS = { carecalmo: 'shared', 'durus marius': 'shared', 'severa magia': 'shared' };
const BELT = 'sanguinebeltdenial', DAGGER = 'daedric dagger_mtas';
const is = (h, quest, stage) => h.step.quest === quest && h.step.stage === stage;
async function standsFor(h, rec, why) {
  const v = await viewUntil(h.ctx, h.c, rec, 'standing', 25_000);
  if (v !== 'standing') h.f.add(`${h.c.name}: ${rec} reads ${v}, not standing, ${why}`);
  else h.ctx.log(`ok: ${rec} stands for ${h.c.name} ${why}`);
}
async function before(h) {
  if (h.who === 'b' && is(h, 'mt_db_contact', 100)) await standsFor(h, 'eno hlaalu', "after A finished the line with them");
}
async function after(h) {
  const own = async (item, what) => {
    const [mine, theirs] = [await countOf(h.c, item), await countOf(h.other, item)];
    if (mine !== 1) h.f.add(`${h.c.name} holds ${mine} ${item} after ${what}, not 1`);
    if (theirs !== (h.who === 'a' ? 0 : 1)) h.f.add(`${h.other.name} holds ${theirs} ${item} after ${h.c.name} ${what}`);
  };
  if (is(h, 'mt_db_darys', 50)) await own(BELT, "won Movis Darys over");
  if (is(h, 'mt_db_aldsotha', 100)) await own(DAGGER, "was paid for Severa Magia");
}
export default (ctx) => playLine(ctx, {
  tag: 'db', what: "the Morag Tong's Dark Brotherhood line for two players", steps: STEPS, cells: CELLS, watch: WATCH, members: [{ id: 'morag tong', rank: 3 }], kills: KILLS,
  before, after,
});
