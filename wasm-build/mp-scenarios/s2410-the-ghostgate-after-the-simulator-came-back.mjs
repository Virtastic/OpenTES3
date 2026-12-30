// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2410: THE GHOSTGATE'S SWITCHES WORK AFTER THE SIMULATOR WAS STARTED ANEW WHILE A GATE WAS UP (OT3-3555). Script classes on. Both gates: the players stand in the yard between them, in reach of a switch of each.
//   355501  A presses both, the gates are up, and the simulator is ended (SIGKILL) within 18 s of the press; the server starts a new one. Wanted: the switches raise the gates again for A, and, when they are down, for B.
//   355502  A is the only player in the world, presses both and logs out while they are up: an empty world is unloaded, and the scripts stand still. Then the simulator is ended. Wanted: B, who logs in after that, can raise both.
//           The simulator's own body keeps the places around it loaded for good, and it is put once, where the first player stands outdoors. So A goes to Seyda Neen first, and this part is played before the other.
//           A teleport with somebody else online is not this case: the simulator goes on at the place for a minute or two, and the gates come to rest.
//   355503  No restart at all (the second half of finding 2626). A raises both gates and they come to rest: the switches have made one full run. A presses again, and while the gates are up B gets the order to cure Assantus Hansar,
//           who waits in the camp south of the gate for those who have it: the place is another one for B now, and the simulator is given its record once more. Wanted: 30 s after the press the switches work, for A and then for B.
// THE VERDICT: on a server with the mend, its line quest.world_run_global with 10 for the gate after the press (the press was taken; 0 = at rest). Such a server is known by the line of the first press. Without that line the
//   page alone judges: the gate moved by more than 50 units, up or down, and then stood more than 180 above its place when shut. After a new start the pages may still show the gate up, so the first press may bring it down a little and up again; what the page showed is printed in both cases.
// CONTROL on a SERVER without the mend, EACH PART IN A RUN OF ITS OWN (S2410_ONLY=355502, then 355501, then 355503): the first red part leaves the switches dead in the world of that run. By reading: both red, "does nothing", for whoever presses, on both gates. The switches keep "moving" in a global of the simulator's own, and it was given the 10 of before. In 355503 the record gives the switch the rest of its first run in the middle of the second, and the gates stay up. 355503 is red too on a server with the first half of the mend alone.
// NOT JUDGED: a gate did not rise the first time; the simulator ended later than 17 s after the press (part 1), or A was out of the world later than 14 s after it (part 2: the server looks for an empty world every 2 s), or
//   somebody else was in it, or the simulator's body stood near the gate; a gate had come to rest before the simulator ended, by the server's line or by its record (world.db, which holds the globals only without the mend); the simulator did not come back.
//   355503: the server's line that B's place is another one now (phase.capture) is missing or not within 17 s of the press, or the server had no room for it (phase.capped); or, without the mend, the place's record did not have both
//   switches at rest after the first run: then a second run has nothing to lose, and green would prove nothing.
// SEAMS (logged): the ways by Position and snapto:, the switches by activate:, more health, B's order by the quest: hook (it is given inside the Ghostgate). NOT PLAYED: a player with quests of their own who comes, goes or logs out, which has the record read again too; a planned restart of the server, a companion at the gate, a world saved with the 10 before the mend.
// RETAIL DATA, phase tables, managed peer, TEST_HOOKS. About 10 (355501), 11 and 9 minutes, a guess. Unrun at commit time. Pinned by server/test/s2410plan.test.ts.
import { execSync } from 'node:child_process';
import { join } from 'node:path';
import { SCRIPT_CLASSES_RULES, ownerToken, staffCommand, waitClasses } from './_phase.mjs';
import { srv } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { scriptMove } from './_contract.mjs';
import { seam, stageByHook } from './_trib.mjs';
import { Unjudged, first, inTree, low, ofPlayer, players, runParts, strong, tablesEnv, until } from './_parts.mjs';
import { PREP_CELL as SHOP } from './_heart.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 56 * 60_000;
export const CLAIMS = { 355501: 'the simulator was started anew while the gates were up, and their switches still work, for everybody', 355502: 'the same when whoever had pressed was alone in the world and logged out before the gates came down', 355503: 'without any restart: the simulator is given the record of the place once more while the gates are up, and the switches still work' };
const LOCALS = ['server/src/core/quests.ts', 'if (runs !== undefined && this.ctx.worldRunScript?.(runs) === true) {'];
const MEND = ['server/src/core/quests.ts', 'else if (this.isWorldRunGlobal(l)) delete globals[k];'];
export const NEEDS = { 355501: MEND, 355502: MEND, 355503: LOCALS };
export const { ORDER, EXTRA } = inTree([355502, 355501, 355503], NEEDS);
export const LIMIT_MS = { 355501: 19 * 60_000, 355502: 19 * 60_000, 355503: 16 * 60_000 };
const LOOK = [[], [], /world_run_global|sim peer moved to|simpeer\.(?!output)|player\.(join|leave)_world|player\.death/i];
export const LOOKS = { 355501: LOOK, 355502: LOOK, 355503: LOOK };

