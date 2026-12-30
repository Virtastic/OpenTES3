// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278: THE QUEST-ITEM SET, DERIVED FROM THE GAME DATA (gen-content-table.mjs writes it).
//
// content-table.json `questItems` (lowercase record ids) never deplete from a container or a
// corpse (worldstate.ts), so every character finds their own copy. It used to be eight
// hand-listed ids, and 34 quests need an item only a hostile NPC carries (21 Morag Tong
// sanguine* writs, Sunder, staff_magnus_unique, mazed_band...), 25 lose their proof item when its
// holder is killed, and 22 need an item kept in one chest (quest-solvability-by-data.md).
//
// An item is a quest item when the data CHECKS it in a quest and it is UNIQUE-ish:
//   checked  - an INFO with an Item filter (SCVR type '5'); or a script (SCTX, or an
//              INFO result) that writes the journal and calls GetItemCount / RemoveItem on it;
//   unique   - at most MAX_PLACED copies are placed in the world: cell references (FRMR/NAME)
//              plus the inventories (NPCO) of NPCs, creatures and containers that are placed.
//              A checked item with more copies (gold, a common potion, an ingredient a quest
//              wants five of) stays an ordinary item, or every chest of it would be bottomless.
//              Finding 484: more copies count as unique when a quest wants EVERY one of them and
//              only bodies hold them, one each (HR_LostBanner's four tagged shields).
// Findings 1163, 791: beside them HANDED OUT, `handedOut` (item -> its quests; bound only with [economy] bindHandedOut): a line or a script gives it to the player and there is no copy anywhere, so the
//              bound above, which wants at least one, left it off: the writs, the letters, the pieces of Trueflame. It
//              counts when somebody else asks for it: a filter, a GetItemCount or RemoveItem (with a journal beside it
//              or not), the lock of a door. Not when only its own script knows it (the vampire clans' amulets), when
//              the script that asks is the one that gives (Trueflame's glow), or when a levelled list has it.
// Plus the vanilla defaults (content-table.ts DEFAULT_QUEST_ITEMS) and anything an existing
// table already lists. Also written, for the per-character loot paths:
//   soldKept        - what a merchant never throws away when it was sold to them (finding 1163): `handedOut`, and whatever
//                     else a quest asks for that is on no levelled list and has FEW_COPIES at most (the four Darts of
//                     Judgement, a letter a line puts into a chest), or that a script asks for with no journal beside it (the
//                     Propylon indices, finding 2593);
//   questCarriers   - actor record id -> the quest items it carries (corpse loot);
//   itemAsks        - item a carrier has -> [quest, stage, from]: the stages its possession leads to, by a line that asks for it
//                     (`from`: the least stage at which the line is there) or by its own script when it is taken (finding 1849);
//   respawnQuestActors - peaceful Respawn-flagged quest speakers placed once (finding 497);
//   questContainers - container record id -> the quest items it holds (container seeding);
//   killedOnce     - actors a line or script asks ONE death of, that can die once only (finding 942): placed once,
//                    no Respawn flag, in no levelled list, placed or raised by no script;
//   loneItems      - what placed actors carry and there is ONE of in the whole world, on no levelled list (finding 1840): the
//                    body that still has it waits for its killer;
//   keyItems       - the keys of placed locks that a placed actor carries (finding 783): kept in a living
//                    NPC's pocket for each character, and not bound as a quest item is.
//
// OT3-445 (decision OT3-410): `rewardArtifacts`, the quest-reward artifacts that bind to the
// character at once (binding.ts: no trade, no drop, storable only in the character's own chests).
// An item is one when a journal-writing INFO result or script hands it to the player
// (`Player->AddItem`), it is an ENCHANTED weapon, armor or clothing record, no levelled list
// names it, and at most MAX_PLACED copies are placed (Goldbrand, Mace of Molag Bal, Ebony Mail,
// Hircine's Ring, the Hortator regalia, ...). Keys, notes and potions handed out by a quest are
// not artifacts and stay out; a levelled-list item is common loot even when a quest gives it.

export const MAX_PLACED = 3;
const FEW_COPIES = 12; // a quest can want most of them: all seven golden eggs, ten of Girith's twelve guar hides
export const DEFAULT_QUEST_ITEMS = [
  'dwemer puzzle box', 'bk_ajira1', 'bk_ajira2', 'misc_soulgem_azura',
  'bk_lastscabbard', 'bk_chroniclesofnchuleft', 'misc_dwrv_ark_cube00', 'misc_dwrv_ark_gear00',
];

