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
//   2. A is moved into the North Building (B waits outside until step 3: the five Fight 100
//      assassins killed a lone B there, d28601ee). A kills every db_assassin* (the levelled list
//      db_assassins spawns db_assassin1c/1a/2a/3a/4a) with real blows.
//   3. B (toughened) comes in and stands beside A; A beats Dandras down: his forced greeting opens on A's screen and A's journal reads
//      TR_DBHunt 100; B's journal does not (FINDING if B's copy greeted B and wrote it).
//   4. A loots the contract from his body: TR_DBHunt 110 for A; B unchanged. A then walks back out
//      to the Manor District (a rat_diseased in the North Building kills an idle A, OT3-868).
//   5. B then plays the same, entering 2 game hours after Dandras' shared death (the storied
//      reset): Dandras stands for B (FINDING otherwise), B kills the assassins standing for it,
//      beats Dandras down to 100 and gets its own contract to 110. A death of A or B before the
//      relog fails the run by name.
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
import { hitUntil, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, barsOf, countOf, countUntil, toughen } from './_journey.mjs';
import { goodbye } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { MARKS, findings, inDialogue, jump, pair, reaches, relogBoth, sameAs, skipped, snapshotOf, stageByHook, stageNow, stageWithin, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
// d28601ee (diag/s712.md): Dandras' death is a SHARED storied death, and a shared corpse's quest
// loot (bk_dbcontract) is paid after questCorpseLootSeconds (default 180): 15 here, so the
// contract arrives within the scenario's wait.
export const serverRules = '\n[sharing]\nquestCorpseLootSeconds = 15\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
const START = 'Old Mournhold: Manor District';
const HIDEOUT = { rec: 'active_dbhideout', at: { x: 1536, y: -281, z: 763 } };
// OT3-915: WHERE THE CHARACTERS STAND IN THE MANOR DISTRICT. The sim peer's avatar falls through
// the floor at (1686,-481) (HIDEOUT + 150): on 871d1e5d B's avatar fell there in step 1 (four
// falls in 12 s, then the trip into the North Building saved it) and A's avatar, sent back out to
// the same spot in step 4, fell to z -965/-988 under the water (z -800) and drowned there over
// 3.5 min while A stood dry at z 780 (OT3-895's put-back lands it on the same spot, which drops it
// again; three a minute, then "left where it is"): the peer's hp is the player's, so A died at
// 22:48:59 ("died before the relog"). 2771453d's s712 FLAKY was the same spot (OT3-892/895). The
// peer's floor at 1686 is OT3-916; the scene stands only where both avatars stayed dry in that
// run: A on HIDEOUT + 0 (step 1), B on HIDEOUT + 300 (steps 3 and 4), 360 u from the activator
// (dbHideoutScript wants 512).
export const PEER_HOLE = { x: 1686, y: -481, r: 75 };
export const STAND = { a: 0, b: 300 }; // x offsets from the activator; y is HIDEOUT - 200
const NORTH = 'Old Mournhold: Moril Manor, North Building';
const DANDRAS = { rec: 'dandras vules', at: { x: 3, y: 3203, z: -19 } };
// The cell places the LEVELLED list db_assassins; the engine spawns db_assassin1c/1a/2a/3a/4a
// and the probe keys rows by the spawned record, so 'db_assassins' never had a row: the old
// lookup found 0, nobody fought the five Fight 100 assassins, and they killed B (d28601ee).
const ASSASSIN_RE = /^db_assassin/;
const RESET_HOURS = 2;
const gameHours = async (c) => { try { return Number(JSON.parse(await c.eval('window.omw.state.gameTime||"{}"')).abs); } catch { return NaN; } };
const noDeath = (ctx, name, when) => {
  const d = srvEvents(ctx, 'player.death').filter((e) => e.name === name);
  assert.equal(d.length, 0, `${name} died ${when} (${d.length}x, last ${JSON.stringify(d.slice(-1)[0] ?? null)})`);
};
const maxHp = {}; // client name -> its toughened maximum
// d8c37613/6cb9c7c8's rule: before toughen sets the target, refill to the live maximum.
const refill = async (c) => {
  const m = maxHp[c.name] ?? (await barsOf(c).catch(() => null))?.b;
  if (m > 0) await c.cmd(`sethp:${m}`);
};
const kills = (ctx, rec) => srvEvents(ctx, 'world.kill').filter((e) => String(e.refId ?? '').toLowerCase() === rec).length;
/** Kills every db_assassin* standing on c's screen. cd895b59 rerun (diag/s712.md): at level 1 the
 *  list spawns five copies of ONE record (db_assassin1c x5); the probe keeps one row per record,
 *  and after the first kill that row could be the corpse, so the old loop stopped at one and four
 *  assassins plus Dandras killed A, then B. Kills are now counted by the server (world.kill refId),
 *  one body at a time (mpTestHit strikes the nearest LIVE body), the striker refilled before each,
 *  and a death or a cell change fails by name after each. "no victim" from mpTestHit ends a record. */
async function killAssassins(ctx, c) {
  const probe = JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));
  const recs = Object.keys(probe).filter((k) => ASSASSIN_RE.test(k) && probe[k]);
  ctx.log(`  ${c.name}: assassin rows: ${JSON.stringify(recs.map((r) => `${r}x${probe[r].n ?? 1}${probe[r].dead ? ' (row dead)' : ''}`))}`);
  let killed = 0;
  for (const rec of recs) {
    const want = Number(probe[rec].n ?? 1);
    const k0 = kills(ctx, rec);
    for (let i = 0; i < want; i++) {
      await refill(c);
      const none0 = c.logMatches(new RegExp(`mpTestHit: no victim for .*"${rec}"`)).length;
      let done = false, empty = false;
      for (const until = Date.now() + 90_000; !done && !empty && Date.now() < until; await ctx.sleep(1_500)) {
        await c.cmd(`hitn:${rec}:200`);
        await ctx.sleep(300);
        done = kills(ctx, rec) >= k0 + i + 1;
        empty = c.logMatches(new RegExp(`mpTestHit: no victim for .*"${rec}"`)).length > none0;
      }
      noDeath(ctx, c.name, `fighting ${rec} #${i + 1}`);
      assert.equal(String(await c.eval('window.omw.state.cell||""')).toLowerCase(), NORTH.toLowerCase(), `${c.name} left the North Building fighting ${rec} #${i + 1}`);
      if (empty && !done) { ctx.log(`  ${c.name}: no live ${rec} left after ${i} kill(s)`); break; }
      assert.ok(done, `${c.name}: ${rec} #${i + 1} still standing after 90 s of blows (server kills ${kills(ctx, rec) - k0}; bars ${JSON.stringify(await barsOf(c))})`);
      killed++;
    }
  }
  return killed;
}
/** sethp to the toughened maximum every 2 s until the returned stop() resolves. */
function keepFull(ctx, c) {
  let on = true;
  const run = (async () => { while (on) { await refill(c).catch(() => {}); await ctx.sleep(2_000); } })();
  return async () => { on = false; await run; };
}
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
  const stopFull = keepFull(ctx, c); // Dandras is level 55: the striker is refilled through the fight
  const n = await hitUntil(ctx, c, DANDRAS.rec, done, { dmg: 40, every: 1_500, budgetMs: 240_000 }).finally(stopFull);
  noDeath(ctx, c.name, 'fighting Dandras');
  assert.ok(n >= 0, `${c.name} never brought Dandras to his deathbed (bars ${JSON.stringify(await barsOf(c))}, journal ${await stageNow(c, HUNT)})`);
  // OT3-807 pays the contract at the kill's capture, so dbcontractScript moves the journal to 110
  // a frame after the greeting writes 100: wait for AT LEAST 100 (the exact 100 lasts ~6 ms).
  const atLeast100 = `(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j)if(k.toLowerCase()==="${HUNT}"&&Number(j[k])>=100)return true;return false;})()`;
  await c.waitFor(atLeast100, LONG, `${c.name}: his forced greeting (INFO 2736297202775214789) did not write ${HUNT} 100`)
    .catch(async (e) => { throw new Error(`${e.message} (engine journal: ${JSON.stringify(await stageNow(c, HUNT))})`); });
  if (await inDialogue(c)) await goodbye(c).catch(() => {});
}

