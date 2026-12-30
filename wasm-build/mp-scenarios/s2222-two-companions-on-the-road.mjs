// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2222 (findings 2104, 2105, 025, 414, 741, 745, 747): A QUEST'S ESCORT AND A HIRED SWORD GO WHERE THEIR PLAYER GOES. First two strangers, each alone
// with theirs and at the same time (a place that only one player is in is where Calvus was lost, finding 2104):
//   A in Balmora with Itermerel (MG_EscortScholar2): out of the Eight Plates; a Recall leaves him in the street, A comes back and he walks on; with the guild
//     guide to Caldera; Almsivi Intervention leaves him there; "Wait here", out and in again, "Follow me"; a relog; an enemy that is A's alone.
//   B in Mournhold with Calvus Horatius: into the Legion Depot; "Wait here for me", out and in again, "Follow me"; Recall; Almsivi Intervention; a relog.
// Then as a party (A leads) in the guild hall of Caldera, both companions with them: the guide to Balmora; into the street; A's Recall, Itermerel left beside B;
//   back in the hall Itermerel waits while B's Almsivi Intervention leaves Calvus; B logs in again beside A; an enemy that only the party meets, and a second one for whoever got no blow at it.
// ONE VERDICT PER POINT (these are points, not findings; two digits after the scenario's number): 01 to 07 the escort alone, 11 to 15 the hired sword alone,
// 21 to 25 the escort in the party, 31 to 35 the hired sword in the party.
// "Comes along" = the server moved him (phase.escort_crossed) AND he stands near on the player's own screen. "Left behind" = neither, as in the original after
// Recall and Intervention (finding 025), AND he is found where he was and comes along again.
// NOT JUDGED: the door, the guide or the spell did not take the player anywhere; they were lost at an earlier point (which FAILS there); no time left; in the
// party's fight, whoever did not get to the enemy before the other one had killed it; an enemy that vanished unhurt. A companion who is gone is never
// "not judged": it FAILS the point it is found out in, also between two points (at the party, back into the hall).
// NOT SHOWN: silt strider and boat (the guide is the same window and the same code); Itermerel's arrival (s1430); that they walk every yard: indoors a jump of
// the player carries them, only the street of Balmora is walked. The party's enemy is the party's: a friend stands in the leader's world.
// SEAMS (logged): guild rank, MG_StopCompetition 100, gold, health, spells and skill; PositionCell into the Eight Plates, back to Caldera, B's journey from
// Mournhold; snapto: inside a cell; the enemies as a script's PlaceAtPC (scriptspawn:). REAL: every talk, the doors, the guide and the fares, the casts, the relogs.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Itermerel fights (a mage, Fight 30); a script line finds Balmora's doors from the temple.
// RETAIL DATA (with Tribunal) + managed peer + phase tables + TEST_HOOKS. Peer image with CL (OT3-3200, OT3-3201). Two clients. Stops by itself after 17 minutes.
// Unrun at commit. server/test/s2222plan.test.ts holds the lines, doors, places and the marker to the retail data.
import assert from 'node:assert/strict';
import { closeAll, dialogueOf, goodbye, openService, talkTo, travelTo } from './_dialogue.mjs';
import { throughDoor } from './_dayone.mjs';
import { cellOf, dist, poseOf, relogFresh, toughen, waitInCell } from './_journey.mjs';
import { BOOT, partyUp, realTables, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { prepareCast } from './_spell.mjs';
import { converse, jump, runLine, seam, skipped, stageByHook } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';
import { AT as PALACE, COURT, DEPOT, HIRE, PLAN, REC as CALVUS, REF as CALVUS_REF } from './s1981-two-hire-the-same-mercenary.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
/** From the first launch: the two alone are done by SOLO_MS, no new point begins after LAST_MS, and the run is over by about 17 minutes. */
export const SOLO_MS = 9 * 60_000, LAST_MS = 15 * 60_000;

export const CLAIMS = {
  222201: 'alone: the escort comes out of the house with their player',
  222202: 'alone: the escort takes the guild guide with their player',
  222203: 'alone: Recall leaves the escort where they stood, and they walk on when the player is back',
  222204: 'alone: Almsivi Intervention leaves the escort where they stood, and they come along when the player is back',
  222205: 'alone: an escort told to wait stays, and comes along when told to',
  222206: 'alone: the escort is there after a relog and comes along',
  222207: 'alone: the escort fights an enemy that only their player has',
  222211: 'alone: the hired sword comes through the door with their player',
  222212: 'alone: a hired sword told to wait stays, and comes along when told to',
  222213: 'alone: Recall leaves the hired sword where they stood, and they come along when the player is back',
  222214: 'alone: Almsivi Intervention leaves the hired sword where they stood, and they come along when the player is back',
  222215: 'alone: the hired sword is there after a relog and comes along',
  222221: 'party: the escort takes the guild guide with their player',
  222222: 'party: the escort comes through the door with their player',
  222223: "party: the leader's Recall leaves the escort where they stood, and they come along with the leader again",
  222224: 'party: an escort told to wait stays while everybody goes, and comes along when told to',
  222225: 'party: the escort fights an enemy that only the party meets',
  222231: "party: the friend's hired sword takes the guild guide with their player",
  222232: "party: the friend's hired sword comes through the door with their player",
  222233: "party: Almsivi Intervention leaves the friend's hired sword where they stood, and they come along when the player is back",
  222234: "party: the friend logs in again beside the leader, and the hired sword is there and comes along",
  222235: "party: the friend's hired sword fights an enemy that only the party meets",
  222241: 'party: both are through the door before their companions, and each has their own beside them',
};

export const HALL = 'Balmora, Guild of Mages', PLATES = 'Balmora, Eight Plates', CALDERA = 'Caldera, Guild of Mages', TEMPLE = 'Mournhold, Temple Courtyard', STREET = '-3,-2';
export const GUIDES = { balmora: 'masalinie merian', caldera: 'emelia duronia' };
export const ITERMEREL = 'itermerel', ITERMEREL_REF = 377937;
/** One after the other: the second comes only for whoever got no blow at the first. Small (62 and 120 long; it is put 120 from the player), and a normal weapon hurts them: a scamp shrugs those off.
 *  The second has 45 health: Itermerel's scroll kills the forager and a rat (23) before the hired sword is there. */
export const FOES = ['kwama forager', 'kagouti'];
export const JOB = { npc: 'ranis athrys', topic: "itermerel's notes", info: '12070206672109722296', before: ['MG_StopCompetition', 100] };
export const TRAVEL = { topic: 'travel together', ask: ['3064612252858131527', '1439323809325864819'], follow: { choice: 1, info: '12984269792024714940' }, wait: { choice: 2, info: '3148917781602626876' } };
/** Where players stand: where a door or a guide puts somebody down, or a knot of the cell's own path grid. */
export const AT = {
  hallDoor: { x: -506, y: -239, z: -128 }, hallMid: { x: 0, y: 0, z: -251 }, hallFar: { x: -256, y: -1024, z: -763 }, // the lower door, and beside the guide; +x of it is free for the enemy
  platesDoor: { x: -92, y: -290, z: -128 },
  streetPlates: { x: -21774, y: -12078, z: 620 }, streetHall: { x: -22067, y: -14040, z: 621 },
  walk: [{ x: -21815, y: -12455, z: 504 }, { x: -21935, y: -12844, z: 504 }], // from the Eight Plates' door, by steps that nobody is carried on
  calderaDoor: { x: 924, y: 785, z: 240 }, calderaFar: { x: 470, y: 282, z: 144 }, // +x of it is free for the enemy
  depotFar: { x: 97, y: 224, z: -128 },
  courtHall: { x: 907, y: 217, z: 3780 }, templeGate: { x: 0, y: -4704, z: 220 },
};
export const NEAR = 800, BESIDE = 300, APART = 330, STAYED = 400, FIGHT_MS = 90_000, GONE_MS = 5_000;
/** Something that stands in each cell, for a script's line (the move of the player). */
export const VIA = { [HALL]: JOB.npc, [PLATES]: 'in_hlaalu_door', [CALDERA]: GUIDES.caldera, [COURT]: 'ex_mh_palace_gate', [TEMPLE]: 'ex_mh_palace_gate', [DEPOT]: 'in_mh_door_02', [STREET]: 'hlaalu_loaddoor_ 02' };

/** The step itself could not be made: nothing is said about the companion. */
export class NotMade extends Error {}
const say = (p) => (p ? `${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z)}` : 'not on the screen');

// ---------------------------------------------------------------- the judges (pure: s2222plan.test.ts)
/** They came along to `to`. `crossed`: the server moved them; `row`: on their player's screen; `me`: the player. */
export function cameAlong({ to, crossed, row, me }) {
  assert.ok(crossed, `the server never brought them to ${to} (on the screen: ${say(row)})`);
  assert.ok(row, `the server has them in ${to}, and they are not on their player's screen`);
  assert.ok(row.dead !== true, `they are dead in ${to}`);
  assert.ok(dist(me, row) <= NEAR, `they stand ${Math.round(dist(me, row))} u from their player in ${to}`);
}
/** The server writes a companion's place down once in 10 s (escort.ts LAST_EVERY_MS): who leaves sooner after a jump finds them where they stood before it. */
const NOTED_MS = 11_000;
/** They did not come along (Recall, Intervention, told to wait). */
export function leftBehind({ to, crossed, row }) {
  assert.ok(!crossed, `they were brought along to ${to}`);
  assert.ok(!row, `they stand on the screen in ${to}, where they should not be`);
}
/** Found again where they stood. */
export function foundAgain({ before, row, me }) {
  assert.ok(row, 'they are gone from where they were left');
  assert.ok(row.dead !== true, 'they are dead where they were left');
  // Out of doors they may be on their way to their player already.
  assert.ok(dist(before, row) <= STAYED || dist(row, me) < dist(before, me), `they stood at ${say(before)} and are at ${say(row)}`);
}
/** What became of the enemy. `seen`: [{ t, row }] in order. Dead only when a row said so, or when it was hurt and has been off the screen for 5 s: a missing row alone is no death. */
export function endOf(seen) {
  if (seen.some((x) => x.row?.dead === true)) return 'dead';
  const rows = seen.filter((x) => x.row), last = seen.at(-1);
  if (!rows.length || last.row) return 'stands';
  if (last.t - rows.at(-1).t < GONE_MS) return 'stands';
  return Math.min(...rows.map((x) => x.row.hp)) < rows[0].row.hp ? 'dead' : 'vanished';
}
/** The fight. `hits`: the simulator's lines about blows at the foe, by whom. ['ok' | 'bad' | 'skip', why] */
export function fought({ who, end, hits, others }) {
  const his = hits.filter((h) => h === who).length, strangers = hits.some((h) => h !== who), said = `${his} blows by ${who}${others.map((o) => `, ${hits.filter((h) => h === o).length} by ${o}`).join('')}`;
  if (end === 'missing') return ['skip', 'the enemy never came'];
  if (end === 'vanished') return ['skip', `the enemy vanished without having been hurt (${said})`];
  if (end !== 'dead') return ['bad', `the enemy still stands after ${FIGHT_MS / 1000} s (${said})`];
  if (his > 0 || (others.length === 0 && !strangers)) return ['ok', said]; // alone: spells leave no such line, and nobody else was there
  return ['skip', `the enemy was dead before ${who} struck it (${said})`];
}
/** "hit on peer: rat by calvus horatius ok=true ..." -> 'calvus horatius' */
export const hitsOn = (lines, foe) => lines.map((l) => new RegExp(`hit on peer: ${foe} by (.+?) ok=`).exec(l)?.[1]?.toLowerCase()).filter(Boolean);
/** The spells and scrolls: no such line, but the enemy's list of who hurt it. No player strikes it, so what counts for a player (`pids`: { pid: companion }) is their companion's. */
export const spellsOn = (lines, foe, pids) => lines.map((l) => pids[new RegExp(`aggro hit: ${foe} \\S+ pid=(\\d+) \\+\\S+ magic`, 'i').exec(l)?.[1]]).filter(Boolean);

/** Finding 3865: were all players in the new cell before the first companion was brought there? `came` and `crossed`: times of the server's words. */
export const bothFirst = (came, crossed) => came.length === 2 && crossed.length === 2 && Math.max(...came) < Math.min(...crossed);
const DOOR_ROUNDS = 10, DOOR_HITS = 2;

// ---------------------------------------------------------------- a player and their companion
class Pair {
  constructor(ctx, v, c, label, rec, ref) { Object.assign(this, { ctx, v, c, label, rec, ref, lost: null, left: null }); }
  row() { return rowOf(this.c, this.rec); }
  snap(p) { return this.c.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z + 8)}`); }
  /** The server's word that they came to `to`, said since then. */
  crossed(to, since) {
    return srvEvents(this.ctx, 'phase.escort_crossed', 1e9).some((e) => String(e.refKey).startsWith(`c:${this.ref}:`) && Date.parse(e.ts) >= since && String(e.to).toLowerCase() === to.toLowerCase());
  }
  async until(fn, ms) { for (const end = Date.now() + ms; ; await this.ctx.sleep(500)) { const x = await fn(); if (x || Date.now() > end) return x; } }
  async beside(ms) {
    return this.until(async () => { const [me, row] = [await poseOf(this.c), await this.row()]; return !!me && !!row && row.dead !== true && dist(me, row) <= BESIDE; }, ms);
  }
  /** Their row; gone from the screen for 30 s is a loss, not a step that could not be made. */
  async there(when) {
    const row = await this.until(() => this.row(), 30_000);
    assert.ok(row, `they are gone from their player's screen ${when}`);
    return row;
  }
  /** Goes to them where they stand on the screen, as a player walks over. */
  async goTo() {
    const row = await this.until(() => this.row(), 30_000);
    if (!row) return false;
    await this.snap({ x: row.x + 80, y: row.y, z: row.z });
    await this.ctx.sleep(4_000); // a follow begins only once the leader was near for half a second
    return true;
  }
  /** The player goes to `spot`, more than 256 u on in the same cell, and they come after. A follow that has just begun again gets 45 s (the server tries every 15). */
  async comesTo(spot) {
    const from = await this.row();
    assert.ok(from, 'they are not on the screen');
    if (dist(from, spot) <= APART) throw new NotMade(`they stand ${Math.round(dist(from, spot))} u from the spot they should come to`);
    for (const end = Date.now() + 45_000; ;) {
      await this.goTo();
      await this.snap(spot);
      await this.ctx.sleep(1_000);
      if (await this.beside(8_000) && dist(await poseOf(this.c), spot) <= BESIDE) return;
      assert.ok(Date.now() < end, `they do not come along: they are at ${say(await this.row())}, their player at ${say(await poseOf(this.c))}`);
    }
  }
  /** Through the nearest load door. */
  async door(re, what) {
    try { return await throughDoor(this.ctx, this.c, re, what, 40_000); } catch (e) { throw new NotMade(`the door: ${String(e.message).split('\n')[0]}`); }
  }
  /** Both arrive in `to`. */
  async arrives(to, since) {
    await this.until(() => this.crossed(to, since), 30_000);
    await this.until(async () => { const [me, row] = [await poseOf(this.c), await this.row()]; return !!me && !!row && dist(me, row) <= NEAR; }, 20_000);
    const seen = { to, crossed: this.crossed(to, since), row: await this.row(), me: await poseOf(this.c) };
    this.ctx.log(`  ${this.c.name} in ${to}: ${this.rec} crossed ${seen.crossed}, at ${say(seen.row)}, player at ${say(seen.me)}`);
    // z-s2222, 29 December: the simulator had him beside his player for a minute and the page showed nobody; both friends had gone through the door within 31 ms.
    if (seen.crossed && !seen.row) for (const l of [...String(this.c.logTail(4_000)).split('\n').filter((x) => /\[mp\]/.test(x) && (x.toLowerCase().includes(this.rec) || /variant|phase|puppet|c:26068|c:377937/i.test(x))).slice(-60)]) this.ctx.log(`    PAGE ${l.slice(0, 260)}`);
    cameAlong(seen);
  }
  /** From `at`, with them beside, through the door. */
  async doorWith(at, to, re) {
    const row = await this.there('before the door');
    if (dist(row, at) > APART) await this.comesTo(at); // several tries: a follow may just have begun
    else { if (!await this.beside(3_000)) await this.goTo(); await this.snap(at); }
    assert.ok(await this.beside(20_000), `they do not come to the door with their player (${say(await this.row())}, the player at ${say(await poseOf(this.c))})`);
    await this.ctx.sleep(1_500);
    const since = Date.now();
    await this.door(re, to);
    await this.arrives(to, since);
  }
  /** Travel with the guide; the price of two is paid. */
  async ride(guide, to) {
    const { ctx, c } = this;
    let since, near = false;
    try {
      await talkTo(ctx, c, guide);
      near = await this.beside(15_000);
      await openService(c, 'Travel');
      const row = ((await dialogueOf(c))?.destinations ?? []).find((d) => String(d.name).toLowerCase() === to.toLowerCase());
      ctx.log(`  ${c.name}: ${guide} asks ${row?.price} gold to ${to}`);
      since = Date.now();
      await travelTo(c, to);
      await goodbye(c).catch(() => {});
      await closeAll(c);
      await waitInCell(c, to, 30_000, `${c.name} arrives in ${to}`);
    } catch (e) { throw new NotMade(`the guide: ${String(e.message).split('\n')[0]}`); }
    assert.ok(near, 'they did not come to the guide with their player');
    await this.arrives(to, since);
  }
  async learn(spell) {
    await this.c.cmd(`learnspell:${spell}`);
    await this.c.cmd('stance:spell');
    await this.c.waitFor('window.omw.state.stance === "spell"', 10_000, 'the spell stance is up');
  }
  /** Presses the use key until `ok`; the pool is full before each press (s452). */
  async cast(what, ok) {
    const { ctx, c } = this;
    try {
      if (what !== 'mark') await this.learn(what);
      for (let i = 0; i < 6; i++) {
        await c.cmd(`setmp:${this.pool}`);
        await c.waitFor(`Number(String(window.omw.state.selfMagicka||"").split("/")[0]) >= ${this.pool - 1}`, 15_000, 'the magicka reached the simulator').catch(() => {});
        await c.cmd('press:500');
        await ctx.sleep(3_000);
        if (await ok()) { await c.cmd('stance:none'); return; }
      }
    } catch (e) { throw new NotMade(`${what}: ${String(e.message).split('\n')[0]}`); }
    throw new NotMade(`${what} did nothing after 6 presses (in ${await cellOf(c)}, magicka ${await c.eval('window.omw.state.selfMagicka')})`);
  }
  async mark(spot) {
    await this.snap(spot);
    await this.ctx.sleep(1_500);
    await prepareCast(this.c, this.ctx, 'mark', 'mysticism');
    this.pool = this.c.mpPool;
    await this.cast('mark', async () => Number(String(await this.c.eval('window.omw.state.selfMagicka||""')).split('/')[0]) < this.pool - 10);
    this.ctx.log(`  ${this.c.name} marked at ${say(await poseOf(this.c))} in ${await cellOf(this.c)}`);
  }
  /** Casts the player away to `to`; they stay. Returns where they stood. */
  async castAway(spell, to) {
    if (!await this.beside(3_000)) await this.goTo();
    const before = await this.there('before the cast'), from = await cellOf(this.c), since = Date.now();
    if (!await this.beside(5_000)) throw new NotMade('they were not beside their player before the cast');
    await this.cast(spell, async () => await cellOf(this.c) !== from);
    const now = await cellOf(this.c);
    if (now.toLowerCase() !== to.toLowerCase()) throw new NotMade(`${spell} put the player into ${now}, not ${to}`);
    this.left = { to, since };
    await this.ctx.sleep(7_000);
    leftBehind({ to, crossed: this.crossed(to, since), row: await this.row() });
    return before;
  }
  /** Nor were they brought after their player later on, while the player was away. */
  stayed() {
    const left = this.left;
    this.left = null;
    if (left) assert.ok(!this.crossed(left.to, left.since), `they were brought to ${left.to} after their player, only later`);
  }
  /** Back in their cell: they are where they were. */
  async found(before) {
    await this.until(() => this.row(), 40_000);
    await this.ctx.sleep(2_000);
    const row = await this.row();
    this.stayed();
    this.ctx.log(`  ${this.rec}: stood at ${say(before)}, found at ${say(row)}`);
    foundAgain({ before, row, me: await poseOf(this.c) });
  }
  /** `must`: that they answer is the point itself. */
  talk(steps, must = false) {
    return converse(this.ctx, this.c, this.rec, steps).catch((e) => { const why = `the talk: ${String(e.message).split('\n')[0]}`; throw must ? new Error(why) : new NotMade(why); });
  }
  /** One point. A throw fails it; after a failure the journey goes on with them if they can still be brought along. */
  async point(n, what, fn, { until, after } = {}) {
    if (this.lost) return this.v.skip(n, this.lost);
    if (Date.now() > until) return this.v.skip(n, 'no time left');
    const began = await cellOf(this.c).catch(() => null);
    let made = true;
    try { await fn(); this.v.ok(n, what); return; } catch (e) {
      const why = String(e?.message ?? e).split('\n')[0];
      if (e instanceof NotMade) { made = false; this.v.skip(n, `${what}: ${why}`); } else this.v.fail(n, `${what}: ${why}`);
    }
    this.left = null; // of a step that broke off: they may well be brought there later
    await closeAll(this.c).catch(() => {});
    if (after) await after().catch((e) => this.ctx.log(`  ${this.c.name}: could not get back to them after "${what}": ${String(e.message).split('\n')[0]}`));
    if (this.lost) return; // their player did not come back
    if (await this.goTo().catch(() => false) && await this.beside(20_000).catch(() => false)) return;
    this.lost = `they were not with their player any more after "${what}"`;
    if (!made && began && await cellOf(this.c).catch(() => null) === began) this.v.fail(n, `${what}: the step was not made, and they are gone: their player is where it began and cannot reach them`);
  }
}