const zs = (buf) => (buf ? buf.toString('latin1').replace(/\0.*$/s, '') : '');
const subOf = (rec, name) => rec.subs.find(([k]) => k === name)?.[1];
const ITEM_CALL = /(?:getitemcount|removeitem)\s*,?\s*(?:"([^"]+)"|([^\s,"]+))/gi;
const REWARD_CALL = /\bplayer\s*->\s*additem\s*,?\s*(?:"([^"]+)"|([^\s,"]+))/gi;
const ARTIFACT_TYPES = new Set(['WEAP', 'ARMO', 'CLOT']);
const ITEM_TYPES = new Set(['WEAP', 'ARMO', 'CLOT', 'MISC', 'BOOK', 'ALCH', 'INGR', 'APPA', 'LOCK', 'PROB', 'REPA', 'LIGH']);
const JOURNAL_CALL = /\bjournal\s*,?\s*(?:"([^"]+)"|([^\s,"]+))\s*,?\s*(\d+)/gi;
const DEAD_CALL = /\bgetdeadcount\s*,?\s*(?:"([^"]+)"|([^\s,"()=<>!]+))\s*\)?\s*(==|>=|>)\s*(\d+)/gi;
const PLACE_CALL = /\bplaceat(?:pc|me)\s*,?\s*(?:"([^"]+)"|([^\s,"]+))/gi;
const RAISE_CALL = /(?:"([^"\r\n]+)"|([^\s,"]+))\s*->\s*resurrect\b/gi;
const HOSTILE_FIGHT = 80; // forkrule.lua HOSTILE_FIGHT: such an actor fights in the shared world

export function newState() {
  return {
    checked: new Set(),
    giving: new Map(), asking: new Map(), // OT3-2360: item -> who gives it to the player, who asks for it ('line', or the script's id)
    itemScript: new Map(), // OT3-2360: item -> its own script
    itemQuests: new Map(), // finding 791: item -> the quests that go on where it is given or asked for
    wanted: new Map(), // finding 484: item -> the most of it one INFO filter asks for
    placedRefs: new Map(), // object id -> placed reference count
    inventories: new Map(), // NPC_/CREA/CONT id -> Map(item -> count)
    actorTypes: new Set(), // which inventory owners are actors
    dialType: undefined,
    rewarded: new Set(), // OT3-445: Player->AddItem targets in journal-writing text
    enchanted: new Set(), // OT3-445: WEAP/ARMO/CLOT ids with an enchantment (a later file replaces)
    levelled: new Set(), // OT3-445: every item a levelled item list names
    respawners: new Set(), // finding 497: Respawn-flagged actors, AI Fight below 80
    speakers: new Set(), // finding 497: who a journal-writing INFO is filtered on
    keys: new Set(), // finding 783: the keys placed doors and containers name (KNAM)
    deadAsked: new Map(), // finding 942: actor -> the most deaths of it anything asks for
    exactlyOne: new Set(), // finding 942: actors something asks exactly one death of
    raising: new Set(), scriptOf: new Map(), // finding 942: scripts that raise their own body, actor -> script
    askLines: new Map(), scriptStages: new Map(), // finding 1849: item -> Map('quest\0stage' -> from), script -> [quest, stage]
    diesAgain: new Set(), // finding 942: Respawn-flagged, levelled, or placed or raised by a script
    respawnsAny: new Set(), // finding 942: every Respawn-flagged actor, whatever its AI Fight
  };
}

/** Finding 942: the deaths a text asks for, and the actors it can put into the world again. */
function deathsIn(text, state) {
  for (const m of text.matchAll(DEAD_CALL)) noteDeadAsked(state, m[1] ?? m[2], Number(m[4]) + (m[3] === '>' ? 1 : 0), m[3] === '==');
  for (const re of [PLACE_CALL, RAISE_CALL]) for (const m of text.matchAll(re)) state.diesAgain.add((m[1] ?? m[2]).trim().toLowerCase());
}
function noteDeadAsked(state, id, n, exact) {
  id = String(id ?? '').trim().toLowerCase();
  if (!id || !(n > 0)) return;
  state.deadAsked.set(id, Math.max(n, state.deadAsked.get(id) ?? 0));
  if (exact && n === 1) state.exactlyOne.add(id);
}

