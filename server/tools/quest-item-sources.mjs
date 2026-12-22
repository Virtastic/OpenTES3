#!/usr/bin/env node
// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// HOW DOES THE SECOND CHARACTER GET IT? For every item the game asks for, where it comes from and whether that place
// still gives it once somebody else has been there. Read from the ESMs, never from memory.
//
// An item is ASKED FOR when
//   a dialogue line filters on carrying it;
//   a dialogue result or a script counts, removes, drops or checks it as worn (GetItemCount, RemoveItem, Drop,
//   HasItemEquipped);
//   its own script does something in the world (writes the journal, moves the player, shows or hides something, starts a
//   script, sets a global: the scripted rings, the notes that open a quest when read, the propylon indices);
//   it is the key of a placed door or chest.
// Gold and lights nobody can carry are left out.
//
// A ROUTE is one way to get it. `ok` = it gives the item to the second, third and hundredth character:
//   ground    a placed copy: everyone takes their own (worldstate.ts take). Not ok when the item's own script runs for
//             the whole world and hides or deletes it: the first taker would hide it from all.
//   chest     in a placed container, rolled lists included: everyone has their own copy of it (containerView).
//   pocket    on a peaceful NPC and on the quest item list or the key list: it stays in the pocket, once for each
//             character (keptItems).
//   body      on a placed actor: its killers each loot their own copy. A peaceful one is fought in private (fork.ts), a
//             hostile one stands again.
//   spawned   on an actor a script or a line places for one character: that character's own (privateSpawns).
//   given     a line's or a client script's Player->AddItem.
//   filled    a line or a client script puts it on an NPC or in a chest: that character's own fact (phase/inventory.ts),
//             if the scanner lists the NPC or chest as per character (phase refs, `additem`).
//   effect    PlaceItem and the like: one object for everybody, the first taker has it. Never ok.
// A route in a cell nothing leads to (the test cells) does not count.
//
//   node tools/quest-item-sources.mjs [--table] [<Data Files dir>]
import { fileURLToPath } from 'node:url';
import { load, scan } from './scan-quests.mjs';
import { decodeCond } from './quest-plans.mjs';
import * as questItems from './quest-items.mjs';
import { readRecords, zstr, sub } from './esm-reader.mjs';
import { defaultContentList } from './content-args.mjs';

const ITEM_TYPES = new Set(['WEAP', 'ARMO', 'CLOT', 'MISC', 'BOOK', 'ALCH', 'INGR', 'APPA', 'LOCK', 'PROB', 'REPA', 'LIGH']);
const HOSTILE_FIGHT = 80; // forkrule.lua
export const HOWS = ['ground', 'chest', 'pocket', 'body', 'spawned', 'given', 'filled', 'effect'];

const lc = (s) => String(s ?? '').trim().toLowerCase();
/** The script text without its comments (a ; inside quotes is not one). */
const code = (t) => String(t ?? '').split(/\r?\n/).map((l) => {
  let quoted = false;
  for (let i = 0; i < l.length; i++) { if (l[i] === '"') quoted = !quoted; else if (l[i] === ';' && !quoted) return l.slice(0, i); }
  return l;
}).join('\n');
const add = (map, key, value) => { const s = map.get(key); if (s) s.add(value); else map.set(key, new Set([value])); };

const ARG = `\\s*,?\\s*(?:"([^"]+)"|([^\\s,"()]+))`;
const ASKS_PLAYER = new RegExp(`player"?\\s*->\\s*"?(removeitem|getitemcount|hasitemequipped|drop)"?${ARG}`, 'gi');
const ASKS = new RegExp(`\\b(removeitem|getitemcount|hasitemequipped|drop)\\b${ARG}`, 'gi');
const GIVES = new RegExp(`(?:(?:"([^"]+)"|([\\w'-]+))\\s*->\\s*)?\\b(additem|removeitem|placeitem|placeitemcell|placeatpc|placeatme)\\b${ARG}`, 'gi');
const ACTS = /\b(journal|setjournalindex|addtopic|startscript|forcegreeting|enable|disable|positioncell|placeatpc|unlock)\b/i;
const HIDES = /\b(disable|setdelete)\b/i;
const TRAVEL = /\b(?:positioncell|placeitemcell|centeroncell|coc)\b[^\r\n]*?"([^"]+)"/gi;

/** items: item id -> { name, needs: string[], routes: { how, ok, at }[], bound }.
 *  moves: every AddItem / RemoveItem of a line or script, one per target: { to, call, item, by, run, placed, own }.
 *  `own` = it lands in the copy of the character who caused it and in nobody else's. */
