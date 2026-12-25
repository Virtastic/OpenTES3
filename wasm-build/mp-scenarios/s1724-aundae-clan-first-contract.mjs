// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1724: CLAN AUNDAE'S FIRST CONTRACT FOR TWO PLAYERS (VA_VampChild, "Blood Ties"; OT3-1039). Dhaunayne Aundae in
// Ashmelech asks after her son Vilandon: "plan to serve me" 16276279542531830053 (10), "about my family"
// 2539043763107130609 (20) and choice 1 = 9108954969393860 (30, her ring); in Sadrith Mora Iniel's "family crest"
// 2806096322446914728 (50) and Tusamircil's 1318722250291721515 (60), choice 1 = 174063592164725394 (66, the potion);
// Sinyaramen in the Gateway Inn: his greeting's choice 305311403560112764 -> 6827178201292127974 (70), "family crest"
// 29849179521312713522 (the ring; the only line in the game that names the next topic), "killed by your kind"
// 2749711022211083083 (80) and "vilandon" 2763725737200808910 (90) IN ONE CONVERSATION: once the potion is
// handed over he answers every later greeting with Goodbye (23288195233207216141), so a talk cut short at 70 ends the
// quest, as in vanilla. Back to Dhaunayne: "about my family" 2176719954260629742 (100), Kjeld killed in Druscashti, "kjeld"
// 17482286171379830385 (120), the clan's services.
// What it proves, per character: a town that shuns vampires still answers this one; the ring and the potion are each
// character's own; Sinyaramen, who will not speak to A again, still opens to B; Kjeld is a hostile quest victim (Fight
// 90), so his death is SHARED for 2 game hours (OT3-270, OT3-933) and B waits the reset out, as s1431 does.
// SEAMS (logged): the vampirism (_vampclan.mjs), the trips (PositionCell), the kill by hitn: through the holder, toughen.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, hitn:, gvar:). Unrun at commit time.
import playLine from './_guildline.mjs';
import { countOf } from './_journey.mjs';
import { SHOP, SHOP_CELL, START, stillOf, turnInto } from './_vampclan.mjs';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 90 * 60_000;

const HALL = "sadrith mora, wolverine hall: mage's guild";
/** server/test/vampclan1039.test.ts pins every speaker, topic, choice and INFO id on the retail masters. */
export const STEPS = [
  { quest: 'va_vampchild', act: 'talk', stage: 10, npc: 'dhaunayne aundae', cell: 'ashmelech', pos: [3697, 4611, 3200], topic: 'plan to serve me', expectInfo: '16276279542531830053', choices: [], seams: [] },
  { quest: 'va_vampchild', act: 'talk', stage: 30, npc: 'dhaunayne aundae', cell: 'ashmelech', pos: [3697, 4611, 3200], topic: 'about my family', expectInfo: '2539043763107130609', choices: [{ n: 1, expectInfo: '9108954969393860' }], seams: [] },
  { quest: 'va_vampchild', act: 'talk', stage: 50, npc: 'iniel', cell: HALL, pos: [-70, 435, 66], topic: 'family crest', expectInfo: '2806096322446914728', choices: [], seams: [] },
  { quest: 'va_vampchild', act: 'talk', stage: 66, npc: 'tusamircil', cell: HALL, pos: [-76, 621, 81], topic: 'family crest', expectInfo: '1318722250291721515', choices: [{ n: 1, expectInfo: '174063592164725394' }], seams: [] },
  { quest: 'va_vampchild', act: 'talk', stage: 90, npc: 'sinyaramen', cell: 'sadrith mora, gateway inn', pos: [4018, 4650, 775], topic: null, expectInfo: '305311403560112764', choices: [{ n: 1, expectInfo: '6827178201292127974' }],
    more: [{ topic: 'family crest', expectInfo: '29849179521312713522' }, { topic: 'killed by your kind', expectInfo: '2749711022211083083' }, { topic: 'vilandon', expectInfo: '2763725737200808910' }], seams: [] },
  { quest: 'va_vampchild', act: 'talk', stage: 100, npc: 'dhaunayne aundae', cell: 'ashmelech', pos: [3697, 4611, 3200], topic: 'about my family', expectInfo: '2176719954260629742', choices: [], seams: [] },
  { quest: 'va_vampchild', act: 'talk', stage: 120, npc: 'dhaunayne aundae', cell: 'ashmelech', pos: [3697, 4611, 3200], topic: 'kjeld', expectInfo: '17482286171379830385', choices: [], seams: [{ k: 'dead', npc: 'kjeld', cell: 'druscashti, upper level', pos: [-150, -309, -1399], refKey: 'c:196603:0' }] },
];
export const CELLS = {
  [SHOP]: SHOP_CELL,
  ashmelech: { name: 'Ashmelech', interior: true, via: 'in_velothismall_ndoor_01', viaPos: [2752, 7164, 4224] },
  [HALL]: { name: "Sadrith Mora, Wolverine Hall: Mage's Guild", interior: true, via: 'in_impsmall_loaddoor_01', viaPos: [452, 56, 192] },
  'sadrith mora, gateway inn': { name: 'Sadrith Mora, Gateway Inn', interior: true, via: 'in_t_s_plain_door', viaPos: [4736, 4736, 768] },
  'druscashti, upper level': { name: 'Druscashti, Upper Level', interior: true, via: 'door_dwrv_load00', viaPos: [448, 1056, -1504] },
};
export const WATCH = ['va_vampchild'];
export const KILLS = { kjeld: 'shared' };
const RING = 'extravagant_ring_aund_uni', POTION = 'p_sinyaramen_unique';
/** The ring and the potion belong to the character whose dialogue gave them. */
async function after(h) {
  const want = { 30: [RING, 1], 66: [POTION, 1], 90: [POTION, 0] }[h.step.stage];
  if (!want) return;
  const [mine, theirs] = [await countOf(h.c, want[0]), await countOf(h.other, want[0])];
  if (mine !== want[1]) h.f.add(`${h.c.name} holds ${mine} ${want[0]} at ${h.step.stage}, not ${want[1]}`);
  if (h.who === 'a' && theirs !== 0) h.f.add(`B holds ${theirs} ${want[0]} after A's stage ${h.step.stage}`);
}
export default (ctx) => playLine(ctx, {
  tag: 'va', what: "Clan Aundae's first contract (VA_VampChild) for two players", steps: STEPS, cells: CELLS, watch: WATCH, kills: KILLS,
  start: START, prepare: turnInto('aundae'), afterRelog: stillOf('aundae'), after,
});
