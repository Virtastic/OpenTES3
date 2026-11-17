// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s780: QUICK KEYS AND MAP NOTES SURVIVE A RELOG (OT3-469). Only a save game carried them
// (QuickKeysMenu, CustomMarkerCollection) and MP uses none, so every login came back with empty
// quick keys and no notes on the map. identity.lua now reads both through mp.getQuickKeys /
// mp.getMapNotes at the progression cadence, sends them on change (PlayerQuickKeys through
// global, PlayerMapNotes), the server keeps them on the character (playerstate.ts) and hands them
// back in the join record, and the restore writes them with mp.setQuickKeys / mp.setMapNotes
// once the inventory has landed. The Topics tab and the selection are s428's.
//   1. A fresh character is given a potion; quickkey: puts it on key 1 and the spell Fireball on
//      key 3 (the engine's own QuickKeysMenu::setKeys), and mapnote: adds two notes at the
//      player's spot; uiprobe reads them back from the engine.
//   2. THE SERVER'S RECORD (players.db, found by a marker global) holds the two keys and the two
//      notes.
//   3. A fresh login (the tab closed, a new browser): the engine shows key 1 = the potion, key 3
//      = Fireball, every other key unassigned, and both notes in the same cell at the same spot.
//   4. The restored engine never wrote an empty set over the record: 10 s later players.db still
//      holds both keys and both notes.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the cell id mapnote: takes (self.cell.id) is the form
// setMapNotes / getMapNotes round-trip (both use ESM::RefId's serialized text); Fireball is a
// Morrowind.esm spell id ("fireball"); a key on an item the pack holds after the relog reads the
// pack's own stack back (findReplacement).
// RETAIL DATA + managed peer + TEST_HOOKS (give, gvar, quickkey, mapnote, uiprobe); an engine with
// the OT3-505 bindings and the OT3-469 hooks. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, countOf, docByGlobal, give, hasExpr, relogFresh } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;
const MARK = 'FreedSlavesCounter', MARK_VALUE = 78; // tells this character's stored record apart
const ITEM = 'p_cure_blight_s', SPELL = 'fireball';
const NOTES = ['s780 first note', 's780 second note'];

const probe = async (ctx, c) => {
  await c.eval('window.omw.state.quickKeys = ""; window.omw.state.mapNotes = ""; 1');
  await c.cmd('uiprobe');
  await c.waitFor('String(window.omw.state.quickKeys||"") !== ""', STEP, `${c.name}: uiprobe answered`);
  return {
    keys: JSON.parse(String(await c.eval('window.omw.state.quickKeys||"[]"'))),
    notes: JSON.parse(String(await c.eval('window.omw.state.mapNotes||"[]"'))),
  };
};
const keyOk = (keys) => keys?.[0]?.type === 0 && String(keys[0].id).toLowerCase() === ITEM
  && keys?.[2]?.type === 1 && String(keys[2].id).toLowerCase() === SPELL;
const ourNotes = (notes) => (Array.isArray(notes) ? notes : []).filter((n) => NOTES.includes(n.note));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  let a = await ctx.launchClient('qk-a', '', BOOT);
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A: settled (baselineReady)');
  await a.cmd(`gvar:${MARK}:${MARK_VALUE}`);
  await a.waitFor(hasExpr('globalVars', MARK, MARK_VALUE), STEP, 'A: marker global set');

  // --- 1. keys and notes on the engine.
  await give(ctx, a, ITEM, 1);
  assert.ok(await countOf(a, ITEM) >= 1, `A: give: did not hand over ${ITEM}`);
  await a.cmd(`quickkey:1:item:${ITEM}`);
  await ctx.sleep(500);
  await a.cmd(`quickkey:3:spell:${SPELL}`);
  await ctx.sleep(500);
  for (const n of NOTES) { await a.cmd(`mapnote:${n}`); await ctx.sleep(500); }
  await ctx.sleep(1_000);
  const set = await probe(ctx, a);
  ctx.log(`engine before: keys ${JSON.stringify(set.keys)}; notes ${JSON.stringify(ourNotes(set.notes))}`);
  assert.ok(a.logMatches(/\[mp\] quickkey: refused|\[mp\] mapnote: no binding/).length === 0,
    `A: a hook was refused (an engine without the OT3-505 bindings?): ${a.logMatches(/\[mp\] (quickkey|mapnote):/).slice(-3).join(' | ')}`);
  assert.ok(keyOk(set.keys), `A: the engine does not hold key 1 = ${ITEM}, key 3 = ${SPELL}: ${JSON.stringify(set.keys)}`);
  const before = ourNotes(set.notes);
  assert.equal(before.length, 2, `A: the engine does not hold both notes: ${JSON.stringify(set.notes)}`);

  // --- 2. the server's record.
  const storedOk = (d) => {
    const k = d?.quickKeys ?? [];
    const keys = k[0]?.type === 0 && String(k[0].id).toLowerCase() === ITEM && k[2]?.type === 1 && String(k[2].id).toLowerCase() === SPELL;
    return keys && ourNotes(d?.mapNotes).length === 2;
  };
  let doc = null;
  for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
    doc = await docByGlobal(ctx, MARK, MARK_VALUE);
    if (storedOk(doc)) break;
  }
  assert.ok(storedOk(doc), `the server's record does not hold the keys and notes: quickKeys ${JSON.stringify(doc?.quickKeys)}, mapNotes ${JSON.stringify(doc?.mapNotes)}`);
  ctx.log('ok: the server holds both keys and both notes');

  // --- 3. a fresh login.
  a = await relogFresh(ctx, a, 'qk-a', BOOT);
  let back = null;
  for (const until = Date.now() + 45_000; Date.now() < until; await ctx.sleep(2_000)) {
    back = await probe(ctx, a);
    if (keyOk(back.keys) && ourNotes(back.notes).length === 2) break;
  }
  ctx.log(`engine after the relog: keys ${JSON.stringify(back.keys)}; notes ${JSON.stringify(ourNotes(back.notes))}`);
  assert.ok(keyOk(back.keys), `the relog lost the quick keys: ${JSON.stringify(back.keys)}`);
  for (const i of [1, 3, 4, 5, 6, 7, 8]) assert.equal(back.keys[i]?.type, 3, `key ${i + 1} came back assigned: ${JSON.stringify(back.keys[i])}`);
  const after = ourNotes(back.notes);
  assert.equal(after.length, 2, `the relog lost the map notes: ${JSON.stringify(back.notes)}`);
  for (const n of before) {
    const m = after.find((x) => x.note === n.note);
    assert.ok(m && m.cell === n.cell && Math.abs(m.x - n.x) < 1 && Math.abs(m.y - n.y) < 1,
      `note "${n.note}" came back elsewhere: ${JSON.stringify(m)} (was ${JSON.stringify(n)})`);
  }
  ctx.log('ok: the keys and notes came back on the engine');

  // --- 4. nothing empty was written over the record.
  await ctx.sleep(10_000);
  doc = await docByGlobal(ctx, MARK, MARK_VALUE);
  assert.ok(storedOk(doc), `after the relog the record lost them: quickKeys ${JSON.stringify(doc?.quickKeys)}, mapNotes ${JSON.stringify(doc?.mapNotes)}`);
  const errs = a.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: quick keys and map notes survive a relog, on the engine and in the record');
}
