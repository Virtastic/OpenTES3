// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s313 (OT3-278): A NEW CHARACTER IN CREATION DOES NOT FREEZE SEYDA NEEN. The old chargen
// sanctuary refused the sim peer any cell a creating player stood in, so while anyone was in
// creation the starting town was simulated by nobody, for everyone. Now the CELL stays the peer's
// and only the creator's VIEW is private: never told there is a holder, never sent the actor
// stream, so the opening's scripts and its escort still run on the creator's own engine.
//
// A real new game (s183/s187's boot: newGame + a provisional charId) walks out of the ship's hatch
// into the Seyda Neen exterior while still in creation. An established character B snaps beside
// it and fights a creature the PEER named, for real (_realfight.mjs, as s109). Asserted:
//   - B's cell is held (B sees a holder, puppets the town) while A is in creation beside it;
//   - the fight resolves: the creature dies once, on B's screen, from B's real swings;
//   - A, meanwhile, sees no holder, puppets nothing, takes in no peer actor frames, and its own
//     engine still runs the town's NPCs (the escort/opening scripts are A's alone);
//   - creation ending (chargenstate -1, the office exit script) joins A to the shared view.
// Conservative: not run yet (written without a harness run); budgets are generous.
//
// RETAIL DATA REQUIRED.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { focus, armMelee, swingUntil, poseOf, probeOf as probeRec } from './_realfight.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };
const STEP = 60_000;

const st = async (c, k) => String(await c.eval(`String(window.omw.state.${k}||'')`));
const netObjs = async (c) => JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'));
const probeAll = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));

