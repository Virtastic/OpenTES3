// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s156: AN INVISIBLE FRIEND IS INVISIBLE ON YOUR SCREEN. The owner's temporary effects were
// forwarded to the world peer only (the avatar is the body that matters), so a friend who
// cast Invisibility or Chameleon stayed a solid, walking figure to everyone else -- the one
// effect whose whole point is what OTHERS see. Now every client gets the op and keeps the
// visible part of it for the puppet. Asserted on B's puppet of A: no temporary effect before
// the potion, the potion's record after, and gone when A dispels it.
import assert from 'node:assert/strict';
import { drink } from './_journey.mjs';

const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };

async function actives(c) {
  await c.eval("if (window.omw.state) window.omw.state.actives = null; 'cleared';");
  await c.cmd('actives');
  await c.waitFor("typeof window.omw.state.actives === 'string'", 10_000, 'actives answered');
  return String(await c.eval('window.omw.state.actives')).split(',').filter(Boolean);
}
// Invisibility for 60 s from a potion: the server refuses the spell this made until 2026-12-25 (finding 1690, _journey.mjs drink). The same relay carries both;
// a real cast, by a scroll, is s2157's.
const POTION = 'p_invisibility_e';

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-b', '', BOOT)]);
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'A is settled');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 120_000, 'the cell is peer-held');
  const idA = await a.eval('window.omw.state.playerId');
  const rowOf = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(idA))}]||{})`;
  await b.waitFor(`${rowOf}.x !== undefined`, STEP, 'B has a puppet of A');
  const seenOnB = async () => JSON.parse(await b.eval(`JSON.stringify(${rowOf}.actives||[])`));
  await ctx.sleep(2_000);
  const ownBefore = await actives(b); // B's own list carries racial abilities (resist fire); compare, never assume empty
  const before = await seenOnB();
  ctx.log(`B's puppet of A before the potion: [${before}]`);
  assert.equal(before.length, 0, `B's puppet of A already carries effects [${before}]`);

  // A turns invisible. B's puppet must carry the effect.
  await drink(ctx, a, POTION);
  const drunk = Date.now();
  let seen = [];
  const by = Date.now() + 15_000;
  while (Date.now() < by && seen.length === 0) { await ctx.sleep(500); seen = await seenOnB(); }
  ctx.log(`B's puppet of A after the potion: [${seen}]`);
  assert.equal(seen.length, 1, 'B does not see A\'s invisibility: the effect op reached the peer only');

  // A dispels it: B's puppet is solid again.
  assert.ok(Date.now() - drunk < 40_000, 'the potion is nearly over by itself: the dispel would prove nothing');
  await a.cmd(`dispel:${POTION}`);
  const by2 = Date.now() + 15_000;
  while (Date.now() < by2 && seen.length > 0) { await ctx.sleep(500); seen = await seenOnB(); }
  ctx.log(`B's puppet of A after the dispel: [${seen}]`);
  assert.equal(seen.length, 0, 'B still sees A as invisible after A dispelled it');
  // And B's own body was never touched.
  // As SETS: the engine lists an innate ability twice for a while after a record apply and
  // collapses it later (#116: [resist fire_75, resist fire_75] -> [resist fire_75]); that is
  // not A's effect arriving. What must not appear is anything that was not there before.
  const own = await actives(b);
  const uniq = (l) => [...new Set(l)].sort();
  assert.deepEqual(uniq(own), uniq(ownBefore), `B's own body changed with A's effect: [${ownBefore}] -> [${own}]`);
  ctx.log('PASS: an invisible friend is invisible on the other screen, and solid again when dispelled');
}
