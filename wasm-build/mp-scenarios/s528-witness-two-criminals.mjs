// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s528: ONE WITNESS, TWO CRIMINALS, ONE FINE PAID (OT3-504 crime #9).
//
// Vanilla keeps ONE crime id (and one crime disposition change) on a witness's NpcStats, which is
// right for single player's one player. On the sim peer two players' crimes in front of the same
// NPC overwrote each other: when the newer criminal paid, the witness forgot the older one's crime
// too (pursuit and alarm gone), and when the older one paid, nothing calmed toward them. The peer
// now keeps the witness's crime per criminal (mwmp/puppets.hpp noteWitnessCrime).
//
// WHO GETS STRUCK, AND WHY (Morrowind.esm): Seyda Neen's three "imperial guard" refs (-2,-9:
// #128965/6/7). The record is class Guard, Alarm 100, Fight 30 and RESPAWN-flagged, and no story
// table names it, so forkrule.decide lets a player's blow land on the SHARED guard (no fork, no
// private copy): every guard in the village sees the same assault. The first version struck
// Darvame Hleran: Alarm 0 (vanilla raises no assault bounty without an Alarm 100 witness) and a
// unique peaceful NPC, so each blow forked her into the striker's own copy, which no shared
// witness sees (crime-law F6) -- no NPC could ever hold both crimes.
// Why one after the other, and not two victims at once: canCommitCrimeAgainst refuses a victim
// that is pursuing or fighting, and every Alarm 100 guard within fAlarmRadius of A's assault
// pursues A. B therefore strikes once the guards have REACHED A (AiPursue ends at the arrest):
// those guards stand beside A and B, they saw A's crime, and now see B's.
//   1. A and B stand beside a guard; A strikes the nearest guard once (hitn: an assault the peer
//      judges as A's avatar): A is wanted, the guards note A's crime and run to A;
//   2. B strikes the nearest guard once: B is wanted, and a guard on the peer says it remembers
//      TWO criminals: A's avatar and B's;
//   3. A serves the sentence (the `jail` hook = the guard's "Go to jail": bounty forfeited, the
//      server sends CrimeCleared for A's character);
//   4. every guard that held both crimes forgives exactly one paid crime with another still
//      unpaid, never a second one, and B's bounty does not drop.
// RETAIL DATA + the managed sim peer required. Unrun at commit time (needs an engine + peer bake).
import assert from 'node:assert/strict';
import { RETAIL, STEP, peerLines, rowOf, seydaPair, srvEvents } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
const GUARD = 'imperial guard';
const DMG = 2; // a blow, not a kill

const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);
const REMEMBERS = /\[mp\] witness (\d+) remembers a crime of avatar (\d+) \((\d+) criminal\(s\)\)/;
const FORGIVES = /\[mp\] witness (\d+) forgives a paid crime; still unpaid: (yes|no)/;
const REACHED = /\[mp\] guard (\d+) reached wanted avatar (\d+)/;
const matches = (ctx, re) => peerLines(ctx).map((l) => l.match(re)).filter(Boolean);
const said = (ctx, re) => matches(ctx, re).map((m) => m[0]).join('\n    ') || 'none';

