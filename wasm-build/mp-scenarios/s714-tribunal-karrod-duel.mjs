// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s714: TRIBUNAL, HELSETH'S CHAMPION: THE SCRIPTED DUEL WITH KARROD, FOR TWO PLAYERS (OT3-646,
// beat "Helseth's champion Karrod: a scripted duel, OT3-358 class"). From Tribunal.esm:
//   - King Helseth (Royal Palace Throne Room) is disabled by his own helsethScript until
//     TR_Bamz >= 50, per character.
//   - "fight my champion" at TR_Champion < 20: INFO 110562582019886957, Journal 20 + StartScript
//     KarrodMovement (a global script on the asker's engine). After a day (skipped here: the
//     KarrodFightStart = 2 the script itself sets) the same topic answers INFO 367250812126122308:
//     KarrodFightStart 3 + Journal 70; KarrodMovement then sends the court aside with AiTravel and
//     orders `karrod->StartCombat Player` (a script order forwarded to the peer, OT3-358).
//   - karrodScript on Karrod: at <= 100 health in a TR_Champion >= 70 duel, KarrodBeaten 1,
//     StopCombat, ForceGreeting; his greeting INFO 10178174141161414728 sets KarrodBeaten 2.
//   - "fight my champion" with KarrodBeaten > 0: INFO 14707155682221223996, the Dagger of
//     Symmachus (glass dagger_symmachus_unique) + Journal 80.
// The globals KarrodFightStart / KarrodBeaten / KarrodBribe are per-character story globals, but
// Karrod is ONE actor: the duel must be A's alone, and must still be there for B afterwards.
// What it proves:
//   1. A plays the duel for real: both topics by bot clicks, Karrod fought with real blows until
//      he yields, the yield greeting, the King's reward: TR_Champion 80 and the dagger.
//   2. B, beside A without the quest the whole time: journal, the three globals, pack and health
//      unchanged (Karrod never turned on B: FINDING otherwise), no greeting on B's screen.
//   3. B plays the same duel to the same result afterwards.
//   4. Both relog; the stored records agree (stage 80, the dagger, KarrodBeaten 2).
// THE HOOKS: quest: (TR_Bamz 100: the Bamz-Amschend report that brings the King back; TR_Champion
// is NOT hooked), gvar: KarrodFightStart 2 (the day's wait), toughen, hitn: (the blows).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Mournhold, Royal Palace Throne Room" is a valid ?start=
// cell; KarrodMovement's GetAiPackageDone waits finish on the asker's engine (if they never do the
// StartCombat is never ordered: the scenario fights Karrod anyway and says so); the forced
// greeting opens on the screen of the character whose duel it is.
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { hitUntil, realTables, standingExpr } from './_phase.mjs';
import { LONG, barsOf, countOf, globalOf, toughen } from './_journey.mjs';
import { goodbye } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { MARKS, converse, findings, globalByHook, inDialogue, pair, reaches, relogBoth, sameAs, skipped, snapshotOf, stageByHook, stageNow, stored, storedGlobal, storedHas, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const THRONE = 'Mournhold, Royal Palace Throne Room';
export const KING = 'king hlaalu helseth', KARROD = 'karrod';
export const KARROD_AT = { x: -188, y: -49, z: -93 };
export const QUEST = 'tr_champion', DAGGER = 'glass dagger_symmachus_unique';
const INFO = { ask: '110562582019886957', duel: '367250812126122308', reward: '14707155682221223996' };
const WATCH = { quests: [QUEST], globals: ['karrodfightstart', 'karrodbeaten', 'karrodbribe'], actors: [KING, KARROD] };

export async function duel(ctx, c, side, f) { // also s760 (OT3-718)
  await stageByHook(ctx, c, 'tr_bamz', 100, 'the Bamz-Amschend report; helsethScript enables the King at TR_Bamz >= 50');
  await c.waitFor(standingExpr(KING), LONG, `${c.name} does not see King Helseth after TR_Bamz 100 (helsethScript)`);
  await converse(ctx, c, KING, [{ topic: 'fight my champion', expectInfo: INFO.ask }], { side });
  await reaches(c, QUEST, 20, `the King's challenge (INFO ${INFO.ask})`);
  await globalByHook(ctx, c, 'KarrodFightStart', 2, "the day's wait before the duel");
  await converse(ctx, c, KING, [{ topic: 'fight my champion', expectInfo: INFO.duel }], { side });
  await reaches(c, QUEST, 70, `the duel's start (INFO ${INFO.duel})`);
  await ctx.sleep(20_000); // KarrodMovement clears the floor (AiTravel) and orders the StartCombat
  await snapTo(ctx, c, { x: KARROD_AT.x + 160, y: KARROD_AT.y + (side ? 120 : -120), z: KARROD_AT.z }, { cell: THRONE, within: 700, what: 'facing Karrod' });
  const yielded = `(function(){var g=JSON.parse(window.omw.state.globalVars||"{}");for(var k in g)if(k.toLowerCase()==="karrodbeaten"&&Number(g[k])>=1)return true;return window.omw.state.uiMode==="Dialogue";})()`;
  const n = await hitUntil(ctx, c, KARROD, yielded, { dmg: 60, every: 1_500, budgetMs: 300_000 });
  assert.ok(n >= 0, `Karrod never yielded to ${c.name} (bars ${JSON.stringify(await barsOf(c))}, KarrodBeaten ${await globalOf(c, 'karrodbeaten')})`);
  await c.waitFor('window.omw.state.uiMode==="Dialogue"', LONG, 'x').catch(async () => f.add(`Karrod's yield greeting never opened on ${c.name}'s screen (KarrodBeaten ${await globalOf(c, 'karrodbeaten')})`));
  if (await inDialogue(c)) await goodbye(c).catch(() => {});
  if (Number(await globalOf(c, 'karrodbeaten')) !== 2) f.add(`${c.name}: KarrodBeaten is ${await globalOf(c, 'karrodbeaten')} after the yield, not 2 (his greeting INFO 10178174141161414728 did not run)`);
  const had = await countOf(c, DAGGER);
  await converse(ctx, c, KING, [{ topic: 'fight my champion', expectInfo: INFO.reward }], { side });
  await reaches(c, QUEST, 80, `the King's reward (INFO ${INFO.reward})`);
  assert.equal((await countOf(c, DAGGER)) - had, 1, `${c.name} did not get the Dagger of Symmachus`);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'krd', THRONE);
  await Promise.all([toughen(ctx, a, 4), toughen(ctx, b, 4)]);

  // --- 1-2. A's duel, B beside A.
  const b0 = await snapshotOf(b, WATCH);
  const hpB0 = await barsOf(b);
  await duel(ctx, a, 0, f);
  await ctx.sleep(8_000);
  if (await inDialogue(b)) { f.add("Karrod's yield greeting opened on B's screen"); await goodbye(b).catch(() => {}); }
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', "A fought Karrod"));
  const hpB1 = await barsOf(b);
  if (hpB0 && hpB1 && hpB1.c < hpB0.c * 0.9) f.add(`B lost health during A's duel (${hpB0.c} -> ${hpB1.c}): Karrod or the court fought B`);
  if ((await countOf(b, DAGGER)) !== 0) f.add('B holds a Dagger of Symmachus after A\'s reward');

  // --- 3. B's duel.
  await duel(ctx, b, Math.PI, f).catch((e) => f.add(`B's duel: ${e.message}`));

  // --- 4. relog and the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'krd', boot);
  assert.equal(await stageNow(a, QUEST), 80, `A's journal after the relog: ${await stageNow(a, QUEST)}`);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, QUEST), 80, `A's stored ${QUEST}: ${storedStage(sa, QUEST)}`);
  assert.ok(storedHas(sa, DAGGER), "A's stored inventory has no Dagger of Symmachus");
  if (Number(storedGlobal(sa, 'karrodbeaten')) !== 2) f.add(`A's stored KarrodBeaten: ${storedGlobal(sa, 'karrodbeaten')}`);
  if (storedStage(sb, QUEST) !== 80) f.add(`B's stored ${QUEST}: ${storedStage(sb, QUEST)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("Helseth's champion for two players");
  ctx.log('PASS: each character fought its own scripted duel with Karrod and took the Dagger of Symmachus; the bystander was never part of it');
}