/** The enemy of `who[0]`; nobody but companions strikes it. Says for each of `who` how it went. No second enemy after `until`. */
async function fight(ctx, v, who, nums, until) {
  const c = who[0].c, pids = {};
  for (const p of who) {
    pids[String(await p.c.eval('window.omw.state.playerId'))] = p.rec;
    // A relog takes back the health toughen gave (bases_repaired), and Itermerel's scroll of Elemental Burst (40 to 65, 15 ft) killed his own player of 30.
    await toughen(ctx, p.c, 2);
  }
  let open = who.map((p, i) => ({ p, n: nums[i] }));
  for (const [k, foe] of FOES.entries()) {
    const since = Date.now(), seen = [];
    await c.cmd(`scriptspawn:${foe}`);
    const came = await c.waitFor(standingExpr(foe), 30_000, `the ${foe} stands there`).then(() => true, () => false);
    if (came) for (const stop = Date.now() + FIGHT_MS + GONE_MS; Date.now() < stop && endOf(seen.length ? seen : [{ t: 0, row: null }]) === 'stands'; await ctx.sleep(1_000)) seen.push({ t: Date.now(), row: await rowOf(c, foe) });
    const end = came ? endOf(seen) : 'missing', hp = seen.filter((x) => x.row).map((x) => Math.round(x.row.hp));
    ctx.log(`  ${foe}: ${end} after ${Math.round((Date.now() - since) / 1000)} s, health ${hp.filter((h, i) => h !== hp[i - 1]).join(' ')}`);
    const lines = srvEvents(ctx, 'simpeer.output', 1e9).filter((e) => Date.parse(e.ts) >= since).map((e) => String(e.text ?? '')), hits = [...hitsOn(lines, foe), ...spellsOn(lines, foe, pids)];
    const said = open.map((o) => [o, ...fought({ who: o.p.rec, end, hits, others: who.filter((q) => q !== o.p).map((q) => q.rec) })]);
    const more = k + 1 < FOES.length && Date.now() < until;
    open = [];
    for (const [o, how, why] of said) {
      if (how === 'ok') v.ok(o.n, `${foe}: ${why}`); else if (how === 'bad') v.fail(o.n, `${foe}: ${why}`); else if (more) open.push(o); else v.skip(o.n, `${foe}: ${why}`);
    }
    if (!open.length) return;
  }
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const v = verdicts(ctx, CLAIMS), t0 = Date.now(), solo = { until: t0 + SOLO_MS }, last = { until: t0 + LAST_MS };
  const moveTo = async (c, cell, at, why) => {
    const here = (await cellOf(c)).toLowerCase(), via = Object.entries(VIA).find(([k]) => k.toLowerCase() === here)?.[1];
    assert.ok(via, `${c.name}: nothing known to stand in "${here}" for a script's line`);
    await jump(ctx, c, via, cell, { ...at, z: at.z + 10 }, why);
  };
  await v.play(async () => {
    const [ca, cb] = await v.need('A in the guild hall of Balmora, B in the courtyard of the palace', async () => {
      const both = await Promise.all([ctx.launchClient('road-a', '', { ...BOOT, startCell: HALL }), ctx.launchClient('road-b', '', { ...BOOT, startCell: COURT })]);
      await Promise.all([[both[0], JOB.npc], [both[1], CALVUS]].map(async ([c, rec]) => {
        await c.waitFor('window.omw.state.journalSynced === "true"', 60_000, `${c.name}: the journal is there`);
        await c.waitFor(standingExpr(rec), 180_000, `${c.name} sees ${rec}`);
        await c.dismissTour(3_000).catch(() => {});
      }));
      return both;
    });
    const a = new Pair(ctx, v, ca, 'road-a', ITERMEREL, ITERMEREL_REF), b = new Pair(ctx, v, cb, 'road-b', CALVUS, CALVUS_REF);

    // ---------------------------------------------------------------- each alone
    const withItermerel = async () => {
      const c = a.c;
      try {
        await runLine(ctx, c, JOB.npc, 'Player->AddItem gold_001 400');
        await toughen(ctx, c, 2);
        seam(ctx, c, 'Mages Guild rank 1 by the faction: hook');
        await c.cmd('faction:mages guild:1');
        await stageByHook(ctx, c, ...JOB.before, "Ranis' earlier errand is not played");
        await a.mark(AT.hallDoor);
        await converse(ctx, c, JOB.npc, [{ topic: JOB.topic, expectInfo: JOB.info }]);
        await moveTo(c, PLATES, AT.platesDoor, 'the way through the town');
        await c.waitFor(standingExpr(ITERMEREL), 60_000, `${ITERMEREL} is in the Eight Plates`);
        await a.talk([{ topic: TRAVEL.topic, expectInfo: TRAVEL.ask }, { choice: TRAVEL.follow.choice, expectInfo: TRAVEL.follow.info }]);
        await ctx.sleep(4_000);
      } catch (e) { a.lost = `the escort never began: ${String(e.message).split('\n')[0]}`; ctx.log(`${c.name}: ${a.lost}`); }

      await a.point(222201, 'out of the Eight Plates', () => a.doorWith(AT.platesDoor, STREET, /^-3,-2$/), { ...solo });
      const toStreet = async () => { if (!/^-3,-2$/.test(await cellOf(a.c))) { await a.snap(AT.hallDoor); await ctx.sleep(1_000); await a.door(/^-3,-2$/, 'the street'); } };
      await a.point(222203, 'Recall from the street', async () => {
        const before = await a.castAway('recall', HALL);
        await toStreet();
        await a.found(before);
        await a.goTo();
        // The whole way, not from start to end: he had already come after the player to the end of it (r-s2222, 28 December).
        const from = await a.row();
        // From where he was left: he comes after his player as soon as they are back in the street (r-s2222b: 860 units, before the first look).
        let last = before, way = Math.hypot(from.x - before.x, from.y - before.y);
        for (const p of AT.walk) { await a.snap(p); await a.beside(25_000); const at = await a.row(); if (at && last) way += Math.hypot(at.x - last.x, at.y - last.y); last = at; }
        const [me, row] = [await poseOf(a.c), await a.row()];
        assert.ok(row && dist(me, row) <= BESIDE && way > BESIDE, `they do not walk after their player: from ${say(from)} to ${say(row)}, the player at ${say(me)}, ${Math.round(way)} units of way since ${say(before)}`);
      }, { ...solo, after: toStreet });
      await a.point(222202, 'the guide to Caldera', async () => {
        await a.comesTo(AT.streetHall);
        await a.doorWith(AT.streetHall, HALL, /guild of mages/i);
        await a.comesTo(AT.hallFar);
        await a.ride(GUIDES.balmora, CALDERA);
      }, { ...solo });
      if (!a.lost && (await cellOf(a.c)).toLowerCase() !== CALDERA.toLowerCase()) a.lost = 'the two never got to Caldera';
      const toCaldera = async () => { if ((await cellOf(a.c)).toLowerCase() !== CALDERA.toLowerCase()) await moveTo(a.c, CALDERA, AT.calderaDoor, 'the way back from the temple'); };
      await a.point(222204, 'Almsivi Intervention from Caldera', async () => {
        await a.comesTo(AT.calderaDoor);
        await ctx.sleep(NOTED_MS);
        const before = await a.castAway('almsivi intervention', STREET);
        await toCaldera();
        await a.found(before);
        await a.comesTo(AT.calderaFar);
      }, { ...solo, after: toCaldera });
      await a.point(222205, 'told to wait in Caldera', () => waits(a, AT.calderaFar, AT.calderaDoor, '-2,2', CALDERA, TRAVEL), { ...solo });
      await a.point(222206, 'a relog in Caldera', () => relogs(a, AT.calderaFar), { ...solo });
      if (a.lost || Date.now() > solo.until) v.skip(222207, a.lost ?? 'no time left');
      else { await a.goTo(); await a.snap(AT.calderaFar); await a.beside(10_000); await fight(ctx, v, [a], [222207], solo.until); }
    };

    const withCalvus = async () => {
      const c = b.c;
      try {
        await runLine(ctx, c, CALVUS, 'Player->AddItem gold_001 800');
        await toughen(ctx, c, 2);
        await b.mark(PALACE.courtDoor);
        await b.talk([{ topic: HIRE.topic, expectInfo: HIRE.offer }, { choice: HIRE.choice, expectInfo: HIRE.taken }]);
        await ctx.sleep(4_000);
      } catch (e) { b.lost = `he was never hired: ${String(e.message).split('\n')[0]}`; ctx.log(`${c.name}: ${b.lost}`); }

      const isDepot = /legion depot/i, isCourt = /courtyard/i;
      await b.point(222211, 'into the Legion Depot', () => b.doorWith(PALACE.courtDoor, DEPOT, isDepot), { ...solo });
      const toDepot = async () => { if (!isDepot.test(await cellOf(b.c))) { await b.snap(PALACE.courtDoor); await ctx.sleep(1_000); await b.door(isDepot, 'the depot'); } };
      await b.point(222212, 'told to wait in the depot', () => waits(b, AT.depotFar, PALACE.depotDoor, COURT, DEPOT, PLAN), { ...solo, after: toDepot });
      await b.point(222213, 'Recall from the depot', async () => {
        const before = await b.castAway('recall', COURT);
        await toDepot();
        await b.found(before);
        await b.goTo();
        await b.doorWith(PALACE.depotDoor, COURT, isCourt);
      }, { ...solo, after: toDepot });
      const toCourt = async () => {
        const at = (await cellOf(b.c)).toLowerCase();
        if (at === TEMPLE.toLowerCase()) await b.snap(AT.templeGate); else if (isDepot.test(at)) await b.snap(PALACE.depotDoor); else return;
        await ctx.sleep(1_500);
        await b.door(/royal palace: courtyard/i, 'the palace courtyard');
      };
      await b.point(222214, 'Almsivi Intervention from the palace', async () => {
        await toCourt();
        const before = await b.castAway('almsivi intervention', TEMPLE);
        await toCourt();
        await b.found(before);
        await b.comesTo(AT.courtHall);
      }, { ...solo, after: toCourt });
      await b.point(222215, 'a relog in the palace', () => relogs(b, PALACE.courtDoor), { ...solo });
    };

    /** Told to wait at `at`; the player goes out by the door at `door` into `out` and back in; told to come. */
    async function waits(p, at, door, out, cell, lines, others = []) {
      if (dist(await p.there('before they were told to wait'), at) > APART) await p.comesTo(at);
      await p.talk([{ topic: lines.topic, expectInfo: lines.ask }, { choice: lines.wait.choice, expectInfo: lines.wait.info }]);
      await ctx.sleep(3_000);
      const before = await p.there('after they were told to wait');
      if (dist(before, door) > NEAR - 50) throw new NotMade(`told to wait at ${say(before)}, too far from the door to be taken along by anybody's mistake`);
      await p.snap(door);
      await ctx.sleep(2_000);
      const since = Date.now(), at0 = await cellOf(p.c);
      await p.door(new RegExp(`^(?!${at0.replace(/[^a-z0-9 ]/gi, '.')}$)`, 'i'), out);
      await Promise.all(others.map((f) => f()));
      p.left = { to: out, since };
      await ctx.sleep(6_000);
      leftBehind({ to: out, crossed: p.crossed(out, since), row: await p.row() });
      await p.door(new RegExp(`^${cell.replace(/[^a-z0-9 ]/gi, '.')}$`, 'i'), cell);
      await p.found(before);
      await p.talk([{ topic: lines.topic, expectInfo: lines.ask }, { choice: lines.follow.choice, expectInfo: lines.follow.info }], true);
      await ctx.sleep(3_000);
      await p.comesTo(door);
    }
    /** A full logout and a fresh browser; they are where they were, and come to `spot`. */
    async function relogs(p, spot) {
      const before = await p.there('before the relog'), cell = await cellOf(p.c);
      await ctx.sleep(NOTED_MS);
      try {
        p.c = await relogFresh(ctx, p.c, p.label, BOOT);
        await waitInCell(p.c, cell, 60_000, `${p.label} is back in ${cell}`);
      } catch (e) { p.lost = `their player did not come back: ${String(e.message).split('\n')[0]}`; throw new NotMade(p.lost); }
      await p.found(before);
      await p.comesTo(spot);
    }

    await Promise.all([withItermerel(), withCalvus()].map((x) => x.catch((e) => ctx.log(`one of the two journeys alone broke off: ${String(e.message).split('\n')[0]}`))));

    // ---------------------------------------------------------------- the two together
    await v.need('a party in the guild hall of Caldera', async () => {
      const inCaldera = (c) => cellOf(c).then((x) => x.toLowerCase() === CALDERA.toLowerCase());
      if (!await inCaldera(a.c)) await moveTo(a.c, CALDERA, AT.calderaDoor, 'A never got there');
      if (!b.lost) { await b.goTo(); await b.beside(10_000); }
      const since = Date.now();
      if (!await inCaldera(b.c)) await moveTo(b.c, CALDERA, AT.calderaDoor, 'the way from Mournhold');
      if (!b.lost && !await b.until(() => b.crossed(CALDERA, since), 30_000)) b.lost = 'he did not come from Mournhold with B (a script moved them, no point of this run)';
      // A party puts both into another world: whoever is gone here is a loss, and FAILS the first point of theirs in the party.
      const gone = async (when) => {
        for (const p of [a, b]) if (!p.lost && !(await p.goTo() && await p.beside(20_000))) { p.lost = `they were not with their player ${when}`; v.fail(p === a ? 222221 : 222231, p.lost); }
      };
      await gone('before the party was made');
      await partyUp(ctx, a.c, [[b.c, 'road-b']]);
      await ctx.sleep(5_000);
      await gone('once the party was made');
    });

    await a.point(222221, 'the guide back to Balmora', () => a.ride(GUIDES.caldera, HALL), { ...last });
    await b.point(222231, 'the guide back to Balmora', () => b.ride(GUIDES.caldera, HALL), { ...last });
    // Whoever is not in the hall by now goes there, so that the party stays one.
    for (const p of [a, b]) if ((await cellOf(p.c)).toLowerCase() === CALDERA.toLowerCase()) { await moveTo(p.c, HALL, AT.hallFar, 'the guide did not take them'); if (!p.lost && !await p.beside(20_000)) p.lost = 'they were left in Caldera'; }

    const out = /^-3,-2$/, inside = /guild of mages/i;
    await Promise.all([a, b].map((p) => p.point(p === a ? 222222 : 222232, 'into the street', () => p.doorWith(AT.hallDoor, STREET, out), { ...last })));
    const goIn = async (p) => { if (out.test(await cellOf(p.c))) { await p.snap(AT.streetHall); await ctx.sleep(1_000); await p.door(inside, 'the guild hall'); } };
    const goOut = async (p) => { if (inside.test(await cellOf(p.c))) { await p.snap(AT.hallDoor); await ctx.sleep(1_000); await p.door(out, 'the street'); } };

    await a.point(222223, "the leader's Recall", async () => {
      await goOut(b);
      const before = await a.castAway('recall', HALL);
      const seen = await rowOf(b.c, ITERMEREL);
      // B is not on his errand: with A gone B sees B's own world, where he sits in the Eight Plates (28 December). Only who is on the walk keeps him (210, 296).
      ctx.log(`  the friend who stayed ${seen ? 'still sees them' : 'is in their own world and does not see them'}`);
      assert.ok(seen?.dead !== true, 'the friend who stayed sees them dead');
      await goOut(a);
      await a.until(() => a.row(), 40_000);
      const row = await a.row();
      assert.ok(row && row.dead !== true, 'they are gone from beside the friend');
      a.stayed();
      ctx.log(`  ${ITERMEREL}: stood at ${say(before)}, found at ${say(row)}`); // may have gone a few steps with the friend: that is meant so (findings 210, 296)
      await a.goTo();
      await a.doorWith(AT.streetHall, HALL, inside);
    }, { ...last, after: () => goOut(a) });

    // Back into the hall, Calvus with B.
    if (!b.lost && out.test(await cellOf(b.c))) await b.doorWith(AT.streetHall, HALL, inside).catch((e) => {
      const why = `back into the hall: ${String(e.message).split('\n')[0]}`;
      if (e instanceof NotMade) ctx.log(`  ${CALVUS}: ${why}`); else v.fail(222232, why);
    });
    for (const p of [a, b]) await goIn(p).catch(() => {});
    if (!b.lost && !(await b.goTo() && await b.beside(20_000))) b.lost = 'he was not with B in the guild hall';

    // Itermerel waits and B is cast out: for some seconds nobody is with either of them.
    const cast = {};
    const castB = async () => {
      if (b.lost || Date.now() > last.until) return;
      try { cast.before = await b.castAway('almsivi intervention', STREET); } catch (e) { cast.error = e; }
    };
    let castDone = false;
    await a.point(222224, 'told to wait in the guild hall', () => waits(a, AT.hallMid, AT.hallDoor, STREET, HALL, TRAVEL, [async () => { castDone = true; await castB(); }]), { ...last, after: () => goIn(a) });
    if (!castDone) await castB();
    await b.point(222233, "the friend's Almsivi Intervention", async () => {
      if (cast.error) throw cast.error;
      if (!cast.before) throw new NotMade('the spell was never cast');
      await goIn(b);
      await b.found(cast.before);
      await b.comesTo(dist(cast.before, AT.hallFar) > APART ? AT.hallFar : AT.hallDoor);
    }, { ...last, after: () => goIn(b) });

    await b.point(222234, 'the friend logs in again beside the leader', async () => {
      if (!a.lost) await a.snap(AT.hallFar); else await a.c.cmd(`snapto:${AT.hallFar.x},${AT.hallFar.y},${AT.hallFar.z}`);
      const here = await b.row();
      await relogs(b, here && dist(here, AT.hallFar) > APART ? AT.hallFar : AT.hallDoor);
    }, { ...last });

    const able = [a, b].filter((p) => !p.lost), nums = new Map([[a, 222225], [b, 222235]]);
    for (const p of [a, b]) if (p.lost) v.skip(nums.get(p), p.lost);
    if (Date.now() > last.until) for (const p of able) v.skip(nums.get(p), 'no time left');
    else if (able.length) {
      for (const p of able) { await p.goTo(); await p.snap(p === a ? AT.hallFar : { ...AT.hallFar, y: AT.hallFar.y - 70 }); await p.beside(15_000); }
      await fight(ctx, v, able, able.map((p) => nums.get(p)), last.until);
    }
    // Finding 3865: the simulator brings the companions one by one; with both players gone the second one's own player was not told. Again and again
    // through the hall's door, both keys pressed at once, until the server's log has the two players in front of both companions twice.
    if (a.lost || b.lost || Date.now() > last.until) v.skip(222241, a.lost ?? b.lost ?? 'no time left');
    else {
      let hits = 0, round = 0;
      try {
        for (; round < DOOR_ROUNDS && hits < DOOR_HITS && Date.now() < t0 + timeoutMs - 90_000; round++) {
          const outside = out.test(await cellOf(a.c)), at = outside ? AT.streetHall : AT.hallDoor, to = outside ? HALL : STREET;
          for (const p of [a, b]) {
            for (const end = Date.now() + 45_000; ;) { await p.goTo(); await p.snap(at); if (await p.beside(8_000)) break; if (Date.now() > end) throw new NotMade(`round ${round + 1}: ${p.rec} does not come to the door`); }
          }
          await ctx.sleep(1_500);
          const since = Date.now();
          await Promise.all([a, b].map((p) => p.door(outside ? inside : out, to)));
          await Promise.all([a, b].map((p) => p.arrives(to, since)));
          const of = (name) => srvEvents(ctx, name, 1e9).filter((e) => Date.parse(e.ts) >= since);
          const came = new Map(), crossed = new Map();
          for (const e of of('player.cell_change')) if (String(e.cellKey).toLowerCase() === to.toLowerCase() && !came.has(e.id)) came.set(e.id, Date.parse(e.ts));
          for (const e of of('phase.escort_crossed')) if (String(e.to).toLowerCase() === to.toLowerCase() && !crossed.has(e.refKey)) crossed.set(e.refKey, Date.parse(e.ts));
          const both = bothFirst([...came.values()], [...crossed.values()]);
          if (both) hits++;
          ctx.log(`  door round ${round + 1} to ${to}: players ${[...came.values()].map((x) => x - since).join(', ')} ms, companions ${[...crossed.values()].map((x) => x - since).join(', ')} ms: ${both ? 'both players first' : 'not this time'}`);
        }
        if (hits) v.ok(222241, `${hits} of ${round} times both players were first, and nobody was missing`); else v.skip(222241, `in ${round} rounds the players were never both first`);
      } catch (e) {
        const why = `round ${round + 1}: ${String(e?.message ?? e).split('\n')[0]}`;
        if (e instanceof NotMade) v.skip(222241, why); else v.fail(222241, why);
      }
    }
    ctx.log(`the whole of it took ${Math.round((Date.now() - t0) / 1000)} s`);
    const errs = a.c.luaErrors().concat(b.c.luaErrors());
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  });
}
