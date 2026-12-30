// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2364: A TRADE, AND THE PAGE IS GONE IN THE SAME SECOND (finding 1899, OT3-3131). One player with Arrille in Seyda Neen, two parts, each with a character, a limit and a
// verdict of its own. S2364_ONLY=189902 plays only that one. Below it three more parts on goods that come twice or cost nothing.
//   189901. A buys three of his scrib jerky by real clicks. The page tells the trade and what was taken, and then nothing more: not the pack with less gold in it, not the merchant's
//           purse. The page is closed, and A logs in on a fresh browser.
//           Jerky never runs out at Arrille's, so no take tells of it: the one item order that goes out is the price (finding 2517).
//   189902. OT3-2586 (87252cc34 with f279bb6fd, in this tree since 24 December): the same with a sale, a Dwemer coin. The mend of finding 1899 leaves
//           the price of a sale out on purpose (settleDroppedBarter), so without OT3-2586 it is sold for nothing.
// WANTED: goods and gold changed hands together: the jerky once and the price gone; the coin gone and the price there. The purse of Arrille moved by the same sum for A.
// RED WITHOUT THE MEND (189901, OT3-3131): bought for nothing: the server knew the thing, not what it cost.
//   272201. (OT3-2722) A takes three things of A's from Arrille's floor and lays them down again within two seconds: with nothing else, with the line gone in the next moment, and with the page reloaded.
//           RED: one of them is there twice, in the pack and on the floor, or nowhere; or the server's record is not the pack.
//   290601. (OT3-2906) Five single blows at Khargol gro-Boguk with a sword that casts when it strikes and is not full. RED: a blow that cost no charge; another figure in the record, or after a reload.
//   335801. (OT3-3358) Two friends stand at Sharn gra-Muzgob with the same question open, and both ask it in the same moment; what B's page says of it goes out a second later.
//           RED: somebody has her notes twice, or not at all. NOT JUDGED: the server credited neither with the other's step.
//           NOT PLAYED: a line that stands still for longer than a second and a half. The page cannot do it: the browser answers the server's ping by itself, whatever the page holds back
//           (sameline2220.test.ts stops the socket). Nor a simulator slower than the page, for 290601 (recharge2502.test.ts).
// SEAMS: the gold and the coin by give:; the page's line dies by a wrapper around its WebSocket (cutAfterGoods): the first item order after BarterDone still goes out.
// NOT JUDGED: the page never said BarterDone and an item order, or told its pack in between (then the server knew it all, and nothing was cut).
// NOT PLAYED: every other place the line can die at, a takeover by another window, and a page that comes back with the rest (everyplace1500.test.ts plays each against a server).
// THE MENDS of the three are not all in this tree: each waits for its own (NEEDS). HOOKED there: give:, givecharge:, drop:, takenet:, snapto:, wearone:, more health, the two stages before her notes. REAL: the blows.
// Pinned to the retail files by server/test/s2364plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS.
// About 3, 6, 6 and 4 minutes, a guess from s442, s2190 and s2362. Unrun at commit time.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readRecords, sub, zstr } from '../../server/tools/esm-reader.mjs';
import { RETAIL, ROOT, SCRIPT_CLASSES_RULES, partyUp, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, countOf, docByGlobal, give, joinFresh, pick, relogFresh, reloadPage } from './_journey.mjs';
import { buy, goldOf, goodbye, offer, openService, pickTopic, purseOf, sell, talkTo, teachTopic } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import { besideNpc, goTo } from './_mq.mjs';
import { reaches, stageByHook } from './_trib.mjs';
import { focus, snapBeside, swingUntil } from './_realfight.mjs';
import { parseHit } from './_sides.mjs';
import { ask, askew, heard, layDown, lineGone, listed, loose, packOf, recordNow, together } from './_pack.mjs';
import { Unjudged, inTree, leftOut, low, playParts, players, strong, tablesEnv, until, wantedOf } from './_parts.mjs';
import { MARK as KHARGOL, PLACE as TOWER, STAND } from './s2190-two-swords-of-one-kind.mjs';
import { SHARN } from './s2362-you-still-have-to-talk-to-her.mjs';

