// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2571: PEOPLE WHO STAND ABOUT MAKE THEIR GESTURES (OT3-2663, mwmp/puppetgesture.hpp). Desele's house in Suran: three
// dancers with a chance of 80 in 100 for idle9 (their dance), Desele, and five guests. This run decides whether the
// gestures ship switched on. One verdict line each; the engine says each gesture it begins ("[mp] gesture <who> <group>",
// a build with test hooks only):
//   VERDICT 1  THEY DO: every dancer dances, at least PEOPLE different people make at least GROUPS different gestures.
//   VERDICT 2  NOBODY IS CARRIED OFF: who stands still by their record is where they were, and no copy was put back. The line says whether
//              they move with the switch off as well: then it is the simulator that moves them.
//   VERDICT 3  NOT WHILE TALKING: Desele begins none in the 20 s A talks with her, while others go on.
//   VERDICT 4  NOT WHILE WALKING: nobody begins one in the middle of a walk (judge4). On the street of Seyda Neen, before the house, until
//              somebody both walked and made a gesture: in the house every way is one or two steps, too short for places twice a second.
//   VERDICT 5  NOT WHILE FIGHTING: Daric Bielle, struck once, fights A (the peer's "aggro target" line) and begins none.
//   VERDICT 6  THE SWITCH: with ?idlegestures=0 (what "idlegestures" on the server's [fx] off list does) nobody begins any,
//              and the same people stand there. Judged only when 1 saw gestures: else the engine may just not say them.
//   VERDICT 7  WHOLE DANCES: no dancer begins idle9 more than 10 times in 120 s. The first run had 28, 41 and 36: the dance itself carries
//              its root up to 63 units away and back, and the copy that followed the simulator's body broke it off.
// NOT JUDGED means the thing to look at did not happen (nobody walked, no fight): play it again. It is red all the same.
// WHAT THE LINES CANNOT SAY: how it looks, and when a gesture ENDS (the engine says only the beginning; that a talk, a walk or
// a blow ends one at once is held by server/test/puppetgesture.test.ts). Three pictures of the stage are written for the eye:
// wasm-build/harness-out/s2571/on-1.png to on-3.png, two seconds apart.
// SEAMS (logged): PositionCell into the house, toughen, one blow by hitn:.
// IMAGES: engine with 0d85cd789 and TEST_HOOKS=1. Retail data, managed peer. Two clients, one after the other; 9 to 13 minutes.
// Pinned to the retail master by server/test/s2571plan.test.ts. First run 60271e3a: 1 3 5 6 PASS.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, RETAIL, STEP, peerLines } from './_phase.mjs';
import { goodbye, moveNear, talkTo } from './_dialogue.mjs';
import { toughen } from './_journey.mjs';
import { inDialogue } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;
export const CELL = "Suran, Desele's House of Earthly Delights";
export const AT = [120, -273, 30]; // on the floor before the stage, about 400 units from the three of them
export const DANCERS = ['breton dancer girl', 'nord dancer girl', 'redguard dancer girl'];
export const TALKS = 'helviane desele', FIGHTS = 'daric bielle';
/** Who has no way to walk in their record (wander distance 0), and who has. */
export const STILL = [...DANCERS, TALKS, FIGHTS, 'khinjarsi'], WALKERS = ['snorri', 'muvis moran', 'tirnur thirano'];
export const PEOPLE = 5, GROUPS = 3;
const WATCH_MS = 120_000, TOWN_MS = 60_000, TOWN_MAX_MS = 240_000, OFF_MS = 90_000, TALK_MS = 20_000, FIGHT_MS = 12_000, DRIFT = 40;
const OUT = join(dirname(dirname(fileURLToPath(import.meta.url))), 'harness-out', 's2571');

/** One line of the engine's: { who, group }, or null. */
export function gestureOf(line) {
  const m = /\[mp\] gesture "?(.+?)"? (idle[2-9])\b/.exec(line);
  return m ? { who: m[1].toLowerCase(), group: m[2] } : null;
}

/** What somebody's places say: speeds between them, and the stretches at full walk. `rows`: [{ t, x, y }], about two a second. */
function legs(rows) {
  const v = rows.slice(1).map((r, i) => ({ from: rows[i].t, to: r.t, v: Math.hypot(r.x - rows[i].x, r.y - rows[i].y) / Math.max(0.001, (r.t - rows[i].t) / 1000) }));
  const top = Math.max(0, ...v.map((l) => l.v));
  return v.map((l) => ({ ...l, full: top >= 40 && l.v >= 0.75 * top }));
}
export const walked = (rows) => legs(rows).some((l, i, all) => l.full && all[i + 1]?.full && all[i + 2]?.full);

