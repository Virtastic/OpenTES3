// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2397: A PUT SURVIVES A DROPPED LINE, ALSO AT A CONTAINER'S FIRST OPENING (OT3-3514, finding 2513), AND SO DOES A TRADE (OT3-3522, finding 2514), AND WHAT WAS
// LAID DOWN AND TAKEN UP AGAIN (OT3-3513, finding 2512). Canodia Felannus' house in Caldera.
// 251301, 251302: one player, a container nobody has opened yet. The line drops before the server has learnt what lies in it. Afterwards the thing is in one place, in the server's record and on the page.
//   251301  a cloth put into the barrel     251302  the ring in the closet
//   251401  A and B trade: one of A's two bottles goes to B. A's page does not hear that it is done; A lays both down, and the line goes. Afterwards each has one bottle and none is on the floor,
//           in both records and on both pages, and again 6 s later. A coin that was in no trade is laid down in the same moment: it must lie there once.
//   251201  on a dead line A lays a bottle down and takes it up again with a click, the inventory open. Afterwards it is in the pack, once, and not on the floor. A coin laid down after it must lie there once: it
//           also shows that the server has written the room down since.
// CONTROL on images without the mend (server): both red. The log says which build it was: world.parked_op_ended (mended) or world.container_seed_timeout with ops 1 (not).
//   251401 on an ENGINE without the mend: red. By reading: either server refuses the drop (it has one of the two), and the page takes both back; with the mend it takes back one. The sure sign is "the pages: 3 of 2";
//   the server's record of A may say 1 or 2 by then. It is this fault only if the coin is right and the line "the server on the drop" says 2 laid down, 1 held. A wrong coin, or a red without that line, is a fault
//   of the line itself, not of 2514. NOT PLAYED: the server's half of the mend, a put into a container that is one player's own (handedover2514.test.ts).
//   251201 on an ENGINE without the mend: red, "the bottle is not in the pack once, and only there". Which of the counts is wrong is not foretold here. A wrong coin is a fault of the line itself.
// NOT JUDGED, 251201: no click took the bottle up in the trial, with the line alive, at any of the SPOTS; the click on the dead line did not; the drop was not waiting for the line; the page had noticed the dead
//   line (it does after 12 s) before the bottle was up again and the coin down: what it notes after that is another case; a later word of A's reached the
//   server first (outbox.gap); the page did not come back on its session.
// NOT JUDGED, 251401: the trade was not settled, or not before the line went; A's page heard of it; the drops were not waiting for the line; a later word of A's reached the server before them (outbox.gap); the page did not come back on its session.
// NOT JUDGED, the others: the container had been opened before; the server never heard of the move; its wait ended before the line did; the simulator was started again; the page did not come back on its session.
// SEAMS (logged): the way by PositionCell, give: for the cloth, chest:put: and chesttake: move the thing as the window does and the page's own watch reports it, gvar: has the record written now,
// the simulator held for up to half a minute, netdrop, and no new line until the server's wait is over (s2175's SHUT). [economy] containerSeedWaitMs is longer than live, the same on both builds.
//   251401: give:, drop: (the whole stack), the trade by its hooks as in s463, the line made silent both ways after A's last yes is with the server (fallSilent), netdrop.
//   251201: give:, PositionCell, drop: (it lies 100 units before A), face: (A looks at it), ui: opens the inventory, svc:close: shuts it. THE CLICK IS REAL: the mouse on the picture, HUD::onWorldClicked,
//   InventoryWindow::pickUpObject; nothing else takes a thing up in this way. A few points under the middle are tried. A window of 1280 x 720 as in s2193, where a click into the world has worked (60271e3a, OT3-2758);
//   it is that size for all the parts, the harness has one size for a scenario.
// THE MENDS ARE ON ot3-jan-items: until they are in this tree each part is played only when named, S2397_ONLY=251301,251302,251401,251201.
// 251201 IS PLAYED ALONE (S2397_ONLY=251201): 251401 leaves its coin on the floor of the same house (28 December: "is there already").
// RETAIL DATA, phase tables, managed peer, TEST_HOOKS. About 4 minutes each, 6 for 251401 and 5 for 251201, a guess from s2191 and s463. Unrun at commit time. Pinned by server/test/s2397plan.test.ts.
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { SCRIPT_CLASSES_RULES, acctName, srvEvents } from './_phase.mjs';
import { STEP, countOf, countUntil, docByGlobal, give, poseOf, trade } from './_journey.mjs';
import { closeWindows } from './_dayone.mjs';
import { fallSilent, sameBack } from './_deadline.mjs';
import { loose } from './_pack.mjs';
import { scriptMove } from './_contract.mjs';
import { STORY_RULES } from './_story.mjs';
import { seam } from './_trib.mjs';
import { Unjudged, inTree, ofPlayer, players, runParts, tablesEnv, until } from './_parts.mjs';
import { HOUSE, KEEPER, onPageChest } from './s2191-loot-on-a-dead-line.mjs';
import { SHUT } from './s2175-a-dead-line-a-door-a-border-and-a-yes.mjs';

