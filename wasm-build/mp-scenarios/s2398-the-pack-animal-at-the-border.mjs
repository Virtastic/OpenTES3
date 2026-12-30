// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2398: THE PACK ANIMAL AT THE BORDER (OT3-3531, finding 2590). A's pack rat carries five potions and follows A over the border between the two squares of Seyda Neen (x = -8192). B, a stranger, lays
// a bottle down in one of the two squares, and the server is killed at once. WANTED, in both parts: the rat stands in one square, with five potions, on disk and on A's screen after the return.
//   259001  the bottle lies in the square the rat has left.
//   259002  the bottle lies in the square it has come to.
// CONTROL on images without the mend (server): both red; the verdict names the squares it is in on disk. A square is also written as its last player leaves it, so the crossing alone can part the two;
//   if the look at the disk before the bottle finds that, the part is red at once, in words of its own ("parted by the crossing alone"), and nobody is killed.
// NO LUCK IN IT: the store writes every changed square every 45 s, whatever happened. The part waits for such a sweep (the count of writes in /metrics) and begins right after it, so there are over 40 s for the walk.
//   The count also goes up when the last one leaves a square (A's own step can do it), so it is taken after the crossing; that nothing wrote the walk before that is read from the squares on disk.
// NOT JUDGED: the log has no crossing (world.net_rehomed, a debug line), no bottle after it (world.spawn) or an ordinary stop instead of a kill; the store wrote between the crossing and the kill (the count moved, or the squares on
// disk were no longer as before the walk); more than 43 s passed since the sweep; the bottle is not on disk. The walk is tried three times.
// NOT PLAYED: the owner alone who walks on into a third square (walkingpack2590.test.ts has it), a trader who crosses a border with stock and purse, whom a companion follows, script values (the same mend; walkingpack2590.test.ts), a door, several borders at once.
// SEAMS (logged): the quest's stage and the rat by the quest: and scriptspawn: hooks, as Rerlas Mon's line places it (s2033 buys it from her); give: for potions and bottle; the share window by its hooks; A goes
// over the border in short snapto: steps, the rat walks by itself; drop: for the bottle. The kill is SIGKILL for the server and its simulator.
// UNTIL THE MEND IS IN THIS TREE each part is played only when named, S2398_ONLY=259001,259002.
// RETAIL DATA with Tribunal, phase tables, managed peer, TEST_HOOKS. About 6 minutes a part, a guess from s1551, s2033 and s2395. Unrun at commit time. Pinned by server/test/s2398plan.test.ts.
import { join } from 'node:path';
import { BOOT, METRICS_RULES, SCRIPT_CLASSES_RULES, metric, srvEvents, standingExpr } from './_phase.mjs';
import { STEP, countOf, countUntil, give, rejoinedAfter } from './_journey.mjs';
import { shareHolds } from './_companion.mjs';
import { moveNear } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { seam, stageByHook } from './_trib.mjs';
import { Unjudged, inTree, ofPlayer, runParts, tablesEnv, until } from './_parts.mjs';
import { POTION, RAT, SELLER } from './s2033-second-computer-and-nothing-lost.mjs';

export const managedPeer = true;
export const serverRules = METRICS_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = () => ({ ...tablesEnv(), LOG_LEVEL: 'debug' }); // the crossing is a debug line
export const bootTimeoutMs = 420_000;
export const timeoutMs = 34 * 60_000;
export const CLAIMS = {
  259001: 'a pack animal is there once, with its load, after a kill: something was laid down in the square it had left',
  259002: 'a pack animal is there once, with its load, after a kill: something was laid down in the square it had come to',
};
const STORE = 'server/src/persist/cellstore.ts', MARKER = 'this.walked.clear()'; // of e3c794e37, the last of the three commits that belong together
export const NEEDS = { 259001: [STORE, MARKER], 259002: [STORE, MARKER] };
export const { ORDER, EXTRA } = inTree([259001, 259002], NEEDS);
export const LIMIT_MS = { 259001: 15 * 60_000, 259002: 15 * 60_000 };
const LINES = /net_rehomed.*"n:|follow_claim|sweep_failed|cell_flush_failed|server\.(start|stop)|private_spawn/;
export const LOOKS = { 259001: [[SELLER.quest], [RAT.rec], LINES], 259002: [[SELLER.quest], [RAT.rec], LINES] };

