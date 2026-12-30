// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2403: A WEREWOLF'S NIGHTLY CHANGE FALLS INTO A DROPPED LINE (OT3-3537, finding 2531). One player, level 4, a werewolf; WereChangeScript itself makes every change, by the hour of A's own clock.
//   253101  Night falls on the dead line, in a house without people. The line is back, it drops a second time while A is the wolf, and the morning comes on a good line.
//           WANTED: the maximum of health and of magicka as before the night, on the page and in the server's record; not a known werewolf, no bounty.
//   253102  Day breaks on the dead line, in the same house. The line is back, and the script is watched for 40 seconds.
//           WANTED: the same, and nobody was made the wolf again: the script had come to rest, and by day it moves only for a new wolf.
// CONTROL on an ENGINE without the mend (client Lua), by reading; each red for one thing only:
//   253101  red: "maximum health", half of what it was, and nothing else in the line. The reconnect put the man's maximum on the wolf.
//   253102  red: "made the wolf again after the reconnect", and nothing else: the script turns that wolf back at once. The health is right there.
//           NOT PLAYED: somebody who stands beside A at that moment and sees it (a known werewolf, a bounty). While the page dials, the script takes its way for a sleeper, without the 5 seconds of fading,
//           so nobody can be reached in time; and by night a witness would see the wolf itself.
//   Any other word in the line (magicka, health in 253102, a known werewolf, a bounty) is another fault.
// NOT JUDGED: the page had changed before the line was cut, or had not when it was opened again; the server heard of the change before the line went, or never; the page did not come back on its session; A died;
//   level 4 did not reach the record (at level 1 the server mends the maximum itself).
// SEAMS (logged): setlevel:, more health, PCWerewolf 1 and the script's start (s724 plays the way there), the ways by PositionCell, rest: for the hours, netdrop and no new line until the change is over (s2175's SHUT).
// THE MEND IS ON ot3-jan-walk: until it is in this tree each part is played only when named, S2403_ONLY=253101,253102.
// NOT PLAYED: the Ring of Hircine, a page loaded again as the wolf (OT3-899: s724), a killed server.
// RETAIL DATA with Bloodmoon, phase tables, managed peer, TEST_HOOKS. About 9 minutes each, a guess from s724. Unrun at commit time. Pinned by server/test/s2403plan.test.ts.
import { srvEvents } from './_phase.mjs';
import { STEP, pick, toughen } from './_journey.mjs';
import { hourOf, isNight, noDeath, restTo, wereChange } from './_bm2.mjs';
import { goInto, skipWithoutBloodmoon } from './_solstheim.mjs';
import { ask } from './_pack.mjs';
import { sameBack } from './_deadline.mjs';
import { globalByHook, runLine, seam, stageByHook } from './_trib.mjs';
import { Unjudged, inTree, low, ofPlayer, players, recordOf, runParts, tablesEnv, until } from './_parts.mjs';
import { HOUSE as KEEPERS, KEEPER } from './s2191-loot-on-a-dead-line.mjs';
import { SHUT } from './s2175-a-dead-line-a-door-a-border-and-a-yes.mjs';

export const managedPeer = true;
export const serverRules = 'restSky = "personal"';
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 34 * 60_000;
export const CLAIMS = { 253101: 'the night that fell on a dead line costs no health in the morning', 253102: 'the day that broke on a dead line makes nobody the wolf again' };
const PLAYER_INTELLIGENCE = 30; // Morrowind.esm, NPC_ "player"; magicka is one for each point (fPCbaseMagickaMult)
export const NEEDS = Object.fromEntries([253101, 253102].map((n) => [n, ['openmw/files/data/scripts/mp/identity.lua', 'record._form = true']]));
export const { ORDER, EXTRA } = inTree([253101, 253102], NEEDS);
export const LIMIT_MS = { 253101: 15 * 60_000, 253102: 15 * 60_000 };
const LINES = /werewolf|conn\.close|player\.death|implausible|base_step/;
export const LOOKS = { 253101: [[], [], LINES], 253102: [[], [], LINES] };

