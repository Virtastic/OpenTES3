// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2412: THINGS ON A DYING LINE. Four mends of the release of Christmas 2026 that no scenario played. One player at a time, two for 149601; S2412_ONLY=189001 plays only that part.
//   65601  (656, OT3-2002) A is hardly in the world and opens a chest nobody has opened yet, before the simulator has the room. WANTED: the ring that lies in it is there, A can take it, and the server's
//          record has it once. It is the first part, for the chest is unopened only once.
//   189001 (1890, OT3-2932) A takes four things out of Arrille's basket, one after the other. Each time the line dies right after the page's FIRST word about the thing, whichever that is, and the same
//          page comes back. WANTED: each is there once, in the server's record and on the page.
//   200201 (2002, OT3-3124) A bottle lies on the floor and the server knows it. The line dies, and A takes it up with a click, the inventory open. WANTED: it is in the pack once, and not on the floor.
//          The steps are those of s2397, 251201 (laidAndTaken, `heard`): there the bottle is laid down on the dead line too.
//   149601 (1496, OT3-2785) A hands B 30 of 100 gold in a trade, and A's page does not hear that it is done. On the dead line A lays 50 on the ground, and the same page comes back.
//          WANTED: 20 in A's purse, 30 in B's, 50 on the ground, in the server's record and on both pages; then B picks the pile up and has 80.
// WHERE IT IS RED (by reading; no such build has been played). The four mends are in the release (40fbfa0f6) and in everything after it, so NO BUILD OF TODAY HAS TO BE RED.
//   65601  on 19ba0c228 (the commit before 67b9e8407), server image: the server never asks the simulator and believes the page's own list. The log line is "filled by the page's own list".
//   189001 on 35fc0e6ba (before a27d820d8), engine image: two of a thing whose first word was the gain. About every second one, so all four are right in one run of sixteen.
//   200201 on 103446ccf (before c202b3b4f), engine and server image: in the pack and on the floor.
//   149601 on d872a588c (before 9fdea8ed0), engine image: A has 70 in the purse and the 50 lie on the ground. The pile is named gold_025 there and was looked for as gold_001.
// NOT JUDGED, 65601: the chest had been opened before; the simulator had the room already when the page asked, did not have it for ten seconds, or did not answer
//   within 2.5 s; the server gave another reason. The server gives the room away 1.5 s or more after the login, and how often the page is first only a run can say: play it again. 189001: nothing was said about the thing; the page did not come back on its session.
//   200201: as 251201 says in s2397 (above all: no click of the trial took the bottle up). 149601: the trade was not settled, or A's page heard of it; the gold was not laid down, or not waiting for the line; a later word of
//   A's reached the server first (outbox.gap); the page did not come back on its session; the room's row was not written in 75 s.
// SEAMS (logged): chest:open and chesttake: move the thing as the window does, loot: opens the basket and moves them; the line made silent in the page (dieAfterWord, fallSilent), netdrop; give: and drop:.
//   149601: give:gold_100, the trade by its hooks as in s463, the pile by the script command Player->Drop (World::dropObjectOnGround, as the window), taken up by takenet:.
//   The click of 200201 is real, in a window of 1280 x 720 as in s2397.
// NOT PLAYED: money taken from a chest and laid down on one dead line, both refused (1496, the other half: Lua runner only); a book taken from its own window and a cup off a shelf (2002); the first 0.2 s after a chest is opened (1890, left open on purpose).
// RETAIL DATA, phase tables, managed peer, TEST_HOOKS. About 3, 5, 5 and 5 minutes, a guess. Unrun at commit time. Pinned by server/test/s2412plan.test.ts.
import { BOOT, SEYDA, acctName, srvEvents } from './_phase.mjs';
import { GOLD, LONG, STEP, countOf, countUntil, give, trade } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { fallSilent, sameBack } from './_deadline.mjs';
import { ask, heard, loose } from './_pack.mjs';
import { seam } from './_trib.mjs';
import { invCount, markAs, recordUntil } from './_systems.mjs';
import { Unjudged, low, ofPlayer, players, runParts, tablesEnv, until } from './_parts.mjs';
import { HOUSE, KEEPER, onPageChest } from './s2191-loot-on-a-dead-line.mjs';
import { BASKET, CELL as SHOP, TAKES } from './s2022-reload-right-after-a-brew-and-a-pickup.mjs';
import { CLOSET, cellDoc, inPack, judgeOnce, laidAndTaken, written } from './s2397-a-put-survives-a-dropped-line.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const windowSize = '1280,720';
export const timeoutMs = 40 * 60_000;
export const CLAIMS = {
  65601: 'a chest opened right after the login has its contents, and what is taken out of it is there once',
  189001: 'a thing taken out of a basket as the line dies is there once',
  200201: 'a thing picked up with the inventory open on a dead line is in the pack, and only there',
  149601: 'money laid on the ground on a dead line is out of the purse',
};
export const NEEDS = {}, ORDER = [65601, 189001, 200201, 149601], EXTRA = [];
export const LIMIT_MS = { 65601: 8 * 60_000, 189001: 10 * 60_000, 200201: 10 * 60_000, 149601: 10 * 60_000 };
export const LOOKS = { 65601: [[], [KEEPER], /container_seed|container_first|authority/], 189001: [[], ['arrille'], /container|outbox\.gap|conn\.close|item_acquired|silent_/], 200201: [[], [KEEPER], /object\.|outbox\.gap|conn\.close|silent_/],
  149601: [[], [KEEPER], /trade\.|object\.|outbox\.gap|redeclare|conn\.close|silent_/] };
