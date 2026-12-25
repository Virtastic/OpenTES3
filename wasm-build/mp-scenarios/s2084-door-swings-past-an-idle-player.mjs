// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2084: A PLAYER WHO STANDS WHERE A DOOR OPENS DOES NOT HOLD IT SHUT FOR THE OTHERS (finding 1113).
//   A shop in Vivec with one swinging door. B stands still, once on each side of it, and A opens the door from across the room.
//   0. The control: with nobody near, the door opens fully on both screens.
//   1. On one of the two sides B is in the door's way: B's own body holds it on B's own screen, as in the original. That is
//      how this test knows the side, and that the spot is right.
//   2. There the door is fully open on A's screen all the same (before: it stopped on B's copy for as long as B stood there).
//   3. B was not pushed, and once B steps away the door finishes on B's screen too.
// RETAIL DATA + TEST_HOOKS (door:toggle, snapto:). About 3 minutes. Unrun at commit time.
// ASSUMPTION ONLY A REAL RUN CAN CONFIRM: the two spots (the room's own path points) are level floor.
import assert from 'node:assert/strict';
import { RETAIL } from './_phase.mjs';
import { pair } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const ROOM = 'Vivec, Telvanni Enchanter';
export const DOOR = { id: 'in_velothismall_ndoor_01', x: 320, y: 32, z: -128 }; // its hinge
export const FAR = { a: { x: 508, y: -124, z: -128 }, b: { x: 479, y: -18, z: -128 } };
export const SIDES = [{ x: 259, y: -28, z: -128 }, { x: 384, y: -29, z: -128 }];
const SWING_MS = 4_000, PUSH_U = 24;

const posOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"')) || 'null');
const snap = (c, p) => c.cmd(`snapto:${p.x},${p.y},${p.z + 8}`);
const door = async (c) => ({ open: await c.eval('window.omw.state.doorOpen') === 'true', turning: await c.eval('window.omw.state.doorTurning') === 'true' });
const stands = (d) => `${d.open ? 'open' : 'shut'}${d.turning ? ', held on its way' : ''}`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(ROOM)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const { a, b } = await pair(ctx, 'ds', ROOM);
  for (const c of [a, b]) {
    await c.dismissTour().catch(() => {});
    await c.waitFor('window.omw.state.doorTurning === "false"', 30_000, `${c.name}: door mirror live`);
  }
  await snap(a, FAR.a);
  const toggle = async () => { await a.cmd('door:toggle'); await ctx.sleep(SWING_MS); return { a: await door(a), b: await door(b) }; };

  // --- 0. nobody in the way.
  await snap(b, FAR.b);
  await ctx.sleep(3_000);
  const free = await toggle();
  for (const who of ['a', 'b']) assert.deepEqual(free[who], { open: true, turning: false }, `control: the door is open on ${who}'s screen (${stands(free[who])})`);
  await toggle();

  let held = 0;
  for (const side of SIDES) {
    await snap(b, side);
    await ctx.sleep(3_000);
    const at = await posOf(b);
    const now = await toggle();
    ctx.log(`B at ${Math.round(at.x)},${Math.round(at.y)}: on A's screen the door is ${stands(now.a)}, on B's ${stands(now.b)}`);
    assert.deepEqual(now.a, { open: true, turning: false }, `1113: the door opened on A's screen (${stands(now.a)})`);
    if (now.b.turning) {
      held++;
      const after = await posOf(b);
      assert.ok(Math.hypot(after.x - at.x, after.y - at.y) < PUSH_U, 'B was not pushed');
    }
    await snap(b, FAR.b);
    await b.waitFor('window.omw.state.doorTurning === "false" && window.omw.state.doorOpen === "true"', 10_000, 'the door finishes on B\'s screen once B is away');
    const shut = await toggle();
    assert.deepEqual([shut.a.open, shut.b.open], [false, false], 'and shuts again on both');
  }
  assert.equal(held, 1, 'control: on one side B stood in the way of the door on their own screen');
  ctx.log('ok: an idle player does not hold a door shut for the others');
}
