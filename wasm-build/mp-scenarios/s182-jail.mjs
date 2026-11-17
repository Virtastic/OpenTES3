// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s182: GO TO JAIL. s126 ends where the guard's greeting opens; the choice every caught player
// takes next -- serve the time -- had never been run (backlog 45: "time skip is a local
// advanceTime; skill loss and confiscation unverified").
//
// The `jail` hook calls what the dialogue's "Go to jail" choice calls (World::goToJail): the
// bounty is forfeited, the player is taken to the prison marker, the jail screen runs, days pass.
// Asserted, in multiplayer terms:
//   * the bounty the SERVER holds goes to zero (a relog does not bring the crime back);
//   * the player arrives at the prison marker and stays there (the fair-play gate does not snap
//     a jail transfer back to the scene of the crime), and comes back there after a relog;
//   * the days served reach the world clock as a time request, not as a local-only jump the
//     server then slews away.
// OT3-593: the sentence is taken IN a conversation with a guard, as "Go to Jail." always is
// (Morrowind.esm: Greeting 0 for class Guard, Choice 2 -> GotoJail). The server lowers a
// bounty only inside a held conversation, an arrest, or 10 s after one (#366): the bare `jail`
// hook forfeited the bounty with no conversation and the server rightly refused it. dlg: is a
// real Activate of a Seyda Neen guard (no peer here, so the guard is not Alarmed and greets
// without the crime menu; the hook then runs what Choice 2's result runs).
// OT3-728: WHERE "TAKEN TO THE MARKER" IS JUDGED. The check was "a new cell, or more than 1024 u
// from where the player stood", but Seyda Neen's PrisonMarker is in -2,-9 itself, beside the
// guards' beat: on 1d545cd5 the first try failed it with the player standing exactly on the
// marker (-10204,-71510; the retry, with the guard elsewhere, passed at the same spot). Now the
// player must be ON the marker (Morrowind.esm, cell -2,-9), and stands on the far side of the
// guard from it beforehand, so the scene of the crime is always at least 120 u off the marker
// and a snap back still fails the check.
// RETAIL DATA REQUIRED: the prison markers are Morrowind.esm's.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const BOUNTY = 300; // iDaysinPrisonMod 100 -> three days
const GUARD = 'imperial guard';
// Seyda Neen's PrisonMarker (Morrowind.esm, exterior -2,-9; z is the marker's, the player lands below it).
const MARKER = { cell: '-2,-9', x: -10204, y: -71510, z: 328 };
const MARKER_SLOP = 64; // the engine places the player on the marker itself (0 u off in both 1d545cd5 tries)
export const bootTimeoutMs = 420_000;