/** Nobody lives in it (s724). `via`: a thing in it, for PositionCell. */
export const HOUSE = { cell: "Skaal Village, The Blodskaal's House", via: 'furn_com_cauldron_02', at: { x: 0, y: 200, z: 40 } };
/** Where A starts: players() waits for people, and nobody lives in the house. */
export const START = { cell: KEEPERS, who: KEEPER };
export const LEVEL = 4, SCRIPT = 'WereChangeScript';
/** The script's own hours, and how long before them the line is cut: 0.13 h are 16 s. */
export const NIGHT = 21, DAY = 6, EARLY = 0.13;
/** On its return the page takes over the server's clock, which may be 3 or 4 s behind its own: back before the hour, the script would rightly change A once more. */
export const PAST_MS = 10_000;

const near = (x, y) => Math.abs(x - y) <= 1;
/** The morning after. `man`: the maxima before the night; `page`, `record`: those of now ({ hp, mp }); `again`: the wolf was seen after the reconnect. null = as it should be. */
export function judgeMorning({ man, page, record, known, bounty, again = false }) {
  const off = [];
  if (again) off.push('made the wolf again after the reconnect');
  for (const [k, what] of [['hp', 'health'], ['mp', 'magicka']]) if (!near(page[k], man[k]) || !near(record[k], man[k])) off.push(`maximum ${what} ${page[k]} on the page and ${record[k]} in the record, ${man[k]} before`);
  if (known) off.push('a known werewolf');
  if (bounty) off.push(`a bounty of ${bounty}`);
  return off.join('; ') || null;
}
/** Whether the change fell into the cut. Times in ms: the line was cut, the server closed it, the page had changed, the line was let back in; `heard`: the server's words of a change to the new form.
 *  `before`: the page still had the old form as the line was cut. null = yes, else why not. */
export function missed({ before, cut, closed, turned, opened, heard }) {
  if (!before) return 'the page had changed before the line was cut';
  if (!closed) return 'the session did not end';
  if (!turned) return 'the page did not change while the line was dead';
  if (closed > turned || turned > opened) return 'the change was not between the two ends of the cut';
  if (heard.some((t) => t >= cut && t < opened)) return 'the server heard of the change before the line was back';
  return heard.some((t) => t >= opened) ? null : 'the server never heard of the change';
}
/** Whole hours to rest until `to`, on a clock that says `now`; the rest is waited for. */
export const wholeHours = (now, to) => Math.floor((to - now + 24) % 24);

const maxima = async (a) => { const b = JSON.parse(await ask(a, 'bars', 'bars')); return { hp: b.hp.b, mp: b.mp.b }; };
const varsOf = async (ctx, a) => (await wereChange(ctx, a))?.vars ?? {};
const isWolf = (v, m, man) => v.makewolf === 2 && near(m.hp, 2 * man.hp);
const isMan = (v, m, man) => v.makewolf === 0 && v.fadecontrol === 0 && near(m.hp, man.hp);
/** Asks the page for the script and the bars until `pred` holds; the last answer, or null. */
const formIs = (ctx, a, pred, man, ms) => until(ctx, async () => { const v = await varsOf(ctx, a), m = await maxima(a); return pred(v, m, man) ? { v, m } : null; }, ms, 700);

