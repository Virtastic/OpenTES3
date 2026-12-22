// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2053: A MADE SPELL AND A THING ANOTHER PLAYER MADE FIRST ARE THERE AFTER A LOGIN (OT3-1063
// findings 609 and 627). s153 covers the easy case: an item the player made themself, in the pack.
//   1. B, whose pack holds nothing made, makes a spell (mintspell:, learned and readied) and puts
//      it on quick key 3. After a fresh login the key holds the spell under its new local id.
//      Before 627 the record was applied before the spell's record arrived and the key was empty.
//   2. A makes a cuirass; B makes the very same one, so both share ONE server record and it is
//      A's (asserted: same net id). B logs in afresh: the record comes with the login and the
//      cuirass is in the pack. Before 609 only B's own records were sent and it was gone.
//   3. A second login of B still has both: nothing empty was declared over the record.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a magic quick key on a spell the store does not know is
// left unassigned (QuickKeysMenu::setKeys), which is what makes part 1 fail on an old engine.
// RETAIL DATA + managed peer + TEST_HOOKS (gvar, mintspell, mkrec, quickkey, uiprobe, count).
// Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, countOf, countUntil, docByGlobal, hasExpr, relogFresh } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const MARK = 'FreedSlavesCounter', MARK_VALUE = 53; // tells B's stored record apart
const CUIRASS = 's2053 Cuirass';

const netRecords = async (c) => JSON.parse(await c.eval('window.omw.state.netRecords||"{}"'));
const netIdOf = async (c, local) => {
  await c.waitFor(`Object.values(JSON.parse(window.omw.state.netRecords||"{}")).includes(${JSON.stringify(local)})`, STEP, `${c.name}: ${local} registered with the server`);
  return Object.entries(await netRecords(c)).find(([, l]) => l === local)[0];
};
const key3 = async (c) => {
  await c.eval('window.omw.state.quickKeys = ""; 1');
  await c.cmd('uiprobe');
  await c.waitFor('String(window.omw.state.quickKeys||"") !== ""', STEP, `${c.name}: uiprobe answered`);
  return JSON.parse(String(await c.eval('window.omw.state.quickKeys||"[]"')))[2];
};
const mkrec = async (c) => {
  await c.eval('window.omw.state.lastRecordLocalId = ""; 1');
  await c.cmd(`mkrec:${CUIRASS}`);
  await c.waitFor('String(window.omw.state.lastRecordLocalId||"") !== ""', STEP, `${c.name}: the cuirass was made`);
  return String(await c.eval('window.omw.state.lastRecordLocalId'));
};
const storedUntil = async (ctx, ok, what) => {
  let doc = null;
  for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(2_000)) {
    doc = await docByGlobal(ctx, MARK, MARK_VALUE);
    if (doc && ok(doc)) return doc;
  }
  assert.fail(`B's stored record never held ${what}: quickKeys ${JSON.stringify(doc?.quickKeys)}, inventory ${JSON.stringify((doc?.inventory ?? []).filter((e) => String(e.id).startsWith('mp_')))}`);
};
const has = (doc, id) => (doc.inventory ?? []).some((e) => e.id === id);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('made-a', '', BOOT);
  let b = await ctx.launchClient('made-b', '', BOOT);
  for (const c of [a, b]) await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name}: settled (baselineReady)`);
  await b.cmd(`gvar:${MARK}:${MARK_VALUE}`);
  await b.waitFor(hasExpr('globalVars', MARK, MARK_VALUE), STEP, 'B: marker global set');

  // --- 1. the made spell, with nothing made in the pack.
  await b.cmd('mintspell:light:10:30');
  await b.waitFor('String(window.omw.state.mintedSpell||"") !== ""', STEP, 'B: the spell was made and learned');
  const spellLocal = String(await b.eval('window.omw.state.mintedSpell'));
  const spellNet = await netIdOf(b, spellLocal);
  await b.cmd(`quickkey:3:spell:${spellLocal}`);
  await ctx.sleep(1_000);
  assert.equal(String((await key3(b))?.id).toLowerCase(), spellLocal.toLowerCase(), 'B: key 3 holds the made spell before the relog');
  const doc = await storedUntil(ctx, (d) => d.quickKeys?.[2]?.id === spellNet && (d.spells ?? []).includes(spellNet), `${spellNet} in the book and on key 3`);
  assert.equal((doc.inventory ?? []).some((e) => String(e.id).startsWith('mp_')), false, 'B holds nothing made (else this proves only what s153 does)');

  const spellBack = async (n) => {
    await b.waitFor(`JSON.parse(window.omw.state.netRecords||"{}")[${JSON.stringify(spellNet)}] !== undefined`, STEP, `login ${n}: the spell's record came`);
    const local = (await netRecords(b))[spellNet];
    let k = await key3(b);
    for (const until = Date.now() + 20_000; k?.type !== 1 && Date.now() < until;) { await ctx.sleep(2_000); k = await key3(b); }
    ctx.log(`login ${n}: ${spellNet} is ${local}; key 3 = ${JSON.stringify(k)}`);
    assert.ok(k?.type === 1 && String(k.id).toLowerCase() === String(local).toLowerCase(), `login ${n}: key 3 lost the made spell: ${JSON.stringify(k)}`);
  };
  b = await relogFresh(ctx, b, 'made-b', BOOT);
  await spellBack(1);

  // --- 2. the same cuirass, made first by A.
  const net = await netIdOf(a, await mkrec(a));
  const mine = await mkrec(b);
  assert.equal(await netIdOf(b, mine), net, 'the same content must be one server record, and A made it first');
  assert.equal(await countOf(b, mine), 1, 'B holds the cuirass');
  await storedUntil(ctx, (d) => has(d, net), `${net} in the pack`);
  for (const n of [2, 3]) {
    b = await relogFresh(ctx, b, 'made-b', BOOT);
    await b.waitFor(`JSON.parse(window.omw.state.netRecords||"{}")[${JSON.stringify(net)}] !== undefined`, STEP, `login ${n}: the record of a cuirass A made first came with the login`);
    const local = (await netRecords(b))[net];
    const have = await countUntil(ctx, b, local, (v) => v === 1);
    assert.equal(have, 1, `login ${n}: the cuirass is not in the pack (${have} of ${local})`);
    await spellBack(n);
    await ctx.sleep(8_000); // what this session declares is what the next one gets
    assert.ok(has(await storedUntil(ctx, (d) => has(d, net), `${net} after login ${n}`), net));
  }
  const errs = [...a.luaErrors(), ...b.luaErrors()];
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a made spell and an item another player made first survive a login');
}
