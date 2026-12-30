// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2404: HALF AN ANSWER TO A TRADE, AND THE LINE DROPS (OT3-3523, finding 2515). For after 1 January.
//   251501  A buys two things from Arrille in one trade. B has bought one of them a moment before, and A's window does not know it yet: the server gives A the one and refuses the other. A's page hears the first of
//           the two answers and nothing more; the line drops and the same page is back.
//           WANTED: A has the thing that was granted and has paid for that one alone; the other one is with B alone. The same in the server's record.
// CONTROL, by reading. ON AN IMAGE OF 1 JANUARY (without the mend 2515) red with one word: "paid for what was refused": neither the thing nor its price.
//   On the Christmas images it depends on which answer came first (the log: "heard first"). The refusal: red with the same one word, a control as well. The grant: red for ANOTHER fault, finding 2163,
//   "A has what was refused" (B has it as well), which says nothing about this mend.
//   "granted, and not paid for" or "paid N" is no known fault: read the page's line "[mp] barter settled".
// WHICH HALF IS HEARD is the order the page says them in; the log has it. Both are this fault, and both must come out the same.
// NOT JUDGED: the trade was not two moves with one refusal in it; both answers were heard, or none; the page did not come back on its session.
// SEAMS (logged): the goods and the gold by give:; A's page does not hear of B's purchase (each word of the server with that thing's name in it is left out until the offer, a slow line).
// NOT PLAYED: a trade of which nothing was heard, a sale refused, a second drop, a page loaded anew (the Lua runner, "finding 2515"; saidno2515.test.ts). Arrille's purse is printed, not judged.
// RETAIL DATA, phase tables, managed peer, TEST_HOOKS. About 6 minutes, a guess from s2207 and s2364. Unrun at commit time. Pinned by server/test/s2404plan.test.ts.
import { buy, offer, openService, sell, talkTo } from './_dialogue.mjs';
import { LONG, STEP, give } from './_journey.mjs';
import { standingExpr } from './_phase.mjs';
import { seam } from './_trib.mjs';
import { sameBack } from './_deadline.mjs';
import { heard, listed, packOf, recordNow } from './_pack.mjs';
import { Unjudged, inTree, ofPlayer, players, runParts, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const CLAIMS = { 251501: 'of a trade that was half granted, half heard and cut off, the granted half is paid for, and no more' };
export const NEEDS = { 251501: ['openmw/files/data/scripts/mp/objects.lua', 'function objects.barterMove('] };
export const { ORDER, EXTRA } = inTree([251501], NEEDS);
export const LIMIT_MS = { 251501: 13 * 60_000 };
export const SHOP = { cell: "Seyda Neen, Arrille's Tradehouse", who: 'arrille' };
/** Only B brings them (s2207plan.test.ts: neither is in the shop), and the refused one costs about twice the other. */
export const GRANTED = 'misc_dwrv_goblet00', REFUSED = 'misc_dwrv_pitcher00'; // no quest items (artifact10 and artifact30 are): the server lets nobody sell those, OT3-178
export const LOOKS = { 251501: [[], [SHOP.who], /barter|merchant_gold|containment|conn\.close|outbox/] };
const PILE = 'gold_100', PILES = { a: 8, b: 6 };

/** Runs in the page: keeps the words of every answer to a move, for the reason of a refusal (w.__s2404b). */
export function answersKept(w) {
  const s = w.__omwSock, kept = w.__s2404b = [];
  if (!s || typeof s.onmessage !== 'function') return 'no open socket';
  const hear = s.onmessage;
  s.onmessage = function (e) {
    if (typeof e.data !== 'string') {
      const u = e.data instanceof ArrayBuffer ? new Uint8Array(e.data) : new Uint8Array(e.data.buffer, e.data.byteOffset, e.data.byteLength);
      let all = '';
      for (let i = 7; i < u.length && i < 600; i++) all += u[i] >= 32 && u[i] < 127 ? String.fromCharCode(u[i]) : ' ';
      if (all.startsWith('ContainerOpResult')) kept.push(all.replace(/ +/g, ' '));
    }
    return hear.call(this, e);
  };
  return 'ok';
}
/** Runs in the page: its socket hears nothing that names `item`, but the answers to its moves; of those the first after its first move, and then it neither hears nor says anything.
 *  w.__s2404: how many moves were `sent`, and the answers that came ({ refused, heard }). 'ok', or why not. Event frames: u16 type, u32 seq, u8 length, name. */
export function halfHeard(w, item) {
  const s = w.__omwSock;
  if (!s || s.readyState !== 1 || typeof s.onmessage !== 'function') return 'the page has no open socket in __omwSock';
  const hear = s.onmessage, send = s.send, r = w.__s2404 = { sent: 0, left: 0, cut: false, answers: [] };
  const read = (d) => {
    if (typeof d === 'string') return { name: '', rest: d.toLowerCase() };
    const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength), at = 7 + (u[6] ?? 0);
    let rest = '';
    for (let i = at; i < u.length; i++) rest += String.fromCharCode(u[i]);
    return { name: String.fromCharCode(...u.slice(7, at)), rest: rest.toLowerCase() };
  };
  s.onmessage = function (e) {
    const f = read(e.data);
    if (f.name === 'ContainerOpResult' && r.sent) {
      r.answers.push({ refused: f.rest.includes('reason'), heard: !r.cut });
      if (r.cut) return undefined;
      r.cut = true;
      return hear.call(this, e);
    }
    if (r.cut) return undefined;
    if (f.rest.includes(item)) { r.left++; return undefined; }
    return hear.call(this, e);
  };
  s.send = function (d) {
    if (r.cut) return undefined;
    if (read(d).name === 'ContainerOpRequest') r.sent++;
    return send.call(this, d);
  };
  return 'ok';
}
/** Whether it was the trade this is about. null = yes, else why not. */
export function notThis({ sent, answers }) {
  if (sent !== 2 || answers.length !== 2) return `${sent} moves were said and ${answers.length} answered, not two`;
  if (answers.filter((x) => x.refused).length !== 1) return `${answers.filter((x) => x.refused).length} of the two moves were refused, not one`;
  return answers[0].heard && !answers[1].heard ? null : 'not one of the two answers was heard';
}
/** `price`: what the window showed for each ({ granted, refused }); `gold0`: before the trade; `page`, `record`: { granted, refused, gold } afterwards; `b`: how many of the refused thing B has. null = as it should be. */
export function judgeTrade({ price, gold0, page, record, b }) {
  const off = [], near = 3 + 0.02 * (price.granted + price.refused), is = (x, y) => Math.abs(x - y) <= near, paid = gold0 - page.gold;
  if (page.refused || record.refused) off.push(`A has what was refused (${page.refused} in the pack, ${record.refused} in the record)`);
  if (page.granted !== 1 || record.granted !== 1) off.push(`the granted thing is ${page.granted} times in the pack and ${record.granted} times in the record`);
  if (is(paid, price.granted + price.refused)) off.push(`paid for what was refused: ${paid} gold, ${price.granted} wanted`);
  else if (is(paid, 0)) off.push(`granted, and not paid for: ${paid} gold, ${price.granted} wanted`);
  else if (!is(paid, price.granted)) off.push(`paid ${paid} gold, ${price.granted} wanted`);
  if (record.gold !== page.gold) off.push(`${record.gold} gold in the record, ${page.gold} in the pack`);
  if (b !== 1) off.push(`B has ${b} of what B bought`);
  return off.join('; ') || null;
}
const three = (p) => ({ granted: p[GRANTED] ?? 0, refused: p[REFUSED] ?? 0, gold: p.gold_001 ?? 0 });
const has = (ctx, c, pred, ms = STEP) => until(ctx, async () => pred(three(await packOf(c))), ms);