async function toHour(ctx, a, to) {
  for (let i = 0; i < 3; i++) {
    const by = wholeHours(await hourOf(a), to);
    if (!by) break;
    await a.cmd(`rest:${by}`);
    await ctx.sleep(6_000); // the server's answer has come
  }
  if (!await until(ctx, async () => (await hourOf(a) - to + 24) % 24 < 1, 150_000, 300)) throw new Unjudged(`A's clock did not reach ${to} (${await hourOf(a)})`);
}
/** A werewolf by day in the empty house; `man`: the maxima, as in the record. */
async function werewolf(ctx, P, tag) {
  const { cs: [a] } = await P.setup('one player in Caldera', () => players(ctx, P, tag, START.cell, 1));
  const man = await P.setup('a werewolf by day, in a house without people', async () => {
    seam(ctx, a, `level ${LEVEL} by setlevel:, and more health`);
    // One level at a time, each seen in the record: a jump from 1 to 4 is refused, and rightly (28 December, level_jump).
    for (let n = 2; n <= LEVEL; n++) {
      await a.cmd(`setlevel:${n}`);
      if (!await recordOf(ctx, a.name, (x) => x.stats?.level === n, 30_000)) throw new Unjudged(`level ${n} is not in the server's record`);
      await ctx.sleep(1_000);
    }
    await toughen(ctx, a, 6);
    await stageByHook(ctx, a, 'tr_dbattack', 50, "past Tribunal's ambush of the sleeper");
    await goInto(ctx, a, START.who, HOUSE.cell, HOUSE.at);
    if (isNight(await hourOf(a))) await restTo(ctx, a, 10);
    await globalByHook(ctx, a, 'PCWerewolf', 1, 'WereCheckScript, after three days with the blood');
    await runLine(ctx, a, HOUSE.via, `StartScript ${SCRIPT}`);
    if ((await wereChange(ctx, a))?.running !== true) throw new Unjudged(`${SCRIPT} does not run`);
    const m = await maxima(a);
    const d = await recordOf(ctx, a.name, (x) => x.stats?.level === LEVEL && near(x.stats?.dynamic?.hp?.b ?? -1, m.hp) && pick(x.globals ?? {}, 'PCWerewolf') === 1, 30_000);
    if (!d) throw new Unjudged(`level ${LEVEL}, ${m.hp} health and the werewolf are not in the server's record`);
    ctx.log(`   ${JSON.stringify(m)} before the night, at ${await hourOf(a)}`);
    // The game's own "player", whom nobody led through the Census Office, has 50 magicka on paper and an Intelligence of 30: the first change of
    // Intelligence, and the wolf's is one, makes it 30, as for everybody who had a birth sign and a class. 50 was asked for on 28 December, wrongly.
    return { ...m, mp: PLAYER_INTELLIGENCE };
  });
  return { a, man };
}
/** The line is cut `EARLY` before `hour`, the page becomes `form` (`old` before it) on the dead line, and the line is let back in. */
async function changeOnDeadLine(ctx, a, man, hour, wolf) {
  const [form, old] = wolf ? [isWolf, isMan] : [isMan, isWolf];
  const said = (e, t, pred = () => true) => srvEvents(ctx, e, 1e9).filter((x) => Date.parse(x.ts) >= t && pred(x)).map((x) => Date.parse(x.ts));
  const hers = (x) => low(x.player ?? x.from) === low(a.name);
  await a.eval(SHUT);
  await toHour(ctx, a, hour - EARLY);
  await a.waitFor('window.omw.state.outboxDepth === "0"', 10_000, 'the server has everything');
  const idWas = Number(await a.eval('window.omw.state.playerId')), before = !!await formIs(ctx, a, old, man, 1_000), cut = Date.now();
  seam(ctx, a, `the line is cut at ${await hourOf(a)}`);
  await a.eval('window.__s2175d.shut = true; 1');
  await a.cmd('netdrop');
  const closed = await until(ctx, () => said('conn.close', cut, hers)[0], 10_000, 200);
  const got = await formIs(ctx, a, form, man, 90_000), turned = got ? Date.now() : 0;
  ctx.log(`   ${got ? `the ${wolf ? 'wolf' : 'man'} on the dead line, ${Math.round((turned - cut) / 1000)} s after the cut: ${JSON.stringify(got)}` : `no change in 90 s: ${JSON.stringify([await varsOf(ctx, a), await maxima(a)])}`}`);
  await ctx.sleep(PAST_MS);
  const opened = Date.now();
  await a.eval('window.__s2175d.shut = false; 1');
  await a.waitFor(`window.omw.state.state === "Joined" && Number(window.omw.state.playerId||0) > 0 && Number(window.omw.state.playerId) !== ${idWas}`, 120_000, 'A is back on a new session');
  await a.waitFor('window.omw.state.baselineReady === "1"', 60_000, 'the restore is done');
  const path = await a.eval('window.omw.state.authPath');
  if (path !== 'resume') throw new Unjudged(`the page came back by "${path}", not on its session`);
  /** Asked for later: without the mend the server hears of the morning only when the script has turned A back. */
  return async () => {
    const heard = () => said('state.werewolf_form', cut, (x) => hers(x) && x.isWerewolf === wolf);
    await until(ctx, () => heard().some((t) => t >= opened), 40_000);
    const facts = { before, cut, closed, turned, opened, heard: heard() }, why = missed(facts);
    ctx.log(`   ${JSON.stringify(facts)}`);
    if (why) throw new Unjudged(why);
  };
}
async function morning(ctx, P, n, a, man, again) {
  const now = await P.setup('the morning', async () => {
    const page = await maxima(a), last = (await recordOf(ctx, a.name, (x) => ['hp', 'mp'].every((k) => near(x.stats?.dynamic?.[k]?.b ?? -1, page[k])), 20_000)) ?? await recordOf(ctx, a.name);
    if (!last) throw new Unjudged('A has no record');
    const dyn = last.stats?.dynamic ?? {}, here = JSON.parse(await a.eval('window.omw.state.globalVars||"{}"'));
    return { man, page, record: { hp: dyn.hp?.b, mp: dyn.mp?.b }, known: pick(here, 'PCKnownWerewolf') === 1 || pick(last.globals ?? {}, 'PCKnownWerewolf') === 1, bounty: Number(await a.eval('window.omw.state.bounty||"0"')) || 0, again };
  });
  ctx.log(`   ${JSON.stringify(now)}`);
  await P.setup('A is alive', () => noDeath(ctx, a.name, 'in this part'));
  ofPlayer(ctx, P, n, a, judgeMorning(now), `${man.hp} health and ${man.mp} magicka at the most, as before the night; nobody knows of the werewolf`);
}

