// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s466: A PART-CHARGED ENCHANTMENT AND A FILLED SOUL GEM, TRADED BOTH WAYS, DROPPED FOR THE OTHER
// PLAYER, PICKED UP, AND KEPT OVER A RELOG. Ticket OT3-439 (economy #18, "item states" in trades):
// s463 moved a worn cuirass (condition) and named "an enchantment charge or a soul (no grant hook
// sets them)" as NOT COVERED. This covers both item states the cuirass could not:
//   - CHARGE is the client's to claim (it alone casts from items; core/playerstate.ts merges the
//     client's charge in both directions), so B is granted a Flameguard Robe at charge 40 by the
//     test hook givecharge: (OT3-439, player.lua/global.lua, test builds only);
//   - a SOUL is never the client's to claim while the peer reports the avatar (the peer fills
//     gems: the kill a soul trap resolves on happens there), so a hook-set soul would stay on A's
//     engine. A's filled gem comes from the server instead: the staff /restoreitem ... soul=
//     command writes it into A's stored record (a disk edit: A is disconnected and relogs), and the
//     rejoin restore puts it on A's engine and the avatar's.
// Then, on real engines with the sim peer's avatars (Seyda Neen):
//   1. one trade, both directions at once: A gives the gem, B gives the robe;
//   2. the trade back: B gives the gem, A gives the robe;
//   3. A drops the gem and B picks it up; B drops the robe and A picks it up (OT3-961: a picked-up
//      gem's soul used to be dropped from the picker's record, the peer's avatar copy, the next
//      trade and the relog);
//   4. both relog (a fresh tab each: what they hold came from the server).
// After every hop: the holder's ENGINE reads the soul exactly (scamp) and the charge inside the
// envelope below, also 6 s later (past the avatar's item-state report); the SERVER's record
// (players.db) holds the same on the holder, and exactly one robe and one gem exist in all of
// players.db. No duplicate/implausible/refused line, no Lua error, no fatal modal.
// THE CHARGE ENVELOPE, NOT ONE NUMBER: every engine recharges a part-charged Cast When Used item
// by fMagicItemRechargePerSecond (Morrowind.esm: 0.05 a second, mwmechanics/recharge.cpp), the
// client's and the avatar's alike, and the server stores the figure of the last declaration. So
// "the charge survived" is: never below what was set (a trade is not a drain), never above what
// was set plus that recharge since the grant (a trade, a drop or a relog is not a refill: a reset
// to full reads 150, the robe's maximum, far outside it). One relog (~1 min) adds about 3.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - /restoreitem's disk path kicks A without a resume, and the relog's restore applies the soul
//     (reconcile.lua applyItemStates) before the first declaration that names the gem;
//   - the avatar takes the gem's soul from AvatarState on first sight (avatars.lua) and reports it.
// RETAIL DATA + managed peer + TEST_HOOKS.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SEYDA, acctName, ownerToken, staffCommand } from './_phase.mjs';
import { STEP, countOf, countUntil, docByGlobal, give, pick, relogFresh, srv, srvMatching, storedDocs, trade } from './_journey.mjs';
import { MARK } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const ROBE = 'flameguard robe'; // Morrowind.esm CLOT, Cast When Used (ENCH autocalc: 150 charge), no script
const GEM = 'misc_soulgem_common';
const SOUL = 'scamp'; // Morrowind.esm CREA
const SET = 40, RATE = 0.05, FULL = 150;
const MARKS = [4661, 4662];