/** The two gates and the switch of each that hangs in the yard between them; YARD is in reach of both. `shut`: how high the gate stands in the game's files. */
export const CELL = '2,4', YARD = { x: 20770, y: 39845, z: 1360 };
export const GATES = [{ n: 1, gate: 'ex_gg_portcullis_01', by: 'ex_gg_gateswitch_01', global: 'gg_gate1_state', shut: 1408 }, { n: 2, gate: 'ex_gg_portcullis_02', by: 'ex_gg_gateswitch_02', global: 'gg_gate2_state', shut: 1408 }];
/** A thing in the shop to run a line on. OUT: where its door leads out to, and the shop's door from outside, for the next line. */
export const VIA = 'in_c_door_arched', OUT = { x: -12414, y: -70046, z: 426, cell: '-2,-9', via: 'ex_common_door_01' };
export const MOVED = 50, UP = 180, ENDED_MS = 17_000, GONE_MS = 14_000, READ_MS = 17_000;
/** The order that makes the outdoors of the Ghostgate another place: with it Assantus Hansar is there. */
export const ERRAND = { quest: 'tt_ministryheathen', stage: 10, who: 'assantushansar' };

/** Was the simulator ended while the scripts of the switches were under way? `ms`: from the first press to its end (or to A's leaving the world); `limit`; `seed`: what the server's record says of the globals, `told`: all the
 *  values its log has of each since the press (none without the mend). null = yes, else why nothing can be judged. */
export function notUnderWay({ ms, limit, seed, told }) {
  if (!(ms <= limit)) return `${Math.round(ms / 1000)} s after the press, ${limit / 1000} s are allowed: the gates may have been down already`;
  const rest = GATES.filter((_, i) => seed[i] === 0 || told[i].includes(0)).map((g) => g.n);
  return rest.length ? `gate ${rest.join(' and ')} had come to rest already, says the server` : null;
}
/** Does a simulator whose body stands in the outdoor cell `body` ("x,y") leave the yard when no player is there? It keeps one cell around itself, and one more is left between. */
export function farFromYard(body) {
  const [a, b] = [body, CELL].map((c) => /^(-?\d+),(-?\d+)$/.exec(c ?? '')?.slice(1).map(Number));
  return !!a && Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1])) > 2;
}
/** 355503: was the place's record given to the simulator in the middle of the run? `at`: when the server wrote that B's place is another one, ms after the press (undefined: never); `capped`: it had no room for it. null = yes. */
export function notReadAgain({ at, capped }) {
  if (!Number.isFinite(at)) return "the server has no line that B's place is another one now";
  if (capped) return 'the server had no room for a place of its own for B';
  return at >= 0 && at <= READ_MS ? null : `B's place was another one ${(at / 1000).toFixed(1)} s after the press, 0 to ${READ_MS / 1000} s are meant`;
}
/** How many scripts of the cell's record are at rest (state 0). */
export const resting = (vars) => Object.values(vars ?? {}).filter((v) => Object.entries(v).some(([k, x]) => k.toLowerCase() === 'state' && x === 0)).length;
/** The presses that were taken, gate by gate. `byLog`: this server writes the line. */
export const taken = ({ byLog, told, up }) => GATES.map((_, i) => (byLog ? told[i].includes(10) : up[i]));
/** What `who` finds at the switches: null when both work. */
export const deadSwitches = (took) => (took.every(Boolean) ? null : `the switch of gate ${GATES.filter((_, i) => !took[i]).map((g) => g.n).join(' and ')} does nothing`);

