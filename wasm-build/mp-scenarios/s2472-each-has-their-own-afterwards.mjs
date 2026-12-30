// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2472: AFTER AN EXCHANGE EACH HAS WHAT IS THEIRS, for the server and on both pages (OT3-3522, OT3-2389; findings 2514 and 1118, their second parts). s2397 plays the first part of 2514.
//   251402  two players and three things; afterwards each thing is in one place, also after the server was started anew.
//   111801  one of three potions is drunk; at the next login there are two.
// CONTROLS, else NOT JUDGED: a thing that was in no exchange is where it was laid (251402); the exchange itself is on both records, and the page counted two potions before it was left (111801).
// NOT JUDGED: the moment was missed; the log says which.
// SEAMS (logged): give:, PositionCell, the trade by its hooks as in s463, use:, and those of s2397.
// The mends need the server AND the engine: both images from one tree. RETAIL DATA, phase tables, managed peer, TEST_HOOKS. About 8 and 5 minutes, guesses. Unrun at commit time. server/test/s2472plan.test.ts.
import { SCRIPT_CLASSES_RULES, acctName, srvEvents } from './_phase.mjs';
import { LONG, STEP, countOf, countUntil, give, rejoinedAfter, trade } from './_journey.mjs';
import { fallSilent } from './_deadline.mjs';
import { scriptMove } from './_contract.mjs';
import { STORY_RULES } from './_story.mjs';
import { seam } from './_trib.mjs';
import { Unjudged, inTree, ofPlayer, players, runParts, tablesEnv, until } from './_parts.mjs';
import { HOUSE, KEEPER, onPageChest } from './s2191-loot-on-a-dead-line.mjs';
import { BARREL, BOTTLE, COIN, cellDoc, inPack, inRow, written } from './s2397-a-put-survives-a-dropped-line.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const CLAIMS = { 251402: 'after an exchange and a new start of the server each thing is in one place', 111801: 'what was used up after an exchange is used up at the next login' };
export const NEEDS = { 251402: ['server/src/core/trade.ts', 'private withHanding(charId: string, items: Item[])'], 111801: ['openmw/files/data/scripts/mp/identity.lua', 'snap.applies = identity.applied and'] };
export const { ORDER, EXTRA } = inTree([251402, 111801], NEEDS);
export const LIMIT_MS = { 251402: 20 * 60_000, 111801: 14 * 60_000 };
const LINES = /trade\.|unowned_put|outbox\.gap|conn\.close|server\.(stop|start)|state\.acquired/;
export const LOOKS = { 251402: [[], [KEEPER], LINES], 111801: [[], [KEEPER], LINES] };

export const POTION = 'p_restore_health_s', HAD = 3;
/** Of 111801, in ms after the page's answer: the potion, the end. The server's own wait is 2,500. */
export const USE_AT = 700, GONE_AT = 2_100, HOLD = 2_500;

/** Two bottles, one handed over: null = B has one, and A has the other in the pack or in the barrel. `a`, `b`, `chest`: { record, page }. */
export function judgeBottles({ a, b, chest }) {
  const off = [['the server', 'record'], ['the pages', 'page']].filter(([, k]) => b[k] !== 1 || a[k] + (chest[k] ?? 0) !== 1)
    .map(([who, k]) => `${who}: ${a[k] + b[k] + (chest[k] ?? 0)} of 2 bottles (${a[k]} with A, ${chest[k] ?? 'no word'} in the barrel, ${b[k]} with B)`);
  return off.length ? `wanted one with each; ${off.join('; ')}` : null;
}
/** The coin that was in no exchange: null = it is there once. */
export function judgeCoin({ pack, chest }) {
  const off = ['record', 'page'].filter((k) => pack[k] + (chest[k] ?? 0) !== 1).map((k) => `${k}: ${pack[k]} in the pack, ${chest[k] ?? 'no word'} in the barrel`);
  return off.length ? `the coin that was in no exchange is not there once (${off.join('; ')})` : null;
}
/** Whether 251402's moment was hit: null, or why not. */
export function missed({ done, stopped, had, phase, moved, waiting, asked, gap, same }) {
  if (!done) return 'the server did not settle the exchange';
  if (had !== 2 || phase === 'end') return `the page had heard of it (${had} bottles, "${phase}")`;
  if (!moved) return 'the things did not move';
  if (!(waiting >= 1)) return `nothing waited for the line (${waiting})`;
  if (!stopped || Date.parse(stopped.ts) < Date.parse(done.ts)) return 'the server did not end after it';
  if (asked && Date.parse(asked.ts) < Date.parse(stopped.ts)) return 'the server had heard of the move before it ended';
  if (gap) return `the server heard a later word first (${gap.name})`;
  return same ? null : 'the page was loaded anew';
}
/** Whether 111801's was: `packs` = when the page declared its pack, `had` = its own last count, `drunk` = when that first was one less, `gone` = when it left; ms after its answer. */
export function late({ packs, had, drunk, gone }) {
  if (!(gone > 0)) return 'the page did not note when it left';
  if (had !== HAD - 1 || !(drunk > 0)) return `the page counted ${had} potions before it was left`;
  if (gone >= HOLD) return `the page was left only ${gone} ms after its answer`;
  return packs.some((t) => t >= drunk && t < gone) ? null : `the page declared no pack between the potion, gone at ${drunk}, and its end (${packs.join(', ') || 'none'})`;
}

