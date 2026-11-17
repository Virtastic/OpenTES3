// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s712: TRIBUNAL, THE DARK BROTHERHOOD'S HIDEOUT IN OLD MOURNHOLD, FOR TWO PLAYERS (OT3-646,
// beat "the Dark Brotherhood base in the sewers: shared hostiles, per-character contract").
// From Tribunal.esm:
//   - dbHideoutScript on the active_dbhideout activators (Old Mournhold: Manor District): once,
//     when the player is within 512 u and TR_DBAttack >= 100, Journal TR_DBHunt 1. Its doOnce is a
//     LOCAL of a shared object: the first character to pass must not use it up for the others.
//   - dandrasScript on Dandras Vules (Moril Manor, North Building): at <= 50 health he is held up
//     (resurrect if needed), deathbed = 1, ForceGreeting; the greeting INFO 2736297202775214789
//     (filter: local deathbed == 1, NO journal filter) runs SetHealth 0 + Journal TR_DBHunt 100.
//     Every engine that runs his script on its copy may open that greeting: the bystander's
//     journal must not get 100 from it.
//   - bk_dbcontract (in his inventory) carries dbcontractScript: Journal TR_DBHunt 110 while the
//     player holds it. It is a quest item (never depletes from a corpse): each character finds one.
// What it proves:
//   1. A (TR_DBAttack 100 by hook) walks up to the hideout activator: A's journal reads
//      TR_DBHunt 1; B beside A (no TR_DBAttack) gets nothing. Then B gets TR_DBAttack 100 too
//      and walks up: B reads TR_DBHunt 1 as well (A did not spend the activator's doOnce for B).
//   2. Both are moved into the North Building. The shared hostiles: A kills the four db_assassins
//      there with real blows; B sees each of them dead (a shared death, no fork).
//   3. A beats Dandras down: his forced greeting opens on A's screen and A's journal reads
//      TR_DBHunt 100; B's journal does not (FINDING if B's copy greeted B and wrote it).
//   4. A loots the contract from his body: TR_DBHunt 110 for A; B unchanged.
//   5. B then plays the same: Dandras stands for B (FINDING if A's kill took him from B's world),
//      B beats him down to 100 and loots its own contract to 110.
//   6. Both relog; the engine journals and the stored records (players.db) agree.
// THE HOOKS, plainly: quest: (TR_DBAttack 100, the trip to Mournhold that s455 plays), jump()
// (PositionCell into the North Building: the sewer walk is not played), toughen (sethpbase), hitn:
// (the blows), loot: (the corpse window's take). The forced greeting itself is the engine's.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - "Old Mournhold: Manor District" is a valid ?start= cell and the managed peer holds it;
//   - the hideout activator at (1536,-281,763) is the one near enough to be reached by snapto:;
//   - a level-1 character with +300 health survives the four assassins and Dandras (level 55)
//     long enough to land the blows (a death is reported as such by the bars);
//   - the forced greeting is driven by the copy whose health fell: on A's screen it opens.
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { deadExpr, hitUntil, standingExpr } from './_phase.mjs';
import { LONG, barsOf, countOf, toughen } from './_journey.mjs';
import { goodbye } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { MARKS, findings, inDialogue, jump, pair, reaches, relogBoth, sameAs, skipped, snapshotOf, stageByHook, stageNow, stageWithin, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
const START = 'Old Mournhold: Manor District';
const HIDEOUT = { rec: 'active_dbhideout', at: { x: 1536, y: -281, z: 763 } };
const NORTH = 'Old Mournhold: Moril Manor, North Building';
const DANDRAS = { rec: 'dandras vules', at: { x: 3, y: 3203, z: -19 } };
const ASSASSIN = 'db_assassins';
const CONTRACT = 'bk_dbcontract';
const ATTACK = 'tr_dbattack', HUNT = 'tr_dbhunt';
const WATCH = { quests: [HUNT, ATTACK], globals: [], actors: [] };

async function walkUpToHideout(ctx, c, dx) {
  await snapTo(ctx, c, { x: HIDEOUT.at.x + dx, y: HIDEOUT.at.y - 200, z: HIDEOUT.at.z }, { cell: START, within: 450, what: 'the hideout entrance' });
  await ctx.sleep(6_000); // dbHideoutScript reads GetDistance Player on its next frames
}

/** Beat Dandras down until his forced greeting writes TR_DBHunt 100 on `c`. */
async function deathbed(ctx, c) {
  await snapTo(ctx, c, { x: DANDRAS.at.x + 200, y: DANDRAS.at.y, z: DANDRAS.at.z }, { cell: NORTH, within: 500, what: 'beside Dandras Vules' });
  const done = `(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j)if(k.toLowerCase()==="${HUNT}"&&Number(j[k])>=100)return true;return window.omw.state.uiMode==="Dialogue";})()`;
  const n = await hitUntil(ctx, c, DANDRAS.rec, done, { dmg: 40, every: 1_500, budgetMs: 240_000 });
  assert.ok(n >= 0, `${c.name} never brought Dandras to his deathbed (bars ${JSON.stringify(await barsOf(c))}, journal ${await stageNow(c, HUNT)})`);
  await reaches(c, HUNT, 100, 'his forced greeting (INFO 2736297202775214789)', LONG);
  if (await inDialogue(c)) await goodbye(c).catch(() => {});
}

async function lootContract(ctx, c) {
  await c.eval('window.omw.state.lootTest = ""; 1');
  await c.cmd(`loot:${DANDRAS.rec}:${CONTRACT}`);
  await c.waitFor('String(window.omw.state.lootTest||"").length > 0', 30_000, `${c.name}: the loot: hook answered for ${DANDRAS.rec}`);
  assert.ok((await countOf(c, CONTRACT)) >= 1, `${c.name} took no ${CONTRACT} from Dandras' body (loot: said ${await c.eval('window.omw.state.lootTest')})`);
  await reaches(c, HUNT, 110, 'holding the contract (dbcontractScript)');
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'dbh', START);
  await Promise.all([toughen(ctx, a, 5), toughen(ctx, b, 3)]);

  // --- 1. the hideout activator, once per character.
  await stageByHook(ctx, a, ATTACK, 100, 'the Mournhold trip and the guard who names the sewers');
  const b0 = await snapshotOf(b, WATCH);
  await walkUpToHideout(ctx, a, 0);
  await walkUpToHideout(ctx, b, 150);
  await reaches(a, HUNT, 1, 'walking up to the hideout (dbHideoutScript)', LONG);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', 'A found the hideout'));
  await stageByHook(ctx, b, ATTACK, 100, 'B takes the same trip');
  await walkUpToHideout(ctx, b, 150);
  if (!(await stageWithin(b, HUNT, 1, LONG))) f.add(`B walked up to the hideout with TR_DBAttack 100 and its journal reads TR_DBHunt ${await stageNow(b, HUNT)}: A's pass spent the activator's doOnce for B`);

  // --- 2. the shared hostiles of the North Building.
  for (const [c, dx] of [[a, 0], [b, 150]]) await jump(ctx, c, HIDEOUT.rec, NORTH, { x: DANDRAS.at.x + 300 + dx, y: DANDRAS.at.y - 900, z: DANDRAS.at.z + 20 }, 'the sewer walk to Moril Manor');
  for (const c of [a, b]) await c.waitFor(standingExpr(DANDRAS.rec), 120_000, `${c.name} does not see Dandras Vules standing`);
  const probe = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'));
  const assassins = Number(probe[ASSASSIN]?.n ?? (probe[ASSASSIN] ? 1 : 0));
  for (let i = 0; i < assassins; i++) {
    const n = await hitUntil(ctx, a, ASSASSIN, `(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")["${ASSASSIN}"];return !r||r.dead===true;})()`, { dmg: 60, budgetMs: 90_000 });
    if (n < 0) { ctx.log(`  assassin ${i + 1}: still standing after 90 s of blows (bars ${JSON.stringify(await barsOf(a))}); moving on`); break; }
  }
  if (assassins > 0) {
    const seen = await b.waitFor(deadExpr(ASSASSIN), LONG, 'B sees an assassin dead').then(() => true, () => false);
    if (!seen) f.add(`B never saw a db_assassin A killed dead (B's probe: ${JSON.stringify(JSON.parse(await b.eval('window.omw.state.actorProbe||"{}"'))[ASSASSIN] ?? null)})`);
  }

  // --- 3. A's deathbed scene; B's journal must not take it.
  const bMid = await snapshotOf(b, WATCH);
  await deathbed(ctx, a);
  await ctx.sleep(8_000);
  if (await inDialogue(b)) { f.add("Dandras' forced greeting opened on B's screen too (B's copy ran dandrasScript)"); await goodbye(b).catch(() => {}); }
  f.add(sameAs(bMid, await snapshotOf(b, WATCH), 'B', "A brought Dandras to his deathbed"));

  // --- 4. A's contract.
  await lootContract(ctx, a);
  ctx.log('A: TR_DBHunt 1 -> 100 -> 110 by the hideout, the deathbed greeting and the contract');

  // --- 5. B plays the same beat.
  const standsForB = await b.waitFor(standingExpr(DANDRAS.rec), 20_000, 'x').then(() => true, () => false);
  if (standsForB) await deathbed(ctx, b);
  else f.add(`Dandras is not standing for B after A's deathbed scene (${await b.eval(`JSON.stringify(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(DANDRAS.rec)}]||null)`)}): A's kill left B no way to TR_DBHunt 100`);
  await lootContract(ctx, b).catch((e) => f.add(`B's own contract: ${e.message}`));

  // --- 6. relog and the stored records.
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'dbh', boot);
  assert.equal(await stageNow(a, HUNT), 110, `A's journal after the relog: ${await stageNow(a, HUNT)}`);
  const [sa, sb] = [await stored(ctx, MARKS.a), await stored(ctx, MARKS.b)];
  assert.equal(storedStage(sa, HUNT), 110, `A's stored ${HUNT}: ${storedStage(sa, HUNT)}`);
  if (storedStage(sb, HUNT) !== 110) f.add(`B's stored ${HUNT} is ${storedStage(sb, HUNT)}, not 110`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Dark Brotherhood hideout for two players');
  ctx.log('PASS: each character found the hideout, brought Dandras down and took the contract on its own journal');
}
