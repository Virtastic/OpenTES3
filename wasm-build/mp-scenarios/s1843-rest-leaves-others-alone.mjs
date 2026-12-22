// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1843: MY REST IS NOT YOURS, ON MY SCREEN EITHER. Finding 592. The engine's rest aged the effects of
// every body in range and put every wandering NPC on a random spot of its path grid. On a multiplayer
// client those bodies are copies of people who are awake.
//
// What it proves (A and B in Seyda Neen, the peer holding the street):
//   1. A drinks a five-minute Light (a minted self spell) and B's copy of A carries it;
//   2. B SLEEPS three hours (360 s of effect time; sleep: runs the engine's own rest, rest: only moves the
//      clock): B's copy of A still carries it, and so does A;
//   3. over the two seconds after it began, no NPC on B's screen stands more than 200 u from where it
//      stood just before (a walking NPC covers less; the jump was up to its whole wander distance).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the actorProbe tick (about 1 s) catches the jump before the
// pose stream has pulled the copy back; point 3 is therefore the weaker half.
// RETAIL DATA + sim peer + TEST_HOOKS; an engine with finding 592's fix. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, STEP, probeAll, seydaPair } from './_phase.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const JUMP = 200;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, ['rla-a', 'rla-b']);
  const idA = String(await a.eval('window.omw.state.playerId'));
  const rowA = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idA)}]||{})`;
  await b.waitFor(`${rowA}.x !== undefined`, STEP, 'B draws A');
  const onB = async () => JSON.parse(await b.eval(`JSON.stringify(${rowA}.actives||[])`));
  assert.equal((await onB()).length, 0, 'the copy of A already carries an effect');

  // --- 1. A's own light (s156's cast path).
  await a.eval("window.omw.state.mintedSpell = null; 1");
  await a.cmd('mintspell:light:10:300');
  await a.waitFor("typeof window.omw.state.mintedSpell === 'string'", STEP, 'the spell was minted');
  const spell = await a.eval('window.omw.state.mintedSpell');
  await a.waitFor(`Object.values(JSON.parse(window.omw.state.netRecords||"{}")).includes(${JSON.stringify(spell)})`, STEP, 'the spell is registered');
  await a.cmd('setskill:illusion:65');
  const base = Number(String(await a.eval('window.omw.state.selfMagicka||""')).split('/')[1]) || 40;
  await a.cmd(`setmpbase:${base + 60}`);
  await ctx.sleep(1_500);
  await a.cmd('setmp:300');
  await a.cmd('stance:spell');
  await ctx.sleep(1_000);
  for (let i = 0; i < 4 && (await onB()).length === 0; i++) { await a.cmd('press:500'); await ctx.sleep(4_000); }
  const lit = await onB();
  assert.equal(lit.length, 1, "B's copy of A never carried A's light");

  // --- 2 and 3. B sleeps (past Tribunal's ambush script, which would wake them; s150).
  await b.cmd('quest:tr_dbattack:50');
  await ctx.sleep(3_000);
  const before = await probeAll(b);
  await b.cmd('sleep:3');
  const worst = { d: 0, rec: '' };
  for (const until = Date.now() + 2_000; Date.now() < until; await ctx.sleep(150)) {
    for (const [rec, r] of Object.entries(await probeAll(b))) {
      const p = before[rec];
      if (!p || !r.puppet || (r.n ?? 1) !== 1 || r.dead) continue;
      const d = Math.hypot(r.x - p.x, r.y - p.y);
      if (d > worst.d) Object.assign(worst, { d, rec });
    }
  }
  ctx.log(`after the sleep: farthest move ${Math.round(worst.d)} u ("${worst.rec}")`);
  await ctx.sleep(5_000);
  assert.deepEqual(await onB(), lit, "A's light went out on B's screen because B slept");
  await a.eval("window.omw.state.actives = null; 1");
  await a.cmd('actives');
  await a.waitFor("typeof window.omw.state.actives === 'string'", STEP, 'actives answered');
  assert.ok(String(await a.eval('window.omw.state.actives')).split(',').includes(spell), "A's own light ran out during the test: nothing was proved");
  assert.ok(worst.d < JUMP, `"${worst.rec}" jumped ${Math.round(worst.d)} u on B's screen when B slept`);
  const errs = [...a.luaErrors(), ...b.luaErrors()];
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: B's sleep left A's spell and the townspeople alone");
}