export const SEED_WAIT_MS = 25_000;
export const managedPeer = true;
export const serverRules = `${STORY_RULES + SCRIPT_CLASSES_RULES}\n[economy]\ncontainerSeedWaitMs = ${SEED_WAIT_MS}\n`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const windowSize = '1280,720'; // for 251201: at the usual 640 the four windows leave no gap to click through
export const timeoutMs = 46 * 60_000;
export const CLAIMS = { 251301: 'what was put into a barrel as the line dropped is in one place', 251302: 'the ring of a closet is in one place after the line dropped',
  251401: 'what was handed over in a trade stays handed over after the line dropped', 251201: 'what was laid down and taken up again on a dead line is in the pack, and only there' };
export const NEEDS = { ...Object.fromEntries([251301, 251302].map((n) => [n, ['server/src/core/worldstate.ts', 'endParked(player: Player): void']])),
  251401: ['openmw/files/data/scripts/mp/global.lua', 'objects.shortIs(only, short)'],
  251201: ['openmw/files/data/scripts/mp/objects.lua', 'function objects.unheardDrop(obj)'] };
export const { ORDER, EXTRA } = inTree([251301, 251302, 251401, 251201], NEEDS);
export const LIMIT_MS = { 251301: 10 * 60_000, 251302: 10 * 60_000, 251401: 10 * 60_000, 251201: 10 * 60_000 };
const LINES = /container_seed|parked_op_ended|conn\.close|silent_|pong_timeout|container/;
export const LOOKS = { 251301: [[], [KEEPER], LINES], 251302: [[], [KEEPER], LINES], 251401: [[], [KEEPER], /trade\.|unowned_drop|outbox\.gap|redeclare|conn\.close|silent_/],
  251201: [[], [KEEPER], /object\.|outbox\.gap|redeclare|conn\.close|silent_/] };

/** The two containers of the house, where A stands before each, and the thing. */
export const BARREL = { id: 'barrel_01_pos', key: 'c:165351:1', at: { x: 15, y: 180, z: -118 }, thing: 'misc_de_foldedcloth00' };
export const CLOSET = { id: 'com_closet_01_g1', key: 'c:165375:1', at: { x: 245, y: 53, z: -128 }, thing: 'common_ring_01' };

/** The counts of one thing. null = it is there once. `pack`, `chest`: the record's or the page's. */
export function judgeOnce(where, { pack, chest }) {
  const n = pack + (chest ?? 0);
  return n === 1 ? null : `${where}: ${n === 0 ? 'it is gone' : `it is there ${n} times`} (${pack} in the pack, ${chest ?? 'no word'} in the container)`;
}
/** What `id` counts in a cell document's container `key`: the one character's own view, else the common row; null before it has one. */
export function inRow(doc, key, id) {
  const row = doc?.containers?.[key];
  if (!row) return null;
  return (Object.values(row.views ?? {})[0]?.items ?? row.items ?? []).reduce((n, i) => n + (String(i.id).toLowerCase() === id ? Number(i.n) : 0), 0);
}
/** Whether the moment was hit, by the server's lines since the simulator was held. null = yes, else why not. */
export function unproven({ asked, ended, timeout, closed }) {
  if (!asked) return 'the server never asked what lies in it: it was opened before';
  if (!closed) return 'the session did not end';
  if (ended) return null;
  if (!timeout) return 'the wait did not end';
  if (Date.parse(timeout.ts) < Date.parse(closed.ts)) return 'the wait was over before the line dropped';
  return timeout.ops >= 1 ? null : 'the server never heard of the move';
}