/** Strikes the nearest guard from `c` until `c` is wanted (a guard still pursuing is no victim). */
async function assault(ctx, c, tries = 6) {
  for (let i = 0; i < tries; i++) {
    await c.cmd(`hitn:${GUARD}:${DMG}`);
    const until = Date.now() + 8_000;
    while (Date.now() < until) {
      if (await bountyOf(c) > 0) return;
      await ctx.sleep(500);
    }
  }
  throw new Error(`${c.name} struck "${GUARD}" ${tries} times and is not wanted\n  peer hits:\n    ${
    peerLines(ctx).filter((l) => l.includes(`hit on peer: ${GUARD}`)).slice(-6).join('\n    ') || 'none'}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, ['wc-a', 'wc-b']);
  for (const c of [a, b]) {
    await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(GUARD)}];return !!(r&&!r.dead&&r.guard);})()`,
      60_000, `${c.name} sees a standing ${GUARD}`);
    assert.equal(await bountyOf(c), 0, `${c.name} starts clean`);
  }
  // Both stand beside the same guard (it wanders up to 2000 u from its post): the victim of each
  // blow is the guard nearest the striker, and every guard near them is in fAlarmRadius of both.
  const g = await rowOf(a, GUARD);
  await a.cmd(`snapto:${Math.round(g.x + 120)},${Math.round(g.y)},${Math.round(g.z + 8)}`);
  await b.cmd(`snapto:${Math.round(g.x + 120)},${Math.round(g.y + 96)},${Math.round(g.z + 8)}`);
  await ctx.sleep(4_000);

  // 1. A strikes a guard: the peer notes A's crime on every guard that saw it.
  await assault(ctx, a);
  const bountyA = await bountyOf(a);
  const firstNotes = Date.now() + STEP;
  let avatarA = null;
  while (Date.now() < firstNotes && avatarA === null) {
    const m = matches(ctx, REMEMBERS)[0];
    if (m) avatarA = m[2];
    else await ctx.sleep(1_000);
  }
  if (avatarA === null) throw new Error(`A is wanted (${bountyA}) but no guard on the peer remembers the crime\n  peer said:\n    ${said(ctx, REMEMBERS)}`);
  ctx.log(`A (avatar ${avatarA}) wanted for ${bountyA}; peer: ${said(ctx, REMEMBERS)}`);
  // The guards that saw it pursue A; wait for them to reach A (the pursuit then ends), so B's
  // blow lands on a guard that is neither pursuing nor fighting: an assault, not a scuffle.
  const reachBy = Date.now() + 90_000;
  while (Date.now() < reachBy && !matches(ctx, REACHED).some((m) => m[2] === avatarA)) await ctx.sleep(1_000);
  ctx.log(`guards that reached A: ${said(ctx, REACHED)}`);
  await ctx.sleep(3_000);

  // 2. B strikes a guard: a guard that saw A's crime now remembers B's as well.
  assert.equal(await bountyOf(b), 0, 'B is wanted before striking anyone');
  await assault(ctx, b);
  const bountyB = await bountyOf(b);
  let both = [];
  let avatarB = null;
  const by = Date.now() + STEP;
  while (Date.now() < by) {
    const notes = matches(ctx, REMEMBERS);
    const ofA = new Set(notes.filter((m) => m[2] === avatarA).map((m) => m[1]));
    const ofB = notes.filter((m) => m[2] !== avatarA && ofA.has(m[1]) && Number(m[3]) >= 2);
    if (ofB.length) {
      avatarB = ofB[0][2];
      both = [...new Set(ofB.filter((m) => m[2] === avatarB).map((m) => m[1]))];
      break;
    }
    await ctx.sleep(1_000);
  }
  if (!both.length) {
    throw new Error(`no guard on the peer remembers both A's and B's crimes (one crime overwrote the other, or B's went unseen)\n  peer said:\n    ${said(ctx, REMEMBERS)}`);
  }
  ctx.log(`peer: guard(s) ${both.join(', ')} remember both A's (avatar ${avatarA}) and B's (avatar ${avatarB}) crimes; B wanted for ${bountyB}`);

  // 3. A pays (serves the time). The server owns the bounty and tells the peer A's crimes are paid.
  await a.cmd('jail');
  await a.waitFor('window.omw.state.bounty === "0"', 150_000, 'A served the sentence (bounty forfeited)');
  const heard = Date.now() + STEP;
  while (Date.now() < heard && !peerLines(ctx).some((l) => l.includes('[mp] peer CrimeCleared'))) await ctx.sleep(1_000);
  if (!peerLines(ctx).some((l) => l.includes('[mp] peer CrimeCleared'))) {
    const drops = srvEvents(ctx, 'quest.crime_drop_refused').map((x) => JSON.stringify(x)).join(' | ') || 'none';
    throw new Error(`the peer never heard CrimeCleared for A\n  refused drops: ${drops}`);
  }

  // 4. Each guard that held both forgives A's crime and still holds B's.
  const until = Date.now() + STEP;
  const forgivenBy = () => matches(ctx, FORGIVES).filter((m) => both.includes(m[1]));
  while (Date.now() < until && new Set(forgivenBy().map((m) => m[1])).size < both.length) await ctx.sleep(1_000);
  await ctx.sleep(5_000); // and nothing more: a second forgiveness would be B's unpaid crime
  for (const w of both) {
    const lines = forgivenBy().filter((m) => m[1] === w);
    assert.ok(lines.length, `guard ${w} never settled A's paid crime\n  peer said:\n    ${said(ctx, FORGIVES)}`);
    assert.equal(lines[0][2], 'yes', `guard ${w} forgot B's unpaid crime along with A's paid one`);
    assert.equal(lines.length, 1, `guard ${w} settled a second crime while B never paid: ${lines.map((m) => m[0]).join(' | ')}`);
  }
  assert.ok(await bountyOf(b) >= bountyB, `B's bounty dropped (${bountyB} -> ${await bountyOf(b)}) though only A paid`);
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log(`PASS: A paid, guard(s) ${both.join(', ')} forgave A only and still remember B's crime (B's bounty ${await bountyOf(b)})`);
}