/** OT3-2360: what this text (`who`: a script's id, or 'line') gives the player and asks for, comments left out. */
function handsIn(text, who, state) {
  const code = text.replace(/;[^\r\n]*/g, ''), quests = stagesIn(text).map(([q]) => q);
  for (const [re, into] of [[REWARD_CALL, state.giving], [ITEM_CALL, state.asking]]) for (const m of code.matchAll(re)) {
    const id = note(into, m[1] ?? m[2], who);
    if (id) for (const q of quests) note(state.itemQuests, id, q);
  }
}
/** Finding 1849: the journal stages a text writes, comments left out. */
const stagesIn = (text) => [...text.replace(/;[^\r\n]*/g, '').matchAll(JOURNAL_CALL)].map((m) => [(m[1] ?? m[2]).trim().toLowerCase(), Number(m[3])]);
/** Finding 1849: the items a line asks for, and the stages it writes when they are there. */
function asksIn(rec, result, state) {
  const stages = stagesIn(result), conds = [];
  if (stages.length === 0) return;
  for (const [k, v] of rec.subs) {
    if (k === 'SCVR') { const s = zs(v); conds.push({ type: s[1], cmp: s[4], name: s.slice(5).toLowerCase(), n: undefined }); }
    else if (k === 'INTV' && conds.length && v.length >= 4) conds[conds.length - 1].n = v.readInt32LE(0);
  }
  const least = (c) => (c.n === undefined ? undefined : c.cmp === '2' ? c.n + 1 : c.cmp === '0' || c.cmp === '3' ? c.n : undefined);
  for (const c of conds) if (c.type === '5' && c.name && least(c) >= 1) for (const [quest, index] of stages) {
    const from = Math.max(0, ...conds.filter((j) => j.type === '4' && j.name === quest).map((j) => least(j) ?? 0));
    const row = state.askLines.get(c.name) ?? new Map(), key = `${quest}\0${index}`;
    state.askLines.set(c.name, row.set(key, Math.min(from, row.get(key) ?? Infinity)));
  }
}
function note(into, item, who) {
  const id = String(item ?? '').trim().toLowerCase();
  if (id) into.set(id, (into.get(id) ?? new Set()).add(who));
  return id;
}

function itemsCalledIn(text, into, rewarded) {
  if (!/\bjournal\b/i.test(text)) return;
  for (const m of text.matchAll(ITEM_CALL)) {
    const id = (m[1] ?? m[2] ?? '').trim().toLowerCase();
    if (id) into.add(id);
  }
  if (rewarded) for (const m of text.matchAll(REWARD_CALL)) {
    const id = (m[1] ?? m[2] ?? '').trim().toLowerCase();
    if (id) rewarded.add(id);
  }
}

