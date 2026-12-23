// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-645: THE QUEST-COMPLETABILITY PLANS. Reads a load order's dialogue, journal, script, NPC,
// faction and cell records and writes, per quest, the path a player takes through it -- which
// NPC to stand beside, which topic to ask, which choices to answer, which INFO must answer and
// which journal stage must follow -- plus every condition talking alone cannot meet, as an
// explicit SEAM the runner satisfies with a test hook and logs. The runner scenario
// (wasm-build/mp-scenarios/s710-quest-matrix.mjs) plays the plans in a browser and prints the
// matrix: played / played with seams / blocked at stage N. QUESTBOT.md "Plan" is the design.
//
//   plans.json    { generated, endings (--endings: also another way through a quest), loadOrder, cells: { cellKey: { name, interior, via } },
//                   plans: [ { kind: 'quest' | 'rank' | 'readmit', id, exp, line, steps, ... } ] }
//   summary.json  counts per kind, per expansion, per class (talk / seams / script / unplayable)
//
// A STEP is one of
//   { act: 'talk', stage?, npc, cell, pos, topic|null (null: the greeting answers), choices: [{ n, expectInfo }],
//     expectInfo, seams: [...], mayAnswerFirst?: [infoId] }
//   { act: 'kill', stage, npc, cell, pos, script, seams }   -- the stage follows the actor's death
//   { act: 'script', stage, script, seams }                  -- a script sets it; the runner waits,
//                                                              then sets the stage by hook (a seam)
//   { act: 'hook', stage, why }                               -- nothing in the data sets it
// A talk or kill step whose NPC some script or dialogue line Enables carries `enableable: true`.
// A kill step whose script ForceGreetings carries `forceGreets: <npc>`, and the greeting step of
// that NPC right after it `forced: true` (the ForceGreeting plays it; OT3-884); so does a greeting
// step whose speaker's own script ForceGreetings (OT3-888). A topic step only the first
// conversation with its speaker can ask (every later greeting ends the talk) is `firstTalk: true`.
// The first talk with a speaker whose "Hello" voice line ForceGreets until it has talked to us
// carries `helloGreets: <INFO id>` (the window opens on its own as the player comes near; OT3-896).
// Every talk step of an escort (its follow script reads GetCurrentAiPackage == 3, or a line of the
// plan sends it AiFollow / AiEscort with the player) carries `escort: true` (OT3-936).
// A quest plan whose journal no record of the load order writes is `orphan: true` (OT3-888).
// A SEAM is { k, ... } with k one of: journal (quest, value), global (name, value), item (id, n),
// faction (id, rank: 1-based), skill (id, value), attribute (id, value), reputation (faction, value),
// vampire (clan: the game's own Vampire_<Clan>_PC script; OT3-2378),
// disposition (npc, value), local (npc, name, value), dead (npc, n?, cell, pos, spots?: every placed
// body when n > 1, OT3-884), expel (faction), level (value), hour (value, why: the character's
// clock, for a local the speaker's script sets from GameHour; OT3-888),
// unsupported (what): the runner cannot meet it and says so (persuasion, a PC stat it has no hook
// for, a disposition below the NPC's own).
//
// What it reads is the operator's own data; the plans hold ids, cell names and positions only
// (no dialogue or journal text), and are written to a temp dir, never into the repo.
//
// Static and greedy on purpose: one branch per quest (stages in ascending order, each taken when
// a setter's journal conditions hold on the path so far, ending at the first finished stage).
// INFO order across expansions follows the file order (PNAM/NNAM chains are not resolved), so
// `mayAnswerFirst` is a hint: the runner's expectInfo is the judge.
//
// Usage:
//   node tools/quest-plans.mjs --out-dir <dir> [--quests <regex>] [--endings] (--data-dir <Data Files> | --content-list <file> | <files...>)

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readRecords, zstr, sub } from './esm-reader.mjs';
import { factionOfQuest, killStages, load, parseScript } from './scan-quests.mjs';
import { takeContentArgs } from './content-args.mjs';

export const SKILLS = ['block', 'armorer', 'mediumarmor', 'heavyarmor', 'bluntweapon', 'longblade', 'axe', 'spear',
  'athletics', 'enchant', 'destruction', 'alteration', 'illusion', 'conjuration', 'mysticism', 'restoration', 'alchemy',
  'unarmored', 'security', 'sneak', 'acrobatics', 'lightarmor', 'shortblade', 'marksman', 'mercantile', 'speechcraft',
  'handtohand'];
export const ATTRIBUTES = ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck'];
const MAIN_QUEST = /^(a1|a2|b\d[a-z]?|c\d)_/;
const EXPANSION_MAIN = new Set(['tr_dbattack', 'tr_dbhunt', 'tr_mhattack', 'tr_champion', 'tr_mazedband', 'tr_shrinedead', 'tr_bamz',
  'tr_blade', 'tr_showpower', 'tr_sothasil', 'tr_assassins', 'tr_killgoblins', 'bm_rumors', 'bm_morale', 'bm_ceremony1', 'bm_ceremony2',
  'bm_trial', 'bm_skaalattack', 'bm_wildhunt', 'bm_stones', 'bm_cariusgone', 'bm_smugglers', 'bm_frostgiant1', 'bm_frostgiant2']);
const DIAL_KIND = { 0: 'topic', 1: 'voice', 2: 'greeting', 3: 'persuasion', 4: 'journal' };
/** The runner's character (OT3-871): a fresh `?start=` character skips chargen, so it is the
 *  masters' `player` record, a male Dark Elf Acrobat (Personality 30). Its sex and race decide
 *  PcGender, SameSex and SameRace, and with its Personality, how an NPC feels about it. */
/** The statics the engine hides and leaves out of Lua's object lists (isHiddenMarker): no
 *  script line can run on one (OT3-891). */
export const HIDDEN_MARKERS = new Set(['prisonmarker', 'divinemarker', 'templemarker', 'northmarker']);
export const DEFAULT_PC = { female: false, race: 'dark elf', personality: 30 };
/** The disposition an NPC of base `base` has toward the character before any seam: the engine's
 *  getDerivedDisposition with the retail GMSTs (fDispRaceMod 5, fDispPersonalityMult 0.5,
 *  fDispPersonalityBase 50), no faction, crime or disease terms. The 80f43aa0 run: Uupse Fyr and
 *  Miner Arobar (base 50) were at 45 and answered the disp >= 30 line, not the >= 50 one. */
export function estimatedDisposition(npc, pc = DEFAULT_PC, fac = null) {
  return (npc?.disposition ?? 50) + (npc && npc.race === pc.race ? 5 : 0) + 0.5 * (pc.personality - 50) + factionDisposition(npc, fac);
}
/** The retail disposition GMSTs a FACTION term uses (loadExtras reads the load order's own). */
export const DISP_GMST = { fDispFactionMod: 3, fDispFactionRankBase: 1, fDispFactionRankMult: 0.5 };
/** The faction term of getDerivedDisposition (OT3-882): `fac` = { ranks: Map(faction -> 1-based
 *  rank the character holds), expelled: Set, reactions: Map(faction -> Map(other -> reaction)),
 *  gmst }. A member of the NPC's own faction gets that faction's reaction to itself, by rank; an
 *  outsider the LOWEST reaction of the NPC's faction toward any faction it is in. Sul-Matuul's
 *  third-trial line runs PCRaiseRank (Ashlanders, rank 0) and the Ashlanders like themselves by 3:
 *  (0.5 * 0 + 1) * 3 * 3 = +9, so Sakiran was at 54 and her disposition-50 line about the Needle
 *  answered, not the disposition-30 one the plan wanted (a2_6_incarnate 20, 8f7a1778). */
export function factionDisposition(npc, fac) {
  if (!npc?.faction || !fac?.ranks?.size) return 0;
  const g = { ...DISP_GMST, ...(fac.gmst ?? {}) };
  const react = (a, b) => fac.reactions?.get(a)?.get(b) ?? 0;
  let reaction = 0, rank = 0;
  if (fac.ranks.has(npc.faction) && !fac.expelled?.has(npc.faction)) {
    reaction = react(npc.faction, npc.faction);
    rank = fac.ranks.get(npc.faction) - 1;
  } else {
    let first = true;
    for (const [f, r] of fac.ranks) {
      if (fac.expelled?.has(f)) continue;
      const x = react(npc.faction, f);
      if (first || x < reaction) { reaction = x; rank = r - 1; }
      first = false;
    }
  }
  return (g.fDispFactionRankMult * rank + g.fDispFactionRankBase) * g.fDispFactionMod * reaction;
}
const CMP = ['eq', 'ne', 'gt', 'ge', 'lt', 'le'];
/** What a fresh, healthy, unwanted character reads for the functions seamsFor judges as "easy". */
/** Functions about the NPC's own state (Reputation, FactionRankDiff, Detected, Alarmed, Level,
 *  Attacked, Health, CreatureTarget, FriendHit, Fight, Hello, Alarm, Flee, ShouldAttack): seamsFor
 *  judges them leniently, so a greeting filtering on one is not predicted to answer. */
/** What the runner's new character wears is worth: the `player` record's shirt, trousers and shoes. */
const PLAIN_CLOTHES = 3;
/** The vampire clans in the order of the game's VampClan (1, 2, 3). */
const CLANS = ['aundae', 'berne', 'quarra'];
const NPC_STATE_FN = new Set([3, 47, 49, 62, 64, 65, 66, 67, 68, 69, 70, 71]);
const EASY_FN = { 4: 100, 7: 100, 8: 50, 9: 100, 43: 0, 40: 0, 41: 0, 58: 0, 60: 0, 72: 0, 73: 0, 3: 0, 47: 0, 48: 1, 49: 0, 65: 0, 66: 0, 67: 0, 68: 0, 69: 0, 70: 0, 71: 0, 62: 0, 63: 0, 64: 0 };

/** A dialogue condition (load()'s { type, fn, cmp, name, value }) in plain terms. */
export function decodeCond(c) {
  const cmp = CMP[String(c.cmp).charCodeAt(0) - 48] ?? 'eq';
  const value = Number(c.value ?? 0);
  const kind = { 1: 'func', 2: 'global', 3: 'local', 4: 'journal', 5: 'item', 6: 'dead', 7: 'notId', 8: 'notFaction', 9: 'notClass', A: 'notRace', B: 'notCell', C: 'notLocal' }[c.type] ?? 'unknown';
  return { kind, fn: kind === 'func' ? Number(c.fn) : undefined, name: c.name, cmp, value };
}
export const compare = (lhs, cmp, v) => ({ eq: lhs === v, ne: lhs !== v, gt: lhs > v, ge: lhs >= v, lt: lhs < v, le: lhs <= v })[cmp] ?? false;
/** The smallest non-negative integer meeting `cmp v` (null when none: `< 0`). */
export function satisfying(cmp, v) {
  if (cmp === 'eq' || cmp === 'ge') return v;
  if (cmp === 'gt') return Math.floor(v) + 1;
  if (cmp === 'le') return v >= 0 ? Math.min(0, v) : null;
  if (cmp === 'lt') return v > 0 ? 0 : null;
  if (cmp === 'ne') return v === 0 ? 1 : 0;
  return null;
}
/** When a script disables and enables its own owner, by the journal alone: { hide, show }, each a list
 *  of guards, each a list of { quest, cmp, value }. Null when it never does, or when anything else than
 *  the journal, its own `enabled` local, GetDisabled or MenuMode is in a guard. */
export function journalPresence(text) {
  const out = { hide: [], show: [] }, stack = [];
  const read = (expr) => {
    const e = expr.replace(/[()]/g, ' ').trim();
    if (/^(getdisabled|menumode|enabled)\s*(==|!=)\s*[01]$/i.test(e)) return [];
    const m = /^getjournalindex\s*,?\s*"?([^"]+?)"?\s*(==|!=|>=|<=|>|<)\s*(\d+)$/i.exec(e);
    return m ? [{ quest: m[1].trim().toLowerCase(), cmp: { '==': 'eq', '!=': 'ne', '>=': 'ge', '<=': 'le', '>': 'gt', '<': 'lt' }[m[2]], value: Number(m[3]) }] : null;
  };
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim(), head = /^(if|elseif|else|endif)\b\s*(.*)$/i.exec(line);
    if (head) {
      const k = head[1].toLowerCase();
      if (k !== 'if') stack.pop();
      if (k === 'if' || k === 'elseif') stack.push(read(head[2]));
      else if (k === 'else') stack.push(null);
      continue;
    }
    const m = /^(enable|disable)\b/i.exec(line);
    if (!m) continue;
    if (stack.includes(null)) return null;
    const guard = stack.flat();
    if (guard.length) out[m[1].toLowerCase() === 'enable' ? 'show' : 'hide'].push(guard);
  }
  return out.hide.length && out.show.length ? out : null;
}
const OP = { '==': 'eq', '=': 'eq', '>=': 'ge', '<=': 'le', '!=': 'ne', '>': 'gt', '<': 'lt' };
const NOT = { eq: 'ne', ne: 'eq', ge: 'lt', lt: 'ge', gt: 'le', le: 'gt' };
/** A script test ("( GetDeadCount "wolf" >= 3 )") as [key, cmp, value], or null when the records
 *  cannot answer it. */
export function askedKey(text, globals = new Map()) {
  const t = String(text ?? '').replace(/;.*$/, '').trim().replace(/^\((.*)\)$/, '$1').trim();
  const m = /^(?:"?player"?\s*->\s*)?(?:(getjournalindex|getdeadcount|getitemcount|getpcrank)\s*,?\s*"?([^"()<>=!]+?)"?|([a-z_]\w*))\s*\)?\s*(==|>=|<=|!=|>|<|=)\s*(-?\d+(?:\.\d+)?)$/i.exec(t);
  if (!m) return null;
  const fn = m[1]?.toLowerCase(), v = Number(m[5]);
  if (!fn) return globals.has(m[3].toLowerCase()) ? [`g:${m[3].toLowerCase()}`, OP[m[4]], v] : null;
  const kind = { getjournalindex: 'j', getdeadcount: 'd', getitemcount: 'i', getpcrank: 'f' }[fn];
  return [`${kind}:${m[2].trim().toLowerCase()}`, OP[m[4]], v + (kind === 'f' ? 1 : 0)]; // GetPCRank counts from 0
}

/** Every statement of a script or result as { op, ref, args, asked, unsure? }: the tests of the if-frames
 *  around it that the records can answer (an else, or an elseif, also asks that the ones before
 *  it failed), and the text of those they cannot. `returns`: a Return under one answerable test asks
 *  of every later statement that it failed. */
export function statements(text, globals = new Map(), { returns = false } = {}) {
  const out = [], stack = [], after = [];
  const named = new Map(); // a local that holds a journal index (dreamer_talkerEnable: Set test to GetJournalIndex A2_2_6thHouse)
  const test = (t) => ({ c: askedKey(t.replace(/^(\(?\s*)(\w+)(?=\s*[=<>!])/, (m, pre, n) => (named.has(n.toLowerCase()) ? pre + named.get(n.toLowerCase()) : m)), globals), t: t.replace(/^\((.*)\)$/, '$1').trim().toLowerCase() });
  const not = (x) => (x.c ? { c: [x.c[0], NOT[x.c[1]], x.c[2]], t: x.t } : { c: null, t: `not ${x.t}` });
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim();
    if (!line) continue;
    const head = /^(if|elseif|else|endif|begin|end|return|short|long|float)\b(.*)$/i.exec(line);
    if (head) {
      const k = head[1].toLowerCase(), top = stack.at(-1);
      if (k === 'if') { const c = test(head[2].trim()); stack.push({ now: [c], past: [c] }); }
      else if ((k === 'elseif' || k === 'else') && top) {
        const c = k === 'elseif' ? test(head[2].trim()) : null;
        top.now = [...top.past.map(not), ...(c ? [c] : [])];
        if (c) top.past.push(c);
      } else if (k === 'endif') stack.pop();
      else if (k === 'return' && returns) { const on = stack.flatMap((f) => f.now); if (on.length === 1 && on[0].c) after.push(not(on[0])); }
      continue;
    }
    const arrow = /^(?:"([^"]+)"|([^\s"]+?))\s*->\s*(.*)$/.exec(line);
    const words = [...(arrow ? arrow[3] : line).matchAll(/"([^"]*)"|([^\s,"]+)/g)].map((x) => (x[1] ?? x[2]).toLowerCase());
    if (!words.length) continue;
    const set = /^set\s+(?:"([^"]+)"|([^\s".]+))(\.\w+)?\s+to\s+(.*)$/i.exec(line); // set x to v, set "somebody".x to v
    const args = set ? [((set[1] ?? set[2]) + (set[3] ?? '')).toLowerCase(), ...set[4].toLowerCase().match(/"[^"]*"|[^\s,"]+/g) ?? []] : words.slice(1);
    if (set && !stack.length) { if (/^getjournalindex\b[^+*/-]*$/i.test(set[4]) && !set[3]) named.set((set[1] ?? set[2]).toLowerCase(), set[4].trim()); else named.delete((set[1] ?? set[2]).toLowerCase()); }
    const on = [...after, ...stack.flatMap((f) => f.now)];
    out.push({ op: words[0], ref: arrow ? (arrow[1] ?? arrow[2]).toLowerCase() : null, args, asked: on.map((x) => x.c).filter(Boolean), ...(on.some((x) => !x.c) ? { unsure: on.filter((x) => !x.c).map((x) => x.t) } : {}) });
  }
  return out;
}
/** The refs a script or result line enables (`"Ulyne Henim"->Enable`, `ghost_npc_peakstar->Enable`),
 *  lower case. */
export function enabledRefs(text) {
  const out = new Set();
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '');
    const m = /(?:"([^"]+)"|([\w'-]+))\s*->\s*enable\b/i.exec(line);
    if (m) out.add((m[1] ?? m[2]).toLowerCase());
  }
  return out;
}
/** True when `script` sets local `name` itself and reads GameHour: a value written from outside
 *  lasts one frame (sleeperScript's sleeperOn). */
export function recomputedByClock(script, name) {
  const text = String(script ?? '').replace(/;.*$/gm, '');
  return /\bgamehour\b/i.test(text) && new RegExp(`^\\s*set\\s+${name.replace(/[^\w]/g, '\\$&')}\\s+to\\b`, 'im').test(text);
}
/** What `script` leaves in local `name` at the end of a frame at GameHour `h` (OT3-888): its
 *  `set <name> to <n>` lines run in order, `if ( GameHour <op> n )` frames are judged for `h`,
 *  every other test reads false (its body and its else are skipped: the plan's seams answer
 *  them), and a Return ends the frame. sleeperScript: 1 at 22:00, 0 at noon. */
