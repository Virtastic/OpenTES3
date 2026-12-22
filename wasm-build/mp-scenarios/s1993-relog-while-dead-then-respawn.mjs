// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1993: A RELOG WHILE DEAD, THEN THE RESPAWN (OT3-1063 finding 800). A page keeps a player on their
// logout spot for the first 8 s after a login. A respawn whose wait ran out during the reload comes 1.5 s after
// the login: before the fix the player stood at the respawn point for a moment and was then put back beside
// whatever had killed them.
//   1. A and B stand two cells north of Seyda Neen (-2,-7) and agree to a duel; B's blow kills A.
//   2. A reloads the page at once. The wait is 8 s, so it runs out while the page loads.
//   3. The server sends the respawn after the join. A stands up at the respawn point in Seyda Neen, alive, and
//      is there in every sample of the next 12 s.
//   4. B, still at the place of the death, sees A neither standing nor lying there any more.
// ASSUMPTION ONLY A RUN CAN CONFIRM: a reload takes longer than 8 s (logged; a faster one waits out the rest,
// and the respawn then still falls in or near the hold).
// Retail data, managed peer, TEST_HOOKS engine. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL } from './_phase.mjs';
import { cellOf, dist, poseOf } from './_journey.mjs';
import { STEP, twoPlayers, duel, serverEvents } from './_downed.mjs';

export const RESPAWN = { x: -12288, y: -69632, z: 87 }, RESPAWN_CELL = '-2,-9'; // the harness's own for a managed peer
export const FAR = { x: -12500, y: -53100, z: 512 }, FAR_CELL = '-2,-7';
export const NEAR = 700, HOLD_MS = 12_000; // longer than the hold (8 s)
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const serverRules = `
[content]
enforce = "off"
[rules]
pvp = true
downed = false
respawnDelaySeconds = 8
`;

/** null when every sample after the respawn is alive at the respawn point, else the first that is not. */
export function stayedAtRespawn(samples) {
  if (!samples.length) return 'no sample after the respawn';
  for (const s of samples) {
    const where = `${s.at} ms after the respawn`;
    if (s.cell === FAR_CELL) return `${where} A was back where they had died (finding 800)`;
    if (s.cell !== RESPAWN_CELL) return `${where} A was in ${s.cell || 'no cell'}, not ${RESPAWN_CELL}`;
    if (!s.pose || dist({ ...s.pose, z: 0 }, { ...RESPAWN, z: 0 }) > NEAR) return `${where} A was at ${JSON.stringify(s.pose)}, more than ${NEAR} u from the respawn point`;
    if (!(s.hp > 0)) return `${where} A was dead (hp ${s.hp})`;
  }
  return null;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const p = await twoPlayers(ctx, 'relogdead-a', 'relogdead-b');
  const { a, b, idA } = p;
  await b.waitFor('window.omw.state.pvp === "true"', STEP, 'pvp on (the kill is a player blow)');

  // --- 1. the death, away from the respawn point.
  for (const [c, dx] of [[a, 0], [b, 250]]) {
    await c.cmd(`snapto:${FAR.x + dx},${FAR.y},${FAR.z}`);
    await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(FAR_CELL)}`, 60_000, `${c.name} stands in ${FAR_CELL}`);
  }
  const rowOfA = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(idA))}])`;
  await b.waitFor(`!!${rowOfA}`, STEP, 'B sees A there');
  await ctx.sleep(3_000);
  const sent0 = serverEvents(ctx, 'respawn.sent').length;
  await duel(ctx, p);
  await b.cmd(`hitp:${idA}:500`);
  await a.waitFor('JSON.parse(window.omw.state.deathWait||"{}").waiting === true', 60_000, 'A is dead and waiting');
  const died = Date.now();

  // --- 2. the reload.
  await a.eval('window.__omwAllowLeave = true; 1');
  await a.reload();
  await a.waitFor('window.omw.state.state === "Joined"', 300_000, 'A is back in the world after the reload');
  ctx.log(`A joined again ${Math.round((Date.now() - died) / 1000)} s after the death (the wait is 8 s)`);

  // --- 3. the respawn, and that it lasts.
  for (const until = Date.now() + 60_000; serverEvents(ctx, 'respawn.sent').length <= sent0; await ctx.sleep(100)) {
    assert.ok(Date.now() < until, 'the server never sent the respawn after the relog');
  }
  await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(RESPAWN_CELL)} && Number(window.omw.state.hp||"0") > 0`, 60_000, `A stands up in ${RESPAWN_CELL}`);
  const samples = [];
  for (const t0 = Date.now(); Date.now() - t0 < HOLD_MS; await ctx.sleep(200)) {
    samples.push({ at: Date.now() - t0, cell: await cellOf(a), pose: await poseOf(a), hp: Number(await a.eval('Number(window.omw.state.hp||"0")')) });
  }
  const why = stayedAtRespawn(samples);
  assert.equal(why, null, why ?? '');
  ctx.log(`ok 3: ${samples.length} samples in ${HOLD_MS / 1000} s, all alive at the respawn point`);

  // --- 4. the friend's view: the new session's body is not in B's cell.
  const idNew = Number(await a.eval('window.omw.state.playerId'));
  await b.waitFor(`!${rowOfA} && !(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(idNew))}])`, STEP, 'A is gone from the place of the death on B\'s screen');
  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log('PASS: a player who reloaded while dead respawns once, at the respawn point, and stays there');
}