/** Feed one record (readRecords order: a DIAL precedes its INFOs). */
export function collect(state, rec) {
  const t = rec.type;
  if (t === 'DIAL') {
    const d = subOf(rec, 'DATA');
    state.dialType = d && d.length >= 1 ? d[0] : undefined; // 4 = journal
    return;
  }
  if (t === 'INFO') {
    const result = zs(subOf(rec, 'BNAM'));
    itemsCalledIn(result, state.checked, state.rewarded);
    handsIn(result, 'line', state);
    deathsIn(result, state);
    asksIn(rec, result, state);
    const speaker = zs(subOf(rec, 'ONAM')).toLowerCase();
    if (speaker && /\bjournal\b/i.test(result)) state.speakers.add(speaker);
    // Any Item filter: a line that depends on carrying it (Dren's note, a Hortator Choice that
    // leads to the stage later). The uniqueness bound keeps common items out.
    let filter; // the Item filter an INTV after it gives the count of
    let dead; // finding 942: the same for a Dead filter
    for (const [k, v] of rec.subs) {
      if (k === 'INTV' && dead && v.length >= 4) {
        if ('023'.includes(dead.cmp)) noteDeadAsked(state, dead.id, v.readInt32LE(0) + (dead.cmp === '2' ? 1 : 0), dead.cmp === '0');
        dead = undefined;
      }
      if (k === 'INTV' && filter && v.length >= 4) {
        const n = v.readInt32LE(0) + (filter.cmp === '2' ? 1 : 0); // '2' is >, '3' is >=, '0' is =
        if ('023'.includes(filter.cmp) && n > (state.wanted.get(filter.id) ?? 0)) state.wanted.set(filter.id, n);
      }
      if (k !== 'SCVR') continue;
      filter = undefined;
      const s = zs(v);
      dead = s[1] === '6' ? { id: s.slice(5), cmp: s[4] } : undefined;
      if (s[1] === '5') { const id = s.slice(5).toLowerCase(); if (id) { state.checked.add(id); note(state.asking, id, 'line'); for (const [q] of stagesIn(result)) note(state.itemQuests, id, q); filter = { id, cmp: s[4] }; } }
    }
    return;
  }
  state.dialType = undefined;
  if (t === 'SCPT') { const text = zs(subOf(rec, 'SCTX')); itemsCalledIn(text, state.checked, state.rewarded); deathsIn(text, state);
    const own = zs(subOf(rec, 'SCHD')?.subarray(0, 32)).toLowerCase();
    handsIn(text, own, state);
    state.scriptStages.set(own, stagesIn(text));
    if (/^\s*resurrect\b/im.test(text)) state.raising.add(own);
    return;
  }
  if (t === 'LEVC') {
    for (const [k, v] of rec.subs) if (k === 'CNAM') state.diesAgain.add(zs(v).toLowerCase());
    return;
  }
  if (ITEM_TYPES.has(t)) state.itemScript.set(zs(subOf(rec, 'NAME')).toLowerCase(), zs(subOf(rec, 'SCRI')).toLowerCase());
  if (ARTIFACT_TYPES.has(t)) {
    const id = zs(subOf(rec, 'NAME')).toLowerCase();
    if (id && zs(subOf(rec, 'ENAM'))) state.enchanted.add(id); else if (id) state.enchanted.delete(id);
    return;
  }
  if (t === 'LEVI') {
    for (const [k, v] of rec.subs) if (k === 'INAM') { const id = zs(v).toLowerCase(); if (id) state.levelled.add(id); }
    return;
  }
  if (t === 'CELL') {
    let inRef = false;
    for (const [k, v] of rec.subs) {
      if (k === 'FRMR') inRef = true;
      else if (k === 'KNAM') { const key = zs(v).toLowerCase(); if (key) state.keys.add(key); }
      else if (k === 'NAME' && inRef) {
        const id = zs(v).toLowerCase();
        state.placedRefs.set(id, (state.placedRefs.get(id) ?? 0) + 1);
        inRef = false;
      }
    }
    return;
  }
  if (t === 'NPC_' || t === 'CREA' || t === 'CONT') {
    const id = zs(subOf(rec, 'NAME')).toLowerCase();
    if (!id) return;
    const inv = new Map();
    for (const [k, v] of rec.subs) {
      if (k !== 'NPCO' || v.length < 36) continue;
      const item = zs(v.subarray(4, 36)).toLowerCase();
      if (item) inv.set(item, (inv.get(item) ?? 0) + Math.abs(v.readInt32LE(0)));
    }
    if (inv.size > 0) state.inventories.set(id, inv); else state.inventories.delete(id); // a later file replaces
    if (t !== 'CONT') state.actorTypes.add(id); else state.actorTypes.delete(id);
    if (t !== 'CONT') {
      const flag = subOf(rec, 'FLAG'), ai = subOf(rec, 'AIDT');
      const respawns = flag?.length >= 4 && (flag.readUInt32LE(0) & (t === 'NPC_' ? 4 : 2)) !== 0;
      state.scriptOf.set(id, zs(subOf(rec, 'SCRI')).toLowerCase());
      if (respawns) state.respawnsAny.add(id); else state.respawnsAny.delete(id);
      if (respawns && ai?.length >= 3 && ai[2] < HOSTILE_FIGHT) state.respawners.add(id); else state.respawners.delete(id);
    }
  }
}