const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const timeOf = async (c) => JSON.parse(await c.eval('window.omw.state.gameTime||"{}"'));

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  const a = await ctx.launchClient('jailbird', '', BOOT);
  await a.dismissTour();
  await a.cmd(`bounty:${BOUNTY}`);
  await a.waitFor(`window.omw.state.bounty === "${BOUNTY}"`, 30_000, 'the bounty is on record');
  // Stand beside the guard (the lock is granted only in view, #367).
  await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(GUARD)}]`, 120_000, `a ${GUARD} is near`);
  const g = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'))[GUARD];
  // Beside the guard, on the side away from the prison marker.
  const away = flat(g, MARKER) > 1 ? { x: (g.x - MARKER.x) / flat(g, MARKER), y: (g.y - MARKER.y) / flat(g, MARKER) } : { x: 1, y: 0 };
  await a.cmd(`snapto:${Math.round(g.x + 120 * away.x)},${Math.round(g.y + 120 * away.y)},${Math.round(g.z + 8)}`);
  await ctx.sleep(3_000);
  const cell0 = String(await a.eval('window.omw.state.cell||""'));
  const pose0 = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  const t0 = await timeOf(a);
  const req0 = Number(await a.eval('window.omw.state.timeRequests||0'));
  ctx.log(`before: cell=${cell0} pose=${JSON.stringify(pose0)} ${Math.round(flat(pose0, MARKER))} u from the prison marker gameTime=${JSON.stringify(t0)} bounty=${BOUNTY}`);

  await a.cmd(`dlg:${GUARD}`);
  await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', 30_000, 'the server granted the conversation with the guard');
  await a.cmd('jail');
  await a.waitFor(`String(window.omw.state.uiMode||'') === 'Jail'`, 30_000, 'the jail screen opened');
  await a.waitFor(`String(window.omw.state.uiMode||'') !== 'Jail'`, 120_000, 'the sentence was served');
  await a.waitFor('window.omw.state.bounty === "0"', 30_000, 'the bounty was forfeited');

  // Where they are once the server has had its say.
  await ctx.sleep(8000);
  const cell1 = String(await a.eval('window.omw.state.cell||""'));
  const pose1 = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  const t1 = await timeOf(a);
  const req1 = Number(await a.eval('window.omw.state.timeRequests||0'));
  ctx.log(`after: cell=${cell1} pose=${JSON.stringify(pose1)} gameTime=${JSON.stringify(t1)} timeRequests ${req0}->${req1}`);
  ctx.log(`after: ${Math.round(flat(pose1, MARKER))} u from the prison marker, ${Math.round(dist(pose1, pose0))} u from the scene`);
  assert.ok(flat(pose0, MARKER) > 2 * MARKER_SLOP, `the scene was set on the prison marker itself (${Math.round(flat(pose0, MARKER))} u), so a snap back could not be told apart`);
  assert.ok(cell1 === MARKER.cell && flat(pose1, MARKER) <= MARKER_SLOP,
    `the player was not taken to the prison marker, or was snapped back (cell ${cell1}, ${Math.round(flat(pose1, MARKER))} u from it)`);
  // OT3-743: ON A FLOOR, NOT IN THE VOID. The marker's DESTINATION, (-67, 341, 192) in the Census
  // and Excise Office, lies outside the office's rooms; the release is the marker's OWN spot
  // (JailScreen -> teleportToClosestMarker; server/test/jailrelease.test.ts pins the source).
  // Standing: no void reset since the sentence, and 8 s later the player is still within a
  // fall's reach below the marker (z 328 on the ESM, the ground about 230), not falling.
  const voids = a.logMatches(/falling into the void/).length;
  assert.equal(voids, 0, `the release dropped the player into the void (${voids} "falling into the void" resets)`);
  assert.ok(pose1 && pose1.z > MARKER.z - 400 && pose1.z <= MARKER.z + 1, `the released player is not standing below the marker (z ${pose1 && Math.round(pose1.z)}, marker z ${MARKER.z})`);
  const pose1b = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  assert.ok(pose1b && Math.abs(pose1b.z - pose1.z) < 16, `the released player is still falling (z ${Math.round(pose1.z)} -> ${pose1b && Math.round(pose1b.z)})`);
  assert.ok(req1 > req0, 'the days served never reached the server as a time request');
  assert.ok(t1.abs - t0.abs > 24, `the world clock kept ${(t1.abs - t0.abs).toFixed(1)} h of a three-day sentence`);
  assert.deepEqual(a.luaErrors(), [], 'no Lua error along the way');

  // A relog: the server's copy says the same.
  await ctx.sleep(2000);
  a.close();
  await ctx.sleep(2500);
  const a2 = await ctx.launchClient('jailbird', '', BOOT);
  await a2.waitFor('window.omw.state.restored === "1"', 60_000, 'rejoin restore applied');
  await ctx.sleep(3000);
  const bounty2 = String(await a2.eval('window.omw.state.bounty||""'));
  const pose2 = JSON.parse(await a2.eval('window.omw.state.pose||"null"'));
  ctx.log(`after relog: bounty=${bounty2} cell=${await a2.eval('window.omw.state.cell')} ${Math.round(dist(pose2, pose1))} u from the jail exit`);
  assert.ok(bounty2 === '0' || bounty2 === '', `the crime came back with the relog (bounty ${bounty2})`);
  assert.ok(dist(pose2, pose1) < 256, 'the relog put the player somewhere other than where the sentence left them');
  ctx.log('ok: jailed, time served on the world clock, bounty gone for good, and the player stays where the guards left them');
}
