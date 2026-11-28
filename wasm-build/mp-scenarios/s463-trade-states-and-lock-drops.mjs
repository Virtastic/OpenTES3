// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s463: A WORN ITEM TRADED BACK AND FORTH, AND A DROP OR A PUT OF IT BETWEEN THE LOCK AND THE
// ACCEPT. Ticket OT3-439 ("1,000 trades with item states and a random drop/put between lock and
// accept, real engines", economy #18). s461 ran the thousand trades with ids and counts only and
// named both halves as NOT COVERED. The server's rules (core/trade.ts, worldstate.ts):
//   - ITEM STATE MOVES WITH THE ITEM (economy fix 3): the given stack's wear leaves the giver's
//     itemStates and joins the receiver's; TradeApply carries it, so a trade is never a repair;
//   - AN OFFERED STACK CANNOT LEAVE THE PACK WHILE THE TRADE IS OPEN (economy fix 2, lockedFor): a
//     drop of it is refused (trade.locked_drop, ObjectSpawnRefused trade_locked: the client moves
//     the object back into the pack, objects.lua), a put of it into a container is refused
//     (trade.locked_put, the refused put comes back), and anything NOT on the table still drops.
// The trap both guard against is the chest/trade dupe: the item handed over AND left in the world
// (or a chest, or the giver's record), or the wear lost on the way.
//
// What it proves, on real engines with the sim peer's avatars (Seyda Neen), over OT3_LOCKDROP_ROUNDS
// (default 6) seeded rounds (OT3_LOCKDROP_SEED, default 463, so a failure replays):
//   - A holds one iron_cuirass worn to 100 (givecond:, s160/s428: the stack's first state is the
//     client's), each holds gold and three iron daggers, each has a test chest (chest:spawn).
//   - Each round the cuirass's holder G offers it and the other R offers 1 gold; both lock; then G
//     does the round's action: `drop` the cuirass, `put` it into G's chest, `other` (drop a
//     dagger, which is not on the table), or `none`. The first four rounds play each action once
//     (a seeded order); later rounds pick at random.
//       drop: the server logs trade.locked_drop for G; the cuirass is back in G's pack; R's
//             world never shows it (netObjects).
//       put:  trade.locked_put for G; the cuirass is back in G's pack; G's chest does not hold it.
//       other: the dagger drops (netted on G, placed on R): the lock is only for what is offered.
//   - Both accept: the swap goes through; R holds the cuirass at condition 100 on R's engine, also
//     6 s later (past the avatar's item-state report); G holds none; the gold moved by one.
//   - Every few rounds and at the end, both packs equal the ledger. At the end the server's stored
//     records agree: exactly one iron_cuirass in all of players.db, on the ledger's holder, with
//     itemStates condition 100; gold and daggers add up; no Lua errors; no duplicate/implausible
//     line; the number of locked_drop / locked_put lines equals the drops and puts played.
// NOT COVERED HERE: an enchantment charge or a soul (s466 covers both: givecharge: and a staff
// /restoreitem soul=); a stack partly offered and partly dropped (the drop: hook moves a whole stack).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - chest:open of the player's own test chest inside an open trade is not a "busy" window that
//     ends the trade (trade.ts checks busy only at the ask);
//   - the refused drop's object goes back by moveInto before R's engine is ever sent it;
//   - a trade is never refused for longer than trade()'s four asks (s461).
// FIRST RUN (sweep c2ab0bde, OT3-952): rounds 1-2 traded, round 3's asks to B were refused 'busy'
// for a minute: the Social panel B's first trade opened (the card) was never closed, so B sat in
// Interface claiming UiBusy. The page now closes the panel a trade opened when it ends, and
// trade() names the target's uiMode and the server's trade.refused branch on a busy refusal.
// RERUN AT 64a381c7 (OT3-953): round 4 ('other') lost its locked trade: B's dagger drop was the
// run's first commit through persist/atomic.ts (synchronous FULL, an fsync, on the event loop),
// the world's loop stood still ~14 s, both clients and the peer hit their 12 s liveness and
// reconnected, and the close ended the trade 'left' in silence (B's accept: no_trade). Now a
// dropped connection holds its side of the trade for the resume (trade.suspended / trade.resumed),
// every end is logged (trade.cancelled), and a stall names itself (server.loop_stalled,
// persist.slow_commit).
// FULL SWEEP OF 01d9ab99 (OT3-990): round 5's receiver got the cuirass at 2000 (full), not 100.
// Round 4's giver's avatar still carried a fresh copy of the cuirass it had just given away, its
// report wrote that bucket onto a doc that held no cuirass, and round 5's trade appended the worn
// entry behind it ([{2000}, {100}] for one cuirass; the client wrote the first). A report of a
// record the doc does not list is no longer merged, and a trade fits both sides' buckets to their
// packs first (server/test/trade-avatarleftover.test.ts replays rounds 4 and 5).
// RETAIL DATA + managed peer + TEST_HOOKS.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SEYDA, acctName } from './_phase.mjs';
import { GOLD, STEP, countOf, countUntil, docByGlobal, give, pick, srv, srvMatching, storedDocs, trade } from './_journey.mjs';
import { MARK } from './_contract.mjs';
import { closeAll } from './_dialogue.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
const ROUNDS = Number(process.env.OT3_LOCKDROP_ROUNDS ?? 6);
const SEED = Number(process.env.OT3_LOCKDROP_SEED ?? 463);
const CUIRASS = 'iron_cuirass', WORN = 100, DAGGER = 'iron dagger';
const PURSE = 50, DAGGERS = 3;
const ACTIONS = ['drop', 'put', 'other', 'none'];
const MARKS = [4631, 4632];