/** The tables. `keep`: ids an existing table already lists (kept). */
export function finish(state, keep = []) {
  const copies = new Map();
  for (const [id, n] of state.placedRefs) copies.set(id, (copies.get(id) ?? 0) + n);
  for (const [owner, inv] of state.inventories) {
    const placed = state.placedRefs.get(owner) ?? 0;
    if (placed === 0) continue; // a template nobody placed (levelled-list member, unused record)
    for (const [item, n] of inv) copies.set(item, (copies.get(item) ?? 0) + n * placed);
  }
  // Finding 484: the last copies. A private fight's body goes at its killer's next load of the cell, so an item
  // left on it is lost, and a quest that wants every copy is lost with it. Only where each body holds one (the
  // payment at the death is one per body) and none lies about or in a chest (those are each character's own).
  const lastCopies = (id) => copies.get(id) <= (state.wanted.get(id) ?? 0) && !state.placedRefs.has(id)
    && [...state.inventories].every(([o, inv]) => !inv.has(id) || !state.placedRefs.has(o) || (state.actorTypes.has(o) && inv.get(id) === 1));
  const derived = [...state.checked].filter((id) => !/^gold_/.test(id) && (copies.get(id) ?? 0) > 0
    && (copies.get(id) <= MAX_PLACED || lastCopies(id)));
  const rewardArtifacts = [...state.rewarded].filter((id) => state.enchanted.has(id) && !state.levelled.has(id)
    && (copies.get(id) ?? 0) <= MAX_PLACED).sort();
  // OT3-2360: no copy anywhere, so the bound of `derived` leaves it off. An artifact is bound already (binding.ts).
  const handedOut = [...state.giving].filter(([id, givers]) => !/^gold_/.test(id) && !(copies.get(id) > 0) && !state.levelled.has(id) && !rewardArtifacts.includes(id)
    && (state.keys.has(id) || [...(state.asking.get(id) ?? [])].some((who) => who === 'line' || (who !== state.itemScript.get(id) && !givers.has(who))))).map(([id]) => id).sort();
  const questItems = [...new Set([...DEFAULT_QUEST_ITEMS, ...keep.map((s) => s.toLowerCase()), ...derived])].sort();
  const set = new Set(questItems);
  const soldKept = [...new Set([...handedOut, ...[...state.checked].filter((id) => !/^gold_/.test(id) && !set.has(id) && !state.levelled.has(id) && !rewardArtifacts.includes(id)
    && (copies.get(id) ?? 0) <= FEW_COPIES)])].sort();
  // Finding 2593: and what a script asks for that writes no journal, so that nothing above knows it: the ten Propylon indices, one each.
  for (const [id, by] of state.asking) if (!/^gold_/.test(id) && !set.has(id) && !state.levelled.has(id) && !rewardArtifacts.includes(id) && !soldKept.includes(id)
    && copies.get(id) > 0 && copies.get(id) <= FEW_COPIES && [...by].some((who) => who !== state.itemScript.get(id))) soldKept.push(id);
  soldKept.sort();
  const questCarriers = {}, questContainers = {};
  for (const [owner, inv] of state.inventories) {
    if ((state.placedRefs.get(owner) ?? 0) === 0) continue;
    const held = [...inv.keys()].filter((i) => set.has(i)).sort();
    if (held.length === 0) continue;
    (state.actorTypes.has(owner) ? questCarriers : questContainers)[owner] = held;
  }
  const itemAsks = {};
  for (const item of new Set(Object.values(questCarriers).flat())) {
    const rows = new Map(state.askLines.get(item) ?? []);
    for (const [quest, index] of state.scriptStages.get(state.itemScript.get(item)) ?? []) rows.set(`${quest}\0${index}`, 0);
    if (rows.size) itemAsks[item] = [...rows].map(([k, from]) => [k.split('\0')[0], Number(k.split('\0')[1]), from]).sort((a, b) => a[0].localeCompare(b[0]) || a[1] - b[1]);
  }
  // Finding 497 (OT3-1063): peaceful Respawn-flagged actors that speak a journal stage and stand once in the
  // world. The peer lets a blow on a Respawn-flagged actor land in the shared world (forkrule.lua); these
  // fork instead (content-table.ts storyActors), or one player's kill takes them from every other.
  const respawnQuestActors = [...state.respawners].filter((id) => state.speakers.has(id) && state.placedRefs.get(id) === 1).sort();
  // Finding 942: a count of 2 for one of these is never right, and no line has an answer to it.
  const killedOnce = [...state.exactlyOne].filter((id) => state.deadAsked.get(id) === 1 && state.actorTypes.has(id) && state.placedRefs.get(id) === 1
    && !state.diesAgain.has(id) && !state.respawnsAny.has(id) && !state.raising.has(state.scriptOf.get(id))).sort();
  const carried = new Set();
  for (const [owner, inv] of state.inventories) {
    if (state.actorTypes.has(owner) && (state.placedRefs.get(owner) ?? 0) > 0) for (const item of inv.keys()) carried.add(item);
  }
  const keyItems = [...state.keys].filter((id) => carried.has(id) && !set.has(id)).sort();
  const loneItems = [...carried].filter((id) => copies.get(id) === 1 && !state.levelled.has(id)).sort();
  const handedOutQuests = Object.fromEntries(handedOut.map((id) => [id, [...(state.itemQuests.get(id) ?? [])].sort()]));
  // Finding 3853: the quests of whatever is bound: with every one of them finished it is its holder's to drop and sell (binding.ts).
  const boundQuests = Object.fromEntries([...new Set([...questItems, ...rewardArtifacts])].sort().filter((id) => state.itemQuests.has(id)).map((id) => [id, [...state.itemQuests.get(id)].sort()]));
  return { boundQuests, loneItems, questItems, handedOut, handedOutQuests, soldKept, questCarriers, questContainers, itemAsks, respawnQuestActors, killedOnce, rewardArtifacts, keyItems, derived: derived.length };
}
