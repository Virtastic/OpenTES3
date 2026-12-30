// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Finding 055: THE NPC-ON-NPC FIGHTS A DIALOGUE RESULT STARTS. In the retail data six INFO results
// set one NPC on another: Ra'Zahr's "new clothes" (Therana->StartCombat "Ra'Zahr"), Hlormar
// Wine-Sot's "Sosia's offer" (StartCombat "Sosia Caristiana"), Tul's "the choice I give you"
// (Sterdecan->StartCombat Tul), Saprius Entius's greeting (StartCombat "Ordinator Wander_ILPE_1")
// and Athyn Sarethi's greeting (the two assassins on him). A result runs on the talker's client,
// where those actors are AI-off puppets of the sim peer's, so the client sends the fight as an
// order (mwmp/puppets dialogueOrdersFight) and the server admits only a line the data has
// (content-table.json dialogueFights, worldstate.ts). A fight on the player is the talker's own
// combat claim and is not listed.
const ARG = String.raw`(?:"([^"]+)"|([\w'.-]+))`;
const FIGHT_RE = new RegExp(String.raw`^\s*(?:` + ARG + String.raw`\s*->\s*)?startcombat\s*,?\s*` + ARG + String.raw`\s*$`, 'i');

/** [speaker ('*' when the INFO names none), actor, target] for each NPC-on-NPC StartCombat line of
 *  one dialogue result, lower case. An implicit actor is the speaker (none without one). */
export function dialogueFightsOf(result, speaker) {
  const sp = String(speaker ?? '').toLowerCase();
  const out = [];
  for (const raw of String(result).split(/\r?\n/)) {
    const m = FIGHT_RE.exec(raw.replace(/;.*$/, ''));
    if (!m) continue;
    const actor = (m[1] ?? m[2] ?? sp).toLowerCase();
    const target = (m[3] ?? m[4]).toLowerCase();
    if (target === 'player' || !actor) continue;
    out.push([sp || '*', actor, target]);
  }
  return out;
}

// Finding 1375: THE SPELLS A DIALOGUE RESULT HAS AN ACTOR CAST AT THE PLAYER. `Cast "Almalexia's Blessing"
// Player` (Mehra Helas), Lustidrike's cocktail, Tralas Rendas's blessing, Divayth Fyr's cures: the caster is
// an AI-off puppet on the talker's client, so the cast is an order to the holder (mwmp/puppets
// dialogueOrdersCast) and the server admits only these lines (content-table.json dialogueCasts).
const CAST_RE = new RegExp(String.raw`^\s*(?:` + ARG + String.raw`\s*->\s*)?cast\s*,?\s*` + ARG + String.raw`\s*,?\s*"?player"?\s*$`, 'i');

/** [speaker ('*' when the INFO names none), caster, spell] for each line of one dialogue result that
 *  has an actor cast at the player, lower case. An implicit caster is the speaker (none without one);
 *  the player's own Cast only selects a spell. */
export function dialogueCastsOf(result, speaker) {
  const sp = String(speaker ?? '').toLowerCase();
  const out = [];
  for (const raw of String(result).split(/\r?\n/)) {
    const m = CAST_RE.exec(raw.replace(/;.*$/, ''));
    if (!m) continue;
    const actor = (m[1] ?? m[2] ?? sp).toLowerCase();
    if (!actor || actor === 'player') continue;
    out.push([sp || '*', actor, (m[3] ?? m[4]).toLowerCase()]);
  }
  return out;
}

// Finding 1379: THE FIGHTS WITH THE PLAYER THAT A LINE BEGINS ONCE AND FOR ALL. Of the 36 quest lines that set
// somebody on the player, 31 can be said again after a fight that was broken off (Umbra's "die like a warrior").
// The rest are barred by the very stage they write: Carnius Magius's "Skaal attack" asks CO_13 40's own 30. The
// server keeps those fights for the character (content-table.json questAttacks, core/calledout.ts).
const JOURNAL_RE = new RegExp(String.raw`^\s*journal\s*,?\s*` + ARG + String.raw`\s*,?\s*(\d+)\s*$`, 'i');
const CMP = [(a, b) => a === b, (a, b) => a !== b, (a, b) => a > b, (a, b) => a >= b, (a, b) => a < b, (a, b) => a <= b];

/** [speaker ('*' when the INFO names none), actor, quest, stage it writes] for each such line, lower case; `subs` are the INFO's
 *  subrecords. The quest is the one whose stage bars it. */
export function questAttacksOf(result, speaker, subs, zstr) {
  const sp = String(speaker ?? '').toLowerCase(), stages = new Map(), actors = new Set();
  for (const raw of String(result).split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '');
    const j = JOURNAL_RE.exec(line), f = FIGHT_RE.exec(line);
    if (j) stages.set((j[1] ?? j[2]).toLowerCase(), Number(j[3]));
    if (f && (f[3] ?? f[4]).toLowerCase() === 'player') actors.add((f[1] ?? f[2] ?? sp).toLowerCase());
  }
  const out = [];
  subs.forEach(([k, v], i) => { // SCVR: index, type ('4' = journal), function (2), comparison, name; its INTV follows
    if (k !== 'SCVR') return;
    const cond = zstr(v), quest = cond.slice(5).toLowerCase(), next = subs[i + 1];
    if (cond[1] !== '4' || !stages.has(quest) || next?.[0] !== 'INTV') return;
    if (CMP[Number(cond[4])]?.(stages.get(quest), next[1].readInt32LE(0)) !== false) return;
    for (const a of actors) if (a) out.push([sp || '*', a, quest, String(stages.get(quest))]);
  });
  return out;
}