function mulberry32(a) { return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
// The state string is Lua tostring() of the engine's numbers ("100.0/nil/nil"): compare the number (s160).
async function conditionOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.itemState = null; 'cleared';");
  await c.cmd(`itemstate:${id}`);
  await c.waitFor("typeof window.omw.state.itemState === 'string'", 10_000, `${c.name}: ${id} state answered`);
  const s = String(await c.eval('window.omw.state.itemState'));
  return s === 'none' ? null : Number(s.split('/')[0]);
}
const netObjs = async (c) => JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'));
const holdsNet = async (c, rec) => Object.values(await netObjs(c)).some((r) => String(r).toLowerCase() === rec);
const containerOf = async (c, net) => (JSON.parse(await c.eval('window.omw.state.containerItems||"{}"'))[`n:${net}`] ?? null);
const lockLines = (ctx, event, who) => srv(ctx, event).filter((e) => e.player === who).length;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('lk-a', '', BOOT);
  const b = await ctx.launchClient('lk-b', '', BOOT);
  const name = new Map([[a, acctName(ctx, 'lk-a')], [b, acctName(ctx, 'lk-b')]]);
  const other = (c) => (c === a ? b : a);
  for (const [c, m] of [[a, MARKS[0]], [b, MARKS[1]]]) {
    await c.dismissTour().catch(() => {});
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: JournalSync consumed`);
    await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, `${c.name}: the peer reports the bars`);
    await c.cmd(`gvar:${MARK}:${m}`); // tells the stored records apart (s445)
  }

  // --- the stock: what each held before, plus the grants.
  const base = new Map();
  for (const c of [a, b]) base.set(c, { [CUIRASS]: await countOf(c, CUIRASS), [GOLD]: await countOf(c, GOLD), [DAGGER]: await countOf(c, DAGGER) });
  assert.equal(base.get(a)[CUIRASS] + base.get(b)[CUIRASS], 0, `a fresh character already holds an ${CUIRASS}`);
  await give(ctx, a, CUIRASS, 1, `givecond:${CUIRASS}:${WORN}`);
  for (const c of [a, b]) { await give(ctx, c, GOLD, PURSE); await give(ctx, c, DAGGER, DAGGERS); }
  // On the SERVER's copy of each pack before the first offer (OT3-522), and the wear past the
  // avatar's first item-state report (s428: a reset to new would come within ~2 s).
  for (const c of [a, b]) await c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', 60_000, `the server acknowledged ${c.name}'s stock`);
  await ctx.sleep(6_000);
  assert.equal(await conditionOf(a, CUIRASS), WORN, `A's ${CUIRASS} is not worn to ${WORN} before the first trade (the avatar or the server put it back to new)`);
  const ledger = new Map([[a, { ...base.get(a), [CUIRASS]: 1, [GOLD]: base.get(a)[GOLD] + PURSE, [DAGGER]: base.get(a)[DAGGER] + DAGGERS }],
    [b, { ...base.get(b), [GOLD]: base.get(b)[GOLD] + PURSE, [DAGGER]: base.get(b)[DAGGER] + DAGGERS }]]);
  const check = async (why) => {
    for (const c of [a, b]) for (const id of [CUIRASS, GOLD, DAGGER]) {
      const want = ledger.get(c)[id];
      const n = await countUntil(ctx, c, id, (x) => x === want, 10_000);
      assert.equal(n, want, `${why}: ${c.name} holds ${n} ${id}, the ledger says ${want}`);
    }
  };

  // --- each a test chest (s431's chest:spawn), for the put.
  const chest = new Map();
  for (const c of [a, b]) {
    const before = Object.keys(await netObjs(c));
    await c.cmd('chest:spawn');
    await c.waitFor(`Object.keys(JSON.parse(window.omw.state.netObjects||"{}")).length > ${before.length}`, STEP, `${c.name}: the chest was never netted (chest:spawn)`);
    chest.set(c, Object.keys(await netObjs(c)).find((k) => !before.includes(k)));
  }

  // --- what G does between the lock and the accept.
  const played = { drop: 0, put: 0 };
  async function act(g, action) {
    const r = other(g);
    if (action === 'drop') {
      const n0 = lockLines(ctx, 'trade.locked_drop', g.name);
      await g.cmd(`drop:${CUIRASS}`);
      for (const until = Date.now() + 20_000; Date.now() < until && lockLines(ctx, 'trade.locked_drop', g.name) <= n0;) await ctx.sleep(500);
      assert.ok(lockLines(ctx, 'trade.locked_drop', g.name) > n0, `${g.name} dropped the ${CUIRASS} on the table and the server logged no trade.locked_drop (the drop went through mid-trade)`);
      played.drop++;
      const back = await countUntil(ctx, g, CUIRASS, (x) => x === 1, 15_000);
      assert.equal(back, 1, `${g.name}: the refused drop did not come back into the pack (${back} ${CUIRASS})`);
      await ctx.sleep(2_000);
      assert.ok(!(await holdsNet(r, CUIRASS)), `${r.name}'s world shows ${g.name}'s refused ${CUIRASS} on the ground`);
      assert.ok(!(await holdsNet(g, CUIRASS)), `${g.name}'s refused ${CUIRASS} is still a net object in the world`);
    } else if (action === 'put') {
      const net = chest.get(g);
      await g.cmd(`chest:open:${net}`);
      await g.waitFor(`('n:${net}' in JSON.parse(window.omw.state.containerItems||"{}"))`, STEP, `${g.name}'s chest never answered an open`);
      const n0 = lockLines(ctx, 'trade.locked_put', g.name);
      await g.cmd(`chest:put:${CUIRASS}`);
      for (const until = Date.now() + 20_000; Date.now() < until && lockLines(ctx, 'trade.locked_put', g.name) <= n0;) await ctx.sleep(500);
      assert.ok(lockLines(ctx, 'trade.locked_put', g.name) > n0, `${g.name} put the ${CUIRASS} on the table into a chest and the server logged no trade.locked_put (chestPut: ${await g.eval('String(window.omw.state.chestPut||"")')})`);
      played.put++;
      const back = await countUntil(ctx, g, CUIRASS, (x) => x === 1, 15_000);
      assert.equal(back, 1, `${g.name}: the refused put did not come back into the pack (${back} ${CUIRASS})`);
      await ctx.sleep(2_000);
      const held = pick((await containerOf(g, net)) ?? {}, CUIRASS) ?? 0;
      assert.equal(held, 0, `${g.name}'s chest holds ${held} ${CUIRASS} after the refused put`);
      await closeAll(g); // a container window left up would make G busy for the next ask (core/busy.ts)
    } else if (action === 'other') {
      // The drop: test hook (global.lua mpDropItem) moves the WHOLE stack, not one: the ledger
      // drops to 0 (the rerun of 2026-11-27 read 0 daggers against a ledger of 2). Nothing left
      // to drop on a later 'other' round: that round's between-step is a no-op.
      if (ledger.get(g)[DAGGER] <= 0) { ctx.log(`  ${g.name} has no ${DAGGER} left to drop; nothing between lock and accept`); return; }
      const before = Object.keys(await netObjs(g));
      await g.cmd(`drop:${DAGGER}`);
      await g.waitFor(`Object.entries(JSON.parse(window.omw.state.netObjects||"{}")).some(function(e){return ${JSON.stringify(before)}.indexOf(e[0])<0 && String(e[1]).toLowerCase()===${JSON.stringify(DAGGER)};})`,
        STEP, `${g.name}: a ${DAGGER} (not on the table) was not dropped while the trade was open: the lock took more than the offer`);
      const netId = Object.entries(await netObjs(g)).find(([k, v]) => !before.includes(k) && String(v).toLowerCase() === DAGGER)[0];
      await r.waitFor(`!!JSON.parse(window.omw.state.netObjects||"{}")[${JSON.stringify(netId)}]`, STEP, `${r.name}: ${g.name}'s dropped ${DAGGER} is placed`);
      ledger.get(g)[DAGGER] = 0;
    }
  }

  // --- the rounds.
  const rnd = mulberry32(SEED);
  const order = [...ACTIONS];
  for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; } // each action once first, in a seeded order
  const noise0 = srvMatching(ctx, /duplicat|implausible_gain|inventory_refused|trade_refused/i).length;
  for (let i = 0; i < ROUNDS; i++) {
    const g = ledger.get(a)[CUIRASS] === 1 ? a : b, r = other(g);
    const action = i < order.length ? order[i] : ACTIONS[Math.floor(rnd() * ACTIONS.length)];
    ctx.log(`round ${i + 1}/${ROUNDS}: ${g.name} offers the ${CUIRASS}, ${r.name} 1 gold; between lock and accept: ${action}`);
    await trade(ctx, g, r, name.get(g), name.get(r), [{ id: CUIRASS, n: 1 }], [{ id: GOLD, n: 1 }], { between: () => act(g, action) });
    ledger.get(g)[CUIRASS] = 0; ledger.get(r)[CUIRASS] = 1;
    ledger.get(g)[GOLD] += 1; ledger.get(r)[GOLD] -= 1;
    let cond = null;
    for (const until = Date.now() + 10_000; Date.now() < until && cond !== WORN; await ctx.sleep(1_000)) cond = await conditionOf(r, CUIRASS);
    assert.equal(cond, WORN, `round ${i + 1}: ${r.name} received the ${CUIRASS} at condition ${cond}, not ${WORN}: the trade repaired it`);
    await ctx.sleep(6_000); // a client snapshot and the avatar's item-state report (s428)
    assert.equal(await conditionOf(r, CUIRASS), WORN, `round ${i + 1}: ${r.name}'s ${CUIRASS} went back to new after the trade (the avatar's report or the server)`);
    await check(`after round ${i + 1}`);
    await ctx.sleep(5_000); // with the round above: past the 10 s per-sender ask cooldown (s461)
  }

  // --- the end: the server's record.
  await ctx.sleep(6_000);
  await check('at the end');
  const docs = (await storedDocs(ctx)).filter((d) => d?.inventory);
  const sum = (id) => docs.reduce((s, d) => s + (d.inventory ?? []).filter((it) => String(it.id).toLowerCase() === id).reduce((q, it) => q + Number(it.n || 0), 0), 0);
  assert.equal(sum(CUIRASS), 1, `players.db holds ${sum(CUIRASS)} ${CUIRASS} in all; exactly one was ever given`);
  assert.equal(sum(GOLD), ledger.get(a)[GOLD] + ledger.get(b)[GOLD], `players.db holds ${sum(GOLD)} gold; the packs ${ledger.get(a)[GOLD] + ledger.get(b)[GOLD]}`);
  assert.equal(sum(DAGGER), ledger.get(a)[DAGGER] + ledger.get(b)[DAGGER], `players.db holds ${sum(DAGGER)} ${DAGGER}; the packs ${ledger.get(a)[DAGGER] + ledger.get(b)[DAGGER]}`);
  const holder = ledger.get(a)[CUIRASS] === 1 ? 0 : 1;
  const dh = await docByGlobal(ctx, MARK, MARKS[holder]);
  assert.ok(dh, `the stored record of the holder (marked ${MARKS[holder]}) was not found`);
  const inv = (dh.inventory ?? []).find((it) => String(it.id).toLowerCase() === CUIRASS);
  assert.equal(Number(inv?.n ?? 0), 1, `the holder's stored inventory has ${inv?.n ?? 0} ${CUIRASS}`);
  const st = pick(dh.itemStates ?? {}, CUIRASS);
  assert.equal(Number(st?.[0]?.condition), WORN, `the holder's stored ${CUIRASS} state is ${JSON.stringify(st)}, not condition ${WORN}`);
  for (const [ev, want] of [['trade.locked_drop', played.drop], ['trade.locked_put', played.put]]) {
    const n = srv(ctx, ev).filter((e) => e.player === a.name || e.player === b.name).length;
    assert.equal(n, want, `${n} ${ev} lines for ${want} played`);
  }
  const noise = srvMatching(ctx, /duplicat|implausible_gain|inventory_refused|trade_refused/i).slice(noise0);
  assert.deepEqual(noise.map((e) => e.event), [], `the server flagged the trades: ${JSON.stringify(noise).slice(0, 500)}`);
  for (const c of [a, b]) assert.equal(await c.eval(`!!document.getElementById('mp-error-modal')`), false, `${c.name}: the fatal modal was shown`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: ${ROUNDS} trades of a worn ${CUIRASS} kept its wear every time; ${played.drop} drop(s) and ${played.put} put(s) of it between lock and accept were refused and came back, an unoffered drop went through, and the packs and players.db agree (one ${CUIRASS}, condition ${WORN})`);
}