/** The two things of 251401: neither lies in the house. */
export const BOTTLE = 'misc_com_bottle_01', COIN = 'misc_dwrv_coin00';
/** One of two was handed over: null = each has one and none is on the floor. `a`, `b`, `floor`: { record, page }. */
export function judgeShares({ a, b, floor }) {
  const off = [['the server', 'record'], ['the pages', 'page']].filter(([, k]) => a[k] !== 1 || b[k] !== 1 || floor[k] !== 0)
    .map(([who, k]) => `${who}: ${a[k] + b[k] + floor[k]} of 2 bottles (${a[k]} with the giver, ${b[k]} with the other, ${floor[k]} on the floor)`);
  return off.length ? `wanted one with each; ${off.join('; ')}` : null;
}
/** The coin that was in no trade (and `not` in what is judged), laid down as the line went: null = it lies there once. */
export function judgeLaid({ pack, floor }, not = 'the trade') {
  const off = ['record', 'page'].filter((k) => pack[k] !== 0 || floor[k] !== 1).map((k) => `${k}: ${pack[k]} in the pack, ${floor[k]} on the floor`);
  return off.length ? `the coin is not on the floor once (${off.join('; ')}): a fault of the line, not of ${not}` : null;
}
/** Whether A handed one over without hearing of it, and laid both down unheard. null = yes, else why not. `had`: bottles on A's page after the settling, `left`: things not laid down. */
export function heardOf({ done, closed, had, phase, left, waiting, asked, gap }) {
  if (!done) return 'the server did not settle the trade';
  if (!closed) return 'the session did not end';
  if (Date.parse(closed.ts) < Date.parse(done.ts)) return 'the line had gone before the trade was settled';
  if (had !== 2 || phase === 'end') return `the page heard that the trade was done (${had} bottles, "${phase}")`;
  if (left) return `${left} of the three things were not laid down`;
  if (asked && Date.parse(asked.ts) < Date.parse(closed.ts)) return 'the server heard of the drop before the line went';
  if (gap) return `the server heard a later word before the drops (${gap.name}), so they were never done`;
  return waiting >= 2 ? null : `the drops were not waiting for the line (${waiting})`;
}

/** 251201: free floor in the house; the thing lies 100 units north of A (drop:). The first where a click takes it up is used. */
export const SPOTS = [{ x: -80, y: -20 }, { x: 150, y: 60 }, { x: 60, y: -60 }].map((p) => ({ ...p, z: -120 })), AHEAD = 100;
/** Where the mouse is tried, as shares of the picture: A looks a little over the thing (face: aims from the hand, the eye is higher), so it is at the middle or under it. */
export const POINTS = [[0.5, 0.5], [0.5, 0.54], [0.5, 0.58], [0.5, 0.62], [0.5, 0.46], [0.48, 0.54], [0.52, 0.54]];
/** The bottle laid down and taken up again: null = it is in the pack, and only there. `pack`, `floor`: { record, page }. */
export function judgeUp({ pack, floor }) {
  const off = [['the server', 'record'], ['the page', 'page']].filter(([, k]) => pack[k] !== 1 || floor[k] !== 0).map(([who, k]) => `${who}: ${pack[k]} in the pack, ${floor[k]} on the floor`);
  return off.length ? `the bottle is not in the pack once, and only there (${off.join('; ')})` : null;
}
/** The page leaves "Joined" by itself after 12 s of silence (net.lua LIVENESS_SECONDS), and notes no pickup from then until it is back: everything has to be over before. */
export const JOINED_MS = 11_000;
/** Whether it was laid down unheard and taken up before the page noticed the dead line. null = yes, else why not. `waiting`: the outbox after the drop, `more`: after the coin as well; `state`, `took`: the page's state after
 *  all of it, and the ms since the line fell silent. `heard`: the server knew of the drop before (s2412). */
export function tookUp({ down, waiting, up, more, state, took, closed, gap, heard = false }) {
  if (!down) return 'the bottle was not laid down';
  if (!heard && !(waiting >= 1)) return `the drop was not waiting for the line (${waiting})`;
  if (!up) return 'the click did not take the bottle up on the dead line';
  if (state !== 'Joined' || !(took <= JOINED_MS)) return `the page may have noticed the dead line before the bottle was up (${state}, ${Math.round(took / 100) / 10} s after it fell silent)`;
  if (!(more >= (heard ? 1 : 2))) return `the coin was not waiting for the line (${more})`;
  if (!closed) return 'the session did not end';
  return gap ? `the server heard a later word before the drop (${gap.name}), so it was never done` : null;
}