export function clockValueAt(script, name, h) {
  const esc = String(name).replace(/[^\w]/g, '\\$&');
  const setRe = new RegExp(`^set\\s+${esc}\\s+to\\s+(-?[\\d.]+)\\s*$`, 'i');
  const OPS = { '==': 'eq', '!=': 'ne', '>': 'gt', '>=': 'ge', '<': 'lt', '<=': 'le' };
  const test = (cond) => {
    const m = /^\s*\(?\s*gamehour\s*(==|!=|>=|<=|>|<)\s*(-?[\d.]+)\s*\)?\s*$/i.exec(cond);
    return m ? compare(h, OPS[m[1]], Number(m[2])) : null;
  };
  let v = 0;
  const stack = []; // { live, taken, known, parent }
  for (const raw of String(script ?? '').split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim();
    if (!line) continue;
    const live = stack.every((f) => f.live);
    let m;
    if ((m = /^if\b(.*)$/i.exec(line))) { const t = test(m[1]); stack.push({ live: live && t === true, taken: t === true, known: t !== null, parent: live }); continue; }
    if ((m = /^elseif\b(.*)$/i.exec(line)) && stack.length) {
      const f = stack[stack.length - 1], t = test(m[1]);
      f.live = f.parent && f.known && !f.taken && t === true;
      if (t === true) f.taken = true;
      if (t === null) f.known = false;
      continue;
    }
    if (/^else\b/i.test(line) && stack.length) { const f = stack[stack.length - 1]; f.live = f.parent && f.known && !f.taken; continue; }
    if (/^endif\b/i.test(line)) { stack.pop(); continue; }
    if (!live) continue;
    if (/^return\b/i.test(line)) return v;
    if ((m = setRe.exec(line))) v = Number(m[1]);
  }
  return v;
}
/** True when `script`'s frame leaves local `name` at different values at different hours. */
export function hourlyLocal(script, name) {
  const seen = new Set();
  for (let h = 0; h < 24; h++) seen.add(clockValueAt(script, name, h));
  return seen.size > 1;
}
/** The hour (night first: 22, 23, 0 ... 21) at which `script` leaves local `name` meeting `cmp
 *  value`, or null when no hour does (OT3-888: A1_SleepersAwake's greeting wants sleeperOn 1,
 *  which sleeperScript writes only outside 6..18). */
export function clockHourFor(script, name, cmp, value) {
  for (let k = 0; k < 24; k++) {
    const h = (22 + k) % 24;
    if (compare(clockValueAt(script, name, h), cmp, value)) return h;
  }
  return null;
}
/** The `"npc"->PositionCell x y z rot "cell"` (or `->Position x y z rot`) lines of a script body,
 *  each with the GetJournalIndex tests of the if-frames around it: [{ npc, cell, pos, conds:
 *  [{ quest, cmp, value }] }]. `cellKey(name)` turns a cell name into the plans' key (interiors:
 *  lower-cased name; else the exterior grid square of x,y). A move under any other test (an
 *  else, OnActivate, a local) is left out: the plan cannot tell when it runs. "GetDeadCount <x>
 *  == 0" frames pass (vivecArenaScript's "while Bolvyn lives"). */
export function movesIn(text, cellKey) {
  const out = [];
  const stack = [];
  const rolled = new Set(); // locals or globals `set x to Random n` wrote: "if ( x == 1 )" is one of several places
  const OPS = { '==': 'eq', '!=': 'ne', '>': 'gt', '>=': 'ge', '<': 'lt', '<=': 'le' };
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim();
    const roll = /^set\s+(\w+)\s+to\s+random\b/i.exec(line);
    if (roll) rolled.add(roll[1].toLowerCase());
    const head = /^(if|elseif)\b(.*)$/i.exec(line);
    if (head) {
      let frame = { bad: true };
      const own = /^\s*\(?\s*(\w+)\s*==\s*(\d+)\s*\)?\s*$/.exec(head[2]);
      if (own && rolled.has(own[1].toLowerCase())) { if (head[1].toLowerCase() === 'if') stack.push({ any: true }); else stack[stack.length - 1] = { any: true }; continue; }
      if (own && own[2] === '0' && head[1].toLowerCase() === 'if') frame = { bad: true, first: true }; // a script's "not done yet"
      const j = /getjournalindex\s*,?\s*"?([\w-]+)"?\s*(==|!=|>=|<=|>|<)\s*(-?\d+)/i.exec(head[2]);
      if (j && !/\b(and|or)\b/i.test(head[2])) frame = { quest: j[1].toLowerCase(), cmp: OPS[j[2]], value: Number(j[3]) };
      else if (/getdeadcount\s*,?\s*"[^"]+"\s*==\s*0\s*\)/i.test(head[2])) frame = {};
      if (head[1].toLowerCase() === 'if') stack.push(frame); else stack[stack.length - 1] = { bad: true }; // elseif: after a failed test
      continue;
    }
    if (/^else\b/i.test(line)) { if (stack.length) stack[stack.length - 1] = { bad: true }; continue; }
    if (/^endif\b/i.test(line)) { stack.pop(); continue; }
    const m = /^"?([^"]+?)"?\s*->\s*position(cell)?\s*,?\s*(-?[\d.]+)\s*,?\s*(-?[\d.]+)\s*,?\s*(-?[\d.]+)\s*,?\s*(-?[\d.]+)\s*,?\s*(?:"([^"]+)")?/i.exec(line);
    const any = stack.some((f) => f.any);
    if (!m || stack.some((f) => f.bad && !(any && f.first)) || (m[2] && !m[7])) continue;
    const pos = [m[3], m[4], m[5]].map((n) => Math.round(Number(n)));
    out.push({ npc: m[1].toLowerCase(), cell: cellKey(m[2] ? m[7] : null, pos), pos, conds: stack.filter((f) => f.quest), ...(any ? { any } : {}) });
  }
  return out;
}
/** True when `script` declares local `name` (short, long or float). */
export function declaresLocal(script, name) {
  return new RegExp(`^\\s*(short|long|float)\\s+${String(name).replace(/[^\w]/g, '\\$&')}\\b`, 'im').test(String(script ?? ''));
}
/** The values a `Choice "a" 1 "b" 2` result offers. */
export function choicesOffered(result) {
  const out = [];
  for (const line of String(result ?? '').split(/\r?\n/)) {
    const m = /^\s*choice\b(.*)$/i.exec(line.replace(/;.*$/, ''));
    if (!m) continue;
    const re = /"[^"]*"\s*,?\s*(\d+)/g;
    let x;
    while ((x = re.exec(m[1]))) out.push(Number(x[1]));
  }
  return out;
}

/** The records load() leaves out: NPC_ (race, class, faction, rank, female), FACT (rank
 *  requirements), the INFO fields a speaker filter needs (race, class, sex, PC rank, disposition)
 *  and the file that first defined each journal. */
export function loadExtras(files) {
  const npcs = new Map(), factions = new Map(), infos = new Map(), journalFile = new Map(), creatures = new Set();
  const reactions = new Map(), gmst = {}, scriptText = new Map(), startScripts = new Set(['startup']);
  // OT3-882: each dialogue's INFOs in the ENGINE's order (ESM::InfoOrder): a record goes right
  // after its PNAM (an empty PNAM: first; a PNAM not loaded: last), and a later file's copy of a
  // record moves only when its PNAM changed. A record with no PNAM subrecord at all is appended.
  const order = new Map(); // dial id -> { list: [infoId], prev: Map(infoId -> pnam) }
  for (const [fi, f] of files.entries()) {
    let dialType = null, dialId = null;
    for (const rec of readRecords(f)) {
      const t = rec.type;
      if (t === 'DIAL') {
        dialId = zstr(sub(rec, 'NAME')).toLowerCase();
        const d = sub(rec, 'DATA');
        dialType = d && d.length ? d[0] : 0;
        if (dialType === 4 && !journalFile.has(dialId)) journalFile.set(dialId, fi);
        continue;
      }
      if (t === 'INFO' && dialId !== null) {
        const iid = zstr(sub(rec, 'INAM'));
        if (!order.has(dialId)) order.set(dialId, { list: [], prev: new Map() });
        const o = order.get(dialId);
        const pn = sub(rec, 'PNAM');
        const prev = pn ? zstr(pn) : null;
        const at = o.list.indexOf(iid);
        if (!(at >= 0 && o.prev.get(iid) === prev)) {
          if (at >= 0) o.list.splice(at, 1);
          const p = prev === null ? -2 : prev === '' ? -1 : o.list.indexOf(prev);
          o.list.splice(prev === null || (prev !== '' && p < 0) ? o.list.length : p + 1, 0, iid);
          o.prev.set(iid, prev);
        }
        const d = sub(rec, 'DATA');
        infos.set(iid, {
          race: zstr(sub(rec, 'RNAM')).toLowerCase() || undefined,
          cls: zstr(sub(rec, 'CNAM')).toLowerCase() || undefined,
          disposition: d && d.length >= 8 && dialType !== 4 ? d.readInt32LE(4) : 0,
          sex: d && d.length >= 10 ? d.readInt8(9) : -1,
          pcRank: d && d.length >= 11 ? d.readInt8(10) : -1,
        });
        continue;
      }
      dialId = null;
      if (t === 'NPC_') {
        const id = zstr(sub(rec, 'NAME')).toLowerCase();
        const d = sub(rec, 'NPDT');
        const rank = d ? (d.length >= 52 ? d.readUInt8(46) : d.length >= 12 ? d.readUInt8(4) : 0) : 0;
        const flag = sub(rec, 'FLAG');
        npcs.set(id, {
          id, level: d && d.length >= 2 ? d.readInt16LE(0) : 1, race: zstr(sub(rec, 'RNAM')).toLowerCase(), cls: zstr(sub(rec, 'CNAM')).toLowerCase(),
          faction: zstr(sub(rec, 'ANAM')).toLowerCase() || undefined, rank,
          female: flag && flag.length >= 4 ? (flag.readUInt32LE(0) & 1) === 1 : false,
          disposition: d ? (d.length >= 52 ? d.readUInt8(44) : d.length >= 12 ? d.readUInt8(2) : 50) : 50,
          corpse: !!d && d.length >= 52 && d.readUInt16LE(38) === 0, // placed dead (Ralen Hlaalo)
          script: zstr(sub(rec, 'SCRI')).toLowerCase() || undefined,
        });
      } else if (t === 'SCPT') {
        const h = sub(rec, 'SCHD'), x = sub(rec, 'SCTX');
        if (h && x) scriptText.set(zstr(h.subarray(0, 32)).toLowerCase(), x.toString('latin1'));
      } else if (t === 'SSCR') {
        startScripts.add(zstr(sub(rec, 'NAME')).toLowerCase());
      } else if (t === 'GMST') {
        const id = zstr(sub(rec, 'NAME'));
        const v = sub(rec, 'FLTV');
        if (id in DISP_GMST && v && v.length >= 4) gmst[id] = v.readFloatLE(0);
      } else if (t === 'CREA') {
        creatures.add(zstr(sub(rec, 'NAME')).toLowerCase());
      } else if (t === 'FACT') {
        const id = zstr(sub(rec, 'NAME')).toLowerCase();
        // ANAM (another faction) + INTV (how this one feels about it), the FACTION term's input.
        const re = new Map();
        for (let k = 0; k + 1 < rec.subs.length; k++) if (rec.subs[k][0] === 'ANAM' && rec.subs[k + 1][0] === 'INTV') re.set(zstr(rec.subs[k][1]).toLowerCase(), rec.subs[k + 1][1].readInt32LE(0));
        reactions.set(id, re);
        const d = sub(rec, 'FADT');
        if (!d || d.length < 236) continue;
        const ranks = [];
        for (let r = 0; r < 10; r++) {
          const o = 8 + r * 20;
          ranks.push({ attr1: d.readInt32LE(o), attr2: d.readInt32LE(o + 4), primary: d.readInt32LE(o + 8), favoured: d.readInt32LE(o + 12), reputation: d.readInt32LE(o + 16) });
        }
        const skills = [];
        for (let s = 0; s < 7; s++) { const v = d.readInt32LE(208 + s * 4); if (v >= 0 && v < SKILLS.length) skills.push(v); }
        const rankNames = rec.subs.filter(([k]) => k === 'RNAM').map(([, v]) => zstr(v)).filter(Boolean);
        factions.set(id, { id, attributes: [d.readInt32LE(0), d.readInt32LE(4)], ranks: ranks.slice(0, Math.max(1, rankNames.length)), skills });
      }
    }
  }
  for (const n of npcs.values()) n.scriptText = scriptText.get(n.script);
  return { npcs, factions, infos, journalFile, creatures, reactions, gmst, order, startScripts };
}

// ---------------------------------------------------------------- the simulated character
// locals: "<npc>:<name>" -> the value a seam wrote (OT3-871: a choice line testing the same local
// the step's seam set must read the seam's value, not a fresh 0). disp: npc -> what seams and
// played lines added to its base disposition (OT3-882: a seam is the runner's ModDisposition by
// its value, a line's ModDisposition/SetDisposition counts too; raised once, it stays). moved:
// npc -> { cell, pos } where a played line or a journal-gated script moved it (OT3-871).
/** Whom a script of the start hides and only a line, or nothing, brings back. */
export function hiddenAtStart(db, ex) {
  const byScript = new Set([...db.scripts].flatMap(([sid, text]) => [...enabledRefs(text), ...(/^\s*enable\b/im.test(text) ? db.attached.get(sid) ?? [] : [])]));
  return new Set([...ex.startScripts].flatMap((sid) => statements(db.scripts.get(sid), db.globals)).filter((x) => x.op === 'disable' && x.ref && !x.asked.length && !x.unsure && !byScript.has(x.ref)).map((x) => x.ref));
}
const FIXED = new Set(['CONT', 'ACTI']); // stands where it was placed; a book or a ring may have been taken
const newState = (db) => ({ journal: new Map(), globals: new Map([...db.globals]), items: new Map(), dead: new Set(), kills: new Map(), faction: new Map(), expelled: new Set(), locals: new Map(), disp: new Map(), moved: new Map(), talked: new Set(), able: new Map(), off: new Set(), hidden: new Set(db.hiddenAtStart ?? []), fixed: new Set(), open: new Map() });
const cloneState = (s) => ({ journal: new Map(s.journal), globals: new Map(s.globals), items: new Map(s.items), dead: new Set(s.dead), kills: new Map(s.kills), faction: new Map(s.faction), expelled: new Set(s.expelled), locals: new Map(s.locals), disp: new Map(s.disp), moved: new Map(s.moved), talked: new Set(s.talked), able: new Map(s.able), off: new Set(s.off), hidden: new Set(s.hidden), fixed: new Set(s.fixed), open: new Map(s.open), clothes: s.clothes, hour: s.hour });

/** Apply what a result script does to the simulated character (journal, story globals, the
 *  player's items, faction membership). */
function applyResult(state, text, npc = null, npcs = null) {
  // OT3-882: `Journal q n` only RAISES the index (the engine's Quest::addEntry keeps the higher
  // one); SetJournalIndex sets it. Gilvas Barelo's "lost prophecies" choice writes Journal 50 then
  // Journal 49: the character is at 50, not 49, so the plan's later step for stage 50 asked the
  // topic again and the ">= 50" line answered (a2_4_milogone, 8f7a1778).
  for (const e of parseScript(String(text ?? '')).effects) {
    if ((e.op !== 'journal' && e.op !== 'setjournalindex') || !e.args[0] || !/^-?\d+$/.test(e.args[1] ?? '')) continue;
    const n = Number(e.args[1]);
    state.journal.set(e.args[0], e.op === 'journal' ? Math.max(state.journal.get(e.args[0]) ?? 0, n) : n);
  }
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim();
    let m;
    if ((m = /^set\s+([\w]+)\s+to\s+(-?[\d.]+)\s*$/i.exec(line)) && state.globals.has(m[1].toLowerCase())) state.globals.set(m[1].toLowerCase(), Number(m[2]));
    else if ((m = /^(?:"?player"?\s*->\s*)?(additem|removeitem)\s*,?\s*"?([^",]+?)"?\s*,?\s*(\d+)\s*$/i.exec(line)) && /player/i.test(raw)) {
      const id = m[2].toLowerCase(), n = Number(m[3]) * (m[1].toLowerCase() === 'additem' ? 1 : -1);
      state.items.set(id, Math.max(0, (state.items.get(id) ?? 0) + n));
    } else if ((m = /^pcjoinfaction\s*,?\s*"?([^"]+?)"?\s*$/i.exec(line))) state.faction.set(m[1].toLowerCase(), Math.max(1, state.faction.get(m[1].toLowerCase()) ?? 0));
    else if ((m = /^pcclearexpelled/i.exec(line))) state.expelled.clear();
    else if ((m = /^(?:"?player"?\s*->\s*)?pcraiserank\s*,?\s*(?:"([^"]+)"|([\w' -]+?))?\s*$/i.exec(line))) {
      // OT3-882: PCRaiseRank (the speaker's faction without an argument) joins at the first rank
      // when the character is not a member yet, as the engine's OpPCRaiseRank does.
      const f = (m[1] ?? m[2] ?? npc?.faction ?? '').toLowerCase();
      if (f) state.faction.set(f, state.faction.has(f) ? state.faction.get(f) + 1 : 1);
    } else if ((m = /^(?:(?:"([^"]+)"|([\w'-]+))\s*->\s*)?(moddisposition|setdisposition)\s*,?\s*(-?\d+)\s*$/i.exec(line))) {
      // OT3-882: a line's disposition change sticks to its target (the speaker by default).
      const who = (m[1] ?? m[2] ?? npc?.id ?? '').toLowerCase();
      const n = Number(m[4]);
      if (who && who !== 'player') {
        const base = (npcs?.get(who) ?? (npc?.id === who ? npc : null))?.disposition ?? 50;
        state.disp.set(who, m[3].toLowerCase() === 'moddisposition' ? (state.disp.get(who) ?? 0) + n : n - base);
      }
    }
  }
}

