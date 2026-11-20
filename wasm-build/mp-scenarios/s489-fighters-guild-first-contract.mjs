// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s489: TWO PLAYERS JOIN THE FIGHTERS GUILD BY REAL DIALOGUE AND EACH RUNS EYDIS FIRE-EYE'S RAT
// HUNT (FG_RatHunt, "Fighters Guild: Exterminator") on their own, killing Drarayne Thelas's three
// cave rats with real swings. Phase 1 audit gap 9: s436 was the only faction proof driven by the
// faction:/quest: hooks and it never killed the rats; this one plays the join, the contract, the
// kills and both reports through the dialogue window. Skeleton: _contract.mjs (join at once,
// take, A finishes, B untouched, the stored record, a relog, B finishes).
// The ids, read from Morrowind.esm (DIAL/INFO, CELL refs) and the scanner tables (phase-stages,
// story-kills):
//   join (Balmora, Guild of Fighters): Eydis Fire-Eye, "join the fighters guild": the menu INFO
//         2739375643256517662 (RankRequirement 3, not a member) offers "Sign me up" 1 /
//         "Read Charter" 2; choice 1 = INFO 292531804432634565 PCRaiseRank (joins a non-member).
//         Below the requirement: INFO 87143819197936888, no menu (the faction: fallback, WARN).
//   take: "orders" (PC faction Fighters Guild) = INFO 31266152841557531935 ("...an infestation of
//         cave rats": teaches "cave rat"); "cave rat" (journal < 10) = INFO 234178531192911823
//         Journal FG_RatHunt 10.
//   work: placed in Balmora, Drarayne Thelas' House at its door's landing (mwscript: PositionCell;
//         the walk across Balmora is not played). Drarayne "cave rat" (journal = 10) = INFO
//         19239116422101919048 Journal 50 + key_drarayne_thelas. The three rat_cave_fgrh refs:
//         c:477475 in the house (755,3,27), c:477476 / c:477477 in Balmora, Drarayne Thelas'
//         Storage (123,-170,73 / 245,-119,73), killed with REAL swings (_realfight.mjs: pointer
//         lock, W held, the mouse button held), counted on the kill tally (s198). The storage's
//         door outside (lock 45, key_drarayne_thelas) is not walked: PositionCell to its landing
//         (SEAM, logged). Back to Drarayne: "cave rat" (journal >= 30, rat_cave_fgrh dead >= 3) =
//         INFO 1373217258705328919 (or its twin 5260646322063696): Journal 100, ModPCFacRep 5
//         "Fighters Guild", Player->AddItem Gold_001 100. Placed back in the guild hall.
//   hand: Eydis "cave rat" (journal = 100) = INFO 298932640111666 Journal FG_RatHunt 105 (finished).
// PER CHARACTER, on top of the skeleton: the 100 gold is A's alone (hand.gets, checked on B), and
// the guild standing: right after Drarayne pays A, A's reputation is up 5 at the same rank and
// B's rank|reputation is exactly what it was, on the engine mirror and in the server's record.
// After B's own run both stand at the same rank and reputation.
// B finishes after A. rat_cave_fgrh is a quest's kill target (story-kills.json, fg_rathunt 100),
// so A's kills are A's own `dead` and the shared bodies stand again for B after 2 game hours
// (worldstate.ts UNIQUE_RESET_HOURS, as s486's nest crabs): B waits for that before going in.
// When the probe (first row by record) shows only a corpse while a rat still lives, or the real
// swings run out of budget, the kill falls back to hitn: blows, LOGGED as a SEAM.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the rank requirements (else faction: hook, WARN);
// "orders" is offered or teachable and Eydis's line teaches "cave rat" (else topic:, logged);
// the managed peer holds both of Drarayne's interiors once a player is placed there; three
// cave rats die to an iron longsword at Long Blade 100 within the budget; the engine's Dead
// count for rat_cave_fgrh reads 3 on the killer's client; the 2 h reset revives all three.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, snapto:, equip:, setskill:,
// stance:, hitn:, sethpbase:). Unrun at commit time.
import assert from 'node:assert/strict';
import { hitUntil, rowOf, scriptClassesEnv } from './_phase.mjs';
import { STEP, docByGlobal, factionOf, pick, toughen } from './_journey.mjs';
import { settledTallyOf, tallyAtLeastExpr } from './_dayone.mjs';
import { stageExpr } from './_dialogue.mjs';
import { armMelee, focus, swingUntil } from './_realfight.mjs';
import { MARK, converse, run as contract, scriptMove, seam } from './_contract.mjs';

export const managedPeer = true;
// The rats are a story kill only when the server reads the real tables (OT3-634, as s486).
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