const STORY = 'FreedSlavesCounter';
let mark = 0;
export const inPack = (doc, id) => (doc?.inventory ?? []).reduce((n, i) => n + (String(i.id).toLowerCase() === id ? Number(i.n) : 0), 0);
/** The server's record of A, written after now. */
export async function written(ctx, a, ms = 20_000) {
  const m = ++mark;
  await a.cmd(`gvar:${STORY}:${m}`);
  // By the new mark itself: STORY is the global by which recordOf knows the character (_trib.mjs MARK), so after the line above it finds nobody any more.
  return await until(ctx, () => docByGlobal(ctx, STORY, m), ms, 1_000) ?? undefined;
}
export async function cellDoc(ctx) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly: true });
  try { const r = db.prepare('SELECT doc FROM cells WHERE lower(cellKey) = ?').get(HOUSE.toLowerCase()); return r ? JSON.parse(r.doc) : null; } finally { db.close(); }
}
const ask = async (a, cmd, key) => {
  await a.eval(`window.omw.state[${JSON.stringify(key)}] = null; 1`);
  await a.cmd(cmd);
  await a.waitFor(`typeof window.omw.state[${JSON.stringify(key)}] === "string"`, 15_000, `${cmd} is answered`);
  return String(await a.eval(`window.omw.state[${JSON.stringify(key)}]`));
};
const signal = (s) => execSync(`pgrep -x openmw | xargs -r kill -${s}`);

