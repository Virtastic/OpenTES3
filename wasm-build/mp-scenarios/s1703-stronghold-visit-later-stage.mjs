// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1703: A FRIEND VISITS A STRONGHOLD BUILT FURTHER THAN THEIR OWN (OT3-1063 findings 330 and 397,
// OT3-198 guest view, OT3-350 stages per character).
//
// A (Redoran, HR_Stronghold 70, Stronghold 3) has built Indarys Manor further than B (HR_Stronghold
// 55, Stronghold 1). C has no stronghold at all. All three are in A's party.
// B HAS the quest, so B is not a guest (strongholds.ts owns()); C is (a party member without the
// quest while its owner is online). Asserted, through the real drop and take pipeline:
//   1. Inside "Indarys Manor": A drops a trophy. B's take is refused not_yours (finding 330), C's
//      is refused guest (OT3-198); the trophy stays.
//   2. B drops an iron dagger and picks it back up (finding 330's dropper rule).
//   3. C drops an iron dagger and picks it back up (finding 397: before dd9b8919d the guest refusal
//      ran first and C's own drop was stranded).
//   4. A picks the trophy back up.
//   5. A and B step out to the site (-5,9): A sees ex_r_pcfort_01 and ex_r_pcfort_03 standing, B
//      sees ex_r_pcfort_01 only, and it holds for 20 s with both there (each their own stage).
// THE SEAMS: quest:/gvar: set the stages (s635's hook), faction: makes all three Redoran BEFORE they
// enter: Banden Indarys (Fight 90, level 19) holds the manor against everybody who is not
// (bandenIndarysScript, s1185). They begin in Arrille's; the way in and out is a PositionCell.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the landing inside the manor's street door is open floor.
// Strong2 (Stronghold > 2) stands ex_r_pcfort_03 up (Redoran's _02 is Strong3, > 4; Hlaalu's _02 is Strong2, s635).
// RETAIL DATA + managed peer + TEST_HOOKS + the scanner's tables. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, STEP, partyUp, scriptClassesEnv, tablesNote } from './_phase.mjs';
import { scriptMove, seamRank } from './_contract.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;

const MANOR = 'Indarys Manor';
const BOOT = { retail: true, joinTimeoutMs: 420_000, startCell: "Seyda Neen, Arrille's Tradehouse" };
const INSIDE = { x: 124, y: 7, z: -940 }; // where the manor's own street door lands (refs: -5,9)
const DOOR = 'in_r_s_door_01';
const SITE = { cell: '-5,9', line: 'Player->PositionCell -34765 78685 1950 0 ""' };
const W1 = 'ex_r_pcfort_01', W2 = 'ex_r_pcfort_03';
const TROPHY = 'iron dagger', NAME = 'Iron Dagger';
const nets = 'JSON.parse(window.omw.state.netObjects||"{}")';