export const speakerFits = (npc, info, extra) => {
  if (!npc || npc.corpse) return false;
  if (info.actor && info.actor !== npc.id) return false;
  if (info.faction && (npc.faction !== info.faction || (info.rank ?? -1) > npc.rank)) return false;
  if (extra?.race && extra.race !== npc.race) return false;
  if (extra?.cls && extra.cls !== npc.cls) return false;
  if (extra && extra.sex === 0 && npc.female) return false;
  if (extra && extra.sex === 1 && !npc.female) return false;
  for (const c of info.conds.map(decodeCond)) {
    // The engine never makes the comparison here (filter.cpp Type_Inverted): "Not ID therana = 0" means
    // "not Therana" as "= 1" does. Read as "is Therana" it sent rules_telvanni to the one Telvanni who
    // never answers it, and town_sadrith 15 to Uleni Heleran.
    if (c.kind === 'notId' && npc.id === c.name) return false;
    if (c.kind === 'notFaction' && npc.faction === c.name) return false;
    if (c.kind === 'notClass' && npc.cls === c.name) return false;
    if (c.kind === 'notRace' && npc.race === c.name) return false;
    // "Not Local NoLore = 0" (2,641 lines) is false for whoever declares NoLore (790 people): the engine
    // negates the whole local test (filter.cpp Function_NotLocal).
    if (c.kind === 'notLocal' && npc.scriptText && declaresLocal(npc.scriptText, c.name) && compare(0, c.cmp, c.value)) return false;
  }
  return true;
};

/** `endings`: also a plan ("<quest>+<stage>") for each stage only another way through a quest reaches. */
export function buildPlans(files, { quests: questRe = null, pc = DEFAULT_PC, endings = false } = {}) {
  const db = load(files);
  const ex = loadExtras(files);
  // The engine's INFO order (OT3-882; load() keeps the file order: a later file's new INFO went to
  // the end of its dialogue, wherever its PNAM puts it).
  for (const [id, d] of db.dials) {
    const o = ex.order.get(id);
    if (!o) continue;
    const sorted = new Map();
    for (const iid of o.list) if (d.infos.has(iid)) sorted.set(iid, d.infos.get(iid));
    for (const [iid, inf] of d.infos) if (!sorted.has(iid)) sorted.set(iid, inf);
    d.infos = sorted;
  }
  const loadOrder = files.map((f) => f.replace(/^.*[\\/]/, ''));
  const expOf = (fi) => (fi === undefined ? 'unknown' : String(loadOrder[fi] ?? '').replace(/\.(esm|esp|omwaddon)$/i, '').toLowerCase());

  // Where every placed NPC stands (first ref), and a door/object to run a script line on per cell.
  const placedAt = new Map();
  for (const [refKey, p] of db.placed) if (ex.npcs.has(p.id) && !placedAt.has(p.id)) placedAt.set(p.id, { cell: p.cell, pos: (p.pos ?? [0, 0, 0]).map((n) => Math.round(n)), refKey });
  // Where a creature a `dead` seam names stands (OT3-871): with NPCs only, the seam for Hunger
  // (fg_hungerloose), the cave rats (fg_rathunt), Dagoth Hlevul and Fyr's corprus stalkers had no
  // cell, so the runner killed nothing in the speaker's cell and the Dead filter read 0.
  const victimAt = new Map(placedAt);
  for (const [refKey, p] of db.placed) if (ex.creatures.has(p.id) && !victimAt.has(p.id)) victimAt.set(p.id, { cell: p.cell, pos: (p.pos ?? [0, 0, 0]).map((n) => Math.round(n)), refKey });
  // Every placed body of an actor (OT3-884): FG_RatHunt's three cave rats stand one in Drarayne
  // Thelas' house and two in her storage, so a seam that must kill n of them names each spot.
  const victimSpots = new Map();
  for (const [refKey, p] of db.placed) {
    if (!ex.npcs.has(p.id) && !ex.creatures.has(p.id)) continue;
    if (!victimSpots.has(p.id)) victimSpots.set(p.id, []);
    victimSpots.get(p.id).push({ cell: p.cell, pos: (p.pos ?? [0, 0, 0]).map((n) => Math.round(n)), refKey });
  }
  // Each actor's own script (OT3-871: a local seam the script recomputes every frame cannot hold).
  const scriptOf = new Map();
  const selfShown = new Map(); // script -> journalPresence
  for (const [sid, objs] of db.attached) for (const o of objs) scriptOf.set(o, sid);
  // MOVES (OT3-871): a line or a script that PositionCells an NPC sends the later steps to the new
  // spot. Caius's "orders" (A1_10) puts Mehra Milo in the Ministry of Truth's holding cells;
  // vivecArenaScript puts Bolvyn Venim in the Arena Pit once B5_VenimHort is 30.
  const cellKey = (name, pos) => {
    const k = String(name ?? '').toLowerCase();
    if (k && db.interiors.has(k)) return k;
    return `${Math.floor(pos[0] / 8192)},${Math.floor(pos[1] / 8192)}`;
  };
  const scriptMoves = [];
  for (const text of db.scripts.values()) {
    const several = new Map(); // CO_9: ColonyReportTimer puts Carnius Magius at one of three places
    for (const mv of movesIn(text, cellKey)) {
      if (!placedAt.has(mv.npc)) continue;
      if (!mv.any) { scriptMoves.push(mv); continue; }
      const one = several.get(mv.npc);
      if (one) one.spots.push({ cell: mv.cell, pos: mv.pos });
      else { several.set(mv.npc, { npc: mv.npc, cell: mv.cell, pos: mv.pos, conds: mv.conds, spots: [{ cell: mv.cell, pos: mv.pos }] }); scriptMoves.push(several.get(mv.npc)); }
    }
  }
  // Who puts a victim the data places nowhere into the world: a script (Navil Ienith's death brings
  // his brother) or a line (the pack rats Rerlas Mon sells).
  const broughtBy = (id) => {
    const re = new RegExp(`\\bplaceatpc\\s*,?\\s*"?${id.replace(/[^\w]/g, '\\$&')}"?`, 'i');
    for (const [sid, text] of db.scripts) {
      const owner = re.test(text) && (db.attached.get(sid) ?? []).find((o) => victimAt.has(o));
      if (owner) return { ...victimAt.get(owner), by: owner };
    }
    return { bring: true };
  };
  /** A result's journal, globals, items and factions, then its moves and the script moves its journal now gates. */
  const applyLine = (state, text, npc = null) => {
    applyResult(state, text, npc, ex.npcs);
    // What a line does to its speaker's own locals ("Set Companion to 1": Calvus Horatius is hired
    // already the next time) and to who is there ("Odral Helvi"->Disable).
    const own = npc && db.scripts.get(scriptOf.get(npc.id));
    let depth = 0;
    for (const raw of String(text ?? '').split(/\r?\n/)) {
      const line = raw.replace(/;.*$/, '').trim();
      if (/^if\b/i.test(line)) depth++; else if (/^endif\b/i.test(line)) depth--;
      if (depth > 0) continue;
      let m;
      if (own && (m = /^set\s+(\w+)\s+to\s+(-?[\d.]+)$/i.exec(line)) && !state.globals.has(m[1].toLowerCase()) && declaresLocal(own, m[1])) state.locals.set(`${npc.id}:${m[1].toLowerCase()}`, Number(m[2]));
      else if ((m = /^(?:(?:"([^"]+)"|([\w'-]+))\s*->\s*)?(enable|disable)$/i.exec(line))) {
        const who = (m[1] ?? m[2] ?? npc?.id ?? '').toLowerCase();
        if (m[3].toLowerCase() === 'disable') state.off.add(who); else { state.off.delete(who); state.hidden.delete(who); }
      }
    }
    for (const mv of movesIn(text, cellKey)) if (placedAt.has(mv.npc) && !mv.conds.length) state.moved.set(mv.npc, { cell: mv.cell, pos: mv.pos });
    settleMoves(state);
  };
  function settleMoves(state) {
    for (const mv of scriptMoves) {
      if (state.dead.has(mv.npc) || !mv.conds.length) continue;
      if (mv.conds.every((c) => compare(state.journal.get(c.quest) ?? 0, c.cmp, c.value))) state.moved.set(mv.npc, { cell: mv.cell, pos: mv.pos, ...(mv.spots ? { spots: mv.spots } : {}) });
    }
  }
  /** What the script that turns a death into the stage also tests (OT3-871): `follower`, the NPC
   *  it runs on when it acts only while that NPC follows (GetCurrentAiPackage == 3: ulyneFollow
   *  writes FG_Vas 70 when Daris Adram is dead AND Ulyne Henim follows the player), and `pcCell`,
   *  a GetPCCell the player must stand in (bolvynScript: B5_VenimHort 50 only in the Arena Pit,
   *  RedoranMurdered anywhere else). */
  function killNeeds(kill) {
    const text = String(db.scripts.get(kill.script) ?? '').replace(/;.*$/gm, '');
    const out = {};
    const owner = (db.attached.get(kill.script) ?? []).find((o) => ex.npcs.has(o));
    if (owner && owner !== kill.actor && /getcurrentaipackage\s*==\s*3\b/i.test(text)) out.follower = owner;
    // OT3-884: a script that ForceGreetings once it wrote the stage (ulyneFollow: Journal FG_Vas 70,
    // then ForceGreeting) plays its owner's greeting on the spot, and that greeting's line moves the
    // journal on (Ulyne's "We have done what we came to do": FG_Vas 80) before the runner looks.
    if (owner && owner !== kill.actor && /\bforcegreeting\b/i.test(text)) out.forceGreets = owner;
    // bolvynScript's shape: `if ( GetPCCell "X" == 0 )` around an OnDeath that writes something
    // else (a prefix of the cell name, as GetPCCell matches: "Vivec, Arena").
    const pc = /getpccell\s*,?\s*"([^"]+)"\s*==\s*0/i.exec(text);
    if (pc && /\bondeath\b/i.test(text)) out.pcCell = pc[1].toLowerCase();
    return out;
  }
  /** The locals a script a line starts sets to 0 and counts again from the soul gems carried (Llunela
   *  Hleran's greeting starts StrongSoulCheck, "ash ghoul" SkinkSoul1): a value written from outside is
   *  gone before the line is asked, so the gems themselves are the seam. "npc:local" -> { id, n }. */
  let gemLocals = null;
  function gemsCounted() {
    if (gemLocals) return gemLocals;
    gemLocals = new Map();
    for (const [sid, text] of db.scripts) {
      if ((db.attached.get(sid) ?? []).length) continue;
      const asks = [...String(text).replace(/;.*$/gm, '').matchAll(/hassoulgem\s*,?\s*"([^"]+)"\s*>\s*(\d+)/gi)];
      if (!asks.length) continue;
      for (const st of statements(text, db.globals)) {
        const m = st.op === 'set' && !st.asked.length && !st.unsure && st.args[1] === '0' && /^"?([^".]+)"?\.(\w+)$/.exec(st.args[0]);
        if (m) gemLocals.set(`${m[1]}:${m[2]}`, { id: asks[0][1].toLowerCase(), n: Number(asks[0][2]) + 1 });
      }
    }
    return gemLocals;
  }
  /** What a death also sets, in the victim's own script: another person's local or a global (Denegor's
   *  sets hession.HessDeath), where nothing but the death and its own unset locals is asked. */
  function deathSets(state, id) {
    const text = db.scripts.get(scriptOf.get(id));
    if (!text || !/\bondeath\b/i.test(text)) return;
    for (const st of statements(text, db.globals, { returns: true })) {
      if (st.op !== 'set' || st.args.length !== 2 || !/^-?[\d.]+$/.test(st.args[1]) || !st.unsure?.some((t) => /^ondeath\s*=+\s*1$/.test(t))) continue;
      if (!st.unsure.every((t) => { const m = /^(\w+)\s*=+\s*([01])$/.exec(t); return m && (m[1] === 'ondeath' ? m[2] === '1' : m[2] === '0' && declaresLocal(text, m[1])); })) continue;
      if (!st.asked.every(([key, cmp, v]) => compare(standing(state, key), cmp, v))) continue;
      const m = /^"?([^".]+)"?\.(\w+)$/.exec(st.args[0]);
      if (m) { state.locals.set(`${m[1]}:${m[2]}`, Number(st.args[1])); state.fixed.add(`${m[1]}:${m[2]}`); }
      else if (db.globals.has(st.args[0])) state.globals.set(st.args[0], Number(st.args[1]));
    }
  }
  /** What the character reads now for a key of askedKey. */
  const standing = (s, key) => {
    const name = key.slice(2);
    return { j: () => s.journal.get(name) ?? 0, d: () => (s.dead.has(name) ? s.kills.get(name) ?? 1 : 0), i: () => s.items.get(name) ?? 0, f: () => s.faction.get(name) ?? 0, g: () => s.globals.get(name) ?? 0 }[key[0]]();
  };
  /** What the script that turns a death into stage `stage` of `quest` asks besides the death (WritAlen: the
   *  writ, TR08_Hlaalu >= 70; colonyAlfbrand: the rest of the camp dead), as { seams, sim, activate }; null
   *  when this quest stands where the script does not write it. */
  function killGuards(kill, quest, stage, state) {
    let best = null, seen = false;
    const text = db.scripts.get(kill.script), all = statements(text, new Map([...db.globals, ['gamehour', 0]]), { returns: true });
    // A local of the script's own stands for what sets it (dilbornScript's "control == 2": three other
    // deaths), and what takes it away first must not hold (a book never asked about: another journal).
    const behind = (st) => (st.unsure ?? []).flatMap((t) => {
      const m = /^(\w+)\s*=+\s*([1-9]\d*)$/.exec(t);
      if (!m || m[1] === 'ondeath' || !declaresLocal(text, m[1])) return [];
      const sets = all.filter((x) => x.op === 'set' && x.args[0] === m[1]), by = sets.find((x) => x.args[1] === m[2]);
      const first = all.slice(0, all.indexOf(st)).filter((x) => sets.includes(x) && x.args[1] !== m[2] && x.unsure?.includes(t) && x.asked.length === 1);
      return [...(by?.asked ?? []), ...first.map(({ asked: [[k, c, v]] }) => [k, NOT[c], v])];
    });
    for (const st of all) {
      if (st.op !== 'journal' || st.args[0] !== quest || Number(st.args[1]) !== stage) continue;
      seen = true;
      const sim = cloneState(state), seams = [];
      const asked = [...st.asked, ...behind(st)], hours = asked.filter(([k]) => k === 'g:gamehour');
      if (hours.length) { // anoScript: dead by night 60, by day 70
        const h = [22, 12, 2, 8, 18].find((x) => hours.every(([, c, v]) => compare(x, c, v)));
        if (h === undefined) continue;
        seams.push({ k: 'hour', value: h });
      }
      const ok = asked.every(([key, cmp, v]) => {
        if (key === 'g:gamehour') return true;
        const name = key.slice(2), own = key === `d:${kill.actor}`, cur = standing(sim, key);
        if (compare(own ? cur + 1 : cur, cmp, v)) return true;
        const want = satisfying(cmp, v), n = own ? want - 1 : want;
        if (want === null || n <= cur || key === `j:${quest}`) return false;
        const spots = n > 1 ? victimSpots.get(name) ?? [] : [];
        const seam = { j: { k: 'journal', quest: name, value: n }, g: { k: 'global', name, value: n }, i: { k: 'item', id: name, n: n - cur }, f: { k: 'faction', id: name, rank: n },
          d: { k: 'dead', npc: name, ...(n > 1 ? { n } : {}), ...(victimAt.get(name) ?? { bring: true }), ...(sim.moved.get(name) ?? {}), ...(spots.length > 1 ? { spots } : {}), ...(enabled.has(name) ? { hidden: true } : {}) } }[key[0]];
        seams.push(seam);
        applySeam(sim, seam);
        return true;
      });
      const led = (st.unsure ?? []).map((t) => /^(\w+)\s*=+\s*1$/.exec(t)?.[1]).find((n) => n && all.some((x) => x.op === 'set' && x.args[0] === n && x.args[1] === '1' && x.unsure?.some((t) => /^getcurrentaipackage\s*=+\s*3$/.test(t))));
      if (ok && (!best || seams.length < best.seams.length)) best = { seams, sim, ...(led ? { led } : {}), ...(st.unsure?.some((t) => /^onactivate\s*=+\s*1$/.test(t)) ? { activate: true } : {}) };
    }
    return best ?? (seen ? null : { seams: [], sim: cloneState(state) });
  }
  /** True when `script` writes stage `stage` of `quest` only at a death: no waiting brings it. */
  const deathOnly = (script, quest, stage) => {
    const at = statements(db.scripts.get(script), db.globals).filter((x) => x.op === 'journal' && x.args[0] === quest && Number(x.args[1]) === stage);
    return at.length > 0 && at.every((x) => x.unsure?.some((t) => /^ondeath\s*=+\s*1$/.test(t)));
  };
  /** The victims of `seams` the game hides from the start (Startup: "Arsyn Salas"->Disable) come out by the
   *  line that enables them, when this character can hear it now: a `talk` seam before the first of them.
   *  Else the runner enables them (`hidden`). */
  function bringOut(seams, state) {
    const sim = cloneState(state), out = [];
    for (const x of seams) {
      if (x.k === 'dead' && sim.hidden.has(x.npc)) {
        const met = meet(x.npc, sim);
        if (met) { out.push(met); applyLine(sim, infoById.get(met.expectInfo).result, ex.npcs.get(met.npc)); }
        else x.hidden = true;
      }
      out.push(x);
      applySeam(sim, x);
    }
    return out;
  }
  function meet(id, sim) {
    for (const x of enabledBy.get(id) ?? []) {
      const dial = infoDial.get(x.id), npc = x.actor && ex.npcs.get(x.actor);
      if (!npc || npc.corpse || !placedAt.has(npc.id) || sim.dead.has(npc.id) || sim.hidden.has(npc.id) || (dial.type !== 0 && dial.type !== 2)) continue;
      if (x.conds.map(decodeCond).some((c) => c.kind === 'func' && c.fn === 50) || seamsFor(x, sim, npc)?.length !== 0) continue;
      if (dial.type === 2 ? greetingFor(npc, sim)?.info !== x : shadows(dial, x, npc, sim).length) continue;
      const at = whereIs(npc.id, sim);
      return { k: 'talk', npc: npc.id, cell: at.cell, pos: at.pos, topic: dial.type === 2 ? null : dial.id, expectInfo: x.id };
    }
    return null;
  }
  /** Where an actor stands for this character now: moved, else placed. */
  const whereIs = (id, state) => state?.moved.get(id) ?? victimAt.get(id);
  const cells = {};
  const cellRow = (key) => {
    if (cells[key]) return cells[key];
    const c = db.cells.get(key);
    cells[key] = { name: c?.name ?? key, interior: db.interiors.has(key), via: null, viaPos: null };
    return cells[key];
  };