/** `box`: BARREL or CLOSET; `puts`: A brings the thing, else it lies there. */
async function dropped(ctx, P, n, box, puts) {
  const { cs: [a] } = await P.setup('one player in the house', () => players(ctx, P, puts ? 'put' : 'ring', HOUSE, 1)), id = box.thing;
  await P.setup('before the container', async () => {
    await scriptMove(ctx, a, KEEPER, `Player->PositionCell ${box.at.x} ${box.at.y} ${box.at.z} 0 "${HOUSE}"`, /canodia/i, `before ${box.id}`);
    if (puts) { seam(ctx, a, `${id} by give:`); await give(ctx, a, id); }
    const doc = await until(ctx, async () => { const d = await written(ctx, a); return d && inPack(d, id) === (puts ? 1 : 0) ? d : null; }, 30_000);
    if (!doc) throw new Unjudged("the server's record of the pack is not as it should be before the start");
    if ((await cellDoc(ctx))?.containers?.[box.key]) throw new Unjudged(`${box.id} has been opened before`);
    await a.eval(SHUT);
    await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'the server has everything');
    await ctx.sleep(3_000);
  });
  const t0 = Date.now(), since = (e, pred = () => true) => srvEvents(ctx, e, 1e9).find((x) => Date.parse(x.ts) >= t0 && pred(x)), mine = (x) => x.key === box.key, hers = (x) => String(x.player).toLowerCase() === a.name.toLowerCase();
  const idWas = Number(await a.eval('window.omw.state.playerId'));
  let held = false;
  const go = () => { if (held) { signal('CONT'); held = false; } };
  P.stops.push(async () => go());
  await P.setup('the line drops before the server knows what lies in it', async () => {
    try {
      seam(ctx, a, 'the simulator is held');
      held = true;
      signal('STOP');
      if (await ask(a, `chest:adopt:${box.id}`, 'chestAdopted') === 'none') throw new Unjudged(`${box.id} is not here`);
      await a.cmd('chest:open');
      if (!await until(ctx, () => since('world.container_seed_ask', mine), 6_000, 100)) throw new Unjudged(unproven({ asked: false }));
      const moved = puts ? await ask(a, `chest:put:${id}`, 'chestPut') : await ask(a, `chesttake::${id}*`, 'chestTakeAll');
      if (!(puts ? /=moved:/ : /=1$/).test(moved)) throw new Unjudged(`the thing did not move: ${moved}`);
      if (await countUntil(ctx, a, id, (k) => k === (puts ? 0 : 1), 5_000) !== (puts ? 0 : 1)) throw new Unjudged('the pack did not change');
      await ctx.sleep(2_500); // the pack's own report
      const now = await written(ctx, a, 9_000);
      ctx.log(`   ${Math.round((Date.now() - t0) / 1000)} s after the opening the record has ${now ? inPack(now, id) : 'nothing new'} in the pack`);
      if (puts && (!now || inPack(now, id) !== 0)) throw new Unjudged('the new pack did not reach the record in time');
      await a.eval('window.__s2175d.shut = true; 1');
      await a.cmd('netdrop');
      await until(ctx, () => since('conn.close', hers), 20_000, 200);
      await until(ctx, () => since('world.container_seed_timeout', mine) ?? since('world.parked_op_ended', (x) => String(x.at).endsWith(box.key)), SEED_WAIT_MS + 5_000, 200);
    } finally { go(); }
    const facts = { asked: since('world.container_seed_ask', mine), ended: since('world.parked_op_ended', (x) => String(x.at).endsWith(box.key)), timeout: since('world.container_seed_timeout', mine), closed: since('conn.close', hers) };
    ctx.log(`   the server: ${JSON.stringify(facts)}`);
    const why = unproven(facts);
    if (why) throw new Unjudged(why);
    if (since('simpeer.restart_silent')) throw new Unjudged('the simulator was started again');
    if (since('ws.pong_timeout_drop')) throw new Unjudged("the simulator was held too long: the server cut its line"); // 50 s without an answer
    await a.eval('window.__s2175d.shut = false; 1');
    await a.waitFor(`window.omw.state.state === "Joined" && Number(window.omw.state.playerId||0) > 0 && Number(window.omw.state.playerId) !== ${idWas}`, 120_000, 'A is back on a new session');
    await a.waitFor('window.omw.state.baselineReady === "1"', 60_000, 'the restore is done');
    const path = await a.eval('window.omw.state.authPath');
    if (path !== 'resume') throw new Unjudged(`the page came back by "${path}", not on its session`);
    await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 120_000, 'the house is simulated');
    if (await ask(a, `chest:adopt:${box.id}`, 'chestAdopted') === 'none') throw new Unjudged(`${box.id} is not here any more`);
    await a.cmd('chest:open'); // the container has a row now
    await ctx.sleep(4_000);
  });
  /** Both counts of the record and of the page. */
  const count = async () => {
    const doc = await written(ctx, a), row = await cellDoc(ctx);
    if (!doc) throw new Unjudged("the server's record was not written");
    return { record: { pack: inPack(doc, id), chest: inRow(row, box.key, id) }, page: { pack: await countOf(a, id), chest: onPageChest(await ask(a, `contstates:chest:${id}`, 'contStates'), id) } };
  };
  const wrong = (c) => judgeOnce('the server', c.record) ?? judgeOnce('the page', c.page);
  let c = await P.setup('the counts', async () => {
    let got = await count();
    for (const end = Date.now() + 60_000; Date.now() < end && (wrong(got) || got.record.chest === null); await ctx.sleep(2_000)) got = await count(); // the cell's row is written every 45 s
    ctx.log(`   ${id}: ${JSON.stringify(got)}`);
    if (got.record.chest === null) throw new Unjudged('the container has no row a minute after it was opened again');
    await ctx.sleep(6_000);
    return got;
  });
  if (!wrong(c)) { c = await P.setup('the counts once more', count); ctx.log(`   ${id}, 6 s later: ${JSON.stringify(c)}`); }
  ofPlayer(ctx, P, n, a, wrong(c), `once, for the server and on the page (${c.record.pack ? 'in the pack' : 'in the container'})`);
}