export const FOUR = TAKES.filter((id) => ['chitin short bow', 'iron shortsword', 'iron club', 'iron longsword'].includes(id));
export const BASKET_AT = { x: 82, y: -100, z: 174 }, MARKED = 2412;
/** The frames that tell of a take or of a gain, and how long after the page's request an ask of the server is one that waited for the simulator (it looks every 250 ms). */
export const WORDS = ['ContainerOpRequest', 'PlayerItemAcquired', 'PlayerInventory'], WAITED_MS = 200;

/** Runs in the page: the first of `words` that names `id` goes out, and from then on this socket neither says nor hears anything; the next one does. w.__s2412word = the name of that frame.
 *  Event frames (NetManager::sendEvent): u16 type, u32 seq, u8 length, name. */
export function dieAfterWord(w, id, words) {
  const send = w.WebSocket.prototype.send;
  let armed = true;
  w.__s2412word = '';
  w.WebSocket.prototype.send = function (d) {
    if (this.__s2412dead) return undefined;
    const r = send.call(this, d);
    if (!armed || typeof d === 'string') return r;
    const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
    let text = '';
    for (let i = 7; i < u.length; i++) text += String.fromCharCode(u[i]);
    const name = text.slice(0, u[6]);
    if (!words.includes(name) || !text.toLowerCase().includes(id)) return r;
    armed = false;
    this.__s2412dead = true;
    this.onmessage = () => {};
    w.__s2412word = name;
    return r;
  };
  return 1;
}
/** Runs in the page: when the first frame named `name` went out (w.__s2412sent, ms of the clock). */
export function noteSent(w, name) {
  const send = w.WebSocket.prototype.send;
  w.__s2412sent = 0;
  w.WebSocket.prototype.send = function (d) {
    if (!w.__s2412sent && typeof d !== 'string') {
      const u = d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
      if (u.length >= 7 && String.fromCharCode(...u.slice(7, 7 + u[6])) === name) w.__s2412sent = Date.now();
    }
    return send.call(this, d);
  };
  return 1;
}
/** The server's lines about the chest that are another story than 656: the simulator is down, the thing is refused, or it is locked for this player. */
export const OTHER_WORDS = ['world.container_seed_not_holder', 'world.container_seed_refused', 'world.container_locked_for_viewer'];
/** 65601: `sent` = the page asked to open it, `asked` = the server asked the simulator (0 = never), `late` = the simulator did not answer in time, or nobody had the room for ten seconds: the server took the page's
 *  own list, `other` = the first of OTHER_WORDS it said, `ringOnPage` = the ring is in the chest on A's page (its own copy has it too: no proof by itself). { skip }, { fault }, or {} when the opening waited and came. */
export function judgeOpening({ sent, asked, late, other = null, ringOnPage }) {
  if (!sent) return { skip: 'the page never asked to open the chest' };
  if (other) return { skip: `the server said ${other}` };
  if (late) return { skip: 'the simulator was late, and the server took the page at its word' };
  if (!asked) return { fault: "the simulator was never asked: the chest was filled by the page's own list" };
  if (!ringOnPage) return { fault: 'the chest stayed shut or empty' };
  return asked - sent < WAITED_MS ? { skip: `the simulator had the room already (it was asked ${asked - sent} ms after the opening)` } : {};
}

