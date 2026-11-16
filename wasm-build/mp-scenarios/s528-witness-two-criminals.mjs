// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s528: ONE WITNESS, TWO CRIMINALS, ONE FINE PAID (OT3-504 crime #9).
//
// Vanilla keeps ONE crime id (and one crime disposition change) on a witness's NpcStats, which is
// right for single player's one player. On the sim peer two players' crimes in front of the same
// NPC overwrote each other: when the newer criminal paid, the witness forgot the older one's crime
// too (pursuit and alarm gone), and when the older one paid, nothing calmed toward them. The peer
// now keeps the witness's crime per criminal (mwmp/puppets.hpp noteWitnessCrime).
//   1. A and B, both in Seyda Neen, each strike the same peaceful NPC once (hitn: an assault the
//      peer judges as that avatar): the peer says the witness remembers TWO criminals;
//   2. A serves the fine (the `jail` hook = the guard's "Go to jail": bounty forfeited, the server
//      sends CrimeCleared for A's character);
//   3. the peer says THAT witness forgave one paid crime with another still unpaid, and keeps
//      remembering B's (no second forgiveness while B is still wanted).
// RETAIL DATA + the managed sim peer required. Unrun at commit time (needs an engine + peer bake).
import assert from 'node:assert/strict';
import { PEACEFUL, RETAIL, STEP, peerLines, pickShared, seydaPair, srvEvents } from './_phase.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
const DMG = 2; // a blow, not a kill: the NPC must live to remember both

const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);
const REMEMBERS = /\[mp\] witness (\d+) remembers a crime of avatar (\d+) \((\d+) criminal\(s\)\)/;
const FORGIVES = /\[mp\] witness (\d+) forgives a paid crime; still unpaid: (yes|no)/;
const matches = (ctx, re) => peerLines(ctx).map((l) => l.match(re)).filter(Boolean);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const [a, b] = await seydaPair(ctx, ['wc-a', 'wc-b']);
  const npc = await pickShared(ctx, [a, b], PEACEFUL);
  ctx.log(`witness and victim: ${npc}`);
  for (const c of [a, b]) assert.equal(await bountyOf(c), 0, `${c.name} starts clean`);

  // 1. Both strike it. Each blow is an assault the peer commits as that avatar.
  for (const c of [a, b]) {
    await c.cmd(`hitn:${npc}:${DMG}`);
    await c.waitFor('Number(window.omw.state.bounty||"0") > 0', STEP, `${c.name} is wanted for the assault`);
  }
  let witness = null;
  const by = Date.now() + STEP;
  while (Date.now() < by && witness === null) {
    const two = matches(ctx, REMEMBERS).find((m) => Number(m[3]) >= 2);
    if (two) witness = two[1];
    else await ctx.sleep(1_000);
  }
  if (witness === null) {
    const seen = matches(ctx, REMEMBERS).map((m) => m[0]).join('\n    ') || 'none';
    throw new Error(`no witness on the peer remembers both criminals (one crime overwrote the other?)\n  peer said:\n    ${seen}`);
  }
  ctx.log(`peer: witness ${witness} remembers both A's and B's crimes`);
  const bountyB = await bountyOf(b);

  // 2. A pays (serves the time). The server owns the bounty and tells the peer A's crimes are paid.
  await a.cmd('jail');
  await a.waitFor('window.omw.state.bounty === "0"', 150_000, 'A served the sentence (bounty forfeited)');
  try {
    await (async () => {
      const until = Date.now() + STEP;
      while (Date.now() < until) {
        if (peerLines(ctx).some((l) => l.includes('[mp] peer CrimeCleared'))) return;
        await ctx.sleep(1_000);
      }
      throw new Error('the peer never heard CrimeCleared for A');
    })();
  } catch (e) {
    const drops = srvEvents(ctx, 'quest.crime_drop_refused').map((x) => JSON.stringify(x)).join(' | ') || 'none';
    throw new Error(`${e.message}\n  refused drops: ${drops}`);
  }

  // 3. That witness forgives A's crime and still holds B's.
  const until = Date.now() + STEP;
  let forgiven = null;
  while (Date.now() < until && forgiven === null) {
    forgiven = matches(ctx, FORGIVES).find((m) => m[1] === witness) ?? null;
    if (forgiven === null) await ctx.sleep(1_000);
  }
  assert.ok(forgiven, `witness ${witness} never settled A's paid crime`);
  assert.equal(forgiven[2], 'yes', `witness ${witness} forgot B's unpaid crime along with A's paid one`);
  await ctx.sleep(5_000);
  const again = matches(ctx, FORGIVES).filter((m) => m[1] === witness);
  assert.equal(again.length, 1, `witness ${witness} settled a second crime while B never paid: ${again.map((m) => m[0]).join(' | ')}`);
  assert.ok(await bountyOf(b) >= bountyB, `B's bounty dropped (${bountyB} -> ${await bountyOf(b)}) though only A paid`);
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log(`PASS: A paid, witness ${witness} still remembers B's crime (B's bounty ${await bountyOf(b)})`);
}
