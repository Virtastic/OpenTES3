// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1564: A PARTY FOLLOWER'S LOCKS ARE THEIR OWN (OT3-1063 finding 150, OT3-1619). While B follows
// a party anchor A (partyphase worldOf), B sees A's world, but the per-character ROWS of the cell
// body (doc.unlocked hand unlocks, doc.taken, container copies) must stay B's own, because every
// server check (open, take) reads B's. Before d79e4d080 the body carried A's rows: the chest A
// picked showed open on B's screen and gave B nothing (world.container_locked_for_viewer), and a
// lock B picked showed locked again on B's next entry.
//   0. A and B boot in Seyda Neen; A invites B, B follows A's world (phase.party_shift joined).
//   1. Both go to Arrille's Tradehouse beside chest_small_01_gold_10 (c:331519:0, lock 50, 10
//      Gold_001; SEAM: PositionCell, the walk is not played).
//   2. A picks it (SEAM: Unlock inside the activation's lock watch, as a pick lands within it) and
//      takes the gold: the server commits A's take.
//   3. B's engine still shows the chest locked (chest:locked): A's pick is A's. (The server serves
//      an ordinary chest's contents whatever its lock; only lock facts and phase-table locks refuse.)
//   4. B picks it (same seam): B's ContainerState arrives with all 10 gold (A's take is A's), and
//      B takes them.
//   5. B leaves through a load door and comes back (SEAM: PositionCell): the chest is still open
//      for B (a fresh open gets state) and empty in B's view; B kept the 10 gold.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the takes from Arrille's chest raise no fight (a small
// theft bounty is fine); the follow survives the PositionCell moves (both move together, and B's
// shift is checked again after step 1); B's activation of the chest on a locked engine sends no
// open, or one the server refuses (either way no state comes back).
// RETAIL DATA + managed peer + the scanner's tables + TEST_HOOKS (mwscript:, chest:*, chesttake:,
// count:, door:enter, social:). Needs an engine with the chest:pick hook (OT3-1619 rebake). Unrun at commit time
// (node --check only).
import assert from 'node:assert/strict';
import { RETAIL, SEYDA, STEP, FARGOTH, partyUp, seydaPair, srvEvents, waitSrv } from './_phase.mjs';
import { countOf } from './_journey.mjs';
import { scriptMove, seam } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;

export const CHEST = 'chest_small_01_gold_10';
export const GOLD = 'gold_001';
export const ARRILLE = "Seyda Neen, Arrille's Tradehouse";
// The chest stands at -261 -190 199 in Arrille's Tradehouse (Morrowind.esm c:331519:0).
const BY_CHEST = { x: -261 + 80, y: -190, z: 199 + 10 };
const ARRILLE_RE = /^seyda neen, arrille's tradehouse$/i;

const stateArrived = (key) => `Object.prototype.hasOwnProperty.call(JSON.parse(window.omw.state.containerItems||"{}"), ${JSON.stringify(key)})`;
const viewGold = (key, n) => `(function(){var v=JSON.parse(window.omw.state.containerItems||"{}")[${JSON.stringify(key)}]||{};var t=0;for(var k in v)if(k.toLowerCase()===${JSON.stringify(GOLD)})t+=Number(v[k]||0);return t===${Number(n)};})()`;
const forget = (c) => c.eval('window.omw.state.containerItems = "{}"; 1');

async function adopt(c) {
  await c.eval('window.omw.state.chestAdopted = ""; 1');
  await c.cmd(`chest:adopt:${CHEST}`);
  await c.waitFor('String(window.omw.state.chestAdopted||"") !== ""', STEP, `${c.name}: chest:adopt ran`);
  const key = String(await c.eval('window.omw.state.chestAdopted'));
  assert.notEqual(key, 'none', `${c.name}: no ${CHEST} in ${ARRILLE}`);
  return key;
}

/** The pick: the open arms the lock watch, the Unlock lands inside it (finding 148's path). */
async function pick(ctx, c, key) {
  // NOT mwscript:<chest>:Unlock: that runs as a dialogue result, so the server files it as the
  // runner's QUEST fact (world.script_effect unlock, causer A), which a follower viewing A's world
  // shares by design. The hotfix 11 proof (4c0a9004) failed step 3 on exactly that. chest:pick is
  // the engine-side unlock a lockpick makes: the lock watch sends a hand ObjectLock (doc.unlocked).
  seam(ctx, c, `${CHEST} picked: a silent unlock inside the activation's lock watch (a lockpick lands within it)`);
  await c.cmd('chest:open');
  await c.cmd('chest:pick');
  await ctx.sleep(5_000);
  await c.cmd('chest:open');
  await c.waitFor(stateArrived(key), STEP, `${c.name}: the chest's state never arrived after ${c.name}'s own pick (finding 150: still locked for them?)`);
  await ctx.sleep(1_500);
}

