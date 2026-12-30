// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2455: CORPRUS WAITS FOR ITS PLAYER (finding 2678, OT3-3682). The disease worsens once in 24 hours of the character's clock: Strength and Endurance a point up, Intelligence, Willpower, Speed and
// Personality a point down, for good. The world's clock runs on while a player is signed out, 30 days in a real one. One player in each part, eight hours into the disease, signs out; six days pass.
//   267801  WANTED: at the login nothing has worsened; twelve hours of the player's own later still nothing; six more, and it has worsened once; and only once twelve hours after that.
//   267802  the same for a record of before the mend, which does not say when its player left: everybody who is ill when the server is updated. The next worsening is a day after the login.
// RED on the Christmas server (both parts): five or six worsenings within a second of the login.
// NOT JUDGED: the disease never took hold; the record did not hold it; the page's clock did not move by the six days or by the hours rested.
// SEAMS (logged): learnspell: for catching it (s2213), rest: for the player's own hours, the world's calendar written into world.db while the server is down, and in 267802 the stamp taken out of the record.
// The world's clock stands still ([time] scale = 0), so the hours are exact. NOT PLAYED: a server that was killed, a lost line, a friend's rest (corpruswait2678.test.ts); a page left open while the computer sleeps (still open).
// The mend is SERVER ONLY. RETAIL DATA + managed peer + TEST_HOOKS. About 6 minutes each, a guess. Unrun at commit time. Pinned by server/test/s2455plan.test.ts.
import { join } from 'node:path';
import { srvEvents } from './_phase.mjs';
import { joinFresh, mirror } from './_journey.mjs';
import { Unjudged, inTree, ofPlayer, players, recordOf, runParts, until } from './_parts.mjs';
import { DISEASE, GAINS, LOSES, off } from './s2213-corprus-is-counted-once.mjs';
import { seam } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = '\n[time]\nscale = 0\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 28 * 60_000;
export const CLAIMS = {
  267801: 'Corprus does not worsen while its player is signed out, and worsens in time while they play',
  267802: 'the same for a character who was ill before the server was updated',
};
const MEND = ['server/src/core/corpruswait.ts', 'export function corprusDue('];
export const NEEDS = { 267801: MEND, 267802: MEND };
export const { ORDER, EXTRA } = inTree([267801, 267802], NEEDS);
export const LIMIT_MS = { 267801: 13 * 60_000, 267802: 13 * 60_000 };
export const LOOKS = { 267801: [[], [], /time\.|player\.(join|leave)/], 267802: [[], [], /time\.|player\.(join|leave)/] };
export const START = "Seyda Neen, Arrille's Tradehouse", AWAY_DAYS = 6, ILL_H = 8;
/** After the login: [hours rested, worsenings there must be in all]. */
export const REST = { 267801: [[12, 0], [6, 1], [12, 1]], 267802: [[12, 0], [13, 1], [12, 1]] };
const MONTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** The stored calendar `days` later, changed in place. */
export function later(time, days) {
  for (let i = 0; i < days; i++) {
    time.day += 1;
    if (time.day > MONTHS[time.month - 1]) { time.day = 1; time.month += 1; }
    if (time.month > 12) { time.month = 1; time.year += 1; }
  }
  return time;
}
/** The worsenings the six attributes show, or null when they do not agree: the disease alone is one point each way. */
export function worsenings(before, now) {
  const n = now[GAINS[0]] - before[GAINS[0]] - 1;
  return off(before, now, n + 1, n + 1) === '' ? n : null;
}
/** What is wrong when `want` worsenings were due, or null. */
export function judge(before, now, want) {
  const n = worsenings(before, now);
  if (n === want) return null;
  if (n === -1) return 'the disease is gone';
  return n === null ? `the attributes do not agree: ${off(before, now, want + 1, want + 1)}` : `${n} worsenings where ${want} were due`;
}

