// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s700: MOURNHOLD'S AND SOTHA SIL'S RULES ARE THE PLAYER'S WHO STANDS THERE (OT3-651).
// Vanilla keeps ONE teleporting flag and ONE levitation flag in the engine's World, switched by
// scripts that test where THE player is: TribunalMain (a startup script, every frame) turns
// levitation off in "Mournhold..." and both off in "Sotha Sil,...", on everywhere else;
// BloodmoonMain does Mortrag Glacier on a change of cell. Online each player's own engine runs
// those scripts (client class; or everything, with [sharing] scriptClasses off) and holds its
// own flags. The sim peer holds ONE World for everybody, and its player is a dummy that stands
// beside whichever real player anchors a cell, so the same scripts there would switch the flags
// for every avatar it simulates; since OT3-651 the peer leaves them on and logs
// "[mp] world flag: <op> from script '<id>' not applied on the sim peer".
//
// What it proves (scriptClasses as the run sets it: off by default, the HARNESS_SCRIPT_CLASSES=1
// pass runs it again with classes on):
//   1. AT THE SAME TIME: A in Mournhold, Great Bazaar cannot levitate (and can teleport); C in
//      Sotha Sil, Outer Flooded Halls can do neither; B in Seyda Neen can do both. Each read is
//      that engine's own World (worldflags: hook).
//   2. A RELOG KEEPS THE RULE: A and C log out and back in, inside those cells, and read the
//      same flags again (the flags are not in the character record: TribunalMain re-evaluates
//      every frame, so the rule must be back without one).
//   3. LEAVING ENDS IT: A walks through the nearest door of the Great Bazaar; the flags then
//      match the new cell (a "Mournhold..." cell keeps levitation off, anything else, e.g. the
//      Bazaar Sewers, turns it back on). Logged which it was.
//   4. THE PEER: any world-flag line the peer logged says "not applied" (counted; none at all is
//      fine: the peer may never have run the script).
// RETAIL DATA (Tribunal.esm) + managed sim peer + TEST_HOOKS + an engine with the OT3-651
// worldflags: hook (isLevitationEnabled binding) and a tier2 with the OT3-651 C++. Unrun at
// commit time.
import assert from 'node:assert/strict';
import { RETAIL } from './_phase.mjs';
import { LONG, cellOf } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const MOURNHOLD = 'Mournhold, Great Bazaar';
const SOTHA_SIL = 'Sotha Sil, Outer Flooded Halls';
const bootAt = (startCell) => ({ retail: true, joinTimeoutMs: 420_000, startCell });
// The rule TribunalMain applies for a cell (GetPCCell is a case-insensitive prefix match).
const ruleOf = (cell) => {
  const c = String(cell).toLowerCase();
  if (c.startsWith('sotha sil,')) return 'tele=0;lev=0';
  if (c.startsWith('mournhold')) return 'tele=1;lev=0';
  return 'tele=1;lev=1';
};

