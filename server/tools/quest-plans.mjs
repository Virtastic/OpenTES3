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
//   plans.json    { generated, endings (--endings: also another way through a quest), hand? (--hand: only the ways of quest-handplans.mjs), loadOrder, cells: { cellKey: { name, interior, via } },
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
// worn (id, npc?, name?: put on, its script sets the local or global), put (id, into a chest), soul (id,
// gem), spell (id, npc, name), talk (npc, topic, leave?: a line of somebody else first, then out and back),
// hour with `shows` (the speaker is out only then: before the search),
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
//   node tools/quest-plans.mjs --out-dir <dir> [--quests <regex>] [--endings | --branches | --hand] (--data-dir <Data Files> | --content-list <file> | <files...>)

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readRecords, zstr, sub } from './esm-reader.mjs';
import { factionOfQuest, killStages, load, parseScript } from './scan-quests.mjs';
import { takeContentArgs } from './content-args.mjs';
import { HAND_WAYS, handSteps } from './quest-handplans.mjs';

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
 *  Attacked, CreatureTarget, FriendHit, Fight, Hello, Alarm, Flee, ShouldAttack): seamsFor
 *  judges them leniently, so a greeting filtering on one is not predicted to answer. */
/** What the runner's new character wears is worth: the `player` record's shirt, trousers and shoes. */
const PLAIN_CLOTHES = 3;
/** The vampire clans in the order of the game's VampClan (1, 2, 3). */
const CLANS = ['aundae', 'berne', 'quarra'];
const NPC_STATE_FN = new Set([3, 47, 49, 62, 65, 66, 67, 68, 69, 70, 71]);
const EASY_FN = { 4: 100, 7: 100, 8: 50, 9: 100, 43: 0, 40: 0, 41: 0, 58: 0, 60: 0, 72: 0, 73: 0, 3: 0, 47: 0, 48: 1, 49: 0, 65: 0, 66: 0, 67: 0, 68: 0, 69: 0, 70: 0, 71: 0, 62: 0, 63: 0 };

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
      else if (k === 'return' && returns) { const on = stack.flatMap((f) => f.now); if (on.length === 1 && on[0].c) after.push(not(on[0])); else if (on.length === 1 && /^getcurrentaipackage\s*!=\s*3$/.test(on[0].t)) after.push({ c: null, t: 'getcurrentaipackage == 3' }); }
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
 *  == 0" frames pass (vivecArenaScript's "while Bolvyn lives"), and so does the script's own count of what it
 *  has done, inside a journal test (brallionScript: doonce 0 from stage 10, doonce 1 from stage 50). `owner`: who a
 *  move without a ref is about. */