export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n[rules]\npartyCredit = "adjacent"\n`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  189901: 'bought in the last second: the goods are there once, and they were paid for',
  189902: 'sold in the last second: the thing is gone, and its price is there',
  272201: 'things taken and laid down again at once are there once, whatever happens to the line',
  290601: 'every blow of a sword that casts when it strikes costs its charge, also while it recharges',
  335801: 'two friends ask for the same thing in the same moment, and each has it once',
};
export const NEEDS = {
  272201: ['server/src/core/takesinflight.ts', 'export function expectReport('], 290601: ['server/src/core/playerstate.ts', 'export function selfRecharge('],
  335801: ['server/src/core/owedgives.ts', 'export function giveLineItem('],
};
const tree = inTree([272201, 290601, 335801], NEEDS);
export const ORDER = [189901, 189902, ...tree.ORDER];
export const EXTRA = [...tree.EXTRA]; // played only when it is named
export const LIMIT_MS = { 189901: 4.5 * 60_000, 189902: 4.5 * 60_000, 272201: 10 * 60_000, 290601: 10 * 60_000, 335801: 7 * 60_000 };
export const timeoutMs = 38 * 60_000;
export const SHOP = { cell: "Seyda Neen, Arrille's Tradehouse", who: 'arrille', purse: 'gold_100', piles: 3 };
export const TRADES = {
  189901: { tag: 's64buy', item: 'ingred_scrib_jerky_01', n: 3, had: 0, has: 3 },
  189902: { tag: 's64sell', item: 'misc_dwrv_coin00', n: 1, had: 1, has: 0 },
};
const EMPTY = 'window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"';

/** Runs in the page: from BarterDone on, one item order still goes out, and then nothing more. w.__s2364: what was sent since BarterDone, and what was not. */
export function cutAfterGoods(w) {
  const send = w.WebSocket.prototype.send, r = w.__s2364 = { sent: [], held: [] };
  let dead = false;
  w.WebSocket.prototype.send = function (d) {
    if (typeof d === 'string') return dead ? undefined : send.call(this, d);
    const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
    const name = u.length < 7 ? '' : String.fromCharCode(...u.slice(7, 7 + u[6]));
    if (dead) { if (/^(PlayerInventory|ContainerOpRequest|BarterDone)$/.test(name)) r.held.push(name); return undefined; }
    if (name === 'BarterDone' || (r.sent.length > 0 && /^(PlayerInventory|ContainerOpRequest)$/.test(name))) r.sent.push(name);
    if (name === 'ContainerOpRequest' && r.sent[0] === 'BarterDone') dead = true;
    return send.call(this, d);
  };
  return 1;
}
const shopOpen = async (ctx, c) => { await talkTo(ctx, c, SHOP.who, { side: 0 }); return await openService(c, 'Barter'); };

async function trade(ctx, P, n) {
  const T = TRADES[n], buys = n === 189901;
  const { c, boot, gold, purse, price } = await P.setup('the trade, and the line cut behind it', async () => {
    const { cs: [a], boot: b } = await players(ctx, P, T.tag, SHOP.cell, 1);
    await a.waitFor(standingExpr(SHOP.who), LONG, `A sees ${SHOP.who}`);
    for (let i = 0; i < SHOP.piles; i++) await a.cmd(`give:${SHOP.purse}`);
    if (!(await until(ctx, async () => await goldOf(a) >= 100 * SHOP.piles, STEP))) throw new Error(`the gold did not arrive (${await goldOf(a)})`);
    if (T.had) await give(ctx, a, T.item, T.had);
    await ctx.sleep(2_000);
    await a.waitFor(EMPTY, STEP, 'the server has all that was sent so far');
    const g0 = await goldOf(a), open = await shopOpen(ctx, a);
    assert.ok(g0 >= 100 * SHOP.piles && await countOf(a, T.item) === T.had, `A begins with ${g0} gold and ${await countOf(a, T.item)} ${T.item}`);
    assert.ok(Number.isFinite(open.purse), `the shop's window does not say what ${SHOP.who} has`);
    const put = await (buys ? buy : sell)(a, T.item, T.n);
    assert.ok(buys ? put.price < 0 : put.price > 0, `the window's price for it is ${put.price}`);
    await a.eval(`(${cutAfterGoods})(window)`);
    const o = await offer(a);
    assert.equal(o.goldDelta, put.price, 'another price than the window showed');
    const wire = await until(ctx, async () => { const r = JSON.parse(await a.eval('JSON.stringify(window.__s2364)')); return r.sent.includes('ContainerOpRequest') ? r : null; }, 10_000, 200);
    if (!wire) throw new Unjudged(`the page never told what changed hands (${await a.eval('JSON.stringify(window.__s2364)')})`);
    if (wire.sent.includes('PlayerInventory')) throw new Unjudged(`the page told its pack before the line was cut (${wire.sent.join(', ')})`);
    ctx.log(`   ${T.n} ${T.item} for ${put.price}; the server heard ${wire.sent.join(', ')}; not ${wire.held.join(', ') || 'anything more yet'}`);
    return { c: a, boot: b, gold: g0, purse: open.purse, price: put.price };
  });
  const back = await P.setup('A logs in on a fresh browser', async () => { P.off(c); const x = await relogFresh(ctx, c, `${T.tag}-a`, boot); P.on(x); return x; });
  const said = ['world.dropped_barter_settled', 'world.dropped_barter_unsettled', 'world.dropped_barter_paid'].flatMap((e) => srvEvents(ctx, e)).filter((e) => low(e.by) === low(back.name));
  ctx.log(`   the server's word on it: ${said.map((e) => JSON.stringify(e)).join(' ') || 'none'}`);
  if (said.some((e) => e.why === 'no_goods')) throw new Unjudged('the server had not heard of the goods');
  await until(ctx, async () => await goldOf(back) === gold + price && await countOf(back, T.item) === T.has, 10_000);
  const [g, i] = [await goldOf(back), await countOf(back, T.item)];
  assert.ok(i === T.has && g === gold + price, `${buys ? 'bought' : 'sold'} for ${Math.abs(price)}, and after the login A has ${i} of it (${T.has} wanted) and ${g} gold (${gold + price} wanted, ${gold} before the trade)`);
  await shopOpen(ctx, back);
  let now; // the page puts the server's figure in when the answer to its first look into the shop is there, a moment after the window (189902 on 26 December read 800 at once)
  await until(ctx, async () => (now = await purseOf(back, SHOP.who)) === purse - price, 10_000, 500);
  if (now !== purse - price) P.fault(`${SHOP.who}'s purse for A is ${now}, not ${purse - price} (${purse} before the trade)`);
  ctx.log(`   ${i} ${T.item}, gold ${gold} -> ${g}, ${SHOP.who}'s purse ${purse} -> ${now}`);
}
// ------------------------------------------------------------------------------------------------ taken and laid down again
export const THINGS = ['misc_dwrv_coin00', 'p_restore_health_s', 'misc_com_bucket_01'];
async function atOnce(ctx, P) {
  const want = Object.fromEntries(THINGS.map((id) => [id, 1]));
  const { a, boot } = await P.setup('three things on the floor', async () => {
    const { cs: [c], boot: b } = await players(ctx, P, 's64again', SHOP.cell, 1), had = await packOf(c), lay = Object.values(await loose(c));
    if (THINGS.some((id) => had[id] || lay.includes(id))) throw new Error('one of the three is there already');
    for (const id of THINGS) await give(ctx, c, id);
    await ctx.sleep(3_000);
    for (const id of THINGS) await layDown(ctx, c, id);
    await heard(c);
    await ctx.sleep(3_000);
    return { a: c, boot: b };
  });
  const count = async (c, when) => {
    const pack = await packOf(c), floor = listed(Object.values(await loose(c)).map((id) => ({ id, n: 1 }))), doc = await recordNow(ctx, c);
    ctx.log(`   ${when}: ${JSON.stringify(together(want, pack))} in the pack, ${JSON.stringify(together(want, floor))} on the floor`);
    for (const [where, off] of [['pack and floor', askew(want, together(want, pack, floor))], ['the record against the pack', askew(together(want, pack), listed(doc.inventory))]]) if (off) P.fault(`${when}, ${where}: ${off}`);
    return askew(want, floor) === null;
  };
  let quick = 0;
  for (const [when, then] of [['with nothing else', null], ['the line gone', () => lineGone(ctx, a)], ['the page reloaded', () => reloadPage(a)]]) {
    await P.setup(`taken and laid down, ${when}`, async () => {
      const on = Object.entries(await loose(a)), numbers = THINGS.map((id) => on.find(([, x]) => x === id)?.[0]);
      if (numbers.some((n) => !n)) throw new Error('not all three lie there');
      await Promise.all(numbers.map((n) => a.cmd(`takenet:${n}`)));
      const t0 = Date.now();
      const got = await until(ctx, async () => { const p = await packOf(a); return THINGS.every((id) => p[id] > 0); }, 15_000, 50);
      if (!got) throw new Error('A did not get all three');
      await Promise.all(THINGS.map((id) => a.cmd(`drop:${id}`)));
      const ms = Date.now() - t0;
      if (ms < 2_000) quick++;
      ctx.log(`   ${when}: taken and laid down again in ${ms} ms`);
      await then?.();
      await ctx.sleep(12_000);
    });
    if (!await count(a, when) && when !== 'the page reloaded') await P.setup('all three back on the floor', async () => { const p = await packOf(a); for (const id of THINGS) if (p[id]) await layDown(ctx, a, id); });
  }
  const back = await P.setup('A logs in again', async () => { P.off(a); const c = await relogFresh(ctx, a, 's64again-a', boot); P.on(c); await ctx.sleep(8_000); return c; });
  await count(back, 'after a new login');
  if (!quick) throw new Unjudged('never within two seconds: this machine was too slow');
}