async function flagsOf(ctx, c) {
  await c.eval('window.omw.state.worldFlags = ""; 1');
  await c.cmd('worldflags');
  await c.waitFor('String(window.omw.state.worldFlags||"") !== ""', 10_000, `${c.name}: the worldflags: hook answered`);
  const f = String(await c.eval('window.omw.state.worldFlags'));
  assert.ok(!f.includes('?'), `${c.name}: this engine cannot read its flags (${f}): the engine predates the OT3-651 binding`);
  return f;
}
// The script runs on frames: give it a few seconds to apply the rule for a fresh arrival.
async function flagsSettle(ctx, c, want, ms = 20_000) {
  const until = Date.now() + ms;
  let f = await flagsOf(ctx, c);
  while (f !== want && Date.now() < until) { await ctx.sleep(1_000); f = await flagsOf(ctx, c); }
  return f;
}
async function inCell(ctx, c, label, cell) {
  await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`, LONG,
    `${label} is not in ${cell} (cell "${await cellOf(c)}")`);
}
async function relogInto(ctx, c, label, cell) {
  c.close();
  await ctx.sleep(3_000);
  const c2 = await ctx.launchClient(label, '', bootAt(cell));
  await c2.waitFor('window.omw.state.restored === "1"', 120_000, `${label}: the rejoin restore applied`);
  await inCell(ctx, c2, `${label} after the relog`, cell);
  return c2;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let a = await ctx.launchClient('wf-a', '', bootAt(MOURNHOLD));
  const b = await ctx.launchClient('wf-b', '', bootAt('Seyda Neen'));
  let c = await ctx.launchClient('wf-c', '', bootAt(SOTHA_SIL));
  await inCell(ctx, a, 'A', MOURNHOLD);
  await inCell(ctx, c, 'C', SOTHA_SIL);

  // --- 1. three players, three rules, at once.
  const fa = await flagsSettle(ctx, a, ruleOf(MOURNHOLD));
  const fc = await flagsSettle(ctx, c, ruleOf(SOTHA_SIL));
  const fb = await flagsSettle(ctx, b, ruleOf(await cellOf(b)));
  ctx.log(`flags: A in ${MOURNHOLD} ${fa}; C in ${SOTHA_SIL} ${fc}; B in ${await cellOf(b)} ${fb}`);
  assert.equal(fa, 'tele=1;lev=0', `A in Mournhold must not levitate: ${fa}`);
  assert.equal(fc, 'tele=0;lev=0', `C in Sotha Sil must neither teleport nor levitate: ${fc}`);
  assert.equal(fb, 'tele=1;lev=1', `B in ${await cellOf(b)} must do both while A and C are under their cells' rules: ${fb}`);
  // ...and again a moment later: one player's rule never reaches another's engine.
  await ctx.sleep(5_000);
  assert.equal(await flagsOf(ctx, b), 'tele=1;lev=1', 'B\'s flags changed while A stood in Mournhold and C in Sotha Sil');

  // --- 2. a relog inside keeps the rule.
  a = await relogInto(ctx, a, 'wf-a', MOURNHOLD);
  c = await relogInto(ctx, c, 'wf-c', SOTHA_SIL);
  assert.equal(await flagsSettle(ctx, a, 'tele=1;lev=0'), 'tele=1;lev=0', 'A can levitate in Mournhold after a relog');
  assert.equal(await flagsSettle(ctx, c, 'tele=0;lev=0'), 'tele=0;lev=0', 'C can Recall out of Sotha Sil after a relog');
  ctx.log('ok: the rules hold after a relog');

  // --- 3. A leaves the Great Bazaar by its nearest door: the flags follow the new cell.
  await a.eval('window.omw.state.doorEnter = ""; 1');
  await a.cmd('door:enter');
  await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() !== ${JSON.stringify(MOURNHOLD.toLowerCase())}`, LONG,
    `A did not leave ${MOURNHOLD} through a door (doorEnter "${await a.eval('String(window.omw.state.doorEnter||"")')}")`);
  const out = await cellOf(a);
  const fOut = await flagsSettle(ctx, a, ruleOf(out));
  ctx.log(`A walked into ${out}: ${fOut}${ruleOf(out).endsWith('lev=1') ? ' (out of Mournhold: levitation back on)' : ' (still Mournhold: the "after leaving" row was not reached by this door)'}`);
  assert.equal(fOut, ruleOf(out), `A's flags in ${out} are ${fOut}, the cell's rule is ${ruleOf(out)}`);
  assert.equal(await flagsOf(ctx, c), 'tele=0;lev=0', 'C\'s Sotha Sil rule moved when A changed cells');

  // --- 4. the peer never applied a world flag.
  const peerFlagLines = String(ctx.serverLogTail ? ctx.serverLogTail(200_000) : '').split(String.fromCharCode(10))
    .filter((l) => /\[mp\] world flag: /.test(l));
  ctx.log(`the peer's world-flag lines: ${peerFlagLines.length}${peerFlagLines.length ? ' -- ' + peerFlagLines.slice(-3).map((l) => l.replace(/^.*\[mp\] world flag: /, '').replace(/"}?$/, '')).join(' | ') : ''}`);
  assert.ok(peerFlagLines.every((l) => /not applied on the sim peer/.test(l)), 'the peer logged a world flag it applied');

  const errs = [a, b, c].flatMap((x) => x.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: Mournhold and Sotha Sil rule only the player standing there, through a relog, and end at the door');
}