export function movesIn(text, cellKey, owner = null) {
  const reached = new Set(); // "doonce=1": written under a journal test further up
  const out = [];
  const stack = [];
  const rolled = new Set(); // locals or globals `set x to Random n` wrote: "if ( x == 1 )" is one of several places
  const OPS = { '==': 'eq', '!=': 'ne', '>': 'gt', '>=': 'ge', '<': 'lt', '<=': 'le' };
  for (const raw of String(text ?? '').split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim();
    const roll = /^set\s+(\w+)\s+to\s+random\b/i.exec(line);
    if (roll) rolled.add(roll[1].toLowerCase());
    const done = /^set\s+(\w+)\s+to\s+(-?\d+)\s*$/i.exec(line);
    if (done && stack.some((f) => f.quest) && !stack.some((f) => f.bad && !f.local)) reached.add(`${done[1].toLowerCase()}=${done[2]}`);
    const head = /^(if|elseif)\b(.*)$/i.exec(line);
    if (head) {
      let frame = { bad: true };
      const own = /^\s*\(?\s*(\w+)\s*==\s*(\d+)\s*\)?\s*$/.exec(head[2]);
      if (own && rolled.has(own[1].toLowerCase())) { if (head[1].toLowerCase() === 'if') stack.push({ any: true }); else stack[stack.length - 1] = { any: true }; continue; }
      if (own && own[2] === '0' && head[1].toLowerCase() === 'if') frame = { bad: true, first: true, local: `${own[1].toLowerCase()}=0` }; // a script's "not done yet"
      else if (own && head[1].toLowerCase() === 'if') frame = { bad: true, local: `${own[1].toLowerCase()}=${own[2]}` };
      const j = /getjournalindex\s*,?\s*"?([\w-]+)"?\s*(==|!=|>=|<=|>|<)\s*(-?\d+)/i.exec(head[2]);
      if (j && !/\b(and|or)\b/i.test(head[2])) frame = { quest: j[1].toLowerCase(), cmp: OPS[j[2]], value: Number(j[3]) };
      else if (/getdeadcount\s*,?\s*"[^"]+"\s*(?:==\s*0|<\s*1)\s*\)/i.test(head[2])) frame = {};
      if (head[1].toLowerCase() === 'if') stack.push(frame); else stack[stack.length - 1] = { bad: true }; // elseif: after a failed test
      continue;
    }
    if (/^else\b/i.test(line)) { if (stack.length) stack[stack.length - 1] = { bad: true }; continue; }
    if (/^endif\b/i.test(line)) { stack.pop(); continue; }
    const bare = owner && /^position(?:cell)?\b/i.test(line) ? `"${owner}"->${line}` : line;
    const m = /^"?([^"]+?)"?\s*->\s*position(cell)?\s*,?\s*(-?[\d.]+)\s*,?\s*(-?[\d.]+)\s*,?\s*(-?[\d.]+)\s*,?\s*(-?[\d.]+)\s*,?\s*(?:"([^"]+)")?/i.exec(bare);
    const passed = (f) => stack.some((x) => x.quest) && f.local && (f.first ? new RegExp(`^\\s*set\\s+${f.local.split('=')[0]}\\s+to\\s+-?[1-9]`, 'im').test(text) : reached.has(f.local));
    const any = stack.some((f) => f.any);
    if (!m || stack.some((f) => f.bad && !(any && f.first) && !passed(f)) || (m[2] && !m[7])) continue;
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
  const packOf = (rec) => new Set(rec.subs.filter(([k, v]) => k === 'NPCO' && v.length >= 5).map(([, v]) => zstr(v.subarray(4, 36)).toLowerCase()));
  const npcs = new Map(), factions = new Map(), infos = new Map(), journalFile = new Map(), creatures = new Set(), carries = new Map(), beasts = new Map(), speaks = new Set(), entered = new Set();
  const reactions = new Map(), gmst = {}, scriptText = new Map(), startScripts = new Set(['startup']);
  // OT3-882: each dialogue's INFOs in the ENGINE's order (ESM::InfoOrder): a record goes right
  // after its PNAM (an empty PNAM: first; a PNAM not loaded: last), and a later file's copy of a
  // record moves only when its PNAM changed. A record with no PNAM subrecord at all is appended.
  const order = new Map(); // dial id -> { list: [infoId], prev: Map(infoId -> pnam) }
  for (const [fi, f] of files.entries()) {
    let dialType = null, dialId = null;
    for (const rec of readRecords(f)) {
      const t = rec.type;
      if (t === 'CELL') { for (const [k, v] of rec.subs) if (k === 'DNAM') entered.add(zstr(v).toLowerCase()); continue; }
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
        const who = zstr(sub(rec, 'ONAM')).toLowerCase();
        if (who && dialType !== 4) speaks.add(who);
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
        carries.set(id, packOf(rec));
        npcs.set(id, {
          id, level: d && d.length >= 2 ? d.readInt16LE(0) : 1, race: zstr(sub(rec, 'RNAM')).toLowerCase(), cls: zstr(sub(rec, 'CNAM')).toLowerCase(),
          faction: zstr(sub(rec, 'ANAM')).toLowerCase() || undefined, rank,
          female: flag && flag.length >= 4 ? (flag.readUInt32LE(0) & 1) === 1 : false,
          disposition: d ? (d.length >= 52 ? d.readUInt8(44) : d.length >= 12 ? d.readUInt8(2) : 50) : 50,
          corpse: !!d && d.length >= 52 && d.readUInt16LE(38) === 0, // placed dead (Ralen Hlaalo)
          script: zstr(sub(rec, 'SCRI')).toLowerCase() || undefined,
          fight: sub(rec, 'AIDT')?.length >= 3 ? sub(rec, 'AIDT').readUInt8(2) : 30,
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
        const id = zstr(sub(rec, 'NAME')).toLowerCase(), d = sub(rec, 'NPDT'), ai = sub(rec, 'AIDT');
        creatures.add(id);
        carries.set(id, packOf(rec));
        beasts.set(id, { id, creature: true, level: d && d.length >= 8 ? d.readInt32LE(4) : 1, rank: -1, female: false, disposition: 100, corpse: !!d && d.length >= 44 && d.readInt32LE(40) === 0,
          script: zstr(sub(rec, 'SCRI')).toLowerCase() || undefined, fight: ai?.length >= 3 ? ai.readUInt8(2) : 90 });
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
  for (const [id, b] of beasts) if (speaks.has(id) && !npcs.has(id)) npcs.set(id, b); // Vivec, Almalexia, Yagrum Bagarn, the Glenmoril raven
  for (const n of npcs.values()) n.scriptText = scriptText.get(n.script);
  return { npcs, factions, infos, journalFile, creatures, carries, entered, reactions, gmst, order, startScripts };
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
/** Said of a stage, never "blocked in the original game": the 2002 engine may answer otherwise. */
/** A spell of the game with this effect alone, that lasts long enough to stand beside another (40 s, 30 s). */
const SPELL_WITH = { seffectpoison: 'kwama_poison', seffectblind: "alad's caliginy" };
export const NOT_IN_OPENMW = 'not reachable in OpenMW either';
const FIXED = new Set(['CONT', 'ACTI']); // stands where it was placed; a book or a ring may have been taken
const newState = (db) => ({ started: new Set(), journal: new Map(), globals: new Map([...db.globals]), items: new Map(), dead: new Set(), kills: new Map(), faction: new Map(), expelled: new Set(), locals: new Map(), disp: new Map(), moved: new Map(), talked: new Set(), able: new Map(), off: new Set(), hidden: new Set(db.hiddenAtStart ?? []), fixed: new Set(), shown: new Set(), beast: new Set(), laid: new Set(), follow: new Set(), calm: new Set(), open: new Map() });
const cloneState = (s) => ({ started: new Set(s.started), journal: new Map(s.journal), either: s.either, globals: new Map(s.globals), items: new Map(s.items), dead: new Set(s.dead), kills: new Map(s.kills), faction: new Map(s.faction), expelled: new Set(s.expelled), locals: new Map(s.locals), disp: new Map(s.disp), moved: new Map(s.moved), talked: new Set(s.talked), able: new Map(s.able), off: new Set(s.off), hidden: new Set(s.hidden), fixed: new Set(s.fixed), shown: new Set(s.shown), beast: new Set(s.beast), laid: new Set(s.laid), follow: new Set(s.follow), calm: new Set(s.calm), open: new Map(s.open), clothes: s.clothes, hour: s.hour });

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
  if (info.actor ? info.actor !== npc.id : npc.creature) return false; // a creature says only what names it (filter.cpp testActor)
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

/** `endings`: also a plan ("<quest>+<stage>") for each stage only another way through a quest reaches; 'branches': and for each
 *  stage of a branch the main path passes by (the other answer, the other gift), about 80 more. */
export function buildPlans(files, { quests: questRe = null, pc = DEFAULT_PC, endings = false, hand = false } = {}) {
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
  const scriptMoves = [], startedByLine = new Set();
  for (const d of db.dials.values()) for (const i of d.infos.values()) for (const m of String(i.result ?? '').matchAll(/^\s*startscript\s*,?\s*"?([\w-]+)"?/gim)) startedByLine.add(m[1].toLowerCase());
  for (const [sid, text] of db.scripts) {
    const owners = (db.attached.get(sid) ?? []).filter((o) => placedAt.has(o));
    // A script of nobody's runs only once a line has started it: a stage written by a seam starts none (CO_13: Carnius
    // Magius stands in Fort Frostmoth, ColonyReportTimer has not sent him anywhere).
    const needs = !(db.attached.get(sid) ?? []).length && sid !== 'main' && !ex.startScripts.has(sid) && startedByLine.has(sid) ? sid : undefined;
    const several = new Map(); // CO_9: ColonyReportTimer puts Carnius Magius at one of three places
    for (const mv of movesIn(text, cellKey, owners.length === 1 ? owners[0] : null)) {
      if (!placedAt.has(mv.npc)) continue;
      if (needs) mv.needs = needs;
      if (!mv.any) { scriptMoves.push(mv); continue; }
      const one = several.get(mv.npc);
      if (one) one.spots.push({ cell: mv.cell, pos: mv.pos });
      else { several.set(mv.npc, { npc: mv.npc, cell: mv.cell, pos: mv.pos, conds: mv.conds, needs, spots: [{ cell: mv.cell, pos: mv.pos }] }); scriptMoves.push(several.get(mv.npc)); }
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
      if ((m = /^startscript\s*,?\s*"?([\w-]+)"?/i.exec(line))) { state.started.add(m[1].toLowerCase()); carryOut(state, statements(db.scripts.get(m[1].toLowerCase()), db.globals).filter((x) => !x.asked.length && !x.unsure), null); }
      if ((m = /^(?:(?:"([^"]+)"|([\w'-]+))\s*->\s*)?ai(follow|escort|wander|travel|activate)(?:cell)?\b\s*,?\s*"?(\w+)?/i.exec(line))) {
        const who = (m[1] ?? m[2] ?? npc?.id ?? '').toLowerCase();
        if (/^(follow|escort)$/i.test(m[3]) && /^player$/i.test(m[4] ?? '')) state.follow.add(who); else state.follow.delete(who);
      }
      if (own && (m = /^set\s+(\w+)\s+to\s+(-?[\d.]+)$/i.exec(line)) && !state.globals.has(m[1].toLowerCase()) && declaresLocal(own, m[1])) {
        state.locals.set(`${npc.id}:${m[1].toLowerCase()}`, Number(m[2]));
        // (heartfangHuntScript: fangtalk 4, and Tharsten turns werewolf and fights: nobody talks to him again.)
        if (statements(own, db.globals).some((x) => x.op === 'becomewerewolf' && !x.ref && x.unsure?.some((t) => new RegExp(`^${m[1].toLowerCase()}\\s*=+\\s*${m[2]}$`).test(t)))) state.beast.add(npc.id);
      }
      else if ((m = /^set\s+(?:"([^"]+)"|([\w'-]+))\.(\w+)\s+to\s+(-?[\d.]+)$/i.exec(line))) { // Ignatius Flaccus: "set ignatius_flaccus.WinLose to 2"
        const who = (m[1] ?? m[2]).toLowerCase();
        if (ex.npcs.has(who) && declaresLocal(String(db.scripts.get(scriptOf.get(who)) ?? ''), m[3])) state.locals.set(`${who}:${m[3].toLowerCase()}`, Number(m[4]));
      }
      else if ((m = /^(?:(?:"([^"]+)"|([\w'-]+))\s*->\s*)?(enable|disable)$/i.exec(line))) {
        const who = (m[1] ?? m[2] ?? npc?.id ?? '').toLowerCase();
        if (m[3].toLowerCase() === 'disable') state.off.add(who); else { state.off.delete(who); state.hidden.delete(who); }
      }
    }
    for (const mv of movesIn(text, cellKey)) if (placedAt.has(mv.npc) && !mv.conds.length) state.moved.set(mv.npc, { cell: mv.cell, pos: mv.pos });
    settleMoves(state);
  };
  /** What statements of a script leave behind: who stands where, who is hidden, who lies dead (SadriThief lays
   *  Tadera Andules in the sewers with SetHealth 0), and the story's globals. */
  function carryOut(state, list, owner) {
    for (const x of list) {
      const who = x.ref ?? owner, n = x.args.map(Number);
      if (x.op === 'set' && x.args.length === 2 && db.globals.has(x.args[0]) && Number.isFinite(n[1])) state.globals.set(x.args[0], n[1]);
      if (!who || who === 'player') continue;
      if (x.op === 'disable') state.off.add(who);
      else if (x.op === 'enable') { state.off.delete(who); state.hidden.delete(who); }
      else if ((x.op === 'position' || x.op === 'positioncell') && placedAt.has(who) && n.slice(0, 3).every(Number.isFinite)) {
        const pos = n.slice(0, 3).map(Math.round);
        const cell = cellKey(x.op === 'positioncell' ? x.args[4] : null, pos);
        // `Position` moves nobody but the player out of the cell they are in: whoever is indoors needs a line that sent them out.
        state.moved.set(who, { cell, pos, ...(x.op === 'position' && db.interiors.has(whereIs(who, state)?.cell) ? { inside: true } : {}) });
      } else if (x.op === 'sethealth' && n[0] === 0 && placedAt.has(who)) state.laid.add(who);
    }
  }
  /** The other statements of the block of `script` that writes stage `stage` of `quest`: they run with it
   *  (wereskaalScript 30: SkaalAttack 4 and Korst Wind-Eye outside; Strong_Build_Start_R 55: Stronghold 1). */
  function besideStage(script, quest, stage) {
    const text = db.scripts.get(script), all = statements(text, db.globals), at = all.find((x) => x.op === 'journal' && x.args[0] === quest && Number(x.args[1]) === stage);
    const on = (x) => JSON.stringify([x.asked, x.unsure ?? []]);
    // A name the script declares is its own, also when a global has the same one (ColonyTimer's `short dayspassed` is not the clock's DaysPassed).
    return at ? all.filter((x) => x !== at && on(x) === on(at) && !(x.op === 'set' && declaresLocal(text, x.args[0]))) : [];
  }
  const alsoSet = (list) => list.filter((x) => x.op === 'set' && x.args.length === 2 && db.globals.has(x.args[0]) && Number.isFinite(Number(x.args[1]))).map((x) => ({ name: x.args[0], value: Number(x.args[1]) }));
  /** How many new days the script waits for before it writes the stage: it counts them itself (`if ( myDay != Day )
   *  set daysPassed to daysPassed + 1`, then `daysPassed > 5`), or asks for one new day. 0: none. */
  function daysOf(script, quest, stage) {
    const text = String(db.scripts.get(script) ?? '').replace(/;.*$/gm, ''), all = statements(text, new Map());
    const kept = [...text.matchAll(/^\s*set\s+(\w+)\s+to\s+day\s*$/gim)].map((m) => m[1].toLowerCase());
    if (!kept.length) return 0;
    const asks = all.filter((x) => x.op === 'journal' && x.args[0] === quest && Number(x.args[1]) === stage).flatMap((x) => x.unsure ?? []);
    const counted = new Set(all.filter((x) => x.op === 'set' && x.args.slice(1).join(' ').replace(/[()]/g, '').trim() === `${x.args[0]} + 1`).map((x) => x.args[0]));
    const days = asks.map((t) => /^(\w+)\s*(>=|>|==)\s*(\d+)$/.exec(t)).filter((m) => m && counted.has(m[1])).map((m) => Number(m[3]) + (m[2] === '>' ? 1 : 0));
    if (days.length) return Math.max(...days);
    return asks.some((t) => kept.some((k) => new RegExp(`^(day\\s*!=\\s*${k}|${k}\\s*!=\\s*day)$`).test(t))) ? 1 : 0;
  }
  function settleMoves(state) {
    for (const mv of scriptMoves) {
      if (state.dead.has(mv.npc) || !mv.conds.length || (mv.needs && !state.started.has(mv.needs))) continue;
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
    const text = db.scripts.get(scriptOf.get(id)), done = [];
    if (!text || !/\bondeath\b/i.test(text)) return done;
    for (const st of statements(text, db.globals, { returns: true })) {
      if (st.op !== 'set' || st.args.length !== 2 || !/^-?[\d.]+$/.test(st.args[1]) || !st.unsure?.some((t) => /^ondeath\s*=+\s*1$/.test(t))) continue;
      if (!st.unsure.every((t) => { const m = /^(\w+)\s*=+\s*([01])$/.exec(t); return m && (m[1] === 'ondeath' ? m[2] === '1' : m[2] === '0' && declaresLocal(text, m[1])); })) continue;
      if (!st.asked.every(([key, cmp, v]) => compare(standing(state, key), cmp, v))) continue;
      const m = /^"?([^".]+)"?\.(\w+)$/.exec(st.args[0]);
      if (m) { state.locals.set(`${m[1]}:${m[2]}`, Number(st.args[1])); state.fixed.add(`${m[1]}:${m[2]}`); done.push({ npc: m[1], name: m[2], value: Number(st.args[1]) }); }
      else if (db.globals.has(st.args[0])) { state.globals.set(st.args[0], Number(st.args[1])); done.push({ name: st.args[0], value: Number(st.args[1]) }); }
    }
    return done;
  }
  /** What the character reads now for a key of askedKey. */
  const standing = (s, key) => {
    const name = key.slice(2);
    return { j: () => s.journal.get(name) ?? 0, d: () => (s.dead.has(name) ? s.kills.get(name) ?? 1 : 0), i: () => s.items.get(name) ?? 0, f: () => s.faction.get(name) ?? 0, g: () => s.globals.get(name) ?? 0 }[key[0]]();
  };
  /** What the script that turns a death into stage `stage` of `quest` asks besides the death (WritAlen: the
   *  writ, TR08_Hlaalu >= 70; colonyAlfbrand: the rest of the camp dead), as { seams, sim, activate }; null
   *  when this quest stands where the script does not write it. */
  function neverDying(kill, st) {
    return scriptOf.get(kill.actor) === kill.script && !!st.unsure?.some((t) => /^ondeath\s*=+\s*1$/.test(t)) && st.unsure.some((t) => /^getcurrentaipackage\s*=+\s*3$/.test(t));
  }
  /** True when every death that writes the stage is one its script never sees in OpenMW: it returns unless
   *  GetCurrentAiPackage is 3, and the dead have no package there (-1). What the 2002 engine does is not known. */
  function deafToDeath(kill, quest, stage) {
    const all = statements(db.scripts.get(kill.script), db.globals, { returns: true }).filter((x) => x.op === 'journal' && x.args[0] === quest && Number(x.args[1]) === stage);
    return all.length > 0 && all.every((st) => neverDying(kill, st)) && deathOnly(kill.script, quest, stage);
  }
  /** True when `script` reads OnDeath before the read that `stage` waits behind, in the same run: the first read that
   *  gives 1 clears it, so the later one never does (anoScript: the day's block, 70, comes first; the night's 60 is
   *  written for nobody, in the original neither). Only when the earlier block's own tests all stand around the later one. */
  function spentDeath(script, quest, stage) {
    const open = [], reads = [], places = [];
    for (const raw of String(db.scripts.get(script) ?? '').split(/\r?\n/)) {
      const line = raw.replace(/;.*/, '').trim().toLowerCase().replace(/[\s"(),]+/g, ' ').trim(), m = /^(if|elseif|else|endif)\b\s*(.*)$/.exec(line);
      if (m?.[1] === 'endif') open.pop();
      else if (m) {
        if (m[1] !== 'if') open.push(`not ${open.pop()} : ${m[2]}`); else open.push(m[2]);
        if (/^ondeath\b/.test(m[2])) reads.push({ outer: open.slice(0, -1), at: open.length - 1, live: open[open.length - 1], n: reads.length });
      } else {
        const j = /^journal (\S+) (\d+)/.exec(line);
        if (!j || j[1] !== quest || Number(j[2]) !== stage) continue;
        const depth = open.findIndex((c) => /^ondeath\b/.test(c));
        if (depth < 0) return false; // no death needed there
        const own = reads.filter((r) => r.at === depth).at(-1);
        places.push(reads.some((r) => r.n < own.n && r.outer.every((c) => open.slice(0, depth).includes(c))));
      }
    }
    return places.length > 0 && places.every(Boolean);
  }
  function killGuards(kill, quest, stage, state) {
    let best = null, seen = false;
    const text = db.scripts.get(kill.script), all = statements(text, new Map([...db.globals, ['gamehour', 0]]), { returns: true });
    // A local of the script's own stands for what sets it (dilbornScript's "control == 2": three other
    // deaths), and what takes it away first must not hold (a book never asked about: another journal).
    const behind = (st) => (st.unsure ?? []).flatMap((t) => {
      const m = /^(\w+)\s*=+\s*([1-9]\d*)$/.exec(t);
      if (!m || m[1] === 'ondeath' || !declaresLocal(text, m[1])) return [];
      const sets = all.filter((x) => x.op === 'set' && x.args[0] === m[1]), by = sets.find((x) => x.args[1] === m[2]);
      const more = (x) => x.asked.filter((a) => !st.asked.some((b) => String(a) === String(b))); // a Return further up asks the same of both
      const first = all.slice(0, all.indexOf(st)).filter((x) => sets.includes(x) && x.args[1] !== m[2] && x.unsure?.includes(t) && more(x).length === 1);
      return [...(by?.asked ?? []), ...first.map(more).map(([[k, c, v]]) => [k, NOT[c], v])];
    });
    for (const st of all) {
      if (st.op !== 'journal' || st.args[0] !== quest || Number(st.args[1]) !== stage) continue;
      if (neverDying(kill, st)) continue;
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
  /** True when somebody else's script keeps this one away while a value of its own is 0, and the plan has not set it (IgnatiusScript:
   *  two of the eight centurions of MS_BattleBots2 are away until `BotFix` 1, which a later visit during MS_BattleBots1 sets). */
  const heldBack = (id, state) => [...scriptOf].some(([who, sid]) => who !== id && victimAt.has(who) && statements(db.scripts.get(sid), db.globals).some((x) => x.op === 'disable' && x.ref === id
    && (x.unsure ?? []).some((t) => { const m = /^\(?\s*"?([^".]+)"?\.(\w+)\s*=+\s*0\s*\)?$/.exec(t); return m && !state.locals.get(`${m[1]}:${m[2]}`) && statements(db.scripts.get(sid), db.globals).some((y) => y.op === 'enable' && y.ref === id && y.unsure?.includes(`not ${t}`)); })));
  /** The fight a count stands for, instead of the count itself: the deaths a script adds up (trollsdead 8 of
   *  karstaagTrollScript, ColonyNord 10, PlagueStage 7) or lists (IgnatiusScript2: eight centurions). The last one
   *  carries `counts`, what must read so afterwards. [x] when it is no such value, or not all of them are placed. */
  function fought(x, state) {
    if ((x.k !== 'global' && x.k !== 'local') || !(x.value >= 1)) return [x];
    const victims = [], before = [], body = (id) => victimSpots.get(id) ?? [];
    if (x.k === 'local') {
      if (state.locals.get(`${x.npc}:${x.name}`)) return [x];
      const set = statements(db.scripts.get(scriptOf.get(x.npc)), db.globals).find((s) => s.op === 'set' && !s.ref && s.args[0] === x.name && Number(s.args[1]) === x.value && s.args.length === 2);
      if (!set || set.unsure?.length || !set.asked.length || !set.asked.every(([k, c, v]) => k.startsWith('d:') && c === 'eq' && v === 1 && body(k.slice(2)).length === 1)) return [x];
      for (const [k] of set.asked) victims.push([k.slice(2), 1]);
    } else {
      if (state.globals.get(x.name)) return [x];
      let left = x.value;
      for (const [sid, text] of db.scripts) {
        if (!left || !new RegExp(`\\bset\\s+${x.name}\\s+to\\b`, 'i').test(text)) continue;
        const all = statements(text, db.globals);
        if (!all.some((s) => s.op === 'set' && s.args.join(' ').replace(/[()]/g, '').replace(/ +/g, ' ').trim() === `${x.name} ${x.name} + 1` && s.unsure?.some((t) => /^ondeath\s*=+\s*1$/.test(t))
          // (the vampires of three clans add to VampKills, each for another clan's quest: Dhaunayne Aundae is no victim of her own errand)
          && s.asked.every(([k, c, v]) => !/^[jg]:/.test(k) || compare(standing(state, k), c, v)))) continue;
        const who = (db.attached.get(sid) ?? []).filter((o) => body(o).length);
        if (!who.length) continue;
        // They are out only at a value (ColonyNordAttack: ColonyState 22 on Factor Magius' side).
        for (const [k, c, v] of all.find((s) => s.op === 'enable' && !s.ref)?.asked ?? []) {
          if (compare(standing(state, k), c, v) || before.some((b) => b.name === k.slice(2))) continue;
          const want = satisfying(c, v);
          if (!k.startsWith('g:') || want === null) return [x];
          before.push({ k: 'global', name: k.slice(2), value: want });
        }
        for (const o of who) { const n = Math.min(left, body(o).length); if (n) victims.push([o, n]); left -= n; }
      }
      if (left || !victims.length) return [x];
    }
    if (victims.some(([o]) => state.dead.has(o))) return [x];
    const out = victims.map(([o, n]) => ({ k: 'dead', npc: o, ...(n > 1 ? { n } : {}), ...victimAt.get(o), ...(heldBack(o, state) ? { hidden: true } : {}), ...(n > 1 && body(o).length > 1 ? { spots: body(o) } : {}) }));
    out.at(-1).counts = { ...(x.npc ? { npc: x.npc } : {}), name: x.name, value: x.value };
    return [...before, ...out];
  }
  /** A local the speaker's own script sets every frame by how near they stand to a placed thing (colonyAldam: the
   *  third torch, CO_Estate 40): written from outside it is gone the next frame, so they are led there. null: no such local. */
  /** A local their script sets once they are worn out by the character's fists (hroldarScript: hroldarbeaten at 50
   *  points of fatigue): `beat`, and the runner strikes them that long instead of writing the local. */
  const beaten = (x) => x.k === 'local' && x.value === 1 && statements(db.scripts.get(scriptOf.get(x.npc)), db.globals).some((s) => s.op === 'set' && !s.ref && s.args[0] === x.name && s.args[1] === '1' && s.unsure?.some((t) => /^(?:getfatigue|fatigue\w*)\s*<=?\s*\d+$/.test(t)));
  function ledTo(x) {
    if (x.k !== 'local') return null;
    for (const s of statements(db.scripts.get(scriptOf.get(x.npc)), db.globals)) {
      if (s.op !== 'set' || s.ref || s.args[0] !== x.name || Number(s.args[1]) !== x.value || s.args.length !== 2) continue;
      const near = (s.unsure ?? []).map((t) => /^getdistance\s+"?([^"<]+?)"?\s*<=?\s*(\d+)$/.exec(t)).find(Boolean);
      const at = near && !ex.npcs.has(near[1]) && !ex.creatures.has(near[1]) ? [...db.placed.values()].filter((p) => p.id === near[1]) : [];
      if (at.length === 1) return { k: 'led', npc: x.npc, name: x.name, value: x.value, cell: at[0].cell, pos: at[0].pos.map((n) => Math.round(n)) };
    }
    return null;
  }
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
  /** The lines that put `who` into the open. */
  const sentOutBy = (who) => {
    const re = new RegExp(`^\\s*"?${who.replace(/[^\w]/g, '\\$&')}"?\\s*->\\s*positioncell\\b(?:\\s*,?\\s*-?[\\d.]+){4}\\s*,?\\s*"([^"]+)"`, 'im');
    return [...infoById.values()].filter((i) => { const m = re.exec(String(i.result ?? '')); return m && !db.interiors.has(m[1].toLowerCase()); });
  };
  function meet(id, sim, lines = enabledBy.get(id)) {
    for (const x of lines ?? []) {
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
  /** Of several who could say a line, last whoever nobody talks to: in a cell no door leads to ("a shady smuggler",
   *  alone in Tribunal's empty "Mournhold, Royal Palace"), or on the attack (Fight 70 and more). */
  const outOfReach = (n) => { const cell = placedAt.get(n.id)?.cell; return (db.interiors.has(cell) && !ex.entered.has(cell) ? 2 : 0) + ((n.fight ?? 30) >= 70 ? 1 : 0); };
  function speakerFor(info, nearCell) {
    const extra = ex.infos.get(info.id);
    if (info.actor) {
      const n = ex.npcs.get(info.actor);
      return n && placedAt.has(n.id) && speakerFits(n, info, extra) ? n : null;
    }
    const pool = info.faction ? (npcsByFaction.get(info.faction) ?? []) : allPlaced;
    const fits = pool.filter((n) => speakerFits(n, info, extra) && (!info.cell || placedAt.get(n.id).cell.startsWith(info.cell)));
    if (!fits.length) return null;
    fits.sort((x, y) => outOfReach(x) - outOfReach(y) || (placedAt.get(x.id).cell === nearCell ? 0 : 1) - (placedAt.get(y.id).cell === nearCell ? 0 : 1)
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
  // Whose own script waits for a local of somebody else that a script started by a line sets (Ovis Velas:
  // "Drathas Reyas".change, set by VelasCellCheck at the next new cell): that line brings them, then a cell change.
  const waitedFor = new Map(); // actor -> the lines
  for (const [who, own] of scriptOf) for (const x of statements(db.scripts.get(own), new Map())) {
    const m = x.op === 'enable' && (x.ref === null || x.ref === who) && x.unsure?.map((t) => /^"([^"]+)"\s*\.\s*(\w+)\s*=+\s*(\d+)$/.exec(t)).find(Boolean);
    if (!m || waitedFor.has(who)) continue;
    const set = [...db.scripts].find(([sid, t]) => sid !== own && /\bcellchanged\b/i.test(t) && statements(t, new Map()).some((y) => y.op === 'set' && y.args[0].replace(/"/g, '') === `${m[1]}.${m[2]}` && y.args[1] === m[3]))?.[0];
    if (set) waitedFor.set(who, [...infoById.values()].filter((i) => new RegExp(`^\\s*startscript\\s*,?\\s*"?${set}"?`, 'im').test(i.result ?? '')));
  }
  for (const d of db.dials.values()) for (const inf of d.infos.values()) for (const id of enabledRefs(inf.result)) { enabled.add(id); if (!enabledBy.has(id)) enabledBy.set(id, []); enabledBy.get(id).push(inf); }
  db.hiddenAtStart = hiddenAtStart(db, ex);
  /** Who has to fall last. A script that latches on some of the deaths and then reads the others once (dilbornScript: three
   *  thugs dead, and in that frame Thrud and Dilborn too, MS_BarbarianBookC 1) wants one of the first kind last. */
  const lastToFall = (script, quest, stage, actor) => {
    const text = db.scripts.get(script), all = statements(text, db.globals), dead = (x) => x.asked.filter(([k, c, v]) => k.startsWith('d:') && compare(1, c, v)).map(([k]) => k.slice(2));
    for (const st of all.filter((x) => x.op === 'journal' && x.args[0] === quest && Number(x.args[1]) === stage && dead(x).includes(actor))) for (const t of st.unsure ?? []) {
      const m = /^(\w+)\s*=+\s*([1-9]\d*)$/.exec(t);
      if (!m || !declaresLocal(text, m[1]) || !all.some((x) => x.op === 'set' && x.args[0] === m[1] && x.args[1] !== m[2] && x.unsure?.includes(t))) continue; // the latch is let go once read
      const latch = all.find((x) => x.op === 'set' && x.args[0] === m[1] && x.args[1] === m[2]);
      const who = latch ? dead(latch).filter((d) => placedAt.has(d)) : [];
      if (who.length && !who.includes(actor)) return who.at(-1);
    }
    return actor;
  };
  const killSet = new Map(); // "q:i" -> { actor, script }
  for (const [id, text] of db.scripts) {
    for (const s of parseScript(text).stagesSet) addSetter(s.quest, s.index, { src: 'script', script: id });
    const actors = (db.attached.get(id) ?? []).filter((o) => ex.npcs.has(o) || ex.creatures.has(o)), own = actors.find((o) => victimAt.has(o)) ?? actors[0];
    // Dead by another means than a blow, and the stage asks for the means (colonyFalco, CO_12a 40: poisoned and blind,
    // by Carnius' arrows): felling them writes nothing.
    const told = statements(text, db.globals).filter((x) => x.op === 'journal');
    const meansOf = (k) => {
      const at = told.filter((x) => x.args[0] === k.quest && Number(x.args[1]) === k.index);
      if (!at.length || !at.every((x) => x.unsure?.some((t) => /^geteffect\b/.test(t)) && !x.unsure.some((t) => /ondeath|getdeadcount/.test(t)))) return undefined;
      return at[0].unsure.map((t) => /^geteffect\s+"?(\w+)"?\s*=+\s*1$/.exec(t)?.[1]).filter(Boolean).map((e) => SPELL_WITH[e] ?? null);
    };
    for (const k of killStages(text, own)) {
      const means = meansOf(k);
      if (!means?.includes(null) && !killSet.has(`${k.quest}:${k.index}`)) killSet.set(`${k.quest}:${k.index}`, { actor: lastToFall(id, k.quest, k.index, k.actor), script: id, ...(means?.length ? { means } : {}) });
    }
  }
  // A death an item's script watches while it is worn (da_forkScript: the giant bull netch killed with the Fork in hand).
  for (const [id, text] of db.scripts) {
    const item = (db.attached.get(id) ?? []).find((o) => !ex.npcs.has(o) && !ex.creatures.has(o));
    if (item) for (const st of statements(text, db.globals)) {
      const who = st.op === 'journal' && st.unsure?.map((t) => /^"([^"]+)"\s*->\s*ondeath\s*=+\s*1$/.exec(t)?.[1]).find(Boolean);
      if (who && st.unsure.some((t) => /^onpcequip\s*=+\s*1$/.test(t))) killSet.set(`${st.args[0]}:${st.args[1]}`, { actor: who, script: id, worn: item });
      else if (who && st.unsure.some((t) => /^onpcequip\s*!=\s*1$/.test(t))) killSet.set(`${st.args[0]}:${st.args[1]}`, { actor: who, script: id, held: item }); // carried, not worn
    }
  }

  /** How an NPC feels about the character now (OT3-882): the engine's derived disposition with
   *  the faction term for the factions this character is in, plus what seams and played lines
   *  added to the base; clamped to 0..100 as the dialogue filter reads it. */
  function dispositionOf(npc, state, clamp = true) {
    if (npc.creature) return 100; // the engine asks no disposition of one
    const x = estimatedDisposition(npc, pc, { ranks: state.faction, expelled: state.expelled, reactions: ex.reactions, gmst: ex.gmst }) + (state.disp.get(npc.id) ?? 0);
    return clamp ? Math.max(0, Math.min(100, Math.trunc(x))) : x;
  }
  /** The rank (1 the first) at which this speaker's own lines first name the topic a line that writes a stage
   *  belongs to: Aryon speaks of Odirniran from Lawman on. 0: no line of theirs, or one for everybody. */
  let topicOf = null;
  const offered = new Map();
  function offeredFrom(npc, info) {
    if (!topicOf) { topicOf = new Map(); for (const [id, d] of db.dials) for (const i of d.infos.values()) topicOf.set(i.id, id); }
    const topic = topicOf.get(info.id), key = `${npc.id}|${topic}`;
    if (!/^\s*journal\b/im.test(String(info.result ?? '')) || db.dials.get(topic)?.type !== 0) return 0;
    if (!offered.has(key)) {
      const word = new RegExp(`\\b${topic.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'), ranks = [];
      for (const [id, d] of db.dials) if (id !== topic && d.type === 0) for (const i of d.infos.values()) if (i.actor === npc.id && word.test(String(i.text ?? ''))) ranks.push(ex.infos.get(i.id)?.pcRank ?? -1);
      offered.set(key, ranks.length ? Math.min(...ranks) + 1 : 0);
    }
    return offered.get(key);
  }
  /** The rank a script this line starts wants of its friends (ShishiOdirniranFights: GetPCRank "Telvanni" > 0, the second). */
  function askedRank(info, faction) {
    let want = 0;
    for (const m of String(info.result ?? '').replace(/;.*$/gm, '').matchAll(/^\s*startscript[\s,]+"?([^"\s]+)"?/gim)) {
      for (const g of String(db.scripts.get(m[1].toLowerCase()) ?? '').replace(/;.*$/gm, '').matchAll(/getpcrank\s*,?\s*"?([^">=<]+?)"?\s*(>=|>)\s*(\d+)/gi)) if (g[1].trim().toLowerCase() === faction) want = Math.max(want, Number(g[3]) + (g[2] === '>' ? 2 : 1));
    }
    return want;
  }
  // Conditions the simulated character fails, as seams; null when one can never be met.
  let asking = null; // the condition seamsFor looked at last: what it refused for
  function seamsFor(info, state, npc) {
    const seams = [];
    const extra = ex.infos.get(info.id);
    for (const c of info.conds.map(decodeCond)) {
      asking = c;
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
        else {
          // Somebody this character felled earlier had it on them, and the server pays a quest item of a body itself
          // (core/questloot.ts): `total` is what the pack must hold in all, or a line that wants exactly one finds
          // two (BM_MeadHall 50: the Udyrfrykte's heart).
          const body = cur === 0 && [...state.dead].some((a) => ex.carries?.get(a)?.has(c.name));
          seams.push({ k: 'item', id: c.name, n: v - cur, ...(body ? { total: v } : {}) });
        }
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
        } else if (c.fn === 64) { // the character's own health, in points (Yagrum Bagarn asks for 200, 220 and 230, CX_BackPath)
          if (compare(state.health ?? 40, c.cmp, c.value)) continue;
          seams.push(v === null ? { k: 'unsupported', what: `PC health ${c.cmp} ${c.value}` } : { k: 'health', value: Math.max(1, v) });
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
        } else if ([0, 1, 3, 4, 5, 7, 8, 9, 38, 40, 41, 43, 44, 45, 47, 48, 49, 58, 59, 60, 61, 62, 63, 65, 66, 67, 68, 69, 70, 71, 72, 73].includes(c.fn)) {
          // State a fresh, healthy, unwanted character of either sex usually meets (health, crime,
          // disease, weather, the speaker's own state): judged at run time, listed for the reader.
          const easy = EASY_FN;
          if (easy[c.fn] !== undefined && compare(easy[c.fn], c.cmp, c.value)) continue;
          seams.push({ k: 'unsupported', what: `function #${c.fn} ${c.cmp} ${c.value}` });
        } else seams.push({ k: 'unsupported', what: `function #${c.fn} ${c.cmp} ${c.value}` });
      }
    }
    if (info.pcFaction) {
      const want = Math.max(1, (extra?.pcRank ?? -1) + 1, npc?.faction === info.pcFaction ? offeredFrom(npc, info) : 0, askedRank(info, info.pcFaction));
      if ((state.faction.get(info.pcFaction) ?? 0) < want) seams.push({ k: 'faction', id: info.pcFaction, rank: want });
    } else if ((extra?.pcRank ?? -1) >= 0) {
      // A PC rank with no PC faction: the speaker's faction (the engine's testPlayer).
      const fac = npc?.faction ?? info.faction;
      if (!fac) return null;
      if ((state.faction.get(fac) ?? 0) < extra.pcRank + 1) seams.push({ k: 'faction', id: fac, rank: extra.pcRank + 1 });
    }
    // Nobody's rank is asked, but the script the line starts treats the speaker's house by it (HT_Shishi 10:
    // GetPCRank "Telvanni" > 0, or Faves Andas attacks).
    if (!info.pcFaction && npc?.faction && askedRank(info, npc.faction) > (state.faction.get(npc.faction) ?? 0) && !seams.some((x) => x.k === 'faction' && x.id === npc.faction)) seams.push({ k: 'faction', id: npc.faction, rank: Math.max(askedRank(info, npc.faction), offeredFrom(npc, info)) });
    const bitten = seams.find((x) => x.k === 'vampire');
    if (bitten) for (let i = seams.length - 1; i >= 0; i--) if (seams[i].k === 'global' && (seams[i].name === 'pcvampire' || (seams[i].name === 'vampclan' && CLANS[seams[i].value - 1] === bitten.clan))) seams.splice(i, 1); // the turning sets them
    if (npc && extra && extra.disposition > dispositionOf(npc, state)) {
      // The runner's seam is ModDisposition by `value`: enough to lift even a base below 0.
      seams.push({ k: 'disposition', npc: npc.id, value: Math.max(extra.disposition, Math.ceil(extra.disposition - dispositionOf(npc, state, false))) });
    }
    return seams;
  }
  /** A condition nothing could meet, in words. */
  function sayCond(c, npc, state) {
    if (!c) return null;
    const SAY = { 38: 'the sex of the character', 44: 'the sex of the character', 45: 'the race of the character', 61: "the speaker's level", 63: c.value >= 1 === (c.cmp === 'eq' || c.cmp === 'ge') ? 'only once they have talked' : 'only in the first talk', 2: 'the next rank' };
    if (c.kind === 'journal') return `${c.name} ${c.cmp} ${c.value}, and it stands at ${state.journal.get(c.name) ?? 0}`;
    if (c.kind === 'local') return `local ${c.name} ${c.cmp} ${c.value} of ${npc?.id}`;
    return c.kind === 'func' ? SAY[c.fn] ?? `function #${c.fn} ${c.cmp} ${c.value}` : `${c.kind} ${c.name} ${c.cmp} ${c.value}`;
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
    const before = [];
    // The people of a vampire's lair attack whoever is not of their clan (vampire_quarra: SetFight 90 without
    // the clan's spell): nobody else has a talk there (va_vampamulet 10).
    const clan = /getspell\s*"?vampire (\w+) specials/i.exec(db.scripts.get(scriptOf.get(npc.id)) ?? '')?.[1]?.toLowerCase();
    if (CLANS.includes(clan) && !sim.globals.get('pcvampire')) before.push({ k: 'vampire', clan });
    // Who comes out at an hour (ColonyToralf: while CO_13a stands at 10 and GameHour is between 20 and 22).
    const at = shownAt(npc.id).find((x) => x.asked.every(([k, c, v]) => compare(standing(sim, k), c, v)));
    if (at && !sim.shown.has(npc.id)) { if (sim.hour === undefined || !at.hours.every(([, c, v]) => compare(sim.hour, c, v))) before.push({ k: 'hour', value: at.hour, shows: npc.id, why: `${scriptOf.get(npc.id)} enables them then` }); sim.shown.add(npc.id); }
    for (const x of before) applySeam(sim, x);
    return [...before, ...wakesByJournal(npc, sim, chain, questId)];
  }
  const shownHours = new Map();
  /** When a person's own script Enables them by GameHour: [{ hour, hours, asked }]. None when no hour answers
   *  (tarenEnableScript asks for one above 22 and below 4: he never comes, in the original either). */
  function shownAt(id) {
    if (!shownHours.has(id)) shownHours.set(id, statements(db.scripts.get(scriptOf.get(id)), db.globals).filter((x) => x.op === 'enable' && (x.ref === null || x.ref === id)).map((x) => {
      const hours = x.asked.filter(([k]) => k === 'g:gamehour'), hour = hours.length ? [21, 12, 23, 2, 8, 18].find((h) => hours.every(([, c, v]) => compare(h, c, v))) : undefined;
      return { hour, hours, asked: x.asked.filter(([k]) => k !== 'g:gamehour') };
    }).filter((x) => x.hour !== undefined));
    return shownHours.get(id);
  }
  function wakesByJournal(npc, sim, chain, questId) {
    const own = ownPresence(npc.id);
    if (!own) return wakesByScript(npc, sim, chain, questId);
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
  /** ... or more than the journal decides it: globals too, and locals that say no more than "not yet" (Gratian
   *  Caerellius: GratianGuard 0 and CO_5 70; Dralora Favelnim: ColonyState 10; Bakh gro-Sham: TR_Assassins 10). */
  function wakesByScript(npc, sim, chain, questId) {
    const own = scriptOf.get(npc.id);
    if (!own || sim.able.has(npc.id)) return [];
    const plain = (x) => (x.unsure ?? []).every((t) => /^(?:not )?(?:getdisabled|enabled|menumode)\s*!?=+\s*[01]$/.test(t) || /^\w+\s*=+\s*0$/.test(t));
    const all = statements(db.scripts.get(own), db.globals).filter((x) => (x.op === 'enable' || x.op === 'disable') && (x.ref === null || x.ref === npc.id) && plain(x) && x.asked.length && !x.asked.some(([k]) => k === 'g:gamehour'));
    const holds = (x) => x.asked.every(([k, c, v]) => compare(standing(sim, k), c, v));
    if (!all.some((x) => x.op === 'disable' && holds(x)) || all.some((x) => x.op === 'enable' && holds(x))) return [];
    // Hidden by it every frame below a stage, and let out by somebody else's line (almaScript: TR_MazedBand 90, Gavas
    // Drin's "speak with her directly"): an Enable from outside lasts one frame before that stage.
    if (!all.some((x) => x.op === 'enable')) {
      const seams = [], s2 = cloneState(sim);
      for (const hide of all.filter(holds)) {
        const c = hide.asked.find(([k, cmp, v]) => k.startsWith('j:') && cmp === 'lt' && k.slice(2) !== questId && !chain.some((l) => l.info.conds.map(decodeCond).some((d) => d.kind === 'journal' && d.name === k.slice(2) && !compare(v, d.cmp, d.value))));
        if (!c) return [];
        seams.push({ k: 'journal', quest: c[0].slice(2), value: c[2] });
        applySeam(s2, seams.at(-1));
      }
      if (all.some((x) => x.asked.every(([k, c, v]) => compare(standing(s2, k), c, v)))) return [];
      for (const x of seams) applySeam(sim, x);
      return seams;
    }
    for (const show of all.filter((x) => x.op === 'enable')) {
      const missing = [...new Set(show.asked.filter(([k, c, v]) => !compare(standing(sim, k), c, v)).map(([k]) => k))], seams = [];
      for (const k of missing) {
        const v = show.asked.filter(([q]) => q === k).map(([, c, n]) => satisfying(c, n)).find((n) => n !== null && show.asked.every(([q, c, w]) => q !== k || compare(n, c, w)));
        const name = k.slice(2), kind = { j: 'journal', g: 'global' }[k[0]];
        if (v === undefined || !kind || name === questId || (kind === 'journal' && v <= (sim.journal.get(name) ?? 0))
          || chain.some((l) => l.info.conds.map(decodeCond).some((d) => d.kind === kind && d.name === name && !compare(v, d.cmp, d.value)))) { seams.length = 0; break; }
        seams.push(kind === 'journal' ? { k: 'journal', quest: name, value: v } : { k: 'global', name, value: v });
      }
      if (!seams.length) continue;
      for (const x of seams) applySeam(sim, x);
      return seams;
    }
    return [];
  }
  const ownPresence = (id) => { const sid = scriptOf.get(id); if (!sid) return null; if (!selfShown.has(sid)) selfShown.set(sid, journalPresence(db.scripts.get(sid))); return selfShown.get(sid); };
  /** The greeting `npc` answers with, once every one that ends the talk or opens a choice has been
   *  stopped where a seam can stop it (added to `seams`, applied to `sim`): a filter of it failed by
   *  a later stage of ANOTHER quest (Felvan Ienith's "journal MS_Warlords < 50" Goodbye) or an item
   *  it wants none of, or an earlier line made to answer. */
  function clearGreeting(npc, sim, seams, chain, questId) {
    // Two and more seams to stop one goodbye after another: a later line that a single stage of another quest
    // brings to the front is the way the story has it (Gamin Girith after CO_2 10; not CO_1 10 and Gidar dead,
    // whose own script then writes CO_1 300).
    const s1 = cloneState(sim), a1 = [], g1 = stopGoodbyes(npc, s1, a1, chain, questId);
    if (a1.length > 1 && a1.some((x) => x.k === 'dead')) {
      const g0 = greetingFor(npc, sim), up = g0?.info && !g0.uncertain ? promotion(g0.info, npc, sim, chain, questId) : null;
      if (up?.length === 1 && up[0].k === 'journal') {
        const s2 = cloneState(sim);
        applySeam(s2, up[0]);
        const g2 = greetingFor(npc, s2);
        if (g2?.info && !endsTalk(g2.info.result)) { if (!seams.some((o) => JSON.stringify(o) === JSON.stringify(up[0]))) seams.push(up[0]); applySeam(sim, up[0]); return g2; }
      }
    }
    for (const m of a1) { if (!seams.some((o) => JSON.stringify(o) === JSON.stringify(m))) seams.push(m); applySeam(sim, m); }
    return g1;
  }
  function stopGoodbyes(npc, sim, seams, chain, questId) {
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
  /** True when an item's script sets the global to 1 while the player wears it (and to 0 when not, each
   *  frame it is carried: a value written from outside does not last). */
  // (or somebody's local: theranaSkirtScript sets Therana.wearingClothes)
  /** The weapon a speaker's own script wants to see drawn before it sets `name` (ColonyBaro: Elberoth's saber); it
   *  takes the value back every frame the weapon is not out. */
  const drawnFor = (npc, name) => {
    const x = statements(db.scripts.get(scriptOf.get(npc)), db.globals).find((s) => s.op === 'set' && !s.ref && s.args[0] === name && s.args[1] === '1' && s.unsure?.some((t) => /^\(?\s*player->getweapondrawn\s*=+\s*1/.test(t)));
    return x?.unsure.map((t) => /^\(?\s*player->hasitemequipped\s+"?([^"=]+?)"?\s*=+\s*1/.exec(t)?.[1]).find(Boolean) ?? null;
  };
  const wornSets = (name) => {
    if (!wornGlobals) {
      wornGlobals = new Map(); // global -> the items
      for (const [sid, src] of db.scripts) {
        const text = String(src).replace(/;.*$/gm, '');
        if (/\bonpcequip\b/i.test(text)) for (const st of statements(text, db.globals)) {
          if (st.op !== 'set' || st.args[1] !== '1' || !st.unsure?.some((t) => /^onpcequip\s*=+\s*1$/.test(t))) continue;
          const name = st.args[0].replace(/"/g, '');
          wornGlobals.set(name, [...new Set([...(wornGlobals.get(name) ?? []), ...(db.attached.get(sid) ?? [])])]);
        }
      }
    }
    return (db.globals.has(name) || name.includes('.')) && (wornGlobals.get(name) ?? []).length > 0;
  };
  /** What to put on for it: one the character carries, else one that is no artifact. */
  const wornItem = (name, state) => { const all = wornGlobals.get(name); return all.find((x) => state.items.get(x) > 0) ?? all.find((x) => !/unique|guard/.test(x)) ?? all[0]; };
  let wornGlobals = null;
  /** Whoever attacks on sight (Fight 80 or more) and is calmed by their own script only with somebody near
   *  (spuriousScript: SetFight 30 once Saenus Lusius, chosen, stands within 512): { beside, within } when that
   *  person follows the character on this path, { no: why } when not, null when nothing of the kind is there. */
  function calmedBy(npc, state) {
    if ((npc.fight ?? 30) < 80 || state.calm.has(npc.id)) return null;
    const all = statements(db.scripts.get(scriptOf.get(npc.id)), db.globals).filter((x) => x.op === 'setfight' && !x.ref && Number(x.args[0]) < 80)
      .map((x) => ({ x, near: (x.unsure ?? []).map((t) => /^\(?\s*getdistance\s*,?\s*"?([^"<]+?)"?\s*<=?\s*(\d+)/.exec(t)).find((m) => m && m[1] !== 'player') })).filter((y) => y.near);
    if (!all.length) return null;
    const ok = all.find(({ x, near }) => state.follow.has(near[1]) && x.asked.every(([k, c, v]) => compare(standing(state, k), c, v)));
    return ok ? { beside: ok.near[1], within: Number(ok.near[2]) } : { no: `${npc.id} attacks on sight and is calmed only beside ${all[0].near[1]}` };
  }
  /** Fight 80 or more and nothing in the files ever calms them (Dagoth Gares greets, talks, and strikes when the window
   *  closes): there is one talk. */
  let calms = null;
  function oneTalkOnly(id) {
    if ((ex.npcs.get(id)?.fight ?? 30) < 80) return false;
    if (!calms) {
      calms = new Set();
      const note = (text, self) => { for (const x of statements(text, db.globals)) if (x.op === 'setfight' && !(Number(x.args[0]) >= 80)) for (const who of x.ref ? [x.ref] : self) calms.add(who); };
      for (const [sid, text] of db.scripts) note(text, db.attached.get(sid) ?? []);
      for (const d of db.dials.values()) for (const i of d.infos.values()) if (/setfight/i.test(i.result ?? '')) note(i.result, i.actor ? [i.actor] : []);
    }
    return !calms.has(id);
  }
  /** The people whose lines alone write this value of a global; empty when a script or anybody's line does. */
  let writers = null;
  function onlyFrom(name, value) {
    if (!writers) {
      writers = new Map(); // "global=value" -> actors ('' anybody)
      const note = (text, who) => { for (const m of String(text ?? '').replace(/;.*$/gm, '').matchAll(/^\s*set\s+"?([\w]+)"?\s+to\s+(.+?)\s*$/gim)) { const k = `${m[1].toLowerCase()}=${/^-?\d+$/.test(m[2]) ? Number(m[2]) : '?'}`; writers.set(k, (writers.get(k) ?? new Set()).add(who)); } };
      for (const text of db.scripts.values()) note(text, '');
      for (const d of db.dials.values()) for (const i of d.infos.values()) note(i.result, i.actor ?? '');
    }
    const who = [...(writers.get(`${name}=${value}`) ?? [])];
    return who.includes('') || writers.has(`${name}=?`) ? [] : who;
  }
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
    out.sort((x, y) => outOfReach(x) - outOfReach(y) || (placedAt.get(x.id).cell === nearCell ? 0 : 1) - (placedAt.get(y.id).cell === nearCell ? 0 : 1)
      || (db.interiors.has(placedAt.get(x.id).cell) ? 0 : 1) - (db.interiors.has(placedAt.get(y.id).cell) ? 0 : 1) || x.id.localeCompare(y.id));
    return out;
  }
  function chainSpeaker(chain, base, nearCell) {
    const fits = (n) => !!n && chain.every((l) => speakerFits(n, l.info, ex.infos.get(l.info.id))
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
    const chains = choicePaths(dial, info);
    if (!chains.length) return { cost: 1000, why: `no INFO of "${dial.id}" offers the choice INFO ${info.id} answers` };
    let best = null, branch = false, choiceShadow = null, greetBlock = null, dominated = null, deadSpeaker = null, hostile = null, goneSpeaker = null, menuBlock = null, refused = null;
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
      let ok = true, first = [], again = false, twins = [];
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
        if (!s) { ok = false; refused ??= sayCond(asking, npc, sim); break; }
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
          // The same answer that writes the same stage in other words (Meryn Othralas pays 1800 for one mistake,
          // 2000 for none): what the evening on the stage came to decides, and both are the step.
          if (li === chain.length - 1) twins = [...dial.infos.values()].filter((x) => x !== link.info && speakerFits(npc, x, ex.infos.get(x.id)) && x.conds.map(decodeCond).some((c) => c.kind === 'func' && c.fn === 50 && c.cmp === 'eq' && c.value === link.n) && parseScript(String(x.result ?? '')).stagesSet.some((w) => w.quest === questId && w.index === stage) && choicesOffered(x.result).length === choicesOffered(link.info.result).length).map((x) => x.id);
        }
        if (li !== chain.length - 1) applyLine(sim, link.info.result, npc);
      }
      if (!ok) continue;
      // A speaker this path killed (an earlier step's dead seam or kill, OT3-884: FG_AlofsFarm 15's
      // "Alof is dead" seam, then Alof's own stage-30 line) answers nothing: the per-character view
      // holds the body disabled (actorProbeOff), as the dead are.
      // So does somebody a script laid dead with an earlier stage (BM_SkaalAttack 20: the guard "skaal_guard2", SetHealth 0). A line
      // that names nobody is then somebody else's to say (25: any other of the Skaal).
      if (sim.dead.has(npc.id) || sim.laid.has(npc.id)) { deadSpeaker ??= npc.id; more = true; continue; }
      if (sim.off.has(npc.id)) { goneSpeaker ??= npc.id; more = true; continue; }
      if (state.beast.has(npc.id)) { hostile ??= `${npc.id} fights as a werewolf from here on`; continue; }
      const calm = calmedBy(npc, sim);
      if (calm?.no) { hostile ??= calm.no; continue; }
      // A value only somebody who is gone on this path would have written is another branch's (Gaea Artoria's
      // artoriachosen, once Saenus Lusius was chosen).
      if (seams.some((x) => x.k === 'global' && onlyFrom(x.name, x.value).length && onlyFrom(x.name, x.value).every((id) => sim.off.has(id)))) { branch = true; continue; }
      // A chain that needs THIS quest elsewhere than the path put it is another branch.
      if (seams.some((x) => x.k === 'journal' && x.quest === questId)) { branch = true; continue; }
      const plain = seams.filter((x) => x.k !== 'requires');
      const cost = plain.length + plain.filter((x) => x.k === 'unsupported').length * 100 + (kind === 'greeting' ? 0.5 : 0) + chain.length * 0.01;
      const rank = cost + (first.length ? 50 : 0); // among chains only: the step's cost stays its seams'
      if (first.length) more = true;
      if (!best || rank < best.rank) best = { chain, seams, sim, cost, rank, npc, first, again, same, twins, calm };
      }
    }
    if (!best) {
      return { cost: 1000, why: branch ? `another branch (INFO ${info.id})`
        : deadSpeaker ? `the speaker ${deadSpeaker} is dead on this path (INFO ${info.id})`
        : menuBlock ? `the menu of INFO ${menuBlock} is answered before anything else is asked (INFO ${info.id})`
        : hostile ? `${hostile} (INFO ${info.id})`
        : goneSpeaker ? `the speaker ${goneSpeaker} is gone on this path (INFO ${info.id})`
        : choiceShadow ? `INFO ${choiceShadow.info} answers choice ${choiceShadow.n} first (INFO ${info.id})`
          : dominated ? `INFO ${dominated.info} always answers before INFO ${dominated.of} (the same filters or fewer, earlier in "${dial.id}")`
          : greetBlock ? `the greeting INFO ${greetBlock.info} ${greetBlock.what} before "${dial.id}" can be asked (INFO ${info.id})` : `INFO ${info.id}: a condition no value meets${refused ? ` (${refused})` : ''}` };
    }
    const { chain, sim, npc, first, again, same, twins, calm } = best;
    const seams = bringOut(best.seams.map((x) => (x.k === 'global' && x.value === 1 && wornSets(x.name) ? { k: 'worn', id: wornItem(x.name, state), name: x.name }
      : x.k === 'local' && x.value === 1 && wornSets(`${x.npc}.${x.name}`) ? { k: 'worn', id: wornItem(`${x.npc}.${x.name}`, state), npc: x.npc, name: x.name }
      : x.k === 'local' && x.value === 1 && drawnFor(x.npc, x.name) ? { k: 'worn', id: drawnFor(x.npc, x.name), npc: x.npc, name: x.name, drawn: true }
      : x.k === 'local' && x.value === 1 && spellOf(x.npc, x.name) ? { k: 'spell', id: spellOf(x.npc, x.name), npc: x.npc, name: x.name }
      : x.k === 'local' && x.value === 1 && plantedIn(x.npc, x.name) ? { k: 'put', ...plantedIn(x.npc, x.name), npc: x.npc, name: x.name } : x)).flatMap((x) => ledTo(x) ?? (beaten(x) ? [{ ...x, beat: true }] : fought(x, state))), state);
    for (const x of seams) if (x.k === 'dead' || x.k === 'global') applySeam(sim, x);
    // A victim another death brings comes after it.
    seams.sort((x, y) => (x.by && x.by === y.npc ? 1 : y.by && y.by === x.npc ? -1 : 0));
    for (const x of seams) delete x.by;
    sim.talked.add(npc.id);
    leaveMenu(npc, dial, chain[chain.length - 1].info, sim);
    settleMoves(sim); // a journal seam of another quest can gate a script move too
    const at = seams.find((x) => x.k === 'led' && x.npc === npc.id) ?? whereIs(npc.id, sim);
    const requires = [...new Set(seams.filter((x) => x.k === 'requires').map((x) => x.what))];
    const step = {
      act: 'talk', stage, npc: npc.id, cell: at.cell, pos: at.pos, topic: kind === 'topic' ? dial.id : null,
      expectInfo: chain[0].info.id, choices: chain.slice(1).map((l) => ({ n: l.n, expectInfo: l.info.id })), seams: seams.filter((x) => x.k !== 'requires'),
    };
    if (requires.length) step.requires = requires;
    // The disposition its lines ask for: whoever has joined a house the speaker cares less for stands lower than somebody
    // new does (b8_meetvivec 25: Tholer Saryoni wants 70, and 45 is what a colonist of the Company has). The runner lifts it.
    const mood = npc.creature ? 0 : Math.max(0, inTalk?.mood ?? 0, ...chain.map((l) => ex.infos.get(l.info.id)?.disposition ?? 0));
    if (mood > 0) step.mood = mood;
    // A line for somebody nobody looks for (town_balmora 35: five dead in the Council Club, and no bounty): it is paid first.
    if (seams.some((x) => x.k === 'dead') && chain.some((l) => l.info.conds.map(decodeCond).some((c) => c.kind === 'func' && c.fn === 43 && compare(0, c.cmp, c.value) && !compare(1000, c.cmp, c.value)))) step.noBounty = true;
    if (first.length) step.mayAnswerFirst = first.slice(0, 5);
    if (again) step.again = true;
    // Another line of the same topic with the very same result is the same step in other words (MG_PayDues 100:
    // Ranis Athrys says it one way to whom she has taken in herself, another way to everybody else).
    for (const [at, id] of [[step, step.expectInfo], ...step.choices.map((x) => [x, x.expectInfo])]) {
      const all = [...new Set([...(at === step ? same : []), ...(at === step.choices.at(-1) ? twins : []), ...sameResult(id, dial, npc), ...sameMenu(id, [step, ...step.choices].indexOf(at), step.choices, dial, npc), ...(at === step && !step.choices.length ? eitherWay(id, dial, npc, state, questId, stage) : [])])];
      if (all.length) at.sameInfo = all;
    }
    const ends = step.choices.length ? [] : eitherWay(step.expectInfo, dial, npc, state, questId, stage).flatMap((id) => parseScript(String(infoById.get(id).result ?? '')).stagesSet.filter((w) => w.quest === questId).map((w) => w.index));
    if (ends.some((x) => x !== stage)) step.oneOf = [...new Set([stage, ...ends])];
    if (at.spots) step.spots = at.spots;
    if (calm) { step.beside = calm.beside; step.within = calm.within; sim.calm.add(npc.id); }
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
  /** The other lines of the topic (or of all greetings) that do exactly what line `id` does. */
  const outcome = (text) => [...new Set(String(text ?? '').replace(/;.*$/gm, '').toLowerCase().split(/\r?\n/).map((l) => l.replace(/["',]/g, ' ').replace(/\s+/g, ' ').trim()).filter((l) => l && !/^(messagebox|goodbye)\b/.test(l)))].sort().join('\n');
  function sameResult(id, dial, npc) {
    const want = outcome(infoById.get(id)?.result);
    if (!want) return [];
    const dials = dial.type === 2 ? [...db.dials.values()].filter((d) => d.type === 2) : [dial];
    return dials.flatMap((d) => [...d.infos.values()]).filter((i) => i.id !== id && (!i.actor || i.actor === npc.id) && outcome(i.result) === want && speakerFits(npc, i, ex.infos.get(i.id))).map((i) => i.id);
  }
  /** The lines of the topic that open the menu of line `id` with the answer the plan gives next on it, and do nothing else that
   *  `id` does not: Iulus Truptor offers one answer more to whoever has 100 gold, Crassius Curio to whoever has 500. */
  function sameMenu(id, k, choices, dial, npc) {
    const next = choices[k];
    if (!next) return [];
    const labels = (text) => [...String(text ?? '').replace(/;.*$/gm, '').matchAll(/^\s*choice\b(.*)$/gim)].flatMap((m) => [...m[1].matchAll(/"([^"]*)"\s*,?\s*(\d+)/g)].map((x) => `${x[2]} ${x[1].toLowerCase().trim()}`));
    const rest = (text) => outcome(text).split('\n').filter((l) => l && !/^choice\b/.test(l)).join('\n');
    const own = infoById.get(id)?.result, label = labels(own).find((l) => l.startsWith(`${next.n} `));
    if (!label) return [];
    const at = k > 0 ? choices[k - 1].n : 0; // the answer this menu comes after
    const dials = dial.type === 2 ? [...db.dials.values()].filter((d) => d.type === 2) : [dial];
    return dials.flatMap((d) => [...d.infos.values()]).filter((i) => i.id !== id && (!i.actor || i.actor === npc.id) && labels(i.result).includes(label) && rest(i.result) === rest(own)
      && i.conds.map(decodeCond).every((c) => !(c.kind === 'func' && c.fn === 50) || compare(at, c.cmp, c.value)) && speakerFits(npc, i, ex.infos.get(i.id))).map((i) => i.id);
  }
  /** What a script reads out of a container into a person's local, 1 while the things lie there: Galbedir's desk
   *  ("ajira".gemInDesk) and the chests like it, or the person's own script (Stacey: the dagger and the note).
   *  { container, items, cell, pos, refKey }, or null. */
  let planted = null;
  function plantedIn(npc, name) {
    if (!planted) {
      planted = new Map();
      for (const [sid, text] of db.scripts) {
        if (!/getitemcount/i.test(text)) continue;
        const own = db.attached.get(sid) ?? [];
        for (const st of statements(text, new Map())) {
          if (st.op !== 'set' || st.args[1] !== '1') continue;
          const m = /^"?([^".]+)"?\.(\w+)$/.exec(st.args[0]), local = m ? `${m[1]}:${m[2]}` : own.find((o) => ex.npcs.has(o)) && `${own.find((o) => ex.npcs.has(o))}:${st.args[0]}`;
          const seen = (st.unsure ?? []).map((t) => /^(?:"?([^">]+?)"?\s*->\s*)?getitemcount\s*,?\s*"?([^"]+?)"?\s*(?:>\s*0|>=\s*1)$/.exec(t)).filter(Boolean);
          const chest = own.find((o) => !ex.npcs.has(o) && !ex.creatures.has(o)); // its own GetItemCount
          if (chest) for (const [k, c, v] of st.asked) if (k[0] === 'i' && c === 'gt' && v === 0 && !/player"?\s*->\s*getitemcount/i.test(text)) seen.push([null, chest, k.slice(2)]);
          const box = seen.length && (seen[0][1] ?? chest);
          if (!local || !box || box === 'player' || seen.some((x) => (x[1] ?? box) !== box) || planted.has(local)) continue;
          const at = [...db.placed].find(([, p]) => p.id === box);
          if (at) planted.set(local, { container: box, items: seen.map((x) => x[2]), cell: at[1].cell, pos: (at[1].pos ?? [0, 0, 0]).map((n) => Math.round(n)), refKey: at[0] });
        }
      }
    }
    return planted.get(`${npc}:${name}`) ?? null;
  }
  function applySeam(s, x) {
    if (x.k === 'journal') s.journal.set(x.quest, x.value);
    else if (x.k === 'global') s.globals.set(x.name, x.value);
    else if (x.k === 'vampire') { s.globals.set('pcvampire', 1); s.globals.set('vampclan', CLANS.indexOf(x.clan) + 1); }
    else if (x.k === 'item') s.items.set(x.id, (s.items.get(x.id) ?? 0) + x.n);
    else if (x.k === 'dead') { if (x.counts) { if (x.counts.npc) s.locals.set(`${x.counts.npc}:${x.counts.name}`, x.counts.value); else s.globals.set(x.counts.name, x.counts.value); } s.dead.add(x.npc); s.kills.set(x.npc, Math.max(x.n ?? 1, s.kills.get(x.npc) ?? 0)); deathSets(s, x.npc); }
    else if (x.k === 'soul') s.locals.set(`${x.npc}:${x.name}`, x.value);
    else if (x.k === 'faction') s.faction.set(x.id, Math.max(s.faction.get(x.id) ?? 0, x.rank));
    else if (x.k === 'expel') s.expelled.add(x.faction);
    else if (x.k === 'local' || x.k === 'led') s.locals.set(`${x.npc}:${x.name}`, x.value);
    else if (x.k === 'disposition') s.disp.set(x.npc, (s.disp.get(x.npc) ?? 0) + x.value);
    else if (x.k === 'hour') s.hour = x.value;
    else if (x.k === 'clothes') s.clothes = x.value;
    else if (x.k === 'health') s.health = x.value;
    else if (x.k === 'put') { s.locals.set(`${x.npc}:${x.name}`, 1); for (const i of x.items) s.items.delete(i); }
    else if (x.k === 'worn') { if (x.npc) s.locals.set(`${x.npc}:${x.name}`, 1); else if (x.name) s.globals.set(x.name, 1); s.items.set(x.id, Math.max(1, s.items.get(x.id) ?? 0)); }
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
  let beyond = 0; // a path to this stage goes on past a finished one: there is more to say after the end (TT_MountKand 110, asked at 100)
  function pathWithout(q, not) {
    const key = `${q.id}|${beyond}|${[...not.keys()].sort((a, b) => a - b).join()}`;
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
    // back from (mv_strayedpilgrim 40 to 100). A plain "another branch" is played with --branches, else only said.
    const setters_ = (st) => (setters.get(`${q.id}:${st}`) ?? []).length > 0;
    for (const st of endings ? [...main.stages].reverse() : []) { // a long search, for --endings alone
      const has = (p) => p.steps.some((x) => x.stage === st && !shut(x));
      const why = main.skipped.find((x) => x.stage === st)?.why ?? '';
      if (main.steps.some((x) => x.stage === st) || others.some(has) || !setters_(st) || (/^(?:another way|no way|only with|no setter|no placed|a creature)/.test(why) || (endings !== 'branches' && /^another branch/.test(why) && !/writes it (?:at the death of .+ )?only while /.test(why)))) continue;
      let found = wayTo(q, st, exclude, 150);
      if (!found) { beyond = st; found = wayTo(q, st, exclude, 20); beyond = 0; }
      if (!found) { // said, not passed over: what stops it where every other end of the quest is left out
        const last = why ? null : pathWithout(q, new Map([...main.stages.filter((x) => x !== st && (x > st || [...q.infos.values()].some((i) => i.index === x && i.finished))).map((x) => [x, `not on the way to ${st}`])]));
        const step = last?.steps.find((x) => x.stage === st), off = (x) => x.why ?? (shadowed(x) ? `INFO ${x.mayAnswerFirst[0]} answers before INFO ${x.expectInfo}` : x.seams?.find((y) => y.k === 'unsupported')?.what);
        const early = step && !shut(step) ? last.steps.find((x) => x.stage < st && shut(x)) : null;
        const because = early ? `stage ${early.stage} before it: ${off(early)}` : step ? off(step) : last?.skipped.find((x) => x.stage === st)?.why;
        if (!why) main.skipped.push({ stage: st, why: `no way found: ${because ?? 'no path of the quest comes to it'}` });
        continue;
      }
      const hook = found.steps.findIndex((x) => x.act === 'hook'); // past the stage: the way ends before it
      if (hook >= 0) found.steps = found.steps.slice(0, hook);
      // Past the stage the way ends before the first step the game answers another way there (tr09_journalist 50: whoever has
      // Trels Varis' word cannot hear the menu again that 60 stands on): 60 is played by the plans that come without 50.
      const reached = found.steps.findIndex((x) => x.stage === st), stop = found.steps.findIndex((x, i) => i > reached && shut(x));
      if (stop >= 0) found.steps = found.steps.slice(0, stop);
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

  /** Two for one writ (Idroso Vendu and Ethal Seloth, Navil and Ranes Ienith): each one's script writes 75 or 85
   *  while the other lives, 80 or 90 when both lie dead. The path kills both; one alone is an ending of its own. */
  function oneAlone(quest) {
    const out = [];
    for (const [key, kill] of killSet) {
      const m = /^(.*):(\d+)$/.exec(key);
      if (m[1] !== quest) continue;
      const all = statements(db.scripts.get(kill.script), db.globals).filter((x) => x.op === 'journal' && x.args[0] === quest);
      if (kill.worn) for (const x of all) if (Number(x.args[1]) !== Number(m[2]) && x.unsure?.some((t) => t.startsWith(`"${kill.actor}"`) && /ondeath/.test(t))) out.push([Number(x.args[1]), `an ending of its own (the same death without ${kill.worn} in hand)`]);
      const other = all.filter((x) => Number(x.args[1]) === Number(m[2])).flatMap((x) => x.asked).find(([k, c, v]) => k[0] === 'd' && k !== `d:${kill.actor}` && c === 'eq' && v === 0)?.[0];
      if (other && all.some((x) => x.asked.some(([k, c, v]) => k === other && c === 'ne' && v === 0))) out.push([Number(m[2]), `an ending of its own (only while ${other.slice(2)} lives)`]);
    }
    return out;
  }
  /** The stages the death of `kill.actor` writes once `other` lies dead as well (seen, or not seen). */
  const bothDead = (kill, quest, other) => [...new Set(statements(db.scripts.get(kill.script), db.globals).filter((x) => x.op === 'journal' && x.args[0] === quest && x.asked.some(([k, c, v]) => k === `d:${other}` && c === 'ne' && v === 0)).map((x) => Number(x.args[1])))].sort((a, b) => a - b);
  /** Does the victim's own script call `who` in (Navil Ienith, hit or dying: PlaceAtPC "ranes ienith")? */
  const callsIn = (script, who) => [...String(db.scripts.get(script) ?? '').replace(/;.*$/gm, '').matchAll(/^\s*placeat(?:pc|me)\s*,?\s*(?:"([^"]+)"|(\S+))/gim)].some((m) => (m[1] ?? m[2]).toLowerCase() === who);
  /** A stage an item's own script writes (Keening once it is carried; the Book of Sovngarde and the cure when
   *  used): { item, use }. The item is given and used for real, no hook stands in for that. */
  /** Whom a used thing works for: the globals its script wants first (lycanthropycure: PCWerewolf 1, and returns for anybody else). */
  function usedBy(script, quest, stage, state) {
    const at = statements(db.scripts.get(script), db.globals, { returns: true }).filter((x) => x.op === 'journal' && x.args[0] === quest && Number(x.args[1]) === stage);
    const asks = at.map((x) => x.asked.filter(([k, c, v]) => k.startsWith('g:') && !compare(standing(state, k), c, v))).sort((a, b) => a.length - b.length)[0] ?? [];
    return asks.map(([k, c, v]) => ({ k: 'global', name: k.slice(2), value: satisfying(c, v) })).filter((x) => x.value !== null);
  }
  /** Where the quest must stand for `script` to write `stage`, when it does not stand there ('' when it does): the
   *  hook would write what the game cannot (EB_Bone 50 is asked below 40, and the bone was laid down at 40). */
  function past(script, quest, stage, state) {
    const all = statements(db.scripts.get(script), db.globals, { returns: true }), at = all.filter((x) => x.op === 'journal' && x.args[0] === quest && Number(x.args[1]) === stage);
    // A local it waits for, that it sets itself from some stage on (boneScript: `summon` 1 from 60, then the ghost's death is 90).
    const from = (x) => (x.unsure ?? []).flatMap((t) => { const m = /^(\w+)\s*=+\s*([1-9]\d*)$/.exec(t), by = m ? all.filter((y) => y.op === 'set' && y.args[0] === m[1] && y.args[1] === m[2]) : []; return by.length === 1 ? by[0].asked.filter(([, c]) => c === 'ge' || c === 'gt') : []; });
    // An index the journal has no page for is no branch: another script writes it on the way (ms_warlords_a: 30, a day later 35, then 40).
    const cur = state.journal.get(quest) ?? 0, unnamed = [...setters.keys()].filter((k) => k.startsWith(`${quest}:`)).map((k) => Number(k.slice(quest.length + 1))).filter((n) => n > cur && n < stage && !stagesIn(db.dials.get(quest)).some((x) => x.index === n));
    const no = at.map((x) => [...x.asked, ...from(x)].filter(([k, c, v]) => k === `j:${quest}` && ![cur, ...unnamed].some((n) => compare(n, c, v))));
    return at.length && no.every((x) => x.length) ? `while ${quest} is ${no[0].map(([, c, v]) => `${c} ${v}`).join(' and ')}, and it stands at ${cur}` : '';
  }
  /** WHERE THE CHARACTER GOES FOR A SCRIPT TO RUN ON THEM, so that the script writes the stage and no hook does: to the
   *  thing or the body it is attached to when it asks for no more than that they are near; `touch`: they activate it
   *  (a note on a table); `strike`: they fight its owner, to `below` points of health (Ulfgar speaks at 50), to the
   *  floor (`fatigue`: Denegor) or to the death; `carry`: it lies in the pack. null: it asks for more, or nobody
   *  knows where it is. `seams`: what must be in the pack, or in a chest (Jeanne's bone). */
  let objectAt = null;
  const thingAt = (id) => {
    if (!objectAt) { objectAt = new Map(); for (const [refKey, p] of db.placed) if (!objectAt.has(p.id)) objectAt.set(p.id, { cell: p.cell, pos: (p.pos ?? [0, 0, 0]).map((n) => Math.round(n)), refKey, ...(p.lock ? { lock: p.lock } : {}) }); }
    return objectAt.get(id);
  };
  const CARRIED = new Set(['MISC', 'WEAP', 'ARMO', 'CLOT', 'INGR', 'BOOK', 'ALCH', 'APPA', 'LOCK', 'PROB', 'REPA', 'LIGH']);
  function reachOf(script, quest, stage, state) {
    const text = String(db.scripts.get(script) ?? ''), all = statements(text, db.globals, { returns: true }), owners = db.attached.get(script) ?? [];
    const own = owners.find((o) => scriptOf.has(o) && victimAt.has(o)) ?? owners.find((o) => thingAt(o)) ?? owners[0] ?? null;
    const body = own !== null && (ex.npcs.has(own) || ex.creatures.has(own));
    const spot = (id) => { const at = victimAt.has(id) ? whereIs(id, state) : thingAt(id); return at?.cell && at.pos ? { npc: id, cell: at.cell, pos: at.pos, ...(at.refKey ? { refKey: at.refKey } : {}) } : null; };
    for (const st of all) {
      if (st.op !== 'journal' || st.args[0] !== quest || Number(st.args[1]) !== stage) continue;
      const seams = [];
      let touch = /^\s*if\s*\(?\s*onactivate\s*=+\s*0\s*\)?\s*[\r\n]+\s*return\b/im.test(text), strike = null, victim = null, fits = true, near = false;
      for (const t of st.unsure ?? []) {
        let m;
        if (/^getdistance[ ,]+"?player"?\s*<=?\s*\d+$/.test(t)) near = true;
        else if (/^onactivate\s*=+\s*1$/.test(t)) touch = true;
        else if ((m = /^gethealth\s*(<=?)\s*(\d+)$/.exec(t)) && body) { victim = own; strike = Number(m[2]) <= 1 ? { dead: true } : { below: Number(m[2]) }; }
        else if (/^gethealth\s*>=?\s*\d+$/.test(t) && body) continue;
        else if ((m = /^"([^"]+)"\s*->\s*\(?\s*ondeath\s*=+\s*1\s*\)?$/.exec(t))) { victim = m[1]; strike = { dead: true }; }
        else if ((m = /^"([^"]+)"\s*->\s*getitemcount[ ,]+"?([^"]+?)"?\s*(?:>\s*0|>=\s*1)$/.exec(t)) && m[1] !== 'player' && db.kinds.get(m[1]) === 'CONT' && thingAt(m[1])) { const at = thingAt(m[1]); seams.push({ k: 'put', container: m[1], items: [m[2]], cell: at.cell, pos: at.pos, refKey: at.refKey, ...(at.lock ? { lock: at.lock } : {}) }); }
        else if (/^(?:not\s+)?gettarget[ ,]+"?player"?\s*=+\s*1$/.test(t) && strike) continue; // whom the dying looked at: either way
        else if ((m = /^(\w+)\s*(==?|<|>=)\s*(\d+)$/.exec(t)) && declaresLocal(text, m[1])) {
          if (compare(0, m[2] === '<' ? 'lt' : m[2] === '>=' ? 'ge' : 'eq', Number(m[3]))) continue;
          const by = all.find((x) => x.op === 'set' && x.args[0] === m[1] && x.args[1] === m[3]);
          if (by?.unsure?.some((u) => /^onknockout\s*=+\s*1$/.test(u)) && body) { victim = own; strike = { fatigue: true }; }
          else if (by && /->\s*\(?\s*ondeath/.test((st.unsure ?? []).join(' '))) { // what brings the ghost: the bone in the chest
            const box = (by.unsure ?? []).map((u) => /^"([^"]+)"\s*->\s*getitemcount[ ,]+"?([^"]+?)"?\s*(?:>\s*0|>=\s*1)$/.exec(u)).find(Boolean), at = box && box[1] !== 'player' ? thingAt(box[1]) : null;
            if (at && !state.laid?.has(`${box[1]}:${box[2]}`)) seams.push({ k: 'put', container: box[1], items: [box[2]], cell: at.cell, pos: at.pos, refKey: at.refKey, ...(at.lock ? { lock: at.lock } : {}) });
          } else { fits = false; break; } // the ghost of the dwarven bone: summoned once the bone lies there
        } else { fits = false; break; }
      }
      for (const [k, c, v] of fits ? st.asked : []) {
        if (compare(standing(state, k), c, v)) continue;
        if (k === `j:${quest}`) { fits = false; break; } // it waits for an index somebody writes later (ms_warlords_a 35)
        const want = satisfying(c, v);
        if (k[0] === 'i' && want > 0) seams.push({ k: 'item', id: k.slice(2), n: want });
        else if (k[0] === 'g' && want > 0) { // a count of deaths is fought for (riekkilled 5, trollsdead 8)
          const fight = fought({ k: 'global', name: k.slice(2), value: want }, state);
          if (fight.some((x) => x.k === 'dead')) seams.push(...fight); else { fits = false; break; }
        }
        else { fits = false; break; }
      }
      if (!fits) continue;
      if (victim) {
        const at = spot(victim);
        if (at && !state.dead.has(victim) && !state.off.has(victim)) return { reach: { ...at, strike }, seams };
        continue;
      }
      if (seams.some((x) => x.k === 'put') || (own === null && seams.some((x) => x.k === 'dead'))) return { seams };
      if (own === null) continue;
      if (body ? !state.dead.has(own) && !state.off.has(own) : !touch && !near && CARRIED.has(db.kinds.get(own))) {
        if (!body) return { carry: own, seams };
        const at = spot(own);
        if (at) return { reach: { ...at, ...(touch ? { touch: true } : {}) }, seams };
      } else if (!body) { const at = spot(own); if (at) return { reach: { ...at, ...(touch ? { touch: true } : {}) }, seams }; }
    }
    return null;
  }
  function itemOf(script, quest, stage) {
    const item = (db.attached.get(script) ?? []).find((o) => !ex.npcs.has(o) && !ex.creatures.has(o));
    const text = String(db.scripts.get(script) ?? '');
    if (!item || !/\bonpcequip\b/i.test(text)) return {};
    const all = statements(text, db.globals, { returns: true }).filter((x) => x.op === 'journal' && x.args[0] === quest && Number(x.args[1]) === stage);
    return all.length ? { item, ...(all.some((x) => x.unsure?.some((t) => /^onpcequip\s*=+\s*1$/.test(t))) ? { use: true } : {}) } : {};
  }
  /** After a kill that ends at one stage or another (a contract: 80 when it was seen, 90 when not), the lines for the
   *  other one that write this stage or the one that stands for it (MT_WritVendu: 100 after 80, 110 after 90). */
  function eitherWay(id, dial, npc, state, questId, stage) {
    if (!state.either) return [];
    const own = [...dial.infos.values()].filter((x) => x.id !== id && speakerFits(npc, x, ex.infos.get(x.id)) && parseScript(String(x.result ?? '')).stagesSet.some((w) => w.quest === questId && w.index >= stage));
    return own.filter((x) => x.conds.map(decodeCond).some((c) => c.kind === 'journal' && c.name === questId && c.cmp === 'eq' && state.either.includes(c.value))).map((x) => x.id);
  }
  /** The stages of other quests after which nobody else's line answers before line `x` ("latest rumors": BM_Rumors 50). */
  function askable(x, state, questId) {
    const npc = ex.npcs.get(x.actor), dial = infoDial.get(x.id), sim = cloneState(state), out = [], chain = [{ info: x }];
    for (let tries = 0; npc && tries < 8; tries++) {
      const neg = shadows(dial, x, npc, sim).map((id) => journalNegation(infoById.get(id), chain, sim, questId, npc)).find(Boolean);
      if (!neg) break;
      out.push(neg);
      applySeam(sim, neg);
    }
    return out;
  }
  /** The spell the character must have for `npc`'s own script to set `name` to 1 (korstScript: hasdisease follows
   *  "werewolf blood" every frame). */
  function spellOf(npc, name) {
    const st = statements(db.scripts.get(scriptOf.get(npc)), new Map()).find((x) => x.op === 'set' && x.args[0] === name && x.args[1] === '1' && x.unsure?.length === 1);
    return /^player\s*->\s*getspell\s*"?([^"=]+?)"?\s*=+\s*1$/.exec(st?.unsure[0] ?? '')?.[1] ?? null;
  }
  /** Those whose deaths a script waits for one by one while their own scripts raise them again (colonySpriggan4:
   *  deathvar 3 of BM_Spriggan_co1 to co4), the script's owner last: [{ npc, cell, pos, refKey, n }]. */
  function fallsOf(script, quest, stage) {
    const own = (db.attached.get(script) ?? []).find((o) => ex.creatures.has(o) || ex.npcs.has(o));
    const at = statements(db.scripts.get(script), new Map()).find((x) => x.op === 'journal' && x.args[0] === quest && Number(x.args[1]) === stage);
    const mine = at?.unsure?.map((t) => /^(\w+)\s*=+\s*(\d+)$/.exec(t)).find(Boolean);
    if (!own || !mine || !/^\s*resurrect\b/im.test(String(db.scripts.get(script)))) return [];
    const all = [...at.unsure.map((t) => /^"?([^"]+)"?\s*\.\s*(\w+)\s*>=\s*(\d+)$/.exec(t)).filter((m) => m && m[2] === mine[1]).map((m) => ({ npc: m[1], n: Number(m[3]) })), { npc: own, n: Number(mine[2]) }];
    return all.length > 1 && all.every((v) => victimAt.has(v.npc)) ? all.map((v) => { const p = victimAt.get(v.npc); return { npc: v.npc, cell: p.cell, pos: p.pos, ...(p.refKey ? { refKey: p.refKey } : {}), n: v.n }; }) : [];
  }
  /** The stage of `quest`, beyond `cur`, that no journal line has and at which alone `id`'s own script brings them
   *  out (Gaenor_b: MS_Natural 25, written by GaenorTimer after three days away): the step before the talk or kill. */
  function outAt(id, quest, cur) {
    const own = scriptOf.get(id), all = statements(db.scripts.get(own), new Map()).filter((x) => (x.op === 'enable' || x.op === 'disable') && (x.ref === null || x.ref === id));
    const ask = (x) => x.asked.filter(([k]) => k === `j:${quest}`), at = (v) => (x) => ask(x).length > 0 && ask(x).every(([, c, n]) => compare(v, c, n));
    if (!all.some((x) => x.op === 'disable' && at(cur)(x)) || all.some((x) => x.op === 'enable' && at(cur)(x))) return null;
    const v = all.filter((x) => x.op === 'enable').flatMap(ask).find(([, c, n]) => c === 'eq' && n > cur && !stagesOfQuest(quest).includes(n))?.[2];
    for (const [sid, text] of v === undefined ? [] : db.scripts) {
      if (!statements(text, new Map()).some((x) => x.op === 'journal' && x.args[0] === quest && Number(x.args[1]) === v)) continue;
      const days = daysOf(sid, quest, v);
      return { act: 'script', stage: v, script: sid, seams: [], ...(days ? { days } : {}) };
    }
    return null;
  }
  const leavesAt = (id, quest, stage) => {
    const all = statements(db.scripts.get(scriptOf.get(id)), new Map()).filter((x) => (x.op === 'disable' || x.op === 'enable') && (x.ref === null || x.ref === id));
    return all.length > 0 && all.every((x) => x.op === 'disable') && all.some((x) => !x.unsure && x.asked.some(([k, cmp, v]) => k === `j:${quest}` && cmp === 'eq' && v === stage));
  };
  /** ... or the line itself has them attack the character (Umbra's "die like a warrior", choice 1): somebody who
   *  fights is in no mood to be asked for the other answer. */
  const attacksAfter = (step) => [step.expectInfo, ...(step.choices ?? []).map((x) => x.expectInfo)].some((id) => {
    let depth = 0;
    return String(infoById.get(id)?.result ?? '').replace(/;.*$/gm, '').split(/\r?\n/).some((l) => { if (/^\s*if\b/i.test(l)) depth++; else if (/^\s*endif\b/i.test(l)) depth--; return depth <= 0 && /^\s*startcombat\s*,?\s*"?player\b/i.test(l); });
  });
  /** The journal entries of `q`. A quest none of whose entries anybody writes has the stages its lines do write, which
   *  have no entry (ic12_dinner_not: Iulus Truptor's greeting writes 1, and the journal only has a 0). */
  const stagesIn = (q) => {
    const have = [...q.infos.values()].filter((i) => !i.isName), written = (i) => (setters.get(`${q.id}:${i}`) ?? []).length || killSet.has(`${q.id}:${i}`);
    const bare = have.some((i) => written(i.index)) ? [] : [...setters.keys()].filter((k) => k.slice(0, k.lastIndexOf(':')) === q.id).map((k) => ({ index: Number(k.slice(k.lastIndexOf(':') + 1)) })).filter((i) => i.index > 0 && !have.some((x) => x.index === i.index));
    return [...have, ...bare].sort((a, b) => a.index - b.index);
  };
  const plans = [];
  const quests = [...db.dials.values()].filter((d) => !hand && d.type === 4 && (!questRe || questRe.test(d.id)));
  /** One greedy path through quest `q`, passing over the stages in `exclude` (stage -> why). */
  function planQuest(q, exclude) {
    const stages = stagesIn(q);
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
      // So it is when a new talk opens on a menu and only another quest's stage, set by hook, would keep that menu away (Kaye
      // asks about the staff at once: IC18_Silver_Staff 2 with IC18_Silver_not 1, and that is the way of whoever gave up).
      const detour = best?.step?.npc === last?.npc && best?.step?.topic && best.step.seams.some((x) => x.k === 'journal');
      const strikes = best?.step?.npc === last?.npc && best?.step?.topic && oneTalkOnly(last.npc);
      if ((detour || strikes || (!best?.step && /^the greeting INFO/.test(best?.why ?? ''))) && last?.act === 'talk' && !endsTalk(infoById.get(last.choices.at(-1)?.expectInfo ?? last.expectInfo)?.result)) {
        for (const s of cands.filter((x) => x.src === 'info')) {
          const t = talkStep(s, state, st.index, nearCell, q.id, last);
          if (t.step && t.step.npc === last.npc && !(detour && t.cost >= best.cost)) { best = t; break; }
        }
      }
      const kill = killSet.get(`${q.id}:${st.index}`);
      let refused = false; // a death that writes this stage, but not for a quest that stands where this one does
      if (kill && !best?.step && deafToDeath(kill, q.id, st.index)) return { cost: 1000, why: `${NOT_IN_OPENMW}: ${kill.script} returns while ${kill.actor} follows nobody (GetCurrentAiPackage != 3) before it asks OnDeath, and there the dead follow nobody` };
      if (kill && !best?.step && spentDeath(kill.script, q.id, st.index)) return { cost: 1000, why: `${NOT_IN_OPENMW}: ${kill.script} reads OnDeath earlier in the same run, and that read clears it` };
      if ((!best || !best.step || best.cost > 5) && kill && victimAt.has(kill.actor) && !fallsOf(kill.script, q.id, st.index).length) {
        const at = placedAt.has(kill.actor) && !(kill.worn ?? kill.held) ? whereIs(kill.actor, state) : victimAt.get(kill.actor), g = killGuards(kill, q.id, st.index, state);
        if (g) {
          best = { cost: 5, step: { act: 'kill', stage: st.index, npc: kill.actor, cell: at.cell, pos: at.pos, script: kill.script, seams: g.seams, ...(kill.means ? { means: kill.means } : {}), ...(g.activate ? { activate: true } : {}), ...(g.led && scriptOf.get(kill.actor) === kill.script ? { led: g.led } : {}), ...killNeeds(kill) }, sim: g.sim };
          if (kill.worn) best.step.seams = [...best.step.seams, { k: 'worn', id: kill.worn }];
          else if (kill.held && !(state.items.get(kill.held) > 0)) best.step.seams = [...best.step.seams, { k: 'item', id: kill.held, n: 1 }];
          best.sim.kills.set(kill.actor, (best.sim.dead.has(kill.actor) ? best.sim.kills.get(kill.actor) ?? 1 : 0) + 1);
          best.sim.dead.add(kill.actor);
          const beside = besideStage(kill.script, q.id, st.index), also = [...new Map([...deathSets(best.sim, kill.actor), ...alsoSet(beside)].map((x) => [`${x.npc ?? ''}:${x.name}`, x])).values()];
          carryOut(best.sim, beside, kill.actor);
          if (also.length) best.step.also = also; // the script does it in the game; said for the model and the footprints
          if (state.laid.has(kill.actor)) best.step.laid = true;
          const out = outAt(kill.actor, q.id, state.journal.get(q.id) ?? 0);
          if (out) best.first = out;
          const waits = waitedFor.get(kill.actor) ?? [], pre = waits.length ? askable(waits[0], state, q.id) : [];
          const via = waits.length ? meet(kill.actor, pre.reduce((s, x) => (applySeam(s, x), s), cloneState(state)), waits) : null;
          if (via) best.step.seams = [...pre, { ...via, leave: true }, ...best.step.seams];
          for (const x of best.step.seams.filter((y) => y.k === 'dead')) {
            const ends = bothDead(kill, q.id, x.npc);
            if (!ends.length) continue;
            best.step.oneOf = ends;
            best.sim.either = ends;
            if (x.bring && callsIn(kill.script, x.npc)) { best.step.then = x.npc; best.step.seams = best.step.seams.filter((y) => y !== x); }
          }
        } else if ((refused = true) && !best?.step) best = { cost: 1000, why: `another branch (${kill.script} writes it at the death of ${kill.actor} only while the quest stands elsewhere)` };
      }
      const byScript = cands.filter((x) => x.src === 'script' && !(best && !best.step && x.script === kill?.script) && !(refused && deathOnly(x.script, q.id, st.index)));
      const open = byScript.filter((x) => !past(x.script, q.id, st.index, state));
      const script = open.find((x) => (db.attached.get(x.script) ?? []).some((o) => victimAt.has(o) || thingAt(o))) ?? open[0]; // the copy somebody carries (weretrackerStatScript), not the one nobody does
      if (!script && byScript.length && !best?.step) best = { cost: 1000, why: `another branch (${byScript[0].script} writes it only ${past(byScript[0].script, q.id, st.index, state)})` };
      if ((!best || !best.step || best.cost > 10) && script) {
        const sim = cloneState(state), own = (db.attached.get(script.script) ?? [])[0] ?? null, side = besideStage(script.script, q.id, st.index), days = daysOf(script.script, q.id, st.index);
        carryOut(sim, side, own);
        const also = alsoSet(side);
        const worn = itemOf(script.script, q.id, st.index), first = worn.use ? usedBy(script.script, q.id, st.index, state) : [];
        best = { cost: 10, step: { act: 'script', stage: st.index, script: script.script, seams: first, ...worn, ...(days ? { days } : {}), ...(also.length ? { also } : {}) }, sim };
        const falls = fallsOf(script.script, q.id, st.index);
        // OT3-2308: the script writes it itself when the character goes there; what is left to a hook is what it asks beyond that.
        const way = !falls.length && !days && !worn.item ? reachOf(script.script, q.id, st.index, state) : null;
        if (way) {
          best.step.seams = [...best.step.seams, ...way.seams];
          for (const x of way.seams) if (x.k !== 'put') applySeam(best.sim, x); else best.sim.laid.add(`${x.container}:${x.items[0]}`);
          if (way.carry) best.step.item = way.carry;
          const got = way.carry ?? (way.reach?.touch && CARRIED.has(db.kinds.get(way.reach.npc)) && db.kinds.get(way.reach.npc) !== 'BOOK' ? way.reach.npc : null); // picked up
          if (got) best.sim.items.set(got, Math.max(1, best.sim.items.get(got) ?? 0));
          if (way.reach) best.step.reach = got === way.reach.npc ? { ...way.reach, takes: true } : way.reach;
          if (way.reach?.strike?.dead) { // one death, two ends (Tirvel Balen: 60 when they looked at the character, else 50): the one or the other
            const ends = stages.map((x) => x.index).filter((n) => n > st.index && (setters.get(`${q.id}:${n}`) ?? []).some((x) => x.script === script.script) && !past(script.script, q.id, n, state) && reachOf(script.script, q.id, n, state)?.reach?.strike?.dead);
            if (ends.length) { best.step.oneOf = [st.index, ...ends]; best.sameDeath = ends; }
          }
          if (way.reach?.strike?.dead) { best.sim.dead.add(way.reach.npc); best.sim.kills.set(way.reach.npc, Math.max(1, best.sim.kills.get(way.reach.npc) ?? 0)); }
        }
        if (falls.length) { best.step.falls = falls; for (const v of falls) { best.sim.dead.add(v.npc); best.sim.kills.set(v.npc, v.n); } }
      }
      return best ?? { why: 'no setter' };
    };
    for (let pass = 0; !done && pass <= stages.length; pass++) {
      for (const st of stages) {
        if (st.index <= cur) continue;
        const best = bestFor(st);
        if (!best.step) { skipped.set(st.index, best.why); continue; }
        skipped.delete(st.index);
        for (const n of best.sameDeath ?? []) skipped.set(n, `the same death writes ${st.index} or this (${best.step.script}): step ${st.index} takes either`);
        // OT3-884: the greeting the previous step's script forces (forceGreets) is played by that
        // ForceGreeting, not by our talk: the runner passes it once the journal reads its stage.
        const prev = plan.steps[plan.steps.length - 1];
        if (prev?.forceGreets && best.step.act === 'talk' && best.step.topic === null && best.step.npc === prev.forceGreets) best.step.forced = true;
        if (best.step.before) plan.steps.pop(); // the talk before is part of this step now
        if (best.step.npc && state.follow.has(best.step.npc)) best.step.follows = true;
        if (best.first) plan.steps.push(best.first);
        plan.steps.push(best.step);
        state = best.sim;
        const came = best.step.follows && best.sim.follow.has(best.step.npc);
        if (best.result) applyLine(state, best.result, ex.npcs.get(best.step.npc));
        // Whoever the runner fetched to a kill (`follower`) and who stops following there stays there (Ulyne Henim in the tower
        // of Vas, fg_vas 105), not at home. Only then: other followers stay behind when the runner travels (Pemenie, MV_TraderAbandoned).
        const beside = came && !state.follow.has(best.step.npc) && !state.moved.has(best.step.npc) ? plan.steps.findLast((x) => x.follower === best.step.npc) : null;
        if (beside) state.moved.set(best.step.npc, { cell: beside.cell, pos: beside.pos });
        state.journal.set(q.id, Math.max(state.journal.get(q.id) ?? 0, st.index));
        settleMoves(state);
        // A line that also wrote a later stage (Journal 50 then 49) has passed the stages up to it.
        cur = Math.max(st.index, state.journal.get(q.id), ...(best.step.oneOf ?? [])); // the one or the other of these: the same deaths
        if (best.step.cell) nearCell = best.step.cell;
        if (cur >= beyond && (st.finished || stages.some((x) => x.index === cur && x.finished))) { done = true; break; }
      }
      if (done) break;
      // The path stopped short of a finished stage: the first stage past it that some record
      // sets is set by hook (a seam the matrix counts as unplayable), and the path goes on.
      const next = stages.find((st) => st.index > cur && !exclude.has(st.index) && !skipped.get(st.index)?.startsWith(NOT_IN_OPENMW) && (setters.get(`${q.id}:${st.index}`) ?? []).length > 0);
      if (!next) break;
      plan.steps.push({ act: 'hook', stage: next.index, why: skipped.get(next.index) ?? 'no setter the runner can play' });
      skipped.delete(next.index);
      state.journal.set(q.id, next.index);
      settleMoves(state);
      cur = next.index;
      if (next.finished && cur >= beyond) done = true;
    }
    plan.skipped = [...skipped].map(([stage, why]) => ({ stage, why }));
    // bm_skaalattack 50: wereskaalScript moves Korst Wind-Eye outdoors, where Tharsten Heart-Fang's "prove your strength" has
    // sent him long before; that line is heard first.
    for (const [who, at] of state.moved) if (at.inside && plan.steps.some((s) => s.npc === who && s.cell === at.cell)) {
      const met = meet(who, newState(db), sentOutBy(who));
      // Its own quest stands just before the stage it writes (Tharsten sends whoever has not heard of the draugr away).
      const w = met && parseScript(String(infoById.get(met.expectInfo).result ?? '')).stagesSet[0];
      const before = w ? stagesOfQuest(w.quest).filter((n) => n > 0 && n < w.index && (setters.get(`${w.quest}:${n}`) ?? []).length).at(-1) : undefined;
      if (met) plan.steps[0].seams = [{ ...met, ...(before ? { stands: { k: 'journal', quest: w.quest, value: before } } : {}) }, ...(plan.steps[0].seams ?? [])];
    }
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
    const exclude = new Map(oneAlone(q.id));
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
    // A STAGE THAT SENDS THE GIVER AWAY FOR GOOD (romance_ahnassi 33, "I will not share your care":
    // ahnassiScript disables her at exactly 33 and nothing enables her): an ending, not a step on the way.
    for (let k = 0; k < plan.stages.length; k++) {
      const x = plan.steps.find((y, i) => y.act === 'talk' && y.stage !== undefined && !exclude.has(y.stage) && (leavesAt(y.npc, q.id, y.stage) ? plan.steps.slice(i + 1).some((z) => z.npc === y.npc) : attacksAfter(y) && plan.steps.slice(i + 1).some((z) => z.act === 'talk' && z.npc === y.npc)));
      if (!x) break;
      const last = Math.max(...plan.steps.filter((z) => z.act !== 'hook').map((z) => z.stage ?? 0));
      exclude.set(x.stage, `an ending of its own (at ${x.stage} ${attacksAfter(x) ? `${x.npc} attacks the character` : `the script of ${x.npc} takes them away for good`})`);
      const again = planQuest(q, exclude);
      const hooks = (p) => p.steps.filter((z) => z.act === 'hook').length;
      if (!again.steps.some((z) => z.stage === last && z.act !== 'hook') || hooks(again) > hooks(plan)) { exclude.delete(x.stage); break; }
      plan = again;
    }
    // OT3-888: a journal NOTHING in the load order writes (FG_Sanit: Hrundi's Dagoth Velos errand
    // has two stages and no dialogue line, script or death sets either) is cut content, not a
    // path the game lost: `orphan`, which the runner reports apart from a no-path.
    if (plan.stages.every((i) => !(setters.get(`${q.id}:${i}`) ?? []).length && !killSet.has(`${q.id}:${i}`))) plan.orphan = true;
    // A stage its script writes only while the quest stands where this path never puts it (Azura's 30 from 20, and
    // the path went on to 25): the way that comes to it is taken when more of the quest is played on it.
    const really = (p) => p.steps.filter((x) => x.act !== 'hook' && !shut(x)).length - 100 * p.steps.filter((x) => x.act === 'hook').length;
    for (const x of plan.skipped.concat(plan.steps.filter((y) => y.act === 'hook')).filter((y) => / writes it only while /.test(y.why))) {
      const way = wayTo(q, x.stage, exclude, 20);
      if (way && really(way) > really(plan)) { plan = way; for (const y of way.skipped) if (/^not on the way/.test(y.why) && !exclude.has(y.stage)) exclude.set(y.stage, y.why); }
    }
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
    if (hand || questRe || !adv || f.ranks.length < 2 || f.skills.length < 3) continue;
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
  for (const d of hand || questRe ? [] : db.dials.values()) {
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

  // OT3-3418: the ways read by hand (quest-handplans.mjs), alone.
  const missing = [];
  for (const w of hand ? HAND_WAYS : []) {
    const q = db.dials.get(w.quest), id = `${w.quest}+${w.stage}`;
    if (questRe && !questRe.test(w.quest)) continue;
    const got = handSteps(w, {
      info: (iid, topic) => { const own = db.dials.get(topic), d = own?.infos.has(iid) ? own : infoDial.get(iid), i = d?.infos.get(iid); return i && { topic: d.id, actor: i.actor, disposition: ex.infos.get(iid)?.disposition, stages: parseScript(String(i.result ?? '')).stagesSet }; },
      place: (npc, cell) => { if (!cell) return victimAt.get(npc); for (const [refKey, p] of db.placed) if (p.id === npc && p.cell === cell) return { cell, pos: (p.pos ?? [0, 0, 0]).map((n) => Math.round(n)), refKey }; return undefined; },
      script: (sid) => db.scripts.has(sid),
    });
    if (!q || got.missing.length) { missing.push({ id, why: q ? got.missing : ['no such quest'] }); continue; }
    const stages = stagesIn(q), p = { kind: 'quest', id, quest: q.id, exp: expOf(ex.journalFile.get(q.id)), line: factionOfQuest(q.id) ?? (MAIN_QUEST.test(q.id) || EXPANSION_MAIN.has(q.id) ? 'main' : 'side'),
      stages: stages.map((s) => s.index), finished: stages.filter((s) => s.finished).map((s) => s.index), steps: got.steps, skipped: [], complete: stages.some((s) => s.finished && s.index === got.steps.at(-1).stage), ...(w.needs ? { needs: w.needs } : {}) };
    p.class = classify(p);
    plans.push(p);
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
  // Also somebody whose own script brings them out on more than the journal (Ovis Velas, once Drathas Reyas
  // has changed, within 750 u): what the journal alone decides is a seam already (wakes).
  const ownEnable = (id) => { const t = db.scripts.get(scriptOf.get(id)); return !!t && !ownPresence(id) && statements(t).some((x) => x.op === 'enable' && (x.ref === null || x.ref === id)); };
  for (const p of plans) for (const s of p.steps) if ((s.act === 'talk' || s.act === 'kill') && (enabled.has(s.npc) || ownEnable(s.npc))) s.enableable = true;
  // OT3-936: the escorts (Sondaale of Shimmerene's sondaaleFollow), whose talks the runner clears.
  const followers = new Set();
  for (const [sid, text] of db.scripts) if (followsPlayer(text)) for (const o of db.attached.get(sid) ?? []) followers.add(o);
  markEscorts(plans, { followers, resultOf: (id) => infoById.get(id)?.result });
  // Every cell a step goes to has a row with something fixed in it: what the runner's line out of there runs on.
  for (const p of plans) for (const s of p.steps) {
    const seamCells = (s.seams ?? []).filter((x) => x.k === 'dead' || x.k === 'put').flatMap((x) => [x.cell, ...(x.spots ?? []).map((o) => o.cell)]);
    for (const key of new Set([s.cell, s.reach?.cell, ...seamCells].filter(Boolean))) {
      const row = cellRow(key), v = viaBest.get(key);
      if (v && !row.via) { row.via = v.id; row.viaPos = (v.pos ?? [0, 0, 0]).map((n) => Math.round(n)); }
    }
  }
  return { generated: new Date().toISOString(), loadOrder, cells, plans, summary: summarize(plans), ...(hand ? { missing } : {}) };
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
  writeFileSync(join(outDir, 'plans.json'), JSON.stringify({ generated: t.generated, endings: t.plans.some((p) => p.quest), ...(t.missing ? { hand: true } : {}), loadOrder: t.loadOrder, cells: t.cells, plans: t.plans }) + '\n');
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(t.summary, null, 1) + '\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); if (i === -1) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
  const outDir = opt('--out-dir');
  const q = opt('--quests');
  const b = args.indexOf('--branches'), branches = b !== -1;
  if (branches) args.splice(b, 1);
  const h = args.indexOf('--hand'), hand = h !== -1; // OT3-3418: only the ways read by hand
  if (hand) args.splice(h, 1);
  const at = args.indexOf('--endings');
  if (at !== -1) args.splice(at, 1);
  if (!outDir) { console.error('usage: quest-plans.mjs --out-dir <dir> [--quests <regex>] [--endings | --branches | --hand] (--data-dir <Data Files> | --content-list <file> | <content files...>)'); process.exit(2); }
  const files = takeContentArgs(args) ?? args;
  if (!files.length) { console.error('no content files given'); process.exit(2); }
  const t = buildPlans(files, { quests: q ? new RegExp(q, 'i') : null, endings: branches ? 'branches' : at !== -1, hand });
  writePlans(outDir, t);
  const s = t.summary;
  for (const m of t.missing ?? []) console.error(`not made: ${m.id}: ${m.why.join('; ')}`);
  console.log(`${files.length} files: ${s.total} plans (${Object.entries(s.byKind).map(([k, v]) => `${k} ${v}`).join(', ')}); ${Object.entries(s.byClass).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  for (const [e, c] of Object.entries(s.byExp)) console.log(`  ${e}: ${Object.entries(c).map(([k, v]) => `${k} ${v}`).join(', ')}`);
}