export const PARTS = {
  253101: async (ctx, P) => {
    const { a, man } = await werewolf(ctx, P, 'nightfall');
    const fell = await P.setup('night falls on the dead line', () => changeOnDeadLine(ctx, a, man, NIGHT, true));
    await P.setup('the server hears of the wolf', fell);
    await P.setup('the line drops once more, by night', async () => {
      await ctx.sleep(4_000);
      ctx.log(`   back as the wolf: ${JSON.stringify(await maxima(a))}, ${2 * man.hp} health at the most would be right`);
      const how = await sameBack(a, Number(await a.eval('window.omw.state.playerId')));
      if (how !== 'resume') throw new Unjudged(`the page came back by "${how}" the second time`);
      await ctx.sleep(4_000);
      if ((await varsOf(ctx, a)).makewolf !== 2) throw new Unjudged('A is not the wolf any more, in the middle of the night');
      ctx.log(`   after the second drop: ${JSON.stringify(await maxima(a))}`);
    });
    await P.setup('the morning comes on a good line', async () => {
      await restTo(ctx, a, 8);
      const v = await until(ctx, async () => { const x = await varsOf(ctx, a); return x.makewolf === 0 && x.fadecontrol === 0 ? x : null; }, 60_000, 1_000);
      if (!v) throw new Unjudged(`the script did not turn A back by day (${JSON.stringify(await varsOf(ctx, a))})`);
      await ctx.sleep(4_000);
    });
    await morning(ctx, P, 253101, a, man, false);
  },
  253102: async (ctx, P) => {
    const { a, man } = await werewolf(ctx, P, 'daybreak');
    await P.setup('a night on a good line', async () => {
      await restTo(ctx, a, 22);
      if (!await formIs(ctx, a, isWolf, man, 90_000)) throw new Unjudged('A did not become the wolf');
      if (!await recordOf(ctx, a.name, (x) => x.appearance?.isWerewolf === true && near(x.stats?.dynamic?.hp?.b ?? -1, 2 * man.hp), 30_000)) throw new Unjudged("the wolf is not in the server's record");
    });
    const broke = await P.setup('day breaks on the dead line', () => changeOnDeadLine(ctx, a, man, DAY, false)), t0 = Date.now();
    let again = null, looks = 0;
    await P.setup('the script is watched', async () => {
      for (const end = t0 + 40_000; Date.now() < end; await ctx.sleep(300)) {
        const v = await varsOf(ctx, a);
        if (v.makewolf !== undefined) looks++;
        if (v.makewolf || v.fadecontrol) again ??= { ...v, s: Math.round((Date.now() - t0) / 1000) };
      }
      if (looks < 15) throw new Unjudged(`the script answered ${looks} times in 40 s`); // what the wolf leaves behind is seen for 5 s
      ctx.log(`   ${again ? `the script turned a wolf back, first seen after ${again.s} s: ${JSON.stringify(again)}` : 'the script had nothing to do'}`);
    });
    await P.setup('the server hears of the man', broke);
    await P.setup('the script is at rest', async () => { if (!await formIs(ctx, a, (v) => v.makewolf === 0 && v.fadecontrol === 0, man, 30_000)) throw new Unjudged('it is not'); });
    await morning(ctx, P, 253102, a, man, !!again);
  },
};

export default async (ctx) => { if (!skipWithoutBloodmoon(ctx)) await runParts(ctx, '-2,-9', { id: 's2403', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2403_ONLY); };