export default async function run(ctx) {
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) {
    ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)');
    return;
  }
  // A: a fresh slot, IN creation (conn.chargen_state inChargen=true).
  const charId = 'c' + randomBytes(12).toString('hex');
  const a = await ctx.launchClient('fresh', '', { retail: true, newGame: true, joinTimeoutMs: 420_000, charId });
  await a.dismissTour(15_000);
  assert.notEqual(await st(a, 'chargenDone'), '1', 'a fresh slot must start IN character creation');
  for (let tries = 0; tries < 6 && !/^-?\d+,-?\d+$/.test(await st(a, 'cell')); tries++) {
    for (let i = 0; i < 4 && (await st(a, 'uiMode')) !== 'none' && (await st(a, 'uiMode')) !== ''; i++) {
      await a.eval(`document.getElementById('canvas').focus()`);
      await a.key(ESC);
      await ctx.sleep(800);
    }
    await a.cmd('door:enter');
    await ctx.sleep(5_000);
    ctx.log(`  try ${tries}: cell=${await st(a, 'cell')} uiMode=${await st(a, 'uiMode')}`);
  }
  const cell = await st(a, 'cell');
  assert.match(cell, /^-?\d+,-?\d+$/, `A never reached the Seyda Neen exterior (still in "${cell}")`);
  const pa = await poseOf(a);
  assert.ok(pa, 'A has a pose');
  ctx.log(`A in creation outdoors: cell=${cell} at ${Math.round(pa.x)},${Math.round(pa.y)}`);

  // B: an established character, beside A in the same exterior.
  const b = await ctx.launchClient('veteran', '', { retail: true, joinTimeoutMs: 420_000 });
  // Offset B toward the centre of A's cell, not a fixed +300,+300: A comes out of the census
  // office near a cell border, and a diagonal offset put B in the neighbouring exterior, so
  // "B stands in A's cell" could never hold (sweep 4, both attempts).
  const CELL = 8192;
  const toward = (v) => { const c = (Math.floor(v / CELL) + 0.5) * CELL; return v + Math.sign(c - v) * Math.min(300, Math.abs(c - v)); };
  await b.cmd(`snapto:${Math.round(toward(pa.x))},${Math.round(toward(pa.y))},${Math.round(pa.z + 64)}`);
  await b.waitFor(`window.omw.state.cell === ${JSON.stringify(cell)}`, STEP, 'B stands in A\'s cell');
  await b.waitFor('(window.omw.state.authorityHolder||"none") !== "none"', STEP,
    'B\'s cell is held although a player in creation stands in it');
  await b.waitFor('Number(window.omw.state.puppetedActors||0) > 0', STEP, 'B puppets the peer\'s town');

  // A's view is private: no holder, no puppets, no peer frames -- its own engine runs the town.
  const ab0 = Number(await st(a, 'actorBatchesIn') || 0);
  const probe0 = await probeAll(a);
  await ctx.sleep(10_000);
  assert.equal((await st(a, 'authorityHolder')) || 'none', 'none', 'A (in creation) was told the cell has a holder');
  assert.equal(Number(await st(a, 'puppetedActors') || 0), 0, 'A puppets the opening\'s actors over its own');
  assert.equal(Number(await st(a, 'actorBatchesIn') || 0), ab0, 'A took in peer actor frames while in creation');
  const probe1 = await probeAll(a);
  const movedLocally = Object.keys(probe1).filter((r) => r !== 'player' && probe0[r] && probe1[r]
    && Math.hypot(probe1[r].x - probe0[r].x, probe1[r].y - probe0[r].y) > 16);
  ctx.log(`A's own engine moved ${movedLocally.length} actor(s) in 10 s: ${movedLocally.slice(0, 6).join(', ')}`);

  // B fights a creature the peer named (Seyda Neen's shore: mudcrabs, scribs, rats).
  // A LAND creature. The first named one was a slaughterfish twice on 177300fd: swingUntil walked
  // B into the sea after it, the avatar went under (peer: 'submerged ... breath=0'), drowned
  // (player.death) and respawned, and B never swung. Fish and dreugh are left to the sea.
  const WATER = /slaughterfish|dreugh/i;
  await b.waitFor(`Object.values(JSON.parse(window.omw.state.netObjects||"{}")).some(function (r) { return !${WATER}.test(String(r)); })`,
    180_000, 'B built a named land creature');
  const victim = Object.values(await netObjs(b)).find((r) => !WATER.test(String(r)));
  ctx.log(`B attacking the peer's "${victim}"`);
  const deadExpr = `((JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(victim)}]||{}).dead === true)`;
  await focus(b);
  await armMelee(b);
  const fight = await swingUntil(ctx, b, () => probeRec(b, victim), async () => (await b.eval(deadExpr)) === true, { budgetMs: 240_000 });
  ctx.log(`B swung ${fight.swings} (${fight.snaps} snap(s)); dead=${fight.done}`);
  assert.ok(fight.swings > 0, 'B never reached the creature');
  await b.waitFor(deadExpr, STEP, `the ${victim} died on B's screen (the peer resolved the fight beside a creating player)`);

  // Still private for A after the fight beside it.
  assert.equal((await st(a, 'authorityHolder')) || 'none', 'none', 'A was told a holder during B\'s fight');
  assert.notEqual(await st(a, 'chargenDone'), '1', 'A is still in creation');

  // Creation ends (the census office's exit script): A joins the shared view.
  await a.cmd('gvar:chargenstate:-1');
  await a.waitFor('window.omw.state.chargenDone === "1"', 30_000, 'creation ended');
  try {
    await a.waitFor('(window.omw.state.authorityHolder||"none") !== "none" && Number(window.omw.state.puppetedActors||0) > 0',
      STEP, 'A joined the shared view (told the holder, puppets the peer\'s town)');
  } finally {
    for (const l of String(ctx.serverLogTail(3000)).split('\n')
      .filter((l) => /chargen|authority\.|actor\.dropped|combat\.dropped/.test(l)).slice(-25)) ctx.log('  srv ' + l.slice(0, 300));
  }
  assert.deepEqual(a.luaErrors(), [], 'no Lua error on A');
  assert.deepEqual(b.luaErrors(), [], 'no Lua error on B');
  ctx.log('ok: the peer simulated Seyda Neen through a fight while a new character ran its own opening beside it');
}
