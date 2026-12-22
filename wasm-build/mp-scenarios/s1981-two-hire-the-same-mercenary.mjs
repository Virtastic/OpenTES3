// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1981 (OT3-1063 findings 740, 742, 745 and 747): TWO STRANGERS HIRE CALVUS HORATIUS, EACH THEIR OWN.
// s1337 and s1338 recruit a townsperson no quest names (the shared claim). A mercenary is a quest's NPC, so each
// player walks with a copy of their own (phase/escort.ts), and what it carries and the contract it is under are
// filed on that player. All of this had host tests only.
//
// The play (retail Tribunal, the courtyard of the Royal Palace; the dialogue is clicked, not scripted):
//   1. A and then B, no party, pay him 250 gold each: two copies, each following its own player.
//   2. A hands him 3 potions. B's share shows none of them.
//   3. A goes into the Legion Depot with him and takes 1 back: the pack went through the door (740).
//   4. A leads him 340 u into the room and says "Wait here for me", which he only answers to under a contract; A logs
//      in again: he stands where he was told to wait and not at the door (745), and still knows the contract (742).
//      "Follow me, and watch my back", and out to the courtyard with him, 2 potions on him.
//   5. A joins B's party, and B, who has a Calvus of their own, leads through the same door. A's own has no place in B's
//      world: he goes with A, out of sight (747: he was left at the door). A walks out alone: he is there, with the 2 potions.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: ?start= takes the courtyard's name; A's copy, on nobody's screen in beat 5,
// still follows A's avatar through the door on the sim peer (AiFollow does not ask for the phase; only read).
// SEAMS: the 400 gold is a script's AddItem, and the share is moved by the share: hooks (the window cannot be clicked).
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time. s1981plan.test.ts holds the
// lines, the doors and the places to the retail data.
import assert from 'node:assert/strict';
import { partyUp, realTables, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { GOLD, STEP, countOf, countUntil, give, relogFresh, waitInCell } from './_journey.mjs';
import { aiProbeUntil } from './_companion.mjs';
import { converse, pair, runLine, skipped } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;

export const REC = 'calvus horatius', REF = 26068; // his placed ref in Tribunal.esm
export const COURT = 'Mournhold, Royal Palace: Courtyard', DEPOT = 'Mournhold, Royal Palace: Legion Depot';
/** Where the depot's doors put you in the courtyard, and the courtyard's in the depot: ground to stand on. */
export const AT = { courtDoor: { x: 880, y: -580, z: 3785 }, depotDoor: { x: -127, y: -233, z: -42 }, depotFar: { x: 128, y: 0, z: 0 } };
export const HIRE = { topic: 'available for hire', offer: '9697308142613316392', choice: 3, taken: '180439746220217800', price: 250 };
export const PLAN = { topic: 'change the plan', ask: '4462288581407428084', wait: { choice: 1, info: '65927892190922886' }, follow: { choice: 2, info: '823412209491413526' } };
const POTION = 'p_restore_health_s', GIVEN = 3;

const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
const follows = (s) => /Follow/.test(s) && /player=true/.test(s);
const idOf = async (c) => Number(await c.eval('window.omw.state.playerId||0'));
const snap = (c, p) => c.cmd(`snapto:${p.x},${p.y},${p.z + 8}`);

async function said(ctx, event, since, pred, ms, what) {
  for (const until = Date.now() + ms; ;) {
    const hit = srvEvents(ctx, event, 1e9).find((e) => Date.parse(e.ts) >= since && pred(e));
    if (hit) return hit;
    if (Date.now() > until) {
      const last = ['phase.escort', 'phase.escort_crossed', 'phase.escort_resumed', 'phase.escort_end', 'phase.escort_capped', 'phase.escort_refused']
        .flatMap((n) => srvEvents(ctx, n, 1e9)).sort((x, y) => Date.parse(x.ts) - Date.parse(y.ts)).slice(-8);
      throw new Error(`${what}: no ${event} in ${ms / 1000} s; the server's last lines about companions: ${JSON.stringify(last)}`);
    }
    await ctx.sleep(500);
  }
}

async function hires(ctx, c, side) {
  const since = Date.now();
  const had = await countOf(c, GOLD);
  await converse(ctx, c, REC, [{ topic: HIRE.topic, expectInfo: HIRE.offer }, { choice: HIRE.choice, expectInfo: HIRE.taken }], { side });
  const me = await idOf(c);
  const e = await said(ctx, 'phase.escort', since, (x) => x.player === me, STEP, `${c.name} hired ${REC}`);
  assert.equal(await countUntil(ctx, c, GOLD, (n) => n === had - HIRE.price), had - HIRE.price, `${c.name} paid ${HIRE.price} gold`);
  const f = await aiProbeUntil(ctx, c, REC, follows, 60_000);
  assert.ok(f.ok, `${REC} does not follow ${c.name} (followprobe: ${f.said})`);
  return e;
}

/** How many of the potion his row holds on this screen: the client's view of the row the server filed for this
 *  player (objects.lua, by the ref's own key); -1 = no row yet. */
async function holds(c) {
  const rows = JSON.parse(await c.eval('window.omw.state.containerItems||"{}"'));
  const row = Object.entries(rows).find(([k]) => new RegExp(`^c:${REF}:\\d+$`).test(k))?.[1];
  if (!row) return -1;
  return Array.isArray(row) ? row.filter((i) => String(i?.id).toLowerCase() === POTION).reduce((n, i) => n + Number(i.n ?? 0), 0)
    : Object.entries(row).reduce((n, [id, k]) => n + (id.toLowerCase() === POTION ? Number(k) : 0), 0);
}

/** Opens the share, waits until his row holds `want` of the potion, then does `act` and closes; the last count either way. */
async function shareHolds(ctx, c, want, { act = [] } = {}) {
  await c.eval('window.omw.state.barterGold = ""; 1');
  await c.cmd(`svc:open:Companion:${REC}`);
  await ctx.sleep(3_000); // the window's own answer, not the row of the last time
  assert.ok(!/^(bad-mode|no-npc)/.test(String(await c.eval('window.omw.state.barterGold||""'))), `${c.name}: no share window: ${REC} is not here`);
  let have = await holds(c);
  for (const until = Date.now() + STEP; have !== want && Date.now() < until;) { await ctx.sleep(1_000); have = await holds(c); }
  for (const cmd of act) { await c.cmd(cmd); await ctx.sleep(400); }
  await c.cmd('svc:close:Companion');
  await ctx.sleep(4_000); // the close files the moves, and the server answers with the row
  return have;
}

/** Through the door beside `from`, with him close enough to come along (800 u, and AiFollow wants a moment). */
async function through(ctx, c, from, to, { alone = false } = {}) {
  await snap(c, from);
  await ctx.sleep(alone ? 3_000 : 12_000);
  await c.cmd('door:enter');
  await waitInCell(c, to, STEP, `${c.name} went through the door into ${to}`);
  await ctx.sleep(4_000);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  let { a, b, boot } = await pair(ctx, 'cal', COURT);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(REC), 60_000, `${c.name} sees ${REC}`);
    await runLine(ctx, c, REC, `Player->AddItem ${GOLD} 400`);
    assert.ok(await countUntil(ctx, c, GOLD, (n) => n >= HIRE.price) >= HIRE.price, `${c.name} can pay him`);
  }

  // --- 1. each hires him.
  const ea = await hires(ctx, a, 0), eb = await hires(ctx, b, Math.PI);
  assert.equal(ea.refKey, eb.refKey, 'the same NPC');
  assert.notEqual(ea.phase, eb.phase, 'two copies of him');
  const still = await aiProbeUntil(ctx, a, REC, follows, 30_000);
  assert.ok(still.ok, `B's hiring took ${REC} from A (followprobe: ${still.said})`);
  const his = (e) => e.refKey === ea.refKey;

  // --- 2. what A gives is on A's.
  const had = await give(ctx, a, POTION, GIVEN);
  assert.equal(await shareHolds(ctx, a, 0, { act: Array(GIVEN).fill(`share:give:${POTION}`) }), 0, 'he starts without any');
  assert.equal(await countOf(a, POTION), had - GIVEN, 'the potions left the pack');
  assert.equal(await shareHolds(ctx, a, GIVEN), GIVEN, `A's own holds the ${GIVEN} potions`);
  assert.equal(await shareHolds(ctx, b, 0), 0, "B's own holds none of A's potions");

  // --- 3. through the door with them, one back.
  let since = Date.now();
  await through(ctx, a, AT.courtDoor, DEPOT);
  await said(ctx, 'phase.escort_crossed', since, (e) => his(e) && e.id === ea.id, STEP, `${REC} came indoors with A`);
  await a.waitFor(standingExpr(REC), 60_000, `${REC} stands beside A in the depot`);
  assert.equal(await shareHolds(ctx, a, GIVEN, { act: [`share:take:${POTION}`] }), GIVEN, 'indoors he still carries all of them (finding 740)');
  assert.equal(await countUntil(ctx, a, POTION, (n) => n === had - GIVEN + 1), had - GIVEN + 1, 'A took one back');
  await b.waitFor(standingExpr(REC), STEP, "B's own is still in the courtyard");

  // --- 4. "Wait here for me", and a relog.
  await snap(a, AT.depotFar);
  await ctx.sleep(12_000);
  since = Date.now();
  await converse(ctx, a, REC, [{ topic: PLAN.topic, expectInfo: PLAN.ask }, { choice: PLAN.wait.choice, expectInfo: PLAN.wait.info }]);
  await said(ctx, 'phase.escort_end', since, (e) => his(e) && e.id === ea.id && e.why === 'order_end', STEP, 'A told him to wait');
  const left = await rowOf(a, REC);
  ctx.log(`told to wait at (${Math.round(left.x)},${Math.round(left.y)}), ${Math.round(flat(left, AT.depotDoor))} u from the door he came in by`);
  assert.ok(flat(left, AT.depotDoor) > 150, `SCENARIO ASSUMPTION: he came further into the room than the door (${Math.round(flat(left, AT.depotDoor))} u)`);
  a = await relogFresh(ctx, a, 'cal-a', boot);
  await waitInCell(a, DEPOT, 120_000, 'A is back in the depot');
  await a.waitFor(standingExpr(REC), 120_000, `${REC} is there after the relog`);
  await ctx.sleep(4_000);
  const now = await rowOf(a, REC);
  assert.ok(flat(now, left) < flat(now, AT.depotDoor), `he stands at (${Math.round(now.x)},${Math.round(now.y)}), nearer the door than the place he was told to wait at (finding 745)`);
  since = Date.now();
  await converse(ctx, a, REC, [{ topic: PLAN.topic, expectInfo: PLAN.ask }, { choice: PLAN.follow.choice, expectInfo: PLAN.follow.info }]);
  const idA = await idOf(a);
  const again = await said(ctx, 'phase.escort', since, (e) => his(e) && e.player === idA, STEP, 'A told him to come along (the contract outlived the relog, finding 742)');
  await through(ctx, a, AT.depotDoor, COURT);
  await said(ctx, 'phase.escort_crossed', since, (e) => his(e) && e.id === again.id, STEP, 'he came out with A');
  assert.equal(await shareHolds(ctx, a, GIVEN - 1), GIVEN - 1, `he carries ${GIVEN - 1} after the relog and two doors`);

  // --- 5. in B's party: one Calvus per world, and A's goes with A.
  await partyUp(ctx, b, [[a, 'cal-a']]);
  await ctx.sleep(6_000);
  assert.equal((await rowOf(a, REC))?.n ?? 1, 1, 'A sees one of him beside the leader');
  since = Date.now();
  await through(ctx, b, AT.courtDoor, DEPOT);
  await through(ctx, a, AT.courtDoor, DEPOT);
  await said(ctx, 'phase.escort_end', since, (e) => his(e) && e.id === again.id && e.why === 'aside', 60_000, "A's own has no place in B's world (finding 747)");
  await a.waitFor(standingExpr(REC), 60_000, "A sees B's in the depot");
  since = Date.now();
  await through(ctx, a, AT.depotFar, COURT, { alone: true });
  const back = await said(ctx, 'phase.escort_resumed', since, his, 60_000, "A left alone: A's own is with them again");
  assert.equal(String(back.at).toLowerCase(), COURT.toLowerCase(), 'beside A, not at the door of the depot');
  await a.waitFor(standingExpr(REC), 60_000, `A sees ${REC} in the courtyard`);
  assert.equal(await shareHolds(ctx, a, GIVEN - 1, { act: Array(GIVEN - 1).fill(`share:take:${POTION}`) }), GIVEN - 1, 'with what he carried');
  assert.equal(await countUntil(ctx, a, POTION, (n) => n === had), had, 'every potion came back once: nothing doubled, nothing lost');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: two strangers hired ${REC}; A's kept its potions, its contract and its place through three doors, a relog and B's party`);
}
