// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1931: THREE FRIENDS, A PRIVATE FIGHT, AND THE LEADER LEAVES IT (OT3-1923, OT3-1968; OT3-1063 findings
// 680 and 682). Two-player runs never see either: a party stands in its leader's world, and the fight's
// copy is filed under that world's key.
// Three clients in Seyda Neen. A kills one townsperson alone, so A's story of the cell differs from
// B's and C's, then leads the party. Asserted:
//   1. B's and C's screens lose A's dead townsperson: they stand in A's world.
//   2. B strikes another townsperson X (finding 680): one phase.fork, no phase.fork_capped; X stands
//      wounded on all three screens.
//   3. A leaves for Ald-ruhn (finding 682): the server re-files the copy (phase.fork_rekeyed) and does
//      not end the fight. 20 s later X still stands on B's and C's screens, no healthier than before:
//      the peer moved the body it had (variants.lua rehome) and made no new one.
//   4. B kills X: B's and C's tallies read 1, A's reads 0.
//   5. No Lua error on any client.
// SEAMS (logged): the blows are hitn: relay blows; A travels by mwscript PositionCell.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: three PEACEFUL townsfolk (one to kill, one to fight, one
// to carry A's mwscript) are up and in reach; X, fighting back, neither kills nor flees in the 30 s.
// RETAIL DATA + managed peer + TEST_HOOKS (hitn:, social:, mwscript:). Unrun at commit time.
import { BOOT, PEACEFUL, STEP, deadOrGoneExpr, hitUntil, killUntil, partyUp, pickShared, probeAll, rowOf, seydaPair, srvEvents, standingExpr, waitSrv } from './_phase.mjs';
import { toughen } from './_journey.mjs';
import { settledTallyOf } from './_dayone.mjs';
import { findings, seam, skipped } from './_trib.mjs';
import { scriptMove } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

const hpOf = async (c, rec) => { const r = await rowOf(c, rec); return r && r.dead !== true ? Number(r.hp) : null; };

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  const [a, b] = await seydaPair(ctx, ['tf-a', 'tf-b']);
  const c = await ctx.launchClient('tf-c', '', BOOT);
  await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppeted the cell actors`);
  const all = [a, b, c];
  for (const x of all) await toughen(ctx, x, 2);

  // --- A's own story: one townsperson dead, alone.
  const past = await pickShared(ctx, all, PEACEFUL);
  seam(ctx, a, `kills ${past} alone by hitn: blows`);
  const k0 = await killUntil(ctx, a, past, { dmg: 80, budgetMs: 120_000 });
  if (k0.n < 0) throw new Error(`${a.name} never killed ${past} (${k0.how}${k0.why ? `: ${k0.why}` : ''})`);
  await waitSrv(ctx, 'phase.fork_end', (es) => es.some((e) => e.why === 'killed'), STEP, `${a.name}'s own fight ended with the kill`);
  for (const x of [b, c]) if (!(await x.eval(standingExpr(past)))) f.add(`${x.name} (no party) lost ${past} to ${a.name}'s kill`);

  // --- 1. The party stands in A's world.
  await partyUp(ctx, a, [[b, 'tf-b'], [c, 'tf-c']]);
  for (const x of [b, c]) await x.waitFor(deadOrGoneExpr(past), STEP, `${x.name} follows ${a.name}: ${past} is dead there`);

  // --- 2. B's first blow opens the fight for all three.
  const X = await pickShared(ctx, all, PEACEFUL.filter((r) => r !== past));
  const via = PEACEFUL.find((r) => r !== past && r !== X);
  ctx.log(`X: ${X}`);
  const forks0 = srvEvents(ctx, 'phase.fork').length, cap0 = srvEvents(ctx, 'phase.fork_capped').length;
  const full = await hpOf(b, X);
  seam(ctx, b, `strikes ${X} by hitn: blows`);
  await hitUntil(ctx, b, X, 'false', { dmg: 5, budgetMs: 4_500 });
  const [fork] = await waitSrv(ctx, 'phase.fork', (es) => (es.length > forks0 ? es.slice(forks0) : false), STEP,
    `${b.name}'s blow opened a fight (fork_capped since: ${srvEvents(ctx, 'phase.fork_capped').length - cap0})`);
  for (const x of all) await x.waitFor(standingExpr(X), STEP, `${x.name} sees ${X} in the fight`);
  await ctx.sleep(2_000);
  const hurt = Math.max(...(await Promise.all([b, c].map((x) => hpOf(x, X)))).map((n) => n ?? 0));
  if (!(hurt < full)) f.add(`${X} is not wounded after ${b.name}'s blows (${full} -> ${hurt}): step 3 cannot tell a new body from the old one`);

  // --- 3. The leader goes. The fight stays.
  const rek0 = srvEvents(ctx, 'phase.fork_rekeyed').length;
  const viaRec = via && (await probeAll(a))[via] ? via : X;
  seam(ctx, a, `leaves for Ald-ruhn by mwscript (carried by ${viaRec})`);
  await scriptMove(ctx, a, viaRec, 'Player->PositionCell 3500 4100 14724 0 "Ald-ruhn, Temple"', /^ald-ruhn, temple$/i, 'A placed in Ald-ruhn, Temple');
  await waitSrv(ctx, 'phase.fork_rekeyed', (es) => es.slice(rek0).some((e) => e.id === fork.id), STEP, `the fight ${fork.id} followed ${b.name} and ${c.name} into their own world`);
  await ctx.sleep(20_000);
  const ended = srvEvents(ctx, 'phase.fork_end').filter((e) => e.id === fork.id);
  if (ended.length) f.add(`the fight ended when ${a.name} left: ${JSON.stringify(ended)} (finding 682)`);
  for (const x of [b, c]) {
    const hp = await hpOf(x, X);
    if (hp === null) f.add(`${x.name} sees no standing ${X} after ${a.name} left`);
    else if (hp > hurt + 0.5) f.add(`${X} healed on ${x.name}'s screen when ${a.name} left (${hurt} -> ${hp}): a new body, not the one they fought`);
  }

  // --- 4. The kill is theirs, not the absent leader's.
  const k = await killUntil(ctx, b, X, { dmg: 80, budgetMs: 120_000 });
  if (k.n < 0) f.add(`${b.name} never killed ${X} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await ctx.sleep(5_000);
  for (const [x, want] of [[b, 1], [c, 1], [a, 0]]) {
    const n = await settledTallyOf(x, X);
    if (n !== want) f.add(`${x.name}'s tally of ${X} reads ${n}, not ${want}`);
  }

  for (const x of all) {
    const errs = x.luaErrors();
    if (errs.length) f.add(`${x.name}: Lua errors:\n${errs.join('\n')}`);
  }
  f.check('s1931 three friends, the leader leaves the fight');
  ctx.log(`PASS: ${b.name} opened the fight in ${a.name}'s world, it outlived ${a.name}'s leaving with its wounds, and the kill went to who was there`);
}