const st = (c, key) => c.eval(`String(window.omw.state[${JSON.stringify(key)}] ?? "")`);
async function zOf(c, gate) {
  await c.eval('window.omw.state.objPose = null; 1');
  await c.cmd(`objpose:${gate}`);
  await c.waitFor('typeof window.omw.state.objPose === "string"', 10_000, `${c.name}: objpose: answered`);
  const p = (await st(c, 'objPose')).split('|');
  if (p.length !== 7) throw new Error(`${c.name}: no ${gate} near the player (${p})`);
  return Number(p[6]);
}
const zs = async (c) => { const r = []; for (const g of GATES) r.push(await zOf(c, g.gate)); return r; };
/** The globals of the two gates as the server keeps them for the simulator (world.db); undefined where it has none. */
async function seedOf(ctx) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly: true });
  try {
    const r = db.prepare('SELECT doc FROM world_global').get(), all = r ? JSON.parse(r.doc)?.quest?.campaignGlobals ?? {} : {};
    return GATES.map((g) => Object.entries(all).find(([k]) => k.toLowerCase() === g.global)?.[1]);
  } finally { db.close(); }
}
/** What the server's log says of the two globals at or after `from`: all values of each, in order. */
const toldOf = (ctx, from) => toldBefore(ctx, from);
/** The same up to the server's line `e`. */
const toldBefore = (ctx, from, e) => { const all = srv(ctx, 'quest.world_run_global').filter((x) => Date.parse(x.ts) >= from && (!e || x.ts <= e.ts)); return GATES.map((g) => all.filter((x) => low(x.name) === g.global).map((x) => Number(x.value))); };
/** `c` uses both switches; one that does nothing is used once more. Which presses were taken, and when the first use was. */
async function press(ctx, c, byLog) {
  const was = await zs(c), t = Date.now(), moved = GATES.map(() => false), up = GATES.map(() => false);
  let took = up;
  for (let i = 0; i < 2 && !took.every(Boolean); i++) {
    for (const [k, g] of GATES.entries()) if (!took[k]) await c.cmd(`activate:${g.by}`);
    await until(ctx, async () => { (await zs(c)).forEach((z, k) => { moved[k] ||= Math.abs(z - was[k]) > MOVED; up[k] ||= moved[k] && z > GATES[k].shut + UP; }); took = taken({ byLog, told: toldOf(ctx, t), up }); return [...took, ...up].every(Boolean); }, 9_000);
  }
  ctx.log(`   ${c.name} used both switches: taken ${took.join(', ')} (${byLog ? "the server's line" : 'the page'}); on the page the gates stood at ${was.map(Math.round)} and ${up.map((u, k) => (u ? 'rose' : moved[k] ? 'moved, and did not rise' : 'did not move')).join(', ')}`);
  return { took, t };
}
const isSimulated = async (c, what) => {
  await c.waitFor('window.omw.state.simReady === "1" && String(window.omw.state.authorityHolder||"none") !== "none"', 480_000, `${c.name}: ${what}`);
};
async function toYard(ctx, c, via = VIA) {
  seam(ctx, c, 'into the yard of the Ghostgate by Position');
  await scriptMove(ctx, c, via, `Player->Position ${YARD.x} ${YARD.y} ${YARD.z} 0`, /^2,4$/, 'the Ghostgate');
  await snapTo(ctx, c, YARD, { cell: CELL, within: 120, what: 'the yard, between the gates' });
  await isSimulated(c, 'the simulator holds the Ghostgate');
  await ctx.sleep(8_000); // it is told the place's record a moment after it has the place
}
/** Both gates at rest after a press at `t` (those of `took`), as the server says, or `c`'s page. */
const atRest = (ctx, c, { took, t }, byLog) => until(ctx, async () => {
  const told = toldOf(ctx, t), z = byLog ? [] : await zs(c);
  return GATES.every((g, i) => !took[i] || (byLog ? told[i].at(-1) === 0 : Math.abs(z[i] - g.shut) < 5));
}, 45_000, 1_000).catch(() => false);
/** The simulator dies as in a crash; the server starts the next. When it was ended. */
function endSimulator() {
  const pids = execSync('pgrep -x openmw || true', { encoding: 'utf8' }).split(/\s+/).filter(Boolean);
  if (!pids.length) throw new Unjudged('no simulator is running');
  for (const pid of pids) process.kill(Number(pid), 'SIGKILL');
  return Date.now();
}
const at = (e) => Date.parse(e.ts);
/** Where the simulator of now was put, by its own line since it started; undefined before that. */
const bodyOf = (ctx) => {
  const from = srv(ctx, 'simpeer.ready').at(-1)?.ts ?? '';
  return srv(ctx, 'simpeer.output').filter((e) => e.ts >= from).map((e) => /sim peer moved to (-?\d+,-?\d+) /.exec(String(e.text))?.[1]).filter(Boolean).at(-1);
};
/** Only a line for the log, never a verdict, and only on a server without the mend: `byLog` false and a switch still dead. Staff works on `on`'s page, `who` presses. */
async function afterwards(ctx, on, who, { took }, byLog) {
  if (byLog || took.every(Boolean)) return;
  try {
    const token = await ownerToken(ctx);
    for (const value of [1, 0]) {
      for (const g of GATES) {
        const r = await staffCommand(ctx, token, `/console ${on.name} set ${g.global} to ${value}`);
        if (r.status !== 200 || r.ok === false) throw new Error(`the server answered ${r.status} ${r.message ?? r.error ?? ''}`);
      }
      await ctx.sleep(5_000);
    }
    const again = await press(ctx, who, false);
    ctx.log(`NOTE (not judged) by staff, on ${on.name}'s page: ${deadSwitches(again.took) ?? 'both switches work again'} for ${who.name}`);
    if (!await atRest(ctx, who, again, false)) ctx.log('NOTE (not judged) the gates are not at their first place afterwards');
  } catch (e) { ctx.log(`NOTE (not judged) staff could not try it: ${first(e)}`); }
}
/** Who is in the world by the server's log, the simulator left out. */
const inWorld = (ctx) => { const left = new Set(srv(ctx, 'player.leave_world').map((e) => e.id)); return srv(ctx, 'player.join_world').filter((e) => e.system !== true && !left.has(e.id)).map((e) => e.name); };
const start = (ctx, P, tag, n) => P.setup(`${n} in Arrille's Tradehouse`, async () => {
  const { cs } = await players(ctx, P, tag, SHOP, n);
  for (const c of cs) await waitClasses(c);
  return { cs, weak: await strong(ctx, P, cs, 2) };
});
/** The first press, which any build can do. When it was, and whether this server writes the line. */
async function firstPress(ctx, a) {
  const z = await zs(a);
  if (z.some((x, i) => Math.abs(x - GATES[i].shut) > 5)) throw new Unjudged(`the gates are not shut at the start (${z.map(Math.round)})`);
  const { took, t } = await press(ctx, a, false);
  if (deadSwitches(took)) throw new Unjudged(`the first time ${deadSwitches(took)}`);
  return { t, byLog: await until(ctx, () => toldOf(ctx, t).every((v) => v.length > 0), 3_000, 250) === true || toldOf(ctx, t).some((v) => v.length > 0) }; // the simulator tells its globals once a second
}