export const LEFT = '-2,-9', CAME = '-1,-9', BORDER_X = -8192, LOAD = 5, BOTTLE = 'misc_com_bottle_01';
/** On the hill east of Seyda Neen, where s1551 crosses the same border: A's place before the walk, and the steps east until the rat is over, too. */
export const HOME = { x: -8400, y: -69250, z: 900 }, WAY = [-8250, -8110, -7980, -7860, -7740].map((x) => ({ x, y: HOME.y, z: 900 }));
/** Where B stands; drop: puts the thing 100 units further north. */
export const B_AT = { [LEFT]: { x: -8330, y: -69400, z: 900 }, [CAME]: { x: -8060, y: -69400, z: 900 } };
export const SWEEP_MS = 45_000, SAFE_MS = 43_000;

const low = (s) => String(s ?? '').toLowerCase(), at = (e) => Date.parse(e.ts), rec = low(RAT.rec);
const say = (rooms) => (rooms.length ? rooms.map((r) => `${r.cell}: ${r.stands ? 'the animal' : 'no animal'} and ${r.load}`).join('; ') : 'in no square');

/** The animal and its load, `rooms` = what each square has on disk, `pack` = how many its owner has. Null when it is there once with `LOAD` in all. */
export function judgeOnce({ rooms, pack }) {
  const stands = rooms.filter((r) => r.stands).length, load = rooms.reduce((n, r) => n + r.load, 0) + pack;
  if (stands === 1 && load === LOAD && rooms.length === 1) return null;
  const what = stands === 0 ? 'the animal is gone' : stands > 1 ? `the animal is there ${stands} times` : 'the animal is there once';
  return `${what}, ${load} potions of ${LOAD} in all (${say(rooms)}; its owner has ${pack})`;
}
/** The squares on disk after the crossing and before anybody touched anything: in none or in two is the fault itself, without the bottle. Only where the animal stands is judged. */
export function judgeCrossing({ crossed, disk }) {
  const n = disk.filter((r) => r.stands).length;
  return !crossed || n === 1 ? null : `parted by the crossing alone, before the bottle: a kill now leaves the animal in ${n === 0 ? 'no square' : `${n} squares`} (${say(disk)})`;
}
/** Was it the moment meant? Times in ms, `sweeps` = the store's count after the crossing and before the kill, `disk` = the squares between the first count and the bottle. Null, or why the part says nothing. */
export function judgeMoment({ swept, crossed, laid, killed, sweeps, disk, stopped }) {
  if (!crossed || crossed < swept) return 'the log has no crossing after the sweep';
  if (!laid || laid < crossed) return 'the log has no bottle after the crossing';
  if (!(killed >= laid)) return 'the kill did not come after the bottle';
  if (stopped) return 'the server stopped in the ordinary way';
  if (sweeps[0] === null || sweeps[0] !== sweeps[1]) return `the store wrote between the crossing and the kill (${sweeps.join(' -> ')})`;
  if (killed - swept > SAFE_MS) return `${Math.round((killed - swept) / 1000)} s after the sweep: the next one was due`;
  return disk.length === 1 && disk[0].cell === LEFT && disk[0].stands && disk[0].load === LOAD ? null : `before the bottle the walk was on disk already (${say(disk)})`;
}

const flushes = (ctx) => metric(ctx, 'opentes3_persist_flush_seconds_count', /store="cells"/).catch(() => null);
/** What a square's record has of the animal `key`: does it stand there, how many potions does its pack hold there. As the server's containerView
 *  has it: the row of a living actor comes with a purse, 0 for an animal, and is the same for everybody, so the load is in `items`; without a purse each character has a copy of their own (`views`),
 *  and that of `owner` counts. */
export function roomOf(cell, doc, key, owner) {
  const row = doc.containers?.[key], items = (row?.gold === undefined ? row?.views?.[owner]?.items : undefined) ?? row?.items ?? [];
  return { cell, stands: doc.placed?.[key] !== undefined, load: items.filter((i) => low(i.id) === POTION).reduce((n, i) => n + (i.n ?? 1), 0) };
}
/** Every square on disk that has the animal or its load. */
async function onDisk(ctx, { key, owner }) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly: true });
  try {
    return db.prepare('SELECT cellKey, doc FROM cells').all().filter((r) => r.doc.includes(`"${key}"`)).map((r) => roomOf(r.cellKey, JSON.parse(r.doc), key, owner)).filter((r) => r.stands || r.load > 0);
  } finally { db.close(); }
}
const crossings = (ctx, key) => srvEvents(ctx, 'world.net_rehomed', 1e9).filter((e) => e.refKey === key);

