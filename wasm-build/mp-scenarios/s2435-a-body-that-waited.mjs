// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2435: A BODY THAT WAITED. Whoever kills somebody of the story has them dead for good. What there is one of in the whole world lies on that body until its killer has taken it, however long they were away.
// One player in each part kills Kaushad of the Zainab and leaves without a look at him. Then the server is stopped and the body made older in world.db. S2435_ONLY=184501 plays only that part.
//   184001 (1840, OT3-2968) Eight hours later, the next evening. WANTED: he lies there, and his belt, the only one there is, can be taken once.
//   184501 (1845, OT3-3097) Fifteen days later, after a holiday. WANTED: the same. (By then the ordinary things on him are gone; the run only says so.)
// WHERE IT IS RED (by reading; no such build has been played). Both mends are in the release (40fbfa0f6), so NO BUILD OF TODAY HAS TO BE RED.
//   RED: he does not lie there any more, or the belt is not on him.   184001 on 521793d79^, 184501 on 813025c79^.
// NOT JUDGED: he did not die in a fight of the player's own, or his body was not filled with the belt; the body's age did not stay as written.
// SEAMS (logged): the age, written while the server is down; the way by PositionCell; more health; the blows by hitn:; the search by loot:, which does what the window's take does.
// NOT PLAYED: a body some script keeps (1844), a body in another cell than its owner's home, a friend who shared the kill: host tests (bossbody1720, dungeontwice1844).
//   Only the body is made older: the world's clock and the player's record are not, so what else fifteen real days do is not shown.
// "0 belts" after a take that was answered moved:1 can be a late word of the server on that take: read its lines on it before calling it a fault.
// RETAIL DATA, real tables, managed peer, TEST_HOOKS. About 6 minutes each, a guess. Unrun at commit time. Pinned by server/test/s2435plan.test.ts.
import { join } from 'node:path';
import { BOOT, SCRIPT_CLASSES_RULES, deadExpr, killUntil, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { LONG, countOf, joinFresh } from './_journey.mjs';
import { STORY_RULES } from './_story.mjs';
import { jump } from './_trib.mjs';
import { Unjudged, ofPlayer, players, runParts, strong, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 26 * 60_000;
export const CLAIMS = {
  184001: 'the next evening the only belt of its kind still lies on the body',
  184501: 'after fifteen days as well',
};
export const NEEDS = {}, ORDER = [184001, 184501], EXTRA = [];
export const LIMIT_MS = { 184001: 11 * 60_000, 184501: 11 * 60_000 };
export const START = "Seyda Neen, Arrille's Tradehouse", YURT = "Zainab Camp, Ashkhan's Yurt", DOOR = { x: -6, y: 392, z: -174 };
export const WHO = { rec: 'kaushad', refnum: 146608, only: 'brawlers_belt', plain: 'chitin war axe' };
export const HOURS = { 184001: 8, 184501: 15 * 24 };
export const LOOKS = { 184001: [[], [WHO.rec], /phase\.fork|container/], 184501: [[], [WHO.rec], /phase\.fork|container/] };

/** The rows of a cell's private bodies made `hours` older, for each of their killers. How many there were; only bodies with `item` still on them count. */
export function older(doc, refnum, item, hours) {
  let n = 0;
  for (const [ref, row] of Object.entries(doc?.forkCorpses ?? {})) {
    if (Number(ref.split(':')[1]) !== refnum || !(row.items ?? []).some((i) => String(i.id).toLowerCase() === item)) continue;
    row.at -= hours * 3_600_000;
    for (const c of Object.keys(row.since ?? {})) row.since[c] -= hours * 3_600_000;
    n += 1;
  }
  return n;
}
/** What is wrong for his killer, or null. `took`, `twice`: what the search answered the first and the second time; `has`: the belts in the pack at the end. */
export function judgeBody({ lies, took, twice, has }) {
  if (!lies) return 'the body is gone, and he stays dead for his killer: there is no second try';
  if (took !== 'moved:1') return `he lies there and the belt is not on him (${took})`;
  if (has !== 1) return `${has} belts are in the pack after one was taken (the second search said ${twice})`;
  return null;
}

/** The world's own row of the yurt, read or changed while the server is down. */
async function yurtRow(ctx, change) {
  const { DatabaseSync } = await import('node:sqlite'), db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'));
  try {
    const row = db.prepare('SELECT cellKey, doc FROM cells WHERE lower(cellKey) = ?').get(YURT.toLowerCase()), doc = row && JSON.parse(row.doc);
    const n = doc ? change(doc) : 0;
    if (n > 0) db.prepare('UPDATE cells SET doc = ? WHERE cellKey = ?').run(JSON.stringify(doc), row.cellKey);
    return n;
  } finally { db.close(); }
}
/** `c` leaves, the server is stopped in the ordinary way, the body grows old, and the player is back in the yurt on a new page. */
async function awayFor(ctx, P, c, label, hours) {
  return await P.setup(`${hours} hours away`, async () => {
    await ctx.sleep(8_000);
    P.off(c);
    await c.close();
    await ctx.sleep(4_000);
    const stops = srvEvents(ctx, 'server.stop', 1e9).length, back = ctx.serverRestart({ downMs: 25_000 });
    back.catch(() => {});
    try {
      if (!await until(ctx, () => srvEvents(ctx, 'server.stop', 1e9).length > stops, 60_000)) throw new Unjudged('the server did not stop in the ordinary way');
      await ctx.sleep(5_000); // its last writes
      const n = await yurtRow(ctx, (doc) => older(doc, WHO.refnum, WHO.only, hours));
      if (n !== 1) throw new Unjudged(`${n} bodies of ${WHO.rec} with the ${WHO.only} are in world.db`);
      ctx.log(`SEAM: the body is ${hours} hours older, written while the server was down`);
    } finally { await back; } // the next part needs the server as well
    const n = await joinFresh(ctx, label, { ...BOOT, startCell: START });
    P.on(n);
    await waitClasses(n);
    if (String(await n.eval('window.omw.state.cell||""')).toLowerCase() !== YURT.toLowerCase()) throw new Unjudged('the player did not come back where they left');
    return n;
  });
}
async function search(ctx, c, item) {
  await c.eval('window.omw.state.lootTest = ""; 1');
  await c.cmd(`loot:${WHO.rec}:${item}`);
  if (!await until(ctx, () => c.eval('String(window.omw.state.lootTest||"")'), 30_000)) throw new Unjudged('the search was never answered');
  const said = String(await c.eval('window.omw.state.lootTest'));
  await ctx.sleep(6_000); // the server's word on it
  return said;
}
async function part(ctx, P, no, tag) {
  const seeded = () => srvEvents(ctx, 'phase.fork_corpse_seeded', 1e9).filter((e) => Number(String(e.refKey).split(':')[1]) === WHO.refnum).length;
  let a = await P.setup('Kaushad is dead, and nobody has looked at him', async () => {
    const { cs: [c] } = await players(ctx, P, tag, START, 1);
    await waitClasses(c);
    await jump(ctx, c, 'arrille', YURT, DOOR, 'the way to the camp is not played');
    await c.waitFor(standingExpr(WHO.rec), LONG, `${c.name} sees ${WHO.rec}`);
    const [stop] = await strong(ctx, P, [c], 7), n0 = seeded();
    const k = await killUntil(ctx, c, WHO.rec, { dmg: 900, every: 1_000, budgetMs: 120_000 });
    if (k.n < 0) throw new Unjudged(`he never died from the blows (${k.why ?? k.how})`);
    if (!await until(ctx, () => seeded() > n0, 30_000)) throw new Unjudged('no body of the player\'s own was filled (phase.fork_corpse_seeded)');
    if (await countOf(c, WHO.only) !== 0) throw new Unjudged('the belt is in the pack already');
    await stop(); // the page is closed next
    return c;
  });
  a = await awayFor(ctx, P, a, `${tag}-a`, HOURS[no]);
  const got = { lies: await a.waitFor(deadExpr(WHO.rec), LONG, 'he lies there').then(() => true, () => false), took: '', twice: '', has: 0 };
  if (!got.lies) ctx.log(`   ${await a.eval(standingExpr(WHO.rec)) ? 'he stands there alive' : 'nobody is there'}`);
  else {
    ctx.log(`   an ordinary thing on him, the ${WHO.plain}: ${await search(ctx, a, WHO.plain)}`);
    got.took = await search(ctx, a, WHO.only);
    got.twice = await search(ctx, a, WHO.only);
    got.has = await countOf(a, WHO.only);
  }
  ofPlayer(ctx, P, no, a, judgeBody(got), 'he lies there, and the belt was there once');
}

export const PARTS = {
  184001: (ctx, P) => part(ctx, P, 184001, 'evening'),
  184501: (ctx, P) => part(ctx, P, 184501, 'holiday'),
};

export default (ctx) => runParts(ctx, YURT, { id: 's2435', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2435_ONLY);