/** Runs in the page: from its answer to the exchange on, all by its own clock. What it did stays in sessionStorage.s2472. */
export function lastSeconds(w, potion, left, useAt, goneAt) {
  const send = w.WebSocket.prototype.send, note = { packs: [], had: null, drunk: 0, gone: 0 };
  let t0 = 0;
  const ms = () => Math.round(w.performance.now() - t0);
  w.__s2472 = 1;
  w.sessionStorage.removeItem('s2472');
  w.WebSocket.prototype.send = function (d) {
    const r = send.call(this, d);
    if (typeof d === 'string') return r;
    const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
    if (u.length < 7) return r;
    const name = String.fromCharCode(...u.slice(7, 7 + u[6]));
    if (t0 && name === 'PlayerInventory') note.packs.push(ms());
    if (!t0 && name === 'TradeApplied') {
      t0 = w.performance.now();
      w.omw.state.countOf = '';
      w.setTimeout(() => { w.omw.send(`use:${potion}`, 5_000); }, useAt);
      w.setInterval(() => { // a pack sent before the count went down is the exchange's own
        const m = /=(-?\d+)$/.exec(String(w.omw.state.countOf || ''));
        if (m) note.had = Number(m[1]);
        if (note.had === left && !note.drunk) note.drunk = ms();
        w.omw.send(`countof:${potion}`, 5_000);
      }, 50);
      w.setTimeout(() => {
        note.gone = ms();
        w.sessionStorage.setItem('s2472', JSON.stringify(note));
        w.__omwAllowLeave = true;
        w.location.reload();
      }, goneAt);
    }
    return r;
  };
  return 1;
}

const ask = async (c, cmd, key) => {
  await c.eval(`window.omw.state[${JSON.stringify(key)}] = null; 1`);
  await c.cmd(cmd);
  await c.waitFor(`typeof window.omw.state[${JSON.stringify(key)}] === "string"`, 15_000, `${cmd} is answered`);
  return String(await c.eval(`window.omw.state[${JSON.stringify(key)}]`));
};
const card = async (c) => JSON.parse(await c.eval('window.omw.state.trade||"{}"'));
const settled = (c) => c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', STEP, `${c.name}: the server has everything`);
const redials = async (c) => Number(await c.eval('window.omw.state.reconnectTotal||0'));
/** The server's lines of `event` since `t0`. */
const sinceOf = (ctx, t0) => (event, pred = () => true) => srvEvents(ctx, event, 1e9).find((x) => Date.parse(x.ts) >= t0 && pred(x));
const ofBoth = (a) => (x) => [x.a, x.b].some((y) => String(y).toLowerCase() === a.name.toLowerCase());

