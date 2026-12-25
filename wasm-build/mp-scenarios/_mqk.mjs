// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1053, OT3-1054: SHARED STEPS FOR THE TWO-PLAYER NEREVARINE/HORTATOR SCENARIOS s1400-s1405
// (the Ashlander tribes B2/B3/B4 and the Redoran, Hlaalu and Telvanni Hortator votes B5/B6/B7).
// Library, not a scenario (leading underscore). Builds on _mq.mjs (rooms, goTo, journalHeld) and
// _contract.mjs (converse). What it adds: the pair's start (both Ashlander-named, marked for
// players.db), a kill through the sim peer that owns the victim (the s710 dead seam's way), the
// private-kill proofs (B sees the victim standing, B's own tally is untouched, the server forked
// the fight into A's phase), a "B asks A's line and does NOT get it" check, and the exterior
// move (Position, no PositionCell).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP, killMarks, srvEvents, standingExpr } from './_phase.mjs';
import { barsOf, hasExpr, pick, toughen } from './_journey.mjs';
import { closeAll, stageOf } from './_dialogue.mjs';
import { MARK, converse, scriptMove } from './_contract.mjs';
import { journalOf, room, sees, seam, stageByHook } from './_mq.mjs';
import { afterHit, killHit } from './_qmrun.mjs';

export { BOOT, RETAIL, STEP, MARK, seam, stageByHook, journalOf, room, sees, standingExpr };
export { besideNpc, goTo, journalHeld, rankOf, storedOf, storedRank, storedStage } from './_mq.mjs';
export { converse, scriptMove } from './_contract.mjs';

/** The server config every kill scenario here runs on (s490's): the kill's OnDeath stage is the
 *  killer's only, no respawn cell override, the scanner's real tables. */
export const killRules = '\n[sharing]\nscriptClasses = false\nkillEffectCheck = "enforce"\n[rules]\nrespawnCellKey = ""\n';

/** Where the pair starts (s490's cell: a ?start= cell the managed peer takes) and what stands there. */
export const START = "Urshilaku Camp, Ashkhan's Yurt";
export const SUL = 'sul-matuul';
export const INCARNATE = 'a2_6_incarnate';

const lc = (s) => String(s).toLowerCase();

/** Launch A and B at START, mark each for players.db, and give both A2_6_Incarnate 50 (a SEAM:
 *  every B-chain INFO filters on the Cavern of the Incarnate, s492/s1105 play it). */
export async function startPair(ctx, tag, marks) {
  const boot = { ...BOOT, startCell: START };
  const a = await ctx.launchClient(`${tag}-a`, '', boot);
  const b = await ctx.launchClient(`${tag}-b`, '', boot);
  for (const [c, m] of [[a, marks[0]], [b, marks[1]]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(SUL)}]`, 300_000, `${c.name} sees Sul-Matuul in "${START}" (cell is "${await c.eval('window.omw.state.cell||""')}")`);
    await c.cmd(`gvar:${MARK}:${m}`);
    await c.waitFor(hasExpr('globalVars', MARK, m), STEP, `${c.name}: marker global set`);
    await stageByHook(ctx, c, INCARNATE, 50, 'the Cavern of the Incarnate is not played: s492 and s1105 play it');
  }
  return { a, b, boot };
}

const atLeastExpr = (quest, n) => `(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j){if(k.toLowerCase()===${JSON.stringify(lc(quest))})return Number(j[k])>=${Number(n)};}return false;})()`;
/** Wait until the stage of `quest` in c's engine reads at least `n` (the index keeps the highest of
 *  several Journal lines in one result); the error says what it reads. */
export async function reach(c, quest, n, what) {
  await c.waitFor(atLeastExpr(quest, n), STEP, `${c.name}: ${what} did not write ${quest} ${n} (engine journal ${JSON.stringify(await stageOf(c, quest))})`);
}

/** The INFO ids that answered the last report: its own and every non-voice response's. */
export const answeredBy = (r) => [String(r?.info), ...(Array.isArray(r?.responses) ? r.responses.filter((x) => x && x.type !== 'voice').map((x) => String(x.info)) : [])];

/** `c` asks `npc` about `topic` and is NOT answered by any INFO in `forbidden` (the line the other
 *  player just earned); returns the report so a caller may pin what answered instead. A topic the
 *  NPC has no line for (never offered, even once taught) is not that line either: a report with no INFO. */
export async function askNot(ctx, c, npc, topic, forbidden, { side = Math.PI, steps = [] } = {}) {
  let r;
  try {
    r = await converse(ctx, c, npc, [{ topic }, ...steps], { side });
  } catch (e) {
    if (!/not-offered/.test(String(e.message))) throw e;
    ctx.log(`  (${c.name}: ${npc} has no answer to "${topic}")`);
    await closeAll(c).catch(() => {});
    return { info: null, responses: [] };
  }
  const got = answeredBy(r);
  for (const f of forbidden) assert.ok(!got.includes(String(f)), `${c.name}: ${npc}'s "${topic}" was answered by INFO ${f}, the line the other player earned (answered ${JSON.stringify(got)})`);
  return r;
}

/** This client's GetDeadCount for `rec`, as actors.lua mirrors it (killCountOf "<rec>=<n>"). */
export async function deadCount(c, rec) {
  const m = /^(.*)=(\d+)$/.exec(String(await c.eval('window.omw.state.killCountOf||""')));
  return m && lc(m[1]) === lc(rec) ? Number(m[2]) : 0;
}

/** Kill one body of `rec` the way a player does, through the sim peer that owns it (hitn: blows
 *  relayed to the holder, s710's killThroughHolder), until THIS character's GetDeadCount reaches
 *  `want`. A is toughened first when `tough` > 0. Returns the blows struck. */