async function countOf(c, name) {
  await c.eval("if (window.omw.state) window.omw.state.countName = null; 'cleared';");
  await c.cmd(`countname:${name}`);
  await c.waitFor("typeof window.omw.state.countName === 'string'", 10_000, `${c.name} reported its count`);
  return Number(await c.eval('window.omw.state.countName'));
}
async function settled(c) {
  await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `${c.name}: the server acknowledged`);
}
async function netIds(c) { return Object.keys(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'))); }
/** `c` drops one TROPHY; the net id every watcher in `seen` gets for it. */
async function dropOne(ctx, c, seen) {
  const before = new Set(await netIds(seen));
  await c.cmd(`equip:${TROPHY}:16`);
  await c.waitFor(`(window.omw.state.equippedIds||'').split(',').indexOf(${JSON.stringify(TROPHY)}) !== -1`, STEP, `${c.name} holds the dagger`);
  await settled(c);
  await c.cmd(`drop:${TROPHY}`);
  await seen.waitFor(`Object.keys(${nets}).some(function(k){return !${JSON.stringify([...before])}.includes(k);})`, STEP, `${seen.name} sees ${c.name}'s drop`);
  return (await netIds(seen)).find((k) => !before.has(k));
}
async function takeBack(ctx, c, id) {
  const had = await countOf(c, NAME);
  await c.cmd(`takenet:${id}`);
  await c.waitFor(`!(${JSON.stringify(id)} in ${nets})`, STEP, `${c.name} picked their own drop ${id} up (finding 330/397)`);
  await ctx.sleep(3_000);
  assert.equal(await countOf(c, NAME), had + 1, `${c.name}'s own drop did not come back to their pack`);
}
/** What the client tells a refused taker (strings.lua cl.take.*): the server logs no line for 'guest'. */
const SAID = { not_yours: 'left here by someone else', guest: 'You are a guest here: look' };
async function refused(ctx, c, id, reason) {
  const had = await countOf(c, NAME);
  await c.cmd(`takenet:${id}`);
  await c.waitFor(`String(window.omw.state.lastChatLine||"").includes(${JSON.stringify(SAID[reason])})`, 15_000, `${c.name}'s take was refused as ${reason}`);
  await ctx.sleep(3_000);
  assert.ok(await c.eval(`${JSON.stringify(id)} in ${nets}`), `${c.name} took the owner's trophy: their take was granted`);
  assert.equal(await countOf(c, NAME), had, `${c.name} holds the owner's trophy`);
}
async function standing(c, rec) {
  const before = c.logMatches(/mpTestRunScript/).length;
  await c.cmd(`mwscript:${rec}:GetDisabled`);
  const until = Date.now() + 15_000;
  for (;;) {
    const said = c.logMatches(/mpTestRunScript/).slice(before).find((l) => l.toLowerCase().includes(rec));
    if (said) return !/no ref of/.test(said);
    if (Date.now() > until) throw new Error(`${c.name}: the mwscript: read of ${rec} never answered`);
    await new Promise((r) => setTimeout(r, 300));
  }
}
async function settle(ctx, c, rec, want) {
  const until = Date.now() + 60_000;
  for (;;) {
    const got = await standing(c, rec);
    if (got === want) return;
    if (Date.now() > until) throw new Error(`${c.name}: ${rec} is ${got ? 'standing' : 'down'} after 60 s${tablesNote(ctx)}`);
    await ctx.sleep(2_000);
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const a = await ctx.launchClient('vis-a', '', BOOT);
  const b = await ctx.launchClient('vis-b', '', BOOT);
  const c = await ctx.launchClient('vis-c', '', BOOT);
  for (const x of [a, b, c]) await x.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${x.name} settled`);
  for (const x of [a, b, c]) await seamRank(ctx, x, 'redoran', 3, 'the join and the promotions are not played');
  for (const [x, q, s] of [[a, 70, 3], [b, 55, 1]]) {
    await x.cmd(`quest:hr_stronghold:${q}`);
    await x.cmd(`gvar:Stronghold:${s}`);
    await settled(x);
  }
  await ctx.sleep(2_000);
  for (const [x, dx] of [[a, 0], [b, 45], [c, -45]]) {
    await scriptMove(ctx, x, 'arrille', `Player->PositionCell ${INSIDE.x + dx} ${INSIDE.y} ${INSIDE.z} 0 "${MANOR}"`, new RegExp(`^${MANOR}$`, 'i'), `into ${MANOR}`);
  }
  await partyUp(ctx, a, [[b, 'vis-b'], [c, 'vis-c']]);

  // --- 1. A's trophy: not B's (not_yours), not C's (guest).
  const trophy = await dropOne(ctx, a, b);
  await c.waitFor(`${JSON.stringify(trophy)} in ${nets}`, STEP, 'the guest sees the owner\'s trophy');
  await refused(ctx, b, trophy, 'not_yours');
  await refused(ctx, c, trophy, 'guest');
  ctx.log('ok: the owner\'s display is look-only for a co-builder and a guest');

  // --- 2./3. each friend takes back their own drop.
  await takeBack(ctx, b, await dropOne(ctx, b, a));
  await takeBack(ctx, c, await dropOne(ctx, c, a));
  ctx.log('ok: a co-builder and a guest each pick their own drop back up (findings 330, 397)');

  // --- 4. the owner takes the trophy back.
  await takeBack(ctx, a, trophy);

  // --- 5. each sees their own stage at the site.
  for (const x of [a, b]) await scriptMove(ctx, x, DOOR, SITE.line, /^-5,9$/, 'out at the Bal Isra site');
  await settle(ctx, a, W1, true);
  await settle(ctx, a, W2, true);
  await settle(ctx, b, W1, true);
  await settle(ctx, b, W2, false);
  for (let i = 0; i < 10; i++) {
    assert.equal(await standing(b, W2), false, `${W2} rose for B ${i * 2} s in: A's stage 3 reached B (Stronghold 1)${tablesNote(ctx)}`);
    assert.equal(await standing(a, W2), true, `${W2} fell for A ${i * 2} s in: B's stage took A's wall down`);
    await ctx.sleep(2_000);
  }
  const errs = a.luaErrors().concat(b.luaErrors(), c.luaErrors());
  assert.deepEqual(errs.slice(0, 5), [], 'no Lua error along the way');
  ctx.log('PASS: a friend at an earlier stage (and a guest) visit a later-stage stronghold: own stages, own drops, the owner\'s display look-only');
}