async function takeGold(ctx, c, key, n) {
  const before = await countOf(c, GOLD);
  await c.eval('window.omw.state.chestTakeAll = ""; 1');
  await c.cmd(`chesttake::${GOLD}*`);
  await c.waitFor('String(window.omw.state.chestTakeAll||"") !== ""', STEP, `${c.name}: the take ran`);
  assert.equal(String(await c.eval('window.omw.state.chestTakeAll')).toLowerCase(), `${GOLD}=${n}`, `${c.name}: the take did not move the chest's ${n} gold`);
  await c.waitFor(viewGold(key, 0), STEP, `${c.name}: the server never committed the take from ${c.name}'s view of the chest`);
  await ctx.sleep(2_000);
  assert.equal(await countOf(c, GOLD), before + n, `${c.name}: the ${n} gold did not stay in the pack (the take was undone)`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await seydaPair(ctx, ['fl-a', 'fl-b']);
  const nameB = `fl-b-${ctx.runId}`;
  const shiftsOfB = () => srvEvents(ctx, 'phase.party_shift').filter((e) => String(e.name).toLowerCase() === nameB.toLowerCase());

  // --- 0. B follows A.
  await partyUp(ctx, a, [[b, 'fl-b']]);
  await waitSrv(ctx, 'phase.party_shift', () => shiftsOfB().find((e) => e.reason === 'joined'), STEP, "B started following A's world");
  ctx.log("ok 0: B follows A's world");

  // --- 1. Both beside the chest.
  for (const c of [a, b]) {
    seam(ctx, c, `to ${ARRILLE} beside ${CHEST} by PositionCell (the walk is not played)`);
    await scriptMove(ctx, c, FARGOTH.id, `Player->PositionCell ${BY_CHEST.x} ${BY_CHEST.y} ${BY_CHEST.z} 90 "${ARRILLE}"`, ARRILLE_RE, `placed in ${ARRILLE}`);
  }
  await ctx.sleep(3_000);
  const viewing = JSON.parse(await b.eval("window.omw.state.phaseShift||'{}'"));
  assert.equal(viewing.viewing, 'party', `B no longer follows A after the move: ${JSON.stringify(viewing)}`);
  const key = await adopt(a);
  assert.equal(await adopt(b), key, 'A and B adopted different chests');
  ctx.log(`ok 1: both in ${ARRILLE}, B still following, chest ${key}`);

  // --- 2. A picks and takes.
  await pick(ctx, a, key);
  await a.waitFor(viewGold(key, 10), STEP, "A: the chest's 10 gold are not in A's view");
  await takeGold(ctx, a, key, 10);
  ctx.log('ok 2: A picked the chest and took its 10 gold');

  // --- 3. B, who has not picked it, still sees it locked on B's own engine.
  // Proof 16cdd7c5 (both tries): asserting "no ContainerState for B" judged a rule the server does
  // not have. lockRefused (phase/inventory.ts) refuses an open or a take only on a lock FACT or a
  // phase-table lock (contentLock = the scanner's 21 phase_locks refs); an ordinary content chest's
  // lock level is not known to the server, so its contents answer any open, and the chest:open /
  // chesttake hooks reach objects.onActivate and the store whatever the engine's lock. B got its
  // own view (all 10 gold, A's take is A's), which is right. What finding 150 broke is B's ENGINE
  // showing A's pick (the body carried A's doc.unlocked): B's chest must still read locked.
  const lockedOnB = async () => {
    await b.eval('window.omw.state.chestLocked = ""; 1');
    await b.cmd('chest:locked');
    await b.waitFor('String(window.omw.state.chestLocked||"") !== ""', STEP, 'B: chest:locked ran');
    return String(await b.eval('window.omw.state.chestLocked'));
  };
  const goldB0 = await countOf(b, GOLD);
  await ctx.sleep(3_000);
  assert.equal(await lockedOnB(), 'true', "GAME BUG (finding 150): B never picked the chest but B's engine shows it unlocked (A's pick reached B's cell body)");
  ctx.log("ok 3: A's pick left the chest locked on B's engine");

  // --- 4. B's own pick works, and A's take is A's.
  await pick(ctx, b, key);
  assert.equal(await lockedOnB(), 'false', "B's own pick did not open the chest on B's engine");
  await b.waitFor(viewGold(key, 10), STEP, "B: B's view of the chest does not hold its 10 gold (A's take leaked into B's rows)");
  await takeGold(ctx, b, key, 10);
  ctx.log("ok 4: B's own pick opened the chest; B took the 10 gold A's take had left in B's view");

  // --- 5. B leaves and comes back: B's pick stays.
  await b.eval('window.omw.state.doorEnter = ""; 1');
  await b.cmd('door:enter');
  await b.waitFor(`!${ARRILLE_RE}.test(String(window.omw.state.cell||""))`, 60_000, 'B: door:enter never left the tradehouse');
  await ctx.sleep(5_000);
  seam(ctx, b, `back to ${ARRILLE} beside the chest by PositionCell`);
  await scriptMove(ctx, b, FARGOTH.id, `Player->PositionCell ${BY_CHEST.x} ${BY_CHEST.y} ${BY_CHEST.z} 90 "${ARRILLE}"`, ARRILLE_RE, `back in ${ARRILLE}`);
  await ctx.sleep(3_000);
  assert.equal(await adopt(b), key, 'B adopted another chest after re-entering');
  await ctx.sleep(2_000);
  assert.equal(await lockedOnB(), 'false', "B: after re-entering, B's own picked chest is locked again (finding 150: the cell body carried A's rows)");
  await forget(b);
  await b.cmd('chest:open');
  await b.waitFor(stateArrived(key), STEP, "B: after re-entering, B's open of the chest got no state");
  await b.waitFor(viewGold(key, 0), STEP, "B: after re-entering, B's view of the chest is not empty (B's take came back)");
  assert.equal(await countOf(b, GOLD) >= goldB0 + 10, true, 'B lost the 10 gold after re-entering');
  ctx.log("ok 5: after re-entering, B's own pick stands and B's take stays taken");

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: following A, B's locks and takes are B's own: A's pick does not open the chest for B, B's own pick does and stays");
}
