// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s426: A DEPLOY (TERM) AND A CRASH (KILL) UNDER TWO PARTIED PLAYERS: NOTHING IS LOST, NOTHING
// IS DOUBLED. Ticket OT3-433 (b); audit player-journey-and-test-coverage.md, missing scenario
// #14; durability audit OT3-390 (the intent journal 947def23, trade in one transaction).
// s178 restarts the server under ONE player on the demo data and checks position and health.
// This is the case an operator's restart really hits: two players in a party who have just
// traded and just used a chest.
//
// What it proves:
//   1. A and B party up. A stores an item in A's own chest. A and B trade (a real TradeRequest /
//      Offer / double Confirm, core/trade.ts): A's dagger for B's longsword.
//   2. DEPLOY: the server gets SIGTERM right after the trade and comes back on the same data.
//      Both clients rejoin by themselves with no fatal modal. The party is still the same two
//      with the same leader (the server sends it again from its store), and A's chest, opened
//      again, still holds the item (the server's copy of A's view).
//   3. A second trade swaps the two items BACK, A puts a second item in the chest, and the
//      server is SIGKILLed at once: no drain, no flush. Both clients rejoin by themselves.
//   4. Both players then log out and in with FRESH browsers, so every pack is what the server
//      stored. Asserted:
//        - conservation: across A and B there is exactly one dagger and one longsword;
//        - atomicity: the second trade landed for both or for neither (never one side);
//        - the chest and A's pack together hold exactly one of each item put in;
//        - the first trade and the first put, made before the clean restart, are not undone
//          further back than the second trade's own reversal explains;
//        - the party is still the two of them.
//      Whether the trade made just before the KILL survived is LOGGED, not asserted: the ticket
//      asks for consistency, and a synchronous sqlite write is expected to make it survive.
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - 'iron dagger', 'iron longsword', 'iron_cuirass' and 'ingred_moon_sugar_01' are tradeable
//     (not bound) and give: lands them (ids used by s134, _realfight, s161, s209).
//   - the test chest's net id is the same after a restart and chest:open:<id> re-reads it (s175).
//     Asserted since OT3-611: after the deploy A's client holds the SAME chest under that id.
//   - a trade is not refused 'busy' for long after a rejoin (the helper asks again after the
//     10 s cooldown, four times).
//   - the first inventory declaration after a fresh login does not overwrite the stored pack
//     with the QA auto-chargen kit (s134/s153 rely on the same restore).
// SERVER CONFIG: the harness default (no sim peer needed: nothing here is simulated).
// RETAIL DATA (real item records) + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, partyUp, acctName } from './_phase.mjs';
import { STEP, LONG, countOf, countUntil, give, joinFresh, partyOf, partySizeExpr, rejoinedAfter, trade } from './_journey.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000; // four retail boots and two server restarts
const DAGGER = 'iron dagger', SWORD = 'iron longsword', STORED1 = 'iron_cuirass', STORED2 = 'ingred_moon_sugar_01';
const J = (key) => `JSON.parse(window.omw.state.${key}||'{}')`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  let a = await ctx.launchClient('dc-a', '', BOOT);
  let b = await ctx.launchClient('dc-b', '', BOOT);
  const nameA = acctName(ctx, 'dc-a'), nameB = acctName(ctx, 'dc-b');
  for (const c of [a, b]) await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: JournalSync consumed`);
  await partyUp(ctx, a, [[b, 'dc-b']]);
  const leader = (await partyOf(a)).leader;

  // The goods. Counts are taken as DELTAS from here: a fresh character may already carry some.
  const base = { a: {}, b: {} };
  for (const id of [DAGGER, SWORD, STORED1, STORED2]) { base.a[id] = await countOf(a, id); base.b[id] = await countOf(b, id); }
  await give(ctx, a, DAGGER); await give(ctx, a, STORED1); await give(ctx, a, STORED2);
  await give(ctx, b, SWORD);
  const have = async (c, k, id) => (await countOf(c, id)) - base[k][id];
  await ctx.sleep(4_000); // the inventory declarations (2 s diff) reach the server before the offers are checked

  // --- 1. A's chest and the first trade.
  const netsBefore = Object.keys(JSON.parse(await a.eval(`JSON.stringify(${J('netObjects')})`)));
  await a.cmd('chest:spawn');
  await a.waitFor(`Object.keys(${J('netObjects')}).length > ${netsBefore.length}`, STEP, "A's chest was never netted (chest:spawn -> ObjectSpawnRequest)");
  const chestNet = Object.keys(JSON.parse(await a.eval(`JSON.stringify(${J('netObjects')})`))).find((k) => !netsBefore.includes(k));
  const chestHolds = (id) => `(((${J('containerItems')})['n:${chestNet}']||{})[${JSON.stringify(id)}]||0)`;
  const openChest = async (c) => {
    await c.cmd(`chest:open:${chestNet}`);
    await c.waitFor(`('n:${chestNet}' in ${J('containerItems')})`, STEP, `${c.name}: the chest n:${chestNet} never answered an open (containerItems)`);
  };
  // OT3-611: what A's client holds under the chest's net id (the mirror gives the record). After a
  // reconnect it must be the SAME chest: a stand-in under that id leaves the real one unaddressable.
  const chestRecExpr = `((${J('netObjects')})[${JSON.stringify(chestNet)}] || '')`;
  const chestRec = String(await a.eval(chestRecExpr));
  // A put that never shows up says where it stopped: the hook's own word (chestPut), the last
  // outbound drop, the server's last answer, and what stands under the chest's net id.
  const putInto = async (id, what) => {
    await a.cmd(`chest:put:${id}`);
    await a.waitFor(`${chestHolds(id)} === 1`, STEP, what).catch(async (e) => {
      const seen = await a.eval(`JSON.stringify({ chestPut: window.omw.state.chestPut, lastDropOut: window.omw.state.lastDropOut, chestOp: window.omw.state.chestOp, underNet: ${chestRecExpr}, placedAs: ${JSON.stringify(chestRec)}, rejoinKept: window.omw.state.rejoinKept, containerItems: window.omw.state.containerItems })`).catch(() => '(unreadable)');
      throw new Error(`${e.message.split('\n')[0]}\n  state: ${seen}\n${e.message.split('\n').slice(1).join('\n')}`);
    });
  };
  await openChest(a);
  await putInto(STORED1, `A's chest never held the ${STORED1} A put in`);
  await trade(ctx, a, b, nameA, nameB, [{ id: DAGGER, n: 1 }], [{ id: SWORD, n: 1 }]);
  assert.equal(await countUntil(ctx, b, DAGGER, (n) => n - base.b[DAGGER] === 1), base.b[DAGGER] + 1, 'B did not receive the dagger of the first trade');
  assert.equal(await countUntil(ctx, a, SWORD, (n) => n - base.a[SWORD] === 1), base.a[SWORD] + 1, 'A did not receive the longsword of the first trade');
  ctx.log('ok: first trade done (A: longsword, B: dagger), the cuirass is in A\'s chest');

  // --- 2. the deploy: SIGTERM, drain, the same world back.
  let before = { a: Number(await a.eval('window.omw.state.reconnectTotal || 0')), b: Number(await b.eval('window.omw.state.reconnectTotal || 0')) };
  await ctx.serverRestart({ downMs: 4_000 });
  await rejoinedAfter(ctx, a, before.a, 'deploy (SIGTERM)');
  await rejoinedAfter(ctx, b, before.b, 'deploy (SIGTERM)');
  for (const c of [a, b]) await c.waitFor(partySizeExpr(2), LONG, `${c.name}: the party of two was not sent again after the deploy (the party store was lost)`);
  assert.equal((await partyOf(a)).leader, leader, 'the party leader changed across the deploy');
  await a.waitFor(`${chestRecExpr} === ${JSON.stringify(chestRec)}`, STEP, `after the deploy A's own chest n:${chestNet} is not the chest A placed (${chestRec}) any more: a stand-in holds its net id and the real chest has none (OT3-611, the rejoin's re-adoption)`);
  await openChest(a);
  await a.waitFor(`${chestHolds(STORED1)} === 1`, STEP, `after the deploy A's chest no longer holds the ${STORED1} (the server's copy of A's view was not flushed)`);
  ctx.log('ok: after the deploy both rejoined, the party and the chest are intact');

  // --- 3. the second trade swaps back, a second put, then the crash.
  await ctx.sleep(4_000); // the rejoin's inventory declaration is on the server's record
  await trade(ctx, a, b, nameA, nameB, [{ id: SWORD, n: 1 }], [{ id: DAGGER, n: 1 }]);
  // The container watch armed by an open lives 15 s: arm it again for this put. openChest returns
  // at once here (containerItems has held the chest since the rejoin's cell state), so the put
  // follows the open within frames: the chest:put hook waits for that open's watch (OT3-611).
  await openChest(a);
  await putInto(STORED2, `A's chest never held the ${STORED2} of the second put`);
  before = { a: Number(await a.eval('window.omw.state.reconnectTotal || 0')), b: Number(await b.eval('window.omw.state.reconnectTotal || 0')) };
  await ctx.serverRestart({ crash: true, downMs: 3_000 });
  await rejoinedAfter(ctx, a, before.a, 'crash (SIGKILL)');
  await rejoinedAfter(ctx, b, before.b, 'crash (SIGKILL)');
  ctx.log('ok: both rejoined by themselves after the crash');

  // --- 4. fresh logins: every pack is the server's record.
  a.close(); b.close();
  await ctx.sleep(3_000);
  a = await joinFresh(ctx, 'dc-a', BOOT);
  b = await joinFresh(ctx, 'dc-b', BOOT);
  const got = {
    aDagger: await have(a, 'a', DAGGER), aSword: await have(a, 'a', SWORD), bDagger: await have(b, 'b', DAGGER), bSword: await have(b, 'b', SWORD),
    aStored1: await have(a, 'a', STORED1), aStored2: await have(a, 'a', STORED2),
  };
  await openChest(a);
  await ctx.sleep(2_000);
  got.chest1 = Number(await a.eval(chestHolds(STORED1)));
  got.chest2 = Number(await a.eval(chestHolds(STORED2)));
  ctx.log(`after the crash and a fresh login (deltas from the start): ${JSON.stringify(got)}`);
  assert.equal(got.aDagger + got.bDagger, 1, `the dagger was ${got.aDagger + got.bDagger === 0 ? 'lost' : 'doubled'} across the crash (A ${got.aDagger}, B ${got.bDagger})`);
  assert.equal(got.aSword + got.bSword, 1, `the longsword was ${got.aSword + got.bSword === 0 ? 'lost' : 'doubled'} across the crash (A ${got.aSword}, B ${got.bSword})`);
  assert.equal(got.aDagger === 1, got.bSword === 1, `the trade before the crash landed for one side only (A dagger ${got.aDagger}, B longsword ${got.bSword}): the swap is not atomic`);
  assert.equal(got.aStored1 + got.chest1, 1, `the ${STORED1} stored before the deploy is ${got.aStored1 + got.chest1 === 0 ? 'gone' : 'doubled'} (pack ${got.aStored1}, chest ${got.chest1})`);
  assert.equal(got.chest1, 1, `the ${STORED1} put in the chest before the clean deploy is not in the chest any more`);
  assert.equal(got.aStored2 + got.chest2, 1, `the ${STORED2} put in the chest just before the crash is ${got.aStored2 + got.chest2 === 0 ? 'gone from both pack and chest' : 'in both pack and chest'} (pack ${got.aStored2}, chest ${got.chest2})`);
  ctx.log(got.aDagger === 1 ? 'note: the trade made just before the SIGKILL survived it' : 'note: the trade made just before the SIGKILL was rolled back for BOTH players (consistent, but the players lost a confirmed trade)');
  ctx.log(got.chest2 === 1 ? 'note: the put made just before the SIGKILL survived it' : 'note: the put made just before the SIGKILL was rolled back (the item is in the pack)');
  for (const c of [a, b]) await c.waitFor(partySizeExpr(2), LONG, `${c.name}: no party of two after the crash and a fresh login`);
  assert.equal((await partyOf(a)).leader, leader, 'the party leader changed across the crash');
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: a deploy and a crash under two partied players lost nothing and doubled nothing');
}