/** 149601: what A has, hands over and lays down. */
export const PURSE = { had: 100, given: 30, laid: 50 };
/** Whether A handed the gold over without hearing of it and laid the pile down unheard. null = yes, else why not. `had`: gold on A's page after the settling, `left`: after the drop, `waiting`: the outbox. */
export function unheardPile({ done, closed, had, phase, left, waiting, gap }, P = PURSE) {
  if (!done) return 'the server did not settle the trade';
  if (!closed) return 'the session did not end';
  if (Date.parse(closed.ts) < Date.parse(done.ts)) return 'the line had gone before the trade was settled';
  if (had !== P.had || phase === 'end') return `the page heard that the trade was done (${had} gold, "${phase}")`;
  if (left !== P.had - P.laid) return `the gold was not laid down (${left} left of ${had})`;
  if (gap) return `the server heard a later word before the drop (${gap.name}), so it was never done`;
  return waiting >= 1 ? null : `the drop was not waiting for the line (${waiting})`;
}
/** Where the money is. `a`, `b`: { record, page } of the two purses, `floor`: { record: the money on the ground, page: the piles A or B sees there }. null = as wanted. */
export function judgePurse({ a, b, floor }, P = PURSE) {
  const mine = P.had - P.given - P.laid;
  const off = ['record', 'page'].filter((k) => a[k] !== mine || b[k] !== P.given || floor[k] !== (k === 'record' ? P.laid : 1))
    .map((k) => `${k === 'record' ? 'the server' : 'the pages'}: ${a[k]} with the giver, ${b[k]} with the other, ${k === 'record' ? `${floor[k]} on the ground` : `${floor[k]} pile(s)`}`);
  return off.length ? `wanted ${mine}, ${P.given} and one pile of ${P.laid}; ${off.join('; ')}` : null;
}
const PILE = /^gold_\d+$/;