// ------------------------------------------------------------------------------------------------ the sword that recharges
export const SPARKS = 'iron sparksword', RATE = 0.05, BLOWS = 5, STORY = 'FreedSlavesCounter';
/** Its enchantment, as the game's files have it: { type (1: when it strikes), cost, charge }. */
export function castOf(records, id) {
  let name; const all = new Map();
  for (const x of records) {
    if (x.type === 'ENCH') { const d = sub(x, 'ENDT'); all.set(low(zstr(sub(x, 'NAME'))), { type: d.readUInt32LE(0), cost: d.readUInt32LE(4), charge: d.readUInt32LE(8) }); }
    if (x.type === 'WEAP' && low(zstr(sub(x, 'NAME'))) === id) name = low(zstr(sub(x, 'ENAM')));
  }
  return all.get(name);
}
/** Blows { landed, before, after, secs }: what one of them cost (1 by the files for this one: 0.98 is a paid blow; the sword recharges by itself meanwhile), and the numbers of those that cost less than half of the dearest. */
export function charged(rows) {
  const costs = rows.map((r) => (r.before - r.after + RATE * r.secs) / r.landed), top = Math.max(...costs);
  return { costs: costs.map((c) => Math.round(c * 100) / 100), free: costs.flatMap((c, i) => (c < Math.max(0.5, top / 2) ? [i + 1] : [])) };
}
async function recharging(ctx, P) {
  const charge = async (c) => { const s = await ask(c, `itemstate:${SPARKS}`, 'itemState'); return Number(s.split('/')[1]); }; // NaN: full, or none
  const { a, start } = await P.setup('A before him, the sword in hand', async () => {
    const E = castOf(readRecords(join(ROOT, 'play', 'mwdata', 'Morrowind.esm')), SPARKS);
    if (E?.type !== 1) throw new Error(`${SPARKS} does not cast when it strikes`);
    const from = Math.floor(E.charge * 0.8);
    if (from < (BLOWS + 1) * E.cost) throw new Error(`${from} of ${E.charge} is not enough for ${BLOWS} blows of ${E.cost}`);
    const { cs: [c] } = await players(ctx, P, 's64spark', TOWER, 1);
    await c.cmd(`snapto:${STAND.x},${STAND.y},${STAND.z + 8}`);
    await c.waitFor(standingExpr(KHARGOL), LONG, `A sees ${KHARGOL}`);
    await strong(ctx, P, [c], 2);
    await give(ctx, c, SPARKS, 1, `givecharge:${SPARKS}:${from}`);
    await focus(c);
    await c.cmd('setskill:longblade:100');
    await c.cmd(`wearone:${SPARKS}:9999`);
    await ctx.sleep(1_000);
    if (!(await ask(c, 'wornis', 'wornIs')).startsWith(`${SPARKS}/`)) throw new Error('it is not in the hand');
    await c.cmd('stance:weapon');
    await c.waitFor('window.omw.state.stance === "weapon"', 10_000, 'it is drawn');
    await ctx.sleep(4_000); // the server and the simulator hear of it
    if (!(Math.abs(await charge(c) - from) < 3)) throw new Error(`its charge is ${await charge(c)}, not ${from}`);
    ctx.log(`   ${SPARKS}: ${E.cost} of ${E.charge} a blow by the game's files; it begins at ${from}`);
    return { a: c, start: from };
  });
  const said = () => srvEvents(ctx, 'simpeer.output', 1e9).map((e) => String(e.text ?? ''));
  const landed = (n) => said().slice(n).map(parseHit).filter((h) => h && h.ok && h.victim === KHARGOL && h.by.startsWith('generated:')).length;
  const him = () => rowOf(a, KHARGOL), rows = [];
  await P.setup('five blows', async () => {
    for (let i = 0; i < BLOWS; i++) {
      const t = await him();
      if (!t || t.dead) break;
      const n = said().length, t0 = Date.now(), before = await charge(a);
      await snapBeside(ctx, a, t);
      await swingUntil(ctx, a, him, async () => landed(n) > 0 || (await him())?.dead !== false, { budgetMs: 40_000, maxSwings: 6 });
      await ctx.sleep(6_000); // two reports of the simulator, two of the page's packs
      const row = { landed: landed(n), before, after: await charge(a), secs: (Date.now() - t0) / 1_000 };
      if (row.landed && Number.isFinite(row.before) && Number.isFinite(row.after)) rows.push(row);
    }
  });
  if (rows.length < 3) throw new Unjudged(`only ${rows.length} of ${BLOWS} blows landed`);
  const { costs, free } = charged(rows), now = await charge(a), t1 = Date.now();
  ctx.log(`   ${rows.length} times a blow landed, from ${start} to ${now}; each cost ${costs.join(', ')}`);
  if (free.length) P.fault(`${free.length} of ${rows.length} cost nothing or too little (${costs.join(', ')})`);
  const within = (n) => Number.isFinite(n) && n >= now - 1 && n <= now + RATE * (Date.now() - t1) / 1_000 + 2;
  await a.cmd(`gvar:${STORY}:7`); // a story global takes the figure along into the record at once (s2190)
  const doc = await P.setup('the record is written', async () => { const d = await until(ctx, () => docByGlobal(ctx, STORY, 7), 20_000, 1_000); if (!d) throw new Error('not within 20 s'); return d; }); // by the new mark: STORY is the global recordOf knows the character by (s2397)
  const kept = Number(pick(doc.itemStates ?? {}, SPARKS)?.[0]?.charge);
  if (!within(kept)) P.fault(`the server's record has it at ${kept}, the page at ${now}`);
  await P.setup('the page reloaded', async () => { await reloadPage(a); await ctx.sleep(6_000); });
  const then = await charge(a);
  if (!within(then)) P.fault(`after a reload it is at ${then}, ${now} before`);
}

