// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1030: WHICH LINE AN NPC ANSWERS, FROM THE ESMs. A scenario that plays a quest by real
// dialogue clicks names the INFO it expects at each click (converse()'s expectInfo). A harness run
// costs a bake and minutes of two browsers; this answers the same question in a second, so a plan
// test can pin every click of a scenario against the game data: the INFO exists under that topic,
// the speaker may say it, and it is the FIRST line of the topic (the engine's order, ESM::InfoOrder)
// whose filters the character's state passes. A filter this module cannot judge (an NPC-state
// function such as Detected, or a local the state does not name) is reported, never guessed: an
// earlier line with an unjudged filter makes the answer `unsure`.
//
//   const db = loadDialogue([Morrowind.esm, Tribunal.esm, Bloodmoon.esm]);
//   answer(db, { npc: 'falco galenus', topic: 'aiding me', cell: 'Raven Rock', state })
//     -> { info, text, result, unsure: [{ id, why }], tried: n }
//   state: { journal: {quest: n}, globals: {name: v}, items: {id: n}, dead: {id: n},
//            factions: {id: rank}, choice, locals: {name: v}, funcs: {fn: v}, disposition }
// `topic: 'greeting'` reads Greeting 0 to Greeting 9 in that order, as the engine does.
// Names are compared lower case. Library only; no file is written.
import { load } from './scan-quests.mjs';
import { loadExtras, decodeCond, compare, declaresLocal, hiddenAtStart } from './quest-plans.mjs';

/** The dialogue, NPCs and scripts of a load order, INFOs in the engine's order. */
export function loadDialogue(files) {
  const db = load(files);
  const ex = loadExtras(files);
  for (const [id, d] of db.dials) {
    const o = ex.order.get(id);
    if (!o) continue;
    const sorted = new Map();
    for (const iid of o.list) if (d.infos.has(iid)) sorted.set(iid, d.infos.get(iid));
    for (const [iid, inf] of d.infos) if (!sorted.has(iid)) sorted.set(iid, inf);
    d.infos = sorted;
  }
  const scriptOf = new Map();
  for (const [sid, objs] of db.attached) for (const o of objs) scriptOf.set(o, sid);
  return { dials: db.dials, npcs: ex.npcs, extra: ex.infos, scripts: db.scripts, scriptOf, globals: db.globals, creatures: ex.creatures,
    placed: db.placed, hiddenAtStart: hiddenAtStart(db, ex), factions: ex.factions, reactions: ex.reactions, gmst: ex.gmst };
}

const low = (s) => String(s ?? '').toLowerCase();
const get = (obj, k) => { if (!obj) return undefined; for (const [n, v] of Object.entries(obj)) if (low(n) === low(k)) return v; return undefined; };

// Function conditions (type 1) by their ESM number; the ones a state can answer.
const FN_NAMES = { 38: 'PCSex', 39: 'PCExpelled', 40: 'PCCommonDisease', 41: 'PCBlightDisease', 43: 'PCCrimeLevel', 44: 'SameSex', 45: 'SameRace', 46: 'SameFaction', 50: 'Choice', 58: 'PCCorprus', 60: 'PCVampire', 63: 'TalkedToPC', 72: 'PCWerewolf', 73: 'PCWerewolfKills' };