export function questItemSources(files) {
  const db = load(files);
  const { scriptClasses: classes, refs } = scan(files);
  // NPC or container id -> the ops kept per character on every placed copy of it. A copy a quest moves is listed again
  // in the cells it goes to (`home`), under the same ref key: one copy, all its ops.
  const copies = new Map();
  for (const cell of Object.values(refs)) for (const [key, r] of Object.entries(cell)) {
    const at = `${lc(r.id)}|${key}`;
    copies.set(at, new Set([...(copies.get(at) ?? []), ...r.ops]));
  }
  const perCharacter = (id, op) => { const own = [...copies].filter(([at]) => at.startsWith(`${id}|`)); return own.length > 0 && own.every(([, ops]) => ops.has(op)); };
  const world = (script) => classes[script]?.run === 'world';
  const items = new Map(), actors = new Map(), chests = new Map(), entered = new Set(), levCreatures = new Map();
  const state = questItems.newState();
  for (const f of files) for (const r of readRecords(f)) {
    questItems.collect(state, r);
    if (r.type === 'CELL') { for (const [k, v] of r.subs) if (k === 'DNAM') entered.add(lc(zstr(v))); continue; }
    if (r.type === 'LEVC') { levCreatures.set(lc(zstr(sub(r, 'NAME'))), r.subs.filter(([k]) => k === 'CNAM').map(([, v]) => lc(zstr(v)))); continue; }
    const id = lc(zstr(sub(r, 'NAME') ?? Buffer.alloc(0)));
    const script = lc(zstr(sub(r, 'SCRI') ?? Buffer.alloc(0)));
    if (ITEM_TYPES.has(r.type)) {
      const light = r.type === 'LIGH' ? sub(r, 'LHDT') : undefined;
      if (light && (light.readUInt32LE(20) & 2) === 0) { items.delete(id); continue; } // not carriable
      items.set(id, { name: zstr(sub(r, 'FNAM') ?? Buffer.alloc(0)), script });
    } else if (r.type === 'NPC_' || r.type === 'CREA' || r.type === 'CONT') {
      const inv = r.subs.filter(([k, v]) => k === 'NPCO' && v.length >= 36).map(([, v]) => lc(zstr(v.subarray(4, 36))));
      if (r.type === 'CONT') chests.set(id, inv); else actors.set(id, { fight: sub(r, 'AIDT')?.[2] ?? 0, inv });
    }
  }
  const tables = questItems.finish(state);
  const kept = new Set([...tables.questItems, ...tables.keyItems]);

  // 1. What the game asks for.
  const needs = new Map();
  const need = (id, why) => { const k = lc(id); if (items.has(k) && !/^gold_/.test(k)) add(needs, k, why); };
  const effects = new Map(), placers = new Map(), moves = []; // item -> who places it; actor -> who places it
  const reads = (text, by, selves, script) => {
    for (const m of text.matchAll(GIVES)) {
      const call = lc(m[3]), item = lc(m[4] ?? m[5]), run = script && world(script) ? 'world' : 'client';
      if (call !== 'additem' && call !== 'removeitem') { add(effects, item, `${call} by ${by}`); add(placers, item, by); continue; }
      for (const to of m[1] ?? m[2] ? [lc(m[1] ?? m[2])] : selves) {
        const placed = to === 'player' ? 0 : (db.refsById.get(to) ?? []).length;
        moves.push({ to, call, item, by, run, placed, own: run === 'client' && (placed === 0 || perCharacter(to, call)) });
      }
    }
    for (const m of text.matchAll(TRAVEL)) entered.add(lc(m[1]));
  };
  for (const d of db.dials.values()) {
    if (d.type === 4) continue; // the journal's own entries
    for (const i of d.infos.values()) {
      const who = `${d.id}/${i.actor ?? i.cls ?? i.faction ?? '*'}`;
      for (const c of i.conds) {
        const x = decodeCond(c);
        // "has none" asks for nothing.
        if (x.kind === 'item' && !(x.cmp === 'lt' || x.cmp === 'le' || (x.cmp === 'eq' && x.value === 0))) need(x.name, `line ${who}`);
      }
      const text = code(i.result);
      for (const m of text.matchAll(ASKS_PLAYER)) need(m[2] ?? m[3], `result ${who}`);
      reads(text, `line ${who}`, i.actor ? [lc(i.actor)] : []);
    }
  }
  for (const [id, raw] of db.scripts) {
    const text = code(raw);
    for (const m of text.matchAll(ASKS)) need(m[2] ?? m[3], `script ${id}`);
    reads(text, `script ${id}`, (db.attached.get(id) ?? []).map(lc), id);
  }
  for (const [id, item] of items) {
    if (!item.script) continue;
    const text = code(db.scripts.get(item.script));
    const setsGlobal = [...text.matchAll(/^\s*set\s+"?(\w+)"?\s+to/gim)].some((m) => db.globals.has(lc(m[1])) && lc(m[1]) !== 'random100');
    if (ACTS.test(text) || setsGlobal) need(id, `own script ${item.script}`);
  }
  for (const p of db.placed.values()) if (p.key) need(p.key, `key ${p.id} in ${p.cell}`);

  // 2. Where each comes from.
  const lists = new Map(); // item (or list) -> the levelled lists that name it
  for (const [id, l] of db.levItems) for (const [e] of l.e) add(lists, lc(e), lc(id));
  const holders = new Map();
  for (const [id, a] of actors) for (const i of a.inv) add(holders, i, `A${id}`);
  for (const [id, inv] of chests) for (const i of inv) add(holders, i, `C${id}`);
  const bred = new Set(); // the actors of placed or script-placed levelled creature lists
  const breed = (id) => { for (const e of levCreatures.get(id) ?? []) if (!bred.has(e)) { bred.add(e); breed(e); } };
  const reachable = (cell) => /^-?\d+,-?\d+$/.test(cell) || entered.has(lc(cell));
  const where = (id) => (db.refsById.get(id) ?? []).filter((p) => reachable(p.cell));
  for (const id of levCreatures.keys()) if (where(id).length > 0 || placers.has(id)) breed(id);

  const out = new Map();
  for (const [id, why] of [...needs].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const routes = [];
    const route = (how, ok, at) => { if (!routes.some((r) => r.how === how && r.at === at)) routes.push({ how, ok, at }); };
    const ownScript = items.get(id).script;
    const worldHides = !!ownScript && world(ownScript) && HIDES.test(code(db.scripts.get(ownScript)));
    const names = new Set([id]);
    for (const n of names) for (const l of lists.get(n) ?? []) names.add(l);
    for (const n of names) {
      for (const p of where(n)) route('ground', !worldHides, p.cell);
      for (const h of holders.get(n) ?? []) {
        const holder = h.slice(1), at = where(holder);
        if (h[0] === 'C') { for (const p of at) route('chest', true, `${holder} in ${p.cell}`); continue; }
        for (const p of at) {
          if (n === id && kept.has(id) && actors.get(holder).fight < HOSTILE_FIGHT) route('pocket', true, `${holder} in ${p.cell}`);
          route('body', true, `${holder} in ${p.cell}`);
        }
        if (at.length === 0 && (placers.has(holder) || bred.has(holder))) route('spawned', true, `${holder} by ${[...(placers.get(holder) ?? ['a levelled list'])][0]}`);
      }
    }
    for (const m of moves) if (m.item === id && m.call === 'additem') route(m.to === 'player' ? 'given' : 'filled', m.own, m.to === 'player' ? m.by : `${m.to} by ${m.by}`);
    for (const e of effects.get(id) ?? []) route('effect', false, e);
    out.set(id, { name: items.get(id).name, needs: [...why], routes, bound: tables.questItems.includes(id) });
  }
  return { items: out, moves, tables };
}

