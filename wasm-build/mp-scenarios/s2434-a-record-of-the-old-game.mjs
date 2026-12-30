// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2434: A RECORD OF THE OLD GAME. Somebody logged out in the middle of a quest on the build before Christmas 2026 and comes back only now. That build kept less, so the record lacks something the quest
// hangs on, and the first login has to mend it. Three mends of the release that only host tests played. One player in each part. S2434_ONLY=149401 plays only that part.
//   192801 (1928, OT3-3128) On the way to Jobasha's with Huleeya, through one door already. The old record has the walk's number beside his place and no word that he waits. WANTED: he stands in the hall, follows without
//          being asked again and is brought to the end (20).
//   212501 (2125, OT3-3238) The hunt in the Tombs of Skaalara. The old game took a hunter away and left him in the count. WANTED: after the login as many hunters stand there as are counted, and a death counts.
//   149401 (1494, OT3-2777) Gaenor was struck and vanished (MS_Natural 15), and the script that brings him back is not on the record. WANTED: he is back after three days (25).
// WHERE IT IS RED (by reading; no such build has been played). The mends are in the release (40fbfa0f6), so NO BUILD OF TODAY HAS TO BE RED.
//   192801 on 7643d7ce4^: he stands in the hall and follows nobody.   212501 on 6f911578b^: one more is counted than stands there, for good; on 6f911578b itself one too few, for who stands there is counted since e97bfa7b1.   149401 on c8824318e^: the days pass and the journal stays at 15.
// NOT JUDGED: he had not come through the door, or the record had no such walk; the record did not stay as written; the hunt had not begun.
// SEAMS (logged): the records, written while the server is down; the stages before; the ways by PositionCell; more health; the blows by hitn: and hitnet:; the days by rest:.
// NOT PLAYED: the werewolf half of 1494 (the night of the Wild Hunt), an NPC left in its own cell, the trackers of the spirit bear and the Ristaag (2126), a body older than 14 days (1845): host tests.
// RETAIL DATA with both expansions, real tables, managed peer, TEST_HOOKS. About 7, 7 and 5 minutes, a guess. Unrun at commit time. Pinned by server/test/s2434plan.test.ts.
import { join } from 'node:path';
import { BOOT, SCRIPT_CLASSES_RULES, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { LONG, joinFresh, pick } from './_journey.mjs';
import { aiProbeUntil } from './_companion.mjs';
import { closeAll } from './_dialogue.mjs';
import { go } from './_daedric.mjs';
import { restUntil } from './_house.mjs';
import { STORY_RULES } from './_story.mjs';
import { gOf } from './_solstheim.mjs';
import { MARK, converse, jump, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { Unjudged, ofPlayer, players, recordOf, runParts, strong, tablesEnv, until } from './_parts.mjs';
import { CLUB, HALL, SHOP } from './s2391-dreams-a-parted-escort-and-the-freed.mjs';
import { HULEEYA } from './s2238-three-of-the-main-quest-walk-to-their-place.mjs';
import { ANCHORS, AT, FIRST, FIVE, HUNTER, HUT, QUEST as HUNT, TOMB, huntersIn } from './s2032-one-hunt-with-a-drop-a-crash-and-a-relog.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 38 * 60_000;
export const CLAIMS = {
  192801: 'whoever left the old game in the middle of a walk is followed again',
  212501: 'a hunter the old game took away is not waited for',
  149401: 'a quest whose script the old game lost goes on',
};
export const NEEDS = {}, ORDER = [192801, 212501, 149401], EXTRA = [];
export const LIMIT_MS = { 192801: 13 * 60_000, 212501: 13 * 60_000, 149401: 10 * 60_000 };
export const GAENOR = { quest: 'ms_natural', struck: 15, back: 25, script: 'gaenortimer', days: 5 };
const H = HULEEYA.rec, Q = HULEEYA.quest, REPAIRS = /players\.stuck_repair/;
export const LOOKS = { 192801: [[Q], [H], /phase\.escort/], 212501: [[HUNT], [HUNTER], REPAIRS], 149401: [[GAENOR.quest], [], REPAIRS] };

const low = (s) => String(s ?? '').toLowerCase();
/** The walk in a record: { home, ref, fact } of the one who was taken from his cell into `cell`. */
export function walkIn(doc, cell) {
  for (const [home, refs] of Object.entries(doc?.facts ?? {})) for (const [ref, fact] of Object.entries(refs)) if (fact?.t === 'moved' && low(fact.cell) === low(cell)) return { home, ref, fact };
  return null;
}
/** The record as the old game left it on such a walk: no word that he waits and no guest mark; the walk's number stands beside his place. */
export function oldWalk(doc, cell) {
  const w = walkIn(doc, cell);
  if (!w) return false;
  delete doc.escortWaits;
  delete doc.escortGuests;
  w.fact.id ??= 'abcdefabcdef';
  return true;
}
/** The record of a hunt the old game left: one more counted than there are, and nobody has looked at the count yet. */
export function oldHunt(doc) {
  const k = Object.keys(doc?.globals ?? {}).find((x) => low(x) === 'huntercount');
  if (k === undefined || !(doc.globals[k] >= 0)) return false;
  doc.globals[k] += 1;
  delete doc.huntsSeen;
  return true;
}
/** What came of the walk: he stood there after the login, came along, and the quest's stage at the end. */
export function judgeWalk({ there, follows, stage }) {
  if (!there) return 'he does not stand in the hall';
  if (!follows) return 'he stands in the hall and follows nobody';
  return stage === HULEEYA.stage ? null : `they went to Jobasha's with him, and the journal has ${stage || 'nothing'} instead of ${HULEEYA.stage}`;
}
/** The hunt after the login. */
export function judgeCount({ counted, seen, deathCounts }) {
  if (counted !== seen) return `${counted} hunters are counted and ${seen} stand there: ${counted > seen ? 'the hunt cannot end' : 'one too many stands there'}`;
  return deathCounts ? null : 'the death of a hunter did not count';
}
/** Gaenor's quest after the days. */
export const judgeBack = (stage) => (stage === GAENOR.back ? null : `${GAENOR.days} days have passed and the journal has ${stage || 'nothing'} instead of ${GAENOR.back}: he never comes back`);

/** `doc` over the record it was read from, known by its marker. Only while the server is down. The server puts a record together from two tables, so both are written. */
async function rewrite(ctx, doc) {
  const { DatabaseSync } = await import('node:sqlite'), db = new DatabaseSync(join(ctx.serverDataDir, 'players.db')), mark = pick(doc.globals ?? {}, MARK);
  try {
    const rows = db.prepare('SELECT key, doc FROM players').all().map((r) => ({ key: r.key, doc: JSON.parse(r.doc) })).filter((r) => mark !== undefined && pick(r.doc.globals ?? {}, MARK) === mark);
    if (rows.length !== 1) throw new Unjudged(`${rows.length} records are this character's`);
    const { facts, ...rest } = doc, inline = 'facts' in rows[0].doc;
    db.prepare('UPDATE players SET doc = ? WHERE key = ?').run(JSON.stringify(inline ? doc : rest), rows[0].key);
    if (!inline) for (const [at, f] of Object.entries(facts ?? {})) db.prepare('UPDATE player_facts SET facts = ? WHERE key = ? AND cell = ?').run(JSON.stringify(f), rows[0].key, at);
  } finally { db.close(); }
}
/** `c` leaves, the server is stopped in the ordinary way, `write` changes its record, and it comes back on a new page. */
async function backFromBefore(ctx, P, c, label, cell, write, what) {
  return await P.setup('they come back with a record of the old game', async () => {
    await ctx.sleep(8_000); // what just happened is on the record
    P.off(c);
    await c.close();
    await ctx.sleep(4_000);
    const stops = srvEvents(ctx, 'server.stop', 1e9).length, back = ctx.serverRestart({ downMs: 25_000 });
    back.catch(() => {});
    try {
      if (!await until(ctx, () => srvEvents(ctx, 'server.stop', 1e9).length > stops, 60_000)) throw new Unjudged('the server did not stop in the ordinary way');
      await ctx.sleep(5_000); // its last writes
      const doc = await recordOf(ctx, c.name);
      if (!doc || !write(doc)) throw new Unjudged(`the record has nothing of it: ${what}`);
      await rewrite(ctx, doc);
      ctx.log(`SEAM ${c.name}: ${what}, written into the record while the server was down`);
    } finally { await back; } // the next part needs the server as well
    const n = await joinFresh(ctx, label, { ...BOOT, startCell: cell });
    P.on(n);
    await waitClasses(n);
    return n;
  });
}

export const PARTS = {
  async 192801(ctx, P) {
    const behind = (s) => /Follow/.test(s) && /player=true/.test(s);
    let a = await P.setup('one player at the door with Huleeya', async () => {
      const { cs: [c] } = await players(ctx, P, 'walk', CLUB.cell, 1);
      await waitClasses(c);
      await stageByHook(ctx, c, 'a1_v_vivecinformants', 1, "Caius's orders (s1101)");
      await stageByHook(ctx, c, Q, 15, 'the three were talked round (s1650)');
      await converse(ctx, c, H, HULEEYA.TALK);
      await closeAll(c).catch(() => {});
      const f = await aiProbeUntil(ctx, c, H, behind, LONG);
      if (!f.ok) throw new Unjudged(`he does not follow after the line (${f.said})`);
      await ctx.sleep(4_000); // the simulator is still making their copy (s2238)
      await jump(ctx, c, CLUB.via, HALL.cell, HALL.at, 'the door, he comes along');
      if (!await c.waitFor(standingExpr(H), LONG, 'he is in the hall').then(() => true, () => false)) throw new Unjudged('he did not come through the door');
      return c;
    });
    a = await backFromBefore(ctx, P, a, 'walk-a', HALL.cell, (d) => oldWalk(d, HALL.cell), 'no word that he waits, and the number of the walk beside his place');
    const there = await a.waitFor(standingExpr(H), 90_000, 'he stands in the hall').then(() => true, () => false);
    const f = there ? await aiProbeUntil(ctx, a, H, behind, 60_000) : { ok: false, said: 'not there' };
    ctx.log(`   after the login he ${f.ok ? 'follows' : `does not follow (${f.said})`}; the server wrote the wait down: ${srvEvents(ctx, 'phase.escort_unkept', 1e9).length > 0}`);
    let stage = Number(await stageNow(a, Q) ?? 0);
    if (f.ok) {
      await ctx.sleep(4_000);
      await jump(ctx, a, HALL.via, SHOP.cell, SHOP.at, "to Jobasha's, he comes along");
      await stageWithin(a, Q, HULEEYA.stage, LONG);
      stage = Number(await stageNow(a, Q) ?? 0);
    }
    ofPlayer(ctx, P, 192801, a, judgeWalk({ there, follows: f.ok, stage }), 'he was there, followed without a word and was brought to the end');
  },

  async 212501(ctx, P) {
    const kills = (rec) => srvEvents(ctx, 'world.kill', 1e9).filter((e) => low(e.refId) === rec).length, dead = new Set();
    const nets = async (c) => huntersIn(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"')), dead), counted = async (c) => Number(await gOf(c, 'huntercount'));
    let a = await P.setup("the hunt has begun, and the first of the script's hunters stands there", async () => {
      const { cs: [c] } = await players(ctx, P, 'hunt', HUT, 1), n0 = kills(FIRST);
      await waitClasses(c);
      const [stop] = await strong(ctx, P, [c], 7);
      await stageByHook(ctx, c, HUNT, 10, 'the first dream');
      await go(ctx, c, ANCHORS, TOMB, AT.chestA, 'to the totem');
      await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(FIRST)}]`, 60_000, 'the five are there');
      for (const by = Date.now() + 90_000; Date.now() < by && kills(FIRST) - n0 < FIVE; await ctx.sleep(1_200)) await c.cmd(`hitn:${FIRST}:900`);
      if (kills(FIRST) - n0 < FIVE) throw new Unjudged(`only ${kills(FIRST) - n0} of the five died`);
      if (!await until(ctx, async () => { const n = await counted(c); return n > 0 && (await nets(c)).length === n; }, 90_000, 250)) throw new Unjudged('the hunt has not begun: no hunter is counted and there');
      await stop(); // the page is closed next
      return c;
    });
    a = await backFromBefore(ctx, P, a, 'hunt-a', TOMB, oldHunt, 'one hunter more in the count than there is');
    await P.setup('strong again', () => strong(ctx, P, [a], 7));
    const read = async () => ({ counted: await counted(a), seen: (await nets(a)).length });
    let got = await read(), steady = 0; // the script sends the next one all the while
    for (const by = Date.now() + 90_000; Date.now() < by && steady < 5; await ctx.sleep(1_000)) { got = await read(); steady = got.counted > 0 && got.counted === got.seen ? steady + 1 : 0; }
    ctx.log(`   after the login: ${JSON.stringify(got)}; the server mended the count: ${srvEvents(ctx, 'players.stuck_repair', 1e9).some((e) => (e.repairs ?? []).some((r) => r.finding === 2125))}`);
    const stage = Number(await stageNow(a, HUNT) ?? 0);
    if (stage >= 100) throw new Unjudged(`the hunt was over (${stage}): a hunter got out with the totem, and the count says nothing any more`);
    let deathCounts = false;
    if (steady >= 5) {
      const was = Number(await gOf(a, 'huntersdead')), [net] = await nets(a), n0 = kills(HUNTER);
      for (let i = 0; i < 6 && kills(HUNTER) === n0; i++) { await a.cmd(`hitnet:${net}:900`); await until(ctx, () => kills(HUNTER) > n0, 4_000, 250); }
      if (kills(HUNTER) === n0) throw new Unjudged('the blows on the hunter never killed him');
      deathCounts = await until(ctx, async () => Number(await gOf(a, 'huntersdead')) === was + 1, 15_000, 500) === true;
    } else if (got.counted === got.seen) throw new Unjudged('the count and the hunters did not stay level');
    ofPlayer(ctx, P, 212501, a, judgeCount({ ...got, deathCounts }), `${got.counted} counted, ${got.seen} there, and a death counts`);
  },

  async 149401(ctx, P) {
    let a = await P.setup('one player who has struck Gaenor', async () => {
      const { cs: [c] } = await players(ctx, P, 'gaenor', "Seyda Neen, Arrille's Tradehouse", 1);
      await waitClasses(c);
      await stageByHook(ctx, c, GAENOR.quest, GAENOR.struck, 'the talk with him and the blow are not played');
      return c;
    });
    a = await backFromBefore(ctx, P, a, 'gaenor-a', "Seyda Neen, Arrille's Tradehouse", (d) => { d.scripts = (d.scripts ?? []).filter((s) => low(s) !== GAENOR.script); return true; }, 'no script that brings him back');
    ctx.log(`   the server started it: ${srvEvents(ctx, 'players.stuck_repair', 1e9).some((e) => JSON.stringify(e.repairs ?? []).toLowerCase().includes(GAENOR.script))}`);
    await restUntil(ctx, a, GAENOR.quest, GAENOR.back, GAENOR.days).catch((e) => ctx.log(`   ${String(e.message).split('\n')[0]}`));
    ofPlayer(ctx, P, 149401, a, judgeBack(Number(await stageNow(a, GAENOR.quest) ?? 0)), 'he is back after the days');
  },
};

export default (ctx) => runParts(ctx, CLUB.cell, { id: 's2434', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2434_ONLY);