async function attributes(c) {
  const now = {};
  for (const a of [...GAINS, ...LOSES]) {
    await c.eval('window.omw.state.attrOf = ""; 1');
    await c.cmd(`attrof:${a}`);
    await c.waitFor('String(window.omw.state.attrOf||"") !== ""', 15_000, `the ${a} was read`);
    const [base, damage, modifier] = String(await c.eval('window.omw.state.attrOf')).split('/').map(Number);
    now[a] = Math.round(base + modifier - damage);
  }
  return now;
}
/** null once `want` worsenings are shown without a break for `holds` ms; what was wrong last when that did not come within 60 s. */
async function shows(ctx, c, before, want, holds) {
  let wrong = '', since = 0;
  for (const end = Date.now() + 60_000 + holds; Date.now() < end; await ctx.sleep(1_000)) {
    wrong = judge(before, await attributes(c), want);
    if (wrong) since = 0; else since ||= Date.now();
    if (since && Date.now() - since >= holds) return null;
  }
  return wrong || 'it did not hold';
}
const clockOf = async (c) => Number((await mirror(c, 'gameTime')).abs);
/** The player's own clock goes on by `h` hours, or the part cannot be judged. */
async function rest(ctx, c, h) {
  const from = await clockOf(c);
  await c.cmd(`rest:${h}`);
  if (!await until(ctx, async () => Math.abs(await clockOf(c) - from - h) < 0.5, 40_000)) throw new Unjudged(`a rest of ${h} hours moved the page's clock by ${(await clockOf(c) - from).toFixed(1)}`);
}
/** While the server is down: the world is `AWAY_DAYS` older; with `stampless` the ill character's record is one of before the mend. */
async function age(ctx, next, stampless) {
  const { DatabaseSync } = await import('node:sqlite'), world = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'));
  try {
    const doc = JSON.parse(world.prepare('SELECT doc FROM world_global WHERE id = 1').get()?.doc ?? '{}');
    if (!(doc.m7?.time?.day > 0)) throw new Unjudged('world.db holds no calendar');
    const was = JSON.stringify(doc.m7.time);
    later(doc.m7.time, AWAY_DAYS);
    world.prepare('UPDATE world_global SET doc = ? WHERE id = 1').run(JSON.stringify(doc));
    ctx.log(`SEAM: the world's calendar, written while the server was down: ${was} -> ${JSON.stringify(doc.m7.time)}`);
  } finally { world.close(); }
  if (!stampless) return;
  const db = new DatabaseSync(join(ctx.serverDataDir, 'players.db'));
  try {
    const rows = db.prepare('SELECT key, doc FROM players').all().map((r) => ({ key: r.key, doc: JSON.parse(r.doc) })).filter((r) => r.doc.corprus?.next === next);
    if (rows.length !== 1) throw new Unjudged(`${rows.length} records hold this worsening`);
    ctx.log(`SEAM: the record's stamp (${rows[0].doc.corprusSeenH ?? 'there was none'}) taken out`);
    delete rows[0].doc.corprusSeenH;
    db.prepare('UPDATE players SET doc = ? WHERE key = ?').run(JSON.stringify(rows[0].doc), rows[0].key);
  } finally { db.close(); }
}

async function part(ctx, P, no, tag) {
  let c, boot, before, left;
  await P.setup('eight hours into the disease', async () => {
    ({ cs: [c], boot } = await players(ctx, P, tag, START, 1));
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'the character has settled');
    // A new test world begins 31 days before the day DaysPassed counts from; until then nothing worsens (OT3-3462).
    seam(ctx, c, "a rest of 31 days: the new test world begins a month before the game's first day");
    await rest(ctx, c, 744);
    before = await attributes(c);
    ctx.log(`before: ${JSON.stringify(before)}`);
    if (!Object.values(before).every((n) => n > AWAY_DAYS + 3)) throw new Unjudged('an attribute is too low to show it');
    seam(ctx, c, 'the disease comes by learnspell:, the hours by rest:');
    await c.cmd(`learnspell:${DISEASE}`);
    let wrong = await shows(ctx, c, before, 0, 5_000);
    if (!wrong) { await rest(ctx, c, ILL_H); wrong = await shows(ctx, c, before, 0, 5_000); }
    if (wrong) throw new Unjudged(`the disease before the goodbye: ${wrong}`);
  });
  await P.setup('signed out, and six days pass', async () => {
    const d = await recordOf(ctx, c.name, (r) => r.corprus?.next > 0 && !r.corprus.w);
    if (!d) throw new Unjudged('the record does not hold the disease');
    left = await clockOf(c);
    P.off(c);
    await c.close();
    await ctx.sleep(6_000);
    const stops = srvEvents(ctx, 'server.stop', 1e9).length, back = ctx.serverRestart({ downMs: 25_000 });
    back.catch(() => {});
    try {
      if (!await until(ctx, () => srvEvents(ctx, 'server.stop', 1e9).length > stops, 60_000)) throw new Unjudged('the server did not stop in the ordinary way');
      await ctx.sleep(5_000); // its last writes
      await age(ctx, d.corprus.next, no === 267802);
    } finally { await back; }
    c = await joinFresh(ctx, `${tag}-a`, boot);
    P.on(c);
    const gone = await clockOf(c) - left;
    if (Math.abs(gone - 24 * AWAY_DAYS) > 1) throw new Unjudged(`the page's clock is ${gone.toFixed(1)} hours further, not ${24 * AWAY_DAYS}`);
  });
  ctx.log(`   the server: ${JSON.stringify(srvEvents(ctx, 'time.corprus_waited').slice(-1))}`);
  // Twenty seconds without a break: a worsening that is overdue comes within a second of the disease, but the disease itself comes a little after the login.
  const wrong = await shows(ctx, c, before, 0, 20_000);
  ofPlayer(ctx, P, no, c, wrong && `after ${AWAY_DAYS} days signed out: ${wrong}`, 'nothing worsened while they were signed out');
  if (wrong) return; // the hours after it would only say the same again
  let rested = 0;
  for (const [h, want] of REST[no]) {
    await rest(ctx, c, h);
    rested += h;
    const bad = await shows(ctx, c, before, want, 6_000);
    ofPlayer(ctx, P, no, c, bad && `${rested} hours after the login: ${bad}`, `${rested} hours after the login: ${want} worsening${want === 1 ? '' : 's'}`);
    if (bad) return;
  }
}

export const PARTS = {
  267801: (ctx, P) => part(ctx, P, 267801, 'waits'),
  267802: (ctx, P) => part(ctx, P, 267802, 'older'),
};

export default (ctx) => runParts(ctx, START, { id: 's2455', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2455_ONLY);