async function whileUp(ctx, P, n) {
  const { cs: [a, b] } = await start(ctx, P, 's10a', 2);
  const byLog = await P.setup('the simulator ends while both gates are up', async () => {
    for (const c of [a, b]) await toYard(ctx, c);
    const { t, byLog: line } = await firstPress(ctx, a), seed = await seedOf(ctx), told = toldOf(ctx, t), end = endSimulator();
    ctx.log(`   the simulator was ended ${Math.round((end - t) / 1000)} s after the press; the server's record of the two: ${JSON.stringify(seed)}, its lines: ${JSON.stringify(told)}`);
    const why = notUnderWay({ ms: end - t, limit: ENDED_MS, seed, told });
    if (why) throw new Unjudged(why);
    await Promise.all([a, b].map((c) => c.waitFor('window.omw.state.simReady === "0"', 120_000, `${c.name} is told that nobody simulates`)));
    for (const c of [a, b]) await isSimulated(c, 'the new simulator is there');
    await ctx.sleep(8_000); // the anchors and the cell
    return line;
  });
  const one = await P.setup('A at the switches again', () => press(ctx, a, byLog));
  ofPlayer(ctx, P, n, a, deadSwitches(one.took), 'both switches work again');
  const two = await P.setup('B at the switches, the gates down', async () => {
    if (one.took.some(Boolean)) {
      if (!await atRest(ctx, b, one, byLog)) throw new Unjudged(`the gates did not come to rest after A (${(await zs(b)).map(Math.round)})`);
      await ctx.sleep(3_000);
    }
    return press(ctx, b, byLog);
  });
  ofPlayer(ctx, P, n, b, deadSwitches(two.took), 'both switches work after A');
  if (!await atRest(ctx, b, two, byLog)) ctx.log('   the gates did not come to rest after B');
  await afterwards(ctx, a, b, two, byLog);
}