/** `things` ([id, n]) for A, none of them with either before, and the server's record says so. */
async function stock(ctx, a, b, things) {
  for (const c of [a, b]) for (const [id] of things) if (await countOf(c, id)) throw new Unjudged(`${c.name} had a ${id} before`);
  seam(ctx, a, `${things.map(([id, n]) => `${n} ${id}`).join(', ')} by give:`);
  for (const [id, n] of things) await give(ctx, a, id, n);
  if (!await until(ctx, async () => { const d = await written(ctx, a); return d && things.every(([id, n]) => inPack(d, id) === n); }, 30_000)) throw new Unjudged("the server's record of the pack is not as it should be before the start");
  await settled(a);
}
/** Both have locked A's offer; nobody has said the last yes. */
async function locked(ctx, a, b, tag, id) {
  const stop = new Error('both have locked');
  await trade(ctx, a, b, acctName(ctx, `${tag}-a`), acctName(ctx, `${tag}-b`), [{ id, n: 1 }], [], { between: () => { throw stop; } }).catch((e) => { if (e !== stop) throw e; });
}
/** A has said the last yes, and B's page knows it. */
async function saysYes(ctx, a, b) {
  await a.cmd('social:TradeConfirm:');
  if (!await until(ctx, async () => Number((await card(b)).theirStage) === 2, 10_000, 200)) throw new Unjudged("A's last yes did not reach the server");
}

