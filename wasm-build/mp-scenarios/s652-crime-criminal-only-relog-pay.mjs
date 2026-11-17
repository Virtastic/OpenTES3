// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s652: ONE PLAYER'S CRIME MAKES THE GUARDS HOSTILE TO THAT PLAYER ONLY, AND A FINE PAID AFTER A
// RELOG STILL CALMS THEM (OT3-473, OT3-474).
//
// OT3-473: on the peer, reportCrime for an avatar raised the shared witness's BASE Fight and
// lowered its disposition for everyone, so after A's assault the guards also attacked B, who did
// nothing. Hostility is now per offender (mwmp/puppets noteWitnessCrime: the witness remembers
// the criminal, and only that avatar is a target).
// OT3-474: each witnessed crime was keyed by the avatar's RefNum, and every session builds a new
// avatar body, so after a relog paying the fine calmed nobody. Crime marks now follow the
// character key (ck on AvatarState / CrimeUpdate; server CrimeCleared).
//   1. A and B stand beside a Seyda Neen imperial guard (s528's setup: class Guard, Alarm 100,
//      Fight 30, RESPAWN, shared, never forked); A strikes it once: A is wanted, a guard on the
//      peer remembers A's crime and no other;
//   2. for 25 s while the guards deal with A, B (no bounty) stands beside them: B's health does not
//      fall and no guard remembers a crime of B's avatar;
//   3. A relogs (a new session, a new avatar body), still wanted; A takes the sentence in a held
//      conversation with a guard (dlg: + the `jail` hook, s182 / OT3-593): the peer hears
//      CrimeCleared and a guard that saw A's assault forgives it, although A's body is not the one
//      that struck.
// RETAIL DATA + the managed sim peer required. Unrun at commit time (needs an engine + tier2 bake).
import assert from 'node:assert/strict';
import { RETAIL, STEP, peerLines, relog, rowOf, seydaPair, srvEvents } from './_phase.mjs';
import { barsOf, toughen } from './_journey.mjs';

export const managedPeer = true;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const timeoutMs = 15 * 60_000;
const GUARD = 'imperial guard';
const DMG = 2; // a blow, not a kill

const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);
const REMEMBERS = /\[mp\] witness (\d+) remembers a crime of avatar (\d+) \((\d+) criminal\(s\)\)/;
const FORGIVES = /\[mp\] witness (\d+) forgives a paid crime; still unpaid: (yes|no)/;
const matches = (ctx, re) => peerLines(ctx).map((l) => l.match(re)).filter(Boolean);
const said = (ctx, re) => matches(ctx, re).map((m) => m[0]).slice(-8).join('\n    ') || 'none';

async function assault(ctx, c, tries = 6) {
  for (let i = 0; i < tries; i++) {
    await c.cmd(`hitn:${GUARD}:${DMG}`);
    for (const until = Date.now() + 8_000; Date.now() < until;) {
      if (await bountyOf(c) > 0) return;
      await ctx.sleep(500);
    }
  }
  throw new Error(`${c.name} struck "${GUARD}" ${tries} times and is not wanted`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  let [a, b] = await seydaPair(ctx, ['cr-a', 'cr-b']);
  for (const c of [a, b]) {
    await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(GUARD)}];return !!(r&&!r.dead&&r.guard);})()`,
      60_000, `${c.name} sees a standing ${GUARD}`);
    assert.equal(await bountyOf(c), 0, `${c.name} starts clean`);
  }
  await Promise.all([toughen(ctx, a), toughen(ctx, b)]);
  const g = await rowOf(a, GUARD);
  await a.cmd(`snapto:${Math.round(g.x + 120)},${Math.round(g.y)},${Math.round(g.z + 8)}`);
  await b.cmd(`snapto:${Math.round(g.x + 120)},${Math.round(g.y + 96)},${Math.round(g.z + 8)}`);
  await ctx.sleep(4_000);

  // 1. A's assault: A wanted, A's avatar remembered.
  await assault(ctx, a);
  let avatarA = null;
  for (const until = Date.now() + STEP; Date.now() < until && avatarA === null;) {
    const m = matches(ctx, REMEMBERS)[0];
    if (m) avatarA = m[2]; else await ctx.sleep(1_000);
  }
  assert.ok(avatarA !== null, `A is wanted but no guard on the peer remembers the crime\n  peer said:\n    ${said(ctx, REMEMBERS)}`);
  ctx.log(`A (avatar ${avatarA}) wanted for ${await bountyOf(a)}`);

  // 2. B, innocent and beside the same guards, is left alone.
  const bHp0 = (await barsOf(b))?.c;
  await ctx.sleep(25_000);
  const bHp1 = (await barsOf(b))?.c;
  ctx.log(`B's health beside the guards while A is wanted: ${bHp0} -> ${bHp1}`);
  assert.equal(await bountyOf(b), 0, 'B, who struck nobody, is wanted');
  assert.ok(bHp1 >= bHp0, `the guards attacked B, who did nothing (${bHp0} -> ${bHp1})`);
  const others = matches(ctx, REMEMBERS).filter((m) => m[2] !== avatarA);
  assert.equal(others.length, 0, `a guard remembers a crime of another avatar than A's:\n    ${others.map((m) => m[0]).join('\n    ')}`);
  ctx.log('ok: hostility stayed on the criminal');

  // 3. A relogs (a new avatar body) and pays: the guards still forgive A's crime.
  const forgiven0 = matches(ctx, FORGIVES).length;
  a = await relog(ctx, a, 'cr-a');
  await a.waitFor('Number(window.omw.state.bounty||"0") > 0', STEP, 'A is still wanted after the relog');
  // A guard may come for A by itself (the arrest opens a conversation); otherwise A asks one.
  const inTalk = async () => /Dialogue/.test(String(await a.eval('window.omw.state.uiMode||""')));
  for (const until = Date.now() + 45_000; Date.now() < until && !(await inTalk());) await ctx.sleep(1_000);
  if (!(await inTalk())) {
    const g2 = await rowOf(a, GUARD);
    assert.ok(g2, 'no guard in view after the relog');
    await a.cmd(`snapto:${Math.round(g2.x + 120)},${Math.round(g2.y)},${Math.round(g2.z + 8)}`);
    await ctx.sleep(3_000);
    await a.cmd(`dlg:${GUARD}`);
  }
  await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'the server granted a conversation with a guard');
  await a.cmd('jail');
  await a.waitFor('window.omw.state.bounty === "0"', 150_000, 'A served the sentence (bounty forfeited)');
  for (const until = Date.now() + STEP; Date.now() < until && !peerLines(ctx).some((l) => l.includes('[mp] peer CrimeCleared'));) await ctx.sleep(1_000);
  if (!peerLines(ctx).some((l) => l.includes('[mp] peer CrimeCleared'))) {
    const drops = srvEvents(ctx, 'quest.crime_drop_refused').map((x) => JSON.stringify(x)).join(' | ') || 'none';
    throw new Error(`the peer never heard CrimeCleared for A after the relog\n  refused drops: ${drops}`);
  }
  for (const until = Date.now() + STEP; Date.now() < until && matches(ctx, FORGIVES).length <= forgiven0;) await ctx.sleep(1_000);
  assert.ok(matches(ctx, FORGIVES).length > forgiven0,
    `A paid after a relog and no guard forgave the crime (still keyed to the old avatar body)\n  peer said:\n    ${said(ctx, FORGIVES)}`);
  ctx.log(`peer: ${said(ctx, FORGIVES)}`);
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log('PASS: the guards turned on the criminal only, and a fine paid from a new session calmed them');
}