async function whenGone(ctx, P, n) {
  const { cs: [a], weak } = await start(ctx, P, 's10b', 1);
  const byLog = await P.setup('A, alone in the world, logs out while both gates are up, and the simulator ends', async () => {
    seam(ctx, a, "out to Seyda Neen by Position, for the simulator's body");
    await scriptMove(ctx, a, VIA, `Player->Position ${OUT.x} ${OUT.y} ${OUT.z} 0`, /^-2,-9$/, 'Seyda Neen');
    const body = await until(ctx, () => bodyOf(ctx), 90_000, 1_000);
    ctx.log(`   the simulator's body stands in ${body ?? 'no outdoor cell that the server knows of'}`);
    if (!farFromYard(body)) throw new Unjudged('the yard may stay loaded in an empty world');
    await toYard(ctx, a, OUT.via);
    const { t, byLog: line } = await firstPress(ctx, a);
    P.off(a);
    const closing = a.close();
    await Promise.all(weak.map((f) => f()));
    await closing;
    const left = await until(ctx, () => srv(ctx, 'player.leave_world').find((e) => at(e) >= t && low(e.name) === low(a.name)), 60_000);
    if (!left) throw new Unjudged('the server never saw A leave');
    const others = inWorld(ctx);
    if (others.length) throw new Unjudged(`the world is not empty: ${others.join(', ')}`);
    await ctx.sleep(25_000); // the scripts would be through by now, had they run on
    const seed = await seedOf(ctx), told = toldOf(ctx, t), ms = at(left) - t;
    ctx.log(`   A was out of the world ${Math.round(ms / 1000)} s after the press; 25 s later the server's record of the two: ${JSON.stringify(seed)}, its lines: ${JSON.stringify(told)}`);
    const why = notUnderWay({ ms, limit: GONE_MS, seed, told });
    if (why) throw new Unjudged(why);
    const end = endSimulator();
    if (!await until(ctx, () => srv(ctx, 'simpeer.ready').some((e) => at(e) >= end), 480_000, 2_000)) throw new Unjudged('no new simulator');
    return line;
  });
  const { cs: [b] } = await start(ctx, P, 's10c', 1);
  await P.setup('B on the way to the yard', () => toYard(ctx, b));
  const last = await P.setup('B at the switches', () => press(ctx, b, byLog));
  ofPlayer(ctx, P, n, b, deadSwitches(last.took), 'both switches work');
  if (!await atRest(ctx, b, last, byLog)) ctx.log('   the gates did not come to rest after B'); // the next part starts with them
  await afterwards(ctx, b, b, last, byLog); // nobody else is in the world
}