// ------------------------------------------------------------------------------------------------ both ask at once
/** Runs in the page: what it says goes out `ms` later, in its order. w.__s2364late: how much that was. */
export function holdBack(w, ms) {
  const proto = w.WebSocket.prototype, send = proto.send, q = [];
  let on = true;
  proto.send = function (d) {
    if (!on) return send.call(this, d);
    q.push([this, typeof d === 'string' ? d : d instanceof ArrayBuffer ? d.slice(0) : new Uint8Array(d)]); // a copy: the engine writes into its buffer again
    return undefined;
  };
  w.setTimeout(() => { on = false; w.__s2364late = q.length; for (const [s, d] of q) send.call(s, d); }, ms);
  return 1;
}
export const LATE_MS = 1_000;
async function sameMoment(ctx, P) {
  const S = SHARN;
  const { cs: [a, b], boot } = await P.setup('both before her, the question open', async () => {
    const all = await players(ctx, P, 's64both', S.cell), spot = besideNpc(S.cell, S.at);
    await Promise.all(all.cs.map((c, i) => goTo(ctx, c, spot, 'beside her', { via: S.via, i })));
    for (const c of all.cs) await c.waitFor(standingExpr(S.who), LONG, `${c.name} sees ${S.who}`);
    for (const c of all.cs) { await stageByHook(ctx, c, S.quest, S.open, 'her errand is played in s1100'); if (await countOf(c, S.gives)) throw new Error(`${c.name} has her notes already`); }
    await partyUp(ctx, all.cs[0], [[all.cs[1], 's64both-b']]);
    for (const c of all.cs) {
      const r = await converse(ctx, c, S.who, [], { keepOpen: true });
      if (!(r.topics ?? []).includes(S.topic)) { await goodbye(c); await teachTopic(c, S.topic); await converse(ctx, c, S.who, [], { keepOpen: true }); }
    }
    return all;
  });
  await P.setup('both ask', async () => {
    await b.eval(`(${holdBack})(window, ${LATE_MS})`);
    await Promise.all([a, b].map((c) => pickTopic(c, S.topic, { expectInfo: S.info })));
    for (const c of [a, b]) await reaches(c, S.quest, S.done, `her "${S.topic}"`);
    await ctx.sleep(12_000); // the longest the server waits for a page's own word
    for (const c of [a, b]) await goodbye(c).catch(() => {});
  });
  const about = (e) => srvEvents(ctx, e, 1e9).filter((x) => low(x.questId) === S.quest && x.index === S.done).map((x) => x.to);
  const credited = about('quest.party_credit_item'), own = about('quest.party_credit_own_line');
  ctx.log(`   credited with the other's step: ${credited.join(', ') || 'nobody'}; had it from their own line: ${own.join(', ') || 'nobody'}; ${await b.eval('window.__s2364late')} messages of B's came late`);
  const once = async (c, when) => { const n = await countOf(c, S.gives); if (n !== 1) P.fault(`${when}, ${c.name} has ${n} of her notes`); };
  for (const c of [a, b]) await once(c, 'afterwards');
  for (const [c, x] of [[a, 'a'], [b, 'b']]) {
    await heard(c);
    const again = await P.setup(`${x.toUpperCase()} logs in again`, async () => { P.off(c); await c.close(); await ctx.sleep(3_000); const y = await joinFresh(ctx, `s64both-${x}`, boot); P.on(y); return y; });
    await once(again, 'after a new login');
  }
  if (!credited.length) throw new Unjudged("the server credited neither with the other's step");
}

const OTHERS = { 272201: atOnce, 290601: recharging, 335801: sameMoment };
export const PARTS = Object.fromEntries([...ORDER, ...EXTRA].map((n) => [n, OTHERS[n] ?? ((ctx, P) => trade(ctx, P, n))]));
export const LOOKS = { ...Object.fromEntries([189901, 189902].map((n) => [n, [[], [SHOP.who], /dropped_barter|barter|container\.(refused|op)/i]])),
  272201: [[], [], /object\.|open_takes|inventory|world\.take/i], 290601: [[], [KHARGOL], /item_?state|charge|hit on peer/i], 335801: [[SHARN.quest], [SHARN.who], /party_credit|owed|dialogue/i] };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  if (!process.env.S2364_ONLY) leftOut(ctx, tree.EXTRA, NEEDS);
  await playParts(ctx, { id: 's2364', PARTS, CLAIMS, LIMIT_MS, LOOKS }, wantedOf(process.env.S2364_ONLY, ORDER, EXTRA));
}