/** The gestures begun in the middle of a walk: the places before, during and after the line all lie a full step apart. The rule
 *  asks for 0.3 s of standing first, which would show as a short step in one of the three. */
export function judge4(made, places) {
  return made.filter((g) => {
    if (/guard/.test(g.who)) return false;
    const all = legs(places[g.who] ?? []), i = all.findIndex((l) => l.from <= g.t && g.t < l.to);
    return i > 0 && all[i - 1].full && all[i].full && all[i + 1]?.full === true;
  });
}

/** Who both walked and made a gesture in a watch. Guards share one record, and the page keeps one place a record: they are left out. */
export const strollers = ({ made, places }) => Object.keys(places).filter((who) => !/guard/.test(who) && walked(places[who]) && made.some((g) => g.who === who));

const probe = async (c) => JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'));

async function enter(ctx, name, query) {
  const c = await ctx.launchClient(name, query, BOOT);
  await c.waitFor('window.omw.state.state === "Joined"', 300_000, 'joined');
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'settled');
  return c;
}
async function intoHouse(ctx, c, name) {
  ctx.log(`SEAM (${name}): into Desele's house by PositionCell`);
  await c.cmd(`mwscript:fargoth:Player->PositionCell ${AT.join(' ')} 90 ${JSON.stringify(CELL)}`);
  await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(CELL.toLowerCase())}`, 60_000, "in Desele's house");
  // Everybody is the peer's copy before the watch begins: only a copy is asked for a gesture.
  await c.waitFor(`(function(){var p=JSON.parse(window.omw.state.actorProbe||"{}");return ${JSON.stringify(STILL)}.every(function(n){return p[n]&&p[n].puppet===true&&!p[n].dead;});})()`,
    90_000, `${name} sees the people of the house, moved by the peer`);
  await ctx.sleep(5_000);
  return c;
}

/** Watches the house until `until(seen)`: the gestures begun, with the time, and where everybody stood. */
async function watch(ctx, c, until) {
  const lines = () => c.logMatches(/\[mp\] gesture /), snapsOf = () => c.logMatches(/puppet far-gap snap/);
  const seen = { from: Date.now(), made: [], places: {}, snaps: [] };
  const n0 = snapsOf().length;
  let n = lines().length, last = 0;
  for (;;) {
    const all = lines(), t = Date.now();
    for (; n < all.length; n++) { const g = gestureOf(all[n]); if (g) seen.made.push({ ...g, t }); }
    if (t - last >= 500) { // the page writes the places twice a second
      last = t;
      for (const [who, r] of Object.entries(await probe(c))) (seen.places[who] ??= []).push({ t, x: r.x, y: r.y });
    }
    if (await until(seen)) break;
    await ctx.sleep(100);
  }
  seen.end = Date.now();
  seen.snaps = snapsOf().slice(n0);
  return seen;
}
/** How far each of `STILL` got from where the watch found them, by name; and the way of whoever moved, for the log. */
export const farOf = (places) => Object.fromEntries(STILL.map((who) => { const rows = places[who] ?? [];
  return [who, Math.round(Math.max(0, ...rows.map((r) => Math.hypot(r.x - rows[0].x, r.y - rows[0].y))))]; }));
/** The body stands, with the switch on and off. Who moves with the switch off as well is moved by the simulator (on 60271e3a its own dance
 *  carried the dancer, up to 63 units and back), and the line says so: that is no fault of the page's gestures. */
export function judgeStill(on, off) {
  for (const who of STILL) assert.ok(Math.max(on[who], off[who]) <= DRIFT, `${who} moved ${on[who]} units and has no way to walk; with the switch off ${off[who]}: ${
    off[who] > DRIFT ? 'the simulator moves the body, not the gesture on the page' : 'only while gestures are on'}`);
}
/** Whole dances only: idle9 of the three lasts 14.33 s (xanim_dancinggirl.kf), so 120 s hold nine at most. More starts are dances cut off. */
export const DANCES = 10, DANCE_MS = 120_000;
export const dancesOf = (made, from) => Object.fromEntries(DANCERS.map((d) => [d, made.filter((g) => g.who === d && g.group === 'idle9' && g.t - from < DANCE_MS).length]));
/** Per dancer: dances begun in the first DANCE_MS of the watch, and how many of them were danced to the end. The engine says only when a gesture
 *  begins, so a dance is finished when the same person begins the next one (of any kind) a whole dance later, or the watch (`end`) went on that long. */
export const WHOLE_MS = 14_000; // 14.33 s, less what the clock of this file may be off (it looks ten times a second)
export const finishedOf = (made, from, end) => Object.fromEntries(DANCERS.map((d) => {
  const own = made.filter((g) => g.who === d), begun = own.filter((g) => g.group === 'idle9' && g.t - from < DANCE_MS);
  return [d, { begun: begun.length, finished: begun.filter((g) => (own[own.indexOf(g) + 1]?.t ?? end) - g.t >= WHOLE_MS).length }];
}));
export function judgeDances(n) {
  const bad = Object.entries(n).filter(([, k]) => k > DANCES);
  assert.equal(bad.length, 0, `cut off and begun again: ${bad.map(([who, k]) => `${who} ${k} starts`).join(', ')} in ${DANCE_MS / 1000} s, where at most nine whole dances fit`);
}
const wayOf = (rows = []) => rows.filter((r, i) => i === 0 || Math.hypot(r.x - rows[i - 1].x, r.y - rows[i - 1].y) > 5).slice(0, 12)
  .map((r) => `${((r.t - rows[0].t) / 1000).toFixed(1)}s ${Math.round(r.x)},${Math.round(r.y)}`).join(' | ');
const lasts = (ms) => (seen) => Date.now() - seen.from >= ms;
const tally = (made) => { const m = {}; for (const g of made) { const k = `${g.who} ${g.group}`; m[k] = (m[k] ?? 0) + 1; } return JSON.stringify(m); };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, {
    1: 'people who stand about make the gestures of their record, and the dancers dance',
    2: 'a gesture carries nobody off',
    3: 'nobody makes one while they talk with the player',
    4: 'nobody makes one in the middle of a walk',
    5: 'nobody makes one in a fight',
    6: 'the switch stops them all',
    7: 'a dance once begun is danced to its end',
  });
  await v.play(async () => {
    // The plain house first: the fight at the end leaves nobody standing about.
    const off = await v.need('the house with the switch off', async () => {
      const c = await intoHouse(ctx, await enter(ctx, 'plain', '&idlegestures=0'), 'plain');
      const s = await watch(ctx, c, lasts(OFF_MS));
      ctx.log(`  switch off, ${OFF_MS / 1000} s: ${tally(s.made)}`);
      await c.close();
      return s;
    });
    const a = await v.need('the join with the gestures', () => enter(ctx, 'gestures', ''));
    // --- people who walk: the start of the game, Seyda Neen, where they have room to. In the house every way is one or two steps.
    const town = await v.need('the street', async () => {
      const s = await watch(ctx, a, (w) => (lasts(TOWN_MS)(w) && strollers(w).length > 0) || lasts(TOWN_MAX_MS)(w));
      ctx.log(`  on the street, ${Math.round((Date.now() - s.from) / 1000)} s: walked and made a gesture: ${strollers(s).join(', ') || 'nobody'}; ${tally(s.made)}`);
      return s;
    });
    if (!strollers(town).length) v.skip(4, `nobody on the street both walked and made a gesture in ${TOWN_MAX_MS / 1000} s`);
    else await v.beat([4], 'the walkers', () => {
      const bad = judge4(town.made, town.places);
      assert.equal(bad.length, 0, `begun in the middle of a walk: ${tally(bad)}`);
    });
    await v.need('the house with the gestures', () => intoHouse(ctx, a, 'gestures'));
    const on = await v.need('the watch', async () => {
      const s = await watch(ctx, a, lasts(WATCH_MS));
      ctx.log(`  switch on, ${Math.round((Date.now() - s.from) / 1000)} s: ${tally(s.made)}`);
      return s;
    });

    await v.beat([1], 'who did what', () => {
      const people = new Set(on.made.map((g) => g.who)), groups = new Set(on.made.map((g) => g.group));
      for (const d of DANCERS) assert.ok(on.made.some((g) => g.who === d && g.group === 'idle9'), `${d} did not dance: ${tally(on.made)}`);
      assert.ok(people.size >= PEOPLE, `only ${people.size} different people: ${[...people].join(', ')}`);
      assert.ok(groups.size >= GROUPS, `only ${groups.size} different gestures: ${[...groups].join(', ')}`);
    });
    if (on.made.length === 0) v.skip(6, 'no gesture was said with the switch on either: does this engine have test hooks?');
    else await v.beat([6], 'switched off', () => assert.equal(off.made.length, 0, `begun with the switch off: ${tally(off.made)}`));

    if (on.made.length === 0) for (const n of [2, 3, 5, 7]) v.skip(n, 'nobody made a gesture at all');
    else {
      await v.beat([7], 'the dances', () => { const n = dancesOf(on.made, on.from); ctx.log(`  dances in ${DANCE_MS / 1000} s: ${Object.entries(finishedOf(on.made, on.from, on.end)).map(([d, k]) => `${d} begun ${k.begun} finished ${k.finished}`).join(', ')}`); judgeDances(n); });
      await v.beat([2], 'where they stand', () => {
        const far = farOf(on.places), plain = farOf(off.places);
        ctx.log(`  units from the first place: on ${JSON.stringify(far)}, off ${JSON.stringify(plain)}`);
        for (const [what, s] of [['on', on], ['off', off]]) for (const who of STILL) if (DANCERS.includes(who) || farOf(s.places)[who] > DRIFT) ctx.log(`  the way of ${who}, ${what}: ${wayOf(s.places[who])}`);
        judgeStill(far, plain);
        assert.deepEqual(on.snaps.filter((l) => STILL.some((w) => l.toLowerCase().includes(w))).slice(0, 3), [], 'somebody who stands still was put back into place');
        if (on.snaps.length) ctx.log(`  walkers put back into place: ${on.snaps.length}`);
      });
      // No verdict: the guests who may walk 128 units have one path point in reach or none. Do they move at all?
      for (const who of WALKERS) ctx.log(`  the way of ${who} (may walk), on: ${wayOf(on.places[who])}`);

      mkdirSync(OUT, { recursive: true });
      await a.dismissTour(3_000).catch(() => {}); // the panel of the first login covers the people
      for (const i of [1, 2, 3]) { await a.screenshot(join(OUT, `on-${i}.png`)).catch((e) => ctx.log(`  no picture ${i}: ${e.message}`)); await ctx.sleep(2_000); }

      // --- a talk.
      if (!on.made.some((g) => g.who === TALKS)) v.skip(3, `${TALKS} made no gesture before the talk either`);
      else {
        const open = await talkTo(ctx, a, TALKS).then(() => true, (e) => { v.skip(3, `no talk with ${TALKS}: ${String(e.message).split('\n')[0]}`); return false; });
        if (open) {
          await ctx.sleep(1_000);
          const s = await watch(ctx, a, lasts(TALK_MS));
          ctx.log(`  during the talk: ${tally(s.made)}`);
          if (!(await inDialogue(a))) v.skip(3, 'the talk was over before the watch was');
          else if (!s.made.some((g) => g.who !== TALKS)) v.skip(3, 'nobody else made a gesture during the talk either');
          else await v.beat([3], 'the talk', () => assert.ok(!s.made.some((g) => g.who === TALKS), `${TALKS} made one while talking: ${tally(s.made)}`));
          await goodbye(a).catch(() => {});
        }
      }

      // --- a fight, last: it brings the house up.
      if (!on.made.some((g) => g.who === FIGHTS)) v.skip(5, `${FIGHTS} made no gesture before the fight either`);
      else {
        const fights = () => peerLines(ctx).filter((l) => /\[mp\] aggro target: /.test(l) && l.toLowerCase().includes(FIGHTS)).length;
        const s = await v.need('a blow at a guest', async () => {
          await toughen(ctx, a, 3);
          await moveNear(ctx, a, FIGHTS);
          const n = fights();
          for (const end = Date.now() + STEP; fights() === n && Date.now() < end;) { await a.cmd(`hitn:${FIGHTS}:1`); await ctx.sleep(2_000); }
          if (fights() === n) return null;
          await ctx.sleep(1_500); // the page hears of it
          return watch(ctx, a, lasts(FIGHT_MS));
        });
        const row = (await probe(a))[FIGHTS];
        if (!s) v.skip(5, `the peer never had ${FIGHTS} fight A`);
        else if (!row || row.dead) v.skip(5, `${FIGHTS} was dead or gone before the watch was over`);
        else await v.beat([5], 'the fight', () => assert.ok(!s.made.some((g) => g.who === FIGHTS), `${FIGHTS} made one in the fight: ${tally(s.made)}`));
      }
    }
    assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().slice(0, 5).join('\n'));
  });
}