/** What the cell's record holds of its scripts (world.db, written in batches). */
async function localsOf(ctx) {
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly: true });
  try { const r = db.prepare('SELECT doc FROM cells WHERE cellKey = ?').get(CELL); return r ? JSON.parse(r.doc).memberVars ?? {} : {}; } finally { db.close(); }
}
async function readAgain(ctx, P, n) {
  const { cs: [a, b] } = await start(ctx, P, 's10d', 2);
  const byLog = await P.setup('the record is read again while both gates are up', async () => {
    for (const c of [a, b]) await toYard(ctx, c);
    const one = await firstPress(ctx, a);
    if (!await atRest(ctx, a, { took: [true, true], t: one.t }, one.byLog)) throw new Unjudged('the gates did not come to rest after the first run');
    let vars = {};
    const both = await until(ctx, async () => { vars = await localsOf(ctx); return resting(vars) >= GATES.length; }, one.byLog ? 6_000 : 30_000, 1_000);
    ctx.log(`   after one full run the record of ${CELL} has of scripts: ${JSON.stringify(vars).slice(0, 400)}`);
    if (!one.byLog && !both) throw new Unjudged("this server has no mend, and the place's record does not have both switches at rest after the first run");
    const { took, t } = await press(ctx, a, one.byLog);
    if (deadSwitches(took)) throw new Unjudged(`the second time ${deadSwitches(took)}`);
    await stageByHook(ctx, b, ERRAND.quest, ERRAND.stage, 'the order is given inside the Ghostgate');
    const here = (event) => srv(ctx, event).filter((e) => at(e) >= t && e.cellKey === CELL);
    const line = await until(ctx, () => here('phase.capture').find((e) => e.kind === 'enable' && e.from === 'stage' && e.result === 'written'), 10_000);
    const ms = line ? at(line) - t : undefined;
    ctx.log(`   the server wrote B's own place ${line ? `${(ms / 1000).toFixed(1)} s after the press (${line.refKey})` : 'never'}`);
    const why = notReadAgain({ at: ms, capped: here('phase.capped').length > 0 }) ?? notUnderWay({ ms, limit: READ_MS, seed: [undefined, undefined], told: toldBefore(ctx, t, line) });
    if (why) throw new Unjudged(why);
    await ctx.sleep(Math.max(0, t + 30_000 - Date.now())); // a whole run is 21 s
    return one.byLog;
  });
  const again = await P.setup('A at the switches again', () => press(ctx, a, byLog));
  ofPlayer(ctx, P, n, a, deadSwitches(again.took), 'both switches work again');
  const last = await P.setup('B at the switches, the gates down', async () => {
    if (again.took.some(Boolean)) {
      if (!await atRest(ctx, b, again, byLog)) throw new Unjudged(`the gates did not come to rest after A (${(await zs(b)).map(Math.round)})`);
      await ctx.sleep(3_000);
    }
    return press(ctx, b, byLog);
  });
  ofPlayer(ctx, P, n, b, deadSwitches(last.took), 'both switches work after A');
  if (!await atRest(ctx, b, last, byLog)) ctx.log('   the gates did not come to rest after B');
  await afterwards(ctx, a, b, last, byLog);
}

export const PARTS = { 355501: (ctx, P) => whileUp(ctx, P, 355501), 355502: (ctx, P) => whenGone(ctx, P, 355502), 355503: (ctx, P) => readAgain(ctx, P, 355503) };

export default (ctx) => runParts(ctx, SHOP, { id: 's2410', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2410_ONLY);
