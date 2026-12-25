// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1813: STRIKING A GUARD WHO CHASES SOMEBODY ELSE IS AN ASSAULT (finding 565). A guard on his way to
// arrest a player takes that player's blow as no new crime and does not fight back: vanilla's rule. The
// engine asked "is he pursuing anybody?", so while he was after A anybody else beat him for free.
//   * A, wanted for 2000 (over iCrimeThreshold 1000: he pursues; under 5000: he does not attack), stands
//     off from a Seyda Neen imperial guard (Respawn: a blow lands on the shared body, never on a fork);
//   * B stands beside that guard and strikes him once he is after A and before he has reached A;
//   * B is wanted, and that guard remembers B's crime. A's bounty has not moved.
// WHICH GUARD. A blow on a guard who chases nobody was always an assault, so it proves nothing: the peer's
// lines must name one guard for the chase ("witness G remembers a crime of avatar A"), for the blow
// ("CombatHit on peer ... obj=") and for B's crime. The other guards of the town may be after A as well:
// B waits until the one beside him is. If only they are, the run says so.
// RETAIL DATA + the managed sim peer required. Unrun at commit time (needs a sim peer build).
import assert from 'node:assert/strict';
import { RETAIL, STEP, rowOf, seydaPair, srvEvents } from './_phase.mjs';

export const managedPeer = true;
export const timeoutMs = 12 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
const GUARD = 'imperial guard';
const BOUNTY = 2_000;
const DMG = 2; // a blow, not a kill
const REMEMBERS = /\[mp\] witness (\d+) remembers a crime of avatar (\d+) /;
const STRUCK = /CombatHit on peer: .*resolved=imperial guard .*obj=@?0x([0-9a-f]+)/i;

const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);
const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));
/** A content ref's index: the low 24 bits of its object id (the high byte is the content file). */
export const refIndex = (hex) => parseInt(hex, 16) & 0xffffff;
const idIndex = (id) => refIndex(String(id).replace(/^@?0x/i, ''));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, ['gc-a', 'gc-b']);
  for (const c of [a, b]) {
    await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(GUARD)}];return !!(r&&!r.dead&&r.guard);})()`,
      60_000, `${c.name} sees a standing ${GUARD}`);
    assert.equal(await bountyOf(c), 0, `${c.name} starts clean`);
  }
  // A 1200 u from the guard, on the side A already stands (open ground there); B between them, in his way.
  const g = await rowOf(a, GUARD);
  const me = await poseOf(a);
  const dir = Math.atan2(me.y - g.y, me.x - g.x);
  const at = (d) => `snapto:${Math.round(g.x + d * Math.cos(dir))},${Math.round(g.y + d * Math.sin(dir))}`;
  await a.cmd(`${at(1200)},${Math.round(Math.max(me.z, g.z) + 60)}`);
  await b.cmd(`${at(120)},${Math.round(g.z + 8)}`);
  await ctx.sleep(4_000);
  const beside = idIndex((await rowOf(b, GUARD)).id);
  // One source, in order: the peer's lines as the server logged them, from here on.
  const from = Date.now();
  const since = () => srvEvents(ctx, 'simpeer.output').filter((e) => Date.parse(e.ts) >= from).map((e) => String(e.text ?? ''));

  await a.cmd(`bounty:${BOUNTY}`);
  let chase = null;
  for (const until = Date.now() + 120_000; Date.now() < until && !chase;) {
    chase = since().map((l) => l.match(REMEMBERS)).find((m) => m && Number(m[1]) === beside) || null;
    if (!chase) await ctx.sleep(100);
  }
  const chasers = () => [...new Set(since().map((l) => l.match(REMEMBERS)).filter(Boolean).map((m) => m[1]))];
  assert.ok(chase, `SETUP, not a verdict: in two minutes guard ${beside}, beside B, did not go after A, wanted for ${BOUNTY} (after A: ${chasers().join(', ') || 'nobody'})`);
  const [, guard, avatarA] = chase;
  const after = chasers();
  await b.cmd(`hitn:${GUARD}:${DMG}`); // at once: he covers the way to A in seconds

  await b.waitFor('Number(window.omw.state.bounty||"0") > 0', STEP,
    'B is wanted for striking the guard who chases A (finding 565)').catch((e) => {
    throw new Error(`${e.message}\n  peer:\n    ${since().filter((l) => /CombatHit on peer|remembers|arrest/.test(l)).slice(-10).join('\n    ') || 'nothing'}`);
  });
  const lines = since();
  const blow = lines.findIndex((l) => { const m = l.match(STRUCK); return !!m && refIndex(m[1]) === Number(guard); });
  const caught = lines.findIndex((l) => l.includes('[mp] arrest: '));
  assert.ok(blow >= 0, `SETUP, not a verdict: B's blow did not land on guard ${guard}`);
  // The arrest line names no guard: it is his only when nobody else is after A.
  assert.ok(caught < 0 || blow < caught || after.length > 1, 'SETUP, not a verdict: the guard had reached A before B struck him');
  assert.ok(lines.some((l) => { const m = l.match(REMEMBERS); return !!m && m[1] === guard && m[2] !== avatarA; }),
    `guard ${guard} does not remember B's crime`);
  assert.equal(await bountyOf(a), BOUNTY, "A's bounty moved on B's blow");
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log(`ok: guard ${guard} was after A when B struck him: B is wanted for ${await bountyOf(b)}, A still for ${BOUNTY}`);
}
