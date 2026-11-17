// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// The fight both hit-feedback scenarios share (s218 prediction on, s219 off): s164's real melee
// against the peer's levelled creature in -2,-7, with an in-page sampler (every 25 ms) of
// omw.state.hitPredicted and the mark's mirrored health. Library, not a scenario.
import { focus, swingUntil } from './_realfight.mjs';
import { BOOT, STEP } from './_phase.mjs';
import { ANY_LIVING_EXPR, pickMark, rowExpr, rowOf } from './_markpick.mjs';

const SPOT = '-12500,-53100,512'; // inside -2,-7, where the peer names scrib / kwama forager (s109, s164)
const WEAPON = 'iron longsword';
const netObjs = async (c) => JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'));
const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"{}"'));

/** Returns { victim, died, swings, samples: [{t, pred, hp}] } from one client's real fight. */
export async function fightAndSample(ctx, label) {
  const a = await ctx.launchClient(label, '', BOOT);
  await a.cmd('snapto:' + SPOT);
  await a.waitFor('Object.keys(JSON.parse(window.omw.state.netObjects||"{}")).length > 0', 120_000, 'the peer named a creature');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', STEP, 'the cell is puppeted (the peer holds it)');
  // OT3-750: any living netted creature, not only a record that stands once in the cell (three
  // scribs and nothing else is a normal roll of -2,-7's levelled lists); a duplicated record's
  // body is pinned by its engine id (_markpick.mjs).
  await a.waitFor(ANY_LIVING_EXPR, STEP, "a living creature of the peer's is in the probe");
  const me = await poseOf(a);
  const probe = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'));
  const mark = pickMark(await netObjs(a), probe, me);
  if (!mark) throw new Error(`no living named creature in the probe: ${JSON.stringify(Object.keys(probe))}`);
  const victim = mark.rec;
  ctx.log(`the mark: "${victim}" at ${mark.d.toFixed(0)} u` + (mark.n > 1 ? ` (one of ${mark.n} in the cell, pinned to body ${mark.id})` : ''));
  await a.cmd(`equip:${WEAPON}:16`);
  await a.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(WEAPON)}) >= 0`, 15_000, 'the sword is in hand');
  await a.cmd('setskill:longblade:100');
  await ctx.sleep(3_000);
  await a.cmd('stance:weapon');
  await a.waitFor('window.omw.state.stance === "weapon"', 10_000, 'the sword is drawn');
  await a.eval(`(function(){ window.__hf = [];
    window.__hft = setInterval(function(){ var s = window.omw.state, r = ${rowExpr(mark, 'JSON.parse(s.actorProbe||"{}")')};
      window.__hf.push({ t: Math.round(performance.now()), pred: Number(s.hitPredicted||0), hp: r ? r.hp : null }); }, 25); return 'ok'; })()`);
  const deadExpr = `((${rowExpr(mark)})||{}).dead === true`;
  await focus(a);
  // Enough blows to see several landed hits; the mark need not die.
  const fight = await swingUntil(ctx, a, async () => rowOf(JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"')), mark), async () => (await a.eval(deadExpr)) === true, { reach: 110, budgetMs: 150_000, maxSwings: 40 });
  const samples = JSON.parse(await a.eval('(function(){ clearInterval(window.__hft); return JSON.stringify(window.__hf); })()'));
  return { a, victim, died: fight.done, swings: fight.swings, samples };
}

/** Each landed blow as the sampler saw it: when hitPredicted rose and when the health dropped. */
export function blows(samples) {
  const preds = [], drops = [];
  for (let i = 1; i < samples.length; i++) {
    if (samples[i].pred > samples[i - 1].pred) preds.push(samples[i].t);
    if (samples[i].hp !== null && samples[i - 1].hp !== null && samples[i].hp < samples[i - 1].hp) drops.push(samples[i].t);
  }
  return { preds, drops };
}
