// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2395: THE SERVER STOPS AT THE WRONG MOMENT (OT3-3515, OT3-3516, OT3-3517; findings 2528, 2529, 2530). An update stops it in the ordinary way, a crash does not ask. The pages stay open
// or load again, and the quest must go on. Each part has its own players.
//   252801  Tombs of Skaalara, alone. The hunt's script counts a hunter as it asks for him (huntercount). The simulator is away, the server has the ask and nobody has made him yet; the server is
//           stopped in the ordinary way. WANTED: as many hunters as are counted. RED: one is counted for good and never comes; the hunt needs a count of zero to end.
//   252802  The same hunt; a hunter has just come, and the server is killed. RED as above: he was not on disk yet (cells are written every 45 s).
//   252901  Two friends. B's page is closed, A takes the next step of a quest both are on, which waits for B; the server is stopped in the ordinary way. WANTED: B has the step at the next login.
//           RED: B stays a step behind, and by the rule of steps in order nothing of that quest comes to B any more.
//   253001  A talks to Botrir and says yes on a line that is silent already; the server is killed. The same page signs in again. WANTED: he comes along. RED: the journal says so (30), and he
//           stands there. After an ordinary stop the old build has it right (it writes who was talking), so only the kill is played.
// CONTROL on images without the mends (server): all four red. 252802 can be green there by luck, one time in ten: when the cell was written in the second between; the log says "on disk already".
// NOT JUDGED: the simulator was back before a hunter fell due, or the page did not ask while it was away; the step did not wait for B; Botrir's yes was heard before the kill.
// NOT PLAYED: a step for a friend who is in a doorway (finding 2529, not covered), a kill in the milliseconds between a hunter's name and his row on disk.
// SEAMS (logged): the stages before, the ways, more health, hitn: and hitnet: for the hunters, the quest's step by the quest: hook, the silent line (_deadline.mjs), kill -9 for the simulator.
// THE MENDS ARE ON ot3-jan-walk: until they are in this tree each part is played only when named, S2395_ONLY=252801,252802,252901,253001.
// RETAIL DATA with Bloodmoon, phase tables, managed peer, TEST_HOOKS. About 5, 5, 4 and 5 minutes, a guess from s2032, s2123 and s2175. Unrun at commit time. Pinned by server/test/s2395plan.test.ts.
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { SCRIPT_CLASSES_RULES, partyUp, srvEvents } from './_phase.mjs';
import { LONG, STEP, poseOf, rejoinedAfter } from './_journey.mjs';
import { choose, goodbye } from './_dialogue.mjs';
import { converse, scriptMove } from './_contract.mjs';
import { go } from './_daedric.mjs';
import { STORY_RULES } from './_story.mjs';
import { fallSilent } from './_deadline.mjs';
import { gOf } from './_solstheim.mjs';
import { seam, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { W } from './_realfight.mjs';
import { Unjudged, inTree, ofPlayer, players, runParts, strong, tablesEnv, until } from './_parts.mjs';
import { ANCHORS, AT, FIRST, FIVE, HUNTER, HUT, QUEST as HUNT, TOMB, huntersIn } from './s2032-one-hunt-with-a-drop-a-crash-and-a-relog.mjs';
import { AFTER, AT_HOME, HAIL, HOME, NEAR, STORY, TOPIC, WHO, YES } from './s2169-back-home-before-your-companion.mjs';
import { OVER, SOUTH } from './s2175-a-dead-line-a-door-a-border-and-a-yes.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 52 * 60_000;
export const CLAIMS = {
  252801: 'whoever a script had asked for comes after the server was stopped',
  252802: 'whoever a script had just placed stands after the server was killed',
  252901: 'a step that waits for a friend waits through a stop of the server',
  253001: 'whoever agreed to come along as the server was killed comes along',
};
const WORLD = 'server/src/core/worldstate.ts', QUESTS = 'server/src/core/quests.ts';
export const NEEDS = { 252801: [WORLD, 'private keepAsk('], 252802: [WORLD, 'private keepAsk('], 252901: [QUESTS, 'saveWaiting(path: string'], 253001: [QUESTS, 'doc.lastTalk ='] };
export const { ORDER, EXTRA } = inTree([252801, 252802, 252901, 253001], NEEDS);
export const LIMIT_MS = { 252801: 14 * 60_000, 252802: 13 * 60_000, 252901: 11 * 60_000, 253001: 12 * 60_000 };
const SPAWNS = /actor_spawn|spawn_asked_again|server\.(start|stop)|simpeer\.(ready|spawn)/;
export const LOOKS = { 252801: [[HUNT], [HUNTER], SPAWNS], 252802: [[HUNT], [HUNTER], SPAWNS], 252901: [[], [], /party_step|party_credit|waiting_/], 253001: [[], [WHO], /phase\.escort|follow|dropped_talk|talk/] };

/** The two friends' quest: a hook writes its stages, `from` to `to`, with nothing between. */
export const ROOM = "Seyda Neen, Arrille's Tradehouse", TASK = { quest: 'ms_lookout', from: 10, to: 20 }, AGREED = { quest: 'mv_recoverwidowmaker', stage: 30 };
/** A script asks for a hunter 18 s after the last one: so long after him the simulator is killed, and the next one falls due while nobody can make him. */
export const DUE_S = 18, KILL_AT_S = 12;

/** The hunters in sight against those the script counts. */
export const judgeHunt = ({ counted, seen }) => (counted === seen ? null : `${counted} hunters are counted and ${seen} stand there: ${counted > seen ? 'the hunt cannot end' : 'one too many was made'}`);
/** Botrir after the kill. `row`: his in A's cell, `d`: how far from A. */
export function judgeFriend({ claimed, row, d }) {
  if (!claimed) return 'he agreed, the journal says so, and the server never let him come along';
  if (!row) return `he never came over to ${SOUTH}`;
  return d <= NEAR ? null : `he stands ${Math.round(d)} units from A`;
}

const low = (s) => String(s ?? '').toLowerCase();
const since = (ctx, event, t0) => srvEvents(ctx, event, 1e9).filter((e) => Date.parse(e.ts) >= t0);
const redials = async (c) => Number(await c.eval('window.omw.state.reconnectTotal||0'));
/** The page is back by itself and somebody simulates its cell again. */
async function backAgain(ctx, c, before, how) {
  await rejoinedAfter(ctx, c, before, how);
  await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name}: the cell is simulated again`);
}
/** How many hunters the tomb's file on disk holds. */
async function onDisk(ctx) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly: true });
  try { return db.prepare('SELECT cellKey, doc FROM cells').all().filter((r) => r.cellKey.toLowerCase() === TOMB.toLowerCase()).reduce((n, r) => n + (r.doc.match(new RegExp(`"${HUNTER}"`, 'g')) ?? []).length, 0); } finally { db.close(); }
}

/** A in the tomb, the first five dead, and the first hunter of the script has just come. */
async function hunting(ctx, P, tag) {
  const { cs: [a] } = await P.setup("one player in the shaman's hut", () => players(ctx, P, tag, HUT, 1));
  const dead = new Set(), kills = (rec) => srvEvents(ctx, 'world.kill', 1e9).filter((e) => String(e.refId).toLowerCase() === rec).length;
  const nets = async () => huntersIn(JSON.parse(await a.eval('window.omw.state.netObjects||"{}"')), dead), counted = async () => Number(await gOf(a, 'huntercount'));
  const strike = async (net) => {
    const n0 = kills(HUNTER);
    for (let i = 0; i < 6 && kills(HUNTER) === n0; i++) { await a.cmd(`hitnet:${net}:900`); await until(ctx, () => kills(HUNTER) > n0, 4_000, 250); }
    if (kills(HUNTER) === n0) throw new Error(`the blows on hunter ${net} never killed him`);
    dead.add(net);
  };
  /** Waits until the count has risen above `n`; the moment, or 0. */
  const rises = async (n, ms) => (await until(ctx, async () => (await counted()) > n, ms, 150) ? Date.now() : 0);
  await P.setup('the five of the tomb', async () => {
    const n0 = kills(FIRST);
    await strong(ctx, P, [a], 7);
    await stageByHook(ctx, a, HUNT, 10, 'the first dream');
    await go(ctx, a, ANCHORS, TOMB, AT.chestA, 'to the totem');
    await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(FIRST)}]`, 60_000, 'A sees the five');
    for (const by = Date.now() + 90_000; Date.now() < by && kills(FIRST) - n0 < FIVE; await ctx.sleep(1_200)) await a.cmd(`hitn:${FIRST}:900`);
    if (kills(FIRST) - n0 < FIVE) throw new Unjudged(`only ${kills(FIRST) - n0} of the five died`);
  });
  const at = await P.setup('the first hunter of the script', async () => { const t = await rises(0, 90_000); if (!t) throw new Unjudged('the script never asked for a hunter'); return t; });
  await P.setup('he stands there', async () => { if (!await until(ctx, async () => (await nets()).length === await counted(), 15_000, 200)) throw new Unjudged('the count and the hunters were not level before'); });
  return { a, nets, counted, strike, rises, at };
}
/** After the server is back: the count and the hunters, a kill, and again. */
async function level(ctx, P, n, h) {
  const read = async () => ({ counted: await h.counted(), seen: (await h.nets()).length });
  let got = await read(), steady = 0;
  for (const by = Date.now() + 90_000; Date.now() < by && steady < 5; await ctx.sleep(1_000)) { got = await read(); steady = got.counted > 0 && !judgeHunt(got) ? steady + 1 : 0; }
  ctx.log(`   after the server came back: ${JSON.stringify(got)}; asked again: ${srvEvents(ctx, 'world.spawn_asked_again', 1e9).length}`);
  let wrong = steady >= 5 ? null : judgeHunt(got) ?? 'the count and the hunters did not stay level';
  if (!wrong) {
    const was = Number(await gOf(h.a, 'huntersdead'));
    await h.strike((await h.nets())[0]);
    if (!await until(ctx, async () => Number(await gOf(h.a, 'huntersdead')) === was + 1, 15_000)) wrong = `his death did not count (huntersdead ${was} -> ${await gOf(h.a, 'huntersdead')})`;
  }
  ofPlayer(ctx, P, n, h.a, wrong, `${got.counted} counted, ${got.seen} there, and a death counts`);
}