/** A with a loaded rat west of the border, B with a bottle where it will be laid down. */
async function loaded(ctx, P, tag, cell) {
  const [a, b] = await P.setup('two players in Seyda Neen', () => Promise.all(['a', 'b'].map(async (x) => {
    const c = await ctx.launchClient(`${tag}-${x}`, '', BOOT);
    P.on(c);
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: the journal is there`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 180_000, `${c.name} sees the people of the town`);
    return c;
  })));
  const nets = async () => Object.entries(JSON.parse(await a.eval('window.omw.state.netObjects||"{}"'))).filter(([, r]) => low(r) === rec).map(([n]) => n);
  const key = await P.setup('a pack rat that follows A', async () => {
    await snapTo(ctx, a, HOME, { cell: LEFT, within: 80, what: 'the hill, west of the border' });
    await stageByHook(ctx, a, SELLER.quest, SELLER.stage, 'her animals are for sale');
    seam(ctx, a, 'the pack rat by scriptspawn:');
    await a.cmd(`scriptspawn:${RAT.rec}`);
    const net = await until(ctx, async () => (await nets())[0], 60_000);
    if (!net) throw new Unjudged('no pack rat was placed for A');
    if (!await until(ctx, () => srvEvents(ctx, 'actor.follow_claim', 1e9).filter((e) => e.key === `n:${net}`).at(-1)?.follow != null, 60_000)) throw new Unjudged('the rat never followed A');
    return `n:${net}`;
  });
  await P.setup('five potions on the rat', async () => {
    const had = await countOf(a, POTION);
    if (had) throw new Unjudged(`A has ${had} potions of their own`);
    await give(ctx, a, POTION, LOAD);
    await moveNear(ctx, a, RAT.rec, { reach: 180 });
    const was = await shareHolds(ctx, a, RAT.rec, POTION, 0, { act: Array(LOAD).fill(`share:give:${POTION}`) });
    if (was !== 0 || await countUntil(ctx, a, POTION, (n) => n === 0) !== 0) throw new Unjudged(`the rat had ${was} before, and A still has ${await countOf(a, POTION)}`);
  });
  await P.setup('B with a bottle', async () => {
    await give(ctx, b, BOTTLE, 1);
    await snapTo(ctx, b, B_AT[cell], { cell, within: 80, what: `the place for the bottle, in ${cell}` });
    await b.waitFor('window.omw.state.outboxDepth === "0"', STEP, "the bottle is in B's record");
  });
  // Whose copy of the pack counts: from the animal's own record, once, for later a square may hold the pack without the animal.
  const owner = await P.setup('the rat and its load are on disk', async () => {
    const o = await until(ctx, () => ownerOnDisk(ctx, key), SWEEP_MS + 15_000, 1_000);
    if (!o) throw new Unjudged('the record of the rat names no owner');
    if (!await until(ctx, async () => (await onDisk(ctx, { key, owner: o })).some((r) => r.stands && r.load === LOAD), SWEEP_MS + 15_000, 1_000)) throw new Unjudged(`on disk: ${say(await onDisk(ctx, { key, owner: o }))}`);
    return o;
  });
  return { a, b, key, owner, nets };
}
/** The character the animal `key` belongs to, by its record on disk; undefined when there is none yet. */
async function ownerOnDisk(ctx, key) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly: true });
  try { return db.prepare('SELECT doc FROM cells').all().filter((r) => r.doc.includes(`"${key}"`)).map((r) => JSON.parse(r.doc).placed?.[key]?.owner).filter(Boolean).map((o) => o.by ?? o.charId)[0]; } finally { db.close(); }
}

/** From one sweep to the kill. What judgeMoment and judgeOnce need. */
async function walkAndKill(ctx, P, h, cell) {
  const { a, b, key } = h;
  const home = async () => {
    await snapTo(ctx, a, HOME, { cell: LEFT, within: 80, what: 'the hill, west of the border' });
    if (!await until(ctx, () => (crossings(ctx, key).at(-1)?.to ?? LEFT) === LEFT, 40_000)) throw new Unjudged('the rat did not come home');
  };
  let m = null;
  for (let i = 1; !m; i++) {
    await home();
    await ctx.sleep(2_000); // the write as A leaves the other square is no sweep
    const n0 = await flushes(ctx);
    if (n0 === null) throw new Unjudged('no /metrics: when the store sweeps cannot be told');
    if (!await until(ctx, async () => (await flushes(ctx)) > n0, SWEEP_MS + 15_000, 100)) throw new Unjudged('the store never swept');
    const swept = Date.now();
    await ctx.sleep(300);
    const before = await onDisk(ctx, h);
    let crossed = null, disk = [], sweeps = [], why = judgeMoment({ swept, crossed: swept, laid: swept, killed: swept, sweeps: [0, 0], disk: before, stopped: false });
    if (!why) {
      for (const spot of WAY) {
        await a.cmd(`snapto:${spot.x},${spot.y},${spot.z}`);
        crossed = await until(ctx, () => { const e = crossings(ctx, key).at(-1); return e && e.to === CAME && at(e) >= swept ? at(e) : null; }, 6_000, 100);
        if (crossed) break;
      }
      sweeps = [await flushes(ctx)]; // before the look at the disk: a sweep between the two shows in one of them
      disk = await onDisk(ctx, h);
      const parted = judgeCrossing({ crossed, disk });
      if (parted) return { parted };
      // The bottle takes a second or two: with less than five left nothing is laid down and the walk is made again.
      why = judgeMoment({ swept, crossed, laid: crossed, killed: Date.now() + 5_000, sweeps: [sweeps[0], sweeps[0]], disk, stopped: false });
    }
    if (!why) { m = { swept, crossed, sweeps, disk }; break; }
    ctx.log(`   try ${i}: ${why}`);
    if (i === 3) throw new Unjudged(`three walks, the last: ${why}`);
  }
  const redials = await a.eval('Number(window.omw.state.reconnectTotal||0)');
  await b.cmd(`drop:${BOTTLE}`);
  const laid = await until(ctx, () => srvEvents(ctx, 'world.spawn', 1e9).filter((e) => low(e.recordId) === BOTTLE && at(e) >= m.crossed).at(-1), 8_000, 50);
  if (!laid) throw new Unjudged('the server never had the bottle');
  if (laid.cellKey !== cell) throw new Unjudged(`the bottle lies in ${laid.cellKey}, not in ${cell}`);
  m.sweeps.push(await flushes(ctx));
  const killed = Date.now(), back = ctx.serverRestart({ crash: true, downMs: 5_000 });
  back.catch(() => {});
  await ctx.sleep(2_000);
  const rooms = await onDisk(ctx, h), bottle = await onDiskBottle(ctx, `n:${laid.netId}`, cell);
  ctx.log(`   swept 0.0 s, over the border ${((m.crossed - m.swept) / 1000).toFixed(1)} s, the bottle in ${cell} ${((at(laid) - m.swept) / 1000).toFixed(1)} s, killed ${((killed - m.swept) / 1000).toFixed(1)} s; on disk: ${say(rooms)}`);
  P.off(b);
  b.close();
  await back;
  const stopped = srvEvents(ctx, 'server.stop', 1e9).some((e) => at(e) >= m.crossed);
  const why = judgeMoment({ ...m, laid: at(laid), killed, stopped }) ?? (bottle ? null : 'the bottle is not on disk: the square was not written');
  if (why) throw new Unjudged(why);
  return { rooms, redials };
}
async function onDiskBottle(ctx, key, cell) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly: true });
  try { const r = db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(cell); return !!r && JSON.parse(r.doc).placed?.[key] !== undefined; } finally { db.close(); }
}

const part = (n, tag, cell) => async (ctx, P) => {
  const h = await loaded(ctx, P, tag, cell), { a } = h;
  const { rooms, redials, parted } = await P.setup('the walk, the bottle and the kill', () => walkAndKill(ctx, P, h, cell));
  if (parted) return ofPlayer(ctx, P, n, a, parted);
  ofPlayer(ctx, P, n, a, judgeOnce({ rooms, pack: 0 }), `on disk as the server is killed: ${say(rooms)}`);
  await P.setup('A is back', async () => {
    await rejoinedAfter(ctx, a, redials, 'crash');
    await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${a.name}: the square is simulated again`);
  });
  const seen = await until(ctx, async () => await a.eval(standingExpr(RAT.rec)), 90_000, 1_000);
  let load = -1;
  for (let i = 0; seen && i < 2 && load !== LOAD; i++) {
    await moveNear(ctx, a, RAT.rec, { reach: 180 }).catch((e) => ctx.log(`   ${String(e.message).split('\n')[0]}`));
    load = await shareHolds(ctx, a, RAT.rec, POTION, LOAD).catch((e) => { ctx.log(`   ${String(e.message).split('\n')[0]}`); return -1; });
  }
  const many = (await h.nets()).length;
  ofPlayer(ctx, P, n, a, !seen ? 'no pack rat stands there after the return' : many !== 1 ? `${many} pack rats are there after the return` : load === LOAD ? null : `the rat carries ${load} after the return, not ${LOAD}`, `one rat with ${load} after the return`);
  await ctx.sleep(SWEEP_MS + 5_000); // once more, when the new server has written everything itself
  const later = await onDisk(ctx, h), pack = await countOf(a, POTION);
  ofPlayer(ctx, P, n, a, judgeOnce({ rooms: later, pack }), `on disk a sweep later: ${say(later)}`);
};
export const PARTS = { 259001: part(259001, 'left', LEFT), 259002: part(259002, 'came', CAME) };

export default (ctx) => runParts(ctx, LEFT, { id: 's2398', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2398_ONLY);