/** One INFO against the speaker and the state: true, false, or a string (why it cannot be judged). */
export function judge(db, info, npc, cell, state) {
  const ex = db.extra.get(info.id) ?? {};
  if (info.actor && info.actor !== npc.id) return false;
  if (ex.race && ex.race !== npc.race) return false;
  if (ex.cls && ex.cls !== npc.cls) return false;
  if (ex.sex === 0 && npc.female) return false;
  if (ex.sex === 1 && !npc.female) return false;
  if (info.faction && (npc.faction !== info.faction || (info.rank ?? -1) > npc.rank)) return false;
  if (info.cell && !low(cell).startsWith(info.cell)) return false;
  const facs = state.factions ?? {};
  if (info.pcFaction) {
    const r = get(facs, info.pcFaction);
    if (r === undefined) return false;
    if ((ex.pcRank ?? -1) >= 0 && r < ex.pcRank) return false;
  }
  if ((ex.disposition ?? 0) > 0) {
    const disp = get(state.disposition ?? {}, npc.id) ?? npc.disposition ?? 50;
    // OT3-1469: under "service refusal" the engine inverts the check (Filter::testDisposition):
    // the line applies only BELOW its disposition (a refusal for a cold NPC), never at or above.
    if (info.dial === 'service refusal' ? disp >= ex.disposition : disp < ex.disposition) return false;
  }
  const npcScript = db.scripts.get(db.scriptOf.get(npc.id) ?? '') ?? '';
  for (const raw of info.conds) {
    const c = decodeCond(raw);
    let lhs;
    switch (c.kind) {
      case 'journal': lhs = get(state.journal, c.name) ?? 0; break;
      case 'global': lhs = get(state.globals, c.name) ?? db.globals.get(c.name) ?? 0; break;
      case 'item': lhs = get(state.items, c.name) ?? 0; break;
      case 'dead': lhs = get(state.dead, c.name) ?? 0; break;
      case 'local': {
        const v = get(state.locals, c.name);
        if (v !== undefined) { lhs = v; break; }
        if (!declaresLocal(npcScript, c.name)) return false; // the engine fails a local the speaker lacks
        lhs = 0; break;
      }
      case 'notLocal': {
        // "Not Local x = v" is the reverse of "Local x = v" (filter.cpp Function_NotLocal: !testFunctionLocal):
        // it passes for a speaker without x and for one whose x is not v.
        if (!declaresLocal(npcScript, c.name)) continue;
        const v = get(state.locals, c.name);
        if (v === undefined) return `notLocal ${c.name}: the state names no value`;
        if (compare(Number(v), c.cmp, c.value)) return false;
        continue;
      }
      // The engine ignores the comparison here (filter.cpp Type_Inverted): "Not Cell X = 1" and "= 0" both mean "not in X".
      case 'notId': if (npc.id === c.name) return false; continue;
      case 'notFaction': if (npc.faction === c.name) return false; continue;
      case 'notClass': if (npc.cls === c.name) return false; continue;
      case 'notRace': if (npc.race === c.name) return false; continue;
      case 'notCell': if (low(cell).startsWith(c.name)) return false; continue;
      case 'func': {
        const given = get(state.funcs ?? {}, String(c.fn)) ?? get(state.funcs ?? {}, FN_NAMES[c.fn] ?? '#');
        if (given !== undefined) { lhs = given; break; }
        if (c.fn === 50) { lhs = state.choice ?? -1; break; }
        if (c.fn === 46) { lhs = npc.faction && get(facs, npc.faction) !== undefined ? 1 : 0; break; }
        if (c.fn === 72) { lhs = state.werewolf ? 1 : 0; break; }
        if (c.fn === 39) { lhs = 0; break; }
        return `function ${c.fn}${FN_NAMES[c.fn] ? ` (${FN_NAMES[c.fn]})` : ''}: the state names no value`;
      }
      default: return `condition type ${raw.type}: not judged`;
    }
    if (!compare(Number(lhs), c.cmp, c.value)) return false;
  }
  return true;
}

/** The line `npc` answers on `topic` for `state` (see the header). */
export function answer(db, { npc, topic, cell = '', state = {} }) {
  // OT3-1043: a CREA speaker (Bloodmoon's talking raven) has no NPC_ record: it answers by id, with no race, class or faction.
  const n = db.npcs.get(low(npc)) ?? (db.creatures?.has(low(npc)) ? { id: low(npc), creature: true } : null);
  if (!n) throw new Error(`no NPC_ record "${npc}" in the load order`);
  const dials = low(topic) === 'greeting' ? Array.from({ length: 10 }, (_, i) => `greeting ${i}`) : [low(topic)];
  const unsure = [];
  let tried = 0;
  for (const dn of dials) {
    const d = db.dials.get(dn);
    if (!d) continue;
    for (const info of d.infos.values()) {
      if (info.actor && info.actor !== n.id) continue;
      tried++;
      const v = judge(db, { ...info, dial: dn }, n, cell, state);
      if (v === true) return { info: info.id, text: info.text, result: info.result, dial: dn, choice: info.conds.some((c) => { const k = decodeCond(c); return k.kind === 'func' && k.fn === 50; }), unsure, tried };
      if (typeof v === 'string') unsure.push({ id: info.id, why: v });
    }
  }
  return { info: null, unsure, tried };
}

/** The INFO `id` under `topic` (any of the greetings for 'greeting'), or null. */
export function infoOf(db, topic, id) {
  const dials = low(topic) === 'greeting' ? Array.from({ length: 10 }, (_, i) => `greeting ${i}`) : [low(topic)];
  for (const dn of dials) { const i = db.dials.get(dn)?.infos.get(String(id)); if (i) return { ...i, dial: dn }; }
  return null;
}
