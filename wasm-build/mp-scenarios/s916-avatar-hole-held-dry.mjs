// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s916: A PLAYER STANDING WHERE THE SIM PEER'S AVATAR HAS NO FLOOR DOES NOT DROWN (OT3-916).
// On 871d1e5d (s712) both avatars fell out from under Old Mournhold: Manor District at
// (1686,-481): the retail collision of in_moldcave2_s_05 (2048,-768,896, rot 270) ends there (its
// floor slopes up to z ~885 over the spot and has nothing south of y -500), the owners' clients
// stood at z 780-783, and the peer's real body dropped to the sewer bottom at z -965 under the
// cell's water (-800). OT3-895 put it back on the owner's pose three times a minute (it fell
// again each time), then "left where it is", and A's avatar drowned over 3.5 min: the peer's hp
// is the player's, so the player died standing dry. s712 avoids the spot since OT3-915; this
// scenario stands on it on purpose.
// What it proves (OT3-916's two layers):
//   1. A stands at the spot (snapto: lands on the client's floor there) and holds still for
//      HOLD_S. A's health on the peer does not fall (no drowning) and A does not die: while the
//      owner's feet are above the water the avatar is held dry (mp.setAvatarDry ->
//      actors.cpp updateDrowning keeps the breath full), so any "submerged" probe line for A's
//      avatar reads a full breath.
//   2. When the peer's body does fall (the run says REPRODUCED), a put-back lands it on a floor
//      the body can stand on (avatar.lua mpFindFloor: "put back on a floor N from its owner") or
//      on the last spot it stood on, and it stops falling: no fall line in the last 60 s.
//      NOT REPRODUCED (the body held this time) still proves 1.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Old Mournhold: Manor District" is a valid ?start= cell and the managed peer holds it (s712);
//   - A's client stands at the spot dry, as both clients did on 871d1e5d (z 780-783); a client
//     that falls into the water itself fails the run by name (that is not this ticket);
//   - nothing hostile reaches A in the Manor District during the hold (none did in s712).
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, srvEvents } from './_phase.mjs';
import { barsOf, toughen } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { skipped } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const START = 'Old Mournhold: Manor District';
// s712's PEER_HOLE at the hideout activator's z (763) + 40, as s712's snap was on 871d1e5d.
const HOLE = { x: 1686, y: -481, z: 803 };
const WATER = -800; // Tribunal.esm CELL "Old Mournhold: Manor District" WHGT
const HOLD_S = 180; // three fallheal windows (fallheal.HEAL_WINDOW 60)
const SETTLED_S = 60; // the last part of the hold: a body on a floor falls no more

const cellIs = (cell) => `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`;
const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const a = await ctx.launchClient('hole-a', '', { ...BOOT, startCell: START });
  await a.waitFor(cellIs(START), 180_000, `A starts in "${START}"`);
  await a.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 180_000, `A: "${START}" has a holder (the managed peer)`);
  // A bigger pool: a drowning (3 hp/s after 20 s of breath) is then a measured loss, not a death.
  const max = await toughen(ctx, a, 3);
  if (max > 0) await a.cmd(`sethp:${max}`);
  await ctx.sleep(4_000);
  const id = String(await a.eval('window.omw.state.playerId'));
  const tag = `avatar #${id} `;
  const start = await barsOf(a);
  assert.ok(start && start.c > 0, `A's bars are not reported by the peer (${JSON.stringify(start)})`);

  const since = new Date().toISOString();
  await snapTo(ctx, a, HOLE, { cell: START, within: 150, what: 'the Manor District spot the peer has no floor under (OT3-916)' });
  const t0 = Date.now();
  let low = Infinity, cur = start;
  while (Date.now() - t0 < HOLD_S * 1000) {
    await ctx.sleep(5_000);
    cur = (await barsOf(a)) || cur;
    const p = await poseOf(a);
    if (p) low = Math.min(low, p.z);
    ctx.log(`t+${Math.round((Date.now() - t0) / 1000)}s peer ${cur.c}/${cur.b}; A at ${p ? `(${p.x.toFixed(0)},${p.y.toFixed(0)},${p.z.toFixed(0)})` : '?'}`);
    if (start.c - cur.c > 40) break; // drowning: stop well before a death
  }

  const mine = srvEvents(ctx, 'simpeer.output').filter((e) => String(e.ts ?? '') >= since && String(e.text ?? '').includes(tag));
  const text = (e) => String(e.text ?? '');
  const falls = mine.filter((e) => text(e).includes('fell through'));
  const onFloor = falls.filter((e) => /put back on (a floor|the last spot it stood on)/.test(text(e)));
  const onOwner = falls.filter((e) => /put back on its owner/.test(text(e)));
  const submerged = mine.filter((e) => text(e).includes('submerged:'));
  const end = Date.now();
  const late = falls.filter((e) => Date.parse(e.ts) > end - SETTLED_S * 1000);
  ctx.log(`${falls.length ? 'REPRODUCED' : 'NOT REPRODUCED'}: ${falls.length} fall line(s) for A's avatar (${onFloor.length} put back on a floor or its last spot, ${onOwner.length} on its owner), ${submerged.length} submerged probe line(s)`);
  for (const e of [...falls, ...submerged].slice(-8)) ctx.log(`  peer: ${text(e).slice(text(e).indexOf('[mp]'))}`);

  // The owner stood dry: else this is a client fall, not OT3-916.
  assert.ok(low > WATER + 100, `A's own client fell to z ${low.toFixed(0)} (the water is at ${WATER}): the client lost the floor too, which is not what this scenario measures`);
  const deaths = srvEvents(ctx, 'player.death').filter((e) => e.name === a.name && String(e.ts ?? '') >= since);
  assert.equal(deaths.length, 0, `A died standing dry at the spot (${JSON.stringify(deaths.at(-1))}): the peer's avatar drowned the player`);
  assert.ok(start.c - cur.c <= 2, `A lost ${start.c - cur.c} health on the peer standing dry for ${HOLD_S} s (${start.c} -> ${cur.c}): the avatar drowned or was hurt under the floor`);
  for (const e of submerged) {
    const m = /breath=(-?[\d.]+)/.exec(text(e));
    assert.ok(m && Number(m[1]) >= 19, `A's avatar ran out of breath while its owner stood dry (mp.setAvatarDry not held): ${text(e)}`);
  }
  if (falls.length > 0) {
    assert.ok(onFloor.length > 0, `the peer's body fell ${falls.length}x and was never put back on a floor or its last spot (only on its owner's pose, which it falls from): ${falls.map(text).slice(-3).join(' || ')}`);
    assert.equal(late.length, 0, `the body still fell in the last ${SETTLED_S} s of the hold (${late.length}x): the floor it was put on did not hold it: ${late.map(text).slice(-3).join(' || ')}`);
  }
  ctx.log(`PASS: A stood ${HOLD_S} s at (${HOLE.x},${HOLE.y}) and kept ${cur.c}/${cur.b}${falls.length ? `; the peer's body fell ${falls.length}x and ended on a floor` : ''}`);
}