export const PARTS = {
  252801: async (ctx, P) => {
    const h = await hunting(ctx, P, 'asked'), { a } = h;
    let before = 0;
    await P.setup('a hunter falls due while nobody simulates the tomb', async () => {
      await ctx.sleep(Math.max(0, h.at + KILL_AT_S * 1000 - Date.now()));
      await until(ctx, async () => (await h.nets()).length === await h.counted(), 3_000, 200);
      const n = await h.counted(), nets = (await h.nets()).length, t0 = Date.now();
      if (n >= 3 || n !== nets) throw new Unjudged(`${n} counted and ${nets} there before the kill`);
      seam(ctx, a, 'the simulator is killed like a crash');
      execSync('pgrep -x openmw | xargs -r kill -9');
      if (!await h.rises(n, 40_000)) throw new Unjudged('no hunter fell due');
      const ask = await until(ctx, () => [...since(ctx, 'world.actor_spawn_unsimulated', t0).filter((e) => e.kept === true), ...since(ctx, 'world.actor_spawn_private_forwarded', t0)].find((e) => String(e.recordId).toLowerCase() === HUNTER), 6_000, 100);
      if (!ask) throw new Unjudged('the server never had the ask');
      if ((await h.nets()).length > nets) throw new Unjudged('the hunter stood already');
      before = await redials(a);
      ctx.log(`   ${n + 1} counted, ${nets} there, the ask is with the server (${ask.event}); the server is stopped in the ordinary way ${((Date.now() - Date.parse(ask.ts)) / 1000).toFixed(1)} s after it`);
      await ctx.serverRestart({ downMs: 4_000 });
      await backAgain(ctx, a, before, 'stop');
    });
    await level(ctx, P, 252801, h);
  },

  252802: async (ctx, P) => {
    const h = await hunting(ctx, P, 'placed'), { a } = h;
    await P.setup('the server is killed as a hunter has just come', async () => {
      const n = await h.counted(), nets = (await h.nets()).length;
      if (n >= 3 || n !== nets) throw new Unjudged(`${n} counted and ${nets} there before the next one`);
      if (!await h.rises(n, 40_000)) throw new Unjudged('no hunter fell due');
      if (!await until(ctx, async () => (await h.nets()).length === n + 1, 10_000, 100)) throw new Unjudged('the hunter did not come');
      // The server acknowledges only what is written: 0 = the count and the ask are in the record. Otherwise the open page says the ask again and an old build passes by luck.
      const said = await until(ctx, async () => (await a.eval('window.omw.state.outboxDepth')) === '0', 5_000, 50);
      ctx.log(said ? '   the count and the ask are in the record' : '   THE PAGE STILL HAD SOMETHING TO SAY after 5 s: it may ask again, and an old build may pass');
      const before = await redials(a), back = ctx.serverRestart({ crash: true, downMs: 5_000 });
      back.catch(() => {});
      await ctx.sleep(2_000);
      const disk = await onDisk(ctx).catch((e) => e.message);
      ctx.log(`   ${n + 1} counted and there; the server is killed; on disk: ${disk}${disk === n + 1 ? ' (on disk already: an old build passes too)' : ''}`);
      await back;
      await backAgain(ctx, a, before, 'crash');
    });
    await level(ctx, P, 252802, h);
  },

  252901: async (ctx, P) => {
    const { cs: [a, b], boot } = await P.setup('two friends in the tradehouse', () => players(ctx, P, 'step', ROOM)), { quest, from, to } = TASK;
    await P.setup('the step waits for B', async () => {
      await partyUp(ctx, a, [[b, 'step-b']]);
      for (const c of [a, b]) await stageByHook(ctx, c, quest, from, 'both are on it');
      await ctx.sleep(6_000); // both in the record
      await Promise.all([a, b].map((c) => c.keyHold(W, 250))); // at the keyboard: the credit asks for it
      const t0 = Date.now();
      P.off(b);
      b.close();
      if (!await until(ctx, () => since(ctx, 'player.leave_world', t0).some((e) => low(e.name) === low(b.name)), 60_000)) throw new Unjudged('B never left the world');
      await stageByHook(ctx, a, quest, to, 'A goes on while B is away');
      if (!await until(ctx, () => since(ctx, 'quest.party_step_waits', t0).some((e) => String(e.questId).toLowerCase() === quest && e.index === to && low(e.to) === low(b.name)), 15_000)) throw new Unjudged('the step waits for nobody: B is not expected back');
      await ctx.sleep(3_000);
      const before = await redials(a);
      ctx.log('   the step waits for B; the server is stopped in the ordinary way');
      await ctx.serverRestart({ downMs: 4_000 });
      await backAgain(ctx, a, before, 'stop');
    });
    const b2 = await P.setup('B logs in', async () => { const c = await ctx.launchClient('step-b', '', boot); P.on(c); await c.waitFor('window.omw.state.journalSynced === "true"', LONG, "B's journal is there"); return c; });
    const has = await stageWithin(b2, quest, to, 60_000), at = await stageNow(b2, quest);
    ofPlayer(ctx, P, 252901, b2, has ? null : `${quest} reads ${at}, not ${to}, a minute after the login: the step that waited is lost`, `${quest} ${to} after the login`);
    ofPlayer(ctx, P, 252901, a, Number(await stageNow(a, quest)) === to ? null : `A's own step is gone (${await stageNow(a, quest)})`, 'keeps the step');
  },

  253001: async (ctx, P) => {
    const { cs: [a] } = await P.setup('one player in the tradehouse', () => players(ctx, P, 'yes', ROOM, 1));
    let t0 = 0;
    await P.setup('Botrir says yes as the server is killed', async () => {
      await strong(ctx, P, [a], 4);
      await scriptMove(ctx, a, 'arrille', `Player->Position ${AT_HOME.x} ${AT_HOME.y} ${AT_HOME.z} 0`, /^13,9$/, 'beside Botrir');
      await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 120_000, `${HOME} is simulated`);
      await converse(ctx, a, WHO, [{ greets: HAIL }, { topic: TOPIC, expectInfo: STORY }], { keepOpen: true });
      await a.waitFor('window.omw.state.outboxDepth === "0"', STEP, 'the server has everything');
      await ctx.sleep(4_000); // whom A talks to is in the record
      t0 = Date.now();
      seam(ctx, a, 'the line falls silent as the server goes');
      await fallSilent(a);
      await choose(a, 1, { expectInfo: YES });
      await goodbye(a);
      await a.waitFor('/^sent:[0-9]/.test(String(window.omw.state.followClaim||""))', 20_000, 'the page never said that he follows');
      if (since(ctx, 'phase.escort', t0).length) throw new Unjudged('the server heard the yes before it was killed');
      const before = await redials(a), back = ctx.serverRestart({ crash: true, downMs: 3_000 });
      back.catch(() => {});
      await ctx.sleep(1_000);
      await a.eval('window.__omwMute = false; 1');
      await back;
      await backAgain(ctx, a, before, 'crash');
      if (!await stageWithin(a, AGREED.quest, AGREED.stage, STEP)) throw new Unjudged(`the stage of his yes did not outlive the crash (${await stageNow(a, AGREED.quest)})`);
    });
    await until(ctx, () => since(ctx, 'phase.escort', t0).length > 0, 20_000);
    await P.setup('A goes on', () => scriptMove(ctx, a, WHO, `Player->Position ${OVER.x} ${OVER.y} ${OVER.z} 0`, /^13,8$/, 'over the edge'));
    let seen;
    await until(ctx, async () => {
      const row = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'))[WHO] ?? null, me = await poseOf(a);
      seen = { claimed: since(ctx, 'phase.escort', t0).length > 0, row, d: row && me ? Math.hypot(row.x - me.x, row.y - me.y) : Infinity };
      return judgeFriend(seen) === null;
    }, 90_000, 1_000);
    ctx.log(`   Botrir: ${JSON.stringify(seen)}`);
    let wrong = judgeFriend(seen);
    if (!wrong) wrong = await converse(ctx, a, WHO, [{ topic: TOPIC, expectInfo: AFTER }]).then(() => null, (e) => `he came and does not answer: ${String(e?.message ?? e).split('\n')[0].slice(0, 200)}`);
    ofPlayer(ctx, P, 253001, a, wrong, 'he came after A over the edge of the cell, and answers');
  },
};

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2395', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2395_ONLY);