// Finding 056: THE CALMS A DIALOGUE-STARTED SCRIPT ORDERS. A dialogue result's `StartScript
// PrisonSafe` (the Temple's pass into the Ministry of Truth prison), CorprusBeastSafe (Divayth
// Fyr's corprus beasts), fightStopOrdinators, fightStopWitches, ColonyAssassin ... run on the
// talker's client and stop themselves on their first frame, so the sim peer never runs them, and
// their `"<actor>"->StopCombat` / `->SetFight <calm>` landed on AI-off puppets only. The engine now
// orders them (mwmp/puppets globalScriptOrdersPuppet) and the server admits only these lines
// (content-table.json dialogueCalms [script, actor, 'fight' | 'stopcombat', value], worldstate.ts).
// Only CALMING lines: a SetFight at or above HOSTILE_FIGHT would set a shared NPC on everyone
// for one character's story (ShishiOdirniranFights' Fight 90 on the rival house), and stays local.
export const HOSTILE_FIGHT = 80;
const CALM_RE = new RegExp(String.raw`^\s*` + ARG + String.raw`\s*->\s*(stopcombat|setfight)\b\s*,?\s*(-?\d+)?\s*$`, 'i');
const START_RE = /\bstartscript\s*,?\s*(?:"([^"]+)"|([\w]+))/ig;

/** The global scripts one dialogue result starts, lower case. */
export function scriptsStartedBy(result) {
  const out = [];
  for (const raw of String(result).split(/\r?\n/)) {
    for (const m of raw.replace(/;.*$/, '').matchAll(START_RE)) out.push((m[1] ?? m[2]).toLowerCase());
  }
  return out;
}

/** [actor, 'stopcombat' | 'fight', value] for each calming line of a script's text, lower case. */
export function calmLinesOf(text) {
  const out = [];
  for (const raw of String(text).split(/\r?\n/)) {
    const m = CALM_RE.exec(raw.replace(/;.*$/, ''));
    if (!m) continue;
    const actor = (m[1] ?? m[2]).toLowerCase();
    if (actor === 'player') continue;
    if (m[3].toLowerCase() === 'stopcombat') { if (m[4] === undefined) out.push([actor, 'stopcombat', 0]); continue; }
    const v = Number(m[4]);
    if (m[4] !== undefined && v >= 0 && v < HOSTILE_FIGHT) out.push([actor, 'fight', v]);
  }
  return out;
}

// Finding 621: SEVERAL RANKS IN ONE CONVERSATION. Vedam Dren's "camonna tong" result raises the Hlaalu
// rank twice (Grandmaster), Aryon's "magister" two or three times, Constans Atrius's ten times. The
// client reports one change, so the server must know how far one result may go (content-table.json
// factionSteps, quests.ts faction()).
const RAISE_RE = new RegExp(String.raw`^\s*pcraiserank\b\s*,?\s*` + ARG + String.raw`?\s*$`, 'i');

/** Faction id -> how many ranks one dialogue result gives in it; `own` = the speaker's faction. */
export function rankRaisesOf(result, own) {
  const out = {};
  for (const raw of String(result).split(/\r?\n/)) {
    const m = RAISE_RE.exec(raw.replace(/;.*$/, ''));
    const f = m && (m[1] ?? m[2] ?? own ?? '').toLowerCase();
    if (f) out[f] = (out[f] ?? 0) + 1;
  }
  return out;
}

// Finding 1389: WHAT A PERSON HANDS OVER IN TALK. Sigvatr's line takes Pinetear off him and gives it to the player: his
// body has none after that, and the server, which pays a killed NPC's quest items, must not pay another.
const ITEM_RE = new RegExp(String.raw`^\s*(?:` + ARG + String.raw`\s*->\s*)?"?(additem|removeitem)"?\s*,?\s*` + ARG + String.raw`(?:[\s,]+\S+)?\s*$`, 'i');
const HANDOVER_JOURNAL_RE = new RegExp(String.raw`^\s*(?:` + ARG + String.raw`\s*->\s*)?"?journal"?\s*,?\s*` + ARG + String.raw`\s*,?\s*(-?\d+)`, 'i');

/** One dialogue result, lower case. over: [actor, item, ["<quest>:<stage>", ...]] for each item it takes off an actor and
 *  gives to the player; back: [actor, item] for each it puts on an actor. An implicit actor is the speaker. */
export function handOversOf(result, speaker) {
  const sp = String(speaker ?? '').toLowerCase();
  const got = new Set(), off = [], back = [], stages = [];
  for (const raw of String(result).split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '');
    const j = HANDOVER_JOURNAL_RE.exec(line);
    if (j) { stages.push(`${(j[3] ?? j[4]).toLowerCase()}:${Number(j[5])}`); continue; }
    const m = ITEM_RE.exec(line);
    if (!m) continue;
    const actor = (m[1] ?? m[2] ?? sp).toLowerCase(), adds = m[3].toLowerCase() === 'additem', item = (m[4] ?? m[5]).toLowerCase();
    if (actor === 'player') { if (adds) got.add(item); } else if (actor) (adds ? back : off).push([actor, item]);
  }
  return { over: off.filter(([, item]) => got.has(item)).map(([actor, item]) => [actor, item, stages]), back };
}
