// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1701: FINDING 298 (OT3-1063, OT3-1779): A SHARED THUG KILLED BY A WHILE A FIGHTS ITS OWN COPY
// OF DILBORN COUNTS ON THE ORIGINAL DILBORN.
// DrathasThugScript (alam merys, melur savil; Old Mournhold: Residential Sewers) ends with
//   if ( onDeath == 1 ) set dilborn.thugDead to ( dilborn.thugDead + 1 )
// The thug is a SHARED actor (no causer, no phase tag). Finding 297 let such an actor's member
// access follow the player avatar it fights; it also sent this WRITE into A's transient fork copy
// of Dilborn, dropped with the fork and never seen by anyone else: the count was lost for B (and for
// A once the fork ended). Fix (engine, ref.cpp phaseView followFight): only reads by a LIVING
// reader follow the fight; writes and "X"-> actions land on the shared original.
//   1. A and B in the sewers. A strikes Dilborn once: A's fork of Dilborn (phase.fork, refId dilborn).
//   2. alam merys is made hostile by default (SetFight 100 through mwscript:, so it fights in the
//      SHARED world, forkrule HOSTILE_FIGHT) and A kills it while A's Dilborn fork still runs.
//   3. The original Dilborn's thugDead is >= 1: in the shared cell record (world.db memberVars,
//      s1578's seam) and on B's engine (lscript:dilborn, B never struck anyone).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - SetFight 100 ordered from A's client reaches the peer's holder (OT3-291 aisetting order) before
//     A's first blow on the thug, so that blow does not fork it (else its OnDeath runs on a phase-
//     tagged copy: the OT3-562 own-tag rule, a different path, and the scenario says so).
//   - the peer files Dilborn's changed locals in the cell's memberVars (as finding 185's residue).
//   - A's Dilborn fork is still live when the thug dies (A stays in the cell; Dilborn's copy fights A).
// SERVER CONFIG: harness default, real phase tables, managed sim peer. RETAIL (Tribunal) + engine
// baked with TEST_HOOKS=1 and a rebuilt peer. Unrun.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { BOOT, ROOT, RETAIL, STEP, hitUntil, deadOrGoneExpr, standingExpr, waitSrv, realTables, srvEvents } from './_phase.mjs';
import { refsOf } from './_solstheim.mjs';
import { closeWindows } from './_dayone.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const SEWERS = 'Old Mournhold: Residential Sewers';
const DILBORN = 'dilborn', THUG = 'alam merys';

const thugDeadStored = (ctx, refKey) => {
  const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly: true });
  try {
    const row = db.prepare('SELECT doc FROM cells WHERE lower(cellKey) = ?').get(SEWERS.toLowerCase());
    return Number(JSON.parse(row?.doc ?? '{}')?.memberVars?.[refKey]?.thugdead ?? 0);
  } finally { db.close(); }
};
async function localVars(ctx, c, rec) {
  const n = `d${Date.now() % 1e9}`;
  await c.cmd(`lscript:${rec}:${n}`);
  for (const until = Date.now() + 10_000; Date.now() < until; await ctx.sleep(500)) {
    const r = JSON.parse(String(await c.eval('window.omw.state.localScript||"{}"')));
    if (r.nonce === n) return r.vars ?? {};
  }
  return null;
}

export default async function run(ctx) {
  // forkrule.lua forks a story actor before it looks at Fight, so A's blow always makes a private copy of the
  // thug, never the shared kill finding 298 is about. It needs a kill that is no player's blow.
  if (process.env.OMW_TRY_UNREACHABLE !== '1') { ctx.log('SKIP: the shared kill cannot be staged with a player\'s blow (forkrule.lua: a story actor always forks); OMW_TRY_UNREACHABLE=1 runs it'); return; }
  if (!RETAIL || !existsSync(join(ROOT, 'play', 'mwdata', 'Tribunal.esm'))) { ctx.log('SKIP: Morrowind.esm + Tribunal.esm required'); return; }
  const [dref] = refsOf(SEWERS, DILBORN);
  if (!dref) { ctx.log(`SKIP: no phase tables listing ${DILBORN} in ${SEWERS}`); return; }
  const a = await ctx.launchClient('tg-a', '', { ...BOOT, startCell: SEWERS });
  const b = await ctx.launchClient('tg-b', '', { ...BOOT, startCell: SEWERS });
  for (const [c, w] of [[a, 'A'], [b, 'B']]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${w}: journal synced`);
    await closeWindows(ctx, c).catch(() => {});
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${w}: the sewers are simulated`);
  }
  await a.waitFor(standingExpr(DILBORN), STEP, 'A does not see Dilborn');
  await a.waitFor(standingExpr(THUG), STEP, `A does not see ${THUG}`);
  const before = Number((await localVars(ctx, b, DILBORN))?.thugdead ?? 0);

  // 1. A's own fight with Dilborn.
  await a.cmd(`hitn:${DILBORN}:5`);
  await waitSrv(ctx, 'phase.fork', (ev) => ev.find((e) => String(e.refId ?? '').toLowerCase() === DILBORN || e.refKey === dref), 30_000, 'A forks Dilborn');

  // 2. the thug fights A in the shared world, and dies by A's hand while the Dilborn fork runs.
  await a.cmd(`mwscript:${THUG}:SetFight 100`);
  await ctx.sleep(3_000);
  const blows = await hitUntil(ctx, a, THUG, deadOrGoneExpr(THUG), { dmg: 400, every: 1_000, budgetMs: 60_000 });
  assert.ok(blows >= 0, `${THUG} never died from A's blows`);
  const forkedThug = srvEvents(ctx, 'phase.fork_joined').some((e) => String(e.refId ?? '').toLowerCase() === THUG);
  assert.ok(!forkedThug, `the scene did not hold: ${THUG} joined A's fork, so its OnDeath ran on a phase-tagged copy, not the shared path finding 298 covers (says nothing about 298)`);
  assert.ok(!srvEvents(ctx, 'phase.fork_end').some((e) => e.why === 'disengaged'),
    'A\'s Dilborn fork ended before the thug died: the scene did not hold');

  // 3. the original Dilborn counted it.
  let stored = 0;
  for (const until = Date.now() + 20_000; Date.now() < until && stored < 1; await ctx.sleep(1_000)) stored = thugDeadStored(ctx, dref);
  const seen = Number((await localVars(ctx, b, DILBORN))?.thugdead ?? 0);
  ctx.log(`  thugDead: B before ${before}, stored ${stored}, B now ${seen}`);
  assert.ok(stored >= 1, `the shared cell record has Dilborn's thugDead ${stored}: the shared thug's OnDeath write went to A's fork copy (finding 298)`);
  assert.ok(seen > before, `B's Dilborn still has thugDead ${seen}: the count never reached the original (finding 298)`);
  for (const [c, w] of [[a, 'A'], [b, 'B']]) assert.equal(c.luaErrors().length, 0, `${w} Lua errors:\n${c.luaErrors().join('\n')}`);
  ctx.log('PASS: the shared thug\'s death counted on the original Dilborn, seen by B');
}