export async function killThrough(ctx, c, rec, want = 1, { budgetMs = 60_000 } = {}) {
  await c.waitFor(standingExpr(rec), 120_000, `${c.name} sees ${rec} standing before the kill (cell "${await c.eval('window.omw.state.cell||""')}")`);
  const until = Date.now() + budgetMs;
  let hitAt = 0, hits = 0;
  for (;;) {
    const act = afterHit({ tally: await deadCount(c, rec), want, sinceHitMs: Date.now() - hitAt });
    if (act === 'done') return hits;
    if (Date.now() > until) {
      throw new Error(`${c.name}: GetDeadCount ${rec} stayed under ${want} after ${hits} blow(s) (killCountOf ${await c.eval('window.omw.state.killCountOf||"(unset)"')}; probe ${JSON.stringify(JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[rec] ?? null)})`);
    }
    if (act === 'hit') { await c.cmd(killHit(rec)); hitAt = Date.now(); hits++; }
    await ctx.sleep(500);
  }
}

/** Toughen `c` (hp ladder, s963's pattern) so the victim's friends cannot end the run. */
export const toughenFor = async (ctx, c, steps = 2) => { seam(ctx, c, `toughened ${steps} step(s) (sethpbase): a level-1 character would not outlast the victim's guards`); return toughen(ctx, c, steps); };

/** The proof a kill was PRIVATE to `killer`: the server forked the victim into the killer's phase
 *  (phase.fork naming `rec`, s490), `killer`'s tally counts it, the bystanders' tallies do not
 *  and the victim still stands on their screens. */
export async function privateKill(ctx, killer, bystanders, rec, forks0) {
  assert.ok(await deadCount(killer, rec) >= 1, `${killer.name}'s GetDeadCount of ${rec} is 0 after the kill`);
  const fork = srvEvents(ctx, 'phase.fork').slice(forks0).find((e) => lc(e.refId) === lc(rec));
  assert.ok(fork, `${killer.name}'s blows on ${rec} forked nothing (no phase.fork refId=${rec}): the fight was not private`);
  for (const o of bystanders) {
    assert.equal(await deadCount(o, rec), 0, `${o.name}'s GetDeadCount of ${rec} moved with ${killer.name}'s kill`);
    await o.waitFor(standingExpr(rec), STEP, `${rec} stands on ${o.name}'s screen after ${killer.name}'s kill`);
  }
  return fork;
}
/** The proof of a kill of a HOSTILE-by-default quest target (AI Fight >= 80: Calvario): the fight is in
 *  the shared world (forkrule.lua HOSTILE_FIGHT: no phase.fork), so the body lies there for everybody
 *  until the reset two game hours on; the tally and the `dead` fact are the killer's alone. */
export async function sharedKill(ctx, killer, bystanders, rec) {
  assert.ok(await deadCount(killer, rec) >= 1, `${killer.name}'s GetDeadCount of ${rec} is 0 after the kill`);
  await ctx.sleep(4_000); // the server's WorldKillCount goes out with the death; a wrong one would be here by now
  for (const o of bystanders) assert.equal(await deadCount(o, rec), 0, `${o.name}, who struck nothing, was credited with ${killer.name}'s kill of ${rec}`);
}
/** Keep `c` standing among hostile NPCs a level-1 character cannot fight: sethp: back to the maximum
 *  whenever the bar is under 85% (s963's keepAlive, a logged SEAM), until the returned stop(). */
export async function keepStanding(ctx, c, why) {
  const max = Math.round((await barsOf(c))?.b ?? 0);
  assert.ok(max > 0, `${c.name}: no health bar to keep (selfStats ${await c.eval('window.omw.state.selfStats||""')})`);
  seam(ctx, c, `KEPT ALIVE: sethp:${max} whenever below 85% (${why})`);
  let on = true, low = max;
  const loop = (async () => {
    while (on) {
      const b = await barsOf(c).catch(() => null);
      if (b && b.c < low) low = b.c;
      if (b && b.c < max * 0.85) await c.cmd(`sethp:${max}`).catch(() => {});
      await ctx.sleep(400);
    }
  })();
  return async () => { on = false; await loop; ctx.log(`  ${c.name} kept standing: lowest health seen ${low} of ${max}`); };
}
export const forkCount = (ctx) => srvEvents(ctx, 'phase.fork').length;
export { killMarks };

/** Into an exterior cell by Position run on a ref of `via` (the mwscript: hook), a SEAM: the trip
 *  is not played. `at` {x,y,z}; `i` spreads two players 45 u apart. */
export async function toExterior(ctx, c, via, cellKey, at, why, i = 0) {
  if (String(await c.eval('window.omw.state.cell||""')) === cellKey) return;
  seam(ctx, c, `onto exterior ${cellKey} by Position on ${via} (${why})`);
  await scriptMove(ctx, c, via, `Player->Position ${Math.round(at.x + 45 * i)} ${Math.round(at.y)} ${Math.round(at.z)} 0`, new RegExp(`^${cellKey.replace(/-/g, '\\-')}$`), `placed on ${cellKey}`);
}

/** Every stage `want` names ({quest: n|null}) reads so in c's engine, quest by quest. */
export async function stagesAre(c, want, what) {
  for (const [q, n] of Object.entries(want)) {
    const got = (await stageOf(c, q)) ?? null;
    assert.equal(got, n, `${what}: ${c.name}'s ${q} is ${got}, want ${n}`);
  }
}

/** The stored record's stage per quest, A and B, against `want` (null = absent), one quest at a time. */
export function storedStages(d, want, who) {
  for (const [q, n] of Object.entries(want)) {
    const got = pick(d?.journal ?? {}, q) ?? null;
    assert.equal(got, n, `${who}'s stored ${q} is ${got}, want ${n}`);
  }
}
