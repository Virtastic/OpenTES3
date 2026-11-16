// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s201: THE PLAYER AHEAD CANNOT TAKE THE ITEM THE PLAYER BEHIND NEEDS (OT3-165; gate module 14,
// QA-PLAYTEST-V2 section 1). A placed content item -- Fargoth's ring, a quest note, an artifact
// on its stand -- used to be one object for the whole world: whoever picked it up first ended
// everyone else's quest, and a griefer could camp the spot. Since OT3-165 a human's
// ObjectTakeRequest on a CONTENT ref is recorded against their character (CellDoc.taken),
// answered to them alone and never relayed (worldstate.ts), so the item is there once per
// character.
//
// Asserted, through the real activation pipeline (takeref: -> activateBy -> the pickup veto ->
// ObjectTakeRequest -> ObjectTakeResult -> the native take):
//   1. A takes a placed content item in the Census and Excise Office; A holds one more.
//   2. B takes THE SAME OBJECT (same object id, aimed by '#<id>'); the server grants it and B
//      holds one more -- it was still there for B.
//   3. A still holds its copy (nothing was taken back), and A taking it AGAIN is refused: the
//      ref is gone for A (doc.taken) though not for B.
//
// takeref is a test hook added with this scenario (player.lua + global.lua, @testhook-gated).
//
// THE CELL (OT3-600). This used to run in the Census and Excise Office with takeref:'*'. That
// office is the chargen sanctuary (shared.isChargenCell): a pickup there is native and local by
// design and never reaches the server, so it could not test OT3-165 at all. And the one unowned
// item there is the chargen stats sheet, a BOOK: activating a book reads it (the scroll window),
// so the take never landed (sweep 4: '0 -> 0' twice, no server line). The Census and Excise
// Warehouse next door is an ordinary cell with two unowned buckets (Morrowind.esm, no owner, no
// script): a plain carriable content item, taken through the server like any other.
// RETAIL DATA REQUIRED.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000, startCell: 'Seyda Neen, Census and Excise Warehouse' };
const ITEM = 'misc_com_bucket_01'; // both of the warehouse's buckets are unowned

async function countOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.count = null; 'cleared';");
  await c.cmd(`count:${id}`);
  await c.waitFor("typeof window.omw.state.count === 'string'", 10_000, `${c.name} reported its count of ${id}`);
  return Number(await c.eval('window.omw.state.count'));
}
async function takeRef(c, arg) {
  await c.eval("if (window.omw.state) window.omw.state.takeRef = ''; 'cleared';");
  await c.cmd(`takeref:${arg}`);
  await c.waitFor('(window.omw.state.takeRef||"") !== ""', STEP, `${c.name} picked something to take`);
  return JSON.parse(await c.eval('window.omw.state.takeRef'));
}
async function countReaches(ctx, c, id, want) {
  let n = -1;
  for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) {
    n = await countOf(c, id);
    if (n >= want) break;
  }
  return n;
}

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const a = await ctx.launchClient('item-a', '', BOOT);
  const b = await ctx.launchClient('item-b', '', BOOT);
  for (const c of [a, b]) await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name} settled`);

  // --- 1. A takes it.
  const pick = await takeRef(a, ITEM);
  ctx.log(`A picked ${JSON.stringify(pick)}`);
  assert.ok(pick.id && pick.rec, `no placed ${ITEM} to take in the warehouse: ${JSON.stringify(pick)}`);
  assert.equal(pick.owned, false, `the ${ITEM} picked is owned (a theft is s125's business): ${JSON.stringify(pick)}`);
  // `before` is what A held of it at the moment of the pick, read by the hook itself.
  const aGot = await countReaches(ctx, a, pick.rec, pick.before + 1);
  assert.equal(aGot, pick.before + 1, `A's take of ${pick.rec} never landed (${pick.before} -> ${aGot})`);
  const bHad = await countOf(b, pick.rec);

  // --- 2. B takes the very same object: still there for B.
  const pickB = await takeRef(b, `#${pick.id}`);
  ctx.log(`B picked ${JSON.stringify(pickB)}`);
  assert.equal(pickB.id, pick.id, `B could not even find the object A took (${JSON.stringify(pickB)}): it vanished from B's world`);
  const bGot = await countReaches(ctx, b, pick.rec, bHad + 1);
  assert.equal(bGot, bHad + 1, `B's take of the same ${pick.rec} was refused or lost (${bHad} -> ${bGot}): the player ahead took it from B`);
  ctx.log(`ok: B took the same ${pick.rec} A had taken`);

  // --- 3. A keeps its copy, and cannot take a second one.
  await ctx.sleep(2_000);
  assert.equal(await countOf(a, pick.rec), aGot, "A lost its copy when B took B's");
  const again = await takeRef(a, `#${pick.id}`);
  if (again.none) {
    ctx.log(`ok: the object is gone from A's world (${again.none})`);
  } else {
    await ctx.sleep(4_000);
    assert.equal(await countOf(a, pick.rec), aGot, 'A took the same placed item twice (the take must be recorded against A: doc.taken)');
    ctx.log('ok: a second take by A was refused');
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a placed content item is there once per character');
}