// A thing a script can switch off comes last: the Raven Rock mine door (ColonyState) and the broken door of
  // Thirsk were no ref at all for the characters that stood beside them (co_7, co_9, bm_meadhall: 90 s each).
  const switched = new Set([...db.scripts.values(), ...[...ex.infos.values()].map((x) => x.result)].flatMap((t) => [...String(t ?? '').replace(/;.*$/gm, '').matchAll(/"?([^"\n]+?)"?\s*->\s*(?:disable|setdelete)\b/gi)].map((m) => m[1].trim().toLowerCase())));
  const viaRank = (id) => (ex.npcs.has(id) || ex.creatures.has(id) ? 3 : db.kinds.get(id) === 'DOOR' ? 0 : FIXED.has(db.kinds.get(id)) ? 1 : db.kinds.has(id) ? 2 : 2.5) + (scriptOf.has(id) || switched.has(id) ? 4 : 0);
  const viaBest = new Map();
  for (const p of db.placed.values()) {
    // OT3-891: never a hidden marker. The engine leaves them out of every Lua object list
    // (mwlua/objectlists.cpp, Misc::ResourceHelpers::isHiddenMarker), so the runner's mwscript:
    // hook finds no ref of one: Pelagiad's via was prisonmarker ("nearestContentRef prisonmarker:
    // none of 9 cells; saw []"), and A1_SleepersAwake 5 never left 0,-7 for Caius's house.
    if (!p.cell || p.id.includes(':') || HIDDEN_MARKERS.has(p.id)) continue;
    const r = viaRank(p.id), cur = viaBest.get(p.cell);
    if (!cur || r < cur.r) viaBest.set(p.cell, { r, id: p.id, pos: p.pos });
  }

  // Every NPC that can speak a filtered INFO, by faction (the common filter), lazily.
  const npcsByFaction = new Map();
  for (const n of ex.npcs.values()) {
    if (!placedAt.has(n.id)) continue;
    const k = n.faction ?? '';
    if (!npcsByFaction.has(k)) npcsByFaction.set(k, []);
    npcsByFaction.get(k).push(n);
  }
  const allPlaced = [...ex.npcs.values()].filter((n) => placedAt.has(n.id));
  function speakerFor(info, nearCell) {
    const extra = ex.infos.get(info.id);
    if (info.actor) {
      if (ex.creatures.has(info.actor)) return { creature: true };
      const n = ex.npcs.get(info.actor);
      return n && placedAt.has(n.id) && speakerFits(n, info, extra) ? n : null;
    }
    const pool = info.faction ? (npcsByFaction.get(info.faction) ?? []) : allPlaced;
    const fits = pool.filter((n) => speakerFits(n, info, extra) && (!info.cell || placedAt.get(n.id).cell.startsWith(info.cell)));
    if (!fits.length) return null;
    fits.sort((x, y) => (placedAt.get(x.id).cell === nearCell ? 0 : 1) - (placedAt.get(y.id).cell === nearCell ? 0 : 1)
      || (db.interiors.has(placedAt.get(x.id).cell) ? 0 : 1) - (db.interiors.has(placedAt.get(y.id).cell) ? 0 : 1)
      || x.id.localeCompare(y.id));
    return fits[0];
  }

  // Who sets each stage.
  const setters = new Map(); // "q:i" -> [{ src:'info', dial, info } | { src:'script', script }]
  const addSetter = (q, i, s) => { const k = `${q}:${i}`; if (!setters.has(k)) setters.set(k, []); setters.get(k).push(s); };
  const infoDial = new Map();
  const infoById = new Map();
  for (const d of db.dials.values()) {
    for (const inf of d.infos.values()) {
      infoDial.set(inf.id, d);
      infoById.set(inf.id, inf);
      if (d.type === 4 || !inf.result) continue;
      for (const s of parseScript(inf.result).stagesSet) addSetter(s.quest, s.index, { src: 'info', dial: d, info: inf });
    }
  }
  // Who some script or dialogue line Enables (OT3-865): such an NPC may be disabled until that
  // line runs (the Cavern of the Incarnate's ghosts: the Moon-and-Star's MoonAndStar script), so a
  // step that stands beside it says so and the runner may enable it as a seam when it is not seen.
  const enabled = new Set(), enabledBy = new Map(); // who some line enables -> the lines
  for (const text of db.scripts.values()) for (const id of enabledRefs(text)) enabled.add(id);
  for (const d of db.dials.values()) for (const inf of d.infos.values()) for (const id of enabledRefs(inf.result)) { enabled.add(id); if (!enabledBy.has(id)) enabledBy.set(id, []); enabledBy.get(id).push(inf); }
  db.hiddenAtStart = hiddenAtStart(db, ex);
  const killSet = new Map(); // "q:i" -> { actor, script }
  for (const [id, text] of db.scripts) {
    for (const s of parseScript(text).stagesSet) addSetter(s.quest, s.index, { src: 'script', script: id });
    const own = (db.attached.get(id) ?? []).find((o) => ex.npcs.has(o) || ex.creatures.has(o));
    for (const k of killStages(text, own)) if (!killSet.has(`${k.quest}:${k.index}`)) killSet.set(`${k.quest}:${k.index}`, { actor: k.actor, script: id });
  }

  /** How an NPC feels about the character now (OT3-882): the engine's derived disposition with
   *  the faction term for the factions this character is in, plus what seams and played lines
   *  added to the base; clamped to 0..100 as the dialogue filter reads it. */
  function dispositionOf(npc, state, clamp = true) {
    const x = estimatedDisposition(npc, pc, { ranks: state.faction, expelled: state.expelled, reactions: ex.reactions, gmst: ex.gmst }) + (state.disp.get(npc.id) ?? 0);
    return clamp ? Math.max(0, Math.min(100, Math.trunc(x))) : x;
  }
  // Conditions the simulated character fails, as seams; null when one can never be met.
  function seamsFor(info, state, npc) {
    const seams = [];
    const extra = ex.infos.get(info.id);
    for (const c of info.conds.map(decodeCond)) {
      if (c.kind === 'journal') {
        const cur = state.journal.get(c.name) ?? 0;
        if (compare(cur, c.cmp, c.value)) continue;
        const v = satisfying(c.cmp, c.value);
        if (v === null || v < cur) return null; // a journal never goes back (co_11 20: CO_10 at 100, after 110 for the other side)
        seams.push({ k: 'journal', quest: c.name, value: v });
      } else if (c.kind === 'global') {
        if (/^random/.test(c.name)) continue; // Main rolls it every frame: the runner asks again
        const cur = state.globals.get(c.name) ?? 0;
        if (compare(cur, c.cmp, c.value)) continue;
        const v = satisfying(c.cmp, c.value);
        if (v === null) return null;
        seams.push({ k: 'global', name: c.name, value: v });
      } else if (c.kind === 'item') {
        const cur = state.items.get(c.name) ?? 0;
        if (compare(cur, c.cmp, c.value)) continue;
        const v = satisfying(c.cmp, c.value);
        if (v === null || v < cur) seams.push({ k: 'unsupported', what: `item ${c.name} ${c.cmp} ${c.value} (have ${cur})` });
        else seams.push({ k: 'item', id: c.name, n: v - cur });
      } else if (c.kind === 'dead') {
        const cur = state.dead.has(c.name) ? state.kills.get(c.name) ?? 1 : 0; // the rats of EB_Pest: ten of them
        if (compare(cur, c.cmp, c.value)) continue;
        const n = satisfying(c.cmp, c.value);
        const spots = n > 1 && !state.moved.has(c.name) ? victimSpots.get(c.name) ?? [] : [];
        if (n >= 1) seams.push({ k: 'dead', npc: c.name, ...(n > 1 ? { n } : {}), ...(victimAt.get(c.name) ?? broughtBy(c.name)), ...(state.moved.get(c.name) ?? {}), ...(spots.length > 1 ? { spots } : {}) }); // n: "dead rat_cave_fgrh >= 3"
        else seams.push({ k: 'unsupported', what: `${c.name} must be alive` });
      } else if (c.kind === 'local' || c.kind === 'notLocal') {
        if (c.kind === 'notLocal') continue; // "the speaker has no such local": a speaker filter
        const own = npc && scriptOf.get(npc.id);
        const gems = npc && gemsCounted().get(`${npc.id}:${c.name}`);
        if (gems && satisfying(c.cmp, c.value) >= 1 && !compare(state.locals.get(`${npc.id}:${c.name}`) ?? 0, c.cmp, c.value)) { seams.push({ k: 'soul', ...gems, npc: npc.id, name: c.name, value: satisfying(c.cmp, c.value) }); continue; }
        // A speaker whose script has no such local never passes the filter (the engine's Local
        // select fails without one): Drarayne Girith carries no script, so her sleeper greeting
        // is not hers to give (OT3-871).
        if (npc && !declaresLocal(own && db.scripts.get(own), c.name)) return null;
        const clocked = own && recomputedByClock(db.scripts.get(own), c.name);
        // Hourly: the frame's value follows the hour alone (rolfScript's rolftime follows its own
        // last value, which the simulation cannot see: judged as a plain local, as before).
        const hourly = clocked && hourlyLocal(db.scripts.get(own), c.name);
        if (hourly && state.hour !== undefined && compare(clockValueAt(db.scripts.get(own), c.name, state.hour), c.cmp, c.value)) continue;
        if (!hourly && compare(state.locals.get(`${npc?.id}:${c.name}`) ?? 0, c.cmp, c.value)) continue; // a fresh local reads 0
        if (npc && state.fixed.has(`${npc.id}:${c.name}`)) return null;
        const v = satisfying(c.cmp, c.value) ?? (c.cmp === 'lt' ? Math.ceil(c.value) - 1 : c.cmp === 'le' ? c.value : null);
        const hour = hourly ? clockHourFor(db.scripts.get(own), c.name, c.cmp, c.value) : null;
        if (hour !== null) {
          // OT3-888 (A1_SleepersAwake): sleeperScript sets sleeperOn every frame from GameHour (1
          // only outside 6..18), so a seam that writes the local is undone on the next frame. The
          // character's own clock is moved there instead (an `hour` seam: the runner rests to it),
          // and the script itself writes the local the line wants.
          seams.push({ k: 'hour', value: hour, why: `local ${c.name} ${c.cmp} ${c.value}: ${own} sets it from GameHour` });
        } else if (clocked) {
          seams.push({ k: 'unsupported', what: `local ${c.name} ${c.cmp} ${c.value}: ${own} recomputes it from GameHour` });
        } else seams.push(v === null ? { k: 'unsupported', what: `local ${c.name} ${c.cmp} ${c.value}` } : { k: 'local', npc: npc?.id, name: c.name, value: v });
      } else if (c.kind === 'func') {
        const v = satisfying(c.cmp, c.value);
        if (c.fn === 50) continue; // Choice: the path
        if (c.fn === 39) { // PcExpelled (from the speaker's faction)
          const fac = npc?.faction ?? info.faction;
          const want = v >= 1;
          if (want === state.expelled.has(fac)) continue;
          if (want) seams.push({ k: 'expel', faction: fac });
          else seams.push({ k: 'unsupported', what: `not expelled from ${fac}` });
        } else if (c.fn === 46) { // SameFaction
          const fac = npc?.faction ?? info.faction;
          if ((v >= 1) === state.faction.has(fac)) continue;
          if (v >= 1) seams.push({ k: 'faction', id: fac, rank: 1 });
          else seams.push({ k: 'unsupported', what: `not a member of ${fac}` });
        } else if (c.fn === 6) { // PcLevel
          if (compare(1, c.cmp, c.value)) continue;
          seams.push(v === null ? { k: 'unsupported', what: `PC level ${c.cmp} ${c.value}` } : { k: 'level', value: Math.max(1, v) });
        } else if (c.fn === 10) { // PC Strength
          if (compare(40, c.cmp, c.value)) continue;
          seams.push(v === null ? { k: 'unsupported', what: `PC strength ${c.cmp} ${c.value}` } : { k: 'attribute', id: 'strength', value: v });
        } else if (c.fn >= 11 && c.fn <= 37) { // PC skills, Block (11) to Hand-to-hand (37)
          if (compare(5, c.cmp, c.value)) continue;
          seams.push(v === null ? { k: 'unsupported', what: `PC ${SKILLS[c.fn - 11]} ${c.cmp} ${c.value}` } : { k: 'skill', id: SKILLS[c.fn - 11], value: v });
        } else if (c.fn >= 51 && c.fn <= 57) { // PC attributes after Strength
          const id = ATTRIBUTES[c.fn - 50];
          if (compare(40, c.cmp, c.value)) continue;
          seams.push(v === null ? { k: 'unsupported', what: `PC ${id} ${c.cmp} ${c.value}` } : { k: 'attribute', id, value: v });
        } else if ((c.fn === 38 || c.fn === 44 || c.fn === 45) && (c.fn === 38 || npc)) {
          // PcGender (1 = female), SameSex, SameRace: what the runner's character IS (OT3-871). No
          // seam changes them, so a line that wants another character is one this one never hears
          // (B7_DrathaHort 5 is the same-sex line of Raven Omayn, B7_AryonHort 50 the other-sex one).
          const lhs = c.fn === 38 ? (pc.female ? 1 : 0) : c.fn === 44 ? (npc.female === pc.female ? 1 : 0) : (npc.race === pc.race ? 1 : 0);
          if (!compare(lhs, c.cmp, c.value)) return null;
        } else if (c.fn === 63 && npc) {
          // TalkedToPC (OT3-882): the engine reads it once, when the conversation starts, so it is
          // 0 for every line of the first conversation with this NPC and 1 after.
          if (!compare(state.talked.has(npc.id) ? 1 : 0, c.cmp, c.value)) return null;
        } else if (c.fn === 38 || c.fn === 44 || c.fn === 45 || c.fn === 63) {
          // TalkedToPc (or a speaker-less sex/race test): what the greeting just did; the run decides.
          seams.push({ k: 'requires', what: `function #${c.fn} ${c.cmp} ${c.value}` });
        } else if (c.fn === 60) { // PcVampire (OT3-2378)
          if (compare(state.globals.get('pcvampire') === 1 ? 1 : 0, c.cmp, c.value)) continue;
          // The clan the line names, else the speaker's own, else any.
          const named = info.conds.map(decodeCond).find((d) => d.kind === 'global' && d.name === 'vampclan' && d.cmp === 'eq')?.value;
          const clan = CLANS[named - 1] ?? CLANS.find((x) => String(npc?.faction ?? '').includes(x)) ?? CLANS[0];
          if (v >= 1 && !(state.globals.get('pcvampire'))) seams.push({ k: 'vampire', clan });
          else seams.push({ k: 'unsupported', what: `function #60 ${c.cmp} ${c.value}` }); // nothing here cures one
        } else if (c.fn === 61 && npc) { // the speaker's level: 10 and more turn a vampire away
          if (!compare(npc.level ?? 1, c.cmp, c.value)) return null;
        } else if (c.fn === 42) { // what the character's clothes are worth (hh_crassius: nothing on)
          if (compare(state.clothes ?? PLAIN_CLOTHES, c.cmp, c.value)) continue;
          seams.push(v === null ? { k: 'unsupported', what: `clothes worth ${c.cmp} ${c.value}` } : { k: 'clothes', value: v });
        } else if (c.fn === 5) { // PcReputation
          if (compare(0, c.cmp, c.value)) continue;
          seams.push(v === null ? { k: 'unsupported', what: `PC reputation ${c.cmp} ${c.value}` } : { k: 'pcreputation', value: v });
        } else if (c.fn === 2) { // RankRequirement: the faction's next rank (rank seams are the rank plans' business)
          const fac = npc?.faction ?? info.faction, rank = Math.max(state.faction.get(fac) ?? 0, (extra?.pcRank ?? -1) + 1, info.pcFaction ? 1 : 0);
          if (compare(state.able.get(fac) === rank ? 3 : 0, c.cmp, c.value)) continue;
          const need = v === 3 ? ex.factions.get(fac)?.ranks[rank] : null, f = ex.factions.get(fac);
          if (!need) { if (c.value >= 3) seams.push({ k: 'unsupported', what: `RankRequirement ${c.value}` }); else return null; continue; }
          seams.push({ k: 'attribute', id: ATTRIBUTES[f.attributes[0]], value: need.attr1 }, { k: 'attribute', id: ATTRIBUTES[f.attributes[1]], value: need.attr2 },
            ...f.skills.slice(0, 3).map((x, i) => ({ k: 'skill', id: SKILLS[x], value: i === 0 ? need.primary : need.favoured })),
            { k: 'reputation', faction: fac, value: need.reputation, rank });
        } else if ([0, 1, 3, 4, 5, 7, 8, 9, 38, 40, 41, 43, 44, 45, 47, 48, 49, 58, 59, 60, 61, 62, 63, 64, 65, 66, 67, 68, 69, 70, 71, 72, 73].includes(c.fn)) {
          // State a fresh, healthy, unwanted character of either sex usually meets (health, crime,
          // disease, weather, the speaker's own state): judged at run time, listed for the reader.
          const easy = EASY_FN;
          if (easy[c.fn] !== undefined && compare(easy[c.fn], c.cmp, c.value)) continue;
          seams.push({ k: 'unsupported', what: `function #${c.fn} ${c.cmp} ${c.value}` });
        } else seams.push({ k: 'unsupported', what: `function #${c.fn} ${c.cmp} ${c.value}` });
      }
    }
    if (info.pcFaction) {
      const want = Math.max(1, (extra?.pcRank ?? -1) + 1);
      if ((state.faction.get(info.pcFaction) ?? 0) < want) seams.push({ k: 'faction', id: info.pcFaction, rank: want });
    } else if ((extra?.pcRank ?? -1) >= 0) {
      // A PC rank with no PC faction: the speaker's faction (the engine's testPlayer).
      const fac = npc?.faction ?? info.faction;
      if (!fac) return null;
      if ((state.faction.get(fac) ?? 0) < extra.pcRank + 1) seams.push({ k: 'faction', id: fac, rank: extra.pcRank + 1 });
    }
    const bitten = seams.find((x) => x.k === 'vampire');
    if (bitten) for (let i = seams.length - 1; i >= 0; i--) if (seams[i].k === 'global' && (seams[i].name === 'pcvampire' || (seams[i].name === 'vampclan' && CLANS[seams[i].value - 1] === bitten.clan))) seams.splice(i, 1); // the turning sets them
    if (npc && extra && extra.disposition > dispositionOf(npc, state)) {
      // The runner's seam is ModDisposition by `value`: enough to lift even a base below 0.
      seams.push({ k: 'disposition', npc: npc.id, value: Math.max(extra.disposition, Math.ceil(extra.disposition - dispositionOf(npc, state, false))) });
    }
    return seams;
  }
  // The opener chains of a choice INFO: [[{ info, n }...]], each ending at `info` (at most 12).
  function choicePaths(dial, info, depth = 0) {
    const ch = info.conds.map(decodeCond).find((c) => c.kind === 'func' && c.fn === 50);
    if (!ch) return [[{ info, n: null }]];
    if (depth > 4) return [];
    const list = [...dial.infos.values()];
    const at = list.indexOf(info);
    const openers = list.filter((x) => x !== info && choicesOffered(x.result).includes(ch.value) && (!info.actor || !x.actor || x.actor === info.actor));
    openers.sort((x, y) => Math.abs(list.indexOf(x) - at) - Math.abs(list.indexOf(y) - at));
    const out = [];
    for (const o of openers) {
      for (const p of choicePaths(dial, o, depth + 1)) { out.push([...p, { info, n: ch.value }]); if (out.length >= 12) return out; }
    }
    return out;
  }
  // INFOs of the same dialogue, before `info`, that would answer first for this speaker and state.
  // `choice` null: the topic pick, where a line with a Choice filter never answers. A number: the
  // answer to a choice menu, where an earlier line filtering on that same Choice value answers
  // first (OT3-871: Raven Omayn's "Choice 2, not the same sex" line before the plain "Choice 2").
  function shadows(dial, info, npc, state, choice = null, chain = []) {
    const out = [];
    for (const x of dial.infos.values()) {
      if (x === info) break;
      if (!speakerFits(npc, x, ex.infos.get(x.id))) continue;
      const here = whereIs(npc.id, state)?.cell ?? placedAt.get(npc.id)?.cell ?? '';
      if (x.cell && !here.startsWith(x.cell)) continue;
      // "Not Cell": Huleeya's "troublesome fools" for everywhere but the cornerclub he stands in.
      if (here && x.conds.some((c) => { const k = decodeCond(c); return k.kind === 'notCell' && here.startsWith(k.name); })) continue;
      if (!pcFits(x, state, npc)) continue;
      const ch = x.conds.map(decodeCond).filter((c) => c.kind === 'func' && c.fn === 50);
      // An answer is looked up in the whole dialogue: a line that asks for no choice comes first as well
      // when it stands before (Milyn Faram's "journal HT_Odirniran >= 50" Goodbye before his choice 2).
      // (The chain's own opener is left out: the game's files put the answers before it.)
      if (choice !== null && !ch.length && chain.some((l) => l.info === x)) continue;
      if (choice === null ? ch.length > 0 : !ch.every((c) => compare(choice, c.cmp, c.value))) continue;
      const s = seamsFor(x, state, npc);
      if (s && s.length === 0) out.push(x.id);
    }
    return out;
  }
  /** True when the character's factions pass INFO `x`'s PC faction and rank filter (the engine's
   *  testPlayer: rank index >= the INFO's; no PC faction but a rank: the speaker's faction). */
  function pcFits(x, state, npc) {
    const r = ex.infos.get(x.id)?.pcRank ?? -1;
    if (x.pcFaction) return (state.faction.get(x.pcFaction) ?? 0) >= Math.max(1, r + 1);
    if (r >= 0) return !!npc?.faction && (state.faction.get(npc.faction) ?? 0) >= r + 1;
    return true;
  }
  const greetingDials = [...db.dials.values()].filter((d) => d.type === 2).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  /** The greeting `npc` answers with for this state (OT3-882): the engine tries "Greeting 0".."9"
   *  in order and the first line whose filters all hold answers -- before any topic can be asked,
   *  and its result runs. { info } (certain), { uncertain: true } (a line before it depends on
   *  something the plan cannot judge: random100, an unknown function), or null (none, or `stopAt`
   *  reached first). */
  /** The greeting lines `npc` could say to this character, in the engine's order: speaker, cell
   *  and PC faction filters passed, no Choice filter (no choice is pending when a talk starts). */
  function* greetingLines(npc, state) {
    const here = whereIs(npc.id, state)?.cell ?? placedAt.get(npc.id)?.cell ?? '';
    for (const d of greetingDials) {
      for (const x of d.infos.values()) {
        if (!speakerFits(npc, x, ex.infos.get(x.id))) continue;
        if (x.cell && !here.startsWith(x.cell)) continue;
        if (!pcFits(x, state, npc)) continue;
        if (x.conds.some((c) => { const k = decodeCond(c); return k.kind === 'func' && k.fn === 50; })) continue;
        yield { x, d };
      }
    }
  }
  /** OT3-896: the "Hello" voice INFO `npc` says first in `cell` when that line forces the
   *  conversation (result ForceGreeting, filtered on TalkedToPC == 0), else null. Lines another
   *  speaker or cell owns are passed over; a fitting line with no filter at all always answers, so
   *  the search ends there. Lenient on the rest (the NPC's own state, a random roll): a window that
   *  does not open costs the runner nothing, one that opens unexpected spends the first talk. */
  const helloDial = [...db.dials.values()].find((d) => d.type === 1 && d.id === 'hello');
  function helloForceGreet(npc, cell) {
    if (!helloDial) return null;
    for (const x of helloDial.infos.values()) {
      if (!speakerFits(npc, x, ex.infos.get(x.id))) continue;
      if (x.cell && !String(cell ?? '').startsWith(x.cell)) continue;
      const cs = x.conds.map(decodeCond);
      const firstOnly = cs.some((c) => c.kind === 'func' && c.fn === 63 && c.cmp === 'eq' && c.value === 0);
      if (firstOnly && /\bforcegreeting\b/i.test(String(x.result ?? '').replace(/;.*$/gm, ''))) return x.id;
      if (!cs.length) return null;
    }
    return null;
  }
  const endsTalk = (res) =>choicesOffered(res).length > 0 || /^\s*goodbye\b/im.test(String(res ?? '').replace(/;.*$/gm, ''));
  /** Seams that make an earlier greeting line answer instead of `blocker` (OT3-882): Tienius
   *  Delitian says "Excuse me" and Goodbye to everyone until TR_DBHunt is 100, when his plain line
   *  answers first. The line needing the fewest seams, all journal stages of other quests, items or
   *  globals, whose own result neither ends the talk nor opens a choice. */
  function promotion(blocker, npc, state, chain, questId) {
    let best = null;
    for (const { x } of greetingLines(npc, state)) {
      if (x === blocker) break;
      if (endsTalk(x.result)) continue;
      const s = seamsFor(x, state, npc);
      if (!s || !s.length || s.some((m) => !['journal', 'item', 'global'].includes(m.k) || (m.k === 'journal' && m.quest === questId))) continue;
      const clash = s.some((m) => m.k === 'journal' && chain.some((l) => l.info.conds.map(decodeCond).some((d) => d.kind === 'journal' && d.name === m.quest && !compare(m.value, d.cmp, d.value))));
      if (!clash && (!best || s.length < best.length)) best = s;
    }
    return best;
  }
  function greetingFor(npc, state, stopAt = null) {
    for (const { x, d } of greetingLines(npc, state)) {
      {
        if (x === stopAt) return null;
        const cs = x.conds.map(decodeCond);
        const s = seamsFor(x, state, npc);
        if (s === null) continue;
        const unknown = (m) => m.k === 'requires' || (m.k === 'unsupported' && /^function #(\d+)/.test(m.what) && EASY_FN[Number(/^function #(\d+)/.exec(m.what)[1])] === undefined);
        if (s.some((m) => !unknown(m))) continue; // a filter that does not hold now: the next line
        // A filter on the NPC's own state (its rank against ours, whether it detects us, its fight
        // or hello, its level) or on a random number: the plan cannot say this line answers.
        if (s.length || cs.some((c) => (c.kind === 'global' && /^random/.test(c.name)) || (c.kind === 'func' && NPC_STATE_FN.has(c.fn)))) return { uncertain: true, info: x };
        return { info: x, dial: d };
      }
    }
    return null;
  }
  const stagesOfQuest = (q) => [...(db.dials.get(q)?.infos.values() ?? [])].filter((i) => !i.isName).map((i) => i.index).sort((a, b) => a - b);
  /** A journal seam that fails one of INFO `x`'s journal filters (OT3-882): the first stage of
   *  that quest past where the character is that the filter rejects, for a quest other than
   *  `questId`, unless a line of `chain` then fails its own test of it. Journals only go up. Else
   *  a local of the speaker's own script it wants at (or under) a value: Rolf Long-Tooth's
   *  "rolftime == 0" Goodbye. */
  function journalNegation(x, chain, state, questId, npc = null) {
    const own = npc && scriptOf.get(npc.id);
    for (const c of x.conds.map(decodeCond)) {
      if (c.kind === 'local' && state.fixed.has(`${npc?.id}:${c.name}`)) continue; // somebody's death wrote it: no line takes that back
      if (c.kind === 'local' && own && declaresLocal(db.scripts.get(own), c.name) && !recomputedByClock(db.scripts.get(own), c.name)) {
        const have = state.locals.get(`${npc.id}:${c.name}`) ?? 0;
        const v = have !== 0 && !compare(0, c.cmp, c.value) ? 0 : c.cmp === 'eq' ? (c.value === have + 1 ? have + 2 : have + 1) : c.cmp === 'lt' ? Math.max(have, Math.ceil(c.value)) : c.cmp === 'le' ? Math.max(have, Math.floor(c.value) + 1) : null;
        const clash = v === null || chain.some((l) => l.info.conds.map(decodeCond).some((d) => d.kind === 'local' && d.name === c.name && !compare(v, d.cmp, d.value)));
        if (!clash && !compare(v, c.cmp, c.value)) return { k: 'local', npc: npc.id, name: c.name, value: v };
        continue;
      }
      if (c.kind !== 'journal' || c.name === questId) continue;
      const have = state.journal.get(c.name) ?? 0;
      const v = stagesOfQuest(c.name).find((i) => i > have && !compare(i, c.cmp, c.value));
      if (v === undefined) continue;
      const clash = chain.some((l) => l.info.conds.map(decodeCond).some((d) => d.kind === 'journal' && d.name === c.name && !compare(v, d.cmp, d.value)));
      if (!clash) return { k: 'journal', quest: c.name, value: v };
    }
    return null;
  }
  /** The journal seam that brings out a speaker whose own script hides them (OT3-2308: Constans
   *  Atrius is disabled until CO_9 10 or CO_12a 40), applied to `sim`; none when they are out, when
   *  only the plan's own quest brings them, or when more than the journal decides it. */
  function wakes(npc, sim, chain, questId) {
    const own = ownPresence(npc.id);
    if (!own) return [];
    const holds = (g) => g.every((c) => compare(sim.journal.get(c.quest) ?? 0, c.cmp, c.value));
    if (!own.hide.some(holds) || own.show.some(holds)) return [];
    for (const g of own.show) {
      const v = g.length === 1 ? satisfying(g[0].cmp, g[0].value) : null;
      if (!v || g[0].quest === questId || v <= (sim.journal.get(g[0].quest) ?? 0)) continue;
      if (chain.some((l) => l.info.conds.map(decodeCond).some((d) => d.kind === 'journal' && d.name === g[0].quest && !compare(v, d.cmp, d.value)))) continue;
      const seam = { k: 'journal', quest: g[0].quest, value: v };
      applySeam(sim, seam);
      return [seam];
    }
    return [];
  }
  const ownPresence = (id) => { const sid = scriptOf.get(id); if (!sid) return null; if (!selfShown.has(sid)) selfShown.set(sid, journalPresence(db.scripts.get(sid))); return selfShown.get(sid); };
  /** The greeting `npc` answers with, once every one that ends the talk or opens a choice has been
   *  stopped where a seam can stop it (added to `seams`, applied to `sim`): a filter of it failed by
   *  a later stage of ANOTHER quest (Felvan Ienith's "journal MS_Warlords < 50" Goodbye) or an item
   *  it wants none of, or an earlier line made to answer. */
  function clearGreeting(npc, sim, seams, chain, questId) {
    let g = greetingFor(npc, sim);
    for (let tries = 0; g?.info && tries < 6; tries++) {
      if (!endsTalk(g.info.result)) break;
      // OT3-2308: "You're out of uniform" (and Goodbye) hangs on the ranks, which the plan cannot
      // judge, and on a global the uniform sets, which it can.
      const neg = wearingNegation(g.info, chain, sim) ?? statusNegation(g.info, chain, sim, npc) ?? (g.uncertain ? null : journalNegation(g.info, chain, sim, questId, npc) ?? itemNegation(g.info, chain, sim));
      const more = neg ? [neg] : g.uncertain ? null : promotion(g.info, npc, sim, chain, questId);
      if (!more) break;
      for (const m of more) { if (!seams.some((o) => JSON.stringify(o) === JSON.stringify(m))) seams.push(m); applySeam(sim, m); }
      g = greetingFor(npc, sim);
    }
    return g;
  }
  /** The global a worn uniform sets (WearingLegionUni, WearingOrdinatorUni), when INFO `x` wants it 0. */
  function wearingNegation(x, chain, state) {
    for (const c of x.conds.map(decodeCond)) {
      if (c.kind !== 'global' || !/^wearing/.test(c.name) || !compare(state.globals.get(c.name) ?? 0, c.cmp, c.value) || compare(1, c.cmp, c.value)) continue;
      if (!chain.some((l) => l.info.conds.map(decodeCond).some((d) => d.kind === 'global' && d.name === c.name && !compare(1, d.cmp, d.value)))) return { k: 'global', name: c.name, value: 1 };
    }
    return null;
  }
  /** True when INFO `x`, before `info` in its dialogue, answers whenever `info` could (OT3-882):
   *  it fits `npc`, asks no choice, wants no higher PC rank in the same faction nor a higher
   *  disposition, and each of its conditions is one of `info`'s own. Duldrar Saren's "low rank"
   *  Temple greetings (PC rank >= 4) come before the "high rank" ones (>= 9) with the same
   *  TalkedToPC filter, so the high-rank line that writes A2_4_MiloPrisonSafe 100 never answers
   *  in this engine. */
  function dominates(x, info, npc) {
    const ex1 = ex.infos.get(x.id), ex2 = ex.infos.get(info.id);
    if (!speakerFits(npc, x, ex1)) return false;
    if (x.cell && !(placedAt.get(npc.id)?.cell ?? '').startsWith(x.cell)) return false;
    const r1 = ex1?.pcRank ?? -1, r2 = ex2?.pcRank ?? -1;
    if (x.pcFaction ? x.pcFaction !== info.pcFaction || r1 > r2 : r1 >= 0 && (info.pcFaction || r1 > r2)) return false;
    if ((ex1?.disposition ?? 0) > (ex2?.disposition ?? 0)) return false;
    const key = (c) => `${c.type}|${c.fn}|${c.cmp}|${c.name}|${c.value}`;
    const mine = new Set(info.conds.map(key));
    return x.conds.every((c) => mine.has(key(c)) && !(decodeCond(c).kind === 'func' && decodeCond(c).fn === 50) && !(decodeCond(c).kind === 'global' && /^random/.test(c.name)));
  }
  /** An item seam that stops shadow INFO `x` from answering (OT3-871: Caius's "orders" line for a
   *  player without the Progress of Truth, `item bk_progressoftruth == 0`, came before the stage
   *  50 line; Angaredhel's "gold < 25" line before the one that sells the papers): give enough of
   *  an item `x` wants few of to fail its test, unless a line of `chain` then fails its own. */
  function itemNegation(x, chain, state) {
    for (const c of x.conds.map(decodeCond)) {
      if (c.kind !== 'item') continue;
      const have = state.items.get(c.name) ?? 0;
      const want = c.cmp === 'lt' ? Math.ceil(c.value) : c.cmp === 'le' || c.cmp === 'eq' ? Math.floor(c.value) + 1 : null;
      if (want === null || want <= have || compare(want, c.cmp, c.value)) continue;
      const clash = chain.some((l) => l.info.conds.map(decodeCond).some((d) => d.kind === 'item' && d.name === c.name && !compare(want, d.cmp, d.value)));
      if (!clash) return { k: 'item', id: c.name, n: want - have };
    }
    return null;
  }
  /** The seam that makes the character a member (SameFaction 0: Trebonius' "duties" for outsiders), or
   *  that kills the one line `x` wants alive (Vedelea's "not while Milyn Faram lives"), or that puts
   *  costlier clothes on it (Neminda's guard line); null when `chain` or `npc` forbids it. */
  /** True when an item's script sets the global to 1 while the player wears it. */
  const wornSets = (name) => {
    if (!wornGlobals) {
      wornGlobals = new Set();
      for (const src of db.scripts.values()) {
        const text = String(src).replace(/;.*$/gm, '');
        if (/\bonpcequip\b/i.test(text)) for (const m of text.matchAll(/^\s*set\s+"?([\w.]+)"?\s+to\s+1\s*$/gim)) wornGlobals.add(m[1].toLowerCase());
      }
    }
    return wornGlobals.has(name) && db.globals.has(name);
  };
  let wornGlobals = null;
  function statusNegation(x, chain, state, npc) {
    const mine = chain.flatMap((l) => l.info.conds.map(decodeCond));
    const forbids = (test) => mine.some(test);
    for (const c of x.conds.map(decodeCond)) {
      if (c.kind === 'func' && c.fn === 46 && npc?.faction && !state.faction.has(npc.faction) && compare(0, c.cmp, c.value) && !compare(1, c.cmp, c.value)) {
        if (!forbids((d) => d.kind === 'func' && d.fn === 46 && !compare(1, d.cmp, d.value))) return { k: 'faction', id: npc.faction, rank: 1 };
      }
      if (c.kind === 'dead' && !state.dead.has(c.name) && compare(0, c.cmp, c.value) && !compare(1, c.cmp, c.value) && c.name !== npc?.id && victimAt.has(c.name)) {
        if (!forbids((d) => d.kind === 'dead' && d.name === c.name && !compare(1, d.cmp, d.value))) return { k: 'dead', npc: c.name, ...victimAt.get(c.name), ...(state.moved.get(c.name) ?? {}) };
      }
      if (c.kind === 'func' && c.fn === 42 && compare(state.clothes ?? PLAIN_CLOTHES, c.cmp, c.value)) {
        const v = c.cmp === 'le' ? c.value + 1 : c.cmp === 'lt' ? c.value : null;
        if (v !== null && !forbids((d) => d.kind === 'func' && d.fn === 42 && !compare(v, d.cmp, d.value))) return { k: 'clothes', value: v };
      }
      // Something she must see on you: "global TGglove = 0" is the line for whoever does not wear the
      // Bal Molagmer gloves, whose script sets it while they are worn.
      if (c.kind === 'global' && compare(state.globals.get(c.name) ?? 0, c.cmp, c.value) && !compare(1, c.cmp, c.value) && wornSets(c.name)
        && !forbids((d) => d.kind === 'global' && d.name === c.name && !compare(1, d.cmp, d.value))) return { k: 'global', name: c.name, value: 1 };
      // The faction's "not yet" line (RankRequirement 0) before the one for a member who is ready.
      if (c.kind === 'func' && c.fn === 2) continue;
    }
    return null;
  }
  /** A warmer line comes first (Im-Kilaya: 80 before the 50 the plan wants), or a line for everybody
   *  above a coldness (Zainab camp: 30, before Ashur-Dan's own): the disposition that hears `need` and
   *  not `x`, as a change of the seams' own lift. True when it changed something. */
  function coolDown(x, need, npc, state, seams) {
    const cap = ex.infos.get(x.id)?.disposition ?? 0;
    if (cap <= need || dispositionOf(npc, state) < cap) return false;
    const had = seams.find((m) => m.k === 'disposition' && m.npc === npc.id), lift = had?.value ?? 0;
    const value = Math.floor((need + cap - 1) / 2) - Math.floor(dispositionOf(npc, state, false) - lift);
    if (had) had.value = value; else seams.push({ k: 'disposition', npc: npc.id, value });
    state.disp.set(npc.id, (state.disp.get(npc.id) ?? 0) - lift + value);
    return true;
  }
  /** The NPC who can speak every line of `chain` (OT3-871: Ahasour stood for "nerevarine
   *  prophecies" stage 20, whose answer has no actor, but the chain's opener was Zabamund's own
   *  line): `base` when it fits all, else the speaker of one of the chain's lines that does. */
  /** Every placed NPC who can speak each line of `chain`, nearest first (as speakerFor sorts). */
  function chainSpeakers(chain, nearCell) {
    const fac = chain.map((l) => l.info.faction).find(Boolean);
    const pool = fac ? (npcsByFaction.get(fac) ?? []) : allPlaced;
    const out = pool.filter((n) => chain.every((l) => speakerFits(n, l.info, ex.infos.get(l.info.id)) && (!l.info.cell || placedAt.get(n.id).cell.startsWith(l.info.cell))));
    out.sort((x, y) => (placedAt.get(x.id).cell === nearCell ? 0 : 1) - (placedAt.get(y.id).cell === nearCell ? 0 : 1)
      || (db.interiors.has(placedAt.get(x.id).cell) ? 0 : 1) - (db.interiors.has(placedAt.get(y.id).cell) ? 0 : 1) || x.id.localeCompare(y.id));
    return out;
  }
  function chainSpeaker(chain, base, nearCell) {
    const fits = (n) => !!n && !n.creature && chain.every((l) => speakerFits(n, l.info, ex.infos.get(l.info.id))
      && (!l.info.cell || (placedAt.get(n.id)?.cell ?? '').startsWith(l.info.cell)));
    if (fits(base)) return base;
    for (const l of chain) { const n = speakerFor(l.info, nearCell); if (fits(n)) return n; }
    return null;
  }

  /** The answer to a menu that does nothing (its number), or null: every answer writes, takes or fights. */
  function quietAnswer(npc, dial, result) {
    const cost = (n) => {
      const lines = [...dial.infos.values()].filter((x) => speakerFits(npc, x, ex.infos.get(x.id)) && x.conds.map(decodeCond).some((c) => c.kind === 'func' && c.fn === 50) && x.conds.map(decodeCond).every((c) => c.kind !== 'func' || c.fn !== 50 || compare(n, c.cmp, c.value)));
      const text = (x) => String(x.result ?? '').replace(/;.*$/gm, '');
      if (!lines.length || lines.some((x) => choicesOffered(x.result).length || parseScript(String(x.result ?? '')).stagesSet.length || /\b(startcombat|setfight|modfight|gotojail|pcexpell|removeitem)\b/i.test(text(x)))) return null;
      return lines.reduce((a, x) => a + text(x).split(/\r?\n/).filter((l) => l.trim() && !/^\s*goodbye/i.test(l)).length, 0);
    };
    return choicesOffered(result).map((n) => ({ n, cost: cost(n) })).filter((x) => x.cost !== null).sort((x, y) => x.cost - y.cost)[0]?.n ?? null;
  }
  const leavesMenu = (info) => choicesOffered(info?.result).length > 0 && !/^\s*goodbye\s*$/im.test(String(info.result).replace(/;.*$/gm, ''));
  /** The menu the server keeps for the character after this line (cutmenu.lua: one that wrote a stage or took an item). */
  function leaveMenu(npc, dial, info, state) {
    state.open.delete(npc.id);
    const set = parseScript(String(info.result ?? '')).stagesSet[0], took = /^\s*"?player"?\s*->\s*removeitem/im.test(String(info.result ?? '').replace(/;.*$/gm, ''));
    if (leavesMenu(info) && (set || took)) state.open.set(npc.id, { info: info.id, quiet: quietAnswer(npc, dial, info.result) !== null, ...(set ? { quest: set.quest, stage: set.index } : {}) });
  }
  const openMenu = (npc, state) => { const m = state.open.get(npc); return m && (!m.quest || (state.journal.get(m.quest) ?? 0) === m.stage) ? m : null; };

  const rolls = (x) => (x?.conds ?? []).some((c) => { const k = decodeCond(c); return k.kind === 'global' && /^random/.test(k.name); });
  function talkStep(setter, state, stage, nearCell, questId, inTalk = null) {
    const { dial, info } = setter;
    const kind = DIAL_KIND[dial.type];
    if (inTalk && kind !== 'topic') return { cost: 1000, why: 'not a topic' };
    if (kind !== 'topic' && kind !== 'greeting') return { cost: 1000, why: `${kind} INFO ${info.id}` };
    const base = speakerFor(info, nearCell);
    if (!base) return { cost: 1000, why: `no placed NPC can speak INFO ${info.id} (${dial.id})` };
    if (base.creature) return { cost: 1000, why: `a creature (${info.actor}) speaks INFO ${info.id}` };
    const chains = choicePaths(dial, info);
    if (!chains.length) return { cost: 1000, why: `no INFO of "${dial.id}" offers the choice INFO ${info.id} answers` };
    let best = null, branch = false, choiceShadow = null, greetBlock = null, dominated = null, deadSpeaker = null, goneSpeaker = null, menuBlock = null;
    for (const chain of chains) {
      const lead1 = chainSpeaker(chain, base, nearCell);
      if (!lead1) continue;
      // Somebody whose greeting ends the talk, or who has another line first, hands the step to the next
      // who can say it (Berwen turns vampires away, the smaller traders of Tel Mora do not).
      if (inTalk && !chain.every((l) => speakerFits(ex.npcs.get(inTalk.npc), l.info, ex.infos.get(l.info.id)))) continue;
      const people = inTalk ? [ex.npcs.get(inTalk.npc)] : [lead1, ...(chain.some((l) => l.info.actor) ? [] : chainSpeakers(chain, nearCell).filter((n) => n !== lead1).slice(0, 8))];
      for (let who = 0, more = true; more && who < people.length; who++) {
      more = false;
      let npc = people[who];
      // A speaker for whom an earlier line always answers first (OT3-882: Falx Carius's own
      // blanket "booze" line before the guards' one) hands the step to another who fits the chain.
      const lead = [...dial.infos.values()];
      const domFor = (n) => lead.slice(0, lead.indexOf(chain[0].info)).some((x) => dominates(x, chain[0].info, n));
      if (domFor(npc)) npc = chainSpeakers(chain, nearCell).find((n) => !domFor(n)) ?? npc;
      // A menu this speaker still has open for the character is answered before anything else is asked (in the
      // original it cannot be left; here it opens again, finding 436): the chain goes on from it.
      const menu = openMenu(npc.id, state), past = menu ? chain.findIndex((l) => l.info.id === menu.info) : -1;
      if (menu && !menu.quiet && (past < 0 || past === chain.length - 1)) { menuBlock ??= menu.info; continue; }
      const sim = cloneState(state);
      const seams = wakes(npc, sim, chain, questId);
      let ok = true, first = [], again = false;
      const same = new Set();
      // Lines ahead of the wanted one, without those that write the same stage (`same`) and those a roll
      // of Random100 brings (`again`).
      const ahead = (list) => list.filter((id) => {
        const x = infoById.get(id);
        if (rolls(x)) { again = true; return false; }
        if (chain.length === 1 && !choicesOffered(x.result).length && parseScript(String(x.result ?? '')).stagesSet.some((w) => w.quest === questId && w.index === stage)) { same.add(id); return false; }
        return true;
      });
      for (const [li, link] of chain.entries()) {
        if (li <= past && past < chain.length - 1) continue; // heard already
        const s = seamsFor(link.info, sim, npc);
        if (!s) { ok = false; break; }
        for (const x of s) { seams.push(x); applySeam(sim, x); }
        if (li === 0) {
          const dom = [...dial.infos.values()].slice(0, [...dial.infos.values()].indexOf(link.info)).find((x) => dominates(x, link.info, npc));
          if (dom) { ok = false; dominated ??= { info: dom.id, of: link.info.id }; break; }
          // The topic pick: an earlier line that answers first is a hint (mayAnswerFirst), unless an
          // item seam stops it; a chain without one is preferred (OT3-871: A2_6_Incarnate 15 took
          // the opener "journal >= 5", which "journal >= 10" answers first once stage 10 is set,
          // over the one wanting the three relics, which comes before it).
          // Another quest's line is stopped by a later stage of that quest (OT3-2308: "latest rumors"
          // is BM_Rumors' for everybody until it reads 50, so EB_Pest and seven more never began).
          const need = Math.max(0, ...chain.map((l) => ex.infos.get(l.info.id)?.disposition ?? 0));
          for (let tries = 0; tries < 8; tries++) {
            const over = ahead(shadows(dial, link.info, npc, sim)).map((xid) => infoById.get(xid));
            const neg = over.map((x) => itemNegation(x, chain, sim) ?? journalNegation(x, chain, sim, questId, npc) ?? statusNegation(x, chain, sim, npc)).find(Boolean);
            if (!neg) break;
            seams.push(neg);
            applySeam(sim, neg);
          }
          again ||= rolls(link.info);
          first = ahead(shadows(dial, link.info, npc, sim));
          if (kind === 'topic' && !inTalk) {
            // GREETING FIRST (OT3-882): talking starts with the greeting, whose result runs before
            // the topic is asked. Dratha's first greeting to a man is "ModDisposition -25", so her
            // disposition-40 Hortator line needs a seam (b7_drathahort 30); Divayth Fyr's greeting
            // to a character holding the Dwemer piece opens a choice, so "dwemer piece" cannot be
            // asked at all and stage 15 is that greeting's choice 1 (a2_3_corpruscure, in-choice).
            const g = clearGreeting(npc, sim, seams, chain, questId);
            if (g?.info && !g.uncertain && g.info !== link.info) {
              const res = String(g.info.result ?? '');
              if (endsTalk(res)) {
                more = true; ok = false; greetBlock ??= { info: g.info.id, what: choicesOffered(res).length ? 'opens a choice' : 'ends the conversation' }; break;
              }
              applyLine(sim, res, npc);
              const again = seamsFor(link.info, sim, npc);
              if (!again) { ok = false; greetBlock ??= { info: g.info.id, what: 'changes what the line tests' }; break; }
              // Malexa's greeting at 40 writes 50 itself: her line for 40 is gone by the time it is asked.
              if (again.some((x) => x.k === 'journal' && x.quest === questId)) { ok = false; greetBlock ??= { info: g.info.id, what: 'changes what the line tests' }; break; }
              for (const x of again) if (x.k === 'disposition') { seams.push(x); applySeam(sim, x); }
              first = ahead(shadows(dial, link.info, npc, sim)); // as the topic is asked: after the greeting
            }
            for (let tries = 0; tries < 4 && first.some((x) => coolDown(infoById.get(x), need, npc, sim, seams)); tries++) first = ahead(shadows(dial, link.info, npc, sim));
          } else if (kind !== 'topic') {
            // A greeting step: a line of an earlier greeting dialogue may answer first.
            let g = greetingFor(npc, sim, link.info);
            for (let tries = 0; g?.info && !g.uncertain && tries < 8; tries++) {
              const neg = itemNegation(g.info, chain, sim) ?? journalNegation(g.info, chain, sim, questId, npc);
              if (!neg) break;
              seams.push(neg);
              applySeam(sim, neg);
              g = greetingFor(npc, sim, link.info);
            }
            first = ahead(shadows(dial, link.info, npc, sim));
            if (g?.uncertain && rolls(g.info)) again = true;
            if (g?.info && !g.uncertain && !first.includes(g.info.id)) first.unshift(g.info.id);
          }
        } else {
          const all = shadows(dial, link.info, npc, sim, link.n, chain);
          const sh = all.filter((id) => infoById.get(id).conds.map(decodeCond).some((c) => c.kind === 'func' && c.fn === 50));
          first.push(...all.filter((id) => !sh.includes(id))); // a hint, as at the topic: another way may lift it
          if (sh.length) { ok = false; choiceShadow ??= { info: sh[0], n: link.n }; break; }
        }
        if (li !== chain.length - 1) applyLine(sim, link.info.result, npc);
      }
      if (!ok) continue;
      // A speaker this path killed (an earlier step's dead seam or kill, OT3-884: FG_AlofsFarm 15's
      // "Alof is dead" seam, then Alof's own stage-30 line) answers nothing: the per-character view
      // holds the body disabled (actorProbeOff), as the dead are.
      if (sim.dead.has(npc.id)) { deadSpeaker ??= npc.id; continue; }
      if (sim.off.has(npc.id)) { goneSpeaker ??= npc.id; continue; }
      // A chain that needs THIS quest elsewhere than the path put it is another branch.
      if (seams.some((x) => x.k === 'journal' && x.quest === questId)) { branch = true; continue; }
      const plain = seams.filter((x) => x.k !== 'requires');
      const cost = plain.length + plain.filter((x) => x.k === 'unsupported').length * 100 + (kind === 'greeting' ? 0.5 : 0) + chain.length * 0.01;
      const rank = cost + (first.length ? 50 : 0); // among chains only: the step's cost stays its seams'
      if (first.length) more = true;
      if (!best || rank < best.rank) best = { chain, seams, sim, cost, rank, npc, first, again, same };
      }
    }
    if (!best) {
      return { cost: 1000, why: branch ? `another branch (INFO ${info.id})`
        : deadSpeaker ? `the speaker ${deadSpeaker} is dead on this path (INFO ${info.id})`
        : menuBlock ? `the menu of INFO ${menuBlock} is answered before anything else is asked (INFO ${info.id})`
        : goneSpeaker ? `the speaker ${goneSpeaker} is gone on this path (INFO ${info.id})`
        : choiceShadow ? `INFO ${choiceShadow.info} answers choice ${choiceShadow.n} first (INFO ${info.id})`
          : dominated ? `INFO ${dominated.info} always answers before INFO ${dominated.of} (the same filters or fewer, earlier in "${dial.id}")`
          : greetBlock ? `the greeting INFO ${greetBlock.info} ${greetBlock.what} before "${dial.id}" can be asked (INFO ${info.id})` : `INFO ${info.id}: a condition no value meets` };
    }
    const { chain, sim, npc, first, again, same } = best;
    const seams = bringOut(best.seams, state);
    // A victim another death brings comes after it.
    seams.sort((x, y) => (x.by && x.by === y.npc ? 1 : y.by && y.by === x.npc ? -1 : 0));
    for (const x of seams) delete x.by;
    sim.talked.add(npc.id);
    leaveMenu(npc, dial, chain[chain.length - 1].info, sim);
    settleMoves(sim); // a journal seam of another quest can gate a script move too
    const at = whereIs(npc.id, sim);
    const requires = [...new Set(seams.filter((x) => x.k === 'requires').map((x) => x.what))];
    const step = {
      act: 'talk', stage, npc: npc.id, cell: at.cell, pos: at.pos, topic: kind === 'topic' ? dial.id : null,
      expectInfo: chain[0].info.id, choices: chain.slice(1).map((l) => ({ n: l.n, expectInfo: l.info.id })), seams: seams.filter((x) => x.k !== 'requires'),
    };
    if (requires.length) step.requires = requires;
    if (first.length) step.mayAnswerFirst = first.slice(0, 5);
    if (again) step.again = true;
    if (same.size) step.sameInfo = [...same];
    if (at.spots) step.spots = at.spots;
    if (inTalk) {
      step.before = [...(inTalk.before ?? []), { stage: inTalk.stage, topic: inTalk.topic, expectInfo: inTalk.expectInfo, choices: inTalk.choices }];
      step.seams = [...inTalk.seams, ...step.seams];
    }
    // OT3-888: a greeting the speaker's own script forces (sleeperScript ForceGreetings within 150 u
    // at night) can play before our Activate does: its result has run, and our talk then hears the
    // next greeting. The runner passes the step once the journal reads its stage (`forced`).
    if (kind === 'greeting' && /\bforcegreeting\b/i.test(String(db.scripts.get(scriptOf.get(npc.id)) ?? '').replace(/;.*$/gm, ''))) step.forced = true;
    // OT3-888: a topic only the FIRST conversation offers (the Grand Inquisitor: TalkedToPC 0
    // greets and names "proper authorization", every later greeting is SetFight 100 and Goodbye).
    // The runner must not spend that conversation: it teaches the topic before it, never after.
    if (kind === 'topic' && !state.talked.has(npc.id)) {
      const later = cloneState(sim);
      const g2 = greetingFor(npc, later);
      if (g2?.info && !g2.uncertain && endsTalk(g2.info.result)) step.firstTalk = true;
    }
    // OT3-896: the speaker's "Hello" voice line greets with ForceGreeting until it has talked to us
    // (vanilla data: every Dunmer in the Hall of Processing, the Grand Inquisitor among them; Hlireni
    // Indavel and the Ald Daedroth witches; Duldrar Saren; the Kogoruhn ash creatures). The engine
    // plays it when we come within its Hello distance (mwmechanics/actors.cpp updateGreetingState ->
    // DialogueManager::say, which runs the line's result), so the conversation opens on its own
    // before our Activate. `helloGreets` names the line: the runner takes that window as the talk.
    // A greeting step it plays is `forced`, as a script's ForceGreeting (OT3-888).
    if (!state.talked.has(npc.id)) {
      const hello = helloForceGreet(npc, at.cell);
      if (hello) {
        step.helloGreets = hello;
        if (kind === 'greeting') step.forced = true;
      }
    }
    return { step, sim, cost: best.cost, result: info.result };
  }
  function applySeam(s, x) {
    if (x.k === 'journal') s.journal.set(x.quest, x.value);
    else if (x.k === 'global') s.globals.set(x.name, x.value);
    else if (x.k === 'vampire') { s.globals.set('pcvampire', 1); s.globals.set('vampclan', CLANS.indexOf(x.clan) + 1); }
    else if (x.k === 'item') s.items.set(x.id, (s.items.get(x.id) ?? 0) + x.n);
    else if (x.k === 'dead') { s.dead.add(x.npc); s.kills.set(x.npc, Math.max(x.n ?? 1, s.kills.get(x.npc) ?? 0)); deathSets(s, x.npc); }
    else if (x.k === 'soul') s.locals.set(`${x.npc}:${x.name}`, x.value);
    else if (x.k === 'faction') s.faction.set(x.id, Math.max(s.faction.get(x.id) ?? 0, x.rank));
    else if (x.k === 'expel') s.expelled.add(x.faction);
    else if (x.k === 'local') s.locals.set(`${x.npc}:${x.name}`, x.value);
    else if (x.k === 'disposition') s.disp.set(x.npc, (s.disp.get(x.npc) ?? 0) + x.value);
    else if (x.k === 'hour') s.hour = x.value;
    else if (x.k === 'clothes') s.clothes = x.value;
    else if (x.k === 'reputation' && x.rank !== undefined) s.able.set(x.faction, x.rank);
  }

  /** The earlier step whose seam, kill or own stage makes a later step's mayAnswerFirst INFO
   *  answer first: { stage, at, info, what }, or null. The latest such step is the one to pass
   *  over. Its own stage counts too (OT3-871): Yngling's "journal B6_YnglingHort >= 10" line comes
   *  before the line that sets 20, so 10 (the Hlaalu member's offer) and 20 (the outsider's) are
   *  two branches, as are A1_11 31..34 (each book, or the disposition) and B6_CurioHort 50/60/65. */
  function shadowingBranch(steps, questId) {
    for (const [k, step] of steps.entries()) {
      for (const sid of step.mayAnswerFirst ?? []) {
        const x = infoById.get(sid);
        if (!x) continue;
        for (let e = k - 1; e >= 0; e--) {
          const prev = steps[e];
          if (prev.stage === undefined) continue;
          const sets = (prev.seams ?? []).map((m) => (m.k === 'dead' ? ['dead', m.npc, 1] : m.k === 'global' ? ['global', m.name, m.value] : m.k === 'journal' ? ['journal', m.quest, m.value] : null)).filter(Boolean);
          if (prev.act === 'kill') sets.push(['dead', prev.npc, 1]);
          sets.push(['journal', questId, prev.stage]);
          for (const c of x.conds.map(decodeCond)) {
            if (!['dead', 'global', 'journal'].includes(c.kind)) continue;
            if (sets.some(([kind, name, val]) => kind === c.kind && name === c.name && compare(Number(val), c.cmp, c.value))) {
              return { stage: prev.stage, at: step.stage, info: sid, what: c.kind === 'dead' ? `${c.name}'s death` : `${c.kind} ${c.name}` };
            }
          }
        }
      }
    }
    return null;
  }

  /** The lines that answer a step's topic, greeting or choice before the one the plan wants. */
  const shadowed = (step) => step?.mayAnswerFirst?.length > 0;
  /** True when a character who comes this way cannot take the step: the game answers it with another
   *  line, it wants somebody alive the way killed, an item gone the way gave, or it is only a hook. */
  const shut = (step) => shadowed(step) || step?.act === 'hook' || (step?.seams ?? []).some((x) => x.k === 'unsupported' && /must be alive|\(have \d+\)|already past/.test(x.what));
  /** The stage of the latest step before `k` that shuts step `k`: its stage, seam, kill or line makes a
   *  line of `mayAnswerFirst` true, or killed or gave what the step wants alive or gone. */
  function causeOf(steps, k, questId) {
    if (steps[k].before) return steps[k].before.at(-1).stage; // asked in the same talk: the answer before it was the other one
    const conds = (steps[k].mayAnswerFirst ?? []).flatMap((id) => (infoById.get(id)?.conds ?? []).map(decodeCond));
    for (const x of steps[k].seams ?? []) {
      const alive = x.k === 'unsupported' && /^(.+) must be alive$/.exec(x.what), item = x.k === 'unsupported' && /^item (.+) (?:eq|lt|le) [\d.]+ \(have/.exec(x.what);
      if (alive) conds.push({ kind: 'dead', name: alive[1], cmp: 'ge', value: 1 });
      if (item) conds.push({ kind: 'item', name: item[1], cmp: 'ge', value: 1 });
    }
    for (let e = k - 1; e >= 0; e--) {
      const st = steps[e], after = newState(db);
      after.journal.set(questId, st.stage ?? 0);
      for (const x of st.seams ?? []) applySeam(after, x);
      if (st.act === 'kill') after.dead.add(st.npc);
      for (const id of [st.expectInfo, ...(st.choices ?? []).map((c) => c.expectInfo)]) if (infoById.has(id)) applyLine(after, infoById.get(id).result, ex.npcs.get(st.npc));
      for (const c of conds) {
        const now = { journal: after.journal.get(c.name), global: after.globals.get(c.name), item: after.items.get(c.name), dead: after.dead.has(c.name) ? 1 : undefined, local: after.locals.get(`${steps[k].npc}:${c.name}`) }[c.kind];
        if (now === undefined || (c.kind === 'global' && now === (db.globals.get(c.name) ?? 0))) continue;
        if (compare(Number(now), c.cmp, c.value)) return st.stage ?? null;
      }
    }
    return null;
  }
  /** A path on which `stage` is played and nothing up to it is shut: from the path as it is (what the main
   *  path passes over stays out) and from nothing, leaving out step after step, the cause first. */
  const tried = new Map(); // quest|stages left out -> the path (the same ones are asked for again and again)
  function pathWithout(q, not) {
    const key = `${q.id}|${[...not.keys()].sort((a, b) => a - b).join()}`;
    if (!tried.has(key)) tried.set(key, planQuest(q, not));
    return tried.get(key);
  }
  const ways = new Map(); // quest -> what the ways found so far left out, each with the stage it led to
  function wayTo(q, stage, exclude, most = 150) {
    // Endings lie side by side (TR09_Journalist 100, 110 and 120: the same bribe, another answer): the ways
    // already found come first, without the stage they led to, then with one stage more.
    const less = (w, st) => new Map([...w].filter(([s]) => s !== st));
    const found = (ways.get(q.id) ?? []).map((w) => less(w, stage)), near = [...found, ...found.flatMap((w) => [...w.keys()].map((st) => less(w, st)))];
    const tries = [...near, less(exclude, stage), new Map()], guesses = [], seen = new Set();
    for (let n = 0; n < near.length + most && (tries.length || guesses.length); n++) {
      const not = (n >= near.length && n % 2 ? guesses.shift() ?? tries.shift() : tries.shift() ?? guesses.shift()), plan = pathWithout(q, not), k = plan.steps.findIndex((x) => x.stage === stage && x.act !== 'hook');
      if (k >= 0 && !plan.steps.slice(0, k + 1).some(shut)) {
        ways.set(q.id, [...(ways.get(q.id) ?? []), new Map([...not, [stage, `not on the way`]])]);
        return structuredClone(plan);
      }
      const without = (st, to = tries) => {
        if (st === null || st === undefined || st === stage || not.has(st)) return;
        const more = new Map([...not, [st, `not on the way to ${stage}`]]), key = [...more.keys()].sort((a, b) => a - b).join();
        if (!seen.has(key)) { seen.add(key); to.push(more); }
      };
      // Not there at all: a step before it took the other branch, or one after it went past it. Else without
      // what shut it, or what shut the first step before it that is shut, or without that step.
      if (k < 0) { for (const x of plan.steps.filter((x) => x.stage < stage && !not.has(x.stage)).reverse()) without(x.stage, guesses); continue; } // no cause known: a guess, every other try
      const e = plan.steps.slice(0, k).findIndex(shut);
      if (e >= 0) { without(causeOf(plan.steps, e, q.id)); without(plan.steps[e].stage); }
      without(causeOf(plan.steps, k, q.id));
    }
    return null;
  }
  /** THE OTHER WAY THROUGH A QUEST. A quest has endings that shut each other out: whoever told Odral
   *  Helvi's secret in one more place gets 110 of him and never 100 (HH_BankFraud), whoever carries
   *  the statue is never offered 80 (HR_ClearSarethi). One character plays one way; a stage its way has
   *  shut is played by another new character, from the quest's start, without the steps that shut it:
   *  no hook on the quest's own journal, so what a real player would do is what is proved.
   *  Resolves { main, others }: `main` without the stages others play, or that nothing reaches. */
  function otherWays(q, main, exclude) {
    const others = [];
    const out = new Map(exclude);
    for (let guard = 0; guard < main.stages.length; guard++) {
      const at = main.steps.findIndex((x, i) => i > 0 && x.act === 'talk' && shut(x));
      if (at < 0) break;
      const step = main.steps[at], stage = step.stage, before = main.steps.slice(0, at).map((x) => x.stage);
      // Without the latest step that can be left out, else without the last two, three ... of them.
      const ways = [...before.map((_, i) => [before[before.length - 1 - i]]), ...before.slice(1).map((_, i) => before.slice(before.length - 2 - i))];
      let found = others.find((p) => p.steps.some((x) => x.stage === stage && !shut(x))) ?? null, id = found?.id;
      const open = (plan) => { const k = plan.steps.findIndex((x) => x.stage === stage); return k >= 0 && !plan.steps.slice(0, k + 1).some(shut); };
      // By the cause first: without the step that made the other line true, then without the next one that
      // does, until the stage is open; a stage on this way that is itself shut is left out as well.
      found ??= wayTo(q, stage, exclude);
      for (const w of found ? [] : ways) {
        const plan = pathWithout(q, new Map(w.map((x) => [x, `not on the way to ${stage}`])));
        if (open(plan)) { found = structuredClone(plan); break; }
      }
      if (found) id ??= `${q.id}+${stage}`;
      const trial = new Map(out);
      const line = step.mayAnswerFirst?.[0];
      // Crime level (function 43): the same ending, for whoever has a price on their head (Larrius Varro 30).
      const wanted = line && infoById.get(line)?.conds.some((c) => { const k = decodeCond(c); return k.kind === 'func' && k.fn === 43 && compare(0, k.cmp, k.value); });
      trial.set(stage, found ? `another way through the quest: plan ${id}` : wanted ? `only with a price on your head: INFO ${line} answers everybody else` : `${line && !infoById.get(step.expectInfo)?.actor ? 'no way there with the speakers a plan can name (a nameless line, others may say it)' : 'no way there'}: ${line ? `INFO ${line} answers before INFO ${step.expectInfo}` : (step.seams ?? []).find((x) => x.k === 'unsupported')?.what} whichever way the quest is played`);
      const again = planQuest(q, trial);
      const hooks = (p) => p.steps.filter((x) => x.act === 'hook').length;
      if (hooks(again) > hooks(main)) { // the rest of the quest stands on this stage: the step stays
        if (found && !others.includes(found)) others.push(Object.assign(found, { id, quest: q.id }));
        const next = main.steps.findIndex((x, i) => i > at && x.act === 'talk' && shut(x));
        if (next < 0) break;
        break;
      }
      if (found && !others.includes(found)) others.push(Object.assign(found, { id, quest: q.id }));
      out.set(stage, trial.get(stage));
      main = again;
    }
    // What no path plays though nothing in the files forbids it: the main path took a branch it did not come
    // back from (mv_strayedpilgrim 40 to 100). A plain "another branch" stays what it was: said, not played.
    const setters_ = (st) => (setters.get(`${q.id}:${st}`) ?? []).length > 0;
    for (const st of endings ? [...main.stages].reverse() : []) { // a long search, for --endings alone
      const has = (p) => p.steps.some((x) => x.stage === st && !shut(x));
      const why = main.skipped.find((x) => x.stage === st)?.why ?? '';
      if (main.steps.some((x) => x.stage === st) || others.some(has) || !setters_(st) || /^(?:another branch|another way|no way|only with|no setter|no placed|a creature)/.test(why)) continue;
      const found = wayTo(q, st, exclude, 150);
      if (!found) continue;
      const hook = found.steps.findIndex((x) => x.act === 'hook'); // past the stage: the way ends before it
      if (hook >= 0) found.steps = found.steps.slice(0, hook);
      others.push(Object.assign(found, { id: `${q.id}+${st}`, quest: q.id }));
      const said = main.skipped.find((x) => x.stage === st);
      if (said) said.why = `another way through the quest: plan ${q.id}+${st}`; else main.skipped.push({ stage: st, why: `another way through the quest: plan ${q.id}+${st}` });
    }
    // Another way ends where it has nothing left that the main path does not play as well.
    for (const p of others) {
      const mine = new Set(main.steps.filter((x) => !shut(x)).map((x) => x.stage));
      let last = p.steps.length - 1;
      while (last > 0 && mine.has(p.steps[last].stage)) last--;
      const cut = p.steps.slice(0, last + 1);
      while (cut.length > 1 && shut(cut[cut.length - 1])) cut.pop();
      p.steps = cut;
      p.class = classify(p);
    }
    return { main, others };
  }

  const plans = [];
  const quests = [...db.dials.values()].filter((d) => d.type === 4 && (!questRe || questRe.test(d.id)));
  /** One greedy path through quest `q`, passing over the stages in `exclude` (stage -> why). */
  function planQuest(q, exclude) {
    const stages = [...q.infos.values()].filter((i) => !i.isName).sort((a, b) => a.index - b.index);
    const plan = { kind: 'quest', id: q.id, exp: expOf(ex.journalFile.get(q.id)), line: factionOfQuest(q.id) ?? (MAIN_QUEST.test(q.id) || EXPANSION_MAIN.has(q.id) ? 'main' : 'side'),
      stages: stages.map((s) => s.index), finished: stages.filter((s) => s.finished).map((s) => s.index), steps: [], skipped: [] };
    let state = newState(db);
    let cur = 0, nearCell = null, done = false;
    const skipped = new Map(); // stage -> why (a branch not taken, or nothing playable sets it)
    const bestFor = (st) => {
      if (exclude.has(st.index)) return { why: exclude.get(st.index) };
      const cands = setters.get(`${q.id}:${st.index}`) ?? [];
      let best = null;
      for (const s of cands.filter((x) => x.src === 'info')) {
        const t = talkStep(s, state, st.index, nearCell, q.id);
        if (t.step && (!best || !best.step || t.cost < best.cost)) best = t;
        else if (!t.step && !best) best = { cost: t.cost, why: t.why };
      }
      // The speaker would turn the character away at a new talk (Mastrius attacks a vampire at exactly
      // 20, Sinyaramen ends the talk once she has her potion): the line is asked in the talk before.
      const last = plan.steps[plan.steps.length - 1];
      if (!best?.step && /^the greeting INFO/.test(best?.why ?? '') && last?.act === 'talk' && !endsTalk(infoById.get(last.choices.at(-1)?.expectInfo ?? last.expectInfo)?.result)) {
        for (const s of cands.filter((x) => x.src === 'info')) {
          const t = talkStep(s, state, st.index, nearCell, q.id, last);
          if (t.step && t.step.npc === last.npc) { best = t; break; }
        }
      }
      const kill = killSet.get(`${q.id}:${st.index}`);
      let refused = false; // a death that writes this stage, but not for a quest that stands where this one does
      if ((!best || !best.step || best.cost > 5) && kill && placedAt.has(kill.actor)) {
        const at = whereIs(kill.actor, state), g = killGuards(kill, q.id, st.index, state);
        if (g) {
          best = { cost: 5, step: { act: 'kill', stage: st.index, npc: kill.actor, cell: at.cell, pos: at.pos, script: kill.script, seams: g.seams, ...(g.activate ? { activate: true } : {}), ...(g.led && scriptOf.get(kill.actor) === kill.script ? { led: g.led } : {}), ...killNeeds(kill) }, sim: g.sim };
          best.sim.kills.set(kill.actor, (best.sim.dead.has(kill.actor) ? best.sim.kills.get(kill.actor) ?? 1 : 0) + 1);
          best.sim.dead.add(kill.actor);
          deathSets(best.sim, kill.actor);
        } else if ((refused = true) && !best?.step) best = { cost: 1000, why: `another branch (${kill.script} writes it at the death of ${kill.actor} only while the quest stands elsewhere)` };
      }
      const script = cands.find((x) => x.src === 'script' && !(best && !best.step && x.script === kill?.script) && !(refused && deathOnly(x.script, q.id, st.index)));
      if ((!best || !best.step || best.cost > 10) && script) {
        best = { cost: 10, step: { act: 'script', stage: st.index, script: script.script, seams: [] }, sim: cloneState(state) };
      }
      return best ?? { why: 'no setter' };
    };
    for (let pass = 0; !done && pass <= stages.length; pass++) {
      for (const st of stages) {
        if (st.index <= cur) continue;
        const best = bestFor(st);
        if (!best.step) { skipped.set(st.index, best.why); continue; }
        skipped.delete(st.index);
        // OT3-884: the greeting the previous step's script forces (forceGreets) is played by that
        // ForceGreeting, not by our talk: the runner passes it once the journal reads its stage.
        const prev = plan.steps[plan.steps.length - 1];
        if (prev?.forceGreets && best.step.act === 'talk' && best.step.topic === null && best.step.npc === prev.forceGreets) best.step.forced = true;
        if (best.step.before) plan.steps.pop(); // the talk before is part of this step now
        plan.steps.push(best.step);
        state = best.sim;
        if (best.result) applyLine(state, best.result, ex.npcs.get(best.step.npc));
        state.journal.set(q.id, Math.max(state.journal.get(q.id) ?? 0, st.index));
        settleMoves(state);
        // A line that also wrote a later stage (Journal 50 then 49) has passed the stages up to it.
        cur = Math.max(st.index, state.journal.get(q.id));
        if (best.step.cell) nearCell = best.step.cell;
        if (st.finished || stages.some((x) => x.index === cur && x.finished)) { done = true; break; }
      }
      if (done) break;
      // The path stopped short of a finished stage: the first stage past it that some record
      // sets is set by hook (a seam the matrix counts as unplayable), and the path goes on.
      const next = stages.find((st) => st.index > cur && !exclude.has(st.index) && (setters.get(`${q.id}:${st.index}`) ?? []).length > 0);
      if (!next) break;
      plan.steps.push({ act: 'hook', stage: next.index, why: skipped.get(next.index) ?? 'no setter the runner can play' });
      skipped.delete(next.index);
      state.journal.set(q.id, next.index);
      settleMoves(state);
      cur = next.index;
      if (next.finished) done = true;
    }
    plan.skipped = [...skipped].map(([stage, why]) => ({ stage, why }));
    plan.complete = done;
    return plan;
  }
  for (const q of quests) {
    // A BRANCH THAT SHADOWS THE PATH (OT3-865): the greedy path takes the stages in ascending
    // order, so it can take a side branch (B5_ArobarHort 5/10: "you murdered a councilor", the
    // seams RedoranMurdered 1 then 2; FG_DissaplaMine 55: Teres Arothan dead) whose seam then
    // makes an earlier INFO answer a later step first (Arobar's "murdered" line before the
    // Hortator choice; Novor Drethan's "You're still here?" before the reward). When a step's
    // mayAnswerFirst INFO tests what an earlier step's seam or kill set, that earlier stage is
    // another branch: the path is planned again without it.
    const exclude = new Map();
    let plan = planQuest(q, exclude);
    for (let k = 0; k < plan.stages.length; k++) {
      const culprit = shadowingBranch(plan.steps, q.id);
      if (culprit === null || exclude.has(culprit.stage)) break;
      const lifts = (p) => p.steps.some((x) => x.stage === culprit.at && x.act !== 'hook' && !(x.mayAnswerFirst ?? []).includes(culprit.info));
      const trial = new Map(exclude);
      trial.set(culprit.stage, `another branch (its ${culprit.what} makes INFO ${culprit.info} answer stage ${culprit.at} first)`);
      let again = planQuest(q, trial);
      // OT3-888: the stage the path takes instead may cast the SAME shadow (B4_KillWarLovers:
      // without 35, "show the robe", the path takes 40, "give the robe" below disposition 90, and
      // Han-Ammu's "journal >= 35" line answers 41 first all the same), so that one is another
      // branch too, until the shadow lifts or no new stage casts it. Only a stage the path took
      // INSTEAD (not one of the plan it replaces) goes this way.
      const had = new Set(plan.steps.map((x) => x.stage));
      for (let t = 0; t < plan.stages.length && !lifts(again); t++) {
        const next = shadowingBranch(again.steps, q.id);
        if (!next || next.at !== culprit.at || next.info !== culprit.info || trial.has(next.stage) || had.has(next.stage)) break;
        trial.set(next.stage, `another branch (its ${next.what} makes INFO ${next.info} answer stage ${next.at} first)`);
        again = planQuest(q, trial);
      }
      // Kept only when it lifts that shadow (the later step may need the same state itself) and
      // still plays the shadowed stage (without the culprit it may have no way there at all).
      // A path the extra exclusions cut short (a hook where the plan it replaces had none) is no
      // better than the shadow: EB_Pest's 30 and 35 both shadow 40, and without both 25 is hooked.
      const hooks = (p) => p.steps.filter((x) => x.act === 'hook').length;
      if (!lifts(again) || (trial.size > exclude.size + 1 && hooks(again) > hooks(plan))) break;
      for (const [k2, v2] of trial) exclude.set(k2, v2);
      plan = again;
    }
    // A STAGE WHOSE SPEAKER THE PATH KILLED (OT3-884): FG_AlofsFarm 15 is Eydis's "Alof is dead"
    // branch, its seam kills Alof, and 30 and 50 are Alof's own lines. The stage that killed the
    // speaker is another branch when the path without it plays the stage the death skipped.
    for (let k = 0; k < plan.stages.length; k++) {
      const lost = plan.skipped.map((x) => ({ stage: x.stage, npc: /^the speaker (.+) is dead on this path/.exec(x.why)?.[1] })).find((x) => x.npc);
      if (!lost) break;
      const killer = plan.steps.find((x) => x.stage !== undefined && x.stage < lost.stage && ((x.act === 'kill' && x.npc === lost.npc) || (x.seams ?? []).some((m) => m.k === 'dead' && m.npc === lost.npc)));
      if (!killer || exclude.has(killer.stage)) break;
      exclude.set(killer.stage, `another branch (its ${lost.npc}'s death leaves stage ${lost.stage} no speaker)`);
      const again = planQuest(q, exclude);
      if (!again.steps.some((x) => x.stage === lost.stage && x.act !== 'hook')) { exclude.delete(killer.stage); break; }
      plan = again;
    }
    // OT3-888: a journal NOTHING in the load order writes (FG_Sanit: Hrundi's Dagoth Velos errand
    // has two stages and no dialogue line, script or death sets either) is cut content, not a
    // path the game lost: `orphan`, which the runner reports apart from a no-path.
    if (plan.stages.every((i) => !(setters.get(`${q.id}:${i}`) ?? []).length && !killSet.has(`${q.id}:${i}`))) plan.orphan = true;
    const { main, others } = otherWays(q, plan, exclude);
    if (plan.orphan) main.orphan = true;
    main.class = classify(main);
    plans.push(main, ...(endings ? others : []));
  }

  // A rank-up per faction that ranks by skill: from rank 1 (index 0) to rank 2 through the
  // "advancement" INFO that runs PCRaiseRank under RankRequirement 3 (the faction's own table
  // says what the next rank needs: both favoured attributes, one primary and two favoured skills,
  // the reputation).
  // OT3-1035: the line that ANSWERS a rank-1 member, not the first PCRaiseRank of the faction. The
  // Mages Guild's first one (1524214181505124325) needs PC rank index 6 and MG_Advancement >= 60
  // (the dues line's later ranks), so rank:mages guild would have blocked at its only step; the
  // line a rank-1 mage hears is 13223869023728562. In the engine's INFO order: skip a line whose
  // PC rank the member lacks, that answers a choice (Function 50), filters on a journal, or
  // filters RankRequirement on anything but 3; the first left decides (a later line never
  // answers past it), and it is the plan only when it raises the rank.
  const adv = db.dials.get('advancement');
  const answersRankOne = (i) => {
    if ((ex.infos.get(i.id)?.pcRank ?? -1) > 0) return false;
    const cs = i.conds.map(decodeCond);
    if (cs.some((c) => c.kind === 'journal' || (c.kind === 'func' && c.fn === 50))) return false;
    return cs.some((c) => c.kind === 'func' && c.fn === 2) && cs.every((c) => !(c.kind === 'func' && c.fn === 2) || (c.cmp === 'eq' && c.value === 3));
  };
  for (const f of ex.factions.values()) {
    if (questRe || !adv || f.ranks.length < 2 || f.skills.length < 3) continue;
    const first = [...adv.infos.values()].find((i) => i.faction === f.id && answersRankOne(i));
    const info = first && /pcraiserank/i.test(first.result) ? first : null;
    if (!info) continue;
    const npc = speakerFor({ ...info, conds: info.conds.filter((c) => decodeCond(c).fn !== 2) });
    if (!npc || npc.creature) continue;
    const need = f.ranks[1];
    const seams = [{ k: 'faction', id: f.id, rank: 1 },
      { k: 'attribute', id: ATTRIBUTES[f.attributes[0]], value: need.attr1 }, { k: 'attribute', id: ATTRIBUTES[f.attributes[1]], value: need.attr2 },
      ...f.skills.slice(0, 3).map((s, i) => ({ k: 'skill', id: SKILLS[s], value: i === 0 ? need.primary : need.favoured })),
      { k: 'reputation', faction: f.id, value: need.reputation }];
    const sim = newState(db);
    sim.faction.set(f.id, 1);
    clearGreeting(npc, sim, seams, [{ info }], null); // OT3-2308: the legion's uniform
    const at = placedAt.get(npc.id);
    plans.push({ kind: 'rank', id: `rank:${f.id}`, faction: f.id, exp: 'any', line: f.id, class: 'seams',
      steps: [{ act: 'talk', expectRank: 2, npc: npc.id, cell: at.cell, pos: at.pos, topic: 'advancement', expectInfo: info.id, choices: [], seams }] });
  }
  // Expelled, then taken back: the INFO that runs PCClearExpelled, per faction (the expulsion
  // itself is the seam: PCExpell run as a script line).
  for (const d of questRe ? [] : db.dials.values()) {
    if (d.type !== 0) continue;
    for (const info of d.infos.values()) {
      if (!/^\s*pcclearexpelled/im.test(info.result ?? '') || !info.faction || plans.some((p) => p.kind === 'readmit' && p.faction === info.faction)) continue;
      const base = speakerFor(info);
      if (!base || base.creature) continue;
      // OT3-2308: the opener must be this speaker's own (the Morag Tong's "make amends" is not the
      // Thieves Guild's), and the speaker one whose greeting lets us ask (Adusamsi Assurnarairan of
      // the Imperial Cult says Goodbye until IC27_Oracle_A is over).
      let best = null;
      for (const chain of choicePaths(d, info)) {
        for (const npc of [base, ...chainSpeakers(chain, placedAt.get(base.id)?.cell)]) {
          if (best?.talks || !chain.every((l) => speakerFits(npc, l.info, ex.infos.get(l.info.id)))) continue;
          const sim = newState(db);
          sim.faction.set(info.faction, 1);
          sim.expelled.add(info.faction);
          const seams = [{ k: 'faction', id: info.faction, rank: 1 }, { k: 'expel', faction: info.faction }];
          const g = clearGreeting(npc, sim, seams, chain, null);
          for (const x of seamsFor(chain[0].info, sim, npc) ?? []) { seams.push(x); applySeam(sim, x); } // the line's own globals, which the lines before it may ask for too
          for (const x of shadows(d, chain[0].info, npc, sim)) { const neg = itemNegation(infoById.get(x), chain, sim); if (neg) { seams.push(neg); applySeam(sim, neg); } }
          const talks = (!g?.info || g.uncertain || !endsTalk(g.info.result)) && !shadows(d, chain[0].info, npc, sim).length;
          if (best && !talks) continue;
          for (const link of chain) { const more = seamsFor(link.info, sim, npc) ?? [{ k: 'unsupported', what: `INFO ${link.info.id}` }]; for (const x of more) { seams.push(x); applySeam(sim, x); } applyResult(sim, link.info.result, npc, ex.npcs); }
          best = { chain, npc, seams, talks };
        }
      }
      if (!best) continue;
      const { chain, npc, seams } = best;
      const at = placedAt.get(npc.id);
      plans.push({ kind: 'readmit', id: `readmit:${info.faction}`, faction: info.faction, exp: 'any', line: info.faction, class: 'seams',
        steps: [{ act: 'talk', expectReadmit: true, npc: npc.id, cell: at.cell, pos: at.pos, topic: d.id, expectInfo: chain[0].info.id, choices: chain.slice(1).map((l) => ({ n: l.n, expectInfo: l.info.id })), seams }] });
    }
  }

  // A MENU THE PLAN LEAVES OPEN. No player walks away from one (finding 436 opens it again at the next
  // talk, in place of the greeting). Unless the next talk with that speaker answers it, the step ends with
  // the answer that does nothing: `leave`.
  for (const p of plans) for (const [i, s] of p.steps.entries()) {
    if (s.act !== 'talk') continue;
    const end = infoById.get((s.choices ?? []).at(-1)?.expectInfo ?? s.expectInfo), dial = end && infoDial.get(end.id), npc = ex.npcs.get(s.npc);
    if (!end || !leavesMenu(end)) continue;
    const next = p.steps.slice(i + 1).find((x) => x.act === 'talk' && x.npc === s.npc);
    if (next && [next, ...(next.before ?? [])].some((x) => [x.expectInfo, ...(x.choices ?? []).slice(0, -1).map((c) => c.expectInfo)].includes(end.id))) continue;
    const n = quietAnswer(npc, dial, end.result);
    if (n !== null) s.leave = n;
  }
  for (const p of plans) for (const s of p.steps) if ((s.act === 'talk' || s.act === 'kill') && enabled.has(s.npc)) s.enableable = true;
  // OT3-936: the escorts (Sondaale of Shimmerene's sondaaleFollow), whose talks the runner clears.
  const followers = new Set();
  for (const [sid, text] of db.scripts) if (followsPlayer(text)) for (const o of db.attached.get(sid) ?? []) followers.add(o);
  markEscorts(plans, { followers, resultOf: (id) => infoById.get(id)?.result });
  for (const p of plans) for (const s of p.steps) if (s.cell) {
    const row = cellRow(s.cell);
    const v = viaBest.get(s.cell);
    if (v && !row.via) { row.via = v.id; row.viaPos = (v.pos ?? [0, 0, 0]).map((n) => Math.round(n)); }
    const seamCells = (s.seams ?? []).filter((x) => x.k === 'dead').flatMap((x) => [x.cell, ...(x.spots ?? []).map((o) => o.cell)]).filter(Boolean);
    for (const key of new Set(seamCells)) { const r2 = cellRow(key); const v2 = viaBest.get(key); if (v2 && !r2.via) { r2.via = v2.id; r2.viaPos = (v2.pos ?? [0, 0, 0]).map((n) => Math.round(n)); } }
  }
  return { generated: new Date().toISOString(), loadOrder, cells, plans, summary: summarize(plans) };
}

/** OT3-936: a script that acts while its owner FOLLOWS (GetCurrentAiPackage == 3: sondaaleFollow,
 *  ulyneFollow): its owner is an escort. Comments stripped. */
export const followsPlayer = (text) => /\bgetcurrentaipackage\s*,?\s*==\s*3\b/i.test(String(text ?? '').replace(/;.*$/gm, ''));
/** A dialogue result that makes its speaker follow or escort the player (AiFollow Player ...). */
export const startsFollow = (result) => /^\s*ai(follow|escort)\s*,?\s*"?player\b/im.test(String(result ?? '').replace(/;.*$/gm, ''));
/** OT3-936: mark `escort: true` on every talk step of a plan whose speaker is an escort: the owner
 *  of a follow script (`followers`), or a speaker a line of the plan's own path sends AiFollow /
 *  AiEscort with the player (`resultOf(infoId)`: that INFO's result). The runner (s710) kills the
 *  hostiles around it before the talk: Telasero's dreamers killed Sondaale on every pair run. */
export function markEscorts(plans, { followers = new Set(), resultOf = () => '' } = {}) {
  for (const p of plans ?? []) {
    const talks = (p.steps ?? []).filter((s) => s.act === 'talk' && s.npc);
    const escorts = new Set(talks.filter((s) => followers.has(s.npc)).map((s) => s.npc));
    for (const s of talks) if ([s.expectInfo, ...(s.choices ?? []).map((ch) => ch.expectInfo)].some((id) => startsFollow(resultOf(id)))) escorts.add(s.npc);
    for (const s of talks) if (escorts.has(s.npc)) s.escort = true;
  }
  return plans;
}

/** talk: every stage by dialogue with no seam; seams: playable with hooks for what talking cannot
 *  do; script: a stage only a script (or a kill) sets; unplayable: a stage nothing playable sets,
 *  or a condition the runner has no hook for. */
export function classify(plan) {
  if (plan.steps.length === 0) return 'unplayable';
  if (plan.steps.some((s) => s.act === 'hook' || (s.seams ?? []).some((x) => x.k === 'unsupported'))) return 'unplayable';
  if (plan.steps.some((s) => s.act === 'script')) return 'script';
  if (plan.steps.some((s) => s.act === 'kill' || (s.seams ?? []).length)) return 'seams';
  return 'talk';
}
export function summarize(plans) {
  const out = { total: plans.length, byKind: {}, byClass: {}, byExp: {} };
  for (const p of plans) {
    out.byKind[p.kind] = (out.byKind[p.kind] ?? 0) + 1;
    out.byClass[p.class] = (out.byClass[p.class] ?? 0) + 1;
    const e = (out.byExp[p.exp] ??= {});
    e[p.class] = (e[p.class] ?? 0) + 1;
  }
  return out;
}

export function writePlans(outDir, t) {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'plans.json'), JSON.stringify({ generated: t.generated, endings: t.plans.some((p) => p.quest), loadOrder: t.loadOrder, cells: t.cells, plans: t.plans }) + '\n');
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(t.summary, null, 1) + '\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); if (i === -1) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
  const outDir = opt('--out-dir');
  const q = opt('--quests');
  const at = args.indexOf('--endings');
  if (at !== -1) args.splice(at, 1);
  if (!outDir) { console.error('usage: quest-plans.mjs --out-dir <dir> [--quests <regex>] [--endings] (--data-dir <Data Files> | --content-list <file> | <content files...>)'); process.exit(2); }
  const files = takeContentArgs(args) ?? args;
  if (!files.length) { console.error('no content files given'); process.exit(2); }
  const t = buildPlans(files, { quests: q ? new RegExp(q, 'i') : null, endings: at !== -1 });
  writePlans(outDir, t);
  const s = t.summary;
  console.log(`${files.length} files: ${s.total} plans (${Object.entries(s.byKind).map(([k, v]) => `${k} ${v}`).join(', ')}); ${Object.entries(s.byClass).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  for (const [e, c] of Object.entries(s.byExp)) console.log(`  ${e}: ${Object.entries(c).map(([k, v]) => `${k} ${v}`).join(', ')}`);
}
