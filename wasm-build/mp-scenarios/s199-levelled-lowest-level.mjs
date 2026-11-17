// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s199: A SPROUT'S CELL ROLLS SPROUT SPAWNS, AND A VETERAN WALKING IN DOES NOT RE-SCALE IT
// (OT3-97, OT3-146, OT3-598; QA-PLAYTEST-V2 section 1 "Levelled spawns"). Levelled creature lists
// roll on the sim peer, once, while it LOADS their cell (creaturelevlist.cpp
// insertObjectRendering), against mwmechanics/actors.cpp nearestAvatarLevel: the LOWEST level
// among the avatar bodies in the list's own cell (OT3-97, read from the cell's refs since
// OT3-598), else the LOWEST among the avatars in the 3x3 around it, else the nearest avatar
// anywhere (both from the peer's avatar registry since OT3-663), else the peer's level-1 dummy:
//   "[mp] levelled spawn <list> rolled at level N (lowest avatar in the cell, else its 3x3, else the nearest) -> <creature>"
//   "[mp] levelled spawn <list> rolled at the dummy's level (no avatar) -> <creature>"
//
// THE SERVER'S OWN PEER (managedPeer), and that is the point (OT3-662). A peer loads a cell
// because the server ANCHORS it there (simPeerPass, SimAnchors: the 3x3 around every player).
// This scenario used to start a peer by hand at -2,-9. A hand-started peer gets no anchors (a
// server without [simPeer] never runs simPeerPass), so it held its own 3x3 around Seyda Neen and
// nothing else: the two bodies were follow-teleported into a -2,-7 it never loaded, no list
// there ever rolled, and sweeps 4 and 5 failed "nothing measured" whatever the engine did.
//
// Setup: both join in Seyda Neen (-2,-9); L stays level 1; H climbs to 13 one level at a time
// (the server refuses a jump, #369) and the peer's avatar of H must say 13. Then L snaps into
// -2,-7 (two cells north: outside Seyda Neen's 3x3, so the peer loads it for L) while H is still
// in Seyda Neen; once the peer has rolled, H snaps onto the spawn spot in -2,-7 and both stay.
// Asserted on the peer's own roll lines (simpeer.output, by server time):
//   - the peer rolled at least one list after L left Seyda Neen (a roll list that stayed empty
//     must not pass, backlog 240; the failure says whether the peer loaded the cell at all);
//   - EVERY roll reports level 1: the six lists of -2,-7 itself (L's body is in the cell's refs
//     but not yet in the scene when they roll, OT3-598) and those of the ring cells loaded with
//     it (-3,-7, -2,-6, -3,-6, -1,-6: L is the nearest avatar) -- never H's 13, although H is an
//     avatar the peer simulates two cells away, and then stands on the spawn spot itself.
//
// LIMIT (say it, do not hide it): a list rolls ONCE, when the peer loads the cell, and the peer
// loads it within a frame of the first body's arrival. So the order is forced (L first) and this
// cannot show a roll with BOTH bodies in the cell -- the case where "lowest" differs from
// "nearest". Covering that needs a peer-side hook that re-rolls a list on demand (not present).
// The lowest-level rule itself is source-pinned by server/test/levelledspawnscope.test.ts.
//
// OT3-663, after the verdict: L hops on alone to -3,-4 while H stays in -2,-7. The peer loads a
// ring in order of distance from its own dummy (Seyda Neen), so -2,-4, -3,-5 and -2,-3 load
// BEFORE the cell L's body is waiting in, and that body is not in the actor list until its cell
// is inserted: those lists used to take the nearest avatar the actor list had, H at 13. They now
// read the avatar registry and take the lowest level in their own 3x3 (L's 1; H is three rows
// away). Asserted when the hop completes and the peer rolled something: no roll at H's level,
// every roll at 1, and none blind (L is in the registry the whole time).
// RETAIL DATA + the managed peer.
import assert from 'node:assert/strict';
import { BOOT, NL, RETAIL, SEYDA, STEP, srvEvents } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
const HIGH = 13;
const SPOT_H = '-12500,-53100,512'; // the s109 spot inside -2,-7, beside ex_bittercoast_lev+0
const SPOT_L = '-10400,-50200,512'; // the same cell, ~3400 u north-east of it
const SPOT_ON = '-20480,-28672,1200'; // the middle of -3,-4 (the measured hop)
const RING = ['-2,-7', '-3,-7', '-1,-7', '-2,-6', '-3,-6', '-1,-6']; // what L's arrival makes the peer load