export const PARTS = {
  251501: async (ctx, P) => {
    const { a, b } = await P.setup('two in the shop, and what B sold there', async () => {
      const { cs: [c, d] } = await players(ctx, P, 's2404', SHOP.cell);
      for (const x of [c, d]) await x.waitFor(standingExpr(SHOP.who), LONG, `${x.name} sees ${SHOP.who}`);
      seam(ctx, c, `${PILES.a * 100} gold for A, ${PILES.b * 100} and one ${GRANTED} and one ${REFUSED} for B, by give:`);
      for (let i = 0; i < PILES.a; i++) await c.cmd(`give:${PILE}`);
      for (let i = 0; i < PILES.b; i++) await d.cmd(`give:${PILE}`);
      for (const id of [GRANTED, REFUSED]) await give(ctx, d, id);
      if (!await has(ctx, c, (p) => p.gold >= PILES.a * 100) || !await has(ctx, d, (p) => p.gold >= PILES.b * 100)) throw new Error('the gold did not arrive');
      await ctx.sleep(2_000);
      await heard(d); // s442: a sale before the server has the goods is refused
      await talkTo(ctx, d, SHOP.who, { side: Math.PI / 2 });
      await openService(d, 'Barter');
      await ctx.sleep(3_000); // the server's list of his goods is in
      for (const id of [GRANTED, REFUSED]) await sell(d, id);
      const hook = await d.eval(`(${answersKept})(window)`);
      const sold = await offer(d);
      await ctx.sleep(12_000); // every answer and the purse
      await heard(d);
      const left = three(await packOf(d));
      if (left.granted || left.refused) throw new Error(`B did not sell them: ${JSON.stringify(left)}; the offer ${JSON.stringify(sold)}; answers (${hook}) ${await d.eval('JSON.stringify(window.__s2404b||null)')}`);
      return { a: c, b: d };
    });
    const { gold0, price } = await P.setup('B is faster, and the line of A drops at the first answer', async () => {
      await heard(a);
      const g = three(await packOf(a)).gold;
      await talkTo(ctx, a, SHOP.who, { side: 0 });
      const { purse } = await openService(a, 'Barter');
      await ctx.sleep(3_000); // the server's list of his goods is in
      const p = { granted: -(await buy(a, GRANTED)).price, refused: -(await buy(a, REFUSED)).price };
      if (!(p.granted > 0 && p.refused > p.granted)) throw new Error(`the prices are ${JSON.stringify(p)}`);
      const ok = await a.eval(`(${halfHeard})(window, ${JSON.stringify(REFUSED)})`);
      if (ok !== 'ok') throw new Error(String(ok));
      const again = await openService(b, 'Barter', { allowFail: true });
      if (!again.ok) { await talkTo(ctx, b, SHOP.who, { side: Math.PI / 2 }); await openService(b, 'Barter'); }
      await ctx.sleep(1_500);
      await buy(b, REFUSED);
      await offer(b);
      if (!await has(ctx, b, (x) => x.refused === 1)) throw new Error('B did not get it');
      await heard(b);
      await ctx.sleep(1_500); // and it stayed with B: the server has granted it
      if (three(await packOf(b)).refused !== 1) throw new Error('B lost it again');
      const idWas = Number(await a.eval('window.omw.state.playerId'));
      await offer(a);
      const facts = async () => JSON.parse(await a.eval('JSON.stringify(window.__s2404)'));
      await until(ctx, async () => (await facts()).answers.length >= 2, 6_000, 100); // the page hangs up by itself after 12 s
      const f = await facts(), why = notThis(f);
      ctx.log(`   ${JSON.stringify(f)}; heard first: ${f.answers[0]?.refused ? 'the refusal' : 'the grant'}; ${JSON.stringify(p)} shown, ${g} gold before, ${SHOP.who}'s purse ${purse}`);
      if (why) throw new Unjudged(why);
      const how = await sameBack(a, idWas);
      if (how !== 'resume') throw new Unjudged(`the page came back by "${how}", not on its session`);
      return { gold0: g, price: p };
    });
    const now = await P.setup('what A has afterwards', async () => {
      await ctx.sleep(25_000); // past the 10 s the page waits for an answer: a price given back late, or twice
      const doc = await recordNow(ctx, a), page = three(await packOf(a));
      return { price, gold0, page, record: three(listed(doc.inventory)), b: three(await packOf(b)).refused };
    });
    ctx.log(`   ${JSON.stringify(now)}; ${a.logMatches(/\[mp\] barter settled/).slice(-1)[0] ?? 'the page settled nothing'}`);
    ofPlayer(ctx, P, 251501, a, judgeTrade(now), `one thing for ${now.gold0 - now.page.gold} gold, shown at ${price.granted}; the other one is with B alone, and A did not pay for it`);
  },
};

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2404', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2404_ONLY);
