// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-11 / OT3-14: the quest/phase scanner. Reads a load order's CELL/REFR, DIAL/INFO, SCPT,
// SSCR, GLOB and scripted-object records and writes five tables and a report:
//
//   phase-cells.json     per cell: the quest stages whose effects touch it (its phase keys)
//   phase-quests.json    per quest: kind, eligibility (what the first stage's setter requires),
//                        stages and branches (the finishing stages)
//   phase-stages.json    per stage "<quest>:<index>": journal text, finished flag, and every
//                        world effect that stage triggers, with the script chain it came through
//   script-classes.json  per script: startup / global / local / targeted, who starts and stops it,
//                        and (OT3-279) where the engine runs it: run world|client|both, with why[]
//                        and the analysis it came from (see classifyScripts)
//   story-kills.json     OT3-164: per actor, the quest stages that are reached through its death
//                        (actor -> [{quest, index, source}]); the server licenses a character to
//                        hurt a protected story actor only while on such a quest and below the stage
//   phase-scan-report.json  StartScript accounting, cycles, unresolved targets, run-class counts,
//                        the both-class scripts' reference sites (OT3-451 bothScripts)
//
// Attribution. A script body (an INFO result or an SCPT text) is split into blocks: the top
// level and each if/elseif/else body. An effect belongs to
//   - every stage set by a `Journal` / `SetJournalIndex` call in the same block, and
//   - every stage named by a `GetJournalIndex "q" >= N` (or ==, >) condition enclosing it.
// `StartScript X` in a block carries ALL of X's effects (and, transitively, of what X starts)
// to that block's stages; the effect records the chain in `via`. Cycles are cut and reported;
// a StartScript target no loaded SCPT defines is reported as unresolved. Neither stops the scan.
// `StopScript` is recorded as an effect and in the class table; it is not followed.
//
// This is a static, text-level scan of MWScript: it is a table for the server to start from,
// to be spot-checked in game, not a proof of what the engine will do.
//
// Usage:
//   node tools/scan-quests.mjs --out-dir <dir> <content files in load order...>
//   node tools/scan-quests.mjs --out-dir <dir> --content-list <file> [--data-dir <dir>]
//     (the world's load order, one file per line: see content-args.mjs)
//   node tools/scan-quests.mjs --out-dir <dir> --data-dir "<Data Files>"
//     (no list: Morrowind.esm, Tribunal.esm, Bloodmoon.esm found there, in that order; any other
//      plugin in the directory is ignored)
//   --encoding win1252|win1250|win1251: the engine's encoding= setting (default win1252)
//   --overrides <file>: the hand-kept run-class overrides (default: script-class-overrides.json
//     next to this tool)

import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { readRecords, zstr, sub, recordValue } from './esm-reader.mjs';
import { defaultContentList, takeContentArgs } from './content-args.mjs';

// OT3-504: the retail journal-id prefixes. Main quest: Morrowind's acts (a1, a2, b1..b8 with
// their b2a-style branches, c0..c3). Faction: the guilds, the Great Houses, the Legion, the
// Temple, the Imperial Cult (ic, ic0..ic30), the Blades and the East Empire Company (co).
const MAIN_QUEST = /^(a1|a2|b\d[a-z]?|c\d)_/;
const QUEST_FACTIONS = {
  fg: 'fighters guild', mg: 'mages guild', tg: 'thieves guild', mt: 'morag tong',
  hh: 'hlaalu', hr: 'redoran', ht: 'telvanni', il: 'imperial legion', tt: 'temple',
  ic: 'imperial cult', blades: 'blades', co: 'east empire company',
};
export function factionOfQuest(qid) {
  const m = /^([a-z]+?)\d*_/.exec(String(qid));
  return m ? QUEST_FACTIONS[m[1]] : undefined;
}

// Commands whose effect changes the world a player sees. Lowercase.
const EFFECTS = new Set([
  'enable', 'disable', 'placeatpc', 'placeatme', 'placeitem', 'placeitemcell', 'additem', 'removeitem',
  'journal', 'setjournalindex', 'setpos', 'position', 'positioncell', 'moveworld', 'modregion',
  'changeweather', 'addtopic', 'startscript', 'stopscript', 'setdelete', 'resurrect', 'kill',
  'set', 'addspell', 'removespell', 'modfactionreaction', 'setfactionreaction', 'raiserank', 'pcraiserank',
  'pcjoinfaction', 'pcexpell', 'pcclearexpelled', 'lock', 'unlock', 'setfight', 'sethello', 'aifollow',
  'aiescort', 'aitravel', 'aiwander', 'aiactivate', 'additemmerchant', 'createmaps', 'setlevel',
  'sethealth', 'startcombat', 'aifollowcell', 'aiescortcell',
]);
// OT3-264: the reference effects a quest can cause, command -> normalised op. SetHealth counts
// only as `SetHealth 0` (kill); the move commands carry a destination cell where one is known.
const REF_OPS = {
  disable: 'disable', enable: 'enable', setdelete: 'delete',
  position: 'move', positioncell: 'move', setpos: 'move', moveworld: 'move',
  additem: 'additem', removeitem: 'removeitem', kill: 'kill', sethealth: 'kill', startcombat: 'startcombat',
  lock: 'lock', unlock: 'unlock', aifollow: 'aifollow', aifollowcell: 'aifollow', aiescort: 'aiescort',
  aiescortcell: 'aiescort', aitravel: 'aitravel', resurrect: 'resurrect',
};
const refOp = (cmd, args) => (cmd === 'sethealth' ? (Number(args[0]) === 0 ? 'kill' : null) : REF_OPS[cmd] ?? null);
const CELL_SIZE = 8192;
export const DEFAULT_OVERRIDES = join(dirname(fileURLToPath(import.meta.url)), 'script-class-overrides.json');

// OT3-279: globals that are NOT story state. Mirrors server/src/core/quests.ts (TIME_GLOBALS,
// WORLD_GLOBALS); keep them in step. Every other GLOB -- the CHARACTER_GLOBALS (pcvampire ...),
// chargenstate and every quest global -- is per-character story state.
const TIME_GLOBALS = new Set(['gamehour', 'day', 'month', 'year', 'dayspassed']);
const WORLD_GLOBALS = new Set(['weather', 'nextweather', 'weatherregion', 'currentweather', 'blightdisease', 'ghostfence', 'gamehourlast']);
// OT3-1063 (finding 087): globals a stage sets that party credit never hands on: one body's state
// (quests.ts CHARACTER_GLOBALS, and BM_Ceremony2's WerewolfClawMult, the werewolf form's claws),
// the engine's own (CLIENT_GLOBALS) and Mournhold's sky (AMBIENT_GLOBALS) -- but for a stage whose block gives
// that sky too (finding 1003): it is handed on (finding 1000), and MournWeather says which sky it is.
const NOT_CREDITED_GLOBALS = new Set(['pcvampire', 'vampclan', 'vampkills', 'pcwerewolf', 'pcknownwerewolf', 'pcknownreset',
  'werewolfclawmult', 'chargenstate', 'random100', 'mournweather']);
// Finding 1271: nor what a line asks about the speaker as they stand there: race, purse, the glove or the helm they
// wear (a script sets both to 0 again), and RedoranMurdered, a charge the councillors lay on the one who killed.
const ASKER_GLOBALS = new Set(['pcrace', 'pcgold', 'tgglove', 'wearinghelmhhda', 'redoranmurdered']);

// Functions that read or act on the player without naming it. Lowercase. Anything starting
// pc / getpc / setpc / modpc / onpc is matched by pattern as well (PCRaiseRank, GetPCRank,
// OnPCEquip ...), once declared locals (except PC_LOCALS below) and GLOB names are ruled out.
const PLAYER_FUNCS = new Set([
  'placeatpc', 'forcegreeting', 'getbuttonpressed', 'showrestmenu', 'enablerestmenu', 'showmap', 'fillmap',
  'enablebirthmenu', 'enableclassmenu', 'enablenamemenu', 'enableracemenu', 'enablestatreviewmenu',
  'enableinventorymenu', 'enablemagicmenu', 'enablemapmenu', 'enablestatsmenu', 'enablelevelupmenu',
  'getwerewolfkills', 'payfine', 'payfinethief', 'gotojail',
  'getplayercontrolsdisabled', 'disableplayercontrols',
  'enableplayercontrols', 'disableplayerfighting', 'enableplayerfighting', 'disableplayermagic',
  'enableplayermagic', 'disableplayerjumping', 'enableplayerjumping', 'disableplayerlooking',
  'enableplayerlooking', 'disableplayerviewswitch', 'enableplayerviewswitch', 'getplayercontrolsdisabled',
  'fadein', 'fadeout', 'fadeto', 'playbink', 'streammusic', 'wakeuppc', 'getpcinjail', 'getpctraveling',
  // OT3-307: the player is the one colliding / standing (the pc pattern needs pc first)
  'getcollidingpc', 'getstandingpc',
]);
const JOURNAL_FUNCS = new Set(['journal', 'setjournalindex', 'getjournalindex', 'addtopic']);
// Commands that change a reference (the world a player sees): EFFECTS plus combat and AI.
const REF_WRITES = new Set([...EFFECTS, 'sethealth', 'modhealth', 'startcombat', 'stopcombat', 'aifollowcell', 'aiescortcell', 'setatstart', 'rotate', 'rotateworld', 'setangle', 'setscale', 'equip', 'drop', 'cast', 'explodespell']);
REF_WRITES.delete('set'); REF_WRITES.delete('journal'); REF_WRITES.delete('setjournalindex'); REF_WRITES.delete('addtopic');
const isPlayerFunc = (w) => PLAYER_FUNCS.has(w) || /^(get|set|mod|on)?pc[a-z]/.test(w);
// OT3-1063 (finding 053): the locals the ENGINE sets from the player's own hands (mwscript's
// special locals: the object was equipped, added, dropped, hit or repaired by the player; or,
// written, PCSkipEquip keeps the player's equip from happening). A script declares them
// (`short OnPCEquip`), so the declared-local rule above hid them, and a script whose only player
// read was one ran on the peer, where no player carries, equips or reads anything: Therana's
// skirt never told her it was worn (HT_TheranaClothes 70), and the three councillor books (brown,
// red, yellow 426) opened, and gave their topics, to the first reader of each copy only.
const PC_LOCALS = new Set(['onpcequip', 'onpcadd', 'onpcdrop', 'onpchitme', 'onpcrepair', 'pcskipequip']);
// OT3-307: what only the senses perceive -- a sound or an animation group on the script's OWN
// object. A script whose every effect is one of these (an ambient loop, a waving banner) reads
// nothing shared and changes nothing anyone else keeps: each engine can run it for itself.
const COSMETIC_OPS = new Set(['playsound3d', 'playsound3dvp', 'playloopsound3d', 'playloopsound3dvp', 'stopsound',
  'playgroup', 'loopgroup']);
// ...and the ONLY other words such a script may use: control flow and reads of the engine's own
// local state. A whitelist on purpose: anything else (a StartCombat, a Rotate, a
// MessageBox) makes the script a world one, so a new command is never run twice by accident.
const AMBIENT_WORDS = new Set([...COSMETIC_OPS, 'if', 'elseif', 'else', 'endif', 'while', 'endwhile', 'set', 'to',
  'return', 'and', 'or', 'menumode', 'cellchanged', 'getsoundplaying', 'getsecondspassed', 'random',
  'getcurrentweather', 'getdisabled', 'idle', 'idle2', 'idle3', 'idle4', 'idle5', 'idle6', 'idle7', 'idle8', 'idle9']);

/** Finding 701: the hazards. Who they hurt is each engine's own matter (openmw/mwmp/hazard.hpp: a client
 *  judges its own player and claims the loss, the peer everybody else), so a script that does this, and
 *  otherwise only what an ambient one may, runs on both sides without hurting anybody twice. */
const HAZARD_OPS = new Set(['hurtstandingactor', 'hurtcollidingactor']);

/** Finding 702: what a script may add to an ambient one's words and still only SWING its own object: it turns
 *  it and puts it back at its start (`float`: every crate and boat that bobs in the water). */
const SWING_OPS = new Set(['rotate', 'setatstart']);

/*
 * Finding 053 (OT3-1577): A DEATH-GATED SELF-DISABLE. The six Telvanni Mouths
 * (araraUvulasScript and its five siblings) read nothing but `CellChanged` and
 * `GetDeadCount "<councillor>"`, and `Disable` their own object once the councillor is dead.
 * GetDeadCount is the character's own kill tally (a councillor's death is that character's
 * fork, OT3-269/270; each engine is sent its character's tallies), so on the peer the script read
 * the world's tally, which never moves: the Mouth never vanished, not even for the killer. Such a
 * script reads the player (run class client) and its Disable is a per-character fact (the ref is
 * phase-relevant, see refEffects). Deliberately narrow: every statement must be one of if /
 * elseif / else / endif / return, a CellChanged or GetDeadCount condition, a read or `Set` of a
 * local the script sets itself, or a bare Disable / SetDelete. Returns the actors whose death it
 * reads, or null.
 */
export function deathGatedSelfDisable(text) {
  const lines = text.split(/\r?\n/).map((l) => stripComment(l).trim().toLowerCase()).filter(Boolean);
  const locals = new Set(), set = new Set(), dead = new Set();
  let disables = false;
  for (const l of lines) {
    const m = l.match(/^(short|long|float)\s+([^\s,;]+)/);
    if (m) locals.add(m[2]);
    const s = l.match(/^set\s+([^\s.]+)\s+to\s+-?\d+$/);
    if (s) set.add(s[1]);
  }
  for (const l of lines) {
    if (/^(short|long|float|begin|end|endif|else|return)\b/.test(l)) continue;
    if (/^(disable|setdelete(\s+1)?)$/.test(l)) { disables = true; continue; }
    const s = l.match(/^set\s+([^\s.]+)\s+to\s+-?\d+$/);
    if (s && locals.has(s[1])) continue;
    const c = l.match(/^(?:if|elseif)\s*\((.*)\)$/);
    if (!c) return null;
    const cond = c[1].trim();
    if (/^cellchanged\s*(==|=)\s*[01]$/.test(cond)) continue;
    const d = cond.match(/^getdeadcount\s*,?\s*(?:"([^"]+)"|(\S+))\s*(==|>=|<=|!=|>|<|=)\s*-?\d+$/);
    if (d) { dead.add(d[1] ?? d[2]); continue; }
    const v = cond.match(/^([a-z_]\w*)\s*(==|>=|<=|!=|>|<|=)\s*-?\d+$/);
    if (v && locals.has(v[1]) && set.has(v[1])) continue;
    return null;
  }
  return disables && dead.size ? [...dead].sort() : null;
}

/*
 * Finding 116 (OT3-1579): A MEMBER-GATED SELF-TOGGLE. Finding 053's class, gated by an object
 * local instead of a kill tally: MS_JobHunt's Ilnori Faustus (IlnoriScript: `change == 1` ->
 * Disable, he leaves to be an adventurer) and Therdon (TherdonScript: he leaves the tavern for
 * the smithy). Their `change` is written by no line of their own script, only by a script the
 * character's dialogue starts (IlnoriCellCheck / TherdonCellCheck: `set ilnori_faustus.change to
 * 1` on the next CellChanged), so it is that character's object local (filed per character,
 * OT3-113, replayed with the cell). On the peer the script read the value forwarded from whoever
 * talked first, and Disabled the NPC for the whole world: one character's chat sent Ilnori and
 * Therdon away for every friend, who could then never start or finish the quest. Same narrow
 * grammar as deathGatedSelfDisable, plus: a condition on an own local the script never sets (the
 * gate), and a bare Enable. Returns those gate locals (non-empty), or null. The caller
 * (classifyScripts) still requires every writer of each gate to be a character's own (a dialogue
 * result, or a script that runs on the client); a local the peer's world scripts write stays world.
 * Finding 117 (OT3-1580): another object's local is a gate too (`therdon.change == 1` in
 * Therdon2Script, which Enables Therdon at the smithy once he has left the tavern), returned as
 * "<object>.<local>". A character's locals are replayed with the cell they are filed under, so a
 * client reading one across cells would see 0 after a relog: memberReads (member-reads.json)
 * names those refs, and the server restores them at login (viewmirror.ts memberReplay).
 */
const MEMBER_COND = /^(?:"([^"]+)"|([a-z_][\w']*))\.([a-z_]\w*)\s*(==|>=|<=|!=|>|<|=)\s*-?\d+$/;

/** Finding 887 (OT3-2399): A SCRIPT THAT HIDES ITS OWN OBJECT ONCE and keeps a local that says so
 *  (LorkhanHeart: `if CellChanged == 1: Disable, Set doOnce to 2`; the statues of Hircine's maze).
 *  Returns { local: value } when that value is set nowhere but beside a bare Disable, so a character
 *  holding it has hidden the object; null for anything else: a script that may Enable it again or
 *  reads a death (OnDeath, GetDeadCount: kept as the character's `dead` fact). */
export function hidesOnce(text) {
  const lines = text.split(/\r?\n/).map((l) => stripComment(l).trim().toLowerCase()).filter(Boolean);
  const locals = new Set(), hides = new Map(), elsewhere = new Set();
  const blocks = [{ sets: [], off: false }];
  const close = () => {
    const b = blocks.pop();
    for (const [name, value] of b?.sets ?? []) if (b.off) hides.set(name, value); else elsewhere.add(`${name}=${value}`);
  };
  for (const l of lines) {
    const d = l.match(/^(?:short|long|float)\s+([^\s,;]+)/);
    if (d) { locals.add(d[1]); continue; }
    if (/^(enable|resurrect)\b/.test(l) || /\b(ondeath|getdeadcount)\b/.test(l)) return null;
    if (/^else/.test(l)) { close(); blocks.push({ sets: [], off: false }); }
    else if (/^(if|while)\b/.test(l)) blocks.push({ sets: [], off: false });
    else if (/^end(if|while)\b/.test(l)) close();
    else if (l === 'disable') blocks.at(-1).off = true;
    else {
      const m = l.match(/^set\s+([^\s.]+)\s+to\s+\(?\s*(-?\d+)\s*\)?$/);
      if (m && locals.has(m[1]) && blocks.length) blocks.at(-1).sets.push([m[1], Number(m[2])]);
    }
  }
  while (blocks.length) close();
  const out = [...hides].filter(([name, value]) => value !== 0 && !elsewhere.has(`${name}=${value}`)).sort();
  return out.length ? Object.fromEntries(out) : null;
}

/** Finding 1410: A SCRIPT WHOSE STORY BEGINS WHEN IT SHOWS ITS OWN OBJECT. AzuraEnd: `if GetDisabled == 1`, and the quest is at its
 *  stage, `Enable, set state to 2`; everything after (the walk up to Azura, the movie, C3_DestroyDagoth 50, her ring) hangs
 *  on state 2. A page that finds the object shown already and holds 0 in that local waits for ever. Returns { local: value }
 *  for a value that is given nowhere but beside a bare Enable reached with the object hidden, that something in the script
 *  goes on from, and in a script that writes a journal stage; null for anything else (a local that only says "done"). */
export function wakesOnShow(text) {
  const lines = text.split(/\r?\n/).map((l) => stripComment(l).trim().toLowerCase()).filter(Boolean);
  if (!lines.some((l) => /^journal\b/.test(l)) || lines.some((l) => /\bstartcombat\b/.test(l))) return null; // (a fighter is everybody's who is there)
  const locals = new Set(), wakes = new Map(), elsewhere = new Set(), goesOn = new Set(), blocks = [{ ask: '', body: [] }];
  const close = () => {
    const b = blocks.pop();
    const hidden = [...blocks, b].some((x) => /^getdisabled\s*==?\s*1$/.test(x.ask));
    for (const l of b.body) {
      const m = l.match(/^set\s+([^\s.]+)\s+to\s+\(?\s*(-?\d+)\s*\)?$/);
      if (!m || !locals.has(m[1])) continue;
      if (hidden && b.body.includes('enable')) wakes.set(m[1], Number(m[2])); else elsewhere.add(`${m[1]}=${Number(m[2])}`);
    }
    const on = b.ask.match(/^([a-z_]\w*)\s*==?\s*(-?\d+)$/);
    if (on && locals.has(on[1]) && b.body[0] !== 'return') goesOn.add(`${on[1]}=${Number(on[2])}`);
  };
  const ask = (l) => l.replace(/^(?:if|elseif|else|while)\b/, '').replace(/[()]/g, ' ').trim().replace(/\s+/g, ' ');
  for (const l of lines) {
    const d = l.match(/^(?:short|long|float)\s+([^\s,;]+)/);
    if (d) locals.add(d[1]);
    else if (/^(?:if|while)\b/.test(l)) { blocks.at(-1).body.push('if'); blocks.push({ ask: ask(l), body: [] }); }
    else if (/^else/.test(l)) { if (blocks.length > 1) close(); blocks.push({ ask: ask(l), body: [] }); }
    else if (/^end(?:if|while)\b/.test(l)) { if (blocks.length > 1) close(); }
    else blocks.at(-1).body.push(l);
  }
  while (blocks.length) close();
  const out = [...wakes].filter(([name, value]) => value !== 0 && goesOn.has(`${name}=${value}`) && !elsewhere.has(`${name}=${value}`)).sort();
  return out.length ? Object.fromEntries(out) : null;
}

/** Finding 1390: WHAT A SCRIPT DOES AGAIN ON A NEW PAGE BECAUSE IT HAS FORGOTTEN THAT IT DID IT. A page that has just loaded
 *  has every local at 0. The character's own values come with the state of the cell, a moment after the player: until then the
 *  script runs from the start. ColonyChestMaryn put five more raw ebony into its chest, manisVirmScript spoke to the player
 *  again, puzzlecanal took its bridges away. Walks one frame of the script (OnActivate, OnDeath and their like are 0,
 *  whatever else it asks may go either way): from zero, and once for each value it gives a local later, the other locals
 *  open. A lasting effect that the first walk reaches and one of the others cannot is one it repeats. Returns
 *  { locals, gives }: all its locals (half a memory would be a state it never had), and the ids it repeats an AddItem or a
 *  PlaceItem of; null for a script that may start from zero. */
const FRESH_ZERO = /^(?:onactivate|ondeath|onmurder|onknockout|onpc\w+|getattacked|hitonme\b.*|menumode)$/;
const LASTING = /^(?:(?:"[^"]+"|[^\s"]+?)\s*->\s*)?(?:enable|disable|journal|additem|removeitem|placeitem|placeitemcell|placeatpc|placeatme|positioncell|position|lock|unlock|setdelete|startscript|startcombat|forcegreeting|resurrect|cast|explodespell|addspell|removespell|becomewerewolf|undowerewolf|raiserank|pcraiserank|pcjoinfaction|pcexpell|pcclearexpelled|gotojail|drop|ai(?:follow|escort)\w*|aitravel|aiwander|disable(?:player|teleport)\w*|mod(?!region)\w+|set(?!pos\b|angle\b|atstart\b)\w+)\b/i;
/** Finding 2542: WHAT IS SEEN AND HEARD, NOT KEPT: a sound, a voice, a message, a film. The six standing stones of Solstheim rang
 *  again on every new page, each once, long after their ritual. Asked separately (`heard`): such a script needs its memory in time,
 *  and is none of those that keep it with script classes off (1391). A loop is reached from every state, so it is not among them. */
const HEARD = /^(?:(?:"[^"]+"|[^\s"]+?)\s*->\s*)?(?:playsound(?:3d)?(?:vp)?|say|messagebox|streammusic|playbink)\b/i;
/* Finding 2280: THE CLICK IS SUCH AN EFFECT TOO. A script that has once asked OnActivate gets every click on its object until it
 *  calls Activate. chapeldoorScript lets the player through itself the first time (`set done to 1, Activate`) and returns before
 *  the question ever after, so the door is a plain door again. On a new page it had asked before `done` came back, and then asked
 *  no more: nobody opened the door to Almalexia. Only for a script that calls Activate: the others keep their object shut. */
const CLICK = '@click';
const COMPARE = { '==': (a, b) => a === b, '=': (a, b) => a === b, '!=': (a, b) => a !== b, '<': (a, b) => a < b, '<=': (a, b) => a <= b, '>': (a, b) => a > b, '>=': (a, b) => a >= b };
export function actsFromZero(text, heard = false) {
  const counts = heard ? HEARD : LASTING;
  const locals = new Set(), later = new Map(); // later: local -> the numbers the script gives it
  const root = [], open = [{ body: root }];
  for (const raw of text.split(/\r?\n/)) {
    const l = stripComment(raw).trim();
    const d = /^(?:short|long|float)\s+([^\s,;]+)/i.exec(l);
    const set = /^set\s+([^\s."]+)\s+to\s+\(?\s*(-?\d+(?:\.\d+)?)\s*\)?$/i.exec(l);
    if (set) (later.get(set[1].toLowerCase()) ?? later.set(set[1].toLowerCase(), new Set()).get(set[1].toLowerCase())).add(Number(set[2]));
    if (d) locals.add(d[1].toLowerCase());
    else if (/^(?:if|while)\b/i.test(l)) {
      const node = { arms: [{ asks: l.replace(/^(?:if|while)/i, ''), body: [] }] };
      open.at(-1).body.push(node);
      open.push({ node, body: node.arms[0].body });
    } else if (/^else/i.test(l)) {
      const top = open.at(-1);
      if (!top.node) continue;
      top.body = [];
      top.node.arms.push({ asks: /^elseif/i.test(l) ? l.replace(/^elseif/i, '') : null, body: top.body });
    } else if (/^end(?:if|while)\b/i.test(l)) { if (open.length > 1) open.pop(); } else if (l && !/^(?:begin|end)\b/i.test(l)) open.at(-1).body.push({ line: l });
  }
  // A path: `own` the locals' values (undefined = open), `said` what it has taken for true of anything else.
  const judge = (asks, p) => {
    const s = asks.replace(/[()",]/g, ' ').trim().toLowerCase().replace(/\s+/g, ' ');
    const m = /^(.*?)\s*(==|!=|<=|>=|<|>|=)\s*(-?\d+(?:\.\d+)?)$/.exec(s);
    const what = m ? m[1] : s, holds = COMPARE[m ? m[2] : '!='], n = m ? Number(m[3]) : 0;
    if (locals.has(what)) {
      const v = p.own.get(what);
      return v === undefined ? {} : { is: holds(v, n) };
    }
    if (what === 'onactivate' && !heard) reached.add(CLICK); // finding 2280
    if (FRESH_ZERO.test(what)) return { is: holds(0, n) };
    if (what === 'getbuttonpressed') return { is: holds(-1, n) };
    return { what, holds: (x) => holds(x, n), n };
  };
  const taken = (p, j, yes) => { // the path that goes on with the answer `yes`, or null if it cannot be given
    if (j.is !== undefined && j.is !== yes) return null;
    if (j.what === undefined) return p;
    const tests = [...(p.said.get(j.what) ?? []), { ok: (x) => j.holds(x) === yes, n: j.n }];
    if (!tests.some(({ n }) => [n - 1, n - 0.5, n, n + 0.5, n + 1].some((x) => tests.every((t) => t.ok(x))))) return null;
    return { ...p, said: new Map(p.said).set(j.what, tests) };
  };
  let steps = 0, reached = new Set();
  const walk = (body, i, p, next) => {
    if (steps++ > 20_000) return;
    if (i >= body.length) { next(p); return; }
    const node = body[i], s = node.line, go = (q) => walk(body, i + 1, q, next);
    if (s === undefined) {
      let q = p;
      for (const arm of node.arms) {
        const j = arm.asks === null ? { is: true } : judge(arm.asks, q);
        const yes = taken(q, j, true);
        if (yes) walk(arm.body, 0, yes, go);
        q = taken(q, j, false);
        if (!q) return;
      }
      go(q);
      return;
    }
    if (/^return\b/i.test(s)) return;
    const set = /^set\s+("[^"]+"\.\w+|[^\s"]+)\s+to\s+(.*)$/i.exec(s);
    const name = set?.[1].replace(/"/g, '').toLowerCase();
    if (set && locals.has(name)) {
      const to = set[2].replace(/[()]/g, '').trim().toLowerCase();
      const v = /^-?\d+(?:\.\d+)?$/.test(to) ? Number(to) : locals.has(to) ? p.own.get(to)
        : p.own.get(name) !== undefined && /getsecondspassed/.test(to) && to.includes(name) ? p.own.get(name) + 0.02 : undefined;
      go({ ...p, own: new Map(p.own).set(name, v) });
      return;
    }
    if (set || counts.test(s)) reached.add(s);
    const said = new Map(p.said); // what it changes itself is open again
    if (set) said.delete(name);
    else if (/^(?:enable|disable)$/i.test(s)) said.delete('getdisabled');
    else if (/^journal\b/i.test(s)) said.delete(`getjournalindex ${words(s)[1]?.toLowerCase()}`);
    go({ ...p, said });
  };
  const from = (own) => {
    steps = 0;
    reached = new Set();
    walk(root, 0, { own, said: new Map() }, () => {});
    return steps > 20_000 ? undefined : reached;
  };
  const again = new Set(), opens = /^\s*activate\b/im.test(text), fresh = from(new Map([...locals].map((x) => [x, 0]))) ?? new Set();
  if (fresh.size > 0) for (const [name, values] of later) for (const v of values) {
    const then = v !== 0 && locals.has(name) ? from(new Map([[name, v]])) : undefined;
    if (then) for (const x of fresh) if (!then.has(x) && (x !== CLICK || opens)) again.add(x);
  }
  return again.size > 0 ? { locals: [...locals].sort(), gives: [...new Set([...again].flatMap((x) => /\b(?:additem|placeitem)[\s,]+(?:"([^"]+)"|([^\s",]+))/i.exec(x)?.slice(1).filter(Boolean) ?? []).map((x) => x.toLowerCase()))].sort(),
    ...([...again].some((x) => /^(?:(?:"[^"]+"|[^\s"]+?)\s*->\s*)?lock\b/i.test(x)) ? { locks: true } : {}) } : null; // finding 1411
}

/** Finding 1418: does the script set somebody on the player only as the answer to a blow (`if ( OnPCHitMe == 1 )`)? KingHit and
 *  DuelMiss are what helsethScript and karrodfightstopScript note such a blow in. */
const STRUCK = /\b(?:onpchitme|getattacked|kinghit|duelmiss)\b(?!\s*=?=\s*0)/i;
export function answersBlow(text) {
  const under = [];
  let any = false;
  for (const raw of text.split(/\r?\n/)) {
    const l = stripComment(raw).trim();
    if (/^(?:if|while)\b/i.test(l)) under.push(STRUCK.test(l));
    else if (/^else/i.test(l)) { if (under.length) under[under.length - 1] = /^elseif/i.test(l) && STRUCK.test(l); }
    else if (/^end(?:if|while)\b/i.test(l)) under.pop();
    else if (/\bstartcombat"?[\s,]+"?player\b/i.test(l)) {
      if (!under.includes(true)) return false;
      any = true;
    }
  }
  return any;
}

/** Finding 162 (OT3-1636): A SELF-TOGGLE THAT MIRRORS ANOTHER REF'S ENABLE. Bloodmoon's
 *  ColonyBaroShip (Baro Egnatius's ship, its trapdoor and its door at Raven Rock) does nothing but
 *  `if ( "Baro Egnatius"->GetDisabled == 1 ) Disable elseif ( ... == 0 ) Enable`. Baro is a phase
 *  ref (ColonyBaro, client class: he comes at ColonyService 5 and goes at CO_5 70), so his state is
 *  the character's; on the peer the script read the peer's Baro, who stands at the content default
 *  for ever, and kept the ship moored for everyone from day one and after he left. Such a script
 *  reads the character's world (`mirror-gate`: client class, its objects phase refs) when every
 *  mirrored ref is toggled by a client-class script. Same narrow grammar as finding 053: only
 *  if / elseif / else / endif / return, conditions `[x->]GetDisabled == 0|1`, a bare Enable or
 *  Disable. Returns the mirrored ids (lowercased, sorted, non-empty), or null. */
export function mirrorGatedSelfToggle(text) {
  const lines = text.split(/\r?\n/).map((l) => stripComment(l).trim().toLowerCase()).filter(Boolean);
  const mirrored = new Set();
  let toggles = false;
  for (const l of lines) {
    if (/^(begin|end|endif|else|return)\b/.test(l)) continue;
    if (/^(enable|disable)$/.test(l)) { toggles = true; continue; }
    const c = l.match(/^(?:if|elseif)\s*\((.*)\)$/);
    if (!c) return null;
    const m = c[1].trim().match(/^(?:(?:"([^"]+)"|([a-z_][\w']*))\s*->\s*)?getdisabled\s*(==|!=|=)\s*[01]$/);
    if (!m) return null;
    const who = m[1] ?? m[2];
    if (who) mirrored.add(who);
  }
  return toggles && mirrored.size ? [...mirrored].sort() : null;
}

/** Finding 164 (OT3-1638): A SCRIPT THAT ONLY TALLIES KILLS OF THE CHARACTER'S ACTORS. Tribunal's
 *  IgnatiusScript2 (Ignatius Flaccus's second house, MS_BattleBots2) does nothing but set its own
 *  `DisabledBots` once `GetDeadCount <bot> == 1` holds for all eight bots, and his reward greeting
 *  is gated on that local. The bots are the character's (IgnatiusScript / IgnatiusBBot2Script,
 *  client class, enable, disable and start them), and their kills the character's tally (OT3-319),
 *  but IgnatiusScript2 was world class: the peer read the WORLD's tally, so one friend's kills
 *  paid every friend at the stage, and once two had fought the bots the count was 2 and `== 1`
 *  never held again. Its sibling IgnatiusScript (same checks) was already client class. Narrow:
 *  only if / elseif / else / endif / return, locals declared and set to numbers, conditions on
 *  `MenuMode`, its own locals or `GetDeadCount <id>`; no other statement. Returns the counted ids
 *  (lowercased, sorted, non-empty), or null. The caller requires each to be toggled or started by
 *  a character's own script. */
export function deadCountTally(text) {
  const lines = text.split(/\r?\n/).map((l) => stripComment(l).trim().toLowerCase()).filter(Boolean);
  const locals = new Set(), dead = new Set();
  for (const l of lines) { const m = l.match(/^(short|long|float)\s+([^\s,;]+)/); if (m) locals.add(m[2]); }
  for (const l of lines) {
    if (/^(short|long|float|begin|end|endif|else|return)\b/.test(l)) continue;
    const s = l.match(/^set\s+([^\s.]+)\s+to\s+-?\d+$/);
    if (s && locals.has(s[1])) continue;
    const c = l.match(/^(?:if|elseif)\s*\((.*)\)$/);
    if (!c) return null;
    const cond = c[1].trim();
    if (/^menumode\s*(==|=)\s*[01]$/.test(cond)) continue;
    const d = cond.match(/^getdeadcount\s*,?\s*(?:"([^"]+)"|(\S+))\s*(==|>=|<=|!=|>|<|=)\s*-?\d+$/);
    if (d) { dead.add(d[1] ?? d[2]); continue; }
    const v = cond.match(/^([a-z_]\w*)\s*(==|>=|<=|!=|>|<|=)\s*-?\d+$/);
    if (v && locals.has(v[1])) continue;
    return null;
  }
  return dead.size ? [...dead].sort() : null;
}

/** Finding 2625 (OT3-3551): A DOOR THAT ASKS ITS USER FOR A KILL AND DOES NOTHING ELSE. SothaImperfectDoor lets somebody through once
 *  `GetDeadCount "Imperfect"` is not 0. World class, it ran on the peer and read the WORLD's tally, which a private fight never
 *  raises: whoever struck the Imperfect before he was awake had killed him and stood at a shut door for good. The kill is the
 *  character's (OT3-51), so the page asks. Narrow: OnActivate and GetDeadCount conditions, a message, the plain Activate; no other
 *  statement. Returns the counted ids (lowercased, sorted), or null. */
export function deadCountGate(text) {
  const dead = new Set();
  let used = false, opens = false;
  for (const raw of text.split(/\r?\n/)) {
    const l = stripComment(raw).trim().toLowerCase();
    if (!l || /^(begin|end|endif|else|return)\b/.test(l) || /^messagebox\b/.test(l)) continue;
    if (/^activate$/.test(l)) { opens = true; continue; }
    const cond = l.match(/^(?:if|elseif)\s*\((.*)\)$/)?.[1].trim();
    if (cond === undefined) return null;
    if (/^onactivate\s*==?\s*1$/.test(cond)) { used = true; continue; }
    const d = cond.match(/^getdeadcount\s*,?\s*(?:"([^"]+)"|(\S+))\s*(==|>=|<=|!=|>|<|=)\s*-?\d+$/);
    if (!d) return null;
    dead.add(d[1] ?? d[2]);
  }
  return used && opens && dead.size ? [...dead].sort() : null;
}

/** Finding 165 (OT3-1639): A SCRIPT THAT ONLY WATCHES WHETHER THE CHARACTER'S FOLLOWER IS FOLLOWING
 *  AND NEAR. Drulene Falen's druleneScript sets her own `corkyFollow` to 1 once Corky
 *  (guar_llovyn_unique) runs AiFollow (`GetCurrentAiPackage == 3`) within 1000 units of her, and her
 *  "Corky" sale line is gated on that local. Corky follows a character because Llovyn Andus's
 *  dialogue ordered him to: on the peer that order forks him into a copy only that character's
 *  phase sees (escort.ts), so the peer's causer-less copy of druleneScript, running on the shared
 *  Drulene, read the untouched original at Llovyn's farm and nobody could ever sell Corky (and a
 *  value it did set would have been relayed to everyone in the hut). Each client's puppet of its own
 *  Corky reports the holder's package (OT3-356), so the character's client is where the question
 *  has its answer. (On retail data the offer is also shadowed by Drulene's earlier "He's doing fine"
 *  line, filtered on Corky alive only, so this matters to a data patch that fixes her line order.) Narrow: only if / elseif / else / endif / return, locals declared and set to
 *  numbers or to `( <local> + GetSecondsPassed )`, conditions on `MenuMode`, its own locals,
 *  `"X"->GetCurrentAiPackage` or `GetDistance "X"`; no other statement. Returns the watched ids
 *  (lowercased, sorted, non-empty), or null. The caller requires each to be ordered to follow or
 *  escort the player, or moved with Position / PositionCell (finding 495), by dialogue or by a
 *  character's own script. */
export function followWatch(text) {
  const lines = text.split(/\r?\n/).map((l) => stripComment(l).trim().toLowerCase()).filter(Boolean);
  const locals = new Set(), watched = new Set();
  const cmp = '(==|>=|<=|!=|>|<|=)\\s*-?\\d+(?:\\.\\d+)?';
  for (const l of lines) { const m = l.match(/^(short|long|float)\s+([^\s,;]+)/); if (m) locals.add(m[2]); }
  for (const l of lines) {
    if (/^(short|long|float|begin|end|endif|else|return)\b/.test(l)) continue;
    const s = l.match(/^set\s+([^\s.]+)\s+to\s+(.*)$/);
    if (s && locals.has(s[1])) {
      const v = s[2].trim();
      if (/^-?\d+(\.\d+)?$/.test(v)) continue;
      const g = v.match(/^\(\s*([a-z_]\w*)\s*\+\s*getsecondspassed\s*\)$/);
      if (g && locals.has(g[1])) continue;
      return null;
    }
    const c = l.match(/^(?:if|elseif)\s*\((.*)\)$/);
    if (!c) return null;
    const cond = c[1].trim();
    if (/^menumode\s*(==|=)\s*[01]$/.test(cond)) continue;
    const a = cond.match(new RegExp(`^(?:"([^"]+)"|([a-z_][\\w']*))\\s*->\\s*getcurrentaipackage\\s*${cmp}$`));
    if (a) { watched.add(a[1] ?? a[2]); continue; }
    const d = cond.match(new RegExp(`^getdistance\\s*,?\\s*(?:"([^"]+)"|([a-z_][\\w']*))\\s*${cmp}$`));
    if (d) { if ((d[1] ?? d[2]) === 'player') return null; watched.add(d[1] ?? d[2]); continue; }
    const v = cond.match(new RegExp(`^([a-z_]\\w*)\\s*${cmp}$`));
    if (v && locals.has(v[1])) continue;
    return null;
  }
  return watched.size ? [...watched].sort() : null;
}

/** Finding 117 (OT3-1580): the other objects' locals a script reads in a condition
 *  (`if ( therdon.change == 1 )`), as [object, local] pairs, lowercased, sorted, deduplicated. */
export function memberReadsOf(text) {
  const out = new Set();
  for (const raw of text.split(/\r?\n/)) {
    const l = stripComment(raw).trim().toLowerCase();
    const c = l.match(/^(?:if|elseif|while)\s*\((.*)\)$/);
    if (!c) continue;
    const re = /(?:"([^"]+)"|([a-z_][\w']*))\.([a-z_]\w*)/g;
    let m;
    while ((m = re.exec(c[1]))) out.add(`${m[1] ?? m[2]}\u0000${m[3]}`);
  }
  return [...out].sort().map((k) => k.split('\u0000'));
}

/** OT3-1063 (finding 394): a stage written by an activator's own OnActivate (Sotha Sil's body,
 *  Sotha_SothaSil: Journal TR_SothaSil 50 + `set state to 1`) together with a local of that same
 *  activator that ANOTHER client script reads as `"<object>".<local>` (Sotha_Alma keeps Almalexia
 *  disabled while "in_sotha_sil00".state is 0). A friend party-credited the stage never activated it,
 *  so their copy of the local stayed 0 and the next scene never came for them. Returns
 *  { quest: { index: [locals] } } for phase-quests.json creditLocals (finding 096's mirror). */
export function activatorCreditLocals(stages, scripts, classes, placed) {
  // Finding 395: with placed refs, each entry names the ref (`state@c:idx:file`), so the server
  // mirrors that object's write only, never another object's same-named local set in the window.
  const refsOf = new Map(); // object id -> [refKey]
  for (const [refKey, p] of placed ?? []) {
    const id = String(p?.id ?? '').toLowerCase();
    if (id) (refsOf.get(id) ?? refsOf.set(id, []).get(id)).push(String(refKey).toLowerCase());
  }
  const reads = new Map(); // object id -> Set(local), read by a script not attached to it
  for (const [id, text] of scripts) {
    if (classes[id]?.run !== 'client') continue;
    const own = new Set(classes[id].attachedTo ?? []);
    for (const [obj, v] of memberReadsOf(text)) if (!own.has(obj)) (reads.get(obj) ?? reads.set(obj, new Set()).get(obj)).add(v);
  }
  const out = {};
  for (const st of Object.values(stages)) {
    for (const e of st.effects ?? []) {
      if (e.op !== 'set' || e.via || typeof e.source !== 'string' || !e.source.startsWith('script:')) continue;
      const c = classes[e.source.slice(7)];
      if (c?.run !== 'client' || c.analysis?.onActivate !== true) continue;
      const name = String(e.args?.[0] ?? '').toLowerCase();
      const objs = (c.attachedTo ?? []).filter((o) => reads.get(o)?.has(name));
      if (!name || objs.length === 0) continue;
      const keys = objs.flatMap((o) => refsOf.get(String(o).toLowerCase()) ?? []);
      const row = ((out[st.quest] ??= {})[st.index] ??= []);
      for (const n of keys.length > 0 && keys.length <= 8 ? keys.map((k) => `${name}@${k}`) : [name]) if (!row.includes(n)) row.push(n);
      row.sort();
    }
  }
  return out;
}

/** OT3-1063 (finding 396): the speaker's own locals a dialogue result sets with its stage that
 *  another client script reads as `"<speaker>".<local>`, and that a party-credited friend NEEDS to
 *  continue their copy of the quest: the Telvanni councillors' `mageMonopolyVote` (CountMonopolyVotes
 *  counts them; without it the friend's HT_Monopoly could never reach the vote), the stronghold wives'
 *  `agreedWife` (StrongholdWifeTeleport, Viras Guls), Gualtierus Spurius's `fightmod` (smugScript
 *  calms the smugglers after BM_Smugglers 93's deal; without it they attack the friend). A judged
 *  allowlist, not a rule: the same shape also carries a mercenary contract (Contract_Calvus), a
 *  duel's day (FightDay), Heart-Fang's werewolf fight (fangtalk) and Taren's walk (walkstate), and
 *  copying those starts a contract, a fight or a scene for someone who never agreed (doc 396). */
export const SPEAKER_CREDIT_LOCALS = new Set(['magemonopolyvote', 'agreedwife', 'fightmod']);
export function speakerCreditLocals(stages, infoActor, scripts, classes, placed, allow = SPEAKER_CREDIT_LOCALS) {
  const reads = new Map(); // object id -> Set(local), read by a client script not attached to it
  for (const [id, text] of scripts) {
    if (classes[id]?.run !== 'client') continue;
    const own = new Set(classes[id].attachedTo ?? []);
    for (const [obj, v] of memberReadsOf(text)) if (!own.has(obj)) (reads.get(obj) ?? reads.set(obj, new Set()).get(obj)).add(v);
  }
  const refsOf = new Map();
  for (const [refKey, p] of placed ?? []) {
    const id = String(p?.id ?? '').toLowerCase();
    if (id) (refsOf.get(id) ?? refsOf.set(id, []).get(id)).push(String(refKey).toLowerCase());
  }
  const out = {};
  for (const st of Object.values(stages)) {
    for (const e of st.effects ?? []) {
      if (e.op !== 'set' || e.via || e.ref || typeof e.source !== 'string' || !e.source.startsWith('info:')) continue;
      const name = String(e.args?.[0] ?? '').toLowerCase();
      const actor = String(infoActor.get(e.source) ?? '').toLowerCase();
      if (!name || !actor || !allow.has(name) || !reads.get(actor)?.has(name)) continue;
      const keys = refsOf.get(actor) ?? [];
      if (keys.length === 0 || keys.length > 8) continue; // a unique speaker only: never every same-named local
      const row = ((out[st.quest] ??= {})[st.index] ??= []);
      for (const k of keys) if (!row.includes(`${name}@${k}`)) row.push(`${name}@${k}`);
      row.sort();
    }
  }
  return out;
}

/** Finding 786: a script's own local that is all that stops it from handing its reward over again. DaedraBoethiah2 gives
 *  Goldbrand, writes DA_Boethiah 70 and sets `state` to 10; it asks for the quest at 60 OR LATER and for state 0. A friend
 *  who was credited 70, and Goldbrand with it, had state 0: one click on the shrine was a second Goldbrand. Every other
 *  shrine asks for a stage it has left. Finding 787: and `companion`, whatever is paid: it opens an actor's pack to the
 *  player (beastBearScript with BM_Beasts 30: the arrow is taken out of the bear). Finding 2124: and a local the same script asks
 *  for before a later stage, when nothing sets it once the first stage is written: each of the six Skaal stones writes its ritual's
 *  10 with `doOnce` 1, and takes the finished errand only from who has it. Finding 2210: and a local that is asked for before the
 *  click goes through (`Activate`): the wolf door of Hrothmund's Barrow. Returns { quest: { index: ["local@refKey"] } } for creditLocals (096's mirror). */
export function scriptCreditLocals(scripts, classes, placed) {
  const refsOf = new Map(); // object id -> [refKey]
  for (const [refKey, p] of placed ?? []) {
    const id = String(p?.id ?? '').toLowerCase();
    if (id) (refsOf.get(id) ?? refsOf.set(id, []).get(id)).push(String(refKey).toLowerCase());
  }
  const holds = (op, a, b) => (op === '<' ? a < b : op === '<=' ? a <= b : op === '>' ? a > b : op === '>=' ? a >= b : op === '!=' ? a !== b : a === b);
  const out = {};
  for (const [id, text] of scripts) {
    if (classes[id]?.run !== 'client') continue;
    const keys = (classes[id].attachedTo ?? []).flatMap((o) => refsOf.get(String(o).toLowerCase()) ?? []);
    if (keys.length === 0 || keys.length > 8) continue; // a unique object only: never every same-named local
    const row = (quest, index, name) => {
      const list = ((out[quest] ??= {})[index] ??= []);
      for (const k of keys) if (!list.includes(`${name}@${k}`)) list.push(`${name}@${k}`);
      list.sort();
    };
    const locals = new Set([...text.matchAll(/^\s*(?:short|long|float)\s+([a-z_]\w*)/gim)].map((m) => m[1].toLowerCase()));
    const open = []; // the blocks we are in: { cond, stages, sets, gives }
    const blocks = []; // every block with a stage or a set, and what it asked for
    const asked = (conds, name) => conds.map((c) => new RegExp(`(?:^|[\\s(])${name}\\s*(==|!=|<=|>=|<|>|=)\\s*(-?\\d+)`, 'i').exec(c)).filter(Boolean);
    const needs = (conds, name, value) => asked(conds, name).some((m) => !holds(m[1], 0, Number(m[2])) && holds(m[1], value, Number(m[2])));
    /** At this stage of the quest these conditions are past, and stay so. */
    const past = (conds, quest, index) => conds.some((c) => {
      const m = /getjournalindex[\s,]+"?([\w']+)"?[\s)]*(==|<=|<|=)\s*(\d+)/i.exec(c);
      return m && m[1].toLowerCase() === quest && index >= Number(m[3]) && !holds(m[2], index, Number(m[3]));
    });
    const close = () => {
      const b = open.pop();
      if (!b) return;
      const conds = [...open.map((o) => o.cond), b.cond];
      if (b.stages.length > 0 || b.sets.length > 0 || b.opens) blocks.push({ ...b, conds });
      for (const [quest, index] of b.stages) {
        for (const [name, value] of b.sets) {
          if (name === 'companion') { row(quest, index, name); continue; } // finding 787: "Companion Share" in its talk
          const own = asked(conds, name);
          const spent = own.some((m) => holds(m[1], 0, Number(m[2])) && !holds(m[1], value, Number(m[2])));
          const stillAsked = conds.every((c) => {
            const m = /getjournalindex[\s,]+"?([\w']+)"?[\s)]*(==|!=|<=|>=|<|>|=)\s*(\d+)/i.exec(c);
            return !m || m[1].toLowerCase() !== quest || holds(m[2], index, Number(m[3]));
          });
          if (b.gives && spent && stillAsked) row(quest, index, name);
        }
      }
    };
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.replace(/;.*$/, '').trim();
      const top = open[open.length - 1];
      let m;
      if (/^if\b/i.test(line)) open.push({ cond: line.slice(2), stages: [], sets: [], gives: false });
      else if (/^else/i.test(line)) { close(); open.push({ cond: line.replace(/^else(if)?/i, ''), stages: [], sets: [], gives: false }); }
      else if (/^endif\b/i.test(line)) close();
      else if (!top) continue;
      else if ((m = /^journal[\s,]+"?([\w']+)"?[\s,]+(\d+)/i.exec(line))) top.stages.push([m[1].toLowerCase(), Number(m[2])]);
      else if ((m = /^set\s+([a-z_]\w*)\s+to\s+\(?\s*(-?\d+)\s*\)?$/i.exec(line)) && locals.has(m[1].toLowerCase())) top.sets.push([m[1].toLowerCase(), Number(m[2])]);
      else if (/^"?player"?\s*->\s*additem\b/i.test(line)) top.gives = true;
      else if (/^activate\b/i.test(line)) top.opens = true;
      else if (/^messagebox[\s,]*"[^"]*"[\s,]*"/i.test(line)) top.box = true;
    }
    // Not beside a question: its box is open on the writer's page alone (DaedraMehrunes).
    for (const b of blocks) if (!b.box) for (const [quest, index] of b.stages) for (const [name, value] of b.sets) {
      if (blocks.some((o) => o.opens && needs(o.conds, name, value))) { row(quest, index, name); continue; }
      if (!blocks.some((o) => o !== b && o.stages.length > 0 && needs(o.conds, name, value))) continue;
      const setters = blocks.filter((o) => o.sets.some(([n, v]) => n === name && v === value));
      if (setters.every((o) => past(o.conds, quest, index))) row(quest, index, name);
    }
  }
  return out;
}

/** Finding 117 (OT3-1580): member-reads.json -- cellKey -> refKey -> [locals]: every placed ref
 *  whose local a CLIENT-class script reads as `<object>.<local>` (other than through its own
 *  attached script). A character's locals are filed per cell and replayed with that cell, so
 *  after a relog such a script read 0 for a ref in a cell not loaded yet (Therdon2Script at the
 *  smithy reading Therdon's `change` in the tavern). The server sends the character's own values
 *  of these at login. */
export function memberReads(placed, scripts, classes) {
  const want = new Map(); // object id -> Set(local)
  for (const [id, text] of scripts) {
    if (classes[id]?.run !== 'client') continue;
    const own = new Set(classes[id].attachedTo ?? []);
    for (const [obj, v] of memberReadsOf(text)) if (!own.has(obj)) (want.get(obj) ?? want.set(obj, new Set()).get(obj)).add(v);
  }
  const out = {};
  for (const [refKey, p] of placed) {
    const vars = p.cell ? want.get(p.id) : undefined;
    if (vars) (out[p.cell] ??= {})[refKey] = [...vars].sort();
  }
  return out;
}

/** OT3-1063 (finding 185): client-local-refs.json -- cellKey -> refKey -> script id: every placed ref
 *  whose attached script is CLIENT class (or a day counter, which personalDayCounters files per
 *  character). Such a script's locals are each character's own (filed on the character); a value in
 *  the shared cell record can only be the sim peer's dummy run from before OT3-792 dropped those
 *  writes (live 2026-11-16..28), and the server leaves it out of the cell snapshot. */
export function clientLocalRefs(placed, classes) {
  const scriptOf = new Map(); // object id -> script id
  for (const [id, row] of Object.entries(classes)) {
    const dayCounter = row?.run === 'world' && Array.isArray(row?.why) && row.why.includes('day-counter');
    if (row?.run !== 'client' && !dayCounter) continue;
    for (const obj of row.attachedTo ?? []) if (typeof obj === 'string') scriptOf.set(obj.toLowerCase(), id.toLowerCase());
  }
  const out = {};
  for (const [refKey, p] of placed) {
    const script = p.cell ? scriptOf.get(String(p.id).toLowerCase()) : undefined;
    if (script) (out[p.cell] ??= {})[refKey] = script;
  }
  return out;
}

/** Finding 130 (OT3-1594): the other objects' locals a script SETS (`set "odral helvi".replacedDocs
 *  to 1`, `set holmar.elfdeath to 1`), as [object, local] pairs, lowercased, sorted, deduplicated. */
export function memberWritesOf(text) {
  const out = new Set();
  for (const raw of text.split(/\r?\n/)) {
    const l = stripComment(raw).trim().toLowerCase();
    const m = l.match(/^set\s+(?:"([^"]+)"|([a-z_][\w']*))\.([a-z_]\w*)\s+to\b/);
    if (m) out.add(`${m[1] ?? m[2]}\u0000${m[3]}`);
  }
  return [...out].sort().map((k) => k.split('\u0000'));
}

/** Finding 130 (OT3-1594): member-writes.json -- writer cellKey -> target cellKey -> refKey ->
 *  [locals]: an attached CLIENT-class script whose object stands in the writer cell sets the
 *  local of a ref placed in ANOTHER cell (sirilonweChest sets Edwinna's bookInBox, landDeedChest
 *  Odral's replacedDocs, alvisTeriScript Neminda's murderedAlvisTeri, ...). The client's own-cell
 *  watches never saw such a write and the server refused it as out of reach, so it lived only in
 *  the engine for the session: lost at relog, and an older value the character had filed replayed
 *  over it at the target's cell entry. The server accepts exactly these cross-cell writes from a
 *  character in (or just leaving) the writer cell; the client watches these targets there.
 *  Finding 640: a DIALOGUE RESULT writes the same way (Savile Imayn, outside in the slave market, sells a
 *  slave who stands in the pit: `set "ciralinde".slaveStatus to 2`). The writer cell is where the
 *  speaker is placed (the info's own actor, else its cell filter); the target cell is where the same
 *  result sends the object (PositionCell), else its home. */
export function memberWrites(placed, scripts, classes, dials = new Map()) {
  const byObj = new Map(); // object id -> [refKey, cell][]
  for (const [refKey, p] of placed) if (p.cell) (byObj.get(p.id) ?? byObj.set(p.id, []).get(p.id)).push([refKey, p.cell]);
  const out = {};
  const add = (w, cell, refKey, v) => {
    if (cell === w) return; // the same cell: the own-cell reach covers it
    const vars = (((out[w] ??= {})[cell] ??= {})[refKey] ??= []);
    if (!vars.includes(v)) { vars.push(v); vars.sort(); }
  };
  for (const [id, text] of scripts) {
    if (classes[id]?.run !== 'client') continue;
    const own = classes[id].attachedTo ?? [];
    // Finding 131 (OT3-1595): a client-class GLOBAL script (started from dialogue: TherdonCellCheck,
    // HolmarCellCheck, VelasCellCheck, ...) has no cell of its own; it runs wherever the player
    // is, typically writing on CellChanged, i.e. right after the player left the target's cell.
    // Its rows are keyed "script:<id>"; the server accepts them only while that script is (or
    // just was) running for the character.
    const global = own.length === 0 && (classes[id].classes ?? []).includes('global');
    if (own.length === 0 && !global) continue;
    const writes = memberWritesOf(text).filter(([obj]) => !own.includes(obj));
    if (writes.length === 0) continue;
    const from = global ? new Set([`script:${id}`]) : new Set(own.flatMap((o) => (byObj.get(o) ?? []).map(([, c]) => c)));
    for (const w of from) {
      for (const [obj, v] of writes) {
        for (const [refKey, cell] of byObj.get(obj) ?? []) {
          add(w, cell, refKey, v);
        }
      }
    }
  }
  const cells = new Set([...placed.values()].flatMap((p) => (p.cell ? [p.cell] : [])));
  for (const dial of dials.values()) {
    for (const i of dial.infos.values()) {
      const writes = i.result ? memberWritesOf(i.result) : [];
      if (writes.length === 0) continue;
      const from = i.actor ? (byObj.get(i.actor.toLowerCase()) ?? []).map(([, c]) => c)
        : i.cell ? [...cells].filter((c) => c.startsWith(i.cell.toLowerCase())) : [];
      for (const [obj, v] of writes) {
        if (obj === i.actor?.toLowerCase()) continue;
        const sent = sentTo(i.result, obj);
        for (const [refKey, home] of byObj.get(obj) ?? []) for (const w of from) add(w, sent ?? home, refKey, v);
      }
    }
  }
  return out;
}

/** The interior a result's `"obj"->PositionCell x y z r "Cell"` puts `obj` in (lowercased), if any. */
function sentTo(text, obj) {
  for (const raw of text.split(/\r?\n/)) {
    const m = stripComment(raw).trim().toLowerCase().match(/^(?:"([^"]+)"|([a-z_][\w']*))\s*->\s*positioncell\b.*"([^"]+)"\s*$/);
    if (m && (m[1] ?? m[2]) === obj) return m[3];
  }
  return undefined;
}

/** Finding 498 (OT3-1882): container-reads.json -- cellKey -> refKey -> [items]: the placed containers a
 *  CLIENT-class (or both) script counts from ANOTHER cell (`"com_chest_02_jeanne_u"->GetItemCount
 *  "misc_dwarfbone_unique"` in boneScript, a dialogue-started global; staceyScript in Vivec for the
 *  chest at Ghostgate). Each character has their own copy of a container (OT3-82) and their engine is
 *  given it with its cell's state only, so after a relog such a count reads the content default. The
 *  server sends the character's copy of these at join, before the scripts start. Finding 2282: and a chest that its
 *  own script asks whether it is empty. */
export function containerReads(placed, scripts, classes, kinds) {
  const byObj = new Map(); // object id -> [refKey, cell][]
  for (const [refKey, p] of placed) if (p.cell) (byObj.get(p.id) ?? byObj.set(p.id, []).get(p.id)).push([refKey, p.cell]);
  const out = {};
  for (const [id, text] of scripts) {
    const row = classes[id];
    if (row?.run !== 'client' && row?.run !== 'both') continue;
    const own = row.attachedTo ?? [];
    if (own.length === 0 && !(row.classes ?? []).includes('global')) continue;
    const from = own.length === 0 ? undefined : new Set(own.flatMap((o) => (byObj.get(o) ?? []).map(([, c]) => c)));
    for (const raw of text.split(/\r?\n/)) {
      for (const m of stripComment(raw).toLowerCase().matchAll(/(?:"([^"]+)"|([a-z_][\w']*))\s*->\s*\(?\s*getitemcount\s*,?\s*(?:"([^"]+)"|([^\s,"()]+))/g)) {
        const obj = m[1] ?? m[2], item = m[3] ?? m[4];
        // Finding 2282: a chest that asks whether ITSELF is empty (ColonyChestMaryn, "== 0") writes "I have taken it all" in the frames
        // before its cell's state is there, now that its own numbers come back at the login (finding 1390).
        const itself = own.includes(obj) && /^\)*\s*(?:==\s*0|<\s*1|<=\s*0)\b/.test(stripComment(raw).slice(m.index + m[0].length));
        if (kinds.get(obj) !== 'CONT' || (own.includes(obj) && !itself)) continue;
        for (const [refKey, cell] of byObj.get(obj) ?? []) {
          if (from && !itself && ![...from].some((c) => c !== cell)) continue; // the reader stands in the chest's own cell only
          const items = ((out[cell] ??= {})[refKey] ??= []);
          if (!items.includes(item)) { items.push(item); items.sort(); }
        }
      }
    }
  }
  return out;
}

export function memberGatedSelfToggle(text) {
  const lines = text.split(/\r?\n/).map((l) => stripComment(l).trim().toLowerCase()).filter(Boolean);
  const locals = new Set(), set = new Set(), gates = new Set();
  let toggles = false;
  for (const l of lines) {
    const m = l.match(/^(short|long|float)\s+([^\s,;]+)/);
    if (m) locals.add(m[2]);
    const s = l.match(/^set\s+([^\s.]+)\s+to\s+-?\d+$/);
    if (s) set.add(s[1]);
  }
  for (const l of lines) {
    if (/^(short|long|float|begin|end|endif|else|return)\b/.test(l)) continue;
    if (/^(disable|enable|setdelete(\s+1)?)$/.test(l)) { toggles = true; continue; }
    const s = l.match(/^set\s+([^\s.]+)\s+to\s+-?\d+$/);
    if (s && locals.has(s[1])) continue;
    // Finding 117 (OT3-1580, highPocketsScript): items moved in or out of its OWN inventory (a
    // client-class item op on a phase ref is the character's fact, phase/inventory.ts), and a
    // number written to another object's local (on a client: that character's own, OT3-113).
    if (/^(removeitem|additem)\s*,?\s*(?:"[^"]+"|[\w']+)\s*,?\s*\d+$/.test(l)) continue;
    if (/^set\s+(?:"[^"]+"|[a-z_][\w']*)\.[a-z_]\w*\s+to\s+-?\d+$/.test(l)) continue;
    const c = l.match(/^(?:if|elseif)\s*\((.*)\)$/);
    if (!c) return null;
    const cond = c[1].trim();
    if (/^(cellchanged|ondeath)\s*(==|=)\s*[01]$/.test(cond)) continue;
    if (/^getdeadcount\s*,?\s*(?:"[^"]+"|\S+)\s*(==|>=|<=|!=|>|<|=)\s*-?\d+$/.test(cond)) continue;
    const v = cond.match(/^([a-z_]\w*)\s*(==|>=|<=|!=|>|<|=)\s*-?\d+$/);
    if (v && locals.has(v[1])) { if (!set.has(v[1])) gates.add(v[1]); continue; }
    const x = cond.match(MEMBER_COND);
    if (x) { gates.add(`${x[1] ?? x[2]}.${x[3]}`); continue; } // finding 117: another object's local
    return null;
  }
  return toggles && gates.size ? [...gates].sort() : null;
}

/** OT3-1052: the named objects a script both Disables and Enables, when it also Disables its own object and
 *  never Enables that again: a way that opens once (puzzlecanal's bridges). Lower case; [] for any other script. */
export function opensWayOnce(text) {
  const code = text.replace(/;.*$/gm, '');
  if (!/^[ \t]*disable\b/im.test(code) || /^[ \t]*enable\b/im.test(code)) return [];
  const named = (op) => new Set([...code.matchAll(new RegExp(`^[ \\t]*(?:"([^"\\r\\n]+)"|([a-z_][\\w']*))[ \\t]*->[ \\t]*${op}\\b`, 'gim'))].map((m) => (m[1] ?? m[2]).toLowerCase()));
  const shown = named('enable');
  return [...named('disable')].filter((o) => shown.has(o));
}

/** Finding 886: ...and what is hidden for good once the way is open: { shown: the objects of opensWayOnce, gone: the
 *  named objects it Disables and never Enables }. A character who holds every one of `gone` as hidden has opened
 *  it. null when there is no such way, or nothing that would tell. */
export function wayOpened(text) {
  const shown = opensWayOnce(text);
  if (shown.length === 0) return null;
  const code = text.replace(/;.*$/gm, '');
  const gone = [...new Set([...code.matchAll(/^[ \t]*(?:"([^"\r\n]+)"|([a-z_][\w']*))[ \t]*->[ \t]*disable\b/gim)].map((m) => (m[1] ?? m[2]).toLowerCase()))]
    .filter((o) => !shown.includes(o)).sort();
  return gone.length ? { shown: [...shown].sort(), gone } : null;
}

/** Finding 641: the own locals that gate a script's toggle of its OWN object (a bare Enable/Disable/SetDelete
 *  inside `if ( <local> ... )` blocks), whatever else the script does: slaveScript's `if ( slaveStatus == 3 )
 *  ... if ( CellChanged == 1 ) Disable`. [] when it has none. */
export function selfToggleGates(text) {
  const locals = new Set(), out = new Set(), stack = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = stripComment(raw).trim().toLowerCase();
    const d = l.match(/^(?:short|long|float)\s+([^\s,;]+)/);
    if (d) { locals.add(d[1]); continue; }
    if (/^if\b/.test(l)) stack.push(l);
    else if (/^else(?:if)?\b/.test(l)) stack[stack.length - 1] = l;
    else if (/^endif\b/.test(l)) stack.pop();
    else if (/^(?:disable|enable|setdelete\s+1)$/.test(l)) {
      for (const c of stack) for (const m of (c ?? '').matchAll(/(?<![\w".])([a-z_]\w*)\s*(?:==|>=|<=|!=|>|<|=)/g)) if (locals.has(m[1])) out.add(m[1]);
    }
  }
  return [...out].sort();
}

/** Finding 632: the objects whose local a script's own bare Enable or Disable waits for
 *  (ColonySpriggan2: `if ( "bm_spriggan_co1".deathvar >= 1 ) Enable`), lower case. */
export function shownByMember(text) {
  const out = new Set(), open = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = stripComment(raw).trim().toLowerCase();
    const c = l.match(/^(if|elseif)\s*\((.*)\)$/);
    if (c) {
      if (c[1] === 'elseif') open.pop();
      const m = c[2].trim().match(MEMBER_COND);
      open.push(m ? m[1] ?? m[2] : null);
    } else if (/^(if|while)\b/.test(l)) open.push(null);
    else if (/^else\b/.test(l)) { open.pop(); open.push(null); }
    else if (/^(endif|endwhile)\b/.test(l)) open.pop();
    else if (/^(enable|disable)$/.test(l)) for (const o of open) if (o) out.add(o);
  }
  return [...out].sort();
}

/**
 * OT3-279: a full-text pass over one script body. Every statement and condition, comments
 * stripped, string literals kept apart from bare words (a quoted id is never a global read,
 * but "player" quoted is still the player). A declared short/long/float shadows a GLOB of the
 * same name. Returns sorted lists:
 *   { readsPlayer: [why...], globalsRead, globalsWritten, refWrites, onActivate, onDeath, addsTopic, starts,
 *     playerSpells: the spell ids it adds to the PLAYER (`player->AddSpell x`, OT3-616) }
 */
export function analyzeScript(text, globalNames) {
  const locals = new Set();
  const player = new Set(), gRead = new Set(), gWrite = new Set(), writes = new Set(), starts = new Set();
  const playerSpells = new Set(); // OT3-616: CorprusOnPC's `player->AddSpell "Corprus"` on OnDeath
  const cosmetic = new Set();
  let onActivate = false, onDeath = false, addsTopic = false, other = false; // other: a word no ambient script uses
  let hazard = false; // finding 701
  let more = false; // finding 702: `other`, for a reason a swing (SWING_OPS and its axis) does not give
  let otherRef = false; // OT3-777: a command on, or a write to, another object (`x->Cmd`, `Set x.var`)
  const lines = text.split(/\r?\n/).map((l) => stripComment(l).trim()).filter(Boolean);
  for (const line of lines) {
    const m = line.match(/^(short|long|float)\s+([^\s,;]+)/i);
    if (m) locals.add(m[2].toLowerCase());
  }
  const isGlobal = (w) => globalNames.has(w) && !locals.has(w);
  for (const line of lines) {
    if (/^(short|long|float|begin|end)\b/i.test(line)) continue;
    if (/(^|[^\w"])"?player"?\s*->/i.test(line)) player.add('player-ref');
    // Strip a leading `ref->` so the command is first.
    const body = line.replace(/^("[^"]*"|[^\s"]+?)\s*->\s*/, '');
    const toks = [];
    const re = /"([^"]*)"|([^\s,"()<>=!+\-*/]+)/g;
    let t;
    while ((t = re.exec(body))) toks.push(t[1] !== undefined ? { s: t[1].toLowerCase() } : { w: t[2].toLowerCase() });
    let head = 0;
    if (toks[0]?.w === 'if' || toks[0]?.w === 'elseif' || toks[0]?.w === 'while') head = 1;
    const cmd = toks[head]?.w;
    let setTarget = -1;
    if (cmd === 'set' && toks[head + 1]?.w) {
      setTarget = head + 1; // written, not read
      const tgt = toks[setTarget].w;
      if (!tgt.includes('.') && isGlobal(tgt)) gWrite.add(tgt);
      if (locals.has(tgt) && PC_LOCALS.has(tgt)) player.add('onpc'); // finding 053: PCSkipEquip
    }
    if (cmd && REF_WRITES.has(cmd)) writes.add(cmd);
    // OT3-307: a command on another ref (`x->Cmd`): the peer's copy of that ref is the one
    // that counts, so the script is not one each engine can run alone.
    if (line.includes('->')) { other = true; more = true; otherRef = true; }
    if (/^set\s+("[^"]*"|[^\s"]+)\.[^\s]/i.test(body)) otherRef = true; // `Set x.var` / `Set "x y".var`
    if (cmd && COSMETIC_OPS.has(cmd)) cosmetic.add(cmd);
    if (cmd && HAZARD_OPS.has(cmd)) hazard = true; // finding 701
    for (const x of toks) {
      if (x.w === undefined || locals.has(x.w) || /^[0-9.]+$/.test(x.w) || AMBIENT_WORDS.has(x.w) || HAZARD_OPS.has(x.w)) continue;
      other = true; // a ref.var read, a global, any other function or command
      if (!SWING_OPS.has(x.w) && !(cmd === 'rotate' && /^[xyz]$/.test(x.w))) more = true; // finding 702
    }
    if (cmd === 'addtopic') addsTopic = true; // OT3-319: an OnDeath AddTopic is the killer's
    const arg1 = toks[head + 1];
    if (cmd === 'addspell' && arg1 && /^"?player"?\s*->/i.test(line)) playerSpells.add(arg1.s ?? arg1.w);
    if (cmd === 'startscript' && arg1) starts.add(arg1.w ?? arg1.s);
    if (cmd === 'messagebox' && toks.slice(head + 2).some((x) => x.s !== undefined)) player.add('menu');
    toks.forEach((x, i) => {
      if (x.s !== undefined) { if (x.s === 'player') player.add('player-ref'); return; }
      if (i === setTarget) return;
      const w = x.w;
      if (w === 'player') { player.add('player-ref'); return; }
      if (w.includes('.')) return; // ref.localvar
      if (locals.has(w)) { if (PC_LOCALS.has(w)) player.add('onpc'); return; } // finding 053
      if (globalNames.has(w)) { gRead.add(w); return; }
      if ((cmd === 'startscript' || cmd === 'stopscript') && i === head + 1) return; // a script id, not a function
      if (w === 'onactivate') onActivate = true;
      else if (w === 'ondeath') onDeath = true;
      else if (JOURNAL_FUNCS.has(w)) player.add('journal');
      else if (/^onpc/.test(w)) player.add('onpc');
      else if (w === 'getbuttonpressed') player.add('menu');
      else if (isPlayerFunc(w)) player.add(`pc-func:${w}`);
    });
  }
  // Finding 694: the actors whose kill count it asks for (the server's content table reads it beside
  // onActivate: a door or a shrine that answers by the user's own kill).
  const deadCounts = new Set();
  for (const l of lines) for (const m of l.matchAll(/\bgetdeadcount\s*,?\s*(?:"([^"]+)"|([^\s"()=<>!]+))/gi)) deadCounts.add((m[1] ?? m[2]).toLowerCase());
  // Finding 698: the quests whose stage it asks for: a boss script's SetHealth follows the fighter's stage.
  const journalRead = new Set();
  for (const l of lines) for (const m of l.matchAll(/\bgetjournalindex\s*,?\s*(?:"([^"]+)"|([^\s"()=<>!,]+))/gi)) journalRead.add((m[1] ?? m[2]).toLowerCase());
  // Finding 638: the actors it sets on each other (`StartCombat skaal_guard_A1`, `"Baslod"->StartCombat
  // "Falco Galenus"`); a line without a ref is the script's own carrier (attachedTo).
  const fights = new Set();
  for (const l of lines) {
    const m = /^(?:("[^"]+"|[\w'-]+)\s*->\s*)?startcombat\s*[, ]\s*("[^"]+"|[\w'-]+)/i.exec(l);
    const pair = m ? [m[1] ?? '', m[2]].map((x) => x.replace(/"/g, '').trim().toLowerCase()) : [];
    if (m && !pair.includes('player')) for (const x of pair) if (x) fights.add(x);
  }
  // Finding 053 (OT3-1577): a self-disable gated by GetDeadCount reads the character's own tally.
  if (deathGatedSelfDisable(text)) player.add('dead-count');
  const once = hidesOnce(text); // finding 887
  const again = actsFromZero(text); // finding 1390
  const heard = again ? null : actsFromZero(text, true); // finding 2542
  const wakes = wakesOnShow(text); // finding 1410
  const away = movesAway(text); // finding 2761 (a global script stands on nothing: classifyScripts asks for its object)
  const sorted = (s) => [...s].sort();
  return { readsPlayer: sorted(player), globalsRead: sorted(gRead), globalsWritten: sorted(gWrite), refWrites: sorted(writes), onActivate, onDeath, addsTopic, starts: sorted(starts),
    cosmetic: sorted(cosmetic), selfOnly: !other, playerSpells: sorted(playerSpells), ...(answersBlow(text) ? { answersBlow: true } : {}), ...(otherRef ? { otherRef: true } : {}), ...(deadCounts.size ? { deadCounts: sorted(deadCounts) } : {}), ...(journalRead.size ? { journalRead: sorted(journalRead) } : {}), ...(once ? { hidesOnce: once } : {}), ...(wakes ? { wakesOnShow: wakes } : {}), ...(again ? { actsFromZero: again.locals, ...(again.gives.length ? { givesAgain: again.gives } : {}), ...(again.locks ? { locksAgain: true } : {}) } : {}), ...(heard ? { heardFromZero: heard.locals } : {}), ...(hazard ? { hazard: true } : {}),
    ...(writes.has('setatstart') && !more ? { swing: true } : {}), ...(rolledPlace(text, isGlobal) ? { rolledPlace: true } : {}),
    ...(fights.size ? { fights: sorted(fights) } : {}), ...(away ? { movesAway: away } : {}) };
}

/** Finding 635: does the script roll a GLOBAL (`Set Carniusloc to Random 3`) and move somebody to the
 *  place it came up with (`if ( Carniusloc == 0 )` ... PositionCell)? ColonyReportTimer: the dialogue
 *  then names the place each character's own global says, so each character's roll is their own. */
function rolledPlace(text, isGlobal) {
  const rolled = new Set();
  const stack = []; // the conditions the line stands under
  for (const raw of text.split(/\r?\n/)) {
    const line = stripComment(raw).trim().toLowerCase();
    if (/^if\b/.test(line)) stack.push(line);
    else if (/^elseif\b/.test(line)) stack[stack.length - 1] = line;
    else if (/^else\b/.test(line)) { /* the opposite of the same condition */ } else if (/^endif\b/.test(line)) stack.pop();
    const m = /^set\s+"?([\w.]+)"?\s+to\s+\(?\s*random\b/.exec(line);
    if (m && isGlobal(m[1])) rolled.add(m[1]);
    if (rolled.size > 0 && /(^|->\s*)(positioncell|position)\b/.test(line)
      && [...rolled].some((g) => stack.some((c) => new RegExp(`(^|[^\\w])${g}([^\\w]|$)`).test(c)))) return true;
  }
  return false;
}

/** OT3-307: a world-only script that each engine may run for itself: it uses a sound or an
 *  animation group on its own object and nothing else a player could tell apart -- no ref
 *  write, no global write, no StartScript, no command on another ref, no message or 2D sound
 *  (those need a causer), no OnActivate / OnDeath (those are forwarded for one player), and on
 *  an actor it does not animate (the peer animates actors; a client copy is a puppet).
 *  Finding 725: a SOUND on an actor is ambience all the same (Sound_Flies, on 192 corpses). The engine
 *  neither starts nor keeps a loop further than 2000 units from the listener, and the script starts it
 *  again each time it finds it off. Run by the peer alone the loop was passed on once, when a player
 *  came in, so every corpse further off than that was silent, and one walked away from stayed so. */
export function isAmbient(a, onActor) {
  if (onActor && (a.hazard === true || a.cosmetic.some((c) => c === 'playgroup' || c === 'loopgroup'))) return false;
  return (a.cosmetic.length > 0 || a.hazard === true) && a.selfOnly && !a.onActivate && !a.onDeath
    && a.refWrites.length === 0 && a.globalsWritten.length === 0 && a.starts.length === 0;
}

/** Finding 702 (OT3-1063): a script that does nothing but swing its own object about its start (Rotate, and a
 *  SetAtStart that ends every drift) on its own clock. Run by the peer alone it never comes to rest, so its pose
 *  went out every 2 s for ever and a cell's floaters used up the cell's budget. Nobody can tell one engine's swing
 *  from another's: each runs its own. Not on an actor, not on an activation (a gate somebody opened is shared). */
export function isSwing(a, onActor) {
  return a.swing === true && !onActor && !a.onActivate && !a.onDeath && a.readsPlayer.length === 0
    && a.globalsRead.length === 0 && a.globalsWritten.length === 0 && a.starts.length === 0;
}

/** Finding 1573: a script that does nothing but give the creature it is on spells of its own when the cell is entered
 *  (diseaseAshWoe). Whoever opens the body rolls for its disease on the page (actionopen.cpp), so the page's copy has to
 *  carry it as well as the one that fights. `both` gives no order: each engine gives its own copy the same. */
const OWN_SPELL_LINE = /^(?:begin\b.*|end\b.*|(?:short|long|float)\s+\w+|dontsaveobject|return|endif|if\s*\(\s*(?:cellchanged|getblightdisease|getcommondisease)\s*==\s*[01]\s*\)|addspell[\s,]+(?:"[^"]+"|[\w-]+))$/;
export function givesOwnSpells(text) {
  const lines = text.split(/\r?\n/).map((l) => stripComment(l).trim().toLowerCase()).filter(Boolean);
  return lines.some((l) => /^addspell\b/.test(l)) && lines.every((l) => OWN_SPELL_LINE.test(l));
}

/** OT3-1063 finding 129 (OT3-1593): a script carried by a CONTAINER that counts its own contents
 *  (`GetItemCount x` with no `ref->`). Every chest is looted from the character's own copy
 *  (OT3-82 containerView): a put or a take lands on that copy, and the peer keeps only the shared
 *  row. On the peer such a script read the content default forever: landDeedChest (HH_ReplaceDocs)
 *  never saw the fake deed a character put in, so Odral's `replacedDocs` stayed 0 and the honest
 *  ending never came; sirilonweChest (MG_ReturnBook) always saw the book the content places there,
 *  so Edwinna's `bookInBox` said "returned" for a character who still carried it. The character's
 *  own client holds its own copy (cell state carries the view), so the script runs there. */
export function readsOwnContents(text) {
  return text.split(/\r?\n/).some((l) => { const s = stripComment(l).trim(); return !s.includes('->') && /\bgetitemcount\b/i.test(s); });
}

/** OT3-1063 finding 700 (OT3-1943): an object's script that reads GetWaterLevel and touches no other object.
 *  A lever's water is the character's who pulled it (DECISIONS-V2 OT3-943): only their client's water moves
 *  and the peer's copy of the cell keeps the content's level, so on the peer raiseWaterToOpen (the Forgotten
 *  Sewer's trap doors) never saw the water rise and stayed shut for everybody. It runs where the water is.
 *  Not for an actor's script (the caller checks): an actor in the water is the shared one. */
export function watchesWater(text) {
  let reads = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripComment(raw).trim().replace(/"[^"]*"(?!\s*(->|\.))/g, '""'); // a text is no command
    if (line.includes('->') || /^set\s+("[^"]*"|[^\s"]+)\.[^\s]/i.test(line)) return false;
    if (/\bgetwaterlevel\b/i.test(line)) reads = true;
  }
  return reads;
}

/** OT3-777: a world-only script that is a DAY COUNTER: it reads the calendar (Day, Month, Year,
 *  DaysPassed; never GameHour) and does nothing but write its own locals -- no player read, no
 *  global write, no ref write, no StartScript, no command on another ref, no OnActivate /
 *  OnDeath, no sound. Vanilla's WaitOneDay (Yagrum Bagarn, Synnolian Tunifus, Iulus Truptor,
 *  Kaye), NarisaAdus, BolsIndalen and BrynjolfrScript: `if currentDay != Day` bump
 *  localdaysPassed, which their "come back tomorrow" dialogue reads. The count is one
 *  character's wait, and a character's rest moves only that character's calendar (the rest
 *  clock is per character), so on the peer's shared clock a personal rest never advances it.
 *  The class stays `world` (why gets `day-counter`); [sharing] personalDayCounters moves these
 *  to the character's client at load (content-table.ts). GameHour readers (HolamayanCover, the
 *  werewolf scripts) are not counters: they make shared, visible world effects on the peer's
 *  (the world's) clock. OT3-1096: the client-class GameHour readers (lookoutScript, sleeperScript,
 *  the colony scripts) see the character's own clock, a rest included in full ([rules] restClock). */
const CALENDAR_GLOBALS = new Set(['day', 'month', 'year', 'dayspassed']);
export function isDayCounter(a) {
  return a.globalsRead.length > 0 && a.globalsRead.every((g) => CALENDAR_GLOBALS.has(g)) && a.otherRef !== true
    && a.readsPlayer.length === 0 && a.globalsWritten.length === 0 && a.refWrites.length === 0 && a.starts.length === 0
    && !a.onActivate && !a.onDeath && a.cosmetic.length === 0;
}

/** Finding 724: AN ACTOR'S SCRIPT THAT ONLY KEEPS LOCALS FOR ITS OWN LINES TO READ. It writes nothing but its
 *  own locals, reads nothing that moves without the player (no clock, no AI, no health, no other object),
 *  and a dialogue line the actor speaks filters on one of them: Galms Seles's shell game rolls `gamble`
 *  every frame, the dancers of Desele's House set `dancingGirl` on their first, Baren Alen notes that he
 *  has the land deed, Creeper's greeting count goes round. The line is judged in the player's own engine.
 *  On the sim peer the value was one second old at best, stood still for a character once it was filed as
 *  theirs (the shells then fell the same way at every bet of the same stake), and one set on the first
 *  frame never left (the peer's watch starts from it). Day counters keep their own switch (OT3-777). */
const PEER_STATE = /\b(?:get(?!itemcount\b|disabled\b|secondspassed\b)\w+|cellchanged|on(?:death|murder|knockout|activate)|saydone|scriptrunning)\b/i;
export function talkLocals(text, a) {
  if (a.readsPlayer.length || a.globalsRead.length || a.globalsWritten.length || a.refWrites.length || a.starts.length
    || a.otherRef === true || a.onActivate || a.onDeath || a.cosmetic.length) return [];
  const lines = text.split(/\r?\n/).map((l) => stripComment(l).trim()).filter((l) => !/^(?:begin|end|short|long|float)\b/i.test(l));
  if (lines.some((l) => PEER_STATE.test(l))) return [];
  return [...new Set(lines.map((l) => /^set\s+"?([a-z_]\w*)"?\s+to\b/i.exec(l)?.[1].toLowerCase()).filter(Boolean))];
}

/** Finding 727: WHAT AN ACTOR'S SCRIPT NOTES BY ITSELF AND ITS LINES ASK ABOUT. Mehra Milo's script, on the sim
 *  peer, sees her walk end and sets `travelDone`, once. No line and no other script sets a local of hers, so the
 *  note cannot be the peer's answer to one character's word (OT3-319): it is the world's, whoever touched her just
 *  before. `why` gets `self-kept`; the server then files the peer's value for everybody. */
function selfKept(text, actors, asked, setElsewhere) {
  const lines = text.split(/\r?\n/).map((l) => stripComment(l).trim());
  const own = lines.map((l) => /^(?:short|long|float)\s+"?([a-z_]\w*)/i.exec(l)?.[1].toLowerCase()).filter(Boolean);
  const by = (map, v) => map.has(v) && (map.get(v).has(undefined) || actors.some((o) => map.get(v).has(o)));
  if (own.some((v) => by(setElsewhere, v))) return false;
  return lines.some((l) => { const v = /^set\s+"?([a-z_]\w*)"?\s+to\b/i.exec(l)?.[1].toLowerCase(); return v !== undefined && own.includes(v) && by(asked, v); });
}
/** local -> the objects whose local a line or another object's script sets (undefined: whoever speaks the line). */
function localsSetElsewhere(db) {
  const out = new Map();
  const add = (v, who) => (out.get(v.toLowerCase()) ?? out.set(v.toLowerCase(), new Set()).get(v.toLowerCase())).add(who);
  const dotted = (t) => { for (const m of t.matchAll(/(?:^|\n)[ \t]*set\s+(?:"([^"\n]+)"|([a-z_][\w']*))\.([a-z_]\w*)\s+to\b/gi)) add(m[3], (m[1] ?? m[2]).toLowerCase()); };
  for (const t of db.scripts.values()) dotted(t);
  for (const dial of db.dials.values()) for (const info of dial.infos.values()) if (info.result) {
    dotted(info.result);
    for (const m of info.result.matchAll(/(?:^|\n)[ \t]*set\s+"?([a-z_]\w*)"?\s+to\b/gi)) add(m[1], info.actor?.toLowerCase() || undefined);
  }
  return out;
}

/** OT3-616: a GLOB's value as the engine loads it (components/esm3/variantimp.cpp, Format_Global):
 *  FLTV is always a float; a short ('s') or long ('l') is that float truncated, and the retail
 *  files hold junk there for many of them (denormals, NaN, 7.7e34). A NaN or a value outside
 *  int32 reads as INT32_MIN, of which a short keeps the low 16 bits (0). */
export function globValue(type, f) {
  const t = String(type || 'f').toLowerCase()[0];
  if (t !== 's' && t !== 'l') return f;
  const i = Number.isNaN(f) || f < -2147483648 || f > 2147483647 ? -2147483648 : Math.trunc(f);
  return t === 's' ? (i << 16) >> 16 : i;
}

export const isStoryGlobal = (g) => !TIME_GLOBALS.has(g) && !WORLD_GLOBALS.has(g);

/** OT3-278 (tables): the first 16 hex of the sha256 of a script's text (as decoded). */
export const scriptTextHash = (text) => createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
/** Script ids whose override names a textHash that no longer matches (the last classifyScripts run). */
let overrideTextChanged;

/** Read the overrides file: { "<script id>": { "run": "world"|"client"|"both", "reason": "...", "textHash"?: "<16 hex>" } };
 *  keys starting _ are comments. textHash (OT3-278): the script text the override was written
 *  for (script-classes.json shows each script's); a different text under that id is warned. */
export function loadOverrides(file) {
  if (!file || !existsSync(file)) return {};
  const j = JSON.parse(readFileSync(file, 'utf8'));
  const out = {};
  for (const [k, v] of Object.entries(j.overrides ?? j)) {
    if (k.startsWith('_')) continue;
    if (!['world', 'client', 'both'].includes(v?.run)) throw new Error(`override ${k}: run must be world|client|both`);
    out[k.toLowerCase()] = v;
  }
  return out;
}

/** Split a script line into words, keeping quoted strings whole (quotes stripped). */
function words(line) {
  const out = [];
  const re = /"([^"]*)"|([^\s,"]+)/g;
  let m;
  while ((m = re.exec(line))) out.push(m[1] ?? m[2]);
  return out;
}

function stripComment(line) {
  let q = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') q = !q;
    else if (line[i] === ';' && !q) return line.slice(0, i);
  }
  return line;
}

const OPS = { '==': 'eq', '=': 'eq', '>=': 'ge', '>': 'gt', '<=': 'le', '<': 'lt', '!=': 'ne' };

// OT3-2004 (finding 764): WHAT A SCRIPT ASKS BESIDE THE JOURNAL TESTS IT STANDS UNDER. The server
// makes a script's journal-gated Enable itself (src/phase/stageenable.ts), and `when` lists only the
// GetJournalIndex tests of the enclosing ifs. Every other condition was dropped without a mark, so
// both smugglers' partners, all three of Carnius's guards and Gavis Velas's three daedra stood at
// once. `also` on an effect names the rest: the journal tests an elseif/else or an earlier
// `if ... return` leaves, the variables compared with a number ({ global }), and whatever else is
// asked ({ text }), which only the character's own engine can judge.
const NEGATED = { eq: 'ne', ne: 'eq', ge: 'lt', lt: 'ge', gt: 'le', le: 'gt' };
const compares = (a, cmp, b) => (cmp === 'eq' ? a === b : cmp === 'ne' ? a !== b : cmp === 'ge' ? a >= b : cmp === 'gt' ? a > b : cmp === 'le' ? a <= b : a < b);
// True in any script that gets to run: the ref is hidden, the player has just come in, no menu.
const ALWAYS_ASKED = /\b(?:getdisabled|cellchanged|menumode|getpccell)\b/i;
function condition(text, holds = true) {
  const t = text.trim().replace(/^\((.*)\)$/, '$1').trim();
  const m = /^(?:getjournalindex\s*,?\s*"?([^"\s,)]+)"?|([a-z_]\w*))\s*(==|>=|<=|!=|>|<|=)\s*(-?\d+(?:\.\d+)?)$/i.exec(t);
  if (!m) return ALWAYS_ASKED.test(t) ? null : { text: holds ? t : `not ${t}` };
  if (ALWAYS_ASKED.test(t)) return null;
  const cmp = holds ? OPS[m[3]] : NEGATED[OPS[m[3]]], value = Number(m[4]);
  return m[1] ? { quest: m[1].toLowerCase(), cmp, value } : { global: m[2].toLowerCase(), cmp, value };
}
/** The conditions of `asked` that a script's fresh run does not meet by itself: a local variable
 *  counts as met when its start value (0) passes, or a `set` the fresh run reaches gives it one
 *  that does (ajiraReports hides the books on its first frame and waits with doOnce at 1). */
function alsoAsked(asked, locals, sets) {
  const fresh = (c) => c === null || (c.global !== undefined && locals.has(c.global) && compares(0, c.cmp, c.value));
  const met = (c) => fresh(c) || (c.global !== undefined && locals.has(c.global)
    && sets.some((s) => s.name === c.global && compares(s.value, c.cmp, c.value) && s.asked.every(fresh)));
  const seen = new Set();
  return asked.filter((c) => !met(c)).map((c) => (c.global !== undefined && locals.has(c.global) ? { text: `${c.global} ${c.cmp} ${c.value}` } : c))
    .filter((c) => { const k = JSON.stringify(c); if (seen.has(k)) return false; seen.add(k); return true; });
}

/**
 * Parse a script body into blocks of effects. Returns
 *   { effects: [{ op, ref, args, line, stages: [{quest, index}] }], stagesSet: [{quest,index}],
 *     alternatives: [{quest, a, b}], topics: [{quest, index, topic}], maps: [{quest, index, name}] }
 * OT3-1463: `alternatives` are two stages of one quest written in different arms of the same
 * if/elseif/else chain (BILL_MT_WritSaren's OnDeath: "Journal MT_WritSaren 80" if the kill was
 * seen, else 90). One run of the script writes only one of them, so neither is ever a step on the
 * way to the other.
 * where `stages` are the stages the effect is attributed to (same-block Journal calls and
 * enclosing GetJournalIndex conditions).
 */
export function parseScript(text) {
  const blocks = [{ journals: [], effects: [], conds: [], gates: [], arms: [], facreps: [], raises: [], maps: [] }];
  let chains = 0;
  const all = [];
  // Enclosing if-frames; each has conds (the stage-attributing GetJournalIndex >=/==/> tests)
  // and gates (OT3-264: every GetJournalIndex test, any comparison) for its current branch.
  // Each if-frame also carries its chain id and the current arm (0 for the `if`, +1 per elseif/else).
  const stack = [{ conds: [], gates: [], chain: -1, arm: 0, block: blocks[0] }];
  let cur = blocks[0];
  const locals = new Set(), sets = []; // OT3-2004: this script's own variables, and what it sets them to
  const askedNow = () => stack.flatMap((f) => f.asked ?? []);
  const armsNow = () => stack.slice(1).map((f) => [f.chain, f.arm]);
  const newBlock = (conds, gates) => { cur = { journals: [], effects: [], conds, gates, arms: armsNow(), facreps: [], raises: [], maps: [] }; blocks.push(cur); };
  const lines = text.split(/\r?\n/);
  lines.forEach((raw, ln) => {
    const line = stripComment(raw).trim();
    if (!line) return;
    const low = line.toLowerCase();
    const head = low.match(/^(if|elseif|else|endif|begin|end)\b/)?.[1];
    if (head === 'if' || head === 'elseif') {
      const outerFrame = head === 'if' ? stack[stack.length - 1] : stack[stack.length - 2] ?? { conds: [], gates: [] };
      const m = line.match(/getjournalindex\s*,?\s*"?([^"\s,)]+)"?\s*\)?\s*(==|>=|<=|!=|>|<|=)\s*(-?\d+)/i);
      const conds = [...outerFrame.conds], gates = [...outerFrame.gates];
      if (m) {
        const n = Number(m[3]);
        gates.push({ quest: m[1].toLowerCase(), cmp: OPS[m[2]], value: n });
        if (['eq', 'ge', 'gt'].includes(OPS[m[2]])) conds.push({ quest: m[1].toLowerCase(), index: OPS[m[2]] === 'gt' ? n + 1 : n });
      }
      const test = line.slice(head.length); // OT3-2004: this arm asks its own test and none of the arms before it
      if (head === 'if') stack.push({ conds, gates, chain: chains++, arm: 0, tests: [test], asked: [condition(test)] });
      else if (stack.length > 1) {
        const f = stack[stack.length - 1];
        Object.assign(f, { conds, gates, arm: f.arm + 1, asked: [...f.tests.map((x) => condition(x, false)), condition(test)], tests: [...f.tests, test] });
      }
      newBlock(conds, gates);
      if (stack.length > 1) stack[stack.length - 1].block = cur;
      return;
    }
    if (head === 'else') {
      const outer = stack[stack.length - 2] ?? { conds: [], gates: [] };
      if (stack.length > 1) {
        const f = stack[stack.length - 1];
        Object.assign(f, { conds: outer.conds, gates: outer.gates, arm: f.arm + 1, asked: f.tests.map((x) => condition(x, false)) });
      }
      newBlock(outer.conds, outer.gates);
      if (stack.length > 1) stack[stack.length - 1].block = cur;
      return;
    }
    if (head === 'endif') {
      if (stack.length > 1) {
        const done = stack.pop(), up = stack[stack.length - 1];
        if (done.returns) up.asked = [...(up.asked ?? []), ...done.returns]; // OT3-2004: past an `if ... return`
      }
      // OT3-1063 (finding 097): the statements after a nested if run on the same path as the ones
      // before it: the enclosing arm's block goes on (MoonAndStar's AddTopic "Redoran Hortator" and
      // StartScript All_Hortator follow its GetPCRank ifs, and were credited with no stage at all).
      const outer = stack[stack.length - 1];
      if (outer.block) cur = outer.block;
      else newBlock(outer.conds, outer.gates);
      return;
    }
    if (head === 'begin' || head === 'end') return;
    if (/^(?:short|long|float)\s/.test(low)) { locals.add(low.split(/\s+/)[1]); return; }
    if (/^return\b/.test(low) && stack.length > 1) {
      const f = stack[stack.length - 1];
      if (f.tests.length > f.arm) (f.returns ??= []).push(condition(f.tests[f.arm], false)); // not after an else
      return;
    }
    // Statement: [ref->]command args...   ref may be quoted.
    let ref = null, rest = line;
    const arrow = line.match(/^("([^"]*)"|[^\s"]+?)\s*->\s*(.*)$/);
    if (arrow) { ref = (arrow[2] ?? arrow[1]).toLowerCase(); rest = arrow[3]; }
    const w = words(rest);
    const op = w[0]?.toLowerCase();
    // OT3-1063 (finding 086): ModPCFacRep beside a Journal is the stage's faction reward; kept
    // apart from the effect table (no world effect), read by stageStanding below.
    if (op === 'modpcfacrep' && !ref) {
      const n = Number(w[1]);
      if (Number.isFinite(n) && Number.isInteger(n)) cur.facreps.push({ delta: n, faction: w[2]?.toLowerCase() || null });
      return;
    }
    // Finding 736: `Player->ModReputation 5`, `Player->ModMercantile 1`: the stage's reward in the player's own numbers.
    if (ref === 'player' && op?.startsWith('mod')) {
      const key = raiseKey(op.slice(3)), n = Number(w[1]);
      if (key && Number.isInteger(n) && n > 0) { cur.raises.push([key, n]); return; }
    }
    if (op === 'moddisposition' && !ref) { const n = Number(w[1]); if (Number.isInteger(n)) cur.likes = (cur.likes ?? 0) + n; return; } // finding 2686: the speaker's
    if (op === 'setpccrimelevel') { if (w[1] && Number(w[1]) === 0) cur.pardons = true; return; } // finding 2374: the price on their head, taken off as a reward
    if (op === 'showmap') { if (w[1]) cur.maps.push(w[1].toLowerCase()); return; } // finding 558: no world effect either
    if (!op || !EFFECTS.has(op)) return;
    const args = w.slice(1).map((a) => a.toLowerCase());
    if (op === 'set' && args[0] === undefined) return;
    const eff = { op, ref, args: op === 'set' ? [args[0], ...args.slice(2)] : args, line: ln + 1, block: cur, when: cur.gates, asked: askedNow() };
    if (op === 'set' && !ref && args.length === 3 && /^-?\d+$/.test(args[2])) sets.push({ name: args[0], value: Number(args[2]), asked: eff.asked });
    if ((op === 'journal' || op === 'setjournalindex') && args[0] && /^-?\d+$/.test(args[1] ?? '')) {
      cur.journals.push({ quest: args[0], index: Number(args[1]) });
    }
    cur.effects.push(eff);
    all.push(eff);
  });
  // Finding 558: the places a ShowMap in the same block marks on the reader's map ("I have marked it").
  const maps = blocks.flatMap((b) => b.journals.flatMap((j) => [...new Set(b.maps)].map((name) => ({ quest: j.quest, index: j.index, name }))));
  const stagesSet = [];
  // OT3-1063 (finding 085): the topics an AddTopic in the SAME block as a `Journal quest index`
  // adds (EB_Express 20's "delivery for Llaalam Dredil"). Whoever's journal reaches the stage has
  // been given them; party credit hands them on with the stage (quests.ts creditParty).
  const topics = [];
  const topicSeen = new Set();
  for (const e of all) {
    if (e.op !== 'addtopic' || !e.args[0]) continue;
    for (const j of e.block.journals) {
      const k = `${j.quest}:${j.index}:${e.args[0]}`;
      if (topicSeen.has(k)) continue;
      topicSeen.add(k);
      topics.push({ quest: j.quest, index: j.index, topic: e.args[0] });
    }
  }
  for (const e of all) {
    const st = [...e.block.journals, ...e.block.conds];
    const seen = new Set();
    e.stages = st.filter((s) => { const k = `${s.quest}:${s.index}`; if (seen.has(k)) return false; seen.add(k); return true; });
    delete e.block;
    // The positive journal tests are `when` already.
    const also = alsoAsked(e.asked, locals, sets).filter((c) => c.quest === undefined || !e.when.some((w) => w.quest === c.quest && w.cmp === c.cmp && w.value === c.value));
    if (e.op === 'enable' && also.length) e.also = also;
    if (e.op === 'disable' && !e.ref && also.length) e.asks = also; // finding 1570: judged in refEffects (`later`)
    delete e.asked;
  }
  for (const b of blocks) stagesSet.push(...b.journals);
  // OT3-1063 (finding 086): per stage written in a block, the faction reputation and the
  // PCRaiseRank that block gives the player beside it (faction null = the speaker's own, as the
  // engine's ModPCFacRep / PCRaiseRank with no faction argument).
  const standing = [];
  for (const b of blocks) {
    if (b.journals.length === 0) continue;
    const rep = new Map();
    for (const r of b.facreps) rep.set(r.faction, (rep.get(r.faction) ?? 0) + r.delta);
    const raise = b.effects.filter((e) => e.op === 'pcraiserank' && !e.ref).map((e) => e.args[0] || null);
    // OT3-1063 (finding 088): PCJoinFaction beside the stage (A1_1_FindSpymaster 14's Blades).
    const join = b.effects.filter((e) => e.op === 'pcjoinfaction' && !e.ref).map((e) => e.args[0] || null);
    for (const j of b.journals) standing.push({ quest: j.quest, index: j.index, rep: [...rep], raise, join, ...(b.pardons ? { pardon: true } : {}) });
  }
  // OT3-1063 (finding 087): per stage written in a block, the plain `set` statements (no ref) of
  // that block: `set g to 1` -> [g, {v: 1}], `set g to g + 1` (or `( g + 1 )`) -> [g, {add: 1}], anything else
  // -> [g, null] (an expression party credit cannot repeat). Whether g is a global is the
  // scanner's call below (a script local of the same name is not one).
  const globalSets = [];
  for (const b of blocks) {
    if (b.journals.length === 0) continue;
    const sets = [];
    for (const e of b.effects) {
      if (e.op !== 'set' || e.ref || !e.args[0]) continue;
      const [g, ...rhs] = e.args;
      let how = null;
      if (rhs.length === 1 && /^-?\d+$/.test(rhs[0])) how = { v: Number(rhs[0]) };
      else {
        // Finding 465: `set stones to ( stones + 1 )` is the same increment, one pair of brackets round it.
        const m = /^(\S+?)\s*([+-])\s*(\d+)$/.exec(rhs.join(' ').replace(/^\(([^()]*)\)$/, '$1').trim());
        if (m && m[1] === g) how = { add: (m[2] === '-' ? -1 : 1) * Number(m[3]) };
      }
      sets.push([g, how]);
    }
    for (const j of b.journals) globalSets.push({ quest: j.quest, index: j.index, sets });
  }
  // OT3-1063 (finding 095): per stage written in a block, the items that block hands the player
  // (`Player->AddItem x n`, never gold: the helper reward pays a helper). B8_MeetVivec 50's
  // Wraithguard: a member credited the stage without it could never finish the main quest.
  const itemGives = [];
  for (const b of blocks) {
    if (b.journals.length === 0) continue;
    const items = [];
    for (const e of b.effects) {
      if (e.op !== 'additem' || e.ref !== 'player' || !e.args[0] || e.args[0] === 'gold_001') continue;
      const n = Number(e.args[1] ?? 1);
      if (Number.isInteger(n) && n > 0) items.push([e.args[0], n]);
    }
    for (const j of b.journals) itemGives.push({ quest: j.quest, index: j.index, items });
  }
  // OT3-1063 (finding 109): per stage written in a block, the spells that block adds to and
  // removes from the player (`Player->AddSpell x` / `Player->RemoveSpell x`): Divayth Fyr's potion
  // (A2_3_CorprusCure 50) takes Corprus away and gives the three immunities beside the stage.
  const spellGives = [];
  for (const b of blocks) {
    if (b.journals.length === 0) continue;
    const add = [], remove = [];
    for (const e of b.effects) {
      if (e.ref !== 'player' || !e.args[0]) continue;
      if (e.op === 'addspell') add.push(e.args[0]);
      else if (e.op === 'removespell') remove.push(e.args[0]);
    }
    for (const j of b.journals) spellGives.push({ quest: j.quest, index: j.index, add, remove });
  }
  // Finding 736: per stage written in a block, what that block adds to the player's reputation, attributes and skills.
  const raiseGives = [];
  for (const b of blocks) {
    const sum = {};
    for (const [k, n] of b.raises) sum[k] = (sum[k] ?? 0) + n;
    for (const j of b.journals) raiseGives.push({ quest: j.quest, index: j.index, raises: sum });
  }
  // Finding 2745: per stage written in a block, what that block changes between two factions (ModFactionReaction).
  const viewGives = [];
  for (const b of blocks) {
    const views = {};
    for (const e of b.effects) if (e.op === 'modfactionreaction' && e.args.length >= 3 && /^-?\d+$/.test(e.args[2])) views[`${e.args[0]}|${e.args[1]}`] = (views[`${e.args[0]}|${e.args[1]}`] ?? 0) + Number(e.args[2]);
    for (const j of b.journals) viewGives.push({ quest: j.quest, index: j.index, views });
  }
  // Finding 2686: per stage written in a block, by how much whoever says it likes the player more for it.
  const likeGives = blocks.flatMap((b) => b.journals.map((j) => ({ quest: j.quest, index: j.index, likes: b.likes ?? 0 })));
  // Finding 1000: per stage written in a block, the sky that block gives a region (EndGame's ModRegion and
  // ChangeWeather beside C3_DestroyDagoth 20): the end of the Blight is seen by everybody credited with it.
  const skies = [];
  for (const b of blocks) {
    if (b.journals.length === 0) continue;
    const sky = new Map();
    for (const e of b.effects) {
      if ((e.op !== 'modregion' && e.op !== 'changeweather') || !e.args[0]) continue;
      const n = e.args.slice(1).map(Number);
      if (n.length === 0 || n.length > 10 || n.some((x) => !Number.isInteger(x) || x < 0 || x > 100)) continue;
      const row = sky.get(e.args[0]) ?? { region: e.args[0] };
      if (e.op === 'modregion') row.chances = n; else row.current = n[0];
      sky.set(e.args[0], row);
    }
    for (const j of b.journals) skies.push({ quest: j.quest, index: j.index, sky: [...sky.values()] });
  }
  const alternatives = [];
  const altSeen = new Set();
  const writes = blocks.flatMap((b) => b.journals.map((j) => ({ ...j, arms: b.arms })));
  for (let i = 0; i < writes.length; i++) {
    for (let k = i + 1; k < writes.length; k++) {
      const [x, y] = [writes[i], writes[k]];
      if (x.quest !== y.quest || x.index === y.index) continue;
      const split = x.arms.some(([c, arm]) => y.arms.some(([c2, arm2]) => c2 === c && arm2 !== arm));
      if (!split) continue;
      const [a, b] = x.index < y.index ? [x.index, y.index] : [y.index, x.index];
      const key = `${x.quest}:${a}:${b}`;
      if (altSeen.has(key)) continue;
      altSeen.add(key);
      alternatives.push({ quest: x.quest, a, b });
    }
  }
  return { effects: all, stagesSet, alternatives, topics, maps, standing, globalSets, itemGives, spellGives, raiseGives, likeGives, viewGives, skies };
}

/**
 * OT3-164: the stages a script body reaches through an actor's DEATH. A `Journal`/`SetJournalIndex`
 * inside an `if` whose condition reads `GetDeadCount "actor"` as at least one (> 0, >= 1, == 1+, != 0),
 * or -- with `ownActor` set, for a local script attached to that actor -- `OnDeath`, is a stage that
 * needs that actor dead. Returns [{ actor, quest, index }]. Finding 500 (OT3-1063): an item such a
 * branch gives the player is a row too, [{ actor, reward }]: the kill is worth something to that
 * character though it writes no stage (shrineKoalCave: the Dreugh Warlord's cuirass). `rewards`
 * asks for those rows; the stages alone otherwise. Finding 1181: OnDeath is true once, so a stage its block writes only from
 * a stage of the same quest on (`GetJournalIndex Q >= 40`) carries `from: 40`: the death of an actor who falls earlier is lost.
 * So does one behind `if ( GetJournalIndex Q < 40 ) Return endif` (treboniusScript; finding 567), or `!= 50` (ondresNeranoScript; finding 1852).
 * Finding 1289: so is what follows its own `sethealth 0` in the same branch.
 * Finding 1008: `place` is where the player must stand for it (`if ( GetPCCell "Vivec, Arena" == 0 ) Return`, or the branch asks for == 1).
 * Finding 1009: with `living`, instead the stages it writes outside every branch that asks for a death.
 */
export function killStages(text, ownActor, rewards = false, living = false) {
  const out = [];
  const stack = [[]]; // per if-frame: the actors whose death the current branch requires, and how many of them (`n`)
  const froms = [{}]; // per if-frame: quest -> the lowest stage the branch asks for
  const early = [undefined]; // per if-frame: what holds after it when its first branch returns
  const places = [{}]; // per if-frame: the cell name its branch asks for (`at`); of its own test, `not` and whether that branch returns
  const placeIn = (line) => {
    const m = line.match(/^(?:else)?if\s*\(?\s*getpccell\s*,?\s*"([^"]+)"\s*\)?\s*(==|=|!=|>)\s*([01])\s*\)?$/i);
    if (!m) return {};
    return ((m[2] === '==' || m[2] === '=') === (m[3] === '1')) ? { at: m[1].toLowerCase() } : { not: m[1].toLowerCase() };
  };
  const lines = text.split(/\r?\n/);
  const fromIn = (line) => {
    const lows = {};
    for (const m of line.matchAll(/getjournalindex\s*,?\s*"?(\w+)"?\s*\)?\s*(==|>=|>|=)\s*(\d+)/gi)) lows[m[1].toLowerCase()] = Number(m[3]) + (m[2] === '>' ? 1 : 0);
    return lows;
  };
  const merge = (a, b) => { const out = { ...a }; for (const [q, n] of Object.entries(b)) out[q] = Math.max(out[q] ?? 0, n); return out; };
  const deadIn = (line) => {
    const actors = [];
    const re = /getdeadcount\s*,?\s*"?([^"\s,)]+(?:\s[^"\s,)]+)*?)"?\s*\)?\s*(==|>=|<=|!=|>|<|=)\s*(-?\d+)/gi;
    let m;
    while ((m = re.exec(line))) {
      const op = OPS[m[2]], n = Number(m[3]);
      if ((op === 'gt' && n >= 0) || (op === 'ge' && n >= 1) || (op === 'eq' && n >= 1) || (op === 'ne' && n === 0)) actors.push({ a: m[1].toLowerCase(), n: op === 'gt' ? n + 1 : op === 'ne' ? 1 : n });
    }
    if (ownActor) {
      const d = line.match(/\bondeath\b\s*\)?\s*(?:(==|=|!=|>=|>)\s*(\d+))?/i);
      if (d && (!d[1] || (OPS[d[1]] === 'eq' && d[2] === '1') || (OPS[d[1]] === 'ne' && d[2] === '0') || (OPS[d[1]] === 'gt' && d[2] === '0') || (OPS[d[1]] === 'ge' && d[2] === '1'))) actors.push({ a: ownActor, n: 1 });
    }
    return actors;
  };
  for (const raw of lines) {
    const line = stripComment(raw).trim();
    if (!line) continue;
    const head = line.toLowerCase().match(/^(if|elseif|else|endif)\b/)?.[1];
    const outer = () => stack[stack.length - 2] ?? [];
    if (head === 'if') {
      stack.push([...stack[stack.length - 1], ...deadIn(line)]); froms.push(merge(froms[froms.length - 1], fromIn(line)));
      places.push({ at: places.at(-1).at, ...placeIn(line) });
      const m = line.match(/^if\s*\(?\s*getjournalindex\s*,?\s*"?(\w+)"?\s*\)?\s*(<=?|!=)\s*(\d+)\s*\)?$/i); // `!=`: finding 1852
      early.push(m ? { below: { [m[1].toLowerCase()]: Number(m[3]) + (m[2] === '<=' ? 1 : 0) }, returns: false } : undefined);
      continue;
    }
    if (head === 'elseif') { stack[stack.length - 1] = [...outer(), ...deadIn(line)]; froms[froms.length - 1] = merge(froms[froms.length - 2] ?? {}, fromIn(line)); if (early.at(-1)) early.at(-1).past = true; places[places.length - 1] = { at: places.at(-2)?.at, ...placeIn(line), not: undefined }; continue; }
    if (head === 'else') { stack[stack.length - 1] = [...outer()]; froms[froms.length - 1] = { ...froms[froms.length - 2] }; if (early.at(-1)) early.at(-1).past = true; places[places.length - 1] = { at: places.at(-1).not ?? places.at(-2)?.at }; continue; }
    if (head === 'endif') {
      if (stack.length === 1) continue;
      stack.pop(); froms.pop();
      const e = early.pop();
      if (e?.returns) froms[froms.length - 1] = merge(froms[froms.length - 1], e.below);
      const p = places.pop();
      if (p.returns) places.at(-1).at = p.not;
      continue;
    }
    if (/^return\b/i.test(line) && early.at(-1) && !early.at(-1).past) early.at(-1).returns = true;
    if (/^return\b/i.test(line) && places.at(-1).not) places.at(-1).returns = true;
    // Finding 1289: `sethealth 0` on itself is its death as well (ColonyFalco, once the poisoned arrow is in him: CO_12a 40).
    if (ownActor && /^sethealth\s*,?\s*0\s*$/i.test(line)) stack[stack.length - 1] = [...stack[stack.length - 1], { a: ownActor, n: 1 }];
    const need = living ? (stack[stack.length - 1].length ? [] : [{ a: ownActor, n: 1 }]) : stack[stack.length - 1];
    if (!need.length) continue;
    const many = new Map(); // finding 1061: the branch asks for four of them, not for one
    for (const { a, n } of need) many.set(a, Math.max(n, many.get(a) ?? 1));
    const w = words(line.replace(/^("[^"]*"|[^\s"]+?)\s*->\s*/, ''));
    const op = w[0]?.toLowerCase();
    if ((op === 'journal' || op === 'setjournalindex') && w[1] && /^-?\d+$/.test(w[2] ?? '')) {
      const from = froms[froms.length - 1][w[1].toLowerCase()];
      const place = places.at(-1).at;
      for (const [actor, n] of many) out.push({ actor, quest: w[1].toLowerCase(), index: Number(w[2]), ...(n > 1 ? { n } : {}), ...(from > 0 && actor === ownActor ? { from } : {}), ...(place && actor === ownActor ? { place } : {}) });
    }
    const gift = rewards && line.match(/^"?player"?\s*->\s*additem\s*,?\s*(?:"([^"]+)"|([^\s,"]+))/i);
    if (gift) for (const actor of many.keys()) out.push({ actor, reward: (gift[1] ?? gift[2]).toLowerCase() });
  }
  return out;
}

/**
 * Finding 2595: the stages an actor's own script writes at its death WHATEVER ELSE IS TRUE: they stand in the first block that asks
 * `if ( OnDeath == 1 )`, in no other `if`, and nothing before that block can end the script (but for `if ( MenuMode == 1 ) Return`: the death waits).
 * Whoever killed that actor and never had such a stage has a page that never read the death. [[quest, index], ...]
 */
export function sureDeaths(text) {
  const out = [], heads = [];
  let own = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = stripComment(raw).trim().toLowerCase();
    if (!line) continue;
    const head = line.match(/^(if|elseif|else|endif)\b/)?.[1];
    if (head === 'endif') { if (own && heads.length === 1) return out; heads.pop(); continue; }
    if (own && heads.length === 1 && head && head !== 'if') return out; // its `else`
    if (!own && /\bondeath\b/.test(line)) {
      if (heads.length > 0 || !/^if\s*\(\s*ondeath\s*==\s*1\s*\)$/.test(line)) return [];
      own = true;
    }
    if (head === 'if') { heads.push(line); continue; }
    if (head) { if (heads.length === 0) return []; heads[heads.length - 1] = head; continue; }
    if (/^return\b/.test(line)) {
      if (own) { if (heads.length === 1) return out; return []; }
      if (heads.length !== 1 || !/^if\s*\(\s*menumode\s*==\s*1\s*\)$/.test(heads[0])) return [];
    }
    if (!own || heads.length !== 1) continue;
    const w = words(line);
    if ((w[0] === 'journal' || w[0] === 'setjournalindex') && w[1] && /^\d+$/.test(w[2] ?? '')) out.push([w[1], Number(w[2])]);
  }
  return own ? out : [];
}

/**
 * Finding 472 (OT3-2003): quest -> the actors whose deaths a SPEAKER'S OWN script counts into a local its journal lines
 * filter on: `if ( GetDeadCount "centurion_sphere_bbot1" == 1 ) set WinLose to 1` on Ignatius, whose payout lines
 * (Journal MS_BattleBots1 70/80) read WinLose. What the count means depends on what that character did before (their bet),
 * so a fight a script ordered on such an actor is the orderer's alone (killeffects.ts soloOf). An actor a stage needs dead
 * (story-kills.json) is not listed: its death is the quest's step, which a friend shares.
 */
export function ownDeaths(db, storyKills = {}) {
  const infos = [...db.dials.values()].flatMap((d) => [...d.infos.values()])
    .filter((i) => i.actor && i.result && i.conds.some((c) => c.type === '3' && c.name));
  const out = {};
  for (const [id, text] of db.scripts) {
    const on = db.attached.get(id) ?? [];
    if (!on.length || !/getdeadcount/i.test(text)) continue;
    for (const { actor, local } of deadCountLocals(text)) {
      if (storyKills[actor]?.length) continue;
      for (const i of infos) {
        if (!on.includes(i.actor.toLowerCase()) || !i.conds.some((c) => c.type === '3' && c.name?.toLowerCase() === local)) continue;
        for (const st of parseScript(i.result).stagesSet) (out[st.quest] ??= new Set()).add(actor);
      }
    }
  }
  return Object.fromEntries(Object.entries(out).map(([q, s]) => [q, [...s].sort()]));
}

/** The locals a script sets where an enclosing `if` reads GetDeadCount of an actor as at least one. */
function deadCountLocals(text) {
  const out = [], stack = [[]];
  for (const raw of text.split(/\r?\n/)) {
    const line = stripComment(raw).trim().toLowerCase();
    if (!line) continue;
    const dead = [...line.matchAll(/getdeadcount\s*,?\s*"?([^"\s,)]+(?:\s[^"\s,)]+)*?)"?\s*\)?\s*(==|>=|>|=)\s*(\d+)/g)]
      .filter((m) => (OPS[m[2]] === 'gt' ? true : Number(m[3]) >= 1)).map((m) => m[1]);
    const head = line.match(/^(if|elseif|else|endif)\b/)?.[1];
    const outer = stack[stack.length - 2] ?? [];
    if (head === 'if') stack.push([...stack[stack.length - 1], ...dead]);
    else if (head === 'elseif') stack[stack.length - 1] = [...outer, ...dead];
    else if (head === 'else') stack[stack.length - 1] = [...outer];
    else if (head === 'endif') { if (stack.length > 1) stack.pop(); }
    else {
      const local = line.match(/^set\s+([a-z0-9_]+)\s+to\b/)?.[1];
      if (local) for (const actor of new Set(stack[stack.length - 1])) out.push({ actor, local });
    }
  }
  return out;
}

/**
 * OT3-1063 finding 186: the ONE-SHOT ANIMATIONS a quest stage leaves behind. A `PlayGroup`/`LoopGroup`
 * of a terminal group (Death, Death1..n: a group that ends and holds its last frame, the wreck) run by
 * a script under a journal stage: an enclosing `if ( GetJournalIndex Q >= N )` (or `== N`, `> N-1`), or,
 * outside any such gate, the one stage the script itself writes (EndGame: `Journal C3_DestroyDagoth 20`
 * then `"in_akulakhan00"->PlayGroup, Death1`). Vanilla keeps the played group in the save
 * (RefData::mAnimationState); a browser client never loads a save, so the client puts the group back
 * at its end on every cell load for a character whose journal is at or past the stage
 * (scripts/mp/stageanims.lua, whose table must equal this list). Returns
 * [{ script, target (lower-case object id, null = the script's own object), group, quest, index }].
 */
export function terminalStageAnims(scriptId, text) {
  const out = [];
  const lines = text.split(/\r?\n/);
  let written = null, writes = 0;
  for (const raw of lines) {
    const w = words(stripComment(raw).trim().replace(/^("[^"]*"|[^\s"]+?)\s*->\s*/, ''));
    const op = w[0]?.toLowerCase();
    if ((op === 'journal' || op === 'setjournalindex') && w[1] && /^\d+$/.test(w[2] ?? '')) {
      const k = `${w[1].toLowerCase()}:${Number(w[2])}`;
      if (k !== written) { written = k; writes++; }
    }
  }
  const gateIn = (line) => {
    const m = line.match(/getjournalindex\s*,?\s*"?([^"\s,)]+)"?\s*\)?\s*(==|>=|>)\s*(\d+)/i);
    if (!m) return null;
    return { quest: m[1].toLowerCase(), index: Number(m[3]) + (m[2] === '>' ? 1 : 0) };
  };
  const stack = [null];
  for (const raw of lines) {
    const line = stripComment(raw).trim();
    if (!line) continue;
    const head = line.toLowerCase().match(/^(if|elseif|else|endif)\b/)?.[1];
    const outer = () => stack[stack.length - 2] ?? null;
    if (head === 'if') { stack.push(gateIn(line) ?? stack[stack.length - 1]); continue; }
    if (head === 'elseif') { stack[stack.length - 1] = gateIn(line) ?? outer(); continue; }
    if (head === 'else') { stack[stack.length - 1] = outer(); continue; }
    if (head === 'endif') { if (stack.length > 1) stack.pop(); continue; }
    const tm = line.match(/^("([^"]*)"|([^\s"]+?))\s*->\s*/);
    const w = words(tm ? line.slice(tm[0].length) : line);
    const op = w[0]?.toLowerCase();
    if (op !== 'playgroup' && op !== 'loopgroup') continue;
    const group = (w[1] ?? '').replace(/"/g, '').toLowerCase();
    if (!/^death\d*$/.test(group)) continue;
    let gate = stack[stack.length - 1];
    if (!gate && writes === 1) { const [q, i] = written.split(':'); gate = { quest: q, index: Number(i) }; }
    if (!gate) continue;
    out.push({ script: scriptId.toLowerCase(), target: tm ? (tm[2] ?? tm[3]).toLowerCase() : null, group, ...gate });
  }
  return out;
}

/** Pick a load order from a Data Files directory: the three retail masters found there, in the
 *  engine's order. OT3-278 (tables): it used to take EVERY top-level plugin, sorted by name, so a
 *  stray or disabled .esp fed the tables while dashboard mods (mods/<slug>/) were never seen.
 *  A modded world passes its real load order with --content-list (content-args.mjs). */
export function loadOrderFrom(dir) {
  return defaultContentList(dir);
}

/** Read a load order. Later records replace earlier ones with the same id. */
export function load(files) {
  const scripts = new Map();      // id -> text
  const startup = new Set();      // SSCR targets
  const globals = new Map();      // id -> value
  const attached = new Map();     // script id -> [object ids]
  const actorAttached = new Set(); // OT3-307: scripts some NPC_ / CREA record carries
  const dials = new Map();        // dial id -> { type, infos: Map(infoId -> info) }
  const cells = new Map();        // cell key -> { refs: Set(objId) }
  const refCells = new Map();     // obj id -> Set(cell key)
  // OT3-264: every placed reference by refKey "c:<refnum index>:<content file index>" (the
  // server's ObjRef key, src/proto/ref.ts). A FRMR whose top byte is set names a master's ref:
  // index & 0xffffff in master (top byte - 1) of this file's MAST list, as OpenMW's
  // ESM::Cell::getNextRef. A later file's ref with the same key replaces it; DELE removes it.
  const placed = new Map();       // refKey -> { id, cell }
  const interiors = new Set();    // cell keys of interior cells
  const kinds = new Map();        // OT3-278 (wire F3): obj id -> its record type, for the interactable ones
  const values = new Map();       // finding 2511: item id -> its base value, the last record winning
  const organic = new Set();      // OT3-585: CONT ids flagged Organic or Respawns
  const emptyConts = new Set();   // OT3-179: CONT ids whose record holds no items (no NPCO)
  const guardNpcs = new Set();    // OT3-780: NPC_ ids of class Guard
  const actorIds = new Set();     // OT3-1063 (finding 048): NPC_ and CREA record ids
  const npcClass = new Map();     // OT3-1063 finding 052: NPC_ id -> class (CNAM), the last record winning
  const npcFaction = new Map();   // ... and its faction (ANAM)
  const reactions = new Map();    // finding 2745: FACT id -> what it thinks of others (ANAM + INTV), the last record winning
  const spellTypes = new Map();   // OT3-1063 finding 109: SPEL id -> SPDT type (2 disease, 3 blight)
  const contItems = new Map();    // OT3-1607 (finding 137): CONT id -> its NPCO entries [count, id]
  const levItems = new Map();     // ... and LEVI id -> { cn, fl, e: [[id, level]] }
  const actorItems = new Map();   // OT3-1608 (finding 138): NPC_/CREA id -> its NPCO entries [count, id]
  const names = files.map((f) => f.replace(/^.*[\\/]/, '').toLowerCase());
  for (const [fi, f] of files.entries()) {
    let dial = null;
    let masters = [];
    for (const rec of readRecords(f)) {
      const t = rec.type;
      if (t === 'TES3') {
        masters = rec.subs.filter(([k]) => k === 'MAST').map(([, v]) => names.indexOf(zstr(v).toLowerCase()));
      } else if (t === 'SCPT') {
        const hd = sub(rec, 'SCHD');
        const id = zstr(hd ? hd.subarray(0, 32) : sub(rec, 'NAME')).toLowerCase();
        if (id) scripts.set(id, zstr(sub(rec, 'SCTX')));
      } else if (t === 'SPEL') {
        const id = zstr(sub(rec, 'NAME')).toLowerCase();
        const d = sub(rec, 'SPDT');
        if (id && d && d.length >= 4) spellTypes.set(id, d.readInt32LE(0));
      } else if (t === 'SSCR') {
        const id = zstr(sub(rec, 'NAME')).toLowerCase();
        if (id) startup.add(id);
      } else if (t === 'GLOB') {
        const id = zstr(sub(rec, 'NAME')).toLowerCase();
        const v = sub(rec, 'FLTV');
        if (id) globals.set(id, globValue(zstr(sub(rec, 'FNAM') ?? Buffer.alloc(0)), v && v.length >= 4 ? v.readFloatLE(0) : 0));
      } else if (t === 'DIAL') {
        const id = zstr(sub(rec, 'NAME')).toLowerCase();
        const d = sub(rec, 'DATA');
        const type = d && d.length ? d[0] : 0;
        dial = dials.get(id) ?? { id, type, infos: new Map() };
        dial.type = type;
        dials.set(id, dial);
      } else if (t === 'INFO') {
        if (!dial) continue;
        const iid = zstr(sub(rec, 'INAM'));
        const d = sub(rec, 'DATA');
        const conds = [];
        for (let i = 0; i < rec.subs.length; i++) {
          const [k, v] = rec.subs[i];
          if (k !== 'SCVR') continue;
          const s = zstr(v);
          const nx = rec.subs[i + 1];
          let value = null;
          if (nx?.[0] === 'INTV') value = nx[1].readInt32LE(0);
          else if (nx?.[0] === 'FLTV') value = nx[1].readFloatLE(0);
          // index(1) type(1) function(2) comparison(1) name
          conds.push({ type: s[1], fn: s.slice(2, 4), cmp: s[4], name: s.slice(5).toLowerCase(), value });
        }
        dial.infos.set(iid, {
          id: iid,
          file: dial.infos.get(iid)?.file ?? fi, // whose order it stands in: a later file's own lines are put at the end here
          index: d && d.length >= 8 ? d.readInt32LE(4) : 0,
          text: zstr(sub(rec, 'NAME')),
          result: zstr(sub(rec, 'BNAM')),
          actor: zstr(sub(rec, 'ONAM')).toLowerCase() || undefined,
          faction: zstr(sub(rec, 'FNAM')).toLowerCase() || undefined,
          rank: d && d.length >= 9 ? d.readInt8(8) : -1,
          cls: zstr(sub(rec, 'CNAM') ?? Buffer.alloc(0)).toLowerCase() || undefined, // finding 052: the speaker's class filter
          cell: zstr(sub(rec, 'ANAM')).toLowerCase() || undefined,
          pcFaction: zstr(sub(rec, 'DNAM')).toLowerCase() || undefined,
          sex: d && d.length >= 11 ? d.readInt8(9) : -1,
          pcRank: d && d.length >= 11 ? d.readInt8(10) : -1,
          isName: rec.subs.some(([k, v]) => k === 'QSTN' && v.length && v[0]),
          finished: rec.subs.some(([k, v]) => k === 'QSTF' && v.length && v[0]),
          restart: rec.subs.some(([k, v]) => k === 'QSTR' && v.length && v[0]),
          conds,
        });
      } else if (t === 'CELL') {
        const d = sub(rec, 'DATA');
        const flags = d && d.length >= 4 ? d.readUInt32LE(0) : 0;
        const name = zstr(sub(rec, 'NAME'));
        const key = (flags & 1) || !d || d.length < 12 ? name.toLowerCase() : `${d.readInt32LE(4)},${d.readInt32LE(8)}`;
        const cell = cells.get(key) ?? { name: name || key, refs: new Set() };
        cells.set(key, cell);
        if (flags & 1) interiors.add(key);
        // References: after each FRMR, the NAME that follows is the object id. MVRF/CNDT before
        // a FRMR moves that ref to the exterior cell CNDT names.
        let inRef = false, refKey = null, moveTo = null, cur = null;
        for (const [k, v] of rec.subs) {
          if (k === 'MVRF') moveTo = null;
          else if (k === 'CNDT' && v.length >= 8) moveTo = `${v.readInt32LE(0)},${v.readInt32LE(4)}`;
          else if (k === 'FRMR' && v.length >= 4) {
            inRef = true;
            const raw = v.readUInt32LE(0), top = raw >>> 24;
            const file = top ? masters[top - 1] ?? -1 : fi;
            refKey = `c:${raw & 0xffffff}:${file}`;
          } else if (k === 'NAME' && inRef) {
            const obj = zstr(v).toLowerCase();
            cell.refs.add(obj);
            if (!refCells.has(obj)) refCells.set(obj, new Set());
            refCells.get(obj).add(key);
            cur = { id: obj, cell: moveTo ?? key };
            placed.set(refKey, cur);
            moveTo = null;
            inRef = false;
          } else if (k === 'DELE' && refKey) { placed.delete(refKey); cur = null; }
          // OT3-272: the ref's content lock (ESM::CellRef: FLTV level, KNAM key, TNAM trap; it
          // is locked when the level is > 0 or a key is named).
          else if (cur && k === 'DATA' && v.length >= 12) cur.pos = [v.readFloatLE(0), v.readFloatLE(4), v.readFloatLE(8)];
          else if (cur && k === 'FLTV' && v.length >= 4) cur.lock = v.readInt32LE(0);
          else if (cur && k === 'KNAM') cur.key = zstr(v).toLowerCase() || undefined;
          else if (cur && k === 'TNAM') cur.trap = zstr(v).toLowerCase() || undefined;
          // OT3-179: the global variable that lets the player use an owned ref (a rented bed).
          else if (cur && k === 'BNAM') cur.glob = zstr(v).toLowerCase() || undefined;
          // OT3-716: the faction that owns the ref (CNAM) and the rank a member needs (INDX).
          else if (cur && k === 'CNAM') cur.faction = zstr(v).toLowerCase() || undefined;
          else if (cur && k === 'INDX' && v.length >= 4) cur.rank = v.readInt32LE(0);
          // OT3-974: the soul a placed soul gem holds (ESM::CellRef XSOL).
          else if (cur && k === 'XSOL') cur.soul = zstr(v).toLowerCase() || undefined;
          else if (cur && k === 'NAM9' && v.length >= 4) cur.count = v.readInt32LE(0); // finding 2511: how many lie there (absent: one)
        }
      } else {
        // Any record with a SCRI is an object carrying a local script.
        const s = sub(rec, 'SCRI');
        const id = zstr(sub(rec, 'NAME')).toLowerCase();
        if (id && INTERACTABLE.has(t)) kinds.set(id, t);
        const value = id ? recordValue(t, rec) : undefined;
        if (value !== undefined) values.set(id, value);
        if (id && (t === 'NPC_' || t === 'CREA')) {
          actorIds.add(id); // OT3-1063 (finding 048)
          // OT3-1608 (finding 138): a merchant's restocking levelled entries are rolled from it.
          actorItems.set(id, rec.subs.filter(([k, v]) => k === 'NPCO' && v.length >= 5).map(([, v]) => [v.readInt32LE(0), zstr(v.subarray(4, 36))]));
        }
        // OT3-585: a container that refills (CONT FLAG: 1 Organic, 2 Respawns), so the server never
        // has to take a client's word for it. A later record replaces an earlier one's flags.
        // OT3-780: an NPC of class Guard (CNAM), the last record's class winning.
        if (id && t === 'NPC_') {
          const cls = zstr(sub(rec, 'CNAM') ?? Buffer.alloc(0)).toLowerCase();
          if (cls === 'guard') guardNpcs.add(id); else guardNpcs.delete(id);
          npcClass.set(id, cls);
          npcFaction.set(id, zstr(sub(rec, 'ANAM') ?? Buffer.alloc(0)).toLowerCase());
        }
        if (id && t === 'FACT') {
          const of = new Map(); let to = null;
          for (const [k, v] of rec.subs) if (k === 'ANAM') to = zstr(v).toLowerCase(); else if (k === 'INTV' && to !== null) { of.set(to, v.readInt32LE(0)); to = null; }
          reactions.set(id, of);
        }
        if (id && t === 'CONT') {
          const fl = sub(rec, 'FLAG');
          if (fl && fl.length >= 4 && (fl.readUInt32LE(0) & 3) !== 0) organic.add(id); else organic.delete(id);
          if (rec.subs.some(([k]) => k === 'NPCO')) emptyConts.delete(id); else emptyConts.add(id); // OT3-179
          // OT3-1607 (finding 137): what a plant is rolled from (NPCO: int32 count, 32-byte id).
          contItems.set(id, rec.subs.filter(([k, v]) => k === 'NPCO' && v.length >= 5).map(([, v]) => [v.readInt32LE(0), zstr(v.subarray(4, 36))]));
        }
        // OT3-1607 (finding 137): a levelled item list (DATA flags 1 Each / 2 AllLevels, NNAM
        // chance-none, INAM id + INTV level per entry). A later record replaces an earlier one.
        if (id && t === 'LEVI') {
          const d = sub(rec, 'DATA'), nn = sub(rec, 'NNAM');
          const e = [];
          for (let i = 0; i < rec.subs.length; i++) {
            const [k, v] = rec.subs[i];
            if (k !== 'INAM') continue;
            const nx = rec.subs[i + 1];
            e.push([zstr(v), nx?.[0] === 'INTV' && nx[1].length >= 2 ? nx[1].readInt16LE(0) : 1]);
          }
          levItems.set(id, { cn: nn && nn.length ? nn[0] : 0, fl: d && d.length >= 4 ? d.readUInt32LE(0) : 0, e });
        }
        if (s && id) {
          const sid = zstr(s).toLowerCase();
          if (!attached.has(sid)) attached.set(sid, []);
          attached.get(sid).push(id);
          if (t === 'NPC_' || t === 'CREA') actorAttached.add(sid);
        }
      }
      if (t !== 'INFO' && t !== 'DIAL') dial = null;
    }
  }
  const refsById = new Map();     // obj id -> [{ refKey, cell }]
  for (const [refKey, { id, cell }] of placed) {
    if (!refsById.has(id)) refsById.set(id, []);
    refsById.get(id).push({ refKey, cell });
  }
  return { scripts, startup, globals, attached, actorAttached, dials, cells, refCells, refsById, interiors, placed, kinds, values, organic, emptyConts, guardNpcs, actorIds, npcClass, npcFaction, reactions, spellTypes, contItems, levItems, actorItems };
}

// OT3-278 (wire F3): what a player can reach for -- containers, doors, activators, the carryable
// item records. Statics, lights on walls and the rest are never the object of a claim.
const INTERACTABLE = new Set(['CONT', 'DOOR', 'ACTI', 'WEAP', 'ARMO', 'CLOT', 'MISC', 'BOOK', 'ALCH', 'INGR', 'APPA',
  'LOCK', 'PROB', 'REPA', 'LIGH', 'LEVI']);
// Actors (NPC_, CREA, LEVC) are left out on purpose: they walk away from where the file put them,
// so their content position would refuse an honest barter or corpse loot.

/** OT3-278 (wire F3): ref-positions.json -- cellKey -> refKey -> [x, y, z] (whole units) of every
 *  placed interactable ref, where the content files put it; the server's reach check reads it. */
export function refPositions(placed, kinds, organic = new Set()) {
  const out = {};
  for (const [refKey, p] of placed) {
    if (!p.pos || !kinds.has(p.id)) continue;
    const at = p.pos.map((n) => Math.round(n));
    // OT3-585: [x, y, z, 1] = an organic / respawning container (ContentTable.refOrganic); finding
    // 655: [x, y, z, 0] = any other container (refContainer). No mark: a door, an activator, an item.
    (out[p.cell] ??= {})[refKey] = organic.has(p.id) ? [...at, 1] : kinds.get(p.id) === 'CONT' ? [...at, 0] : at;
  }
  return out;
}

/** OT3-1607 (finding 137): organic-loot.json -- every organic / respawning container record whose
 *  entries reach a levelled item list ({ conts: id -> [[count, id]] }), the lists those entries
 *  reach, nested lists included ({ lists: id -> { cn, fl, e } }), and their placed refs
 *  ({ refs: cellKey -> refKey -> cont id }). The server rolls each character's own copy of a plant
 *  from it, as vanilla rolls the plant at each regrowth (core/organic-loot.ts). */
export function organicLoot(placed, organic, contItems = new Map(), levItems = new Map(), actorItems = new Map()) {
  const lists = {}, conts = {}, refs = {}, restock = {}, restockRefs = {};
  const reach = (id, depth = 0) => {
    const l = levItems.get(id.toLowerCase());
    if (!l || depth > 8 || lists[id.toLowerCase()]) return;
    lists[id.toLowerCase()] = l;
    for (const [e] of l.e) reach(e, depth + 1);
  };
  for (const id of organic) {
    const es = contItems.get(id);
    if (!es || !es.some(([, e]) => levItems.has(e.toLowerCase()))) continue;
    conts[id] = es;
    for (const [, e] of es) reach(e);
  }
  for (const [refKey, p] of placed) if (conts[p.id]) (refs[p.cell] ??= {})[refKey] = p.id;
  // OT3-1608 (finding 138): an actor's RESTOCKING (negative-count) levelled entries, and its placed
  // refs: the server re-rolls the sold units at each merchant restock, as ContainerStore::restock.
  for (const [id, es] of actorItems) {
    const lev = es.filter(([n, e]) => n < 0 && levItems.has(e.toLowerCase()));
    if (!lev.length) continue;
    restock[id] = lev;
    for (const [, e] of lev) reach(e);
  }
  for (const [refKey, p] of placed) if (restock[p.id] && p.cell) (restockRefs[p.cell] ??= {})[refKey] = p.id;
  return { lists, conts, refs, restock, restockRefs };
}

/** OT3-1063 (finding 048): actor-homes.json -- cellKey -> refKey -> 1, or [x, y] (whole units) outdoors, for every placed NPC or
 *  creature (NPC_, CREA), the cell the content files load it in, and where (finding 1430). ref-positions.json leaves actors
 *  out on purpose (their content pose would refuse an honest barter), so it cannot say where an
 *  actor's home is: the server files a companion away from home (awayActors / visitors) and names
 *  the home in a grant only for an actor this table knows (ContentTable.actorHome). */
export function actorHomes(placed, actorIds) {
  const out = {};
  for (const [refKey, p] of placed) if (p.cell && actorIds?.has(p.id)) {
    (out[p.cell] ??= {})[refKey] = p.pos && /^-?\d+,-?\d+$/.test(p.cell) ? [Math.round(p.pos[0]), Math.round(p.pos[1])] : 1;
  }
  return out;
}

/** Finding 1802: victim-refs.json -- cellKey -> refKey -> record id of every placed actor whose death a quest asks for
 *  (story-kills.json, which names records only). */
export function victimRefs(placed, storyKills, actorIds) {
  const out = {};
  for (const [refKey, p] of placed) if (p.cell && actorIds.has(p.id) && storyKills[p.id]?.some((k) => k.quest)) (out[p.cell] ??= {})[refKey] = p.id;
  return out;
}

/** OT3-574: evidence-chests.json -- cellKey -> refKey -> 1 for every placed `stolen_goods`
 *  container (the chest an arrest files confiscated goods into; the engine finds it by that id). */
export function evidenceChests(placed) {
  const out = {};
  for (const [refKey, p] of placed) if (p.id === 'stolen_goods' && p.cell) (out[p.cell] ??= {})[refKey] = 1;
  return out;
}

/** OT3-780: guard-refs.json -- cellKey -> refKey -> 1 for every placed NPC of class Guard, so a
 *  fine paid or a sentence served in dialogue with any guard is a guard's (core/quests.ts
 *  fineGuardCheck), not only one that arrested someone since the server started. */
/** OT3-1063 finding 052: a dialogue result that LOWERS the speaker's listener's bounty: a fine paid
 *  (PayFine, PayFineThief), a sentence (GoToJail) or the crime level set to 0. A SetPCCrimeLevel to
 *  anything else (Tribunal's Torasa Aram: 10000 and up) raises it and is the client's own claim. */
export const LOWERS_CRIME = /\b(?:PayFine(?:Thief)?|GoToJail)\b|\bSetPCCrimeLevel\s+0+(?![\d.])/i;

/** OT3-1063 finding 052: every NPC id whose dialogue can lower the player's bounty, beside the
 *  guards: the Thieves Guild's bounty fixers ("price on your head": Phane Rielle, Arantamo,
 *  Rissinia, Tongue-Toad) and the quest givers whose reward clears it (Aengoth, Habasi, Big Helende,
 *  Ahnassi, Larrius Varro). Who may speak an info is its own filter: the actor (ONAM), the class
 *  (CNAM), the faction (FNAM). An info with none of them is a reply in a conversation the topic's
 *  named speakers lead ("price on your head"'s "Smart thinking... I'll take care of everything" is
 *  Choice 1 of the fixers' own line), so it takes the topic's named actors. */
export function fineNpcs(dials, guardNpcs, npcClass = new Map(), npcFaction = new Map()) {
  const out = new Set(guardNpcs ?? []);
  for (const dial of dials?.values() ?? []) {
    for (const info of dial.infos.values()) {
      if (!LOWERS_CRIME.test(String(info.result ?? '').replace(/;[^\n]*/g, ''))) continue;
      if (info.actor) { out.add(info.actor); continue; }
      if (info.cls || info.faction) {
        for (const [id, cls] of npcClass) {
          if ((!info.cls || cls === info.cls) && (!info.faction || npcFaction.get(id) === info.faction)) out.add(id);
        }
        continue;
      }
      for (const other of dial.infos.values()) if (other.actor) out.add(other.actor);
    }
  }
  return out;
}

export function guardRefs(placed, guardNpcs) {
  const out = {};
  for (const [refKey, p] of placed) if (p.cell && guardNpcs?.has(p.id)) (out[p.cell] ??= {})[refKey] = 1;
  return out;
}

/** OT3-945: the spells a script casts AT THE PLAYER -- `Cast "<spell>" player` and `ExplodeSpell
 *  "<spell>"` (the caller is next to the player), as tools/gen-content-table.mjs reads them for the
 *  cure effects. Ids may be quoted (spaces) or bare; lowercased, sorted. */
const CAST_AT_PLAYER = /\bcast\s*,?\s*(?:"([^"]+)"|([\w']+))\s*,?\s*player\b/gi;
const EXPLODE_SPELL = /\bexplodespell\s*,?\s*(?:"([^"]+)"|([\w']+))/gi;
export function scriptCastsAtPlayer(text) {
  const out = new Set();
  for (const re of [CAST_AT_PLAYER, EXPLODE_SPELL]) for (const x of String(text ?? '').matchAll(re)) out.add((x[1] ?? x[2]).toLowerCase());
  return [...out].sort();
}

/** OT3-1063 (finding 108): stages only a sleeper's own dream writes. A stage whose every writer
 *  (OT3-717 `writers`) is a script that reads GetPCSleep -- the Sixth House dreams (Sleepers:
 *  A1_Dreams 1/5/10/15, A1_SleepersAwake 3), Hircine's werewolf dreams (wereDreamScript1-3), the
 *  Dark Brotherhood's sleeper attack (dbAttackScript: TR_DBAttack 10) -- is the sleeper's own
 *  experience: party credit must not hand it to a friend who was awake beside them, or the friend's
 *  own dream (a one-time message) never comes. Returns quest (lowercase) -> sorted stage indices. */
export function sleepStages(writers, scripts, attached = new Map(), placed = new Map(), classes = null) {
  const asleep = new Map();
  // OT3-1063 (pass 106): a writer nothing runs -- no object carries it, no StartScript or startup
  // names it (script-classes `unreferenced`; Tribunal's dbdartScript, a leftover twin of the
  // ambusher's own TR_DBAttack 20 line) -- writes nothing in play, so it does not make a sleeper's
  // stage everyone's. Only with the classes known, and at least one live writer must remain.
  const dead = (id) => {
    const e = classes?.[id];
    return !!e && !(e.attachedTo?.length) && !(e.startedBy?.length) && !(e.classes ?? []).includes('startup');
  };
  const reads = (id) => /\bgetpcsleep\b/i.test(String(scripts.get(id) ?? '').replace(/;[^\n]*/g, ''));
  // OT3-1063 (finding 166): the ambusher's own script. TR_DBAttack 10 is written by
  // db_assassinScript's OnDeath, the local script of the db_assassin* records that only
  // dbattackScript's PlaceAtPC (a GetPCSleep script) ever puts in the world: a local script whose
  // every object is placed in no cell and spawned only by sleep scripts is the sleeper's own too.
  let spawners = null;
  const spawnedBy = () => {
    if (spawners) return spawners;
    spawners = new Map();
    const re = /\bplace(?:atpc|atme|itemcell|item)\s*,?\s*(?:"([^"]+)"|([\w']+))/gi;
    for (const [sid, text] of scripts) {
      for (const x of String(text ?? '').replace(/;[^\n]*/g, '').matchAll(re)) {
        const obj = (x[1] ?? x[2]).toLowerCase();
        (spawners.get(obj) ?? spawners.set(obj, new Set()).get(obj)).add(String(sid).toLowerCase());
      }
    }
    return spawners;
  };
  const inCells = new Set([...placed.values()].map((p) => String(p?.id ?? '').toLowerCase()));
  const sleeps = (id) => {
    if (asleep.has(id)) return asleep.get(id);
    asleep.set(id, false); // a cycle reads as no
    let v = reads(id);
    const objs = attached.get(id) ?? [];
    if (!v && objs.length > 0) {
      v = objs.every((o) => {
        const k = String(o).toLowerCase(), by = spawnedBy().get(k);
        return !inCells.has(k) && !!by && by.size > 0 && [...by].every((s) => s !== id && sleeps(s));
      });
    }
    asleep.set(id, v);
    return v;
  };
  const out = {};
  for (const [k, ws] of Object.entries(writers ?? {})) {
    const at = k.lastIndexOf(':');
    const quest = k.slice(0, at).toLowerCase(), index = Number(k.slice(at + 1));
    if (!quest || !Number.isFinite(index) || !Array.isArray(ws) || ws.length === 0) continue;
    const live = ws.filter((w) => !(typeof w === 'string' && w.startsWith('script:') && dead(w.slice(7).toLowerCase())));
    if (live.length === 0) continue;
    if (!live.every((w) => typeof w === 'string' && w.startsWith('script:') && sleeps(w.slice(7).toLowerCase()))) continue;
    (out[quest] ??= []).push(index);
  }
  for (const list of Object.values(out)) list.sort((a, b) => a - b);
  return out;
}

/** OT3-1063 (finding 110): is a script condition (or one comparison of it) a test that the PLAYER
 *  (the writer) is a vampire or a werewolf, or has been cured of it? `pos` when the comparison holds only
 *  in a body state (PCWerewolf == 1, PCVampire != 0, Player->IsWerewolf == 1, GetSpell "vampire
 *  attributes" == 1, PCWerewolf == -1: the cured state), `neg` when it holds for an ordinary player
 *  (PCVampire == 0, PCWerewolf != 1), else null. A race test (DA_Malacath writes 10 for Orcs and others
 *  alike) is never body state. */
const BODY_VAR = /^(?:player\s*->\s*)?(pcvampire|pcwerewolf|iswerewolf|getspell\s*,?\s*"?(?:vampire|werewolf|lycanthrop)[^"]*"?)$/i;
function bodyPolarity(lhs, op, v) {
  if (!BODY_VAR.test(lhs.trim())) return null;
  const ok = (x) => ({ eq: x === v, ne: x !== v, gt: x > v, ge: x >= v, lt: x < v, le: x <= v })[op];
  return ok(0) ? 'neg' : 'pos';
}
function condPolarity(cond) {
  let pos = false, neg = false;
  const re = /((?:player\s*->\s*)?[a-z_][\w]*(?:\s*,?\s*"[^"]*")?)\s*(==|>=|<=|!=|>|<|=)\s*(-?\d+)/gi;
  for (const m of String(cond).matchAll(re)) {
    const p = bodyPolarity(m[1], OPS[m[2]], Number(m[3]));
    if (p === 'pos') pos = true; else if (p === 'neg') neg = true;
  }
  return pos ? 'pos' : neg ? 'neg' : null;
}

/** OT3-1063 (finding 110): for each `Journal <q> <i>` (or SetJournalIndex) a script writes, is that
 *  write reached only while the player is in a body state? True when an enclosing if-arm tests it
 *  (vampireMolag's `if ( PCVampire != 0 )` around MS_VampireCure 30/50), an earlier arm of the chain
 *  tested the ordinary state (`if ( PCVampire == 0 ) ... else Journal`), or an earlier early return
 *  in an enclosing block left only the body state (Lycanthropycure's `if ( PCWerewolf != 1 ) return
 *  endif`, werechangescript, cattleScript, anoScript). Returns "quest:index" (lowercase quest) ->
 *  [gated, ...] per write site. */
export function bodyGatedWrites(text) {
  const out = new Map();
  const lines = String(text ?? '').split(/\r?\n/).map((l) => stripComment(l).trim()).filter(Boolean);
  // frame: { arm: gated by this arm, prevNeg: an earlier arm tested the ordinary state, after: an
  // early return in this arm left only the body state }
  const stack = [{ arm: false, prevNeg: false, after: false }];
  const gated = () => stack.some((f) => f.arm || f.after);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], low = line.toLowerCase();
    const head = low.match(/^(if|elseif|else|endif)\b/)?.[1];
    if (head === 'if') {
      const p = condPolarity(line.slice(2));
      // `if ( <ordinary state> ) return endif`: the rest of the enclosing arm runs only in the body state.
      if (p === 'neg' && /^return\b/i.test(lines[i + 1] ?? '') && /^endif\b/i.test(lines[i + 2] ?? '')) {
        stack[stack.length - 1].after = true; i += 2; continue;
      }
      stack.push({ arm: p === 'pos', prevNeg: p === 'neg', after: false });
    } else if (head === 'elseif' || head === 'else') {
      const f = stack[stack.length - 1];
      if (stack.length < 2) continue;
      const p = head === 'else' ? null : condPolarity(line.slice(6));
      Object.assign(f, { arm: p === 'pos' || f.prevNeg, prevNeg: f.prevNeg || p === 'neg', after: false });
    } else if (head === 'endif') {
      if (stack.length > 1) stack.pop();
    } else if (/^(begin|end)\b/.test(low)) {
      stack.length = 1; stack[0].after = false;
    } else {
      const m = line.match(/^(?:[^\s>]+\s*->\s*)?(journal|setjournalindex)\s*,?\s*"?([^"\s,]+)"?\s*,?\s*(-?\d+)/i);
      if (!m) continue;
      const k = `${m[2].toLowerCase()}:${Number(m[3])}`;
      const list = out.get(k) ?? [];
      list.push(gated());
      out.set(k, list);
    }
  }
  return out;
}

/** Finding 1271: the story globals a stage RESTS on (phase-quests.json `globals`: { "<index>": { need: { g: n } } }).
 *  Helseth's line for TR_Champion 80 asks for KarrodBeaten > 0; it sets nothing, so a friend credited 80 who had not
 *  seen the end of the duel kept 0, and with KarrodFightStart 3 that bars both doors of the throne room. Named when
 *  every line that writes the stage asks for at least some value above 0 (the least any asks), and only a global no
 *  stage hands on: one that a stage does (ColonySide, HelAss) has its own moment, and may be a choice.
 *  `quests` already holds the `globals` rows (finding 087); `ok` says which globals are a character's story. */
export function stageNeeds(sources, quests, ok) {
  const handed = new Set();
  for (const q of Object.values(quests)) for (const r of Object.values(q.globals ?? {})) for (const g of [...Object.keys(r.set ?? {}), ...Object.keys(r.add ?? {})]) handed.add(g);
  const rows = new Map();
  for (const s of sources) {
    const least = new Map();
    for (const c of s.conds ?? []) {
      const g = c.name?.toLowerCase();
      if (c.type !== '2' || !g || !ok(g) || handed.has(g)) continue;
      const n = c.cmp === '0' || c.cmp === '3' ? c.value : c.cmp === '2' ? c.value + 1 : 0; // = n, >= n, > n
      if (n > 0) least.set(g, Math.max(n, least.get(g) ?? 0));
    }
    for (const x of new Set(s.parsed.stagesSet.map((y) => `${y.quest}:${y.index}`))) (rows.get(x) ?? rows.set(x, []).get(x)).push(least);
  }
  const out = [];
  for (const [key, all] of rows) {
    const at = key.lastIndexOf(':'), quest = key.slice(0, at);
    if (!quests[quest]) continue;
    const need = {};
    for (const g of [...all[0].keys()].sort()) if (all.every((r) => r.has(g))) need[g] = Math.min(...all.map((r) => r.get(g)));
    if (Object.keys(need).length > 0) out.push({ quest, index: key.slice(at + 1), need });
  }
  return out;
}

/** Finding 1601: what a stage takes out of the world with its carrier while a later line of the quest still asks for it
 *  (phase-quests.json `found`: { "<index>": [item] }). Every line that writes MS_WhiteGuar 70 asks for the amulet from the dead
 *  healer's body, leaves it with the player and takes the body away; 80 asks for the amulet. `carried`: actor -> [count, item]. */
export function stageFound(sources, quests, carried) {
  const holds = new Map([...carried].map(([who, es]) => [who.toLowerCase(), new Set(es.map(([, id]) => id.toLowerCase()))]));
  const rows = new Map();
  for (const s of sources) {
    const asks = new Set((s.conds ?? []).filter((c) => c.type === '5' && c.name && ((c.cmp === '2' && c.value >= 0) || ((c.cmp === '0' || c.cmp === '3') && c.value > 0))).map((c) => c.name.toLowerCase()));
    const ops = s.parsed.effects ?? [];
    const gone = new Set(ops.filter((e) => e.op === 'disable' && e.ref).flatMap((e) => [...(holds.get(e.ref.toLowerCase()) ?? [])]));
    const taken = new Set(ops.filter((e) => e.op === 'removeitem' && e.ref === 'player').map((e) => String(e.args?.[0]).toLowerCase()));
    for (const x of new Set(s.parsed.stagesSet.map((y) => `${y.quest}:${y.index}`))) (rows.get(x) ?? rows.set(x, []).get(x)).push({ asks, gone, taken });
  }
  const out = [];
  for (const [key, all] of rows) {
    const at = key.lastIndexOf(':'), quest = key.slice(0, at), index = key.slice(at + 1);
    if (!quests[quest]) continue;
    const later = [...rows].filter(([k]) => k.slice(0, k.lastIndexOf(':')) === quest && Number(k.slice(k.lastIndexOf(':') + 1)) > Number(index)).flatMap(([, r]) => r);
    const items = [...all[0].asks].filter((i) => all.every((r) => r.asks.has(i) && r.gone.has(i) && !r.taken.has(i)) && later.some((r) => r.asks.has(i))).sort();
    if (items.length > 0) out.push({ quest, index, items });
  }
  return out;
}

/** Finding 1620: the stages whose line takes a thing for a reward and stays open to whoever stands there and still has theirs
 *  (phase-quests.json `handIn`: { "<index>": { item: n } }): Trebonius and Tarer's book (MS_Apologies 10). Shut by the line's own
 *  journal condition, by another line of the same speaker that answers from the stage on (whoever has the thing, too), by a
 *  question that is not asked again, or by a speaker who leaves. */
export function stageHandIn(sources, quests) {
  const holds = (c, v) => [v === c.value, v !== c.value, v > c.value, v >= c.value, v < c.value, v <= c.value][Number(c.cmp)] === true;
  const isChoice = (c) => c.type === '1' && c.fn === CHOICE_FN;
  const out = new Map();
  for (const s of sources) {
    const who = s.actor?.toLowerCase();
    if (!who || !s.dial || !s.parsed.itemGives?.length || /^\s*disable\s*(?:;.*)?$/im.test(s.result ?? '')) continue;
    const taken = {};
    for (const e of s.parsed.effects) if (e.op === 'removeitem' && e.ref === 'player' && e.args?.[0]) taken[String(e.args[0]).toLowerCase()] = Number(e.args[1] ?? 1);
    delete taken.gold_001;
    if (Object.keys(taken).length === 0) continue;
    const lines = [...s.dial.infos.values()].filter((l) => l.actor?.toLowerCase() === who);
    // Baladas's `givenReward`: the line asks for its own local and sets it, and the credit hands that on (finding 096).
    if (s.conds.some((c) => c.type === '3' && c.name && new RegExp(`\\bset\\s+"?${c.name}"?\\s+to\\b`, 'i').test(s.result ?? ''))) continue;
    const after = new Map(); // every quest the line moves: a friend is credited with all of it
    for (const j of s.parsed.stagesSet) after.set(j.quest.toLowerCase(), Math.max(j.index, after.get(j.quest.toLowerCase()) ?? 0));
    for (const { quest, index, items } of s.parsed.itemGives) {
      if (items.length === 0 || !quests[quest]?.items?.[index]) continue;
      const own = (l) => (l.conds ?? []).filter((c) => c.type === '4' && after.has(c.name?.toLowerCase()));
      const open = (l) => own(l).every((c) => holds(c, after.get(c.name.toLowerCase())));
      const says = (l) => (l.conds ?? []).every((c) => c.type !== '5' || taken[c.name?.toLowerCase()] === undefined || holds(c, taken[c.name.toLowerCase()]));
      if (!open(s)) continue;
      if (s.conds.some(isChoice) && !lines.some((l) => /\bchoice\b/i.test(l.result ?? '') && open(l) && says(l))) continue;
      if (lines.some((l) => l.id !== s.info.id && !l.conds?.some(isChoice) && own(l).length > 0 && open(l) && says(l) && !/\bchoice\b/i.test(l.result ?? ''))) continue;
      out.set(`${quest}:${index}`, { quest, index: String(index), items: taken });
    }
  }
  return [...out.values()];
}

/** Finding 2685: the money one person gives a player to carry to another (phase-quests.json `carried`: { give: { "<index>": n },
 *  back: { "<index>": [persons] } }). Manwe's guild dues are for Ranis Athrys (MG_PayDues 50, 100). A stage carries money when every
 *  line that writes it gives gold, and somebody else's line takes gold at a later one: whoever sent the player (their line opens the
 *  quest), or for that very sum (the 400 for Cassius's debt, EB_Invisible). `give`: what is taken, never more than was given. `back`:
 *  the stages where it is taken, each with the persons whose death has the line said without it. */
export function carriedGold(sources, quests) {
  const rows = new Map();
  for (const s of sources) {
    const sum = (op) => (s.parsed.effects ?? []).filter((e) => e.op === op && e.ref === 'player' && String(e.args?.[0]).toLowerCase() === 'gold_001')
      .reduce((n, e) => n + (Number(e.args[1] ?? 1) || 0), 0);
    const dead = (s.conds ?? []).filter((c) => c.type === '6' && c.name && ((c.cmp === '2' && c.value >= 0) || ((c.cmp === '0' || c.cmp === '3') && c.value > 0))).map((c) => c.name.toLowerCase());
    const row = { who: s.actor?.toLowerCase(), gives: sum('additem'), takes: sum('removeitem'), dead };
    for (const x of new Set(s.parsed.stagesSet.map((y) => `${y.quest}:${y.index}`))) {
      const at = x.lastIndexOf(':'), quest = x.slice(0, at);
      if (quests[quest]) (rows.get(quest) ?? rows.set(quest, []).get(quest)).push({ ...row, index: Number(x.slice(at + 1)) });
    }
  }
  const out = {};
  for (const [quest, all] of rows) {
    const said = all.filter((r) => r.who), first = Math.min(...said.map((r) => r.index));
    const sent = new Set(said.filter((r) => r.index === first).map((r) => r.who));
    const give = {}, back = {};
    for (const index of [...new Set(all.map((r) => r.index))].sort((a, b) => a - b)) {
      const at = all.filter((r) => r.index === index);
      if (index === first) continue; // given along with the order it is for the way (Caius's 200): the player's own, to pay Zabamund with or not
      if (!at.every((r) => r.who && r.gives > 0 && r.takes === 0)) continue;
      const n = Math.min(...at.map((r) => r.gives)), by = new Set(at.map((r) => r.who));
      const ends = said.filter((r) => r.index > index && r.takes > 0 && !by.has(r.who) && (sent.has(r.who) || r.takes === n));
      if (ends.length === 0) continue;
      give[index] = Math.min(n, Math.max(...ends.map((r) => r.takes)));
      for (const e of ends) back[e.index] = [...new Set(all.filter((r) => r.index === e.index && r.takes === 0).flatMap((r) => r.dead))].sort();
    }
    if (Object.keys(give).length > 0) out[quest] = { give, back };
  }
  return out;
}

/** Finding 1800: the dead a stage rests on while a later line of the quest counts them again (phase-quests.json `fell`:
 *  { "<index>": { actor: n } }). Alof's word that the Orcs are gone (FG_AlofsFarm 50) is said to whoever killed Burub
 *  gra-Bamog, and Eydis pays (100) by the same count. Named when every line that writes the stage asks for them. */
export function stageFell(sources, quests) {
  const rows = new Map();
  for (const s of sources) {
    const least = new Map();
    for (const c of s.conds ?? []) {
      if (c.type !== '6' || !c.name) continue;
      const n = c.cmp === '0' || c.cmp === '3' ? c.value : c.cmp === '2' ? c.value + 1 : 0; // = n, >= n, > n
      if (n > 0) least.set(c.name.toLowerCase(), Math.max(n, least.get(c.name.toLowerCase()) ?? 0));
    }
    for (const x of new Set(s.parsed.stagesSet.map((y) => `${y.quest}:${y.index}`))) (rows.get(x) ?? rows.set(x, []).get(x)).push(least);
  }
  const out = [];
  for (const [key, all] of rows) {
    const at = key.lastIndexOf(':'), quest = key.slice(0, at), index = key.slice(at + 1);
    if (!quests[quest]) continue;
    const later = [...rows].filter(([k]) => k.slice(0, k.lastIndexOf(':')) === quest && Number(k.slice(k.lastIndexOf(':') + 1)) > Number(index)).flatMap(([, r]) => r);
    const fell = {};
    for (const who of [...all[0].keys()].sort()) if (all.every((r) => r.has(who)) && later.some((r) => r.has(who))) fell[who] = Math.min(...all.map((r) => r.get(who)));
    if (Object.keys(fell).length > 0) out.push({ quest, index, fell });
  }
  return out;
}

/** Finding 1272: the SIDE a stage belongs to (phase-quests.json `globals`: { "<index>": { side: { g: [values] } } }). A side
 *  is a global two endings of one quest set differently (093's rule: CO_Choice's ColonySide, 1 for Falco, 2 for Carnius).
 *  A stage is a side's when every line that writes it asks for a value of it, itself or in the question it answers:
 *  Carnius's word on the grove (CO_10 110) is said to his own people only, and Falco's next line wants CO_10 at 100. */
export function stageSides(sources, quests) {
  const sides = new Map();
  for (const q of Object.values(quests)) {
    const seen = new Map();
    for (const i of q.branches ?? []) for (const [g, v] of Object.entries(q.globals?.[i]?.set ?? {})) (seen.get(g) ?? seen.set(g, new Set()).get(g)).add(v);
    for (const [g, vs] of seen) if (vs.size > 1) sides.set(g, new Set([...(sides.get(g) ?? []), ...vs]));
  }
  // A menu met again says nothing new (finding 1854): two menus of Falco's offer answer 6 and both hang on one question.
  const asked = (g, line, dial, been = new Set()) => {
    if (been.has(line)) return [];
    been.add(line);
    const own = (line.conds ?? []).find((c) => c.type === '2' && c.cmp === '0' && c.name?.toLowerCase() === g);
    if (own) return [own.value];
    const from = questionsOf(dial, line).map((q) => asked(g, q, dial, been));
    return from.length > 0 && from.every(Boolean) ? from.flat() : null;
  };
  const rows = new Map();
  for (const s of sources) for (const x of new Set(s.parsed.stagesSet.map((y) => `${y.quest}:${y.index}`))) (rows.get(x) ?? rows.set(x, []).get(x)).push(s);
  const out = [];
  for (const [key, all] of rows) {
    const at = key.lastIndexOf(':'), quest = key.slice(0, at);
    if (!quests[quest]) continue;
    const side = {};
    for (const [g, vs] of sides) {
      const got = all.map((s) => asked(g, s.info ?? s, s.dial));
      if (!got.every(Boolean)) continue;
      const may = [...new Set(got.flat())].sort((a, b) => a - b);
      if (may.length > 0 && ![...vs].every((v) => may.includes(v))) side[g] = may;
    }
    if (Object.keys(side).length > 0) out.push({ quest, index: key.slice(at + 1), side });
  }
  return out;
}

/** OT3-1063 (finding 110): is a dialogue condition (load()'s INFO `conds`) a test that the player is
 *  in a body state: the PCVampire/PCWerewolf globals (type 2) or the PC Vampire function (type 1, 60)?
 *  Function 72 (Werewolf) tests the speaker, not the player. */
function infoCondBody(c) {
  const CMP = ['eq', 'ne', 'gt', 'ge', 'lt', 'le'];
  if (c?.value === null || c?.value === undefined) return null;
  const op = CMP[Number(c.cmp)];
  if (!op) return null;
  if (c.type === '2' && (c.name === 'pcvampire' || c.name === 'pcwerewolf')) return bodyPolarity(c.name, op, c.value);
  if (c.type === '1' && c.fn === '60') return bodyPolarity('pcvampire', op, c.value);
  return null;
}

/** OT3-1063 (finding 110): stages written only while the WRITER is a vampire or a werewolf (or cured
 *  of it). A stage whose every writer (OT3-717 `writers`) reaches every one of its writes of the stage
 *  behind such a gate (bodyGatedWrites for scripts and INFO results; an INFO's own PCVampire /
 *  PCWerewolf filter) is the writer's own transformation or cure: BM_Lycanthropycure 20, MS_VampireCure
 *  30/50, the werewolf dreams (BM_Ceremony2, BM_BearHunt2, BM_FrostGiant2 10/100, BM_WildHunt 25), the
 *  vampire clan feeding stages (VA_VampHunter 60/70/110, VA_VampCountess 70, VA_VampAmulet 50),
 *  BM_SkaalAttack 95/105. Party credit must not hand it to a friend, whose own cure or transformation
 *  then never happens (PCWerewolf / PCVampire are per character and never credited). `infoOf(key)`
 *  returns { result, conds } for an `info:` writer. Returns quest (lowercase) -> sorted stage indices. */
export function bodyStateStages(writers, scripts, infoOf = () => undefined) {
  const cache = new Map();
  const gatedIn = (w, k) => {
    if (!cache.has(w)) {
      if (w.startsWith('script:')) cache.set(w, { writes: bodyGatedWrites(scripts.get(w.slice(7).toLowerCase())), info: false });
      else if (w.startsWith('info:')) {
        const info = infoOf(w);
        cache.set(w, { writes: bodyGatedWrites(info?.result), info: (info?.conds ?? []).some((c) => infoCondBody(c) === 'pos') });
      } else cache.set(w, { writes: new Map(), info: false });
    }
    const c = cache.get(w);
    if (c.info) return true;
    const list = c.writes.get(k);
    return Array.isArray(list) && list.length > 0 && list.every(Boolean);
  };
  const out = {};
  for (const [k, ws] of Object.entries(writers ?? {})) {
    const at = k.lastIndexOf(':');
    const quest = k.slice(0, at).toLowerCase(), index = Number(k.slice(at + 1));
    if (!quest || !Number.isFinite(index) || !Array.isArray(ws) || ws.length === 0) continue;
    if (!ws.every((w) => typeof w === 'string' && gatedIn(w, `${quest}:${index}`))) continue;
    (out[quest] ??= []).push(index);
  }
  for (const list of Object.values(out)) list.sort((a, b) => a - b);
  return out;
}

/** OT3-1063 (finding 111): stages whose every writer also moves the WRITER to another place: a script
 *  or INFO result that runs `Player->PositionCell` / `Player->Position`, or starts (StartScript) a
 *  script that does. Almalexia's "must be stopped" (Journal TR_SothaSil 20 + StartScript
 *  SothaSilTeleport) is the only way into the Clockwork City, and her offer is filtered on
 *  TR_SothaSil == 10: credited 20, a friend standing beside the writer stayed in Mournhold and could
 *  never ask again. A stage like that is the writer's own journey; party credit leaves it to the
 *  friend's own conversation or gate (BM_WildHunt 100's Mortrag gate, the werewolf transformations).
 *  Returns quest (lowercase) -> sorted stage indices. */
const MOVES_PLAYER = /\bplayer\s*->\s*position(?:cell)?\b/i;
const STARTS_SCRIPT = /\bstartscript\s*,?\s*"?([\w']+)"?/gi;
export function teleportStages(writers, scripts, infoOf = () => undefined) {
  const strip = (t) => String(t ?? '').replace(/;[^\n]*/g, '');
  const scriptMoves = new Map();
  const moves = (text, depth = 0) => {
    const t = strip(text);
    if (MOVES_PLAYER.test(t)) return true;
    if (depth > 3) return false;
    for (const m of t.matchAll(STARTS_SCRIPT)) {
      const id = m[1].toLowerCase();
      if (!scriptMoves.has(id)) { scriptMoves.set(id, false); scriptMoves.set(id, moves(scripts.get(id), depth + 1)); }
      if (scriptMoves.get(id)) return true;
    }
    return false;
  };
  const writerMoves = (w) => {
    if (typeof w !== 'string') return false;
    if (w.startsWith('script:')) return moves(scripts.get(w.slice(7).toLowerCase()));
    if (w.startsWith('info:')) return moves(infoOf(w)?.result);
    return false;
  };
  const out = {};
  for (const [k, ws] of Object.entries(writers ?? {})) {
    const at = k.lastIndexOf(':');
    const quest = k.slice(0, at).toLowerCase(), index = Number(k.slice(at + 1));
    if (!quest || !Number.isFinite(index) || !Array.isArray(ws) || ws.length === 0) continue;
    if (!ws.every(writerMoves)) continue;
    (out[quest] ??= []).push(index);
  }
  for (const list of Object.values(out)) list.sort((a, b) => a - b);
  return out;
}

/** Finding 468 (OT3-1063): the stages a character's own clock writes. Every writer is one global
 *  script started with StartScript (attached to nothing), and each of its writes of the stage sits
 *  under a condition on the calendar (day, month, gamehour, dayspassed) or on a local that follows it:
 *  ColonyTimer's Colony_update 20-70, the stronghold builders, MatchMakerTimer's 118. A member whose
 *  own character runs that script gets the stage from their own calendar; a friend's early one also
 *  set their ColonyState past the state their open Factor quest asks for, and closed it for good.
 *  Finding 1290: a started script that counts seconds is a clock too (ColonyReportTimer's CO_9 100, five hours or
 *  ten minutes). And an ENDING an NPC's own script writes at an hour (rolfScript's BM_BearHunt1 105, the Ristaag has
 *  failed: it is morning) is a deadline every engine keeps for its own character: '*'. An hour that only starts
 *  something (the assassins of TR_Assassins 85) is no deadline and is shared as before.
 *  `finishing(quest, index)`: is it an ending. Returns quest (lowercase) -> { index: script id or '*' }. */
export function clockStages(writers, scripts, attached = new Map(), finishing = () => false) {
  const parsed = new Map();
  const clockWrites = (id, onNpc) => {
    if (parsed.has(id)) return parsed.get(id);
    const lines = String(scripts.get(id) ?? '').split(/\r?\n/).map((l) => stripComment(l).trim()).filter(Boolean);
    const words = (t) => t.toLowerCase().replace(/"[^"]*"/g, ' ').match(/[a-z_][\w']*/g) ?? [];
    const clock = new Set(['day', 'month', 'gamehour', 'dayspassed', ...(onNpc ? [] : ['getsecondspassed'])]); // seconds in an NPC's script pace a scene (MS_Performers 150)
    let writes;
    for (let grew = true; grew;) { // a local set from the calendar, or counted up under it, follows the clock
      grew = false;
      writes = new Map();
      const open = [];
      for (const l of lines) {
        const c = /^(if|elseif)\b(.*)$/i.exec(l);
        if (c) {
          const on = words(c[2]).some((w) => clock.has(w));
          if (/^if$/i.test(c[1])) open.push(on); else if (open.length) open[open.length - 1] = on;
          continue;
        }
        if (/^else\b/i.test(l)) continue;
        if (/^endif\b/i.test(l)) { open.pop(); continue; }
        const under = open.some(Boolean);
        const set = /^set\s+"?([\w']+)"?\s+to\b(.*)$/i.exec(l);
        const v = set?.[1].toLowerCase();
        // `set timerday to Day`, or a day counter: `set daysgoneby to daysgoneby + 1` under `timerday != Day`.
        if (set && !clock.has(v) && words(set[2]).some((w) => clock.has(w) || (under && w === v))) { clock.add(v); grew = true; }
        const j = /^(?:journal|setjournalindex)\s*,?\s*"?([\w']+)"?\s*,?\s*(\d+)/i.exec(l);
        if (j) { const k = `${j[1].toLowerCase()}:${Number(j[2])}`; writes.set(k, (writes.get(k) ?? true) && under); }
      }
    }
    parsed.set(id, writes);
    return writes;
  };
  const out = {};
  for (const [k, ws] of Object.entries(writers ?? {})) {
    const at = k.lastIndexOf(':');
    const quest = k.slice(0, at).toLowerCase(), index = Number(k.slice(at + 1));
    if (!quest || !Number.isFinite(index) || !Array.isArray(ws) || ws.length === 0) continue;
    const ids = ws.filter((w) => String(w).startsWith('script:')).map((w) => w.slice(7).toLowerCase());
    const onNpcs = ids.every((id) => (attached.get(id) ?? []).length > 0);
    if (ids.length === 0 || !ids.every((id) => clockWrites(id, onNpcs).get(`${quest}:${index}`) === true)) continue;
    if (onNpcs ? !finishing(quest, index) : ws.length !== 1) continue;
    (out[quest] ??= {})[index] = onNpcs ? '*' : ids[0];
  }
  return out;
}

/** OT3-1063 (finding 501): stages that put the WRITER under a vow anybody can make them break. A greeting
 *  with no speaker filter at all (no actor, class, faction or cell), gated on the quest's own journal and
 *  nothing else, that writes another stage of that quest: every stage its gate holds at is such a one.
 *  Retail has one: TT_SanctusShrine 20, the vow of silence, and the first greeting of anybody before 50
 *  writes 70, the failure. Taking the vow is an answer to the giver's Choice; credited 20, a friend who
 *  had answered "wait" (or had yet to answer) lost the quest with their next word to anyone, the giver
 *  included. `quests`: quest id -> { stages }. Returns quest (lowercase) -> sorted stage indices. */
export function vowStages(dials, quests) {
  const holds = (c, v) => ({ 0: v === c.value, 1: v !== c.value, 2: v > c.value, 3: v >= c.value, 4: v < c.value, 5: v <= c.value })[c.cmp] === true;
  const stagesOf = new Map(Object.entries(quests).map(([id, q]) => [id.toLowerCase(), q.stages ?? []]));
  const out = {};
  for (const dial of dials.values()) {
    if (!/^greeting /i.test(dial.id)) continue;
    for (const i of dial.infos.values()) {
      if (!i.result || i.actor || i.cls || i.faction || i.cell || i.pcFaction || i.conds.length === 0) continue;
      const q = i.conds[0].name;
      if (!q || i.conds.some((c) => c.type !== '4' || c.name !== q || typeof c.value !== 'number')) continue;
      for (const w of parseScript(i.result).stagesSet) {
        if (w.quest !== q) continue;
        const held = (stagesOf.get(q) ?? []).filter((s) => s !== w.index && s > 0 && i.conds.every((c) => holds(c, s)));
        if (held.length) out[q] = [...new Set([...(out[q] ?? []), ...held])].sort((x, y) => x - y);
      }
    }
  }
  return out;
}

/** OT3-945: blessing-refs.json -- cellKey -> refKey -> [spell ids] for every placed object a
 *  player can activate (an interactable kind: no NPC or creature) whose local script casts at the
 *  player: the temple shrines, Imperial altars, Tribunal and daedric shrines, Bloodmoon's standing
 *  stones. The script runs on the activating client's engine and its spell lands there as an
 *  active spell; the server relays that add only when the player activated THIS ref just before
 *  (core/blessings.ts), so a client cannot name a shrine it never used. */
export function blessingRefs(placed, scripts, attached, kinds) {
  const byObj = new Map();
  for (const [sid, objs] of attached) {
    const casts = scriptCastsAtPlayer(scripts.get(sid));
    if (casts.length === 0) continue;
    for (const o of objs) if (kinds.has(o)) byObj.set(o, casts);
  }
  const out = {};
  for (const [refKey, p] of placed) {
    const casts = byObj.get(p.id);
    if (casts && p.cell) (out[p.cell] ??= {})[refKey] = casts;
  }
  return out;
}

/** OT3-1063 (finding 192): the player stats a script RAISES by a fixed amount --
 *  `Player->Mod<Attribute|Skill>, N` with N > 0 -> {"attributes:<id>" | "skills:<id>": max N}. The
 *  Bittercup (bittercup: +20 to the best attribute, -20 to the worst) is the one retail object over
 *  the 15-point stat_raise signal. Set<Stat> (an absolute value) is not a raise by an amount. */
const STAT_ATTRS = ['strength', 'intelligence', 'willpower', 'agility', 'speed', 'endurance', 'personality', 'luck'];
const STAT_SKILLS = ['block', 'armorer', 'mediumarmor', 'heavyarmor', 'bluntweapon', 'longblade', 'axe', 'spear', 'athletics',
  'enchant', 'destruction', 'alteration', 'illusion', 'conjuration', 'mysticism', 'restoration', 'alchemy', 'unarmored',
  'security', 'sneak', 'acrobatics', 'lightarmor', 'shortblade', 'marksman', 'mercantile', 'speechcraft', 'handtohand'];
function raiseKey(stat) {
  if (stat === 'reputation') return 'reputation';
  return STAT_ATTRS.includes(stat) ? `attributes:${stat}` : STAT_SKILLS.includes(stat) ? `skills:${stat}` : undefined;
}
export function scriptStatRaises(text) {
  const out = {};
  if (!text) return out;
  for (const line of text.split(/\r?\n/)) {
    const code = line.replace(/;.*$/, '');
    const m = /\bplayer\s*->\s*mod(\w+)\s*,?\s*(\d+)\b/i.exec(code);
    if (!m) continue;
    const stat = m[1].toLowerCase(), n = Number(m[2]);
    const key = STAT_ATTRS.includes(stat) ? `attributes:${stat}` : STAT_SKILLS.includes(stat) ? `skills:${stat}` : undefined;
    if (key && n > 0) out[key] = Math.max(out[key] ?? 0, n);
  }
  return out;
}

/** finding 192: stat-raise-refs.json -- cellKey -> refKey -> {stat: amount} for every placed object a
 *  player can activate (an interactable kind) whose local script raises a player stat by a fixed
 *  amount (scriptStatRaises). The server accepts one such raise after the player activated THIS ref
 *  (core/statraises.ts), so a client cannot name the Bittercup it never touched. */
export function statRaiseRefs(placed, scripts, attached, kinds) {
  const byObj = new Map();
  for (const [sid, objs] of attached) {
    const r = scriptStatRaises(scripts.get(sid));
    if (Object.keys(r).length === 0) continue;
    for (const o of objs) if (kinds.has(o)) byObj.set(o, r);
  }
  const out = {};
  for (const [refKey, p] of placed) {
    const r = byObj.get(p.id);
    if (r && p.cell) (out[p.cell] ??= {})[refKey] = r;
  }
  return out;
}

/** OT3-1063 (finding 171): a script's MENU-WAIT values -- localName -> the values it holds only
 *  while its own MessageBox waits for an answer: set right after a MessageBox with buttons, and read
 *  back by an `if ( local == value )` block that polls GetButtonPressed (shrineImperial QuestionState
 *  10 and 20, shrineTemple's, an amulet's messageOn 1, WolfDoorScript controlvar 1). Such a value
 *  means nothing without the open box: filed and replayed onto a fresh engine, the script polls an
 *  answer that never comes and ignores every later activation (the shrine "won't interact"). */
export function menuLocals(text) {
  if (!text) return {};
  const lines = text.split(/\r?\n/).map((l) => l.replace(/;.*$/, ''));
  const locals = new Set();
  for (const l of lines) { const m = /^\s*(short|long|float)\s+(\w+)/i.exec(l); if (m) locals.add(m[2].toLowerCase()); }
  const out = visitLocals(lines, locals);
  for (const [n, vs] of Object.entries({ ...waterLocals(lines, locals), ...poseLocals(lines, locals), ...hourLocals(lines, locals) })) for (const v of vs) if (!(out[n] ?? []).includes(v)) (out[n] ??= []).push(v);
  if (!/getbuttonpressed/i.test(text)) return out;
  const waits = (name, v) => {
    const head = new RegExp(`^\\s*(?:else)?if\\s*\\(?\\s*${name}\\s*==\\s*${v}\\s*\\)?\\s*$`, 'i');
    for (let i = 0; i < lines.length; i++) {
      if (!head.test(lines[i])) continue;
      for (let j = i + 1, d = 1; j < lines.length && d > 0; j++) {
        if (/^\s*if\b/i.test(lines[j])) d++;
        else if (/^\s*endif\b/i.test(lines[j])) d--;
        else if (d === 1 && /^\s*(elseif|else)\b/i.test(lines[j])) break;
        if (d > 0 && /getbuttonpressed/i.test(lines[j])) return true;
      }
    }
    return false;
  };
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*messagebox\b(?:[^"]*"[^"]*"){2,}/i.test(lines[i])) continue;
    // finding 173: the "asked" value may be set just BEFORE the box (cavein_script's state 1), so
    // the lines before the MessageBox are read too, never across a block boundary.
    const near = [];
    for (let j = i - 1; j >= i - 3 && j >= 0 && !/^\s*(if|elseif|else|endif)\b/i.test(lines[j]); j--) near.push(j);
    for (let j = i + 1; j <= i + 3 && j < lines.length; j++) near.push(j);
    for (const j of near) {
      const m = /^\s*set\s+(\w+)\s+to\s+(-?\d+)\s*$/i.exec(lines[j]);
      if (!m) continue;
      const n = m[1].toLowerCase(), v = Number(m[2]);
      if (v !== 0 && locals.has(n) && waits(n, v) && !(out[n] ?? []).includes(v)) (out[n] ??= []).push(v);
    }
  }
  return out;
}

/** OT3-1063 (finding 175): a script's PER-VISIT values -- localName -> every non-zero value of a
 *  local that the script's own `if ( CellChanged == 1 )` block sets back to 0 (shrineGnisisSecret's
 *  doOnce, DaedraAzura's talk, lugrubScript's doOnce/timer). The engine re-arms such a local on every
 *  cell entry; filed and replayed AFTER that entry frame, the old value undid the re-arm
 *  (the Gnisis shrine never sank again to show the Mask of Vivec). Same table and treatment as the
 *  menu-wait values: never filed, never replayed. Only whole-number `Set x to N` writes count; a
 *  computed write (a float timer) is listed by its literal resets only. */
function visitLocals(lines, locals) {
  const reset = new Set();
  for (let i = 0; i < lines.length; i++) {
    if (!/^\s*if\s*\(\s*cellchanged\s*==\s*1\s*\)\s*$/i.test(lines[i])) continue;
    for (let j = i + 1, d = 1; j < lines.length && d > 0; j++) {
      if (/^\s*if\b/i.test(lines[j])) d++;
      else if (/^\s*endif\b/i.test(lines[j])) d--;
      else if (d === 1 && /^\s*(elseif|else)\b/i.test(lines[j])) break;
      const m = d === 1 && /^\s*set\s+(\w+)\s+to\s+0\s*$/i.exec(lines[j]);
      if (m && locals.has(m[1].toLowerCase())) reset.add(m[1].toLowerCase());
    }
  }
  const out = {};
  for (const l of lines) {
    const m = /^\s*set\s+(\w+)\s+to\s+(-?\d+)\s*$/i.exec(l);
    if (!m) continue;
    const n = m[1].toLowerCase(), v = Number(m[2]);
    if (v !== 0 && reset.has(n) && !(out[n] ?? []).includes(v)) (out[n] ??= []).push(v);
  }
  return out;
}

/** OT3-1063 (finding 187): a script's POSE values -- localName -> every non-zero literal value of a
 *  local in a script whose only lasting effect is a RELATIVE move or turn (Move, MoveWorld, Rotate,
 *  RotateWorld) of itself or a named ref: Shishi_door (doOnce 2 once the skull has lowered the
 *  platform), MoveTriolith (On 2 once the triolith has sunk), HolamayanCover (open 1 while the
 *  monastery cover stands open). The desktop game keeps the moved pose in its save beside the local;
 *  the browser never loads a save, so after a relog the object stands at its content-file pose while
 *  the filed local says "already moved": the platform is up and the skull is dead, the cover stays
 *  shut through the dawn window and turns the wrong way at its close. Such a local only describes a
 *  pose nobody keeps, so it is never filed or replayed (the menu-wait table): after a relog the
 *  script starts from the pose it actually finds. Scripts with any other lasting effect (items,
 *  journal, globals, enable/disable, an absolute SetPos/SetAngle/SetAtStart that re-derives the
 *  pose, a CellChanged block) are left alone. */
const POSE_MOVES = /^\s*(?:(?:"[^"]+"|\w+)\s*->\s*)?(?:move|moveworld|rotate|rotateworld)\b/i;
const POSE_LASTING = /\b(?:additem|removeitem|journal|setjournalindex|addtopic|enable|disable|placeitem\w*|placeatpc|placeatme|startscript|stopscript|addspell|removespell|lock|unlock|cast|explodespell|setpos|setangle|position\w*|moddisposition|setdisposition|playgroup|loopgroup|setwaterlevel|modwaterlevel|cellchanged|getbuttonpressed|aiwander|aifollow\w*|aiescort\w*|aitravel|startcombat|sethealth|modhealth|setscale|drop|equip|activate)\b/i;
/** Finding 819: Nchuleftingth's crank turns a wall out of the way, and its CellChanged block hides that wall at the next
 *  visit. That is the same pose again, no lasting effect: after a relog or a restart the wall is back, "The crank seems
 *  to be stuck", and the block had run before the saved local came. Without such a block (it only disables what the
 *  script itself moves). */
function withoutHidingWhatItMoved(lines) {
  const moved = new Set(lines.map((l) => /^\s*"?([^"]+?)"?\s*->\s*(?:move|moveworld|rotate|rotateworld)\b/i.exec(l)?.[1].toLowerCase()).filter(Boolean));
  const from = lines.findIndex((l) => /^\s*if\s*\(?\s*cellchanged\s*==\s*1\s*\)?\s*$/i.test(l));
  if (from < 0) return lines;
  let to = from + 1, hides = false;
  for (let d = 1; to < lines.length; to++) {
    if (/^\s*if\b/i.test(lines[to])) d++;
    else if (/^\s*endif\b/i.test(lines[to])) { if (--d === 0) break; }
    else if (moved.has(/^\s*"?([^"]+?)"?\s*->\s*disable\s*$/i.exec(lines[to])?.[1].toLowerCase())) hides = true;
    else if (/\S/.test(lines[to])) return lines;
  }
  return hides ? [...lines.slice(0, from), ...lines.slice(to + 1)] : lines;
}
/** Finding 1452: a lever that moves its room's water. The water starts at the content's level after a login (DECISIONS-V2
 *  OT3-943), so the lever has to start over too: torch_lever's state 1 was kept and the lever of Temple Sewers West was
 *  "stuck" over a dry floor. What it does beside the water (its own angle and group, SetHealth on those who stand there)
 *  is done again by the next pull; a script with any other lasting effect is left alone. */
const WATER_MOVES = /^\s*(?:setwaterlevel|modwaterlevel)\b/i;
const WATER_AGAIN = /\b(?:setwaterlevel|modwaterlevel|setangle|playgroup|sethealth)\b/ig;
function waterLocals(lines, locals) {
  if (!lines.some((l) => WATER_MOVES.test(l))) return {};
  const body = lines.filter((l) => !/^\s*(short|long|float|begin|end)\b/i.test(l));
  return body.some((l) => POSE_LASTING.test(l.replace(WATER_AGAIN, ''))) ? {} : writtenLocals(body, locals);
}
function poseLocals(lines, locals) {
  if (!lines.some((l) => POSE_MOVES.test(l))) return {};
  const body = withoutHidingWhatItMoved(lines.filter((l) => !/^\s*(short|long|float|begin|end)\b/i.test(l)));
  if (body.some((l) => POSE_LASTING.test(l))) return {};
  const out = writtenLocals(body, locals), done = movesAway(lines.join('\n'));
  if (done && out[done.local]) out[done.local] = out[done.local].filter((v) => v !== done.value); // finding 2761: "it is out of the way" is kept
  return out;
}
/** Finding 2761: A SCRIPT THAT MOVES SOMETHING OUT OF THE WAY FOR GOOD and hides it at the next visit: `if ( CellChanged == 1 ) if ( doOnce == 2 )
 *  "wall"->Disable`, a wall it moved itself and never shows again (Nchuleftingth's Test of Pattern, the one script of the three masters).
 *  Returns { local, value, target }, or null. Whose riddle it is: each character's own (DECISIONS-V2 OT3-943), so it runs on their client, and the
 *  server hides the wall for whoever's own local says it is done (ContentTable.movedAway). */
export function movesAway(text) {
  if (!/\bcellchanged\b/i.test(text ?? '')) return null;
  const lines = text.split(/\r?\n/).map((l) => l.replace(/;.*$/, '').trim().toLowerCase()).filter(Boolean);
  const locals = new Set(lines.map((l) => /^(?:short|long|float)\s+(\w+)/.exec(l)?.[1]).filter(Boolean));
  const moved = new Set(lines.map((l) => /^"?([^"]+?)"?\s*->\s*(?:move|moveworld)\b/.exec(l)?.[1]).filter(Boolean));
  const at = lines.findIndex((l) => /^if\s*\(?\s*cellchanged\s*==\s*1\s*\)?$/.test(l));
  const asks = /^if\s*\(?\s*(\w+)\s*==\s*(-?\d+)\s*\)?$/.exec(lines[at + 1] ?? ''), hides = /^"?([^"]+?)"?\s*->\s*disable$/.exec(lines[at + 2] ?? '');
  if (at < 0 || !asks || !hides || lines[at + 3] !== 'endif' || lines[at + 4] !== 'endif') return null;
  if (!locals.has(asks[1]) || Number(asks[2]) === 0 || !moved.has(hides[1]) || lines.some((l) => /(?:^|->\s*)(?:enable|setatstart)$/.test(l))) return null;
  return { local: asks[1], value: Number(asks[2]), target: hides[1] };
}
/** ...and where: cellKey -> the target's refKey -> { at, from }: where it stands and where the thing stands that moves it, [x, y]. */
function movedAwayRefs(placed, attachedTo, target) {
  const by = new Map(), out = {};
  for (const p of placed.values()) if (p.pos && attachedTo.includes(p.id)) by.set(p.cell, p.pos);
  for (const [refKey, p] of placed) {
    const from = p.id === target && p.pos ? by.get(p.cell) : undefined;
    if (from) (out[p.cell] ??= {})[refKey] = { at: p.pos.slice(0, 2).map(Math.round), from: from.slice(0, 2).map(Math.round) };
  }
  return out;
}
/** OT3-3583 (finding 2651): A NUMBER THAT ONLY SAYS WHICH HALF OF THE DAY IT WAS. rolfScript sets rolftime to 1 by night and to 0 by day, and a
 *  1 by day is a morning that has come: BM_BearHunt1 105, the Ristaag is lost. The clock runs on while the player is signed out, so a night
 *  that was kept met a day at the next login and the hunt was lost without a morning. Not kept, the script finds the hour again in its first
 *  frame. Only a local that every one of its writes sets, to a plain number, right under a question about GameHour, both to 0 and to more. */
const BY_THE_HOUR = /^\s*(?:else)?if\s*\(?\s*gamehour\s*(?:[<>]=?|==)\s*[\d.]+\s*\)?\s*$/i;
function hourLocals(lines, locals) {
  const asked = [], wrote = new Map(); // the innermost question around a line; local -> its values, NaN = not by the hour
  for (const l of lines) {
    if (/^\s*if\b/i.test(l)) asked.push(l);
    else if (/^\s*else(?:if)?\b/i.test(l)) asked[asked.length - 1] = l;
    else if (/^\s*endif\b/i.test(l)) asked.pop();
    const m = /^\s*set\s+(\w+)\s+to\s+(.+?)\s*$/i.exec(l), n = m?.[1].toLowerCase();
    if (!m || !locals.has(n)) continue;
    wrote.set(n, [...(wrote.get(n) ?? []), BY_THE_HOUR.test(asked.at(-1) ?? '') ? Number(m[2]) : NaN]);
  }
  const out = {};
  for (const [n, vs] of wrote) if (vs.includes(0) && vs.some((v) => v !== 0) && !vs.some(Number.isNaN)) out[n] = ['*'];
  return out;
}
/** Every non-zero value a script gives its own locals ('*' = a computed one); {} when it writes anything else. */
function writtenLocals(body, locals) {
  const out = {};
  const wild = new Set(); // a local set from an expression (a timer): every value is pose-only
  for (const l of body) {
    const m = /^\s*set\s+(\w+)\s+to\s+(.+?)\s*$/i.exec(l);
    if (!m) continue;
    const n = m[1].toLowerCase();
    if (!locals.has(n)) return {}; // a global or another object's member: a lasting write
    const v = /^\(?\s*(-?\d+)\s*\)?$/.exec(m[2]);
    if (v) { if (Number(v[1]) !== 0 && !(out[n] ?? []).includes(Number(v[1]))) (out[n] ??= []).push(Number(v[1])); }
    else wild.add(n); // proof 13 (s1595): Shishi_door's timer, replayed past 5, ended the next lowering after one frame
  }
  for (const n of wild) out[n] = ['*'];
  return out;
}

/** Finding 2281: A TWO-WAY LEVER KEEPS ITS DOOR'S WAY IN A NUMBER AND SHOWS IT WITH A GROUP. SothaLever1 to 11 play idle2 (it opens) or idle3
 *  (it shuts) on the door and write the door's `state` 1 or 0 beside it. A page that has just loaded shows every door shut; a `state` 1
 *  that came back made the first pull shut the shut door. Such a number is the pose's, not the character's. Only for scripts that do
 *  nothing else: every line is a question, a group, a sound, a write of a plain number; and only for what goes both ways (the oil lever's
 *  1 is for good, and what it opened is held open: finding 1450). Returns own locals and, by record id, those of other objects. */
export function groupToggles(text) {
  const own = {}, others = {};
  if (!text || !/^\s*(?:"[^"]+"\s*->\s*|\w+\s*->\s*)?playgroup\b/im.test(text)) return { own, others };
  const locals = new Set(), wrote = new Map(); // "id|local" -> values
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.replace(/;.*$/, '').trim();
    if (l === '' || /^(?:begin|end|endif|else|return)\b/i.test(l) || /^(?:else)?if\b/i.test(l) || /^(?:"[^"]+"\s*->\s*|\w+\s*->\s*)?(?:playgroup|playsound|playsound3d)\b/i.test(l)) continue;
    const d = /^(?:short|long|float)\s+(\w+)$/i.exec(l);
    if (d) { locals.add(d[1].toLowerCase()); continue; }
    const w = /^set\s+(?:(?:"([^"]+)"|(\w+))\s*\.\s*)?(\w+)\s+to\s+(-?\d+)$/i.exec(l);
    if (!w || (w[1] ?? w[2]) === undefined && !locals.has(w[3].toLowerCase())) return { own: {}, others: {} };
    const k = `${(w[1] ?? w[2] ?? '').toLowerCase()}|${w[3].toLowerCase()}`;
    wrote.set(k, (wrote.get(k) ?? new Set()).add(Number(w[4])));
  }
  for (const [k, vs] of wrote) {
    if (!vs.has(0) || vs.size < 2) continue;
    const [id, name] = k.split('|'), into = id === '' ? own : (others[id] ??= {});
    into[name] = [...vs].filter((v) => v !== 0);
  }
  return { own, others };
}

/** finding 171: menu-locals.json -- cellKey -> refKey -> {local: [menu-wait values]} for every
 *  placed object whose script has them (menuLocals). The server never files or replays them. */
export function menuLocalRefs(placed, scripts, attached) {
  const byObj = new Map();
  for (const [sid, objs] of attached) {
    const m = menuLocals(scripts.get(sid));
    const pose = groupToggles(scripts.get(sid)); // finding 2281
    const add = (o, t) => { if (Object.keys(t).length > 0) byObj.set(o, { ...byObj.get(o), ...t }); };
    for (const o of objs) add(o, { ...pose.own, ...m });
    for (const [o, t] of Object.entries(pose.others)) add(o, t);
  }
  const out = {};
  for (const [refKey, p] of placed) {
    const m = byObj.get(p.id);
    if (m && p.cell) (out[p.cell] ??= {})[refKey] = m;
  }
  return out;
}

/** OT3-951: speaker-refs.json -- cellKey -> refKey -> NPC record id for every placed actor whose
 *  OWN dialogue results (an INFO whose speaker, ONAM, is that record) cast at the player or remove a
 *  spell from them: Divayth Fyr's and the temple healers' cures, as tools/gen-content-table.mjs reads
 *  them into dialogueEffects. The cure check takes a conversation's speaker from this table (the ref
 *  the player really talks to, in its cell), never from the record id the client names. */
const REMOVE_FROM_PLAYER = /\bplayer\s*->\s*removespell\b/i;
export function speakerRefs(placed, dials) {
  const speakers = new Set();
  for (const d of dials.values()) {
    for (const info of d.infos.values()) {
      if (!info.actor || !info.result) continue;
      if (scriptCastsAtPlayer(info.result).length > 0 || REMOVE_FROM_PLAYER.test(info.result)) speakers.add(info.actor);
    }
  }
  const out = {};
  for (const [refKey, p] of placed) if (p.cell && speakers.has(p.id)) (out[p.cell] ??= {})[refKey] = p.id;
  return out;
}

/** OT3-1063 (finding 1431): follow-gifts.json -- the dialogue results that make somebody ELSE than their speaker follow
 *  the player (Relam Arinith's `"Rabinna"->AiFollowCell Player`): `gives` [{speaker, actor, stage?, held?}] and `speakers`
 *  cellKey -> refKey -> record id, where they stand. `stage` is the "quest:index" the result writes, when no other line or
 *  script writes it without giving the actor away: who has it was given them. `held`: the later stages the actor's own lines
 *  write without a new AI order, not an ending: given is still given (Rabinna's "too frightened to speak", 100). */
const JOURNAL_LINE = /^\s*journal\s*,?\s*(?:"([^"]+)"|([\w'.-]+))\s*,?\s*(\d+)/i;
const GIVES_FOLLOW = /^\s*(?:"([^"]+)"|([\w'.-]+))\s*->\s*ai(?:follow|escort)(?:cell)?\s*,?\s*"?player\b/i;
export function followGifts(placed, dials, scripts = new Map()) {
  const lines = (text) => String(text ?? '').split(/\r?\n/).map((l) => l.replace(/;.*$/, ''));
  const stagesIn = (text) => lines(text).flatMap((l) => { const m = JOURNAL_LINE.exec(l); return m ? [`${(m[1] ?? m[2]).toLowerCase()}:${m[3]}`] : []; });
  const infos = [], endings = new Set();
  for (const d of dials.values()) {
    for (const info of d.infos.values()) {
      if (info.finished) endings.add(`${d.id}:${info.index}`);
      if (!info.result) continue;
      const gives = lines(info.result).flatMap((l) => { const m = GIVES_FOLLOW.exec(l); return m ? [(m[1] ?? m[2]).toLowerCase()] : []; })
        .filter((a) => info.actor && a !== info.actor && a !== 'player');
      infos.push({ actor: info.actor, conds: info.conds ?? [], gives, stages: stagesIn(info.result), orders: /\bai(?:wander|travel|follow|escort|activate)/i.test(info.result) });
    }
  }
  const byScript = new Set([...scripts.values()].flatMap((s) => stagesIn(typeof s === 'string' ? s : s?.text)));
  // The same line for when the actor is dead (Baladas has no centurion to lend then): nobody is given, nobody is missing.
  const whenDead = (o, actor) => o.conds.some((c) => c.fn === 'DX' && c.name === actor && (c.cmp === '2' || (c.cmp !== '1' && c.value >= 1)));
  const gives = [], speaking = new Set();
  for (const i of infos) {
    for (const actor of i.gives) {
      speaking.add(i.actor);
      const stage = i.stages.find((s) => !byScript.has(s) && infos.every((o) => !o.stages.includes(s) || o.gives.includes(actor) || whenDead(o, actor)));
      const q = stage?.slice(0, stage.lastIndexOf(':') + 1);
      const held = stage === undefined ? [] : [...new Set(infos.filter((o) => o.actor === actor && !o.orders).flatMap((o) => o.stages)
        .filter((s) => s.startsWith(q) && s !== stage && !endings.has(s) && infos.every((o) => !o.stages.includes(s) || (o.actor === actor && !o.orders))))];
      gives.push({ speaker: i.actor, actor, ...(stage !== undefined ? { stage } : {}), ...(held.length > 0 ? { held } : {}) });
    }
  }
  const speakers = {};
  for (const [refKey, p] of placed) if (p.cell && speaking.has(p.id)) (speakers[p.cell] ??= {})[refKey] = p.id;
  return { gives, speakers };
}

/** OT3-1063 (finding 193): dialogue-sales.json -- item id -> the most gold one dialogue result pays
 *  for it: a result that takes the item from the player (`player->RemoveItem <id>, 1`) and gives gold
 *  (`player->AddItem gold_001, N`). Torasa Aram's Mournhold museum pays up to 30,000 per artifact,
 *  past the 20,000 inventory_gold signal; the server explains that rise by the artifact leaving the
 *  pack (core/dialoguesales.ts). */
export function dialogueSales(dials) {
  const out = {};
  for (const d of dials.values()) {
    for (const info of d.infos.values()) {
      if (!info.result) continue;
      const code = info.result.split(/\r?\n/).map((l) => l.replace(/;.*$/, '')).join('\n');
      const g = /\bplayer\s*->\s*additem\s*,?\s*"?gold_001"?\s*,?\s*(\d+)/i.exec(code);
      if (!g || Number(g[1]) <= 0) continue;
      for (const m of code.matchAll(/\bplayer\s*->\s*removeitem\s*,?\s*(?:"([^"]+)"|([^\s,"]+))\s*,?\s*(\d+)/gi)) {
        const id = (m[1] ?? m[2]).toLowerCase();
        if (id === 'gold_001' || Number(m[3]) <= 0) continue;
        out[id] = Math.max(out[id] ?? 0, Number(g[1]));
      }
    }
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** Finding 1005: whom somebody else's line of a quest asks to be alive: [who, quest], for a friend who has not begun it.
 *  Ten-Tongues speaks of his offers (MS_ScrollSales 10) only while Ahnia lives; dead, a line of his above it answers. Meryn
 *  sends nobody on the stage (MS_Performers 30) once Dravil is dead. Not where
 *  any line goes on with the quest because they are dead ("you have done it already": Lorbumol for Rufinus Alleius). */
export function askedAlive(dials) {
  const holdsAt = (c, n) => typeof c.value !== 'number' || ({ 0: n === c.value, 1: n !== c.value, 2: n > c.value, 3: n >= c.value, 4: n < c.value, 5: n <= c.value })[c.cmp] !== false;
  const isOf = (c, quest) => c.type === '4' && c.name?.toLowerCase() === quest;
  const deadOf = (info, alive) => info.conds.filter((c) => c.type === '6' && c.name && typeof c.value === 'number'
    && (c.cmp === '4' || c.cmp === '5' || (c.cmp === '0' && c.value === 0)) === alive).map((c) => c.name.toLowerCase());
  const begins = new Map(), later = new Map(), goesOn = new Set();
  for (const dial of dials.values()) {
    if (dial.type === 4) continue;
    const above = new Map(); // speaker -> the lines above this one
    for (const info of dial.infos.values()) {
      const by = info.actor?.toLowerCase(), told = by ? above.get(by) ?? above.set(by, []).get(by) : [];
      const sets = info.result ? [...parseScript(info.result).stagesSet, ...choiceAnswerStages(dial, info)] : [];
      for (const { quest } of sets) {
        for (const who of deadOf(info, false)) goesOn.add(`${who}|${quest}`);
        if (!by || info.conds.some((c) => c.type === '1' && c.fn === CHOICE_FN)) continue;
        const from = info.conds.reduce((n, c) => (isOf(c, quest) && typeof c.value === 'number' && ['0', '2', '3'].includes(c.cmp) ? Math.max(n, c.value + (c.cmp === '2' ? 1 : 0)) : n), 0); // the first stage it is said at
        const need = new Set(deadOf(info, true));
        // A line above that only their death lets through, whatever else is so, takes this one's place.
        for (const x of told) if (x.conds.every((c) => c.type === '6' || (isOf(c, quest) && holdsAt(c, from)))) for (const who of deadOf(x, false)) need.add(who);
        for (const who of need) if (who !== by) begins.set(`${who}|${quest}`, [who, quest]);
        // Finding 1007: or one said later in the quest: whoever is on the way there needs them as well.
        if (from > 0) for (const who of deadOf(info, true)) if (who !== by) {
          const to = info.conds.reduce((n, c) => (isOf(c, quest) && typeof c.value === 'number' && ['0', '4', '5'].includes(c.cmp) ? Math.min(n, c.value - (c.cmp === '4' ? 1 : 0)) : n), sets.reduce((n, x) => (x.quest === quest ? Math.max(n, x.index - 1) : n), 0));
          if (to >= from) later.set(`${who}|${quest}|${from}|${to}`, [who, quest, from, to]);
        }
      }
      if (by) told.push(info);
    }
  }
  return [...begins, ...later].filter(([, [who, quest]]) => !goesOn.has(`${who}|${quest}`)).map(([, v]) => v);
}

/** OT3-1063 (finding 1180): story-talk.json -- actor -> [[quest, from, to]]: the stages of `quest` at which that actor
 *  (by name, no line anybody of a class or faction could say) has a line that moves it on, 0 = not begun. A
 *  finished quest is not moved on by a line that does not ask for that very stage (HR_GuardGuarherds 200, "she died", is no
 *  need for Drulene Falen at 100). Read when a friend's quest kills them: whose story is not over with them keeps them. */
export function storyTalk(dials, quests, scripts = new Map(), attached = new Map()) {
  const out = {}, escorts = {};
  for (const dial of dials.values()) {
    if (dial.type === 4) continue;
    for (const info of dial.infos.values()) {
      if (!info.actor || !info.result) continue;
      for (const st of [...parseScript(info.result).stagesSet, ...choiceAnswerStages(dial, info)]) {
        let lo = 0, hi = st.index - 1, asked = false;
        for (const c of info.conds) {
          if (c.type !== '4' || c.name?.toLowerCase() !== st.quest || typeof c.value !== 'number') continue;
          if (c.cmp === '0') { lo = Math.max(lo, c.value); hi = Math.min(hi, c.value); }
          else if (c.cmp === '2') lo = Math.max(lo, c.value + 1);
          else if (c.cmp === '3') lo = Math.max(lo, c.value);
          else if (c.cmp === '4') hi = Math.min(hi, c.value - 1);
          else if (c.cmp === '5') hi = Math.min(hi, c.value);
          if (['0', '2', '3'].includes(c.cmp) && lo > 0) asked = true;
        }
        const rows = (out[info.actor.toLowerCase()] ??= []);
        for (const end of (quests[st.quest]?.branches ?? []).filter((b) => b >= lo && b <= hi && !(asked && b === lo)).sort((a, b) => a - b)) {
          if (end > lo) rows.push([st.quest, lo, end - 1]);
          lo = end + 1;
        }
        if (lo <= hi) rows.push([st.quest, lo, hi]);
      }
    }
  }
  // Finding 1009: whoever has a line in a quest and whose own script moves it on later, while they live: somebody escorted (Vedelea
  // Othril arrives: HH_Odirniran 70). From the stage the script asks for on; one that asks for none says nothing of the way there.
  for (const [id, text] of scripts) for (const who of attached.get(id) ?? []) {
    const lines = out[who];
    if (!lines) continue;
    for (const k of killStages(text, who, false, true)) if (k.from > 0 && k.index > k.from && lines.some((l) => l[0] === k.quest)) (escorts[who] ??= []).push([k.quest, k.from, k.index - 1]);
  }
  for (const [who, rows] of Object.entries(escorts)) out[who].push(...rows);
  for (const [who, quest, from = 0, to = 0] of askedAlive(dials)) (out[who] ??= []).push([quest, from, to]);
  for (const [actor, rows] of Object.entries(out)) {
    const uniq = [...new Map(rows.map((r) => [r.join('|'), r])).values()]
      .filter((r, _i, all) => !all.some((o) => o !== r && o[0] === r[0] && o[1] <= r[1] && o[2] >= r[2]))
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1] || a[2] - b[2]));
    if (uniq.length) out[actor] = uniq; else delete out[actor];
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** Finding 2743: story-mouths.json -- actor -> who switches themselves off once that one is dead in the character's own count (deathGatedSelfDisable)
 *  and has a line that moves a quest on: the mouths of the Telvanni councilors. Whoever keeps their errand must keep the councilor. */
export function storyMouths(scripts, attached, talk) {
  const out = {};
  for (const [id, text] of scripts) for (const dead of deathGatedSelfDisable(text) ?? []) for (const who of attached.get(id) ?? []) {
    const mouth = String(who).toLowerCase();
    if (talk[mouth]?.length && mouth !== dead && !(out[dead] ??= []).includes(mouth)) out[dead].push(mouth);
  }
  return Object.fromEntries(Object.entries(out).filter(([, l]) => l.length > 0).map(([d, l]) => [d, l.sort()]).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** Finding 2552: story-parts.json -- actor -> [[quest, from, to]]: who has something to do in a quest at these stages that writes no stage of it by
 *  itself, so that neither story-talk.json nor story-kills.json names them: a line that takes the arms, gives a thing or walks with the player (the
 *  Nords of CO_13a 20, Malexa), a death that somebody's own script counts for their lines (Ignatius's robots), one that its own script counts in a
 *  global until enough have fallen (the trackers of BM_BearHunt2), and one that its own script sees by its health (Tirvel Balen, CO_9a 40).
 *  Read by [rules] partyTarget = "story". A row of the first kind, which they can only do alive, ends in a 1: it also keeps them for a friend (finding 2551). */
const PART_ACTS = /\bplayer"?\s*->\s*"?(?:additem|removeitem)\b|^\s*set\s|\bstartscript\b|\b(?:aifollow|aifollowcell|aiescort|aiescortcell)\b/im;
export function storyParts(dials, scripts, attached, storyKills = {}, talk = {}) {
  const out = {};
  const add = (who, quest, lo, hi, ...alive) => {
    const from = Math.max(1, lo);
    if (!Number.isFinite(hi) || from > hi || (talk[who] ?? []).some(([q, a, b]) => q === quest && a <= from && b >= hi)) return;
    const rows = (out[who] ??= []);
    if (!rows.some(([q, a, b, l]) => q === quest && l === alive[0] && a <= from && b >= hi)) out[who] = [...rows.filter(([q, a, b, l]) => !(q === quest && l === alive[0] && a >= from && b <= hi)), [quest, from, hi, ...alive]];
  };
  const rangeOf = (info, quest) => info.conds.filter((c) => c.type === '4' && c.name?.toLowerCase() === quest && typeof c.value === 'number').reduce(([lo, hi], { cmp, value: v }) => [
    Math.max(lo, cmp === '0' || cmp === '3' ? v : cmp === '2' ? v + 1 : 0), Math.min(hi, cmp === '0' || cmp === '5' ? v : cmp === '4' ? v - 1 : Infinity)], [0, Infinity]);
  const infos = [...dials.values()].filter((d) => d.type !== 4).flatMap((d) => [...d.infos.values()]).filter((i) => i.actor && i.result);
  for (const info of infos) {
    if (!PART_ACTS.test(info.result.split(/\r?\n/).map((l) => stripComment(l)).join('\n'))) continue;
    for (const quest of new Set(info.conds.filter((c) => c.type === '4' && c.name).map((c) => c.name.toLowerCase()))) {
      const [lo, hi] = rangeOf(info, quest);
      if (lo > 0) add(info.actor.toLowerCase(), quest, lo, hi, 1);
    }
  }
  const counters = []; // [the quest, the stage, the global a script asks for it]
  const counted = []; // [who, the global their death counts, the first stage their script asks for, by quest]
  for (const [id, text] of scripts) {
    const on = (attached.get(id) ?? []).map((a) => String(a).toLowerCase());
    if (on.length > 0 && /getdeadcount/i.test(text)) for (const { actor, local } of deadCountLocals(text)) {
      if (storyKills[actor]?.length) continue;
      for (const i of infos) {
        if (!on.includes(i.actor.toLowerCase()) || !i.conds.some((c) => c.type === '3' && c.name?.toLowerCase() === local)) continue;
        for (const st of parseScript(i.result).stagesSet) { const [lo, hi] = rangeOf(i, st.quest); add(actor, st.quest, lo, Math.min(hi, st.index - 1)); }
      }
    }
    const stack = []; // the test each open branch stands under
    const firsts = {}; // quest -> the first stage this script asks for
    for (const raw of text.split(/\r?\n/)) {
      const line = stripComment(raw).trim().toLowerCase();
      for (const m of line.matchAll(/getjournalindex\s*,?\s*"?(\w+)"?\s*\)?\s*(==|>=|=)\s*(\d+)/g)) if (Number(m[3]) > 0) firsts[m[1]] = Math.min(firsts[m[1]] ?? Infinity, Number(m[3]));
      const head = line.match(/^(if|elseif|else|endif)\b/)?.[1];
      if (head === 'if') { stack.push(line); continue; }
      if (head === 'elseif') { stack[Math.max(0, stack.length - 1)] = line; continue; }
      if (head === 'else') { stack[Math.max(0, stack.length - 1)] = ''; continue; }
      if (head === 'endif') { stack.pop(); continue; }
      const tally = line.match(/^set\s+"?(\w+)"?\s+to\s+\(?\s*"?(\w+)"?\s*\+\s*1\b/);
      if (tally && tally[1] === tally[2] && stack.some((x) => /\bondeath\b/.test(x))) for (const who of on) counted.push([who, tally[1], firsts]);
      const j = line.match(/^(?:setjournalindex|journal)\s*,?\s*"?(\w+)"?\s*,?\s*(\d+)/);
      if (!j) continue;
      for (const x of stack) for (const m of x.matchAll(/\(?\s*"?(\w+)"?\s*(?:>=|>|==|=)\s*[1-9]\d*/g)) counters.push([j[1], Number(j[2]), m[1]]);
      if (stack.some((x) => /^(?:else)?if\s*\(?\s*gethealth\s*(?:<=?\s*0|<\s*1|==?\s*0)/.test(x))) for (const who of on) add(who, j[1], firsts[j[1]] ?? 1, Number(j[2]) - 1);
    }
  }
  for (const [who, global, firsts] of counted) for (const [quest, index, g] of counters) if (g === global) add(who, quest, firsts[quest] ?? 1, index - 1);
  for (const rows of Object.values(out)) rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1] || a[2] - b[2]));
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

/** OT3-974: ref-souls.json -- cellKey -> refKey -> {id, soul} for every placed object the content
 *  files fill with a soul (a CELL ref's XSOL: thirty filled gems in the retail data, eight on the
 *  Balmora Mages Guild's shelves). The server hands that soul to the character who picks the gem
 *  up (core/pickedsouls.ts), as it does for a gem a player dropped: the client's own word on a soul
 *  is never taken, so without this the honest pickup reached the record as an empty gem. */
export function refSouls(placed) {
  const out = {};
  for (const [refKey, p] of placed) if (p.cell && p.soul) (out[p.cell] ??= {})[refKey] = { id: p.id, soul: p.soul };
  return out;
}

/** Finding 2511: dear-refs.json -- cellKey -> refKey -> {id, n} for every loose thing the content files place that is worth more
 *  than DEAR (all that lie there together). The server gives a placed thing to each character once, but knew the record only of what
 *  a quest touches (phase-refs.json); for the rest it had the page's word, and that explains a gain up to DEAR only
 *  (core/economy.ts PICKUP_WORTH, the same number). */
export const DEAR = 500;
export function dearRefs(placed, values) {
  const out = {};
  for (const [refKey, p] of placed) {
    const n = Math.max(1, Math.abs(p.count ?? 1));
    if (p.cell && (values.get(p.id) ?? 0) * n > DEAR) (out[p.cell] ??= {})[refKey] = { id: p.id, n };
  }
  return out;
}

/** Findings 2411, 2412: the loose things whose script hands a click on (Activate: the thing goes into the pack) at one time and
 *  not at another. `from`: only once this quest stands at this stage; the first take writes the third number.
 *  `asks`: a question comes first, and one of its answers, which writes this stage, leaves nothing to take.
 *  keptclicks2411.test.ts plays every loose thing of the game with an OnActivate and finds no other. */
export const CLICK_RULES = {
  dwemer_box: { from: ['a1_2_antabolisinformant', 1, 7] }, // the Dwemer puzzle box, before Caius has sent anybody for it
  bittercup: { asks: ['tg_bitterbribe', 25] }, // drink from it, or pick it up
};
/** Record types that lie about and go into the pack by a click (a book opens instead, and says by itself when it was taken). */
export const LOOSE_KINDS = new Set(['MISC', 'WEAP', 'ARMO', 'CLOT', 'ALCH', 'INGR', 'APPA', 'LOCK', 'PROB', 'REPA', 'LIGH']);
/** kept-clicks.json -- cellKey -> refKey -> {id, from?, asks?} of every placed loose thing that a click does not always pick
 *  up. Neither from nor asks: never (the ash mask of Gnisis). The server writes down no take that cannot have happened. */
export function keptClicks(placed, kinds, scripts, attached) {
  const of = new Map(); // object id -> its rule
  for (const [sid, text] of scripts) {
    const lines = String(text ?? '').split(/\r?\n/).map((l) => stripComment(l).trim());
    if (!lines.some((l) => /^(?:else)?if\b.*\bonactivate\b/i.test(l))) continue;
    const never = !lines.some((l) => /^(?:(?:"[^"]+"|[^\s"]+?)\s*->\s*)?activate\b/i.test(l));
    const rule = never ? {} : CLICK_RULES[sid.toLowerCase()];
    if (rule) for (const id of attached.get(sid) ?? []) if (LOOSE_KINDS.has(kinds.get(String(id).toLowerCase()))) of.set(String(id).toLowerCase(), rule);
  }
  const out = {};
  for (const [refKey, p] of placed) {
    const id = String(p.id).toLowerCase(), rule = p.cell ? of.get(id) : undefined;
    if (rule) (out[p.cell] ??= {})[refKey] = { id, ...rule };
  }
  return out;
}

/** OT3-179: stash-chests.json -- cellKey -> refKey -> record id of every rented room's stash (and,
 *  OT3-716, {id, faction, rank} of every guild member stash, guildStashes below): for
 *  each bed a `rent_*` global lets the player use (the ACTI ref's BNAM, set when the publican rents
 *  the room), the nearest container in the same cell within STASH_REACH units of the bed whose
 *  record holds no items, does not refill (Organic/Respawns) and is not locked or keyed. Every
 *  vanilla inn put an empty chest by the rented bed; a room without one (or with only a full or
 *  locked one) gets no stash. docs/DECISIONS-V2.md OT3-179 lists the result. */
export const STASH_REACH = 300;
export function stashChests(placed, kinds, organic, emptyConts) {
  const out = {};
  const refs = [...placed].filter(([, p]) => p.cell && p.pos);
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  for (const [, bed] of refs) {
    if (kinds.get(bed.id) !== 'ACTI' || !bed.glob?.startsWith('rent_')) continue;
    let best = null;
    for (const [refKey, p] of refs) {
      if (p.cell !== bed.cell || kinds.get(p.id) !== 'CONT' || !emptyConts.has(p.id) || organic.has(p.id) || contentLocked(p)) continue;
      const d = dist(p.pos, bed.pos);
      if (d <= STASH_REACH && (!best || d < best.d)) best = { refKey, id: p.id, d };
    }
    if (best) (out[bed.cell] ??= {})[best.refKey] = best.id;
  }
  return out;
}

/** OT3-716: the GUILD MEMBER STASHES -- cellKey -> refKey -> {id, faction, rank}: every container
 *  in an interior cell that the content files give to a faction (the ref's owner faction, CNAM,
 *  and the rank a member needs, INDX), whose record holds no items, does not refill, is not
 *  locked or keyed, and whose id no script names (a script acting on it by id would act on one
 *  character's copy). Vanilla lets a member at that rank use such a container freely: it is the
 *  guild's own storage for its members (the Ald-ruhn Fighters' barracks chests, the Balmora Mages'
 *  and Morag Tong's desks, the Caldera Mages' sacks, Fort Darius's chests, the Great House
 *  strongholds' closets and drawers). A hall with none (the Temple, the Imperial Cult, the
 *  Thieves Guild, most Fighters and Mages halls) gets none. docs/DECISIONS-V2.md OT3-716. */
export function guildStashes(placed, kinds, organic, emptyConts, interiors, scripts) {
  const cand = new Map();
  for (const [refKey, p] of placed) {
    if (!p.faction || !p.cell || !interiors.has(p.cell) || kinds.get(p.id) !== 'CONT') continue;
    if (!emptyConts.has(p.id) || organic.has(p.id) || contentLocked(p)) continue;
    cand.set(refKey, p);
  }
  const ids = new Set([...cand.values()].map((p) => p.id));
  const named = new Set();
  const word = (c) => c !== undefined && /[a-z0-9_]/.test(c);
  for (const text of scripts.values()) {
    const low = text.toLowerCase();
    for (const id of ids) {
      if (named.has(id)) continue;
      for (let i = low.indexOf(id); i >= 0; i = low.indexOf(id, i + 1)) {
        if (!word(low[i - 1]) && !word(low[i + id.length])) { named.add(id); break; }
      }
    }
  }
  const out = {};
  for (const [refKey, p] of cand) {
    if (named.has(p.id)) continue;
    (out[p.cell] ??= {})[refKey] = { id: p.id, faction: p.faction, rank: Math.max(0, p.rank ?? 0) };
  }
  return out;
}

/** OT3-272: is a placed ref locked in the content files (ESM::CellRef::mIsLocked on load)? */
const contentLocked = (p) => (p.lock ?? 0) > 0 || p.key !== undefined;

/** OT3-272: phase-locks.json -- cellKey -> refKey -> {level, key?, trap?} for every
 *  phase-relevant ref (phase-refs.json) that is locked in the content files. */
export function phaseLocks(placed, refs) {
  const out = {};
  for (const [cell, rows] of Object.entries(refs)) {
    for (const refKey of Object.keys(rows).sort()) {
      const p = placed.get(refKey);
      if (!p || !contentLocked(p)) continue;
      (out[cell] ??= {})[refKey] = { level: Math.max(0, p.lock ?? 0), ...(p.key ? { key: p.key } : {}), ...(p.trap ? { trap: p.trap } : {}) };
    }
  }
  return out;
}

/*
 * OT3-279: where the engine runs each script (mwmp/puppets.hpp ScriptClass). Exactly one of:
 *
 *   both    the script is never attached to an object, never a startup script and never the
 *           target of a StartScript we can see (why: unreferenced). Only the console, Lua or a
 *           StartScript we failed to resolve can run it, so we cannot tell whose it is: run it
 *           everywhere, as today. Checked first: a client read in a script nobody runs is moot.
 *   client  it reads the player (why: reads-player -- `player->`, a bare or quoted `player`
 *           argument, the PC.. / GetPC.. / OnPC.. functions, the journal and topics, message boxes with
 *           buttons and GetButtonPressed, ForceGreeting, PlaceAtPC ...), or reads/writes a story
 *           global (why: story-global -- any GLOB that is not a time or world global, see
 *           TIME_GLOBALS / WORLD_GLOBALS; a declared local of the same name shadows it), or it is
 *           started by a dialogue result, directly or through a StartScript chain from one (why:
 *           dialogue-started), or it watches the cell's water (why: own-water, finding 700: a crank's
 *           water is the character's own). These evaluate against one character's quest state, which only that
 *           character's client has; the peer has a dummy player and no story globals.
 *   both    (OT3-307, why: ambient) a world-only script whose only effects are sounds or
 *           animation groups on its own object (isAmbient): the 30-odd sound_* loops, a waving
 *           banner. Run on the peer only, nobody would hear or see them; every engine runs its
 *           own copy instead, and nothing travels.
 *   both    (finding 1573, why: own-spells) an actor that only gives itself its diseases: its body infects on the page.
 *   both    (finding 701, why: hazard) the same, plus HurtStandingActor / HurtCollidingActor: each
 *           client hurts its own player where its screen shows them in the lava or under the crusher,
 *           the peer hurts every other body (openmw/mwmp/hazard.hpp).
 *   world   everything else that runs (why: world-only, plus on-activate / on-death when used).
 *           OnActivate alone is NOT a player read: activation is forwarded to the peer, which
 *           runs the object's script for whoever activated. Writes to references (Enable,
 *           Disable, Lock, Ai*, StartCombat ...) are world effects and stay on the peer.
 *
 * The hand-kept overrides file (script-class-overrides.json) is applied last (why: override).
 * Each class entry gets `run`, `why` and `analysis` (analyzeScript's lists). Returns the counts
 * per class and per reason for the report.
 */
/** Finding 116 (OT3-1579): a member-gated self-toggle whose every gate local is written only by
 *  the character (a dialogue result, or a script that reads the player, reads or writes a story
 *  global, or is started from dialogue) reads the player (`member-gate`): client class, and its
 *  object a phase ref (refEffects). Writers: `Set <object>.<gate> to` anywhere, and a bare
 *  `Set <gate> to` in a dialogue result the object itself speaks, or that names no speaker. */
function memberGates(db, classes, analysis, names, fromDialogue) {
  const results = [];
  for (const dial of db.dials.values()) for (const info of dial.infos.values()) if (info.result) results.push({ text: info.result, actor: info.actor?.toLowerCase() });
  const mine = (id) => { const a = analysis.get(id); return fromDialogue.has(id) || (a && (a.readsPlayer.length > 0 || [...a.globalsRead, ...a.globalsWritten].some(isStoryGlobal))); };
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const [id, text] of db.scripts) {
    const objs = classes[id]?.attachedTo ?? [];
    const a = analysis.get(id);
    if (!objs.length || !a || a.readsPlayer.length) continue;
    const gates = memberGatedSelfToggle(text);
    if (!gates) continue;
    let ok = true;
    for (const gate of gates) {
      // Finding 117: "<object>.<local>" is another object's local; its own scripts' bare Sets write it too.
      const dot = gate.lastIndexOf('.');
      const cross = dot > 0 && !objs.includes(gate.slice(0, dot));
      const on = cross ? [gate.slice(0, dot)] : objs;
      const g = dot > 0 ? gate.slice(dot + 1) : gate;
      const re = new RegExp(`(^|\\n)\\s*set\\s+(${on.map((o) => `"${esc(o)}"|${/\s/.test(o) ? '(?!)' : esc(o)}`).join('|')})\\.${esc(g)}\\s+to\\b`, 'i');
      const bare = new RegExp(`(^|\\n)\\s*set\\s+${esc(g)}\\s+to\\b`, 'i');
      let writers = 0;
      for (const [sid, st] of db.scripts) {
        if (sid === id) continue;
        const ownBare = cross && (classes[sid]?.attachedTo ?? []).some((o) => on.includes(o)) && bare.test(st);
        if (!re.test(st) && !ownBare) continue;
        writers++;
        if (!mine(sid)) ok = false;
      }
      // Finding 726: a line anybody may speak ("get me out": Set prisonerFreed to 1) sets the speaker's own local.
      for (const r of results) if (re.test(r.text) || ((r.actor ? on.includes(r.actor) : !cross) && bare.test(r.text))) writers++;
      if (!writers) ok = false;
    }
    if (ok) a.readsPlayer = [...new Set([...a.readsPlayer, 'member-gate'])].sort();
  }
  // Finding 641: a script that already runs on the character's client and hides or shows its own object
  // behind an own local that a dialogue result sets (slaveScript: "go free" sets slaveStatus 3, the slave
  // Disables on the next cell change). The local is the character's (OT3-113), so the toggle is too: the
  // object is a phase ref (refEffects). The class does not change.
  for (const [id, text] of db.scripts) {
    const objs = classes[id]?.attachedTo ?? [];
    const a = analysis.get(id);
    if (!objs.length || !a?.readsPlayer.length) continue;
    const gates = selfToggleGates(text);
    if (gates.some((g) => { const re = new RegExp(`(^|\\n)\\s*set\\s+${esc(g)}\\s+to\\b`, 'i'); return results.some((r) => (r.actor === undefined || r.actor === '' || objs.includes(r.actor)) && re.test(r.text)); })) {
      a.readsPlayer = [...new Set([...a.readsPlayer, 'talk-gate'])].sort();
    }
  }
  // Finding 643: AN AMBUSH. A script that Enables an actor which then fights the player (it orders the
  // StartCombat Player itself, or the actor's own script does): Hunger on Audenian Valius's client list,
  // the two skeletons of the Sandas tomb chest. It runs on the client of the one who sprang it, and the
  // server took its Enable for a stale copy of the peer's (worldstate.ts enabled): nothing rose. The actor
  // is that character's (a phase ref, refEffects), so the peer stands up their own.
  const fightsPlayer = (id) => /(^|\n)\s*(?:(?:"[^"\n]+"|[a-z_][\w']*)\s*->\s*)?startcombat\s*,?\s*"?player\b/i.test(db.scripts.get(id) ?? '');
  const scriptsOf = new Map();
  for (const [id, e] of Object.entries(classes)) for (const o of e.attachedTo ?? []) (scriptsOf.get(o) ?? scriptsOf.set(o, []).get(o)).push(id);
  for (const [id, text] of db.scripts) {
    const a = analysis.get(id);
    if (!(classes[id]?.attachedTo ?? []).length || !a) continue;
    const shown = [...text.matchAll(/(?:^|\n)[ \t]*(?:"([^"\n]+)"|([a-z_][\w']*))[ \t]*->[ \t]*enable\b/gi)].map((m) => (m[1] ?? m[2]).toLowerCase())
      .filter((o) => db.actorIds?.has(o));
    if (shown.some((o) => fightsPlayer(id) || (scriptsOf.get(o) ?? []).some(fightsPlayer))) a.readsPlayer = [...new Set([...a.readsPlayer, 'ambush'])].sort();
  }
  // OT3-1052: A WAY ONE CHARACTER OPENS. puzzlecanal (Vivec, Puzzle Canal, Center) hides two bridges, shows
  // them when its player drowns, takes the glow and the force field away and then its own object, for good. It
  // runs on the character's client and its local is kept for them, but the sim peer holds the room, so the
  // server refused each toggle (worldstate.ts enabled): after the next login the force field stood again and
  // the script, long done, never took it away. What such a script toggles is that character's (phase refs).
  for (const [id, text] of db.scripts) {
    const a = analysis.get(id);
    if (!(classes[id]?.attachedTo ?? []).length || !a?.readsPlayer.length) continue;
    if (opensWayOnce(text).some((o) => !db.actorIds?.has(o))) {
      a.readsPlayer = [...new Set([...a.readsPlayer, 'own-way'])].sort();
      const way = wayOpened(text); // finding 886
      if (way) a.wayOpened = way;
    }
  }
  // Finding 162 (OT3-1636): a self-toggle mirroring refs that a client-class script toggles.
  const clientToggled = (obj) => Object.entries(classes).some(([sid, e]) => (e.attachedTo ?? []).includes(obj)
    && mine(sid) && (analysis.get(sid)?.refWrites ?? []).some((w) => w === 'enable' || w === 'disable'));
  for (const [id, text] of db.scripts) {
    const a = analysis.get(id);
    if (!(classes[id]?.attachedTo ?? []).length || !a || a.readsPlayer.length) continue;
    const mirrored = mirrorGatedSelfToggle(text);
    if (mirrored && mirrored.every(clientToggled)) a.readsPlayer = [...new Set([...a.readsPlayer, 'mirror-gate'])].sort();
  }
  // Finding 164 (OT3-1638): a kill tally of actors that a character's own script toggles or starts.
  const handled = (obj) => clientToggled(obj) || [...db.scripts].some(([sid, st]) => mine(sid)
    && new RegExp(`(^|\\n)\\s*(?:"${esc(obj)}"|${/\s/.test(obj) ? '(?!)' : esc(obj)})\\s*->\\s*(enable|disable|startcombat)\\b`, 'i').test(st));
  for (const [id, text] of db.scripts) {
    const a = analysis.get(id);
    if (!(classes[id]?.attachedTo ?? []).length || !a || a.readsPlayer.length) continue;
    const counted = deadCountTally(text);
    if (counted && counted.every(handled)) a.readsPlayer = [...new Set([...a.readsPlayer, 'dead-tally'])].sort();
  }
  // Finding 2625 (OT3-3551): a door or the like (no actor) that opens to whoever has made a kill.
  for (const [id, text] of db.scripts) {
    const a = analysis.get(id);
    if (!(classes[id]?.attachedTo ?? []).length || !a || a.readsPlayer.length || db.actorAttached.has(id)) continue;
    if (deadCountGate(text)) a.readsPlayer = [...new Set([...a.readsPlayer, 'dead-gate'])].sort();
  }
  // Finding 165 (OT3-1639): a watch of a follower that dialogue or the character's own script orders to follow the player.
  const followOrder = (obj) => new RegExp(`(^|\\n)\\s*(?:"${esc(obj)}"|${/\s/.test(obj) ? '(?!)' : esc(obj)})\\s*->\\s*ai(?:follow|escort)(?:cell)?\\b[^\\n]*\\bplayer\\b`, 'i');
  // Finding 495: ...or that they PositionCell (gadaynScript: the suitor a dialogue-started script stands in the shop).
  const placeOrder = (obj) => new RegExp(`(^|\\n)\\s*(?:"${esc(obj)}"|${/\s/.test(obj) ? '(?!)' : esc(obj)})\\s*->\\s*position(?:cell)?\\b`, 'i');
  const ordered = (obj) => [followOrder(obj), placeOrder(obj)].some((re) => results.some((r) => re.test(r.text))
    || [...db.scripts].some(([sid, st]) => mine(sid) && re.test(st)));
  for (const [id, text] of db.scripts) {
    const a = analysis.get(id);
    if (!(classes[id]?.attachedTo ?? []).length || !a || a.readsPlayer.length) continue;
    const watched = followWatch(text);
    if (watched && watched.every(ordered)) a.readsPlayer = [...new Set([...a.readsPlayer, 'follow-watch'])].sort();
  }
}

function classifyScripts(db, classes, overrides, analysis) {
  const names = new Set(db.globals.keys());
  // Dialogue closure: scripts an INFO result starts, and what those start, transitively.
  const fromDialogue = new Set();
  const queue = [];
  for (const dial of db.dials.values()) {
    for (const info of dial.infos.values()) {
      if (!info.result) continue;
      for (const s of analyzeScript(info.result, names).starts) if (db.scripts.has(s) && !fromDialogue.has(s)) { fromDialogue.add(s); queue.push(s); }
    }
  }
  while (queue.length) {
    for (const s of analysis.get(queue.shift())?.starts ?? []) if (db.scripts.has(s) && !fromDialogue.has(s)) { fromDialogue.add(s); queue.push(s); }
  }
  memberGates(db, classes, analysis, names, fromDialogue); // finding 116 (OT3-1579)
  const counts = { world: 0, client: 0, both: 0 }, reasons = {};
  const asked = new Map(); // finding 724: local -> the speakers whose lines filter on it (undefined: anybody's line)
  for (const dial of db.dials.values()) for (const info of dial.infos.values()) for (const c of info.conds) {
    if (c.type === '3' || c.type === 'C') (asked.get(c.name) ?? asked.set(c.name, new Set()).get(c.name)).add(info.actor);
  }
  const setElsewhere = localsSetElsewhere(db); // finding 727
  for (const [id, e] of Object.entries(classes)) {
    const a = analysis.get(id) ?? analyzeScript('', names);
    const story = [...a.globalsRead, ...a.globalsWritten].filter(isStoryGlobal);
    let run, why;
    if (!e.attachedTo.length && !e.startedBy.length && !e.classes.includes('startup')) { run = 'both'; why = ['unreferenced']; }
    else {
      why = [];
      if (a.readsPlayer.length) why.push('reads-player');
      if (story.length) why.push('story-global');
      if (fromDialogue.has(id)) why.push('dialogue-started');
      // finding 129 (OT3-1593): a container's own contents are the character's own copy.
      if (e.attachedTo.length && e.attachedTo.every((o) => db.kinds.get(o) === 'CONT') && readsOwnContents(db.scripts.get(id) ?? '')) why.push('container-view');
      // finding 700 (OT3-1943): the water a crank moves is the character's own.
      if (e.attachedTo.length && !db.actorAttached.has(id) && watchesWater(db.scripts.get(id) ?? '')) why.push('own-water');
      if (a.movesAway && e.attachedTo.length && !db.actorAttached.has(id)) why.push('moves-away'); // finding 2761
      // finding 724: locals kept for the actor's own lines, which the player's engine judges.
      if (db.actorAttached.has(id) && talkLocals(db.scripts.get(id) ?? '', a).some((v) => asked.has(v)
        && (asked.get(v).has(undefined) || e.attachedTo.some((o) => asked.get(v).has(o))))) why.push('talk-local');
      if (why.length) run = 'client';
      else if (isAmbient(a, db.actorAttached.has(id))) { run = 'both'; why = [a.hazard ? 'hazard' : 'ambient']; }
      else if (isSwing(a, db.actorAttached.has(id))) { run = 'both'; why = ['swing']; } // finding 702
      else if (db.actorAttached.has(id) && givesOwnSpells(db.scripts.get(id) ?? '')) { run = 'both'; why = ['own-spells']; } // finding 1573
      else {
        run = 'world'; why = ['world-only'];
        if (a.onActivate) why.push('on-activate');
        if (a.onDeath) why.push('on-death');
        if (isDayCounter(a)) why.push('day-counter'); // OT3-777
        if (db.actorAttached.has(id) && !a.onActivate && selfKept(db.scripts.get(id) ?? '', e.attachedTo, asked, setElsewhere)) why.push('self-kept'); // finding 727
      }
    }
    // OT3-278 (tables): a hash of the script's text (never the text), so a patch mod that
    // replaces a vanilla script under the same id is visible against the hand-kept overrides.
    const textHash = scriptTextHash(db.scripts.get(id) ?? '');
    const o = overrides[id];
    if (o) {
      run = o.run; why = ['override', ...why];
      if (o.textHash && o.textHash !== textHash) {
        why.push('override-text-changed');
        (overrideTextChanged ??= []).push(id);
        console.warn(`WARNING script ${id}: its text differs from the one the override was written for (textHash ${textHash}, override ${o.textHash}); the override still applies: review it`);
      }
    }
    const { starts, ...rest } = a;
    if (rest.givesAgain) { // finding 1391: things only, not an effect, a trap or a creature it places
      rest.givesAgain = rest.givesAgain.filter((x) => db.kinds.has(x) && !['ACTI', 'CONT', 'DOOR', 'NPC_', 'CREA'].includes(db.kinds.get(x)));
      if (rest.givesAgain.length === 0) delete rest.givesAgain;
    }
    if (rest.movesAway) { const { target, ...done } = rest.movesAway; rest.movesAway = { ...done, refs: movedAwayRefs(db.placed, e.attachedTo, target) }; } // finding 2761
    Object.assign(e, { run, why, textHash, analysis: rest });
    counts[run]++;
    for (const w of why) reasons[w] = (reasons[w] ?? 0) + 1;
  }
  const changed = overrideTextChanged ?? [];
  overrideTextChanged = undefined;
  return { counts, reasons, ...(changed.length ? { overrideTextChanged: changed } : {}) };
}

/*
 * OT3-451 (mwscript #13): WHERE THE "BOTH" SCRIPTS ARE NAMED. A both-class script runs on every
 * engine. For `unreferenced` that rests on the scanner seeing nothing that runs it; this lists
 * every place the content still names it, so a reference the classifier does not count shows up:
 *   stopscript     StopScript <id>  (something expects it to be running)
 *   scriptrunning  ScriptRunning / GetScriptRunning <id>  (something tests whether it runs)
 *   mention        any other statement or dialogue result naming it (a word or a quoted string)
 * A script's own text never counts, nor a declared local of the same name. Each both entry in script-classes.json gets `refSites`
 * [{ from, line, op }] (at most 10, `refSitesTotal` past that); the report gets `bothScripts`:
 * the counts per why, the unreferenced ids with sites, and per id the site count by op. The
 * soak (OT3-440) checks the rest at run time: the sim peer counts the causer-less runs of every
 * script and the server files the unreferenced ones under census `unreferenced_ran`.
 */
export function bothReferenceSites(db, classes) {
  const both = new Set(Object.keys(classes).filter((id) => classes[id].run === 'both'));
  const sites = new Map(); // id -> [{ from, line, op }]
  const scanText = (from, text, self) => {
    // A declared local of the same name (vanilla's `short noFlee` beside the NoFlee script) is not the script.
    const locals = new Set([...text.matchAll(/^\s*(?:short|long|float)\s+([A-Za-z0-9_]+)/gim)].map((m) => m[1].toLowerCase()));
    text.split(/\r?\n/).forEach((raw, ln) => {
      const line = stripComment(raw).trim();
      if (!line || /^begin\b/i.test(line)) return;
      const arrow = line.match(/^("([^"]*)"|[^\s"]+?)\s*->\s*(.*)$/);
      const ws = words((arrow ? arrow[3] : line).replace(/[()]/g, ' ')).map((w) => w.toLowerCase());
      const head = ws[0] === 'if' || ws[0] === 'elseif' || ws[0] === 'while' ? ws[1] : ws[0];
      const op = head === 'stopscript' ? 'stopscript' : head === 'scriptrunning' || head === 'getscriptrunning' ? 'scriptrunning' : 'mention';
      const seen = new Set();
      for (let i = 0; i < ws.length; i++) {
        const w = ws[i];
        if (w === self || seen.has(w) || !both.has(w) || locals.has(w)) continue;
        seen.add(w);
        // `if ( ScriptRunning X == 1 )` names X right after the function; other words are mentions.
        const named = op !== 'mention' && ws[i - 1] === head;
        (sites.get(w) ?? sites.set(w, []).get(w)).push({ from, line: ln + 1, op: named ? op : 'mention' });
      }
    });
  };
  for (const [id, text] of db.scripts) scanText(`script:${id}`, text, id);
  for (const dial of db.dials.values()) {
    for (const info of dial.infos.values()) if (info.result) scanText(`info:${dial.id}:${info.id}`, info.result, undefined);
  }
  const byWhy = {}, ids = {};
  let withSites = 0;
  for (const id of [...both].sort()) {
    const e = classes[id];
    const why = e.why.includes('override') ? 'override' : e.why[0];
    byWhy[why] = (byWhy[why] ?? 0) + 1;
    const list = sites.get(id) ?? [];
    if (list.length) {
      e.refSites = list.slice(0, 10);
      if (list.length > 10) e.refSitesTotal = list.length;
    }
    if (why !== 'unreferenced' || !list.length) continue;
    withSites++;
    const ops = {};
    for (const s of list) ops[s.op] = (ops[s.op] ?? 0) + 1;
    ids[id] = ops;
  }
  return { total: both.size, byWhy, unreferencedWithSites: withSites, unreferencedSites: ids };
}

/** Scan a load order; returns the five tables and a report. */
// OT3-1063 (finding 094): the quest's dialogue choices and its finishing-stage chains, for party
// credit. `choices` (phase-quests.json: [[a, b, ...], ...]): stages of one quest written by the
// answers to a dialogue Choice in one topic with different answer values (CO_Choice 40 "Yes. I will
// help you." to Falco vs 50 "I'll do as you wish." to Carnius; HH_WinCamonna's House picks). Each
// is the player's own pick, so a friend's pick is never credited to a member. `chains`
// ({ "<a>": [b, ...] }): a finishing stage whose own effects go on to a later finishing stage of
// the same quest (BM_WolfGiver 110 -> 120, the ritual's script sets 120): not two endings, so a
// member at 110 is still credited 120.
// OT3-1063 (finding 097): a quest-driver script's every line (scan: `scripts`): declarations, its own
// state, the journal, topics, a message, a return and a stop. Conditions may read anything.
const DRIVER_LINE = /^(begin|end|short|long|float|set|if|elseif|else|endif|return|journal|stopscript|addtopic|messagebox|(?:enable|disable)(?:teleporting|levitation))\b/i;
// Finding 466 (OT3-1063): and orders to a NAMED actor or object other than the player. Raven Rock's
// ColonyTimer moves its settlers beside counting the days; the day timers of a dozen quests move an NPC
// between houses. The same orders on a friend's own engine land in the friend's own phase.
const NAMED_ORDER = /^("[^"]+"|[\w']+)\s*->\s*(positioncell|position|aiwander|aitravel|enable|disable|sethealth|setfight|setalarm|setflee|sethello|setagility|setwillpower|setstrength|setspeed|stopcombat|setdisposition|moddisposition|additem|removeitem|lock|unlock|forcegreeting|forcerun|clearforcerun|startcombat)\b(.*)$/i;
/** Finding 097 / 466: null when a friend's engine can run the global script `id` as party credit starts it
 *  (with no target): client class, and every line keeps its own state, writes the journal, or orders a
 *  named actor about; a script it starts must pass too. Else the line (or class) that rules it out: an
 *  order with no ref (it wants the writer's speaker), one on the player, a fight against the player,
 *  anything unknown. */
export function handOnBlocker(id, scripts, classes, seen = new Set()) {
  if (seen.has(id)) return null;
  seen.add(id);
  if (classes?.[id]?.run !== 'client') return `class ${classes?.[id]?.run ?? 'unknown'}`;
  const text = scripts.get(id);
  if (!text) return 'no text';
  for (const raw of text.split(/\r?\n/)) {
    const l = stripComment(raw).trim();
    if (!l || DRIVER_LINE.test(l) || /^"?player"?\s*->\s*addtopic\b/i.test(l)) continue;
    const o = NAMED_ORDER.exec(l);
    if (o && !/^"?player"?$/i.test(o[1]) && !(/^startcombat$/i.test(o[2]) && /\bplayer\b/i.test(o[3]))) continue;
    const st = /^startscript\s*,?\s*"?([\w']+)"?\s*$/i.exec(l);
    if (st && handOnBlocker(st[1].toLowerCase(), scripts, classes, seen) === null) continue;
    return l;
  }
  return null;
}
const SCRIPT_STARTS = /^\s*startscript\s*,?\s*"?([\w']+)"?/gim;
const bare = (t) => String(t ?? '').split(/\r?\n/).map(stripComment).join('\n');
/** Finding 467 (OT3-1063): the stages that start an engine only their writer can run. Every writer of
 *  the stage starts (StartScript) a client-class global script that carries the quest on (it writes a
 *  stage or sets a global), and either party credit cannot start it for a friend (handOnBlocker:
 *  KarrodMovement's duel with the player, RitualTransform's body), or it waits on a local the writer's
 *  own line sets on the speaker (ColonyEstateTimer on Aldam Berendus's factorestate, the site the
 *  player picked; Contract_Calvus on the 250 gold paid). Credited, the friend is past the only line
 *  that starts it. Left to them like a journey (111). quest (lowercase) -> sorted stage indices. */
export function ownEngineStages(writers, scripts, classes, globals, infoOf = () => undefined) {
  const textOf = (w) => (w.startsWith('script:') ? scripts.get(w.slice(7).toLowerCase()) : infoOf(w)?.result);
  const carries = (id) => {
    const p = parseScript(scripts.get(id) ?? '');
    return p.stagesSet.length > 0 || p.effects.some((e) => e.op === 'set' && !e.ref && globals.has(e.args[0]) && !TIME_GLOBALS.has(e.args[0]));
  };
  const own = (w) => {
    if (typeof w !== 'string') return false;
    const text = bare(textOf(w));
    const lower = text.toLowerCase();
    for (const m of text.matchAll(SCRIPT_STARTS)) {
      const id = m[1].toLowerCase();
      if (classes?.[id]?.run !== 'client' || !carries(id)) continue;
      if (handOnBlocker(id, scripts, classes) !== null) return true;
      for (const r of bare(scripts.get(id)).toLowerCase().matchAll(/(?:if|elseif)\b[^\n]*?"([^"\n]+)"\s*\.\s*(\w+)/g)) {
        const v = r[2], actor = w.startsWith('info:') ? infoOf(w)?.actor?.toLowerCase() : undefined;
        if (new RegExp(`\\bset\\s+"?${v}"?\\s+to\\b`).test(lower) && (actor === undefined || actor === r[1])) return true;
        if (lower.includes('set') && new RegExp(`\\bset\\s+"${r[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"\\s*\\.\\s*${v}\\s+to\\b`).test(lower)) return true;
      }
    }
    return false;
  };
  const out = {};
  for (const [k, ws] of Object.entries(writers ?? {})) {
    const at = k.lastIndexOf(':');
    const quest = k.slice(0, at).toLowerCase(), index = Number(k.slice(at + 1));
    if (!quest || !Number.isFinite(index) || !Array.isArray(ws) || ws.length === 0 || !ws.every(own)) continue;
    (out[quest] ??= []).push(index);
  }
  for (const list of Object.values(out)) list.sort((a, b) => a - b);
  return out;
}
/** Finding 1287: stages after which the speaker talks on in that conversation and turns everybody away in the next:
 *  Sinyaramen once he has the potion ("I will not speak with your kind"), and Mastrius, who has greetings for a vampire
 *  below VA_VampCurse 20 and above it, but none at 20. A friend party credit put there never had the conversation.
 *  Read off the retail lines by test/sametalk1287.test.ts, which fails when another one is missing here. */
export const SAME_TALK_STAGES = { va_vampchild: [70], va_vampcurse: [20] };
/** Finding 2588: the cue for a scene only the player's own game plays. Meryn sends somebody on the stage (MS_Performers 30), and the script on the
 *  mark there gives them fifteen seconds to stand on it: a friend credited with it was told nothing and had missed the show (150). Whoever
 *  is at 10 or 20 keeps the script of the play and goes to Meryn themselves. In the same `journey` list. */
export const OWN_CUE_STAGES = { ms_performers: [30] };
/** Finding 1851: stages where the writer alone went wrong, by a word, a refusal or by being seen: the vow of silence broken, Azura's
 *  wager disturbed, the helm forgotten at Neminda's, Uryn Maren spoken to on his way. Nobody dies in them (`byDeath`), no ending of
 *  the quest need be written (`choices`), and whoever is credited one has failed beside a friend. Each read in the retail lines;
 *  test/slips1851.test.ts holds them to those. Not own stages for the gap rule: a friend passes them by like the writer.
 *  Finding 1857: and one lie (MG_SpyCatch 110, Ranis Athrys denounced). `choices` misses it: the truthful answer writes no stage.
 *  Finding 2294: seen by Jeanne with the bone (EB_Bone 50, her warning 55), and the wrong lie to Arnsa Thendas (MS_EstateSale 25). */
export const SLIP_STAGES = { tt_sanctusshrine: [70], da_azura: [25], da_mephala: [55, 57], da_mehrunes: [25], eb_express: [30], hh_disguisedarmor: [150],
  hh_ashlanderebony: [200], hr_honorchallenge: [200], ht_monopoly: [200], ms_adulterer: [110], co_6: [100], co_12a: [150], mg_spycatch: [110],
  eb_bone: [50, 55], ms_estatesale: [25], // finding 2294
  // Finding 2300: the goblet called stolen, the riddles lost, and two words to the next person before the one who rewards.
  // Finding 2581: and the forged deed handed back to who forged it. Only since the engine mends her line can anybody do that.
  tg_ss_churchpolice: [60], tg_ss_generosity2: [30], il_courtesy: [70], hr_clearsarethi: [110], tt_maargan: [110],
  // A word that needs less than the writer's friend has: Adusamsi saved by who was never sent (the errand's own end is 40 or 45, and at 50
  // Lalatia goes on to the next). Finding 2301: Vivec on Dagoth Ur, before he has offered Wraithguard; at 55 he offers it no more.
  ic27_oracle_a: [50], b8_meetvivec: [55],
  // Finding 2586: the locket handed to Bolvyn Venim, the ledger to Yngling himself, and the agent told where Addhiranirr is. Caius asks
  // for exactly 45 or 60: a friend who had won her over (45) and was moved to 53 had to begin again. 56 is written after 53.
  tg_ss_generosity1: [30], tg_ss_yngling: [50], a1_6_addhiranirrinformant: [53, 56] };
/** Finding 2300: "no" to the person who asks, where the question is not put again. A friend who has not answered keeps the question, as at a
 *  slip (they are in `slips` too), and unlike a slip the refusal holds against the friend's yes itself, the next step. No further: what the
 *  friend writes after that, with a number above the no, is credited to who refused as to anybody in step (MV_RunawaySlave 97). */
export const REFUSED_STAGES = { da_mephala: [30], eb_actor: [35], eb_bone: [30], eb_deadmen: [40], eb_invisible: [40], eb_pest: [26], eb_unrequited: [30],
  ms_apologies: [7], mv_bountyhunter: [40], mv_lostring: [30], mv_richpilgrim: [30], mv_traderabandoned: [30], mv_wanderingpilgrim: [40],
  // Finding 2586, all of them read. Left out are a "no" that is asked again or ends the quest (each one's own already), and one after which
  // the road goes on for both (MV_DeadTaxman 40, MV_SlaveMule 40, DA_Boethiah 45): the friend left behind would lose the rest.
  mv_runawayslave: [36], mv_monsterdisease: [48], ms_adulterer: [100], ms_barbarianbook: [100] };
/** Finding 1856: stages of another road that credit hands on all the same (quest -> the member's stage -> the writer's). The writer's
 *  road ends in the death of the one person who can still end the member's, and by one quest a death is shared: Falco (CO_12) owes his
 *  thanks from 100 on; Tul (MV_FakeSlave) writes nothing when he dies at 55. The writer's end is better than none. */
export const ROAD_NEEDS_THE_DEAD = { co_12: { 100: [200] }, mv_fakeslave: { 55: [90] } };
export const CHOICE_FN = '50'; // SCVR function code of `Choice`
/** OT3-1063 finding 230: the stages written by the answers to the Choice `info`'s result offers:
 *  INFOs of `dial` by the same speaker (any, when the question names none) filtered `Choice == v`
 *  for one of its values. [] when the result offers no Choice. */
export function choiceAnswerStages(dial, info) {
  const vals = new Set();
  for (const line of (info.result ?? '').split(/\r?\n/)) {
    const at = stripComment(line).search(/\bchoice\b/i);
    if (at >= 0) for (const x of stripComment(line).slice(at).matchAll(/"[^"]*"\s*,?\s*(-?\d+)/g)) vals.add(Number(x[1]));
  }
  if (!vals.size) return [];
  const who = info.actor?.toLowerCase();
  // OT3-1712: the question's own quests (its Journal filters and its own stage writes). In a big
  // topic (`greeting 5`) every quest's Choice answers share the values 1/2: an answer counts only
  // when it is filtered on one of those quests (all its stages), else only its stages of them.
  // A question with no quest of its own (Drulene Falen's second line) keeps every answer.
  const journals = (x) => x.conds.filter((c) => c.type === '4' && c.name).map((c) => c.name.toLowerCase());
  const own = new Set([...journals(info), ...parseScript(info.result).stagesSet.map((s) => s.quest)]);
  const out = [];
  for (const a of dial.infos.values()) {
    if (a === info || !a.result || (who && a.actor?.toLowerCase() !== who)) continue;
    const ch = a.conds.find((c) => c.type === '1' && c.fn === CHOICE_FN && c.cmp === '0' && typeof c.value === 'number');
    if (!ch || !vals.has(ch.value)) continue;
    const st = parseScript(a.result).stagesSet;
    if (!own.size || journals(a).some((q) => own.has(q))) out.push(...st);
    else out.push(...st.filter((s) => own.has(s.quest)));
  }
  return out;
}
/** Finding 789: the locals `info`'s result sets to a value that another line of the same speaker and topic asks for: from
 *  then on that line answers and `info` is not said again (Crassius Curio's `givenDocuments`, set where he pays for
 *  Odral's deed). An answer to a Choice does not count, nor a line that also holds before the Set. */
export function localsAnsweredAbove(dial, info) {
  const holds = (c, v) => [v === c.value, v !== c.value, v > c.value, v >= c.value, v < c.value, v <= c.value][Number(c.cmp)] === true;
  const who = info.actor?.toLowerCase();
  if (!who) return [];
  const out = [];
  for (const m of (info.result ?? '').matchAll(/^\s*set\s+"?([a-z_]\w*)"?\s+to\s+(-?\d+)\s*(?:;.*)?$/gim)) {
    const name = m[1].toLowerCase();
    const shut = [...dial.infos.values()].some((e) => e !== info && e.actor?.toLowerCase() === who && !e.conds.some((c) => c.type === '1' && c.fn === CHOICE_FN)
      && e.conds.some((c) => c.type === '3' && c.name?.toLowerCase() === name && holds(c, Number(m[2])) && !holds(c, 0)));
    if (shut && !out.includes(name)) out.push(name);
  }
  return out;
}
/**
 * Finding 473 (OT3-2036): quest -> the groups of FINISHING stages written by different answers to one question, followed
 * through the questions an answer asks on: Ignatius's "a wager?" -> no (MS_BattleBots1 90), or yes -> which robot? -> how
 * much? (60). `choices` compares the answers of a single question only and must stay so: a refusal that can be taken back
 * (B8_MeetVivec 38/40, then 50) is no pick for good. Read by party credit only to keep a jump past the one ending to the other
 * the writer's own (core/quests.ts). Only a named speaker's lines, and never through a value already asked on the way.
 */
export function alternativeEndings(db, quests) {
  const out = {};
  for (const dial of db.dials.values()) {
    if (dial.type === 4) continue;
    const asks = (info) => (info.result ?? '').split(/\r?\n/).flatMap((line) => {
      const at = stripComment(line).search(/\bchoice\b/i);
      return at < 0 ? [] : [...stripComment(line).slice(at).matchAll(/"[^"]*"\s*,?\s*(-?\d+)/g)].map((x) => Number(x[1]));
    });
    const lines = [...dial.infos.values()].filter((i) => i.actor && i.result).map((info) => ({
      who: info.actor.toLowerCase(), asks: new Set(asks(info)),
      value: info.conds.find((c) => c.type === '1' && c.fn === CHOICE_FN && c.cmp === '0' && typeof c.value === 'number')?.value,
      stages: parseScript(info.result).stagesSet.filter((x) => quests[x.quest]?.branches?.includes(x.index)),
      writes: parseScript(info.result).stagesSet.length > 0,
    }));
    const behind = (line, seen) => {
      if (line.writes) return line.stages;
      const vals = new Set([...line.asks].filter((v) => !seen.has(v)));
      if (!vals.size) return [];
      const on = new Set([...seen, ...vals]);
      return lines.filter((b) => b.who === line.who && vals.has(b.value)).flatMap((b) => behind(b, on));
    };
    for (const q of lines.filter((l) => l.asks.size >= 2)) {
      const by = new Map(); // quest -> stage -> the answers that lead to it
      for (const a of lines) {
        if (a.who !== q.who || !q.asks.has(a.value)) continue;
        for (const st of behind(a, new Set([...q.asks]))) {
          const m = by.get(st.quest) ?? by.set(st.quest, new Map()).get(st.quest);
          (m.get(st.index) ?? m.set(st.index, new Set()).get(st.index)).add(a.value);
        }
      }
      for (const [quest, m] of by) {
        if (m.size < 2 || new Set([...m.values()].flatMap((v) => [...v])).size < 2) continue;
        const idx = [...m.keys()].sort((x, y) => x - y);
        const list = (out[quest] ??= []);
        if (!list.some((g) => g.join() === idx.join())) list.push(idx);
      }
    }
  }
  return out;
}
export function choicesAndChains(db, quests, stages) {
  for (const dial of db.dials.values()) {
    if (dial.type === 4) continue;
    // The questions: an INFO whose result offers `Choice "text" n "text" m ...`; its answers are the
    // INFOs of the same topic filtered on one of those values.
    const questions = [];
    for (const info of dial.infos.values()) {
      for (const line of (info.result ?? '').split(/\r?\n/)) {
        const at = stripComment(line).search(/\bchoice\b/i);
        if (at < 0) continue;
        const vals = new Set([...stripComment(line).slice(at).matchAll(/"[^"]*"\s*,?\s*(-?\d+)/g)].map((x) => Number(x[1])));
        if (vals.size >= 2) questions.push(vals);
      }
    }
    if (!questions.length) continue;
    const answers = []; // { value, stages: [{quest, index}] }
    for (const info of dial.infos.values()) {
      if (!info.result) continue;
      const ch = info.conds.find((c) => c.type === '1' && c.fn === CHOICE_FN && c.cmp === '0' && typeof c.value === 'number');
      if (!ch) continue;
      const st = parseScript(info.result).stagesSet.filter((x) => quests[x.quest]);
      if (st.length) answers.push({ value: ch.value, stages: st });
    }
    for (const vals of questions) {
      const byQuest = new Map(); // quest -> stage -> Set(answer values)
      for (const a of answers) {
        if (!vals.has(a.value)) continue;
        for (const st of a.stages) {
          let m = byQuest.get(st.quest);
          if (!m) byQuest.set(st.quest, (m = new Map()));
          let v = m.get(st.index);
          if (!v) m.set(st.index, (v = new Set()));
          v.add(a.value);
        }
      }
      for (const [quest, m] of byQuest) {
        if (m.size < 2) continue;
        // Stages only one and the same answer writes are one answer, not a pick.
        if (new Set([...m.values()].flatMap((v) => [...v])).size < 2) continue;
        const idx = [...m.keys()].sort((a, b) => a - b);
        // Finding 1649: two stages one answer writes one after the other (Malexa's 45 and 50) are one answer: whoever has the first
        // goes on to the second. Such a group is given as its pairs, without these; another answer's stage between the two (46, the
        // no) is written instead of the second, never on the way to it.
        const oneAnswer = (x, y) => answers.some((a) => vals.has(a.value) && [x, y].every((i) => a.stages.some((st) => st.quest === quest && st.index === i)));
        const pairs = idx.flatMap((x, k) => idx.slice(k + 1).map((y) => [x, y])), picks = pairs.filter(([x, y]) => !oneAnswer(x, y));
        const add = (key, g) => { const list = (quests[quest][key] ??= []); if (!list.some((o) => o.length === g.length && g.every((x, k) => x === o[k]))) list.push(g); };
        for (const g of picks.length === pairs.length ? [idx] : picks) add('choices', g);
        for (const [x, y] of pairs) if (oneAnswer(x, y)) for (const z of idx) if (z > x && z < y && !oneAnswer(z, y) && !oneAnswer(x, z)) add('alternatives', [z, y]);
      }
    }
  }
  for (const q of Object.values(quests)) q.choices?.sort((x, y) => x[0] - y[0] || x.length - y.length);
  for (const [qid, q] of Object.entries(quests)) {
    if (!q.branches || q.branches.length < 2) continue;
    for (const a of q.branches) {
      const next = new Set();
      for (const e of stages[`${qid}:${a}`]?.effects ?? []) {
        if ((e.op === 'journal' || e.op === 'setjournalindex') && e.args[0] === qid) {
          const b = Number(e.args[1]);
          if (b > a && q.branches.includes(b)) next.add(b);
        }
      }
      if (next.size) (q.chains ??= {})[a] = [...next].sort((x, y) => x - y);
    }
  }
  // A dialogue writer of finishing stage b whose journal filters on the quest all hold at finishing
  // stage a (a promotion line said only at the earlier ending; retail A1_V_VivecInformants 55 has no writer at all, a dead
  // stage: finding 095's audit): a character at a goes on to
  // b in their own game, so it is a chain too. A writer with no journal filter is no evidence.
  // Finding 2330: nor one that nobody at a is ever told. Crassius's thanks (HH_EbonyDelivery 110) asks for 50 or more, and above it
  // stands the line for whoever has been thanked already, 100 or more: in the original the quest is over at 100.
  const holds = (cmp, have, v) => ({ 0: have === v, 1: have !== v, 2: have > v, 3: have >= v, 4: have < v, 5: have <= v })[cmp] === true;
  // `e` stands above `i` and answers everybody whom `i` would answer at stage a: it asks nothing of its own but this journal.
  const answersFirst = (e, i, quest, a) => e.file === i.file && e.conds.length > 0
    && e.conds.every((c) => c.type === '4' && c.name === quest && typeof c.value === 'number' && holds(Number(c.cmp), a, c.value))
    && ['actor', 'faction', 'cls', 'cell'].every((k) => !e[k] || e[k] === i[k])
    && ['rank', 'sex', 'pcRank'].every((k) => (e[k] ?? -1) < 0 || e[k] === i[k]) && (e.index ?? 0) <= (i.index ?? 0) // index: the liking it asks
    && (!e.pcFaction || e.pcFaction === i.pcFaction || e.pcFaction === factionOfQuest(quest));
  for (const dial of db.dials.values()) {
    const above = [];
    for (const info of dial.infos.values()) {
      above.push(info);
      if (!info.result) continue;
      for (const st of parseScript(info.result).stagesSet) {
        const q = quests[st.quest];
        if (!q?.branches || q.branches.length < 2 || !q.branches.includes(st.index)) continue;
        const jx = info.conds.filter((c) => c.type === '4' && c.name === st.quest && typeof c.value === 'number');
        if (!jx.length) continue;
        for (const a of q.branches) {
          if (a >= st.index || !jx.every((c) => holds(Number(c.cmp), a, c.value))) continue; // credit only goes forward
          if (above.some((e) => e !== info && answersFirst(e, info, st.quest, a))) continue;
          const list = ((q.chains ??= {})[a] ??= []);
          if (!list.includes(st.index)) { list.push(st.index); list.sort((x, y) => x - y); }
        }
      }
    }
  }
}

const topicIndex = new WeakMap(); // db -> the dialogue ids by their first character
/** Finding 470: the topics an INFO's text teaches the player who reads it, by the engine's rule (KeywordSearch::
 *  highlightKeywords + DialogueManager::addTopicsFromText): an id starts at a word start and needs no word end, the
 *  longest of the overlapping ones wins, `@topic#` links one outright, and only a topic the speaker has a line for is
 *  learned. Race, class and faction filters of that line are not judged (a topic too many: the speaker never lists it). */
export function topicLinks(db, info) {
  let index = topicIndex.get(db);
  if (!index) {
    topicIndex.set(db, index = new Map());
    for (const id of db.dials.keys()) if (id) (index.get(id[0]) ?? index.set(id[0], []).get(id[0])).push(id);
  }
  const text = (info.text ?? '').toLowerCase();
  const found = [];
  const plain = text.replace(/@([^@#]*)#/g, (m, id) => { found.push(id.replace(/\x7f/g, '')); return '\0'.repeat(m.length); });
  let hits = [];
  for (let i = 0; i < plain.length; i++) {
    if (i > 0 && !'\n\r \t\'"(['.includes(plain[i - 1])) continue;
    for (const id of index.get(plain[i]) ?? []) if (plain.startsWith(id, i)) hits.push({ id, at: i, end: i + id.length });
  }
  hits.sort((a, b) => (b.end - b.at) - (a.end - a.at) || a.at - b.at);
  while (hits.length > 0) {
    const h = hits[0];
    found.push(h.id);
    hits = hits.filter((x) => x.at >= h.end || x.end <= h.at);
  }
  return [...new Set(found)].filter((id) => {
    const d = db.dials.get(id);
    return d?.type === 0 && [...d.infos.values()].some((i) => !i.actor || !info.actor || i.actor === info.actor);
  });
}
/** The lines of `dial` whose result offers the Choice that `line` answers (the same speaker); [] when it answers none. */
export function questionsOf(dial, line) {
  const n = (line.conds ?? []).find((c) => c.type === '1' && c.fn === '50' && c.cmp === '0')?.value;
  if (!dial || !(n > 0)) return [];
  return [...dial.infos.values()].filter((q) => q.actor === line.actor
    && [...String(q.result ?? '').matchAll(/^\s*choice\b(.*)$/gim)].some((m) => m[1].replace(/;.*$/, '').replace(/"[^"]*"/g, ' ').split(/[\s,]+/).includes(String(n))));
}
/** Finding 1856: the stages of ANOTHER ROAD of the same quest (phase-quests.json `roads`: { "<have>": [stages] }). Party credit moves a
 *  friend forward by number, but the numbers of one quest are often two roads side by side: Hannat brought home (50, 60, and his
 *  father's thanks 70) or dead on the way (110); Hroldar beaten (50, 70, 90) or killed (60, 80, 100). A later stage `s` is of
 *  another road for who stands at `have` when somebody further back can be written it, nothing in the game leads from `have` to
 *  it, and it closes something `have` still leads to: a stage that gives the player something, or, for one of the answers of
 *  a Choice, an ending. What a line or a script asks beyond this quest's own journal is not judged: it counts as open.
 *  Finding 2372: and who has FINISHED has nothing left to lose but the guild: a stage at which somebody throws the player out (CO_1 300,
 *  a miner dead; CO_9 100, the report too late) is not for them either.
 *  Finding 2292: `onlyFor` is filled with the stages from which every line on asks for a player of one sex ({ quest: { "<stage>":
 *  'female' } }): Maurrie sends a woman to Barnand Erelie (MV_VictimRomance 100), who has nothing to say to a man. */
export function otherRoads(db, liveSources, quests, onlyFor = {}) {
  const holds = (cmp, v, want) => [v === want, v !== want, v > want, v >= want, v < want, v <= want][Number(cmp)] !== false;
  const GIVES = /\bplayer"?\s*->\s*(?:additem|addspell)\b|\bpcraiserank\b|\bmod(?:pcfacrep|reputation)\s*,?\s*\+?\s*[1-9]/i;
  const writes = new Map(); // quest -> stage -> [{ open(v), gives }]
  const add = (quest, index, row) => {
    const m = writes.get(quest) ?? writes.set(quest, new Map()).get(quest);
    (m.get(index) ?? m.set(index, []).get(index)).push(row);
  };
  const lines = new Map(); // dial -> its lines that offer a menu
  const thrownOutAt = new Set(liveSources.filter((src) => src.dial && /\bpcexpell\b/i.test(String(src.result ?? '').replace(/;[^\n]*/g, '')))
    .flatMap((src) => (src.info.conds ?? []).filter((c) => c.type === '4' && c.cmp === '0').map((c) => `${c.name?.toLowerCase()}:${c.value}`)));
  const menusOf = (dial, line) => {
    const n = (line.conds ?? []).find((c) => c.type === '1' && c.fn === CHOICE_FN && c.cmp === '0')?.value;
    if (!(n > 0)) return null;
    if (!lines.has(dial)) lines.set(dial, [...dial.infos.values()].filter((q) => /\bchoice\b/i.test(q.result ?? '')));
    return lines.get(dial).filter((q) => (!q.actor || !line.actor || q.actor === line.actor) && answerOffered({ infos: new Map([[0, q]]) }, line));
  };
  // Can `line` be heard at stage v? An answer: when its question can, or when the question itself has just written v.
  const heard = (dial, line, quest, v, been = new Set()) => {
    if (been.has(line)) return false;
    been.add(line);
    if (!(line.conds ?? []).every((c) => c.type !== '4' || c.name?.toLowerCase() !== quest || holds(c.cmp, v, c.value))) return false;
    const menus = menusOf(dial, line);
    return menus === null || menus.some((q) => parseScript(q.result).stagesSet.some((x) => x.quest === quest && x.index === v) || heard(dial, q, quest, v, been));
  };
  for (const src of liveSources) {
    if (src.dial) {
      const gives = GIVES.test(String(src.result ?? '').replace(/;[^\n]*/g, ''));
      // A line that writes two stages goes from one to the other in the same breath (Malexa, MV_CultistVictim 45 and 50).
      const both = (quest, v) => src.parsed.stagesSet.some((x) => x.quest === quest && x.index === v);
      for (const x of src.parsed.stagesSet) if (quests[x.quest]) add(x.quest, x.index, { gives, sex: src.info.conds?.find((c) => c.type === '1' && c.fn === '38' && c.cmp === '0')?.value, open: (v) => both(x.quest, v) || heard(src.dial, src.info, x.quest, v) });
      continue;
    }
    const nest = []; // the open ifs, each a list of [line, wanted]
    for (const raw of String(db.scripts.get(src.from.slice(7)) ?? '').split(/\r?\n/)) {
      const l = stripComment(raw).trim();
      if (/^if\b/i.test(l)) nest.push([[l, true]]);
      else if (/^elseif\b/i.test(l)) nest.push([...(nest.pop() ?? []).map(([t]) => [t, false]), [l, true]]);
      else if (/^else\b/i.test(l)) nest.push((nest.pop() ?? []).map(([t]) => [t, false]));
      else if (/^endif\b/i.test(l)) nest.pop();
      const w = /^(?:journal|setjournalindex)\s*,?\s*"?([\w']+)"?\s*,?\s*(\d+)/i.exec(l);
      if (!w || !quests[w[1].toLowerCase()]) continue;
      const quest = w[1].toLowerCase();
      const asks = nest.flat().flatMap(([t, wanted]) => {
        const c = /getjournalindex\s*,?\s*"?([\w']+)"?\s*\)?\s*(==|!=|>=|<=|>|<)\s*(-?\d+)/i.exec(t);
        return c && c[1].toLowerCase() === quest ? [[['==', '!=', '>', '>=', '<', '<='].indexOf(c[2]), Number(c[3]), wanted]] : [];
      });
      add(quest, Number(w[2]), { gives: false, open: (v) => asks.every(([cmp, want, wanted]) => holds(cmp, v, want) === wanted) });
    }
  }
  const out = {};
  for (const [quest, m] of writes) {
    const row = quests[quest], all = [...m.keys()].filter((i) => i > 0).sort((a, b) => a - b);
    for (const v of all) {
      const on = all.filter((s) => s > v).flatMap((s) => m.get(s).filter((w) => w.open(v)).map((w) => w.sex));
      if (on.length && (on[0] === 0 || on[0] === 1) && on.every((sex) => sex === on[0])) (onlyFor[quest] ??= {})[v] = on[0] === 1 ? 'female' : 'male';
    }
    if (all.length < 3) continue;
    const next = new Map(all.map((v) => [v, all.filter((s) => s > v && m.get(s).some((w) => w.open(v)))]));
    const reach = new Map(all.map((v) => {
      const seen = new Set(), todo = [v];
      while (todo.length) for (const s of next.get(todo.pop())) if (!seen.has(s)) { seen.add(s); todo.push(s); }
      return [v, seen];
    }));
    const answers = new Set((row.choices ?? []).flat());
    for (const have of all) {
      if (SLIP_STAGES[quest]?.includes(have)) continue; // who went wrong is still taken along by a friend who did not (1851)
      const list = all.filter((s) => s > have && !ROAD_NEEDS_THE_DEAD[quest]?.[have]?.includes(s) && !reach.get(have).has(s) && all.some((was) => was < have && next.get(was).includes(s))
        && ((row.branches?.includes(have) && thrownOutAt.has(`${quest}:${s}`))
          || [...reach.get(have)].some((x) => !reach.get(s).has(x) && x !== s && (m.get(x).some((w) => w.gives) || (answers.has(have) && row.branches?.includes(x))))));
      if (list.length) (out[quest] ??= {})[have] = list;
    }
  }
  return out;
}

/** Finding 1854: can anybody give the answer `line` waits for? Only when some menu under the same topic offers its number
 *  (asked of any speaker: a menu may stand on a line said by everybody). A line that waits for no answer is always heard. */
export function answerOffered(dial, line) {
  const n = (line.conds ?? []).find((c) => c.type === '1' && c.fn === CHOICE_FN && c.cmp === '0')?.value;
  if (!(n > 0)) return true;
  return [...dial.infos.values()].some((q) => String(q.result ?? '').split(/\r?\n/).some((l) => {
    const t = stripComment(l), at = t.search(/\bchoice\b/i);
    return at >= 0 && t.slice(at + 6).replace(/"[^"]*"/g, ' ').split(/[\s,:]+/).includes(String(n));
  }));
}
/** Finding 470: what whoever hears `info` under `dial` knows by then: the topic it was asked by, the topics its text
 *  links, and those of the lines whose Choice led to it (the same speaker, up to the question). */
export function topicsHeard(db, dial, info) {
  const out = new Set(dial.type === 0 ? [dial.id] : []);
  const seen = new Set();
  const read = (line) => {
    if (seen.has(line)) return;
    seen.add(line);
    for (const t of topicLinks(db, line)) out.add(t);
    for (const q of questionsOf(dial, line)) read(q);
  };
  read(info);
  return [...out];
}

export function scan(files, opts = {}) {
  const db = load(files);
  const report = { files, startScriptCalls: 0, startScriptTargets: 0, resolved: 0, unresolved: [], cycles: [] };
  const parsed = new Map();
  const parse = (id) => { if (!parsed.has(id)) parsed.set(id, parseScript(db.scripts.get(id) ?? '')); return parsed.get(id); };

  // Script classes and StartScript accounting.
  const classes = {};
  const cls = (id) => (classes[id] ??= { classes: [], startedBy: [], stoppedBy: [], attachedTo: [] });
  const addClass = (id, c) => { const e = cls(id); if (!e.classes.includes(c)) e.classes.push(c); };
  for (const id of db.scripts.keys()) cls(id);
  for (const id of db.startup) addClass(id, 'startup');
  // The engine starts Main itself, with no SSCR record (mwscript/globalscripts.cpp addStartup).
  if (db.scripts.has('main')) addClass('main', 'startup');
  for (const [sid, objs] of db.attached) { addClass(sid, 'local'); cls(sid).attachedTo.push(...objs); }

  const sources = []; // { from, effects }
  for (const id of db.scripts.keys()) sources.push({ from: `script:${id}`, parsed: parse(id) });
  for (const dial of db.dials.values()) {
    for (const info of dial.infos.values()) {
      if (info.result) sources.push({ from: `info:${dial.id}:${info.id}`, parsed: parseScript(info.result), actor: info.actor, faction: info.faction, result: info.result, conds: info.conds, dial, info });
    }
  }
  const unresolvedSeen = new Set(), targets = new Set();
  for (const s of sources) {
    for (const e of s.parsed.effects) {
      const t = e.args[0];
      if (!t || (e.op !== 'startscript' && e.op !== 'stopscript')) continue;
      if (e.op === 'startscript') {
        report.startScriptCalls++;
        targets.add(t);
        if (!db.scripts.has(t)) {
          const k = `${t}|${s.from}`;
          if (!unresolvedSeen.has(k)) { unresolvedSeen.add(k); report.unresolved.push({ target: t, from: s.from, line: e.line }); }
          continue;
        }
        addClass(t, e.ref ? 'targeted' : 'global');
        if (!cls(t).startedBy.includes(s.from)) cls(t).startedBy.push(s.from);
      } else if (db.scripts.has(t) && !cls(t).stoppedBy.includes(s.from)) cls(t).stoppedBy.push(s.from);
    }
  }
  report.startScriptTargets = targets.size;
  report.resolved = [...targets].filter((t) => db.scripts.has(t)).length;
  const globalNames = new Set(db.globals.keys());
  const analysis = new Map();
  for (const [id, text] of db.scripts) analysis.set(id, analyzeScript(text, globalNames));
  report.scriptRun = classifyScripts(db, classes, loadOverrides(opts.overrides === undefined ? DEFAULT_OVERRIDES : opts.overrides), analysis);
  report.bothScripts = bothReferenceSites(db, classes); // OT3-451 (mwscript #13)
  // OT3-1063 (finding 502): what a stage's EVERY writer does (its items, spells, standing, globals, started
  // scripts, journeys) is asked of the writers that can run. The game data keeps abandoned twins of live
  // scripts, attached to nothing and started by nothing (bill_shrineBalUr beside VampireMolag), that write the
  // stage bare: each one made its quest's stage look as if it gave nothing.
  const abandoned = new Set(Object.keys(classes).filter((id) => classes[id].why?.includes('unreferenced')));
  const runs = (from) => !(from.startsWith('script:') && abandoned.has(from.slice(7).toLowerCase()));
  // Finding 1854: nor can an answer that no menu offers be heard. Falco's 9 and Carnius's 18 (CO_11 60, 70) are left over
  // from an older numbering of their menus, and made those two stages look as if they were said to either side.
  const liveSources = sources.filter((s) => runs(s.from) && (!s.dial || answerOffered(s.dial, s.info)));

  // Transitive effects of a started script: [{ op, ref, args, via: [...], line, self }].
  // An implicit-target effect of a script started as `x->StartScript S` acts on x; one started by
  // a bare StartScript acts on the caller's own implicit object (OpenMW OpStartScript passes the
  // implicit reference -- the local script's object, the dialogue speaker -- when there is one),
  // so it stays `self` and is resolved at the root.
  const startedEffect = (x, startRef) => (x.self && startRef ? { ...x, ref: startRef, self: false } : x);
  const closure = new Map();
  const cycleSeen = new Set();
  const effectsOf = (id, stack) => {
    if (closure.has(id)) return closure.get(id);
    if (stack.includes(id)) {
      const cyc = [...stack.slice(stack.indexOf(id)), id];
      const k = cyc.join('>');
      if (!cycleSeen.has(k)) { cycleSeen.add(k); report.cycles.push(cyc); }
      return null; // cut
    }
    if (!db.scripts.has(id)) return [];
    const out = [];
    let cut = false;
    for (const e of parse(id).effects) {
      // self: no explicit target, so it acts on whatever this script runs on (resolved later).
      out.push({ op: e.op, ref: e.ref, args: e.args, via: [id], line: e.line, self: !e.ref });
      if (e.op === 'startscript' && e.args[0]) {
        const sub = effectsOf(e.args[0], [...stack, id]);
        if (sub === null) { cut = true; continue; }
        for (const x of sub) out.push({ ...startedEffect(x, e.ref), via: [id, ...x.via] });
      }
    }
    if (!cut) closure.set(id, out);
    return out;
  };

  // Stages from journal DIALs.
  const stages = {};
  const quests = {};
  for (const dial of db.dials.values()) {
    if (dial.type !== 4) continue;
    const q = (quests[dial.id] = { name: '', kind: 'side', eligibility: {}, stages: [], branches: [], restarts: [] });
    for (const info of dial.infos.values()) {
      if (info.isName) { q.name = info.text; continue; }
      const key = `${dial.id}:${info.index}`;
      stages[key] = { quest: dial.id, index: info.index, text: info.text, finished: info.finished, effects: [] };
      q.stages.push(info.index);
      if (info.finished) q.branches.push(info.index);
      if (info.restart) q.restarts.push(info.index);
    }
    q.stages.sort((a, b) => a - b);
    q.branches.sort((a, b) => a - b);
  }
  // OT3-661: the indexes the content SETS (Journal / SetJournalIndex in a script or a dialogue
  // result) that the quest has no journal record for. The engine sets them anyway, so they are
  // real stages (helper gold pays for them), but they stay OUT of `stages`: that list is what the
  // 'adjacent' party-credit rule and the effect check read, and an extra in-between stage there
  // would stop honest credit. (A stage only a GetJournalIndex test names is not one: nothing sets it.)
  for (const s of sources) {
    for (const st of s.parsed.stagesSet) {
      const q = quests[st.quest];
      if (!q || q.stages.includes(st.index)) continue;
      const u = (q.unlisted ??= []);
      if (!u.includes(st.index)) u.push(st.index);
    }
  }
  for (const q of Object.values(quests)) q.unlisted?.sort((a, b) => a - b);
  // OT3-1063 (finding 503): the stages with a journal record that nothing which runs ever writes (212 in retail:
  // IC5_CorkBulb 5, C3_DestroyDagoth 10). Nobody can stand at one, so none is a step a party member skipped
  // (phase-quests.json `unwritten`; core/quests.ts stagesBetween). A quest nothing writes at all has no row.
  const written = new Set(liveSources.flatMap((s) => s.parsed.stagesSet.map((x) => `${x.quest}:${x.index}`)));
  for (const [id, q] of Object.entries(quests)) {
    const none = q.stages.filter((i) => !written.has(`${id.toLowerCase()}:${i}`));
    if (none.length > 0 && none.length < q.stages.length) q.unwritten = none;
  }
  // OT3-1063 (finding 505): the endings every line of which needs somebody dead, past an ending that does not need
  // them (TT_CuringTouch 200, Lette died; 100, she is cured): phase-quests.json `byDeath`, 73 in retail, most of them
  // the quest failed. The dead is the writer's own copy, so the ending is the writer's own (effectcheck.ts choiceStages).
  const deathsAt = new Map(); // "quest:index" -> per writer, the ids it needs dead
  for (const s of liveSources) {
    const dead = new Set((s.conds ?? []).filter((c) => c.type === '6' && c.name && !['4', '5'].includes(c.cmp)
      && (c.cmp === '2' ? c.value >= 0 : c.cmp === '1' ? c.value === 0 : c.value > 0)).map((c) => c.name));
    for (const x of s.parsed.stagesSet) (deathsAt.get(`${x.quest}:${x.index}`) ?? deathsAt.set(`${x.quest}:${x.index}`, []).get(`${x.quest}:${x.index}`)).push(dead);
  }
  for (const [id, q] of Object.entries(quests)) {
    const at = (i) => deathsAt.get(`${id.toLowerCase()}:${i}`);
    const ends = q.branches.filter((i) => at(i));
    const own = ends.filter((i) => {
      // Finding 1853: a line for each of two people who may have died (Hrundi, of Novor Drethan or Teres Arothan) is a death as well.
      const both = [...at(i)[0]].filter((d) => at(i).every((w) => w.has(d)));
      const need = both.length > 0 ? both : at(i).every((w) => w.size > 0) ? [...new Set(at(i).flatMap((w) => [...w]))] : [];
      return need.length > 0 && ends.some((o) => o < i && at(o).some((w) => !need.some((d) => w.has(d))));
    });
    if (own.length > 0) q.byDeath = own;
  }
  // OT3-1463: the quest's alternative stage pairs ([a, b], a < b): written in different arms of one
  // if/else chain, so the 'adjacent' party-credit rule does not count one as skipped on the way to
  // the other (MT_WritSaren 80 seen / 90 unseen).
  for (const s of sources) {
    for (const alt of s.parsed.alternatives ?? []) {
      const q = quests[alt.quest];
      if (!q) continue;
      const v = (q.alternatives ??= []);
      if (!v.some(([a, b]) => a === alt.a && b === alt.b)) v.push([alt.a, alt.b]);
    }
  }
  for (const q of Object.values(quests)) q.alternatives?.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  // OT3-1063 (finding 085): stage -> the topics its writer's same-block AddTopic adds
  // (phase-quests.json `topics`: { "<index>": [topic, ...] }).
  for (const s of sources) {
    for (const t of s.parsed.topics ?? []) {
      const q = quests[t.quest];
      if (!q) continue;
      const v = ((q.topics ??= {})[t.index] ??= []);
      if (!v.includes(t.topic)) v.push(t.topic);
    }
  }
  // Finding 558: stage -> the places its writers mark on the map (phase-quests.json `maps`).
  for (const s of sources) {
    for (const m of s.parsed.maps ?? []) {
      const q = quests[m.quest];
      if (!q) continue;
      const v = ((q.maps ??= {})[m.index] ??= []);
      if (!v.includes(m.name)) v.push(m.name);
    }
  }
  // Finding 470: and the topics whoever heard that line knows: its own, and those its text links.
  for (const dial of db.dials.values()) {
    if (dial.type === 4) continue;
    for (const info of dial.infos.values()) {
      const to = info.result ? parseScript(info.result).stagesSet.filter((st) => quests[st.quest]) : [];
      if (to.length === 0) continue;
      const heard = topicsHeard(db, dial, info);
      for (const st of to) {
        const v = ((quests[st.quest].topics ??= {})[st.index] ??= []);
        for (const t of heard) if (!v.includes(t)) v.push(t);
        if (v.length === 0) delete quests[st.quest].topics[st.index];
      }
    }
  }
  for (const q of Object.values(quests)) if (q.topics) for (const v of Object.values(q.topics)) v.sort();
  // Finding 942: stage -> the topics its lines stand under (phase-quests.json `asked`), only where every writer is
  // a line under a topic. Whoever heard one of them knows its topic; who knows none was moved there by party credit.
  const asked = new Map(); // "quest:index" -> Set of topics, or null: a greeting or a script can write it too
  const writes = (parsed, topic) => {
    for (const st of parsed.stagesSet) {
      const k = `${st.quest}:${st.index}`;
      if (!quests[st.quest] || asked.get(k) === null) continue;
      if (topic === undefined) asked.set(k, null); else asked.set(k, (asked.get(k) ?? new Set()).add(topic));
    }
  };
  for (const id of db.scripts.keys()) writes(parse(id), undefined);
  for (const dial of db.dials.values()) for (const info of dial.infos.values()) {
    if (info.result) writes(parseScript(info.result), dial.type === 0 ? dial.id : undefined);
  }
  for (const [k, set] of asked) {
    const at = k.lastIndexOf(':');
    if (set) (quests[k.slice(0, at)].asked ??= {})[k.slice(at + 1)] = [...set].sort();
  }
  // OT3-1063 (finding 504): can the line a stage is written by be said to a party member who is on the quest and
  // behind the stage? Not when its own test of the quest fails at every stage below (TT_GalomDeus 100's
  // `Journal TT_GalomDeus = 0`, the target killed before anybody asked). Such a line says nothing about what the
  // member misses. When none can be said to one, all count.
  const memberRows = (sources, quest, index, rows) => {
    const at = [...written].filter((k) => k.startsWith(`${quest.toLowerCase()}:`)).map((k) => Number(k.slice(k.lastIndexOf(':') + 1))).filter((i) => i > 0 && i < index);
    const holds = (c, i) => [i === c.value, i !== c.value, i > c.value, i >= c.value, i < c.value, i <= c.value][Number(c.cmp)] !== false;
    const can = (s) => { const own = (s.conds ?? []).filter((c) => c.type === '4' && c.name === quest); return own.length === 0 || at.some((i) => own.every((c) => holds(c, i))); };
    const kept = rows.filter((_, i) => can(sources[i]));
    return kept.length > 0 ? kept : rows;
  };
  // OT3-1063 (finding 086): stage -> the faction standing its writer gives with it (phase-quests.json
  // `standing`: { "<index>": { rep: { faction: n }, raise: [faction], join: [faction] } }). Every writer of the stage
  // counts: the reputation is the least any writer gives (a writer giving none makes it 0), and a
  // rank is raised only when every writer raises it, so party credit never hands on more than the
  // stage itself always gave. As for items, only the lines a member can hear count (finding 1855: Trebonius's word to who
  // has finished MG_KillTelvanni gives nothing, and took the 20 from everybody). No faction argument means the speaker's (ONAM's faction, else the
  // INFO's speaker-faction filter); a script writer with none named is left out of the reward.
  const standingRows = new Map(), standingFrom = new Map();
  const own504 = (quest, index) => { // this stage stays the member's own to take (phase-quests.json `pick`, below)
    const row = (quests[quest].pick ??= []);
    if (!row.includes(Number(index))) row.push(Number(index));
    row.sort((x, y) => x - y);
  };
  for (const s of liveSources) {
    const own = s.from.startsWith('info:') ? ((s.actor && db.npcFaction?.get(s.actor)) || s.faction || null) : null;
    for (const st of s.parsed.standing ?? []) {
      if (!quests[st.quest]) continue;
      const rep = {};
      let ok = true;
      for (const [f, n] of st.rep) { const fac = f ?? own; if (!fac) { ok = false; break; } rep[fac] = (rep[fac] ?? 0) + n; }
      const raise = [];
      for (const f of st.raise) { const fac = f ?? own; if (!fac) { ok = false; break; } raise.push(fac); }
      const join = [];
      for (const f of st.join ?? []) { const fac = f ?? own; if (!fac) { ok = false; break; } join.push(fac); }
      const key = `${st.quest}:${st.index}`;
      if (!standingRows.has(key)) { standingRows.set(key, []); standingFrom.set(key, []); }
      standingFrom.get(key).push(s);
      standingRows.get(key).push({ ...(ok ? { rep, raise, join } : { rep: {}, raise: [], join: [] }), ...(st.pardon ? { pardon: true } : {}) });
    }
  }
  for (const [key, all] of standingRows) {
    const at = key.lastIndexOf(':');
    const quest = key.slice(0, at), index = key.slice(at + 1);
    const rows = memberRows(standingFrom.get(key), quest, Number(index), all);
    // Finding 2684: an ending where one line gives standing and another none (Athyn Sarethi makes a Redoran his man, with a rank, and only
    // thanks a stranger): the least is nothing, and past the ending the line is gone. It is the member's own, as with things (504).
    const some = (r) => r.raise.length > 0 || Object.values(r.rep).some((n) => n > 0);
    if (quests[quest].branches.includes(Number(index)) && standingFrom.get(key).every((s) => s.from.startsWith('info:')) && rows.some(some) && !rows.every(some)) own504(quest, index);
    const rep = {};
    for (const f of new Set(rows.flatMap((r) => Object.keys(r.rep)))) {
      const n = Math.min(...rows.map((r) => r.rep[f] ?? 0));
      if (n > 0) rep[f] = n;
    }
    // Finding 621: a faction is named once per rank (HH_WinCamonna 110: twice), the least any writer gives.
    const times = (r, f) => r.raise.filter((x) => x === f).length;
    const raise = [...new Set(rows[0].raise)].sort().flatMap((f) => Array(Math.min(...rows.map((r) => times(r, f)))).fill(f));
    // OT3-1063 (finding 088): a faction joined only when every writer of the stage joins it.
    const join = [...new Set(rows[0].join)].filter((f) => rows.every((r) => r.join.includes(f))).sort();
    const pardon = rows.every((r) => r.pardon === true); // finding 2374
    if (Object.keys(rep).length === 0 && raise.length === 0 && join.length === 0 && !pardon) continue;
    (quests[quest].standing ??= {})[index] = { ...(pardon ? { pardon } : {}), ...(Object.keys(rep).length ? { rep } : {}), ...(raise.length ? { raise } : {}), ...(join.length ? { join } : {}) };
  }
  // OT3-1063 (finding 087): stage -> the story globals its writer sets with it (phase-quests.json
  // `globals`: { "<index>": { set: { g: n }, add: { g: n } } }). BM_Smugglers 30's LuciusChosen,
  // TR_Blade 60's BladeFix, TR_Assassins 50's HelAss: the dialogue that follows the stage filters
  // on them, so a member credited the stage without them met an NPC with nothing to say. Only a
  // GLOB (not a script local), never a time or world global, and only when EVERY writer of the
  // stage sets it the same way (one constant, or one increment): two arms setting 1 and 2
  // (TR_Champion 20's KarrodFightStart) are a choice party credit cannot make.
  const globalRows = new Map();
  for (const s of liveSources) {
    for (const st of s.parsed.globalSets ?? []) {
      if (!quests[st.quest]) continue;
      const key = `${st.quest}:${st.index}`;
      if (!globalRows.has(key)) globalRows.set(key, []);
      const sky = (s.parsed.skies ?? []).some((k) => k.quest === st.quest && k.index === st.index && k.sky.length > 0);
      globalRows.get(key).push(new Map(st.sets.filter(([g]) => db.globals.has(g) && !TIME_GLOBALS.has(g) && !WORLD_GLOBALS.has(g) && (!NOT_CREDITED_GLOBALS.has(g) || (sky && AMBIENT_GLOBALS.has(g))))));
    }
  }
  for (const [key, rows] of globalRows) {
    const at = key.lastIndexOf(':');
    const quest = key.slice(0, at), index = key.slice(at + 1);
    const set = {}, add = {};
    for (const [g, how] of rows[0]) {
      if (!how) continue;
      const same = rows.every((r) => { const h = r.get(g); return h && (h.v ?? null) === (how.v ?? null) && (h.add ?? null) === (how.add ?? null); });
      if (!same) continue;
      if (how.v !== undefined) set[g] = how.v; else add[g] = how.add;
    }
    if (Object.keys(set).length === 0 && Object.keys(add).length === 0) continue;
    (quests[quest].globals ??= {})[index] = { ...(Object.keys(set).length ? { set } : {}), ...(Object.keys(add).length ? { add } : {}) };
  }
  for (const { quest, index, need } of stageNeeds(liveSources, quests, (g) => db.globals.has(g) && !TIME_GLOBALS.has(g) && !WORLD_GLOBALS.has(g) && !NOT_CREDITED_GLOBALS.has(g) && !ASKER_GLOBALS.has(g))) {
    ((quests[quest].globals ??= {})[index] ??= {}).need = need;
  }
  for (const { quest, index, items } of stageFound(liveSources, quests, db.actorItems)) (quests[quest].found ??= {})[index] = items;
  for (const { quest, index, fell } of stageFell(liveSources, quests)) (quests[quest].fell ??= {})[index] = fell;
  for (const { quest, index, side } of stageSides(liveSources, quests)) ((quests[quest].globals ??= {})[index] ??= {}).side = side;
  // (finding 504) quest -> the stages whose lines give different items or spells (IC29_Crusher 50's Foe-Grinder or
  // Foe-Quern by skill, IC2_Muck 15's spell of the player's choice), phase-quests.json `pick`: party credit can
  // hand on neither, and past the stage the line is gone, so it stays the member's own. Finding 2333: nor can it know which number is
  // theirs where the lines give more or less of one thing (Lassnr's five pelts or two).
  const picks = (quest, index, ids) => {
    if (ids.every((r) => r.length === ids[0].length && r.every((id) => ids[0].includes(id)))) return;
    own504(quest, index);
  };
  // OT3-1063 (finding 095): stage -> the items its writer hands the player with it (phase-quests.json
  // `items`: { "<index>": { item: n } }). B8_MeetVivec 50's Wraithguard, A1_4_MuzgobInformant 55's
  // intervention scrolls: a member credited the stage was past the line that gives them, so a quest
  // item was lost for good. Only an item EVERY writer of the stage gives (the least count), so party
  // credit never hands on more than the stage itself always gave.
  const itemRows = new Map(), itemFrom = new Map();
  for (const s of liveSources) {
    for (const st of s.parsed.itemGives ?? []) {
      if (!quests[st.quest]) continue;
      const key = `${st.quest}:${st.index}`;
      if (!itemRows.has(key)) { itemRows.set(key, []); itemFrom.set(key, []); }
      itemFrom.get(key).push(s);
      const m = new Map();
      for (const [id, n] of st.items) m.set(id, (m.get(id) ?? 0) + n);
      itemRows.get(key).push(m);
    }
  }
  for (const [key, all] of itemRows) {
    const at = key.lastIndexOf(':');
    const quest = key.slice(0, at), index = key.slice(at + 1);
    const rows = memberRows(itemFrom.get(key), quest, Number(index), all);
    picks(quest, index, rows.map((r) => [...r].map(([id, n]) => `${n} ${id}`)));
    const items = {};
    for (const id of [...rows[0].keys()].sort()) {
      if (!rows.every((r) => r.has(id))) continue;
      items[id] = Math.min(...rows.map((r) => r.get(id)));
    }
    if (Object.keys(items).length > 0) (quests[quest].items ??= {})[index] = items;
  }
  // OT3-1063 (finding 109): stage -> the spells its writer adds to and removes from the player with it
  // (phase-quests.json `spells`: { "<index>": { add: [ids], remove: [ids] } }). Divayth Fyr's potion
  // (A2_3_CorprusCure 50) removes Corprus and adds its immunities; a member credited the stage was
  // past the only line that cures, and kept Corprus for good. Only a spell EVERY writer of the stage
  // adds (or removes), as for items, and never a disease or blight added (CorprusOnPC's Corprus
  // beside A2_2_6thHouse: a kill's disease is killeffects' business, OT3-616).
  const spellRows = new Map(), spellFrom = new Map();
  for (const s of liveSources) {
    for (const st of s.parsed.spellGives ?? []) {
      if (!quests[st.quest]) continue;
      const key = `${st.quest}:${st.index}`;
      if (!spellRows.has(key)) { spellRows.set(key, []); spellFrom.set(key, []); }
      spellFrom.get(key).push(s);
      spellRows.get(key).push(st);
    }
  }
  const sick = (id) => { const t = db.spellTypes?.get(id); return t === 2 || t === 3; }; // SPEL type 2 disease, 3 blight
  for (const [key, all] of spellRows) {
    const at = key.lastIndexOf(':');
    const quest = key.slice(0, at), index = key.slice(at + 1);
    const rows = memberRows(spellFrom.get(key), quest, Number(index), all);
    picks(quest, index, rows.map((r) => [...new Set(r.add)].filter((id) => !sick(id))));
    const every = (k) => [...new Set(rows[0][k])].filter((id) => rows.every((r) => r[k].includes(id))).sort();
    const add = every('add').filter((id) => !sick(id)), remove = every('remove');
    if (add.length === 0 && remove.length === 0) continue;
    (quests[quest].spells ??= {})[index] = { ...(add.length ? { add } : {}), ...(remove.length ? { remove } : {}) };
  }
  // Finding 736: stage -> what its writer adds to the player's own numbers with it (phase-quests.json `raises`:
  // { "<index>": { "reputation": 5, "skills:mercantile": 1 } }), the least any writer of the stage gives.
  const raiseRows = new Map(), raiseFrom = new Map();
  for (const s of liveSources) {
    for (const st of s.parsed.raiseGives ?? []) {
      if (!quests[st.quest]) continue;
      const key = `${st.quest}:${st.index}`;
      if (!raiseRows.has(key)) { raiseRows.set(key, []); raiseFrom.set(key, []); }
      raiseFrom.get(key).push(s);
      raiseRows.get(key).push(st.raises);
    }
  }
  for (const [key, all] of raiseRows) {
    const at = key.lastIndexOf(':');
    const rows = memberRows(raiseFrom.get(key), key.slice(0, at), Number(key.slice(at + 1)), all);
    const raises = {};
    for (const k of Object.keys(rows[0]).sort()) if (rows.every((r) => r[k] > 0)) raises[k] = Math.min(...rows.map((r) => r[k]));
    if (Object.keys(raises).length > 0) (quests[key.slice(0, at)].raises ??= {})[key.slice(at + 1)] = raises;
  }
  // Finding 2745: a stage a line of which changes what one faction thinks of another: every line that writes it, for whom it is, and what it changes
  // (phase-quests.json `views`, core/factionviews.ts). Not where a script writes the stage as well: MoonAndStar runs again for a friend who takes their own ring.
  const viewLines = new Map(), viewShut = new Set();
  for (const s of liveSources) for (const st of s.parsed.viewGives ?? []) {
    if (!quests[st.quest]) continue;
    const key = `${st.quest}:${st.index}`;
    if (!s.info) { viewShut.add(key); continue; }
    if (!viewLines.has(key)) viewLines.set(key, []);
    const house = s.info.pcFaction ?? (s.info.pcRank >= 0 ? (s.actor && db.npcFaction?.get(s.actor)) || s.faction || undefined : undefined);
    viewLines.get(key).push({ s, row: { ...(house ? { house } : {}), views: Object.fromEntries(Object.entries(st.views).sort().map(([k, n]) => [k, [db.reactions?.get(k.split('|')[0])?.get(k.split('|')[1]) ?? 0, n]])) } });
  }
  for (const [key, all] of viewLines) {
    if (viewShut.has(key) || !all.some((x) => Object.keys(x.row.views).length > 0)) continue;
    const at = key.lastIndexOf(':'), quest = key.slice(0, at), index = key.slice(at + 1);
    const seen = new Set(), rows = memberRows(all.map((x) => x.s), quest, Number(index), all).map((x) => x.row).filter((r) => { const k = JSON.stringify(r); return !seen.has(k) && seen.add(k); });
    if (rows.some((r) => Object.keys(r.views).length > 0)) (quests[quest].views ??= {})[index] = rows;
  }
  // Finding 2686: stage -> by how much its speaker likes the player more for it (phase-quests.json `likes`: { "<index>": 10 }), the
  // least any line of the stage gives. A script's own ModDisposition has no speaker the server could name: such a stage gives none.
  const likeRows = new Map();
  for (const s of liveSources) for (const st of s.parsed.likeGives ?? []) {
    if (!quests[st.quest]) continue;
    const key = `${st.quest}:${st.index}`, row = likeRows.get(key) ?? { from: [], n: [] };
    row.from.push(s); row.n.push(s.from.startsWith('info:') ? st.likes : 0);
    likeRows.set(key, row);
  }
  for (const [key, row] of likeRows) {
    const at = key.lastIndexOf(':');
    const n = Math.min(...memberRows(row.from, key.slice(0, at), Number(key.slice(at + 1)), row.n));
    if (n > 0) (quests[key.slice(0, at)].likes ??= {})[key.slice(at + 1)] = n;
  }
  // Finding 2744: a stage one line of which gives more reputation or rank than the least above: every line that writes it, with what it asks for
  // (phase-quests.json `thanks`, core/roadgifts.ts; not where a script writes the stage as well, for who has it from there heard no line; in the order of the files, and `file`, for where a later file's line stands is not known here). HR_RescueSarethi 100: 5 and a rank for a member, nothing for a stranger or beside the Hortator talk.
  const standingRoads = new Map();
  for (const s of liveSources) {
    if (!s.info) continue;
    const own = (s.actor && db.npcFaction?.get(s.actor)) || s.faction || undefined;
    for (const st of s.parsed.standing ?? []) {
      if (!quests[st.quest]) continue;
      const rep = {}, raise = st.raise.map((f) => f ?? own).filter(Boolean);
      for (const [f, n] of st.rep) if (n > 0 && (f ?? own)) rep[f ?? own] = (rep[f ?? own] ?? 0) + n;
      const raises = Object.fromEntries(Object.entries((s.parsed.raiseGives ?? []).find((r) => r.quest === st.quest && r.index === st.index)?.raises ?? {}).filter(([, n]) => n > 0));
      const line = s.parsed.stagesSet.filter((j) => quests[j.quest]), here = line.findIndex((j) => j.quest === st.quest && j.index === st.index);
      const i = s.info, house = i.pcFaction ?? (i.pcRank >= 0 ? own : undefined);
      const road = { topic: s.dial.id, maybe: [], at: [], num: [] };
      if (house) { road.house = house; road.rank = Math.max(i.pcRank, 0) + 1; }
      for (const c of i.conds) {
        if (c.type === '4') road.at.push([c.name, Number(c.cmp), c.value]);
        else if (c.type === '2') road.num.push([c.name, Number(c.cmp), c.value]);
        else if (c.type === '1' && c.fn === '46' && own) { // the player is of the speaker's faction, or is not
          const may = [0, 1].filter((v) => [v === c.value, v !== c.value, v > c.value, v >= c.value, v < c.value, v <= c.value][Number(c.cmp)]);
          if (may.length === 1 && may[0] === 0) road.stranger = own;
          else if (may.length === 1 && !road.house) { road.house = own; road.rank = 1; }
        } else road.maybe.push([c.type, c.fn, c.cmp, c.name, c.value].join(' ').trim());
      }
      for (const [k, v] of [['who', i.actor], ['faction', i.faction], ['class', i.cls], ['cell', i.cell], ['liking', i.index > 0 ? i.index : undefined],
        ['rank', i.rank >= 0 ? i.rank : undefined], ['sex', i.sex >= 0 ? i.sex : undefined], ['line', i.actor ? undefined : i.id], ['file', i.file]]) if (v !== undefined) road.maybe.push(`${k} ${v}`);
      const before = line.slice(0, Math.max(here, 0)).filter((j) => j.quest !== st.quest).map((j) => [j.quest, j.index]);
      const key = `${st.quest}:${st.index}`;
      if (!standingRoads.has(key)) standingRoads.set(key, []);
      standingRoads.get(key).push({ s, road: { ...Object.fromEntries(Object.entries(road).filter(([, v]) => !Array.isArray(v) || v.length > 0)), ...(before.length ? { with: before } : {}),
        ...(Object.keys(rep).length ? { rep } : {}), ...(raise.length ? { raise } : {}), ...(Object.keys(raises).length ? { raises } : {}) } });
    }
  }
  const byScript = new Set(liveSources.filter((s) => !s.info).flatMap((s) => s.parsed.stagesSet.map((j) => `${j.quest}:${j.index}`)));
  for (const [key, all] of standingRoads) {
    if (byScript.has(key)) continue;
    const at = key.lastIndexOf(':'), quest = key.slice(0, at), index = key.slice(at + 1);
    const roads = memberRows(all.map((x) => x.s), quest, Number(index), all).map((x) => x.road);
    const st = quests[quest].standing?.[index], ra = quests[quest].raises?.[index];
    const count = (l, f) => (l ?? []).filter((x) => x === f).length;
    if (roads.some((r) => Object.entries(r.rep ?? {}).some(([f, n]) => n > (st?.rep?.[f] ?? 0)) || (r.raise ?? []).some((f) => count(r.raise, f) > count(st?.raise, f))
      || Object.entries(r.raises ?? {}).some(([k, n]) => n > (ra?.[k] ?? 0)))) (quests[quest].thanks ??= {})[index] = roads;
  }
  // Finding 1000: stage -> the sky its writer gives with it (phase-quests.json `sky`: { "<index>": [{ region, chances?,
  // current? }] }), only where every writer of the stage gives the same one.
  const skyRows = new Map();
  for (const s of liveSources) {
    for (const st of s.parsed.skies ?? []) {
      if (!quests[st.quest]) continue;
      const key = `${st.quest}:${st.index}`;
      if (!skyRows.has(key)) skyRows.set(key, []);
      skyRows.get(key).push(JSON.stringify(st.sky));
    }
  }
  for (const [key, rows] of skyRows) {
    if (rows[0] === '[]' || rows.some((r) => r !== rows[0])) continue;
    const at = key.lastIndexOf(':');
    (quests[key.slice(0, at)].sky ??= {})[key.slice(at + 1)] = JSON.parse(rows[0]);
  }
  for (const { quest, index, items } of stageHandIn(liveSources, quests)) (quests[quest].handIn ??= {})[index] = items; // finding 1620
  for (const [quest, row] of Object.entries(carriedGold(liveSources, quests))) quests[quest].carried = row; // finding 2685
  // OT3-1063 (finding 096): the speaker's own locals that keep an item-giving writer from being
  // said twice (Baladas Demnevanni's `givenReward`, Cunius Pelelius's `givenKey`): the writer's
  // filter wants the local at its start value and its result sets it. A member credited the stage
  // (and its items, 095) never ran that result, so their copy of the local still let the line
  // play: a second reward set. phase-quests.json `creditLocals`: { "<index>": [local names] };
  // party credit mirrors the writer's own write of them onto the credited member.
  for (const s of sources) {
    if (!s.conds || !s.result) continue;
    if (!s.parsed.itemGives?.length) continue;
    const locals = s.conds.filter((c) => c.type === '3' && c.name).map((c) => c.name);
    const setters = locals.filter((n) => new RegExp(`\\bset\\s+"?${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"?\\s+to\\b`, 'i').test(s.result));
    for (const n of localsAnsweredAbove(s.dial, s.info)) if (!setters.some((x) => x.toLowerCase() === n)) setters.push(n); // finding 789
    if (setters.length === 0) continue;
    for (const st of s.parsed.itemGives ?? []) {
      if (!quests[st.quest] || st.items.length === 0 || !quests[st.quest].items?.[st.index]) continue;
      const row = ((quests[st.quest].creditLocals ??= {})[st.index] ??= []);
      for (const n of setters) if (!row.includes(n)) row.push(n);
      row.sort();
    }
  }
  // OT3-1063 (finding 097): stage -> the quest-driver global scripts its writer starts with it
  // (phase-quests.json `scripts`: { "<index>": [script ids] }). MoonAndStar's StartScript All_Hortator
  // / All_Nerevarine at A2_6_Incarnate 50 (they write B8_All_Hortator 50 once the three Houses name
  // the character), HR_Stronghold 50's Strong_Build_Start_R (the days until the stronghold stands):
  // a member credited the stage never ran the writer, so nothing ever moved their quest on. Only a
  // client-class script that does nothing but keep its own state, write the journal and stop
  // (DRIVER_LINE). Only a script EVERY writer of the stage starts.
  // Finding 466: and one that also orders named actors about (handOnBlocker): CO_1 50's ColonyTimer,
  // without which a friend's Raven Rock never grew past its first day.
  const driverScript = (id) => handOnBlocker(id, db.scripts, classes) === null;
  const scriptRows = new Map();
  for (const src of liveSources) {
    const parsed = src.parsed;
    const byStage = new Map();
    for (const e of parsed.effects) {
      if (e.op !== 'startscript' || e.ref || !e.args[0]) continue;
      for (const st of e.stages) {
        if (!parsed.stagesSet.some((x) => x.quest === st.quest && x.index === st.index)) continue;
        const k = `${st.quest}:${st.index}`;
        if (!byStage.has(k)) byStage.set(k, new Set());
        byStage.get(k).add(e.args[0]);
      }
    }
    for (const st of parsed.stagesSet) {
      if (!quests[st.quest]) continue;
      const k = `${st.quest}:${st.index}`;
      if (!scriptRows.has(k)) scriptRows.set(k, []);
      scriptRows.get(k).push(byStage.get(k) ?? new Set());
    }
  }
  for (const [key, rows] of scriptRows) {
    const at = key.lastIndexOf(':');
    const quest = key.slice(0, at), index = key.slice(at + 1);
    const ids = [...rows[0]].filter((id) => rows.every((r) => r.has(id)) && driverScript(id)).sort();
    if (ids.length > 0) (quests[quest].scripts ??= {})[index] = ids;
  }
  const stageFor = (s) => {
    const key = `${s.quest}:${s.index}`;
    return (stages[key] ??= { quest: s.quest, index: s.index, text: '', finished: false, effects: [], undeclared: true });
  };

  // Attribute every effect (and every followed StartScript's effects) to its stages.
  for (const s of sources) {
    for (const e of s.parsed.effects) {
      if (!e.stages.length) continue;
      const list = [{ op: e.op, ref: e.ref, args: e.args, via: [] }];
      if (e.op === 'startscript' && e.args[0]) {
        const sub = effectsOf(e.args[0], s.from.startsWith('script:') ? [s.from.slice(7)] : []);
        if (sub) list.push(...sub.map((x) => startedEffect(x, e.ref)));
      }
      for (const st of e.stages) {
        const stage = stageFor(st);
        for (const x of list) {
          // A stage's own Journal call setting itself is not an effect of that stage.
          if ((x.op === 'journal' || x.op === 'setjournalindex') && x.args[0] === st.quest && Number(x.args[1]) === st.index && !x.via.length) continue;
          stage.effects.push({ op: x.op, ...(x.ref ? { ref: x.ref } : {}), args: x.args, source: s.from, ...(x.via.length ? { via: x.via } : {}) });
        }
      }
    }
  }

  // OT3-1063 (finding 394): an activator's own local written with its stage and read by another
  // script (Sotha Sil's body `state`, Almalexia's appearance): credited with the stage like 096's.
  for (const [q, byIdx] of Object.entries(activatorCreditLocals(stages, db.scripts, classes, db.placed))) {
    if (!quests[q]) continue;
    for (const [idx, names] of Object.entries(byIdx)) {
      const row = ((quests[q].creditLocals ??= {})[idx] ??= []);
      for (const n of names) if (!row.includes(n)) row.push(n);
      row.sort();
    }
  }
  // OT3-1063 (finding 396): the speaker locals a credited friend needs (votes, a wife's word, a deal).
  const infoActor = new Map(sources.filter((x) => x.actor).map((x) => [x.from, x.actor]));
  for (const [q, byIdx] of Object.entries(speakerCreditLocals(stages, infoActor, db.scripts, classes, db.placed))) {
    if (!quests[q]) continue;
    for (const [idx, names] of Object.entries(byIdx)) {
      const row = ((quests[q].creditLocals ??= {})[idx] ??= []);
      for (const n of names) if (!row.includes(n)) row.push(n);
      row.sort();
    }
  }
  // Finding 786: the local that keeps a shrine from paying twice.
  for (const [q, byIdx] of Object.entries(scriptCreditLocals(db.scripts, classes, db.placed))) {
    if (!quests[q]) continue;
    for (const [idx, names] of Object.entries(byIdx)) {
      const row = ((quests[q].creditLocals ??= {})[idx] ??= []);
      for (const n of names) if (!row.includes(n)) row.push(n);
      row.sort();
    }
  }
  choicesAndChains(db, quests, stages);

  // Eligibility and kind: from the INFOs (any DIAL) whose result sets the quest's first stage.
  const firstSetters = new Map();
  for (const dial of db.dials.values()) {
    for (const info of dial.infos.values()) {
      if (!info.result) continue;
      for (const st of parseScript(info.result).stagesSet) {
        const q = quests[st.quest];
        if (!q || st.index !== q.stages[0]) continue;
        if (!firstSetters.has(st.quest)) firstSetters.set(st.quest, []);
        firstSetters.get(st.quest).push({ dial: dial.id, info });
      }
    }
  }
  for (const [qid, setters] of firstSetters) {
    const q = quests[qid];
    const el = { givers: [], factions: [], minRank: null, cells: [], requires: [], globals: [] };
    const add = (arr, v) => { if (v !== undefined && v !== null && !arr.includes(v)) arr.push(v); };
    for (const { dial, info } of setters) {
      add(el.givers, info.actor ?? `topic:${dial}`);
      add(el.factions, info.faction);
      if (info.pcFaction) add((el.pcFactions ??= []), info.pcFaction); // the PLAYER must be in it
      if (info.faction && info.rank >= 0) el.minRank = el.minRank === null ? info.rank : Math.min(el.minRank, info.rank);
      add(el.cells, info.cell);
      for (const c of info.conds) {
        const cmp = ['==', '!=', '>', '>=', '<', '<='][Number(c.cmp)] ?? '?';
        if (c.type === '4' && c.name !== qid) add(el.requires, `${c.name}${cmp}${c.value}`);
        if (c.type === '2') add(el.globals, `${c.name}${cmp}${c.value}`);
      }
    }
    q.eligibility = el;
  }
  // OT3-504 (solvability #8): UNSEEN SETTERS. A first stage no dialogue result sets is usually set
  // by a script (a death, a trigger, an item's OnActivate); those quests had no eligibility at all
  // (82 of 758 on the retail files). The scripts that set it are named as its givers.
  for (const s of sources) {
    if (!s.from.startsWith('script:')) continue;
    for (const st of s.parsed.stagesSet) {
      const q = quests[st.quest];
      if (!q || st.index !== q.stages[0] || firstSetters.has(st.quest)) continue;
      q.eligibility.givers ??= [];
      if (!q.eligibility.givers.includes(s.from)) q.eligibility.givers.push(s.from);
      q.eligibility.setBy = 'script';
    }
  }
  // Kind, for every quest (a quest with no dialogue setter was always 'side', so half the main
  // quest's kill stages were side quests). The journal id's prefix is the authority; the setter's
  // SPEAKER faction is only a fallback: a Hortator book handed over by a Redoran councillor is the
  // main quest, and a Telvanni quest given by a Temple priest is Telvanni's (34 of 758 tagged,
  // every Fighters/Mages/Thieves Guild and House quest untagged, before).
  for (const [qid, q] of Object.entries(quests)) {
    const el = q.eligibility ?? {};
    const faction = factionOfQuest(qid) ?? el.pcFactions?.[0] ?? (MAIN_QUEST.test(qid) ? undefined : el.factions?.[0]);
    q.kind = MAIN_QUEST.test(qid) ? 'main' : faction ? 'faction' : 'side';
    if (q.kind === 'faction') q.faction = faction;
  }

  // Phase keys per cell: a stage touches a cell when one of its effects names a ref placed there,
  // or names the cell directly (PositionCell / PlaceItemCell / ModRegion-style cell args).
  const cellTable = {};
  const touch = (cellKey, stageKey) => {
    const c = db.cells.get(cellKey);
    const e = (cellTable[cellKey] ??= { name: c?.name ?? cellKey, phaseKeys: [] });
    if (!e.phaseKeys.includes(stageKey)) e.phaseKeys.push(stageKey);
  };
  for (const [key, st] of Object.entries(stages)) {
    for (const e of st.effects) {
      const ids = [e.ref, ...(e.op === 'placeitemcell' || e.op === 'additem' || e.op === 'placeatpc' || e.op === 'placeatme' ? [e.args[0]] : [])];
      for (const id of ids) if (id) for (const ck of db.refCells.get(id) ?? []) touch(ck, key);
      if (e.op === 'positioncell') { const cn = e.args[e.args.length - 1]; if (cn && db.cells.has(cn)) touch(cn, key); }
      if (e.op === 'placeitemcell') { const cn = e.args[1]; if (cn && db.cells.has(cn)) touch(cn, key); }
    }
  }
  for (const c of Object.values(cellTable)) c.phaseKeys.sort();

  // OT3-164: stages reached through an actor's death. Three sources: an INFO whose filter is
  // `Dead <actor>` at least one and whose result sets a stage; a script whose GetDeadCount
  // condition encloses a Journal call; and an actor's own local script's OnDeath block.
  const storyKills = {};
  // Finding 1273: `asks`: the least stage of its quest at which somebody asks after the death. Not `from`: a death counted
  // by GetDeadCount is there whenever it happened, so an early kill is not lost; the quest only does not want it yet.
  // Finding 1470: `n`: how many must be dead (`Dead <actor>` >= 5), where it is more than one.
  // Finding 1008: `place`: the stage is written only for a player who stands there. One road that asks for no place is enough.
  // Finding 2096: `road`: the first and the last stage at which this line asks; none: it asks whenever the death was.
  const roads = new Map(); // row -> its roads
  const addKill = (actor, quest, index, source, from, asks, place, n = 1, by = undefined, road = undefined) => {
    const list = (storyKills[actor] ??= []);
    const had = list.find((k) => k.quest === quest && k.index === index);
    const row = (k) => (roads.get(k) ?? roads.set(k, []).get(k)).push(road ?? [0, Infinity]);
    if (had) row(had);
    if (!had) { list.push({ quest, index, source, ...(from !== undefined ? { from } : {}), ...(asks > 0 ? { asks } : {}), ...(place ? { place } : {}), ...(n > 1 ? { n } : {}), ...(by ? { by } : {}) }); row(list.at(-1)); return; }
    if (had.by !== by) delete had.by;
    if (had.place !== place) delete had.place;
    if (had.from !== undefined && !(from >= had.from)) { if (from === undefined) delete had.from; else had.from = from; } // the easiest road to the stage
    if (had.n > n) { if (n > 1) had.n = n; else delete had.n; }
    if (had.asks !== undefined && !(asks >= had.asks)) { if (asks > 0) had.asks = asks; else delete had.asks; }
  };
  const asksOf = (info, quest) => Math.max(0, ...info.conds.filter((c) => c.type === '4' && c.name === quest && c.value !== null)
    .map((c) => (c.cmp === '0' || c.cmp === '3' ? c.value : c.cmp === '2' ? c.value + 1 : 0)));
  const roadOf = (info, quest) => info.conds.filter((c) => c.type === '4' && c.name === quest && c.value !== null).reduce(([lo, hi], { cmp, value: v }) => [
    Math.max(lo, cmp === '0' || cmp === '3' ? v : cmp === '2' ? v + 1 : 0), Math.min(hi, cmp === '0' || cmp === '5' ? v : cmp === '4' ? v - 1 : Infinity)], [0, Infinity]);
  for (const dial of db.dials.values()) {
    for (const info of dial.infos.values()) {
      if (!info.result) continue;
      const dead = info.conds.filter((c) => {
        if (c.type !== '6' || !c.name || c.value === null) return false;
        const cmp = Number(c.cmp), v = c.value;
        return (cmp === 0 && v >= 1) || (cmp === 1 && v === 0) || (cmp === 2 && v >= 0) || (cmp === 3 && v >= 1);
      }).map((c) => ({ a: c.name, n: Number(c.cmp) === 2 ? c.value + 1 : Number(c.cmp) === 1 ? 1 : c.value }));
      const from = `info:${dial.id}:${info.id}`;
      for (const st of parseScript(info.result).stagesSet) for (const { a, n } of dead) addKill(a, st.quest, st.index, from, undefined, asksOf(info, st.quest), undefined, n, undefined, roadOf(info, st.quest));
      // OT3-1063 finding 230: a Dead-gated question (`Choice "..." n ...`) reaches the stages its
      // answers write: the INFOs of the same topic and speaker filtered on one of its values
      // (HR_GuardGuarHerds 50: Drulene Falen's bandits). Missed, the targets were open-world mobs.
      if (dead.length) for (const st of choiceAnswerStages(dial, info)) for (const { a, n } of dead) addKill(a, st.quest, st.index, from, undefined, asksOf(info, st.quest), undefined, n, undefined, roadOf(info, st.quest));
      for (const k of killStages(info.result)) addKill(k.actor, k.quest, k.index, from, undefined, asksOf(info, k.quest), undefined, k.n, undefined, roadOf(info, k.quest));
    }
  }
  const lateDeaths = new Map(); // actor -> what its own OnDeath writes only from a stage on (finding 2094)
  for (const [id, text] of db.scripts) if (/\bondeath\b/i.test(text)) for (const obj of db.attached.get(id) ?? []) {
    const rows = killStages(text, obj).filter((k) => k.actor === obj && k.from !== undefined);
    if (rows.length) lateDeaths.set(obj, rows);
  }
  for (const [id, text] of db.scripts) {
    // Finding 2094: a stage that the last of a group to fall writes (Toralf and his five, CO_13a 40: each script asks for its own OnDeath and
    // counts the others) keeps the `from` of that OnDeath for all of them: who sees them dead before stage 30 never gets it.
    const sameEnd = (k, rows) => rows?.find((g) => g.quest === k.quest && g.index === k.index);
    const group = (db.attached.get(id) ?? []).flatMap((obj) => lateDeaths.get(obj) ?? []);
    for (const k of killStages(text)) {
      const last = sameEnd(k, group);
      addKill(k.actor, k.quest, k.index, `script:${id}`, last && sameEnd(k, lateDeaths.get(k.actor)) ? last.from : undefined, undefined, undefined, k.n);
    }
    for (const obj of db.attached.get(id) ?? []) {
      for (const k of killStages(text, obj)) if (k.actor === obj) addKill(k.actor, k.quest, k.index, `script:${id}`, k.from, undefined, k.place, k.n);
      // Finding 1619: the script of a thing in the player's hand that watches somebody else die (da_forkScript: "netch_giant_unique"->OnDeath).
      // Only who has that thing hears of it (`by`): for everybody else beside them the death writes nothing.
      if (!db.actorIds.has(obj)) for (const [, who] of text.matchAll(/"([^"]+)"\s*->\s*ondeath\b/gi)) {
        const own = text.replaceAll(new RegExp(`"${who.replace(/[^\w ]/g, '\\$&')}"\\s*->\\s*(?=ondeath\\b)`, 'gi'), '');
        for (const k of killStages(own, who.toLowerCase())) if (k.actor === who.toLowerCase()) addKill(k.actor, k.quest, k.index, `script:${id}`, k.from, undefined, k.place, k.n, obj);
      }
    }
  }
  // Finding 2595: `sure`: the actor's own script writes this stage at every death (sureDeaths), so who killed them and has it not never had it read.
  for (const [id, text] of db.scripts) if (/\bondeath\b/i.test(text)) for (const obj of db.attached.get(id) ?? []) for (const [quest, index] of sureDeaths(text)) {
    const row = storyKills[obj]?.find((k) => k.quest === quest && k.index === index);
    if (row) row.sure = true;
  }
  for (const list of Object.values(storyKills)) list.sort((a, b) => a.quest.localeCompare(b.quest) || a.index - b.index);
  // Finding 2096: `mute`: the stages on the way at which nobody asks after the death (Gamin Girith, CO_3 35: Falco asks at 10 only, and at 20 the
  // quest needs Gamin's own word; Hecerinde: Habasi asks at 5 and from 50 on).
  for (const list of Object.values(storyKills)) for (const k of list) {
    const q = quests[k.quest];
    const mute = [...(q?.stages ?? []), ...(q?.unlisted ?? [])].filter((i) => i > 0 && i >= (k.asks ?? 0) && i < k.index && !q.branches.includes(i) && !roads.get(k).some(([lo, hi]) => lo <= i && i <= hi));
    if (mute.length > 0) k.mute = mute.sort((x, y) => x - y);
  }
  // Finding 1288: an end of the quest that a script writes at this death (Graring, CO_8 100 and 150), past an end that does not need
  // it (60): the quest failed. `byDeath` has those a line of dialogue writes.
  for (const list of Object.values(storyKills)) for (const k of list) {
    const ends = quests[k.quest]?.branches ?? [];
    // Finding 1008: or one past what the same script writes in its one place (Garding: 70 in the pit, 200 anywhere else).
    const better = (o) => o < k.index && !list.some((x) => x.quest === k.quest && x.index === o);
    if (k.source.startsWith('script:') && ends.includes(k.index) && (ends.some(better)
      || (!k.place && list.some((x) => x.place && x.quest === k.quest && x.source === k.source && x.index < k.index)))) k.fails = true;
  }
  // Finding 2332: `harm`: such an end (a line's or a script's) that gives nothing, while a stage no death writes is still ahead and gives something
  // (TT_CuringTouch 200, Lette is dead; 100, cured). Not an order carried out (IL_WidowLand 120 is paid), nor where there is nothing better (Kjeld).
  const byADeath = new Set(Object.values(storyKills).flatMap((l) => l.map((k) => `${k.quest}:${k.index}`)));
  for (const list of Object.values(storyKills)) for (const k of list) {
    const q = quests[k.quest];
    if (!q || q.branches.length === 0 || (!k.fails && !q.byDeath?.includes(k.index))) continue;
    const gives = (i) => q.standing?.[i] !== undefined || q.items?.[i] !== undefined || q.globals?.[i] !== undefined || q.pick?.includes(i) === true;
    const better = (i) => i > Math.max(k.asks ?? 0, k.from ?? 0) && i >= Math.min(...q.branches) && !byADeath.has(`${k.quest}:${i}`) && gives(i);
    if (!gives(k.index) && [...q.stages, ...(q.unlisted ?? [])].some(better)) k.harm = true;
  }

  const refTables = refEffects(db, sources, effectsOf, startedEffect, analysis, globalNames, storyKills, report);
  // Finding 500: a kill that only a reward asks for (no stage), so that its death is a storied one too
  // (content-table.ts hasKillStage). Added after refEffects: a reward is no stage of any quest.
  for (const [id, text] of db.scripts) {
    if (!db.attached.get(id)?.length) continue;
    for (const k of killStages(text, undefined, true)) {
      if (k.reward && !storyKills[k.actor]) storyKills[k.actor] = [{ reward: k.reward, source: `script:${id}` }];
    }
  }
  // Finding 502: the writers that can run; a stage only abandoned scripts write keeps them.
  const liveWriters = Object.fromEntries(Object.entries(refTables.effects?.writers ?? {})
    .map(([k, ws]) => { const live = ws.filter(runs); return [k, live.length ? live : ws]; }));
  // OT3-1063 (finding 108): the stages only a sleeper's dream writes (phase-quests.json `dreams`).
  const dreams = sleepStages(liveWriters, db.scripts, db.attached, db.placed, classes);
  for (const [q, list] of Object.entries(dreams)) {
    const row = Object.entries(quests).find(([id]) => id.toLowerCase() === q)?.[1];
    if (row) row.dreams = list;
  }
  report.dreamStages = Object.values(dreams).reduce((n, l) => n + l.length, 0);
  // OT3-1063 (finding 110): the stages only a vampire's or werewolf's own body state writes (`body`).
  const infoByKey = new Map();
  for (const dial of db.dials.values()) for (const info of dial.infos.values()) infoByKey.set(`info:${dial.id}:${info.id}`, info);
  const body = bodyStateStages(liveWriters, db.scripts, (k) => infoByKey.get(k));
  for (const [q, list] of Object.entries(body)) {
    const row = Object.entries(quests).find(([id]) => id.toLowerCase() === q)?.[1];
    if (row) row.body = list;
  }
  report.bodyStages = Object.values(body).reduce((n, l) => n + l.length, 0);
  // OT3-1063 (finding 111): the stages whose writer is moved elsewhere by the same write (`journey`).
  const journey = teleportStages(liveWriters, db.scripts, (k) => infoByKey.get(k));
  for (const [q, list] of Object.entries(journey)) {
    const row = Object.entries(quests).find(([id]) => id.toLowerCase() === q)?.[1];
    if (row) row.journey = list;
  }
  // Finding 467: and the ones that start an engine only the writer can run, in the same `journey` list.
  const engine = ownEngineStages(refTables.effects?.writers, db.scripts, classes, db.globals, (k) => infoByKey.get(k));
  for (const [q, list] of Object.entries(engine)) {
    const row = Object.entries(quests).find(([id]) => id.toLowerCase() === q)?.[1];
    if (row) row.journey = [...new Set([...(row.journey ?? []), ...list])].sort((a, b) => a - b);
  }
  // Finding 468: the stages a character's own running day timer writes (`clock`: { "<index>": script }; '*': finding 1290).
  const endsAt = new Set(Object.values(stages).filter((s) => s.finished).map((s) => `${s.quest.toLowerCase()}:${s.index}`));
  const clock = clockStages(refTables.effects?.writers, db.scripts, db.attached, (q, i) => endsAt.has(`${q}:${i}`));
  for (const [q, rows] of Object.entries(clock)) {
    const row = Object.entries(quests).find(([id]) => id.toLowerCase() === q)?.[1];
    if (row) row.clock = rows;
  }
  // Finding 473: the endings different answers lead to, nested questions included (`endings`).
  for (const [q, groups] of Object.entries(alternativeEndings(db, quests))) quests[q].endings = groups;
  // Finding 472: the actors whose deaths a speaker's own script counts for its journal lines (`ownDeaths`).
  const counted = ownDeaths(db, storyKills);
  for (const [q, list] of Object.entries(counted)) {
    const row = Object.entries(quests).find(([id]) => id.toLowerCase() === q)?.[1];
    if (row) row.ownDeaths = list;
  }
  report.ownDeaths = counted;
  report.clockStages = Object.values(clock).reduce((n, r) => n + Object.keys(r).length, 0);
  report.ownEngineStages = Object.fromEntries(Object.entries(engine));
  // Finding 501: and a vow the next greeting of anybody breaks, in the same `journey` list.
  for (const [q, list] of Object.entries(vowStages(db.dials, quests))) {
    const row = Object.entries(quests).find(([id]) => id.toLowerCase() === q)?.[1];
    if (row) row.journey = [...new Set([...(row.journey ?? []), ...list])].sort((a, b) => a - b);
  }
  // Finding 1287: and the stages whose next line can only be said in the same talk; finding 2588: and a cue of one's own.
  for (const [q, list] of [...Object.entries(SAME_TALK_STAGES), ...Object.entries(OWN_CUE_STAGES)]) {
    const row = Object.entries(quests).find(([id]) => id.toLowerCase() === q)?.[1];
    if (row) row.journey = [...new Set([...(row.journey ?? []), ...list.filter((i) => row.stages?.includes(i))])].sort((a, b) => a - b);
  }
  // Finding 1851: and the ones that say the writer went wrong (`slips`).
  // Finding 1856. After `choices` and `branches`, which it reads.
  const onlyFor = {}; // finding 2292
  for (const [q, rows] of Object.entries(otherRoads(db, liveSources, quests, onlyFor))) quests[q].roads = rows;
  for (const [q, rows] of Object.entries(onlyFor)) quests[q].onlyFor = rows;
  for (const q of new Set([...Object.keys(SLIP_STAGES), ...Object.keys(REFUSED_STAGES)])) {
    const list = [...(REFUSED_STAGES[q] ?? []), ...(SLIP_STAGES[q] ?? [])];
    const row = Object.entries(quests).find(([id]) => id.toLowerCase() === q)?.[1];
    const has = list.filter((i) => row?.stages?.includes(i) || row?.unlisted?.includes(i));
    if (has.length) row.slips = has;
  }
  report.journeyStages = Object.values(journey).reduce((n, l) => n + l.length, 0);
  // OT3-359: the blind spots, as counts (docs/KNOWN-LIMITS-V2.md lists what each one means in play).
  report.blindSpots = blindSpots(db, sources, report, quests);
  // OT3-272: the content lock of each phase-relevant ref (the server's default for "unlocked by a quest").
  const locks = phaseLocks(db.placed, refTables.refs);
  report.locks = { phaseLocked: Object.values(locks).reduce((n, c) => n + Object.keys(c).length, 0),
    allLocked: [...db.placed.values()].filter(contentLocked).length };
  const positions = refPositions(db.placed, db.kinds, db.organic);
  report.refPositions = { cells: Object.keys(positions).length, refs: Object.values(positions).reduce((n, c) => n + Object.keys(c).length, 0) };
  const loot = organicLoot(db.placed, db.organic, db.contItems, db.levItems, db.actorItems); // OT3-1607 (finding 137)
  report.organicLoot = { conts: Object.keys(loot.conts).length, lists: Object.keys(loot.lists).length,
    refs: Object.values(loot.refs).reduce((n, c) => n + Object.keys(c).length, 0),
    restockActors: Object.keys(loot.restock).length, restockRefs: Object.values(loot.restockRefs).reduce((n, c) => n + Object.keys(c).length, 0) };
  const actors = actorHomes(db.placed, db.actorIds); // OT3-1063 (finding 048)
  report.actorHomes = Object.values(actors).reduce((n, c) => n + Object.keys(c).length, 0);
  const victims = victimRefs(db.placed, storyKills, db.actorIds); // finding 1802
  report.victimRefs = Object.values(victims).reduce((n, c) => n + Object.keys(c).length, 0);
  const evidence = evidenceChests(db.placed); // OT3-574
  report.evidenceChests = Object.values(evidence).reduce((n, c) => n + Object.keys(c).length, 0);
  // OT3-780, and the other NPCs whose dialogue lowers a bounty (OT3-1063 finding 052).
  const memberReadRefs = memberReads(db.placed, db.scripts, classes); // finding 117 (OT3-1580)
  report.memberReads = Object.values(memberReadRefs).reduce((n, c) => n + Object.keys(c).length, 0);
  const memberWriteRefs = memberWrites(db.placed, db.scripts, classes, db.dials); // finding 130 (OT3-1594)
  const contReads = containerReads(db.placed, db.scripts, classes, db.kinds); // finding 498 (OT3-1882)
  report.containerReads = Object.values(contReads).reduce((n, c) => n + Object.keys(c).length, 0);
  const clientLocals = clientLocalRefs(db.placed, classes); // finding 185
  report.clientLocalRefs = Object.values(clientLocals).reduce((n, c) => n + Object.keys(c).length, 0);
  report.memberWrites = Object.values(memberWriteRefs).reduce((n, w) => n + Object.values(w).reduce((m, c) => m + Object.keys(c).length, 0), 0);
  const guards = guardRefs(db.placed, fineNpcs(db.dials, db.guardNpcs, db.npcClass, db.npcFaction));
  report.guardRefs = Object.values(guards).reduce((n, c) => n + Object.keys(c).length, 0);
  const blessings = blessingRefs(db.placed, db.scripts, db.attached, db.kinds); // OT3-945
  report.blessingRefs = Object.values(blessings).reduce((n, c) => n + Object.keys(c).length, 0);
  const menuWaits = menuLocalRefs(db.placed, db.scripts, db.attached); // finding 171
  const statRaises = statRaiseRefs(db.placed, db.scripts, db.attached, db.kinds); // finding 192
  report.statRaiseRefs = Object.values(statRaises).reduce((n, c) => n + Object.keys(c).length, 0);
  report.menuLocalRefs = Object.values(menuWaits).reduce((n, c) => n + Object.keys(c).length, 0);
  const speakers = speakerRefs(db.placed, db.dials); // OT3-951
  const sales = dialogueSales(db.dials); // finding 193
  const talk = storyTalk(db.dials, quests, db.scripts, db.attached); // finding 1180
  const parts = storyParts(db.dials, db.scripts, db.attached, storyKills, talk); // finding 2552
  report.storyParts = Object.keys(parts).length;
  const mouths = storyMouths(db.scripts, db.attached, talk); // finding 2743
  report.storyMouths = Object.keys(mouths).length;
  const gifts = followGifts(db.placed, db.dials, db.scripts); // finding 1431
  report.followGifts = gifts.gives.length;
  report.storyTalk = Object.keys(talk).length;
  report.dialogueSales = Object.keys(sales).length;
  report.speakerRefs = Object.values(speakers).reduce((n, c) => n + Object.keys(c).length, 0);
  const souls = refSouls(db.placed); // OT3-974
  report.refSouls = Object.values(souls).reduce((n, c) => n + Object.keys(c).length, 0);
  const dear = dearRefs(db.placed, db.values); // finding 2511
  report.dearRefs = Object.values(dear).reduce((n, c) => n + Object.keys(c).length, 0);
  const kept = keptClicks(db.placed, db.kinds, db.scripts, db.attached); // finding 2411
  report.keptClicks = Object.values(kept).reduce((n, c) => n + Object.keys(c).length, 0);
  const stashes = stashChests(db.placed, db.kinds, db.organic, db.emptyConts); // OT3-179
  report.stashChests = Object.values(stashes).reduce((n, c) => n + Object.keys(c).length, 0);
  // OT3-716: the guild member stashes ride the same table, as {id, faction, rank}; a rented room's
  // chest (a record id string) wins a ref both rules pick.
  const guild = guildStashes(db.placed, db.kinds, db.organic, db.emptyConts, db.interiors, db.scripts);
  report.guildStashes = Object.values(guild).reduce((n, c) => n + Object.keys(c).length, 0);
  for (const [cell, rows] of Object.entries(guild)) stashes[cell] = { ...rows, ...stashes[cell] };
  // OT3-616: every GLOB's value in the content (lowercased id -> number, the last file's wins): what
  // an engine holds for a global its character never wrote. The server sends a client back to it
  // when it refuses a write of a global the character has no stored value for (core/quests.ts).
  const globalDefaults = Object.fromEntries([...db.globals].filter(([, v]) => Number.isFinite(v)).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  report.globalDefaults = Object.keys(globalDefaults).length;
  return { cells: cellTable, quests, stages, scriptClasses: classes, storyKills, refs: refTables.refs, refEffects: refTables.effects, locks, positions, organicLoot: loot, actors, victims, evidence, guards, memberReads: memberReadRefs, memberWrites: memberWriteRefs, containerReads: contReads, clientLocals, blessings, menuWaits, statRaises, sales, talk, parts, mouths, gifts, speakers, souls, dear, kept, stashes, globalDefaults, report };
}

/*
 * OT3-264: every reference effect (REF_OPS) reachable from a quest, its target, its stages, and
 * the per-cell table of PHASE-RELEVANT refs: the placed references any quest can change.
 *
 * Target. An explicit `id->` names the object (`player` = a character effect, kept but marked
 * `character` and never a ref). Without one: a dialogue result acts on the INFO's speaker (its
 * actor filter; none -> unresolved "info-no-actor"); a script's own statement acts on the objects
 * the script is attached to, every `x->StartScript` target of it, and, for a bare StartScript,
 * the starter's own objects (none of these -> "script-no-object": a global/startup script).
 * An effect reached through `x->StartScript` acts on x; through a bare StartScript, on the root's
 * implicit object.
 * A target id with no placed reference is "not-placed" (spawned, levelled, or a typo).
 *
 * Stages: an effect's stages are the ones parseScript attributes (enclosing GetJournalIndex
 * conditions, same-block Journal calls, carried by StartScript), plus, for a kill, the stages
 * story-kills reaches through that actor's death. Effects with no stage are kept in
 * `unattributed` (they still make a ref phase-relevant when they are quest-reachable).
 *
 * Quest-reachable (the chosen definition, "questGlobal"): the effect has a stage, or its root is
 * a dialogue result, or its root script (or a script that StartScripts it, transitively) is
 *   - started from a dialogue result, or
 *   - reads/sets the journal (GetJournalIndex / Journal / SetJournalIndex / AddTopic), or
 *   - reads/sets a QUEST global: a GLOB that some dialogue result or journal script sets
 *     (time/world globals excluded).
 * (MournWeather excluded, see AMBIENT_GLOBALS). Not every story global: Random100, PCRace, the werewolf/vampire globals and the like are read
 * by ambient scripts and are not quest state. The report counts the alternatives (staged,
 * dialogue, journal, questGlobal, storyGlobal, all) so the choice can be reviewed.
 */
// MournWeather is Mournhold's weather (set by the weather machine, which also reads the journal);
// what follows it (dead/live trees) is weather, shared like the WORLD_GLOBALS, not quest state.
const AMBIENT_GLOBALS = new Set(['mournweather']);
const DEFINITIONS = ['staged', 'dialogue', 'journal', 'questGlobal', 'storyGlobal', 'all'];
const CHOSEN = 'questGlobal';

// OT3-359: what the tables cannot see. Statements are counted per command over every script and
// dialogue result (a command with no table entry changes the shared world on the first player that
// runs it); the rest come from the report and the quest table. `levelled` = PlaceAtPC/PlaceAtMe
// spawn runtime refs that no table can name.
const UNCAPTURED_CMDS = ['rotate', 'setangle', 'playgroup', 'modregion', 'placeatpc', 'placeatme', 'setscale', 'setwind'];
function blindSpots(db, sources, report, quests) {
  const statements = Object.fromEntries(UNCAPTURED_CMDS.map((c) => [c, 0]));
  for (const src of sources) {
    const text = src.result ?? db.scripts.get(src.from.replace(/^script:/, '')) ?? '';
    for (const line of text.split(/\r?\n/)) {
      const body = stripComment(line).trim().replace(/^("[^"]*"|[^\s"]+?)\s*->\s*/, '').toLowerCase();
      const cmd = body.match(/^(?:if\s+|elseif\s+|while\s+)?([a-z]+)/)?.[1];
      if (cmd && cmd in statements) statements[cmd]++;
    }
  }
  const qs = Object.values(quests);
  const re = report.refEffects ?? {};
  return {
    statementsWithoutTables: statements,
    quests: { total: qs.length, factionTagged: qs.filter((q) => q.kind === 'faction').length, main: qs.filter((q) => q.kind === 'main').length,
      scriptSet: qs.filter((q) => q.eligibility?.setBy === 'script').length, noSetter: qs.filter((q) => !q.eligibility?.givers?.length).length },
    unresolvedTargets: re.unresolved?.total ?? 0,
    unresolvedByReason: re.unresolved?.byReason ?? {},
    unattributedEffects: re.unattributed ?? 0,
    unattributedJournalGated: re.unattributedJournalGated ?? 0,
    unattributedGlobalsGated: (re.unattributed ?? 0) - (re.unattributedJournalGated ?? 0),
    startScriptUnresolved: report.unresolved.length,
    loadOrder: 'the files given on the command line only (the server\'s own mods are not scanned unless listed)',
  };
}

function refEffects(db, sources, effectsOf, startedEffect, analysis, globalNames, storyKills, report) {
  // Script-level reach sets, each closed over StartScript.
  const close = (roots) => {
    const out = new Set(roots), q = [...roots];
    while (q.length) for (const t of analysis.get(q.shift())?.starts ?? []) if (db.scripts.has(t) && !out.has(t)) { out.add(t); q.push(t); }
    return out;
  };
  const infoAnalyses = sources.filter((s) => s.result).map((s) => analyzeScript(s.result, globalNames));
  const fromDialogue = infoAnalyses.flatMap((a) => a.starts).filter((t) => db.scripts.has(t));
  const journalScripts = [...analysis].filter(([, a]) => a.readsPlayer.includes('journal')).map(([id]) => id);
  const questGlobals = new Set([...infoAnalyses.flatMap((a) => a.globalsWritten), ...journalScripts.flatMap((id) => analysis.get(id).globalsWritten)].filter((g) => isStoryGlobal(g) && !AMBIENT_GLOBALS.has(g)));
  const touches = (pred) => [...analysis].filter(([, a]) => [...a.globalsRead, ...a.globalsWritten].some(pred)).map(([id]) => id);
  const reach = {};
  reach.dialogue = close(fromDialogue);
  reach.journal = close([...reach.dialogue, ...journalScripts]);
  // OT3-1429 (s1185): A SCRIPT THAT SHOWS OR HIDES A REF BY THE PLAYER'S FACTION STANDING. The
  // rival Great House lords (bandenIndarysScript: "if GetPCRank Redoran == -1 Enable else Disable";
  // Raynasa Rethan's, Reynel Uvirith's, the Telvanni menhir's) read the character's rank, which is
  // per character like a quest global, but no global or journal reached them: the ref was no phase
  // ref, and the first toggle (a Redoran's) became the shared row, so a Telvanni friend found
  // Indarys Manor's lord gone. Faction reads count as quest state for the effects of that script.
  const FACTION_READS = new Set(['pc-func:getpcrank', 'pc-func:pcexpelled', 'pc-func:getpcfacrep', 'pc-func:pcjoinfaction',
    'dead-count', 'member-gate', 'mirror-gate', 'talk-gate', 'ambush', 'own-way']); // talk-gate: finding 641 (a freed slave leaves); mirror-gate: finding 162 (OT3-1636): a self-toggle mirroring a phase ref (Baro's ship) // finding 053 (OT3-1577): a death-gated self-disable (the Telvanni Mouths) is per character too
  const factionScripts = [...analysis].filter(([, a]) => a.readsPlayer.some((r) => FACTION_READS.has(r))).map(([id]) => id);
  reach.questGlobal = close([...reach.journal, ...touches((g) => questGlobals.has(g)), ...factionScripts]);
  // Finding 632: A REF ANOTHER QUEST REF'S LOCAL SHOWS. Raven Rock's second and third spriggan read
  // `"bm_spriggan_co1".deathvar` and nothing of the player's, so they were no phase refs although the
  // first one is: the simulator kept both standing for everyone and one kill took them from everyone.
  // A player-run script that shows or hides its own object by a local of an object such a script
  // keeps belongs to the same quest; repeated until nothing is added (co3 waits for co2).
  const gatedShows = [...db.scripts].filter(([id]) => (db.attached.get(id) ?? []).length > 0 && analysis.get(id)?.readsPlayer.length > 0)
    .map(([id, text]) => [id, shownByMember(text)]).filter(([, on]) => on.length > 0);
  const keptBy = (obj) => [...reach.questGlobal].some((id) => (db.attached.get(id) ?? []).includes(obj));
  for (let grew = true; grew;) {
    grew = false;
    for (const [id, on] of gatedShows) if (!reach.questGlobal.has(id) && on.some(keptBy)) { reach.questGlobal.add(id); grew = true; }
  }
  reach.storyGlobal = close([...reach.questGlobal, ...touches(isStoryGlobal)]);
  // OT3-514: A LOCK A SCRIPT KEEPS FOR ONE CHARACTER. A script that WRITES a per-character (story)
  // global and locks/unlocks a ref is keeping that lock in step with the character's state: the
  // publicans' Pub_* scripts set Rent_<inn> (the bed's ownership flag) and `"Rent_<inn>_Door"->Unlock`
  // the rented room, and Lock it again when the rental ends. Rent_* is set by no dialogue result
  // or journal script, so the questGlobal rule never reached them and the door stayed shared: one
  // renter opened the room for everyone. Only lock/unlock: the other ops of such scripts keep the
  // questGlobal rule (a script that merely READS a story global, Random100 and the like, is not this).
  const keepsLock = close([...analysis].filter(([, a]) => a.globalsWritten.some((g) => isStoryGlobal(g) && !AMBIENT_GLOBALS.has(g))).map(([id]) => id));
  const lockOwned = (def, inst) => (def === 'questGlobal' || def === 'storyGlobal') && (inst.op === 'lock' || inst.op === 'unlock')
    && inst.root.startsWith('script:') && keepsLock.has(inst.root.slice(7));
  const reachable = (def, inst) => def === 'all' || inst.stages.length > 0 ||
    (def !== 'staged' && (inst.root.startsWith('info:') || reach[def].has(inst.root.slice(7)))) || lockOwned(def, inst);

  // The objects a script runs on: attached to, `x->StartScript S` targets, and for a bare
  // StartScript the starter's own objects (an INFO's speaker, a script's objects), transitively.
  const targetedBy = new Map(), bareFrom = new Map();
  const push = (m, k, v) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(v); };
  for (const s of sources) for (const e of s.parsed.effects) {
    if (e.op !== 'startscript' || !e.args[0]) continue;
    if (e.ref) push(targetedBy, e.args[0], e.ref); else push(bareFrom, e.args[0], s);
  }
  const objMemo = new Map();
  const objectsOf = (sid, seen = new Set()) => {
    if (objMemo.has(sid)) return objMemo.get(sid);
    if (seen.has(sid)) return [];
    seen.add(sid);
    const out = new Set([...(db.attached.get(sid) ?? []), ...(targetedBy.get(sid) ?? [])]);
    for (const s of bareFrom.get(sid) ?? []) {
      if (!s.from.startsWith('script:')) { if (s.actor) out.add(s.actor); }
      else for (const o of objectsOf(s.from.slice(7), seen)) out.add(o);
    }
    const r = [...out];
    if (seen.size === 1) objMemo.set(sid, r);
    seen.delete(sid);
    return r;
  };

  // OT3-2004: a story global stays one, with whether its start value passes; the hour, the weather
  // and a word that is no global at all (OnActivate, GetHealth) are the engine's to judge.
  const judged = (also) => also.map((c) => (c.global === undefined ? c
    : globalNames.has(c.global) && isStoryGlobal(c.global) ? { ...c, start: compares(db.globals.get(c.global) ?? 0, c.cmp, c.value) }
      : { text: `${c.global} ${c.cmp} ${c.value}` }));

  // Finding 1570: a hide of its own object that a new game does not reach, although the journal test around it
  // passes at 0: Dilborn's ("< 1") waits for three deaths, the centurion of Baladas ("< 100") for stage 10.
  // Everybody is alive then ("not x->GetHealth <= 0", Thormoor and Bereditte Jastal of Thirsk).
  const alive = (text) => {
    const m = /^(not )?(?:"?[^"]+"?\s*->\s*)?get(health|deadcount)\b[^<>=!]*?(==|>=|<=|!=|>|<|=|\b(?:eq|ne|ge|gt|le|lt)\b)\s*(\d+)$/i.exec(text ?? '');
    return m !== null && compares(m[2].toLowerCase() === 'health' ? 100 : 0, OPS[m[3]] ?? m[3], Number(m[4])) === !m[1];
  };
  const notYet = (asks) => judged(asks).some((c) => (c.quest !== undefined ? !compares(0, c.cmp, c.value) : c.start !== true && !alive(c.text)));

  // Every instance: one per (root source, StartScript chain, statement, target id).
  const insts = [];
  for (const s of sources) {
    const root = s.from;
    const rootScript = root.startsWith('script:') ? root.slice(7) : null;
    for (const e of s.parsed.effects) {
      const list = [{ op: e.op, ref: e.ref, args: e.args, via: [], line: e.line, self: !e.ref, when: e.when, also: e.also, asks: e.asks }];
      if (e.op === 'startscript' && e.args[0]) {
        const sub = effectsOf(e.args[0], rootScript ? [rootScript] : []);
        if (sub) list.push(...sub.map((x) => startedEffect(x, e.ref)));
      }
      for (const x of list) {
        const op = refOp(x.op, x.args);
        if (!op) continue;
        const site = x.via.length ? `script:${x.via[x.via.length - 1]}:${x.line}` : `${root}:${x.line}`;
        let targets = [], reason = null, implicit = false;
        if (x.ref) targets = [x.ref];
        else {
          implicit = true;
          if (!rootScript) { if (s.actor) targets = [s.actor]; else reason = 'info-no-actor'; }
          else {
            targets = objectsOf(rootScript);
            if (!targets.length) reason = 'script-no-object';
          }
        }
        const stages = [...e.stages];
        const base = { op, cmd: x.op, args: x.args, source: root, ...(x.via.length ? { via: x.via } : {}), site, ...(x.when?.length && !x.via.length ? { when: x.when } : {}), ...(x.also && !x.via.length ? { also: judged(x.also) } : {}), ...(implicit ? { implicit: true } : {}), ...(implicit && x.asks && !x.via.length && notYet(x.asks) ? { later: true } : {}) };
        if (reason) { insts.push({ ...base, target: null, unresolved: reason, root, stages }); continue; }
        for (const target of targets) {
          const st = [...stages];
          if (op === 'kill') for (const k of storyKills[target] ?? []) if (!st.some((y) => y.quest === k.quest && y.index === k.index)) st.push({ quest: k.quest, index: k.index });
          const inst = { ...base, target, root, stages: st };
          if (target === 'player') inst.character = true;
          else if (!db.refsById.has(target)) inst.unresolved = 'not-placed';
          insts.push(inst);
        }
      }
    }
  }

  // Destination cell of a move, per placed ref (the ref's home cell decides Position's worldspace).
  const destOf = (inst, home) => {
    const a = inst.args;
    const grid = (x, y) => (Number.isFinite(Number(x)) && Number.isFinite(Number(y)) ? `${Math.floor(Number(x) / CELL_SIZE)},${Math.floor(Number(y) / CELL_SIZE)}` : null);
    if (inst.cmd === 'positioncell') {
      const cn = a[a.length - 1];
      if (cn && db.interiors.has(cn)) return cn;
      return grid(a[0], a[1]);
    }
    if (inst.cmd === 'position') return db.interiors.has(home) ? null : grid(a[0], a[1]);
    if (inst.cmd === 'aifollowcell' || inst.cmd === 'aiescortcell') return a[1] && db.cells.has(a[1]) ? a[1] : null;
    return null;
  };

  const stageKey = (s) => `${s.quest}:${s.index}`;
  const buildCells = (def) => {
    const cells = {};
    const add = (ck, refKey, id, inst, home) => {
      const c = (cells[ck] ??= {});
      const r = (c[refKey] ??= { id, ops: [], stages: [] });
      if (home && home !== ck) r.home = home;
      if (!r.ops.includes(inst.op)) r.ops.push(inst.op);
      for (const s of inst.stages) if (!r.stages.includes(stageKey(s))) r.stages.push(stageKey(s));
    };
    for (const inst of insts) {
      if (!inst.target || inst.character || inst.unresolved || !reachable(def, inst)) continue;
      for (const { refKey, cell } of db.refsById.get(inst.target)) {
        add(cell, refKey, inst.target, inst, null);
        if (inst.op === 'move' || inst.op === 'aifollow' || inst.op === 'aiescort') {
          const d = destOf(inst, cell);
          if (d && d !== cell) add(d, refKey, inst.target, inst, cell);
        }
      }
    }
    for (const c of Object.values(cells)) for (const r of Object.values(c)) { r.ops.sort(); r.stages.sort(); }
    return cells;
  };

  // OT3-717: WHO WRITES EACH STAGE. "q:i" -> every source whose statement writes `Journal q i`
  // (or SetJournalIndex): an INFO result as `info:<dial>:<info>`, a script as `script:<id>`, and a
  // stage a StartScript chain writes as the last script of the chain. The server derives a stage's
  // same-block enable (stageEnables) only for the writers that make it: HH_GuardMerchant 50 is
  // written by Ralen Tilvur's greeting (which enables Drarel Andus) and by ringDrarelSummoning
  // (which PlaceAtPCs its own Drarel), so the ring's write must not stand the placed one up.
  const writers = {};
  for (const s of sources) {
    const rootScript = s.from.startsWith('script:') ? s.from.slice(7) : null;
    for (const e of s.parsed.effects) {
      const list = [{ op: e.op, args: e.args, via: [] }];
      if (e.op === 'startscript' && e.args[0]) {
        const sub = effectsOf(e.args[0], rootScript ? [rootScript] : []);
        if (sub) list.push(...sub.map((x) => startedEffect(x, e.ref)));
      }
      for (const x of list) {
        if ((x.op !== 'journal' && x.op !== 'setjournalindex') || !x.args[0] || !/^-?\d+$/.test(x.args[1] ?? '')) continue;
        const who = x.via.length ? `script:${x.via[x.via.length - 1]}` : s.from;
        const a = (writers[`${x.args[0]}:${Number(x.args[1])}`] ??= []);
        if (!a.includes(who)) a.push(who);
      }
    }
  }
  for (const a of Object.values(writers)) a.sort();

  // Effects output (chosen definition): per stage, and the unattributed ones. Deduped by
  // site + target + source + via; the instance fields root/stages are internal.
  const out = { stages: {}, unattributed: [], writers };
  const attributedSites = new Set(insts.filter((i) => i.stages.length).map((i) => `${i.site}|${i.target}`));
  const seen = new Set();
  const pub = (i) => { const { root, stages, ...rest } = i; return rest; };
  // Finding 1646: a line that stands somebody up and writes no stage goes out with the journal conditions it is said under.
  const INFO_CMPS = { 0: 'eq', 1: 'ne', 2: 'gt', 3: 'ge', 4: 'lt', 5: 'le' };
  const said = (i) => {
    const m = i.op === 'enable' && !i.via && /^info:(.*):([^:]*)$/.exec(i.source);
    const when = (m ? db.dials.get(m[1])?.infos.get(m[2])?.conds ?? [] : []).filter((c) => c.type === '4' && c.name && INFO_CMPS[c.cmp] && typeof c.value === 'number')
      .map((c) => ({ quest: c.name.toLowerCase(), cmp: INFO_CMPS[c.cmp], value: c.value }));
    return when.length ? { said: when } : {};
  };
  for (const inst of insts) {
    if (!reachable(CHOSEN, inst)) continue;
    const k = `${inst.site}|${inst.target}|${inst.source}|${(inst.via ?? []).join('>')}`;
    if (seen.has(k)) continue;
    seen.add(k);
    for (const s of inst.stages) (out.stages[stageKey(s)] ??= []).push(pub(inst));
    if (!inst.stages.length && !attributedSites.has(`${inst.site}|${inst.target}`)) out.unattributed.push({ ...pub(inst), ...said(inst) });
  }

  // Report.
  const summary = (def) => {
    const cells = buildCells(def);
    const per = Object.values(cells).map((c) => Object.keys(c).length).sort((a, b) => a - b);
    const refs = new Set(Object.values(cells).flatMap((c) => Object.keys(c)));
    const sites = new Set(insts.filter((i) => reachable(def, i)).map((i) => `${i.site}|${i.target}`));
    return { cells, stats: { effects: sites.size, refs: refs.size, cells: per.length, refsPerCellMax: per[per.length - 1] ?? 0, refsPerCellP95: per[Math.min(per.length - 1, Math.floor(per.length * 0.95))] ?? 0, refsPerCellMedian: per[Math.floor(per.length / 2)] ?? 0 } };
  };
  const definitions = {};
  let chosenCells = null;
  for (const d of DEFINITIONS) { const r = summary(d); definitions[d] = r.stats; if (d === CHOSEN) chosenCells = r.cells; }
  // Counts over unique statements x target (site|target), chosen definition.
  const uniq = new Map();
  for (const i of insts) if (reachable(CHOSEN, i)) uniq.set(`${i.site}|${i.target}`, i);
  const byOp = {}, unresolved = {}, samples = {};
  let character = 0;
  for (const i of uniq.values()) {
    byOp[i.op] = (byOp[i.op] ?? 0) + 1;
    if (i.character) character++;
    if (i.unresolved) {
      unresolved[i.unresolved] = (unresolved[i.unresolved] ?? 0) + 1;
      const l = (samples[i.unresolved] ??= []);
      if (l.length < 10) l.push({ site: i.site, op: i.op, ...(i.target ? { target: i.target } : {}) });
    }
  }
  const maxCell = Object.entries(chosenCells).sort((a, b) => Object.keys(b[1]).length - Object.keys(a[1]).length)[0];
  report.refEffects = {
    definition: CHOSEN, questGlobals: [...questGlobals].sort().length,
    byOp: Object.fromEntries(Object.entries(byOp).sort()), total: uniq.size, character,
    phaseRefs: definitions[CHOSEN].refs, phaseCells: definitions[CHOSEN].cells,
    refsPerCell: { max: definitions[CHOSEN].refsPerCellMax, maxCell: maxCell?.[0] ?? null, p95: definitions[CHOSEN].refsPerCellP95, median: definitions[CHOSEN].refsPerCellMedian },
    unresolved: { total: Object.values(unresolved).reduce((a, b) => a + b, 0), byReason: unresolved, samples },
    unattributed: out.unattributed.length,
    unattributedJournalGated: out.unattributed.filter((i) => i.when?.length).length,
    definitions,
  };
  return { refs: chosenCells, effects: out };
}

export function writeTables(outDir, t) {
  mkdirSync(outDir, { recursive: true });
  const w = (f, v) => writeFileSync(join(outDir, f), JSON.stringify(v, null, 1) + '\n');
  w('phase-cells.json', t.cells);
  w('phase-quests.json', t.quests);
  w('phase-stages.json', t.stages);
  w('script-classes.json', t.scriptClasses);
  w('story-kills.json', t.storyKills);
  w('phase-refs.json', t.refs);
  w('phase-ref-effects.json', t.refEffects);
  if (t.locks) w('phase-locks.json', t.locks);
  // OT3-278 (wire F3): compact (one line), it is the largest table and only read by the server.
  if (t.positions) writeFileSync(join(outDir, 'ref-positions.json'), JSON.stringify(t.positions) + '\n');
  // OT3-1063 (finding 048): compact too (one line per set; ~10k actors in the retail data).
  if (t.actors) writeFileSync(join(outDir, 'actor-homes.json'), JSON.stringify(t.actors) + '\n');
  if (t.victims) w('victim-refs.json', t.victims); // finding 1802 (optional for the server)
  if (t.organicLoot) writeFileSync(join(outDir, 'organic-loot.json'), JSON.stringify(t.organicLoot) + '\n'); // OT3-1607 (optional for the server)
  if (t.evidence) w('evidence-chests.json', t.evidence); // OT3-574
  if (t.guards) w('guard-refs.json', t.guards); // OT3-780 (optional for the server)
  if (t.memberReads) w('member-reads.json', t.memberReads); // finding 117, OT3-1580 (optional for the server)
  if (t.memberWrites) w('member-writes.json', t.memberWrites); // finding 130, OT3-1594 (optional for the server)
  if (t.containerReads) w('container-reads.json', t.containerReads); // finding 498, OT3-1882 (optional for the server)
  if (t.clientLocals) w('client-local-refs.json', t.clientLocals); // finding 185 (optional for the server)
  if (t.blessings) w('blessing-refs.json', t.blessings); // OT3-945 (optional for the server)
  if (t.menuWaits) w('menu-locals.json', t.menuWaits); // finding 171 (optional for the server)
  w('stat-raise-refs.json', t.statRaises ?? {}); // finding 192 (OT3-1682; always written, optional for the server)
  w('dialogue-sales.json', t.sales ?? {}); // finding 193 (OT3-1686; always written, optional for the server)
  if (t.talk) w('story-talk.json', t.talk); // finding 1180 (OT3-2240; optional for the server)
  if (t.parts) w('story-parts.json', t.parts); // finding 2552 (optional for the server)
  if (t.mouths) w('story-mouths.json', t.mouths); // finding 2743 (optional for the server)
  if (t.gifts) w('follow-gifts.json', t.gifts); // finding 1431 (OT3-2648; optional for the server)
  if (t.speakers) w('speaker-refs.json', t.speakers); // OT3-951 (optional for the server)
  if (t.souls) w('ref-souls.json', t.souls); // OT3-974 (optional for the server)
  if (t.dear) w('dear-refs.json', t.dear); // finding 2511 (optional for the server)
  w('kept-clicks.json', t.kept ?? {}); // findings 2411, 2412 (always written; without it the puzzle box can be lost again)
  if (t.stashes) w('stash-chests.json', t.stashes); // OT3-179
  if (t.globalDefaults) w('global-defaults.json', t.globalDefaults); // OT3-616 (optional for the server)
  // OT3-278: the files behind every "c:<refnum>:<i>" key's i, so the server can re-key the
  // tables into the world's content list (which also counts builtin.omwscripts).
  if (t.loadOrder) w('phase-load-order.json', t.loadOrder);
  w('phase-scan-report.json', t.report);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const opt = (k) => { const i = args.indexOf(k); if (i === -1) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
  const outDir = opt('--out-dir');
  const overrides = opt('--overrides');
  if (!outDir) { console.error('usage: scan-quests.mjs --out-dir <dir> [--overrides <file>] [--encoding win1252|win1250|win1251] (--content-list <file> [--data-dir <dir>] | --data-dir <Data Files> | <content files...>)'); process.exit(2); }
  const files = takeContentArgs(args) ?? args;
  if (!files.length) { console.error('no content files given'); process.exit(2); }
  const t = scan(files, { overrides });
  t.loadOrder = files.map((f) => f.replace(/^.*[\\/]/, ''));
  writeTables(outDir, t);
  const r = t.report;
  console.log(`${files.length} files: ${Object.keys(t.quests).length} quests, ${Object.keys(t.stages).length} stages, ${Object.keys(t.cells).length} phased cells, ${Object.keys(t.scriptClasses).length} scripts`);
  console.log(`StartScript: ${r.startScriptCalls} calls, ${r.startScriptTargets} targets, ${r.resolved} resolved, ${r.unresolved.length} unresolved, ${r.cycles.length} cycles`);
  const sr = r.scriptRun;
  console.log(`Run classes: ${Object.entries(sr.counts).map(([k, v]) => `${k} ${v}`).join(', ')}; reasons: ${Object.entries(sr.reasons).sort().map(([k, v]) => `${k} ${v}`).join(', ')}`);
  const bsr = r.bothScripts;
  console.log(`Both scripts: ${bsr.total} (${Object.entries(bsr.byWhy).sort().map(([k, v]) => `${k} ${v}`).join(', ')}); ${bsr.unreferencedWithSites} unreferenced named elsewhere`);
  for (const [id, ops] of Object.entries(bsr.unreferencedSites)) console.log(`  unreferenced but named: ${id} (${Object.entries(ops).map(([k, v]) => `${k} ${v}`).join(', ')}; refSites in script-classes.json)`);
  const re = r.refEffects;
  console.log(`Ref effects (${re.definition}): ${re.total} (${re.character} on the player); ${Object.entries(re.byOp).map(([k, v]) => `${k} ${v}`).join(', ')}`);
  console.log(`Phase-relevant refs: ${re.phaseRefs} in ${re.phaseCells} cells; refs/cell max ${re.refsPerCell.max} (${re.refsPerCell.maxCell}), p95 ${re.refsPerCell.p95}, median ${re.refsPerCell.median}`);
  if (r.locks) console.log(`Content locks: ${r.locks.phaseLocked} phase-relevant refs locked (phase-locks.json); ${r.locks.allLocked} locked refs in all`);
  console.log(`Unresolved targets: ${re.unresolved.total} (${Object.entries(re.unresolved.byReason).map(([k, v]) => `${k} ${v}`).join(', ')}); unattributed effects: ${re.unattributed}`);
  for (const [d, v] of Object.entries(re.definitions)) console.log(`  definition ${d}: ${v.effects} effects, ${v.refs} refs, ${v.cells} cells, refs/cell max ${v.refsPerCellMax} p95 ${v.refsPerCellP95}`);
  const bs = r.blindSpots;
  if (bs) console.log(`Blind spots: ${Object.entries(bs.statementsWithoutTables).map(([k, v]) => `${k} ${v}`).join(', ')}; ${bs.quests.factionTagged}/${bs.quests.total} quests tagged faction, ${bs.quests.main} main, ${bs.quests.scriptSet} started by a script, ${bs.quests.noSetter} with no setter seen; unresolved ${bs.unresolvedTargets}; unattributed ${bs.unattributedEffects} (${bs.unattributedGlobalsGated} globals-gated)`);
  for (const u of r.unresolved) console.log(`  unresolved: ${u.target} (from ${u.from} line ${u.line})`);
  for (const c of r.cycles) console.log(`  cycle: ${c.join(' -> ')}`);
}