/** The best route's own words for the printed table. */
export const SAYS = {
  ground: 'their own copy where it lies', chest: 'their own copy of the chest', pocket: 'stays in the pocket, once each',
  body: 'their own copy of the body', spawned: 'on their own spawned actor', given: 'handed to them', filled: 'put there for them alone',
};

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2), table = args.includes('--table');
  const { items } = questItemSources(defaultContentList(args.find((a) => !a.startsWith('--')) ?? 'play/mwdata'));
  const best = new Map(), stuck = [];
  for (const [id, x] of items) {
    const ok = x.routes.filter((r) => r.ok);
    if (ok.length === 0) stuck.push(id);
    const how = HOWS.find((h) => ok.some((r) => r.how === h)) ?? 'none';
    best.set(how, (best.get(how) ?? 0) + 1);
    if (table) console.log(`| ${id} | ${x.needs[0]}${x.needs.length > 1 ? ` (+${x.needs.length - 1})` : ''} | ${ok[0] ? `${SAYS[how]}: ${ok.find((r) => r.how === how).at}${ok.length > 1 ? ` (+${ok.length - 1})` : ''}` : 'NO ROUTE'} | ${x.bound ? 'bound' : ''} |`);
  }
  console.log(`${items.size} items asked for; first route: ${[...best].map(([h, n]) => `${h} ${n}`).join(', ')}`);
  console.log(`no route for a second character (${stuck.length}): ${stuck.join(', ')}`);
}
