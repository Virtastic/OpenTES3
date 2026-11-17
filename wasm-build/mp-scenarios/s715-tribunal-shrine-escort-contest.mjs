// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s715: TRIBUNAL, THE SHRINE OF THE DEAD: TWO CHARACTERS WANT THE SAME ESCORT (OT3-646, beat
// "the Shrine of the Dead escort: two characters wanting the same escorts", OT3-351). From
// Tribunal.esm, Mournhold Temple: Office of the Lord Archcanon:
//   - Gavas Drin: "service to our lady" (INFO 23475290791936127480, TR_ShrineDead 20), "shrine of
//     the dead" (258756018263922673, 30), "must be cleansed" (16030276502417825843, 40, while
//     Urvel Dulni lives);
//   - Urvel Dulni, one actor: "travel together" (INFO 2091021750732311715, a choice menu), choice 1
//     (INFO 18372162080003293): `"urvel dulni"->AIFollow Player`;
//   - the hand-in: "shrine of the dead" at 60 with Dulni alive (INFO 10373127657056040): Journal
//     100, the Blessed Spear (ebony spear_blessed_unique), `"urvel dulni"->AiWander`.
// What it proves:
//   1. A takes the quest by real clicks to stage 40 and asks Dulni to follow: Dulni follows A
//      (followprobe: Follow toward a player on A's screen). B, beside A without the quest: journal
//      and pack unchanged.
//   2. B takes the same quest by real clicks and asks the SAME Dulni: never a silent drop (s340's
//      rule): either B gets its own following copy (a phase fork for a phase-relevant NPC) or the
//      server refuses out loud (scriptOrderRefused). Either way A's escort is untouched.
//   3. A hands in (stage 60 by hook, see below): 100 and the spear, and Gavas's AiWander releases
//      Dulni from A (followprobe no longer Follow on A's screen). B then hands in the same way.
//   4. Both relog; the stored records hold 100 and the spear for both.
// THE HOOKS: quest: TR_ShrineDead 60 (the walk through the sewers to the Temple Shrine, the five
// Profane liches and Dulni's cleansing are NOT played: a PositionCell does not bring a follower,
// and the sewer route cannot be driven; named as a gap), followprobe: (the AI stack reader).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Mournhold Temple: Office of the Lord Archcanon" is a
// valid ?start= cell; a dialogue result's AIFollow becomes the server's follow claim (ScriptOrders)
// the way the escort: hook does in s340; the topics are taught by teachTopic when not offered.
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { realTables, standingExpr } from './_phase.mjs';
import { LONG, countOf } from './_journey.mjs';
import { aiProbeUntil } from './_companion.mjs';
import { MARKS, converse, findings, pair, reaches, relogBoth, sameAs, skipped, snapshotOf, stageByHook, stageNow, stored, storedHas, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const OFFICE = 'Mournhold Temple: Office of the Lord Archcanon';
const GAVAS = 'gavas drin', DULNI = 'urvel dulni';
const QUEST = 'tr_shrinedead', SPEAR = 'ebony spear_blessed_unique';
const INFO = { service: '23475290791936127480', shrine: '258756018263922673', cleansed: '16030276502417825843', travel: '2091021750732311715', follow: '18372162080003293', reward: '10373127657056040' };
const WATCH = { quests: [QUEST], globals: ['shrinecleanse'], actors: [DULNI] };
const follows = (s) => /Follow/.test(s) && /player=true/.test(s);

async function takeQuest(ctx, c, side) {
  await converse(ctx, c, GAVAS, [
    { topic: 'service to our lady', expectInfo: INFO.service },
    { topic: 'shrine of the dead', expectInfo: INFO.shrine },
    { topic: 'must be cleansed', expectInfo: INFO.cleansed },
  ], { side });
  await reaches(c, QUEST, 40, `Gavas Drin's orders (INFO ${INFO.cleansed})`);
}
async function askToFollow(ctx, c, side) {
  await c.eval('window.omw.state.scriptOrderRefused = ""; 1');
  await converse(ctx, c, DULNI, [{ topic: 'travel together', expectInfo: INFO.travel }, { choice: 1, expectInfo: INFO.follow }], { side });
}
async function handIn(ctx, c, side) {
  await stageByHook(ctx, c, QUEST, 60, 'the sewer walk to the Temple Shrine, the five Profane and the cleansing');
  const had = await countOf(c, SPEAR);
  await converse(ctx, c, GAVAS, [{ topic: 'shrine of the dead', expectInfo: INFO.reward }], { side });
  await reaches(c, QUEST, 100, `Gavas Drin's reward (INFO ${INFO.reward})`);
  assert.equal((await countOf(c, SPEAR)) - had, 1, `${c.name} did not get the Blessed Spear`);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'shr', OFFICE);
  for (const c of [a, b]) await c.waitFor(standingExpr(DULNI), LONG, `${c.name} does not see Urvel Dulni`);

  // --- 1. A's quest and A's escort; B beside A without it.
  const b0 = await snapshotOf(b, WATCH);
  await takeQuest(ctx, a, 0);
  await askToFollow(ctx, a, 0);
  const aFollow = await aiProbeUntil(ctx, a, DULNI, follows, 60_000);
  assert.ok(aFollow.ok, `Urvel Dulni does not follow A after the choice (A's followprobe: ${aFollow.said})`);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', 'A took the quest and the escort'));

  // --- 2. B asks the same Dulni.
  await takeQuest(ctx, b, Math.PI);
  await askToFollow(ctx, b, Math.PI);
  const bFollow = await aiProbeUntil(ctx, b, DULNI, follows, 45_000);
  const refused = String(await b.eval('window.omw.state.scriptOrderRefused||""'));
  ctx.log(`B's ask: followprobe "${bFollow.said}", scriptOrderRefused "${refused}"`);
  if (!bFollow.ok && !refused) f.add(`B's "travel together" choice 1 was dropped SILENTLY: Dulni does not follow B and no refusal reached B (followprobe ${bFollow.said})`);
  const aStill = await aiProbeUntil(ctx, a, DULNI, follows, 20_000);
  if (!aStill.ok) f.add(`B's ask took Urvel Dulni from A (A's followprobe: ${aStill.said})`);

  // --- 3. the hand-ins; Gavas's AiWander releases the escort.
  await handIn(ctx, a, 0);
  const released = await aiProbeUntil(ctx, a, DULNI, (s) => !follows(s), 45_000);
  if (!released.ok) f.add(`Gavas's "urvel dulni"->AiWander did not end A's escort (A's followprobe: ${released.said})`);
  await handIn(ctx, b, Math.PI).catch((e) => f.add(`B's hand-in: ${e.message}`));

  // --- 4. relog and the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'shr', boot);
  for (const [c, m] of [[a, MARKS.a], [b, MARKS.b]]) {
    assert.equal(await stageNow(c, QUEST), 100, `${c.name}'s journal after the relog: ${await stageNow(c, QUEST)}`);
    const d = await stored(ctx, m);
    assert.equal(storedStage(d, QUEST), 100, `${c.name}'s stored ${QUEST}: ${storedStage(d, QUEST)}`);
    if (!storedHas(d, SPEAR)) f.add(`${c.name}'s stored inventory has no Blessed Spear`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Shrine of the Dead escort for two players');
  ctx.log('PASS: two characters asked the same Urvel Dulni to follow; neither ask was dropped silently, A kept the escort, and both were paid');
}