async function traded(ctx, P, n) {
  const { cs: [a, b] } = await P.setup('two players in the house', () => players(ctx, P, 'trade', HOUSE)), names = [acctName(ctx, 'trade-a'), acctName(ctx, 'trade-b')];
  /** Objects, not pieces: a stack is one here, and its count in the server's row. */
  const lying = async (c, id) => Object.values(await loose(c)).filter((x) => x === id).length;
  await P.setup('two bottles and a coin', async () => {
    for (const c of [a, b]) for (const id of [BOTTLE, COIN]) if (await countOf(c, id) || await lying(c, id)) throw new Unjudged(`${id} is there already`);
    seam(ctx, a, 'two bottles and a coin by give:');
    await give(ctx, a, BOTTLE, 2);
    await give(ctx, a, COIN);
    if (!await until(ctx, async () => { const d = await written(ctx, a); return d && inPack(d, BOTTLE) === 2 && inPack(d, COIN) === 1; }, 30_000)) throw new Unjudged("the server's record of the pack is not as it should be before the start");
    await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'the server has everything');
  });
  const t0 = Date.now(), since = (e, pred = () => true) => srvEvents(ctx, e, 1e9).find((x) => Date.parse(x.ts) >= t0 && pred(x)), hers = (x) => String(x.player).toLowerCase() === a.name.toLowerCase();
  const card = async (c) => JSON.parse(await c.eval('window.omw.state.trade||"{}"')), refused = () => since('object.unowned_drop_refused', (x) => hers(x) && x.recordId === BOTTLE);
  const idWas = Number(await a.eval('window.omw.state.playerId'));
  await P.setup('the trade is settled, A does not hear it and lays both bottles down, and the line goes', async () => {
    const locked = new Error('both have locked');
    await trade(ctx, a, b, ...names, [{ id: BOTTLE, n: 1 }], [], { between: () => { throw locked; } }).catch((e) => { if (e !== locked) throw e; });
    await a.cmd('social:TradeConfirm:');
    if (!await until(ctx, async () => Number((await card(b)).theirStage) === 2, 10_000, 200)) throw new Unjudged("A's last yes did not reach the server");
    seam(ctx, a, "A's line is silent both ways, and the socket stays open");
    await fallSilent(a);
    await b.cmd('social:TradeConfirm:');
    const done = await until(ctx, () => since('trade.done', (x) => [x.a, x.b].some((y) => String(y).toLowerCase() === a.name.toLowerCase())), 5_000, 100);
    if (!done) throw new Unjudged(heardOf({}));
    await ctx.sleep(500);
    const had = await countOf(a, BOTTLE), { phase } = await card(a);
    for (const id of [BOTTLE, COIN]) await a.cmd(`drop:${id}`);
    const left = async () => await countOf(a, BOTTLE) + await countOf(a, COIN);
    await until(ctx, async () => await left() === 0, 4_000, 200);
    const depth = async () => Number(await a.eval('window.omw.state.outboxDepth||0'));
    await until(ctx, async () => await depth() >= 2, 3_000, 200); // it is told when the thing is on the floor, a frame later
    const facts = { done, had, phase, left: await left(), waiting: await depth() };
    const path = await sameBack(a, idWas);
    Object.assign(facts, { closed: since('conn.close', hers), asked: since('object.unowned_drop', hers), gap: since('outbox.gap', hers) });
    ctx.log(`   ${JSON.stringify(facts)}; back by "${path}"`);
    const why = heardOf(facts);
    if (why) throw new Unjudged(why);
    if (path !== 'resume') throw new Unjudged(`the page came back by "${path}", not on its session`);
  });
  const count = async () => {
    const [da, db] = [await written(ctx, a), await written(ctx, b)], placed = Object.values((await cellDoc(ctx))?.placed ?? {});
    if (!da || !db) throw new Unjudged("the server's records were not written");
    const floor = async (id) => ({ record: placed.reduce((k, p) => k + (String(p.recordId).toLowerCase() === id ? Number(p.count ?? 1) : 0), 0), page: Math.max(await lying(a, id), await lying(b, id)) });
    const has = async (c, d, id) => ({ record: inPack(d, id), page: await countOf(c, id) });
    return { shares: { a: await has(a, da, BOTTLE), b: await has(b, db, BOTTLE), floor: await floor(BOTTLE) }, laid: { pack: await has(a, da, COIN), floor: await floor(COIN) } };
  };
  let c = await P.setup('the counts', async () => {
    let got = await count();
    for (const end = Date.now() + 75_000; Date.now() < end && (judgeShares(got.shares) || judgeLaid(got.laid)); await ctx.sleep(2_000)) got = await count(); // the room's row is written every 45 s
    ctx.log(`   ${JSON.stringify(got)}`);
    if (got.laid.floor.page === 1 && got.laid.floor.record === 0) throw new Unjudged("the room's row was not written in 75 s: the floor cannot be counted");
    await ctx.sleep(6_000);
    return got;
  });
  if (!judgeShares(c.shares) && !judgeLaid(c.laid)) { c = await P.setup('the counts once more', count); ctx.log(`   6 s later: ${JSON.stringify(c)}`); }
  const no = refused();
  ctx.log(`   the server on the drop of the bottles: ${no ? `refused, ${no.count} laid down, ${no.held} held` : 'not refused'}`);
  if (judgeLaid(c.laid)) P.fault(judgeLaid(c.laid));
  ofPlayer(ctx, P, n, a, judgeShares(c.shares), 'one bottle with each of the two, none on the floor, for the server and on both pages');
}

