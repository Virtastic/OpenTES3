// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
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
// Plus the vanilla defaults (content-table.ts DEFAULT_QUEST_ITEMS) and anything an existing
// table already lists. Also written, for the per-character loot paths:
//   questCarriers   - actor record id -> the quest items it carries (corpse loot);
//   questContainers - container record id -> the quest items it holds (container seeding).

export const MAX_PLACED = 3;
export const DEFAULT_QUEST_ITEMS = [
  'dwemer puzzle box', 'bk_ajira1', 'bk_ajira2', 'misc_soulgem_azura',
  'bk_lastscabbard', 'bk_chroniclesofnchuleft', 'misc_dwrv_ark_cube00', 'misc_dwrv_ark_gear00',
];

const zs = (buf) => (buf ? buf.toString('latin1').replace(/\0.*$/s, '') : '');
const subOf = (rec, name) => rec.subs.find(([k]) => k === name)?.[1];
const ITEM_CALL = /(?:getitemcount|removeitem)\s*,?\s*(?:"([^"]+)"|([^\s,"]+))/gi;

export function newState() {
  return {
    checked: new Set(),
    placedRefs: new Map(), // object id -> placed reference count
    inventories: new Map(), // NPC_/CREA/CONT id -> Map(item -> count)
    actorTypes: new Set(), // which inventory owners are actors
    dialType: undefined,
  };
}

function itemsCalledIn(text, into) {
  if (!/\bjournal\b/i.test(text)) return;
  for (const m of text.matchAll(ITEM_CALL)) {
    const id = (m[1] ?? m[2] ?? '').trim().toLowerCase();
    if (id) into.add(id);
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
    itemsCalledIn(result, state.checked);
    // Any Item filter: a line that depends on carrying it (Dren's note, a Hortator Choice that
    // leads to the stage later). The uniqueness bound keeps common items out.
    for (const [k, v] of rec.subs) {
      if (k !== 'SCVR') continue;
      const s = zs(v);
      if (s[1] === '5') { const id = s.slice(5).toLowerCase(); if (id) state.checked.add(id); }
    }
    return;
  }
  state.dialType = undefined;
  if (t === 'SCPT') { itemsCalledIn(zs(subOf(rec, 'SCTX')), state.checked); return; }
  if (t === 'CELL') {
    let inRef = false;
    for (const [k, v] of rec.subs) {
      if (k === 'FRMR') inRef = true;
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
  const derived = [...state.checked].filter((id) => !/^gold_/.test(id) && (copies.get(id) ?? 0) > 0 && copies.get(id) <= MAX_PLACED);
  const questItems = [...new Set([...DEFAULT_QUEST_ITEMS, ...keep.map((s) => s.toLowerCase()), ...derived])].sort();
  const set = new Set(questItems);
  const questCarriers = {}, questContainers = {};
  for (const [owner, inv] of state.inventories) {
    if ((state.placedRefs.get(owner) ?? 0) === 0) continue;
    const held = [...inv.keys()].filter((i) => set.has(i)).sort();
    if (held.length === 0) continue;
    (state.actorTypes.has(owner) ? questCarriers : questContainers)[owner] = held;
  }
  return { questItems, questCarriers, questContainers, derived: derived.length };
}