const said = (e) => String(e.text ?? '').replace(/^.*\[mp\] /, '');
const levelOf = (line) => Number((line.match(/rolled at level (\d+)/) || [])[1]);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const l = await ctx.launchClient('lvl-low', '', BOOT);
  const h = await ctx.launchClient('lvl-high', '', BOOT);
  for (const c of [l, h]) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets Seyda Neen (the peer holds it)`);

  // The peer's word, by the server's timestamps (never an index into a tail: the tail slides).
  // The supervisor folds a line repeated verbatim within a second into one entry with `times`.
  const peerSaid = (re, since = 0) => srvEvents(ctx, 'simpeer.output').filter((e) => Date.parse(e.ts) >= since && re.test(String(e.text ?? '')));
  const rollsSince = (since) => peerSaid(/\[mp\] levelled spawn .* rolled at level \d+/, since)
    .flatMap((e) => Array(Math.max(1, Number(e.times) || 1)).fill(said(e)));

  for (let lvl = 2; lvl <= HIGH; lvl++) { await h.cmd(`setlevel:${lvl}`); await ctx.sleep(1_500); }
  await h.cmd('levelof');
  await h.waitFor(`String(window.omw.state.levelOf||"") === "${HIGH}"`, STEP, `H is level ${HIGH}`).catch(() => {});
  ctx.log(`H level: ${await h.eval('window.omw.state.levelOf')}`);
  // The progression diff carries the level to the server, and the avatar doc to the peer: the
  // peer's body of H must BE 13, or "no roll used 13" would prove nothing about H.
  const body13 = new RegExp(`\\[mp\\] avatar doc stats: .*\\blevel=${HIGH}\\b`);
  for (const until = Date.now() + 60_000; Date.now() < until && peerSaid(body13).length === 0;) await ctx.sleep(1_000);
  assert.ok(peerSaid(body13).length > 0, `H's level ${HIGH} never reached its avatar on the peer (no "avatar doc stats: ... level=${HIGH}" line)`);

  // --- L alone into -2,-7: the peer loads the cell for L and rolls its lists.
  const since = Date.now();
  await l.cmd('snapto:' + SPOT_L);
  await l.waitFor('String(window.omw.state.cell||"") === "-2,-7"', STEP, 'L stands in -2,-7');
  let rolls = [];
  for (const until = Date.now() + 180_000; Date.now() < until && rolls.length === 0; await ctx.sleep(2_000)) rolls = rollsSince(since);
  const why = () => {
    const spawned = srvEvents(ctx, 'world.spawn').filter((e) => Date.parse(e.ts) >= since && RING.includes(String(e.cellKey)));
    const moved = peerSaid(/\[mp\] avatar #\d+ follow-teleport/, since).map(said);
    return `peer anchors: ${JSON.stringify(srvEvents(ctx, 'simpeer.anchors').at(-1) ?? null)}; follow-teleports: ${moved.join(' | ') || 'none'}; `
      + `creatures the peer named in ${RING.join(' ')} since: ${spawned.length}${spawned.length ? ` (${spawned.map((e) => `${e.recordId}@${e.cellKey}`).join(', ')}): `
        + 'it loaded the ring and rolled with NO avatar in sight (level 0: the dummy, unlogged)' : ': it never loaded the ring, or rolled nothing there'}`;
  };
  assert.ok(rolls.length > 0, `no levelled roll was logged after L arrived in -2,-7 (nothing measured). ${why()}`);
  await ctx.sleep(8_000); // the rest of the ring's cells load a few per frame
  const alone = rollsSince(since).length;

  // --- H walks in, onto the spawn spot.
  await h.cmd('snapto:' + SPOT_H);
  await h.waitFor('String(window.omw.state.cell||"") === "-2,-7"', STEP, 'H stands in -2,-7 too');
  await ctx.sleep(10_000);
  rolls = rollsSince(since);
  ctx.log(`peer rolls since L left Seyda Neen (${rolls.length}; ${alone} before H walked in):${NL}  ${rolls.join(NL + '  ')}`);
  const levels = rolls.map(levelOf);
  const high = rolls.filter((_, i) => levels[i] >= HIGH);
  assert.equal(high.length, 0, `a roll used the veteran's level ${HIGH} in a cell a level-1 player loaded:${NL}  ${high.join(NL + '  ')}`);
  assert.ok(levels.every((v) => v === 1), `every roll must use the lowest level present (1): ${levels.join(', ')}`);
  ctx.log(`PASS: ${rolls.length} levelled roll(s) in the cells a level-1 player loaded, all at level 1; a level-${HIGH} player two cells away, then in the cell, changed none`);

  // --- OT3-663: the ring cells that load before the arrival cell roll at L's level too.
  const hop = Date.now();
  try {
    await l.cmd('snapto:' + SPOT_ON);
    await l.waitFor('String(window.omw.state.cell||"") === "-3,-4"', STEP, 'L stands in -3,-4');
  } catch (e) {
    ctx.log(`OT3-663: the hop to -3,-4 did not complete (${String(e.message).split(NL)[0]}); nothing measured, the verdict above stands`);
    return;
  }
  await ctx.sleep(25_000);
  const far = rollsSince(hop);
  const blind = peerSaid(/\[mp\] levelled spawn .* rolled at the dummy's level/, hop).map(said);
  ctx.log(`OT3-663, L alone into -3,-4 with H (level ${HIGH}) left in -2,-7: ${far.length} roll(s), levels in load order ${far.map(levelOf).join(',') || 'none'}; `
    + `at H's level: ${far.filter((x) => levelOf(x) >= HIGH).length}; blind: ${blind.length}${NL}  ${[...far, ...blind].join(NL + '  ')}`);
  if (far.length === 0 && blind.length === 0) { ctx.log('OT3-663: the peer rolled nothing around -3,-4 (no lists loaded there); nothing to assert'); return; }
  assert.equal(far.filter((x) => levelOf(x) >= HIGH).length, 0, `a ring cell around -3,-4 rolled at the veteran's level ${HIGH} (H is three cells away; OT3-663)`);
  assert.ok(far.every((x) => levelOf(x) === 1), `every roll around -3,-4 must use L's level 1: ${far.map(levelOf).join(', ')}`);
  assert.equal(blind.length, 0, `a list around -3,-4 rolled with no avatar at all although L was arriving (OT3-663):${NL}  ${blind.join(NL + '  ')}`);
  ctx.log(`PASS (OT3-663): ${far.length} roll(s) around -3,-4, all at L's level 1`);
}