const FACTION = 'fighters guild', QUEST = 'fg_rathunt';
const EYDIS = 'eydis fire-eye', DRARAYNE = 'drarayne thelas', RAT = 'rat_cave_fgrh';
const MARKS = [89, 90];
const HOUSE = { line: 'Player->PositionCell 57 -221 128 0 "Balmora, Drarayne Thelas\' House"', re: /^balmora, drarayne thelas. house$/i, what: "placed in Drarayne Thelas' house" };
const STORAGE = { line: 'Player->PositionCell 110 -30 152 0 "Balmora, Drarayne Thelas\' Storage"', re: /^balmora, drarayne thelas. storage$/i, what: "placed in Drarayne Thelas' storage (SEAM: the locked outside door is not walked)" };
const HALL = { line: 'Player->PositionCell 255 242 215 0 "Balmora, Guild of Fighters"', re: /^balmora, guild of fighters$/i, what: 'placed back in the Guild of Fighters' };
// Where each rat was placed (Morrowind.esm): a fallback aim while the probe's one row for the
// record is a corpse and another rat still lives.
const HOUSE_RATS = [{ x: 755, y: 3, z: 27 }];
const STORAGE_RATS = [{ x: 123, y: -170, z: 73 }, { x: 245, y: -119, z: 73 }];

const RESET_HOURS = 2;
const gameHours = async (c) => { try { return Number(JSON.parse(await c.eval('window.omw.state.gameTime||"{}"')).abs); } catch { return NaN; } };
let ratsClearedAtH = NaN;

/** The engine's "<rank>|<reputation>|<expelled>" for the guild, as numbers. */
async function standingOf(c) {
  const f = await factionOf(c, FACTION);
  const [rank, rep] = String(f ?? '').split('|').map(Number);
  return { rank, rep };
}
const storedStanding = async (ctx, mark) => {
  const d = await docByGlobal(ctx, MARK, mark);
  const f = pick(d?.factions ?? {}, FACTION);
  return { stage: pick(d?.journal ?? {}, QUEST), rank: f?.rank, rep: f?.reputation ?? 0 };
};

/** Kill rat number `n` (1-based, over the whole hunt) for real; hitn: only when that fails. */
async function killRat(ctx, c, n, spawns, side) {
  if (await settledTallyOf(c, RAT) >= n) { ctx.log(`${c.name}: cave rat ${n} already counted`); return; }
  const done = async () => !!(await c.eval(tallyAtLeastExpr(RAT, n)));
  let aimed = false;
  const target = async () => {
    const r = await rowOf(c, RAT);
    if (r && r.dead !== true) return r;
    if (!aimed) { aimed = true; ctx.log(`  (${c.name}: the probe's ${RAT} row is ${r ? 'a corpse' : 'absent'}; aiming at the next rat's placement until it shows)`); }
    // The placement farthest from the corpse the probe shows (the other rat's), else the first.
    return r ? spawns.reduce((best, p) => (Math.hypot(p.x - r.x, p.y - r.y) > Math.hypot(best.x - r.x, best.y - r.y) ? p : best)) : spawns[0];
  };
  await focus(c);
  const fight = await swingUntil(ctx, c, target, done, { budgetMs: 150_000, side });
  ctx.log(`${c.name}: cave rat ${n}: ${fight.swings} real swing(s), ${fight.snaps} snap(s), done=${fight.done}${fight.died ? ', the swinger DIED' : ''}`);
  assert.ok(!fight.died, `${c.name} died to the cave rats (toughened first)`);
  if (!(await done())) {
    seam(ctx, c, `cave rat ${n} did not fall to real swings: finishing it with hitn: blows`);
    let k = await hitUntil(ctx, c, RAT, tallyAtLeastExpr(RAT, n), { dmg: 40, budgetMs: 90_000 });
    for (let i = 0; i < 3 && k >= 0 && await settledTallyOf(c, RAT) < n; i++) k = await hitUntil(ctx, c, RAT, tallyAtLeastExpr(RAT, n), { dmg: 40, budgetMs: 45_000 });
    assert.ok(k >= 0, `${c.name}: cave rat ${n} never counted on ${c.name}'s kill tally (killCountOf "${await c.eval('String(window.omw.state.killCountOf||"")')}"; probe ${JSON.stringify(await rowOf(c, RAT))}: a corpse only = still the other player's kill, see s486/OT3-511)`);
  }
  ctx.log(`${c.name}: settled tally after cave rat ${n}: ${await settledTallyOf(c, RAT)}`);
}