/** A looks at what lies before them, opens the inventory and clicks on it: the point that took it up, or null. The window is shut again (what hangs on the pointer goes into the pack). */
async function clickUp(ctx, a, id, points) {
  const p = await poseOf(a);
  await a.cmd(`face:${Math.round(p.x)},${Math.round(p.y + AHEAD)},${Math.round(p.z - 14)}`);
  await ctx.sleep(700);
  await a.cmd('ui:Interface');
  await a.waitFor('String(window.omw.state.uiMode||"") === "Interface"', STEP, 'the inventory is open');
  await ctx.sleep(1_000);
  const box = await a.eval('(function(){var r=document.getElementById("canvas").getBoundingClientRect();return {l:r.left,t:r.top,w:r.width,h:r.height};})()');
  let hit = null;
  for (const [fx, fy] of points) {
    const x = box.l + fx * box.w, y = box.t + fy * box.h, over = await a.eval(`(function(){var e=document.elementFromPoint(${x},${y});return e?e.id||e.tagName:"nothing";})()`);
    if (over !== 'canvas') { ctx.log(`   the page has "${over}" over the game at ${Math.round(x)},${Math.round(y)}`); continue; }
    await a.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons: 0 });
    await ctx.sleep(400); // the game looks what is under the pointer once a frame
    await a.clickAt(x, y);
    if (await until(ctx, async () => await countOf(a, id) === 1, 1_500, 150)) { hit = [fx, fy]; await ctx.sleep(1_000); break; } // the page notes it within a moment. No further click: it would lay it down again
  }
  await closeWindows(ctx, a);
  return hit;
}