export const PARTS = {
  async 65601(ctx, P) {
    const id = CLOSET.thing, mine = (x) => x.key === CLOSET.key, asks = () => srvEvents(ctx, 'world.container_seed_ask', 1e9).filter(mine);
    if (asks().length) throw new Unjudged('the chest has been opened before');
    const a = await P.setup('A is hardly in the room and opens the chest', async () => {
      const c = await ctx.launchClient('early-a', '', { ...BOOT, startCell: HOUSE, expectStuckLoading: true }); // else the harness waits for the loading screen to go, and by then the room is simulated
      P.on(c);
      seam(ctx, c, `${CLOSET.id} opened by chest:open, at once`);
      await c.eval(`(${noteSent})(window, 'ContainerOpen')`);
      await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(low(HOUSE))}`, 15_000, 'A starts in the house');
      if (!await until(ctx, async () => await ask(c, `chest:adopt:${CLOSET.id}`, 'chestAdopted') !== 'none', 10_000, 100)) throw new Unjudged(`${CLOSET.id} is not here`);
      await c.cmd('chest:open');
      return c;
    });
    const inChest = async () => onPageChest(await ask(a, `contstates:chest:${id}`, 'contStates'), id), said = (e) => srvEvents(ctx, e, 1e9).some(mine);
    const facts = async (ringOnPage) => ({ sent: Number(await a.eval('window.__s2412sent||0')), asked: asks().length ? Date.parse(asks()[0].ts) : 0, late: said('world.container_seed_timeout'), other: OTHER_WORDS.find(said) ?? null, ringOnPage });
    await until(ctx, () => asks().length > 0 || said('world.container_seed_timeout'), 15_000, 200);
    const there = await until(ctx, async () => await inChest() === 1, 20_000, 500), seen = await facts(there);
    ctx.log(`   ${JSON.stringify(seen)}; ${seen.asked ? `the simulator was asked ${seen.asked - seen.sent} ms after the opening` : 'the simulator was not asked'}`);
    if (!seen.asked && srvEvents(ctx, 'object.out_of_reach', 1e9).some((x) => JSON.stringify(x).includes('ContainerOpen'))) throw new Unjudged('the server did not know yet where A is, and dropped the opening');
    const { skip, fault } = judgeOpening(seen);
    if (skip) throw new Unjudged(skip);
    if (fault) P.fault(fault);
    const took = await ask(a, `chesttake::${id}*`, 'chestTakeAll');
    if (took !== `${id}=1`) P.fault(`A cannot take the ring out (${took})`);
    await ctx.sleep(3_000);
    await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'the journal is there');
    await markAs(a, MARKED);
    await heard(a);
    const has = (d) => !!d && invCount(d, id) === 1, page = await countUntil(ctx, a, id, (n) => n === 1, STEP), left = await inChest();
    const doc = await recordUntil(ctx, MARKED, has), after = judgeOpening(await facts(there)); // the word that nobody answered comes 2.5 s after the question
    if (after.skip) throw new Unjudged(after.skip);
    ofPlayer(ctx, P, 65601, a, judgeOnce('the page', { pack: page, chest: left }) ?? (has(doc) ? null : `the server's record of the pack has ${invCount(doc, id)}`), 'the ring is in the pack, once');
  },

  async 189001(ctx, P) {
    const { cs: [a] } = await P.setup('one player beside the basket', async () => {
      const r = await players(ctx, P, 'basket', SHOP, 1);
      await snapTo(ctx, r.cs[0], BASKET_AT, { cell: SHOP, within: 250, what: 'the basket' });
      seam(ctx, r.cs[0], `things out of ${BASKET} by the loot: hook, which opens it and moves them as the window does`);
      return r;
    });
    const wrong = [], words = [];
    for (const [i, id] of FOUR.entries()) {
      const word = await P.setup(`${id}, and the line dies`, async () => {
        if (await countOf(a, id)) throw new Unjudged(`A has a ${id} already`);
        await heard(a);
        await ctx.sleep(1_000 + 70 * i); // the page looks on two beats of a quarter of a second: another place on them each time
        const idWas = Number(await a.eval('window.omw.state.playerId'));
        await a.eval(`(${dieAfterWord})(window, ${JSON.stringify(id)}, ${JSON.stringify(WORDS)})`);
        await a.cmd(`loot:${BASKET}:${id}`);
        await a.waitFor('window.__s2412word !== ""', 12_000, `the page said something about the ${id}`);
        await ctx.sleep(2_500); // what else it says is lost
        const said = await a.eval('window.__s2412word'), path = await sameBack(a, idWas);
        if (path !== 'resume') throw new Unjudged(`the page came back by "${path}", not on its session`);
        await heard(a);
        await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', LONG, 'the shop is simulated');
        if (await ask(a, `chest:adopt:${BASKET}`, 'chestAdopted') === 'none') throw new Unjudged(`${BASKET} is not here any more`);
        await a.cmd('chest:open');
        await ctx.sleep(5_000);
        return said;
      });
      const count = await P.setup(`${id} counted`, async () => {
        const doc = await written(ctx, a);
        if (!doc) throw new Unjudged("the server's record was not written");
        return { record: inPack(doc, id), pack: await countOf(a, id), chest: onPageChest(await ask(a, `contstates:chest:${id}`, 'contStates'), id) };
      });
      ctx.log(`   ${id}: the only word the server heard was ${word}; ${JSON.stringify(count)}`);
      words.push(word);
      const off = judgeOnce('the page', count) ?? (count.record === count.pack ? null : `the server has ${count.record} in the pack, the page ${count.pack}`);
      if (off) wrong.push(`${id} (${word}): ${off}`);
    }
    const early = words.filter((x) => x !== WORDS[0]).length;
    if (early) ctx.log(`   NOTE: ${early} of ${words.length} gains were told before the take: this build has not the mend of 1890, or the take fell into the gap it leaves open, right after an opening`);
    ofPlayer(ctx, P, 189001, a, wrong.join('; ') || null, `${words.length} things, each there once`);
  },

  200201: (ctx, P) => laidAndTaken(ctx, P, 200201, true),

  async 149601(ctx, P) {
    const { cs: [a, b] } = await P.setup('two players in the house', () => players(ctx, P, 'purse', HOUSE)), names = [acctName(ctx, 'purse-a'), acctName(ctx, 'purse-b')];
    const piles = async (c) => Object.entries(await loose(c)).filter(([, id]) => PILE.test(id)).map(([n]) => n);
    await P.setup('a purse of 100', async () => {
      for (const c of [a, b]) if (await countOf(c, GOLD) || (await piles(c)).length) throw new Unjudged(`${c.name} has gold already, or some lies here`);
      seam(ctx, a, '100 gold by give:');
      await give(ctx, a, GOLD, 1, 'give:gold_100');
      if (await countUntil(ctx, a, GOLD, (n) => n === PURSE.had, 10_000) !== PURSE.had) throw new Unjudged('the 100 gold did not land in the purse');
      if (!await until(ctx, async () => { const d = await written(ctx, a); return d && inPack(d, GOLD) === PURSE.had; }, 30_000)) throw new Unjudged("the server's record of the purse is not 100 before the start");
      await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'the server has everything');
    });
    const t0 = Date.now(), since = (e, pred = () => true) => srvEvents(ctx, e, 1e9).find((x) => Date.parse(x.ts) >= t0 && pred(x)), hers = (x) => low(String(x.player)) === low(a.name);
    const card = async (c) => JSON.parse(await c.eval('window.omw.state.trade||"{}"')), idWas = Number(await a.eval('window.omw.state.playerId'));
    await P.setup('the trade is settled, A does not hear it and lays 50 down, and the line goes', async () => {
      const locked = new Error('both have locked');
      await trade(ctx, a, b, ...names, [{ id: GOLD, n: PURSE.given }], [], { between: () => { throw locked; } }).catch((e) => { if (e !== locked) throw e; });
      await a.cmd('social:TradeConfirm:');
      if (!await until(ctx, async () => Number((await card(b)).theirStage) === 2, 10_000, 200)) throw new Unjudged("A's last yes did not reach the server");
      seam(ctx, a, "A's line is silent both ways, and the socket stays open");
      await fallSilent(a);
      await b.cmd('social:TradeConfirm:');
      const done = await until(ctx, () => since('trade.done', (x) => [x.a, x.b].some((y) => low(String(y)) === low(a.name))), 5_000, 100);
      if (!done) throw new Unjudged(unheardPile({}));
      await ctx.sleep(500);
      const facts = { done, had: await countOf(a, GOLD), phase: (await card(a)).phase }, depth = async () => Number(await a.eval('window.omw.state.outboxDepth||0')), before = await depth();
      seam(ctx, a, '50 gold on the ground by Player->Drop');
      await a.cmd(`mwscript:${KEEPER}:Player->Drop "${GOLD}" ${PURSE.laid}`);
      facts.left = await countUntil(ctx, a, GOLD, (n) => n === PURSE.had - PURSE.laid, 4_000);
      await until(ctx, async () => await depth() > before, 3_000, 200); // it is told when the pile is on the ground, a frame later
      facts.waiting = await depth() - before;
      const path = await sameBack(a, idWas);
      Object.assign(facts, { closed: since('conn.close', hers), gap: since('outbox.gap', hers) });
      ctx.log(`   ${JSON.stringify(facts)}; back by "${path}"`);
      const why = unheardPile(facts);
      if (why) throw new Unjudged(why);
      if (path !== 'resume') throw new Unjudged(`the page came back by "${path}", not on its session`);
    });
    const count = async () => {
      const [da, db] = [await written(ctx, a), await written(ctx, b)], placed = Object.values((await cellDoc(ctx))?.placed ?? {});
      if (!da || !db) throw new Unjudged("the server's records were not written");
      return { a: { record: inPack(da, GOLD), page: await countOf(a, GOLD) }, b: { record: inPack(db, GOLD), page: await countOf(b, GOLD) },
        floor: { record: placed.reduce((k, p) => k + (PILE.test(low(String(p.recordId))) ? Number(p.count ?? 1) : 0), 0), page: Math.max((await piles(a)).length, (await piles(b)).length) } };
    };
    let c = await P.setup('the counts', async () => {
      let got = await count();
      for (const end = Date.now() + 75_000; Date.now() < end && judgePurse(got); await ctx.sleep(2_000)) got = await count(); // the room's row is written every 45 s
      ctx.log(`   ${JSON.stringify(got)}`);
      if (got.floor.page === 1 && got.floor.record === 0) throw new Unjudged("the room's row was not written in 75 s: the ground cannot be counted");
      await ctx.sleep(6_000);
      return got;
    });
    if (!judgePurse(c)) { c = await P.setup('the counts once more', count); ctx.log(`   6 s later: ${JSON.stringify(c)}`); }
    let off = judgePurse(c);
    if (!off) { // what the pile is worth to whoever picks it up
      const [net] = await piles(b), want = PURSE.given + PURSE.laid;
      if (net === undefined) off = 'B does not see the pile A laid down';
      else {
        await b.cmd(`takenet:${net}`);
        const got = await countUntil(ctx, b, GOLD, (n) => n === want, STEP), gone = await until(ctx, async () => !(await piles(a)).length, STEP);
        const filed = await until(ctx, async () => { const d = await written(ctx, b); return d && inPack(d, GOLD) === want; }, STEP);
        if (got !== want || !gone || !filed) off = `B picked the pile up: ${got} gold on the page, wanted ${want}; ${filed ? '' : "not so in the server's record; "}${gone ? 'it is gone for A' : 'it still lies there for A'}`;
      }
    }
    ofPlayer(ctx, P, 149601, a, off, '20 in the purse, 30 handed over, 50 on the ground, and all of it for the friend who picked it up');
  },
};

export default (ctx) => runParts(ctx, SEYDA, { id: 's2412', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2412_ONLY);