// The state string is Lua tostring() of the engine's itemData ("nil/40.0/nil", "nil/nil/scamp").
async function stateOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.itemState = null; 'cleared';");
  await c.cmd(`itemstate:${id}`);
  await c.waitFor("typeof window.omw.state.itemState === 'string'", 10_000, `${c.name}: ${id} state answered`);
  const s = String(await c.eval('window.omw.state.itemState'));
  if (s === 'none') return null;
  const [, ch, soul] = s.split('/');
  return { raw: s, charge: ch === 'nil' ? null : Number(ch), soul: soul === 'nil' ? null : String(soul).toLowerCase() };
}
const netObjs = async (c) => JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'));
const idIs = (rec) => (v) => String(v).toLowerCase() === rec;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let a = await ctx.launchClient('cs-a', '', BOOT);
  let b = await ctx.launchClient('cs-b', '', BOOT);
  const nameA = acctName(ctx, 'cs-a'), nameB = acctName(ctx, 'cs-b');
  const settle = async (c) => {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: JournalSync consumed`);
    await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, `${c.name}: the peer reports the bars`);
  };
  const drained = (c) => c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', 60_000, `the server acknowledged ${c.name}'s pack`);
  for (const [c, m] of [[a, MARKS[0]], [b, MARKS[1]]]) {
    await c.dismissTour().catch(() => {});
    await settle(c);
    await c.cmd(`gvar:${MARK}:${m}`); // tells the stored records apart (s445)
  }
  for (const c of [a, b]) for (const id of [ROBE, GEM]) assert.equal(await countOf(c, id), 0, `a fresh ${c.name} already holds ${id}`);

  // --- the stock. B: the robe at charge 40 (the client's claim, which the server takes).
  const grantAt = Date.now();
  await give(ctx, b, ROBE, 1, `givecharge:${ROBE}:${SET}`);
  const chargeOk = (x) => typeof x === 'number' && Number.isFinite(x) && x >= SET - 1 && x <= SET + RATE * (Date.now() - grantAt) / 1000 + 1;
  const envelope = () => `[${SET - 1}, ${(SET + RATE * (Date.now() - grantAt) / 1000 + 1).toFixed(1)}]`;
  // A: the filled gem, on the server's record (the soul is never the client's to name).
  await ctx.sleep(3_000);
  for (const c of [a, b]) await drained(c); // the marks are stored before A is kicked
  const token = await ownerToken(ctx);
  const r = await staffCommand(ctx, token, `/restoreitem ${nameA} ${GEM} 1 soul=${SOUL} s466 setup`);
  assert.ok(r.status === 200 && r.ok !== false && /Restored 1x/.test(String(r.message ?? '')), `staff /restoreitem of a ${SOUL}-filled ${GEM} answered ${JSON.stringify(r)}`);
  a = await relogFresh(ctx, a, 'cs-a', BOOT);
  await settle(a);

  // --- what every hop must leave behind.
  const holds = { [GEM]: a, [ROBE]: b };
  const markOf = (c) => (c === a ? MARKS[0] : MARKS[1]);
  const other = (c) => (c === a ? b : a);
  async function engineHolds(why) {
    for (const [id, c] of Object.entries(holds)) {
      const n = await countUntil(ctx, c, id, (x) => x === 1, 15_000);
      assert.equal(n, 1, `${why}: ${c.name} holds ${n} ${id}, not 1`);
      assert.equal(await countOf(other(c), id), 0, `${why}: ${other(c).name} still holds a ${id} too`);
      let st = null;
      for (const until = Date.now() + 10_000; Date.now() < until; await ctx.sleep(1_000)) {
        st = await stateOf(c, id);
        if (id === GEM ? st?.soul === SOUL : chargeOk(st?.charge)) break;
      }
      if (id === GEM) assert.equal(st?.soul, SOUL, `${why}: ${c.name}'s ${GEM} holds soul ${st?.soul} (${st?.raw}), not ${SOUL}`);
      else assert.ok(chargeOk(st?.charge), `${why}: ${c.name}'s ${ROBE} is at charge ${st?.charge} (${st?.raw}), outside ${envelope()} (set ${SET}, full ${FULL})`);
    }
  }
  async function storedHolds(why) {
    let last = '';
    for (const until = Date.now() + 40_000; Date.now() < until; await ctx.sleep(2_000)) {
      const docs = (await storedDocs(ctx)).filter((d) => d?.inventory);
      const sum = (id) => docs.reduce((s, d) => s + (d.inventory ?? []).filter((it) => String(it.id).toLowerCase() === id).reduce((q, it) => q + Number(it.n || 0), 0), 0);
      const dg = await docByGlobal(ctx, MARK, markOf(holds[GEM])), dr = await docByGlobal(ctx, MARK, markOf(holds[ROBE]));
      const soul = String(pick(dg?.itemStates ?? {}, GEM)?.[0]?.soul ?? '').toLowerCase();
      const charge = Number(pick(dr?.itemStates ?? {}, ROBE)?.[0]?.charge);
      last = `gems ${sum(GEM)}, robes ${sum(ROBE)}, ${holds[GEM].name}'s stored gem soul "${soul}", ${holds[ROBE].name}'s stored robe charge ${charge}`;
      if (sum(GEM) === 1 && sum(ROBE) === 1 && soul === SOUL && chargeOk(charge)) { ctx.log(`  ${why}: players.db: ${last}`); return; }
    }
    assert.fail(`${why}: players.db never agreed within 40 s (want one gem holding ${SOUL} on ${holds[GEM].name}, one robe at charge in ${envelope()} on ${holds[ROBE].name}): ${last}`);
  }
  async function hop(why) {
    await engineHolds(why);
    await ctx.sleep(6_000); // a client snapshot and the avatar's item-state report (s428, s463)
    await engineHolds(`${why}, 6 s later`);
    await storedHolds(why);
  }
  await hop('before the first trade');

  // --- 1 and 2: the two trades, each both directions at once.
  const noise0 = srvMatching(ctx, /duplicat|implausible_gain|inventory_refused|trade_refused/i).length;
  const done0 = srv(ctx, 'trade.done').length;
  await trade(ctx, a, b, nameA, nameB, [{ id: GEM, n: 1 }], [{ id: ROBE, n: 1 }]);
  holds[GEM] = b; holds[ROBE] = a;
  await hop('after trade 1 (A gave the gem, B the robe)');
  await ctx.sleep(5_000); // with the hop above: past the 10 s per-sender ask cooldown (s461)
  await trade(ctx, b, a, nameB, nameA, [{ id: GEM, n: 1 }], [{ id: ROBE, n: 1 }]);
  holds[GEM] = a; holds[ROBE] = b;
  await hop('after trade 2 (B gave the gem back, A the robe)');
  assert.equal(srv(ctx, 'trade.done').length - done0, 2, 'the server logged a trade.done for each of the two trades');

  // --- 3: each drops what it holds for the other, who picks it up.
  async function dropFor(g, id) {
    const r2 = other(g);
    const before = Object.keys(await netObjs(g));
    await g.cmd(`drop:${id}`);
    await g.waitFor(`Object.entries(JSON.parse(window.omw.state.netObjects||"{}")).some(function(e){return ${JSON.stringify(before)}.indexOf(e[0])<0 && String(e[1]).toLowerCase()===${JSON.stringify(id)};})`,
      STEP, `${g.name}: the dropped ${id} was never netted`);
    const netId = Object.entries(await netObjs(g)).find(([k, v]) => !before.includes(k) && idIs(id)(v))[0];
    await r2.waitFor(`!!JSON.parse(window.omw.state.netObjects||"{}")[${JSON.stringify(netId)}]`, STEP, `${r2.name}: ${g.name}'s dropped ${id} is placed`);
    assert.equal(await countUntil(ctx, g, id, (x) => x === 0, 10_000), 0, `${g.name} still holds the ${id} it dropped`);
    await r2.cmd(`takenet:${netId}`);
    await r2.waitFor(`!JSON.parse(window.omw.state.netObjects||"{}")[${JSON.stringify(netId)}]`, STEP, `${r2.name} picked up the ${id}`);
    await g.waitFor(`!JSON.parse(window.omw.state.netObjects||"{}")[${JSON.stringify(netId)}]`, STEP, `${g.name} saw the ${id} picked up`);
    holds[id] = r2;
  }
  await dropFor(a, GEM);
  await dropFor(b, ROBE);
  await hop('after the drops (B picked up the gem, A the robe)');

  // --- 4: both relog; what they hold now came from the server.
  for (const c of [a, b]) await drained(c);
  await ctx.sleep(3_000);
  a = await relogFresh(ctx, a, 'cs-a', BOOT);
  b = await relogFresh(ctx, b, 'cs-b', BOOT);
  holds[GEM] = b; holds[ROBE] = a;
  for (const c of [a, b]) await settle(c);
  await hop('after both relogged');

  // --- the rest of the record.
  const noise = srvMatching(ctx, /duplicat|implausible_gain|inventory_refused|trade_refused/i).slice(noise0);
  assert.deepEqual(noise.map((e) => e.event), [], `the server flagged the trades or the pickups: ${JSON.stringify(noise).slice(0, 500)}`);
  for (const c of [a, b]) assert.equal(await c.eval(`!!document.getElementById('mp-error-modal')`), false, `${c.name}: the fatal modal was shown`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: a ${SOUL}-filled ${GEM} and a ${ROBE} at charge ${SET} crossed two trades (both directions each), a drop and pickup each way and a relog of both; the soul stayed ${SOUL} and the charge inside ${envelope()} on every engine and in players.db, which holds exactly one of each`);
}