/** The contract reaches the pack by the take or by the quest-loot payment (s716's pattern,
 *  141e256d): the credited killer's `dead` fact refuses a take from the shared body
 *  (absent_in_phase, d28601ee), and the payment comes questCorpseLootSeconds after the death. */
async function lootContract(ctx, c) {
  if (await countOf(c, CONTRACT) === 0) {
    await c.eval('window.omw.state.lootTest = ""; 1');
    await c.cmd(`loot:${DANDRAS.rec}:${CONTRACT}`);
    await c.waitFor('String(window.omw.state.lootTest||"").length > 0', 30_000, 'x').catch(() => {});
    // OT3-799 (a8e57a07): the local move is optimistic; a refused take is undone ~0.3 s later. Count
    // only after the server's answer had time to land, or the move reads as "seen" and the wait
    // for the payment is skipped.
    await ctx.sleep(3_000);
  }
  const seen = await countUntil(ctx, c, CONTRACT, (x) => x >= 1, 60_000);
  await ctx.sleep(3_000); // a refused take's undo and the payment can cross: settle, then count
  const held = await countOf(c, CONTRACT);
  const refused = srvEvents(ctx, 'phase.refused').filter((e) => e.from === c.name && e.reason === 'absent_in_phase').map((e) => `${e.name} ${e.refKey}`);
  assert.equal(held, 1, `${c.name} holds ${held} ${CONTRACT} after Dandras' death (seen ${seen}; loot: said ${await c.eval('window.omw.state.lootTest')}; `
    + `absent_in_phase refusals: ${refused.length ? refused.join(', ') : 'none'}; neither the take nor the quest-loot payment gave exactly one)`);
  await reaches(c, HUNT, 110, 'holding the contract (dbcontractScript)');
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'dbh', START);
  // OT3-915: both kept full from the first second to the relog (d8c37613, 6cb9c7c8): an idle
  // character on a level-1 sheet was killed between the scene's fights twice (OT3-868's rat, then
  // 871d1e5d's drowning avatar), and a death before the relog fails the run.
  const keepAlive = [keepFull(ctx, a), keepFull(ctx, b)];
  try {
    [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 5), toughen(ctx, b, 5)]);

    // --- 1. the hideout activator, once per character.
    await stageByHook(ctx, a, ATTACK, 100, 'the Mournhold trip and the guard who names the sewers');
    const b0 = await snapshotOf(b, WATCH);
    await walkUpToHideout(ctx, a, STAND.a);
    await walkUpToHideout(ctx, b, STAND.b);
    await reaches(a, HUNT, 1, 'walking up to the hideout (dbHideoutScript)', LONG);
    f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', 'A found the hideout'));
    await stageByHook(ctx, b, ATTACK, 100, 'B takes the same trip');
    await walkUpToHideout(ctx, b, STAND.b);
    if (!(await stageWithin(b, HUNT, 1, LONG))) f.add(`B walked up to the hideout with TR_DBAttack 100 and its journal reads TR_DBHunt ${await stageNow(b, HUNT)}: A's pass spent the activator's doOnce for B`);

    // --- 2. the shared hostiles of the North Building: A alone (B waits outside until the deathbed, step 3).
    await jump(ctx, a, HIDEOUT.rec, NORTH, { x: DANDRAS.at.x + 300, y: DANDRAS.at.y - 900, z: DANDRAS.at.z + 20 }, 'the sewer walk to Moril Manor');
    await a.waitFor(standingExpr(DANDRAS.rec), 120_000, `${a.name} does not see Dandras Vules standing`);
    const killedA = await killAssassins(ctx, a);
    ctx.log(`  ${a.name} killed ${killedA} db_assassins`);
    noDeath(ctx, a.name, 'killing the assassins');

    // --- 3. A's deathbed scene, B BESIDE A (the OT3-715 proof: a bystander's copy of dandrasScript
    // sees Dandras beaten, and its ForceGreeting would open the greeting whose result writes
    // TR_DBHunt 100 on B). B, toughened, comes in only now that the assassins are down.
    noDeath(ctx, b.name, 'before the deathbed scene');
    await jump(ctx, b, HIDEOUT.rec, NORTH, { x: DANDRAS.at.x + 300, y: DANDRAS.at.y + 150, z: DANDRAS.at.z + 20 }, 'B comes in to stand beside A at the deathbed');
    await snapTo(ctx, b, { x: DANDRAS.at.x + 260, y: DANDRAS.at.y + 180, z: DANDRAS.at.z }, { cell: NORTH, within: 500, what: 'beside A and Dandras' });
    await refill(b);
    noDeath(ctx, a.name, 'before the deathbed scene');
    const bMid = await snapshotOf(b, WATCH);
    await deathbed(ctx, a);
    await ctx.sleep(8_000);
    if (await inDialogue(b)) { f.add("Dandras' forced greeting opened on B's screen too (B's copy ran dandrasScript)"); await goodbye(b).catch(() => {}); }
    f.add(sameAs(bMid, await snapshotOf(b, WATCH), 'B', "A brought Dandras to his deathbed"));
    if (Number(await stageNow(b, HUNT) ?? 0) >= 100) f.add(`B's ${HUNT} reads ${await stageNow(b, HUNT)} after A's deathbed scene: the bystander's greeting ran`);
    noDeath(ctx, b.name, 'at the deathbed scene');
    // B leaves again until its own turn (the room's hostiles and the shared reset, step 5).
    await jump(ctx, b, 'in_om_mezzanine', START, { x: HIDEOUT.at.x + STAND.b, y: HIDEOUT.at.y - 200, z: HIDEOUT.at.z + 20 }, 'B walks back out to the Manor District');

    // --- 4. A's contract.
    await lootContract(ctx, a);
    ctx.log('A: TR_DBHunt 1 -> 100 -> 110 by the hideout, the deathbed greeting and the contract');
    // OT3-868 (80f43aa0): A walks back out too. The North Building also holds a rat_diseased that
    // killAssassins never strikes; it bit A from the assassin fight on (113 hits, ~4 each), and
    // keepFull covers only the deathbed. Left standing there through B's 2 game hour wait (~5 min
    // real), A died at 17:30:07, just before the relog. The Manor District is where B waited
    // unharmed.
    noDeath(ctx, a.name, 'looting the contract');
    await jump(ctx, a, 'in_om_mezzanine', START, { x: HIDEOUT.at.x + STAND.a, y: HIDEOUT.at.y - 200, z: HIDEOUT.at.z + 20 }, 'A walks back out to the Manor District');
    await refill(a);

    const deathAtH = await gameHours(a);
    noDeath(ctx, a.name, 'before the end of its beat');

    // --- 5. B plays the same beat, once the shared deaths have reset (2 game hours after A's).
    const due = deathAtH + RESET_HOURS + 0.25;
    for (const until = Date.now() + 10 * 60_000; Date.now() < until;) {
      const now = await gameHours(b);
      if (Number.isFinite(now) && now >= due) break;
      await ctx.sleep(5_000);
    }
    ctx.log(`  ${b.name}: game hour ${await gameHours(b)} (Dandras died at ${deathAtH}; the shared deaths reset after ${RESET_HOURS} h)`);
    noDeath(ctx, b.name, "before B's own turn");
    await jump(ctx, b, HIDEOUT.rec, NORTH, { x: DANDRAS.at.x + 450, y: DANDRAS.at.y - 900, z: DANDRAS.at.z + 20 }, 'B takes the sewer walk to Moril Manor');
    await killAssassins(ctx, b);
    const standsForB = await b.waitFor(standingExpr(DANDRAS.rec), 20_000, 'x').then(() => true, () => false);
    if (standsForB) await deathbed(ctx, b);
    else f.add(`Dandras is not standing for B after A's deathbed scene (${await b.eval(`JSON.stringify(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(DANDRAS.rec)}]||null)`)}): A's kill left B no way to TR_DBHunt 100`);
    await lootContract(ctx, b).catch((e) => f.add(`B's own contract: ${e.message}`));

    noDeath(ctx, a.name, 'before the relog');
    noDeath(ctx, b.name, 'before the relog');
  } finally {
    await Promise.all(keepAlive.map((stop) => stop()));
  }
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