/** `heard`: the bottle was laid down with the line alive, and only the taking up falls on the dead line (s2412, finding 2002). */
export async function laidAndTaken(ctx, P, n, heard = false) {
  const { cs: [a] } = await P.setup('one player in the house', () => players(ctx, P, 'up', HOUSE, 1));
  const lying = async (id) => Object.values(await loose(a)).filter((x) => x === id).length;
  const placed = async (id) => Object.values((await cellDoc(ctx))?.placed ?? {}).reduce((k, p) => k + (String(p.recordId).toLowerCase() === id ? Number(p.count ?? 1) : 0), 0);
  const inRecord = async (want) => { if (!await until(ctx, async () => { const d = await written(ctx, a); return d && Object.entries(want).every(([id, k]) => inPack(d, id) === k); }, 40_000)) throw new Unjudged(`the server's record of the pack is not ${JSON.stringify(want)}`); };
  const point = await P.setup('a trial with the line alive', async () => {
    await a.dismissTour(); // the first-join card lies over the picture
    for (const id of [BOTTLE, COIN]) if (await countOf(a, id) || await lying(id)) throw new Unjudged(`${id} is there already`);
    seam(ctx, a, 'a bottle and a coin by give:');
    await give(ctx, a, BOTTLE);
    await give(ctx, a, COIN);
    await inRecord({ [BOTTLE]: 1, [COIN]: 1 });
    for (const at of SPOTS) {
      await scriptMove(ctx, a, KEEPER, `Player->PositionCell ${at.x} ${at.y} ${at.z} 0 "${HOUSE}"`, /canodia/i, 'free floor');
      await ctx.sleep(1_500);
      await a.cmd(`drop:${BOTTLE}`);
      if (!await until(ctx, async () => await lying(BOTTLE) === 1, 15_000)) throw new Unjudged('the server gave no number to the bottle of the trial');
      const hit = await clickUp(ctx, a, BOTTLE, POINTS);
      ctx.log(`   the trial at ${at.x},${at.y}: ${hit ? `taken up at ${hit.join(', ')} of the picture` : 'no click took it up'}`);
      if (hit) {
        await inRecord({ [BOTTLE]: 1 });
        if (await until(ctx, async () => await lying(BOTTLE) === 0, 15_000)) return hit;
        throw new Unjudged('the bottle of the trial still lies there');
      }
      await a.screenshot(new URL(`../harness-out/s2397/trial-${at.x}.png`, import.meta.url).pathname).catch(() => {});
      const [net] = Object.entries(await loose(a)).find(([, id]) => id === BOTTLE) ?? [];
      await a.cmd(`takenet:${net}`);
      if (await countUntil(ctx, a, BOTTLE, (k) => k === 1, 10_000) !== 1) throw new Unjudged('the bottle of the trial could not be taken back');
    }
    throw new Unjudged('no click took the bottle up in the trial');
  });
  const t0 = Date.now(), since = (e) => srvEvents(ctx, e, 1e9).find((x) => Date.parse(x.ts) >= t0 && String(x.player).toLowerCase() === a.name.toLowerCase());
  await P.setup('laid down and taken up on a dead line', async () => {
    await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'the server has everything');
    const idWas = Number(await a.eval('window.omw.state.playerId')), depth = async () => Number(await a.eval('window.omw.state.outboxDepth||0'));
    if (heard) {
      await a.cmd(`drop:${BOTTLE}`);
      if (!await until(ctx, async () => await lying(BOTTLE) === 1, 15_000)) throw new Unjudged('the server gave no number to the bottle');
      await inRecord({ [BOTTLE]: 0 });
      await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'the server has the drop');
    }
    seam(ctx, a, "A's line is silent both ways, and the socket stays open");
    await fallSilent(a);
    const facts = { heard }, silent = Date.now();
    if (!heard) await a.cmd(`drop:${BOTTLE}`);
    facts.down = await until(ctx, async () => await countOf(a, BOTTLE) === 0, 4_000, 150);
    if (!heard) await until(ctx, async () => await depth() >= 1, 3_000, 150);
    facts.waiting = await depth();
    facts.up = facts.down && await clickUp(ctx, a, BOTTLE, [point, ...POINTS]);
    if (facts.up) {
      await a.cmd(`drop:${COIN}`);
      await until(ctx, async () => await depth() >= (heard ? 1 : 2), 2_000, 150);
      Object.assign(facts, { more: await depth(), state: String(await a.eval('window.omw.state.state')), took: Date.now() - silent });
    }
    await ctx.sleep(13_000); // the page finds the line dead by itself in this time, as a player's does
    const path = await sameBack(a, idWas);
    Object.assign(facts, { closed: since('conn.close'), gap: since('outbox.gap') });
    ctx.log(`   ${JSON.stringify(facts)}; back by "${path}"`);
    const why = tookUp(facts);
    if (why) throw new Unjudged(why);
    if (path !== 'resume') throw new Unjudged(`the page came back by "${path}", not on its session`);
  });
  const count = async () => {
    const doc = await written(ctx, a), one = async (id) => ({ pack: { record: inPack(doc, id), page: await countOf(a, id) }, floor: { record: await placed(id), page: await lying(id) } });
    if (!doc) throw new Unjudged("the server's record was not written");
    return { bottle: await one(BOTTLE), coin: await one(COIN) };
  };
  const OTHER = 'what was taken up', wrong = (c) => judgeUp(c.bottle) ?? judgeLaid(c.coin, OTHER);
  let c = await P.setup('the counts', async () => {
    let got = await count();
    for (const end = Date.now() + 75_000; Date.now() < end && wrong(got); await ctx.sleep(2_000)) got = await count(); // the room's row is written every 45 s
    ctx.log(`   ${JSON.stringify(got)}`);
    if (got.coin.floor.page === 1 && got.coin.floor.record === 0) throw new Unjudged("the room's row was not written in 75 s: the floor cannot be counted");
    await ctx.sleep(6_000);
    return got;
  });
  if (!wrong(c)) { c = await P.setup('the counts once more', count); ctx.log(`   6 s later: ${JSON.stringify(c)}`); }
  if (judgeLaid(c.coin, OTHER)) P.fault(judgeLaid(c.coin, OTHER));
  ofPlayer(ctx, P, n, a, judgeUp(c.bottle), 'the bottle is in the pack once and not on the floor, for the server and on the page');
}

export const PARTS = { 251301: (ctx, P) => dropped(ctx, P, 251301, BARREL, true), 251302: (ctx, P) => dropped(ctx, P, 251302, CLOSET, false), 251401: (ctx, P) => traded(ctx, P, 251401),
  251201: (ctx, P) => laidAndTaken(ctx, P, 251201) };

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2397', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2397_ONLY);