export const PARTS = {
  async 251402(ctx, P) {
    const { a, b } = await P.setup('two players, two bottles and a coin', async () => {
      const { cs: [a, b] } = await players(ctx, P, 'anew', HOUSE);
      await scriptMove(ctx, a, KEEPER, `Player->PositionCell ${BARREL.at.x} ${BARREL.at.y} ${BARREL.at.z} 0 "${HOUSE}"`, /canodia/i, `before ${BARREL.id}`);
      await stock(ctx, a, b, [[BOTTLE, 2], [COIN, 1]]);
      return { a, b };
    });
    const t0 = Date.now(), since = sinceOf(ctx, t0), hers = (x) => String(x.player).toLowerCase() === a.name.toLowerCase();
    await P.setup('the exchange, and a new start of the server', async () => {
      await locked(ctx, a, b, 'anew', BOTTLE);
      if (await ask(a, `chest:adopt:${BARREL.id}`, 'chestAdopted') === 'none') throw new Unjudged(`${BARREL.id} is not here`);
      await a.cmd('chest:open');
      await ctx.sleep(3_000);
      for (const id of [BOTTLE, COIN]) if (onPageChest(await ask(a, `contstates:chest:${id}`, 'contStates'), id) !== 0) throw new Unjudged(`a ${id} is in the barrel already`);
      await settled(a);
      await saysYes(ctx, a, b);
      await a.eval('window.__s2472 = 1');
      seam(ctx, a, "A's line is silent both ways, and the socket stays open");
      await fallSilent(a);
      await b.cmd('social:TradeConfirm:');
      const done = await until(ctx, () => since('trade.done', ofBoth(a)), 5_000, 100);
      const facts = { done, had: await countOf(a, BOTTLE), phase: (await card(a)).phase };
      facts.moved = true;
      for (const id of [BOTTLE, COIN]) facts.moved = /=moved:/.test(await ask(a, `chest:put:${id}`, 'chestPut')) && facts.moved;
      await until(ctx, async () => (facts.waiting = Number(await a.eval('window.omw.state.outboxDepth||0'))) >= 2, 4_000, 200);
      await settled(b);
      const [ra, rb] = [await redials(a), await redials(b)], back = ctx.serverRestart({ downMs: 6_000 });
      back.catch(() => {});
      if (!await until(ctx, () => since('server.stop'), 60_000, 200)) throw new Unjudged('the server did not stop in the ordinary way');
      await a.eval('window.__omwMute = false; 1');
      await back;
      await rejoinedAfter(ctx, a, ra, 'new start');
      await rejoinedAfter(ctx, b, rb, 'new start');
      for (const c of [a, b]) await c.waitFor('window.omw.state.baselineReady === "1"', LONG, `${c.name}: the pack is there again`);
      Object.assign(facts, { stopped: since('server.stop'), asked: since('world.unowned_put', hers), gap: since('outbox.gap', hers), same: await a.eval('window.__s2472 === 1') });
      ctx.log(`   ${JSON.stringify(facts)}; back by "${await a.eval('window.omw.state.authPath')}"`);
      const why = missed(facts);
      if (why) throw new Unjudged(why);
      await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 180_000, 'the house is simulated again');
      if (await ask(a, `chest:adopt:${BARREL.id}`, 'chestAdopted') === 'none') throw new Unjudged(`${BARREL.id} is not here any more`);
      await a.cmd('chest:open');
      await ctx.sleep(4_000);
    });
    const count = async () => {
      const [da, db] = [await written(ctx, a), await written(ctx, b)], row = await cellDoc(ctx);
      if (!da || !db) throw new Unjudged("the server's records were not written");
      const of = async (id) => ({ a: { record: inPack(da, id), page: await countOf(a, id) }, b: { record: inPack(db, id), page: await countOf(b, id) },
        chest: { record: inRow(row, BARREL.key, id), page: onPageChest(await ask(a, `contstates:chest:${id}`, 'contStates'), id) } });
      const bottles = await of(BOTTLE), coin = await of(COIN);
      return { bottles, coin: { pack: coin.a, chest: coin.chest } };
    };
    let c = await P.setup('the counts', async () => {
      let got = await count();
      for (const end = Date.now() + 75_000; Date.now() < end && (judgeBottles(got.bottles) || judgeCoin(got.coin)); await ctx.sleep(2_000)) got = await count(); // the room's row is written every 45 s
      ctx.log(`   ${JSON.stringify(got)}`);
      if (got.coin.chest.record === null) throw new Unjudged('the barrel has no row 75 s after it was opened again');
      return got;
    });
    if (!judgeBottles(c.bottles) && !judgeCoin(c.coin)) { c = await P.setup('the counts once more', async () => { await ctx.sleep(6_000); return await count(); }); ctx.log(`   6 s later: ${JSON.stringify(c)}`); }
    if (judgeCoin(c.coin)) throw new Unjudged(`${judgeCoin(c.coin)}: a fault of the line, not of the exchange`);
    ofPlayer(ctx, P, 251402, a, judgeBottles(c.bottles), 'one bottle with each of the two, for the server and on both pages');
  },

  async 111801(ctx, P) {
    const { a, b } = await P.setup('two players, three potions and a coin', async () => {
      const { cs: [a, b] } = await players(ctx, P, 'drunk', HOUSE);
      await stock(ctx, a, b, [[POTION, HAD], [COIN, 1]]);
      return { a, b };
    });
    await P.setup('the exchange, the potion, and the end of the page', async () => {
      const t0 = Date.now(), since = sinceOf(ctx, t0);
      await locked(ctx, a, b, 'drunk', COIN);
      await saysYes(ctx, a, b);
      seam(ctx, a, `use: ${POTION}, and the page is loaded anew, by its own clock`);
      await a.eval(`(${lastSeconds})(window, ${JSON.stringify(POTION)}, ${HAD - 1}, ${USE_AT}, ${GONE_AT})`);
      await b.cmd('social:TradeConfirm:');
      if (!await until(ctx, () => since('trade.done', ofBoth(a)), 10_000, 200)) throw new Unjudged('the server did not settle the exchange');
      await a.waitFor('window.__s2472 === undefined && !!window.omw && window.omw.state.state === "Joined"', 300_000, 'A is back with a new page');
      await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'the character is there');
      const note = JSON.parse(await a.eval('sessionStorage.getItem("s2472")') || '{"packs":[]}');
      ctx.log(`   the page: ${JSON.stringify(note)}`);
      const why = late(note);
      if (why) throw new Unjudged(why);
    });
    const { has, coins } = await P.setup('the counts', async () => {
      await countUntil(ctx, a, POTION, (n) => n > 0, STEP);
      await ctx.sleep(6_000);
      const [da, db] = [await written(ctx, a), await written(ctx, b)];
      if (!da || !db) throw new Unjudged("the server's records were not written");
      return { has: { record: inPack(da, POTION), page: await countOf(a, POTION) }, coins: [inPack(da, COIN), inPack(db, COIN)] };
    });
    ctx.log(`   potions ${JSON.stringify(has)}, coins ${coins.join(' and ')}`);
    if (coins[0] !== 0 || coins[1] !== 1) throw new Unjudged('the exchange itself is not on both records');
    ofPlayer(ctx, P, 111801, a, has.record === HAD - 1 && has.page === HAD - 1 ? null : `one of ${HAD} potions was drunk, and after the next login there are ${has.record} on the record and ${has.page} on the page`, `${HAD - 1} potions after the next login`);
  },
};

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2472', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2472_ONLY);