async function hunt(ctx, c, h) {
  const side = h?.who === 'b' ? Math.PI : 0;
  if (h?.who === 'b' && Number.isFinite(ratsClearedAtH)) {
    const due = ratsClearedAtH + RESET_HOURS + 0.25;
    for (const until = Date.now() + 10 * 60_000; Date.now() < until;) {
      const now = await gameHours(c);
      if (Number.isFinite(now) && now >= due) break;
      await ctx.sleep(5_000);
    }
    ctx.log(`  ${c.name}: game hour ${await gameHours(c)} (A cleared the rats at ${ratsClearedAtH}; the shared bodies reset after ${RESET_HOURS} h)`);
  }
  const other = h?.other;
  const mine0 = await standingOf(c), theirs0 = other ? await standingOf(other) : null;
  ctx.log(`${c.name}: standing before the hunt ${JSON.stringify(mine0)}${other ? `, ${other.name}'s ${JSON.stringify(theirs0)}` : ''}`);

  await toughen(ctx, c, 2);
  await scriptMove(ctx, c, EYDIS, HOUSE.line, HOUSE.re, HOUSE.what);
  await converse(ctx, c, DRARAYNE, [{ topic: 'cave rat', expectInfo: '19239116422101919048' }], { side });
  await c.waitFor(stageExpr(QUEST, 50), STEP, `${c.name}: ${QUEST} 50 (Drarayne's key and the rats' whereabouts)`);

  await armMelee(c);
  await killRat(ctx, c, 1, HOUSE_RATS, side);
  await scriptMove(ctx, c, DRARAYNE, STORAGE.line, STORAGE.re, STORAGE.what);
  await killRat(ctx, c, 2, STORAGE_RATS, side);
  await killRat(ctx, c, 3, STORAGE_RATS, side);
  assert.equal(await settledTallyOf(c, RAT), 3, `${c.name}: the settled rat tally is not exactly 3`);
  await c.cmd('stance:none').catch(() => {});
  if (h?.who === 'a') ratsClearedAtH = await gameHours(c);

  await scriptMove(ctx, c, RAT, HOUSE.line, HOUSE.re, "back in Drarayne Thelas' house");
  await converse(ctx, c, DRARAYNE, [{ topic: 'cave rat' }], { side });
  await c.waitFor(stageExpr(QUEST, 100), STEP, `${c.name}: ${QUEST} 100 (Drarayne paid for the rats)`);

  // The guild standing is this character's: +5 reputation at the same rank; the other's untouched.
  for (const until = Date.now() + STEP; Date.now() < until && (await standingOf(c)).rep !== mine0.rep + 5;) await ctx.sleep(500);
  const mine1 = await standingOf(c);
  assert.deepEqual(mine1, { rank: mine0.rank, rep: mine0.rep + 5 }, `${c.name}: Drarayne's ModPCFacRep 5 did not land as +5 reputation at the same rank`);
  if (other) {
    await ctx.sleep(4_000);
    assert.deepEqual(await standingOf(other), theirs0, `${c.name}'s reward moved ${other.name}'s ${FACTION} standing`);
  }
  if (h?.who === 'a') {
    let sa = null, sb = null;
    for (const until = Date.now() + STEP; Date.now() < until;) {
      [sa, sb] = [await storedStanding(ctx, MARKS[0]), await storedStanding(ctx, MARKS[1])];
      if (sa.rep === mine1.rep && sa.stage === 100) break;
      await ctx.sleep(1_000);
    }
    ctx.log(`stored mid-contract: A ${JSON.stringify(sa)}, B ${JSON.stringify(sb)}`);
    assert.deepEqual({ rank: sa.rank, rep: sa.rep, stage: sa.stage }, { rank: sb.rank, rep: sb.rep + 5, stage: 100 }, "the server's record: A is not 5 reputation ahead of B at the same rank with fg_rathunt 100");
    assert.equal(sb.stage, 10, "the server's record of B moved with A's contract");
  }
  await scriptMove(ctx, c, DRARAYNE, HALL.line, HALL.re, HALL.what);
}

export default async (ctx) => {
  let finished = 0;
  await contract(ctx, {
    tag: 'fg', cell: 'Balmora, Guild of Fighters', mark: MARKS, faction: FACTION,
    join: { npc: EYDIS, steps: [{ topic: 'join the fighters guild' }, { choice: 1 }] },
    take: { npc: EYDIS, steps: [{ topic: 'orders' }, { topic: 'cave rat', expectInfo: '234178531192911823' }], quest: QUEST, stage: 10 },
    work: async (ctx, c, h) => { await hunt(ctx, c, h); finished++; },
    hand: { npc: EYDIS, steps: [{ topic: 'cave rat', expectInfo: '298932640111666' }], stage: 105, gets: [['gold_001', 100]] },
  });
  if (finished < 2) return; // skipped (no retail data / no peer) or failed earlier
  const [sa, sb] = [await storedStanding(ctx, MARKS[0]), await storedStanding(ctx, MARKS[1])];
  ctx.log(`stored at the end: A ${JSON.stringify(sa)}, B ${JSON.stringify(sb)}`);
  assert.deepEqual(sb, sa, "after both hunts the server's records of A and B do not stand at the same stage, rank and reputation");
  assert.equal(sa.stage, 105, 'the finished contract is not stored at 105');
  ctx.log('PASS (s489): the Fighters Guild joined, the rat hunt taken, three rats killed and reported by real dialogue, per character');
};
