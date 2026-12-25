// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2195: EIGHT TROLLS, FOUR EACH, WITH SCRIPT CLASSES OFF (finding 1552, OT3-2783). Krish opens Castle Karstaag when the
// character's own `trollsdead` reads 8 (BM_FrostGiant1 70 to 80), and the troll's script counts it on each player's page. A friend who
// strikes no blow at a troll is held from its script (OT3-718), and only with the classes on did the grant let go of it.
//   1. A and B, both at BM_FrostGiant1 70, one party, in the caverns. A kills four trolls, B the other four, and neither touches the other's.
//   2. TrollsDead is 8 for both, live and stored.
//   3. They come to Krish together, before either has 80 (at 80 he walks after them), and he speaks to each by himself: 80.
// The judge of "four each" is the server's own line of each kill (world.kill `by`): a late blow may fell the next troll, and that is no
// finding but a run that played something else (NOT JUDGED). Classes on (a run-level switch wins over serverRules) fails at the start.
// On the old server both end at 4. SEAMS (logged): the stages before, the trips (PositionCell), toughen, health kept up.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a troll's blow at the friend does not make the friend one of its fighters; Krish, forced to
// greet both, speaks to the second while the first stands by. About 10 minutes.
// RETAIL DATA (with Bloodmoon) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { keepFull, maxHp } from './_bm2.mjs';
import { settledTallyOf, tallyAtLeastExpr } from './_dayone.mjs';
import { closeAll } from './_dialogue.mjs';
import { go } from './_daedric.mjs';
import { hasExpr, toughen } from './_journey.mjs';
import { STEP, hitUntil, partyUp, srvEvents } from './_phase.mjs';
import { solSkip, tablesEnv } from './_solsplay.mjs';
import { MARKS, findings, pair, stageByHook, stageNow, stageWithin, stored, storedGlobal } from './_trib.mjs';
import { ANCHORS, CAVERNS, HUMAN, INFO, KRISH, START, TROLL, TROLLS } from './s1885-castle-karstaag-wolf-and-human.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = '\n[sharing]\nscriptClasses = false\n'; // the whole point
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
const BEFORE = [['bm_cariusgone', 100], ['bm_ceremony1', 100], ['bm_bearhunt1', 100], [HUMAN, 70]];
/** Pathgrid points of the caverns: where the friend stands during each troll (455 to 695 units off), and both beside Krish. */
export const BESIDE = [[-7168, 2085, -630], [-6205, -1613, -1188], [-3964, -939, -756], [-2560, 512, -695], [-3779, 2998, -681], [-5517, 1994, -1199], [-5668, -4, -660], [-5112, 4084, -1139]];
export const AT_KRISH = [[-8640, 3626, -1026], [-8672, 4090, -1208]];
const spot = ([x, y, z], dx = 0) => ({ x: x + dx, y, z: z + 20 });

export default async function run(ctx) {
  if (solSkip('-24,27')(ctx)) return;
  const f = findings(ctx), { a, b } = await pair(ctx, 'trolls', START);
  for (const c of [a, b]) assert.equal(c.logMatches(/\[mp\] script classes: \d+ world/).length, 0, 'script classes are ON in this run: finding 1552 is about them being off');
  [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);
  for (const c of [a, b]) for (const [q, s] of BEFORE) await stageByHook(ctx, c, q, s, 'the quests before the trolls (s1744)');
  const stops = [keepFull(ctx, a), keepFull(ctx, b)];
  try {
    await partyUp(ctx, a, [[b, 'trolls-b']]);
    for (const [i, at] of TROLLS.entries()) {
      const [killer, friend] = i % 2 ? [b, a] : [a, b];
      await go(ctx, friend, ANCHORS, CAVERNS, spot(BESIDE[i]), `beside troll ${i + 1}`);
      await go(ctx, killer, ANCHORS, CAVERNS, spot(at, 100), `to troll ${i + 1}`);
      const n = await hitUntil(ctx, killer, TROLL, tallyAtLeastExpr(TROLL, i + 1), { dmg: 900, every: 4_000, budgetMs: 120_000 });
      ctx.log(`troll ${i + 1}: ${n} blow(s) by ${killer.name}`);
      assert.notEqual(n, 0, `NOT JUDGED: troll ${i + 1} was killed by an earlier blow, so this is not "four each"`);
      if (n < 0) f.add(`${killer.name} never killed troll ${i + 1} (tally ${await settledTallyOf(killer, TROLL)})`);
      await ctx.sleep(4_000); // the fall ends, and the script reads it
      for (const c of [a, b]) await c.waitFor(hasExpr('globalVars', 'trollsdead', i + 1), STEP, 'x').catch(() => f.add(`${c.name}'s trollsdead does not read ${i + 1} after ${killer.name}'s kill`));
    }
    const by = {};
    for (const e of srvEvents(ctx, 'world.kill')) if (String(e.refId).toLowerCase() === TROLL) by[e.by] = (by[e.by] ?? 0) + 1;
    ctx.log(`the server's kills of ${TROLL}: ${Object.values(by).join(' and ')}`);
    assert.deepEqual(Object.values(by), [4, 4], 'NOT JUDGED: the server does not have four kills for each of the two');

    for (const [i, c] of [a, b].entries()) await go(ctx, c, ANCHORS, CAVERNS, spot(AT_KRISH[i]), 'to Krish');
    for (const c of [a, b]) {
      let open = await stageWithin(c, HUMAN, 80, 60_000);
      const krish = open ? null : JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')) || '{}')[KRISH];
      if (Number.isFinite(Number(krish?.x))) { // he walks after whoever has 80
        await go(ctx, c, ANCHORS, CAVERNS, spot([krish.x, krish.y, krish.z], 100), 'to where Krish stands now');
        open = await stageWithin(c, HUMAN, 80, 60_000);
      }
      if (!open) f.add(`Krish did not open the castle for ${c.name} (INFO ${INFO.krish}): ${HUMAN} ${await stageNow(c, HUMAN)}`);
      await closeAll(c).catch(() => {});
    }
  } finally { for (const s of stops) await s(); }
  await ctx.sleep(6_000);
  for (const [c, m] of [[a, MARKS.a], [b, MARKS.b]]) {
    const n = String(storedGlobal(await stored(ctx, m), 'trollsdead'));
    if (n !== '8') f.add(`${c.name}'s stored trollsdead is ${n}, not 8`);
  }
  f.check('s2195 eight trolls, four each');
  ctx.log('PASS: two friends shared the eight trolls out, and Krish opened the castle for both');
}
