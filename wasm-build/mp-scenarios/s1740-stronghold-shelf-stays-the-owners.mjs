// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1740: WHAT THE OWNER LEAVES ON A STRONGHOLD SHELF STAYS THEIRS (OT3-1063 finding 330, OT3-1755).
//
// A stronghold (Tel Uvirith, Indarys Manor) is per character, but a drop is one shared world
// object. Before 4ad29dc93 any passer-by could pick up the owner's display, and the litter caps
// (100 own / 500 anyone's per cell) deleted the oldest of it for good. Now a drop in a stronghold
// interior goes back only to its dropper (not_yours to anyone else) and is never expired as litter.
//
// Asserted, through the real drop and take pipeline:
//   1. The owner drops a trophy in Tel Uvirith, Tower Upper; the stranger sees it.
//   2. The stranger's take is refused (the object stays; the server logs not_yours).
//   3. The stranger drops a pile of junk in the same cell; the owner's trophy is still there.
//   4. The owner picks the trophy back up and holds it.
// The cap counts themselves (100/500) are server/test/strongholddrops.test.ts's job.
// RETAIL DATA REQUIRED. Not run yet (written by the OT3-1063 storage hunt, part 2).
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const STEP = 30_000;
const HOME = 'Tel Uvirith, Tower Upper';
const BOOT = { retail: true, joinTimeoutMs: 420_000, startCell: HOME };
const TROPHY = 'iron dagger', NAME = 'Iron Dagger';
const JUNK = 'misc_com_bottle_01';
const nets = 'JSON.parse(window.omw.state.netObjects||"{}")';
const netCount = `Object.keys(${nets}).length`;

async function countOf(c, name) {
  await c.eval("if (window.omw.state) window.omw.state.countName = null; 'cleared';");
  await c.cmd(`countname:${name}`);
  await c.waitFor("typeof window.omw.state.countName === 'string'", 10_000, `${c.name} reported its count`);
  return Number(await c.eval('window.omw.state.countName'));
}
async function settled(c) {
  await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `${c.name}: the server acknowledged`);
}

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const owner = await ctx.launchClient('shelf-owner', '', BOOT);
  const stranger = await ctx.launchClient('shelf-stranger', '', BOOT);
  for (const c of [owner, stranger]) await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, `${c.name} settled`);

  // --- 1. The owner's trophy goes on the floor.
  await owner.cmd(`equip:${TROPHY}:16`);
  await owner.waitFor(`(window.omw.state.equippedIds||'').split(',').indexOf(${JSON.stringify(TROPHY)}) !== -1`, STEP, 'the owner holds the trophy');
  await settled(owner);
  const ownerHad = await countOf(owner, NAME);
  await owner.cmd(`drop:${TROPHY}`);
  await stranger.waitFor(`${netCount} >= 1`, STEP, 'the stranger sees the trophy');
  const trophy = await stranger.eval(`Object.keys(${nets})[0]`);
  ctx.log(`the trophy is net ${trophy}`);

  // --- 2. The stranger cannot take it.
  const strangerHad = await countOf(stranger, NAME);
  await stranger.cmd(`takenet:${trophy}`);
  await ctx.sleep(5_000);
  assert.ok(await stranger.eval(`${JSON.stringify(trophy)} in ${nets}`), 'the trophy vanished for the stranger: their take was granted');
  assert.equal(await countOf(stranger, NAME), strangerHad, 'the stranger holds the owner\'s trophy');
  const tail = String(ctx.serverLogTail(400_000));
  assert.ok(/not_yours/.test(tail), 'the server never refused the stranger\'s take as not_yours');
  ctx.log('ok: a passer-by cannot take the owner\'s display');

  // --- 3. The stranger's junk never pushes the trophy out.
  for (let i = 0; i < 12; i++) {
    await stranger.cmd(`give:${JUNK}`);
    await ctx.sleep(1_500); // the acquisition report reaches the server before the drop
    await settled(stranger);
    await stranger.cmd(`drop:${JUNK}`);
    await ctx.sleep(300);
  }
  await ctx.sleep(3_000);
  assert.ok(await owner.eval(`${JSON.stringify(trophy)} in ${nets}`), 'the owner\'s trophy is gone after a stranger dropped junk');

  // --- 4. The owner takes it back.
  await owner.cmd(`takenet:${trophy}`);
  await owner.waitFor(`!(${JSON.stringify(trophy)} in ${nets})`, STEP, 'the owner picked the trophy up');
  await ctx.sleep(3_000);
  assert.equal(await countOf(owner, NAME), ownerHad, 'the owner\'s trophy did not come back to their pack');
  const errs = owner.luaErrors().concat(stranger.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a stronghold shelf stays its owner\'s');
}
