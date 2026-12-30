// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2479: UP AGAIN WHERE THE SAME THING DOES NOT KILL THEM AGAIN. Five plays about dying, for [rules] respawnInside, respawnGraceSeconds and wolfDeathEndsNight, which go on together.
//   280401. Finding 2804 (OT3-3759). A vampire has been in Caius Cosades' house in Balmora and burns to death outdoors at noon.
//           ON: up behind that door ("settlement:balmora:sun"), and 30 s later alive. At ten in the evening, also ON: outside the door. OFF: outside the door at noon, and the sun has them again.
//   280402. Finding 2804. The same house, no vampire. ON, a bounty of 5000: up behind the door ("...:guards"), and nobody strikes for 30 s; 4999: outside the door. OFF, 5000: outside the door.
//   280501. Finding 2805 (OT3-3760), no switch, played with respawnInside OFF. From the Great Bazaar of Mournhold by its door into Plaza Brindisi Dorom, and dead there: up in the Bazaar ("...:before"), twice.
//   280601. Finding 2806 (OT3-3761), no switch, on the page. Whoever wears the Whitewalker dies of it, stands up with the robe in the pack and everything else on, and loses nothing for 30 s.
//   250102. Finding 2501 (OT3-2058). The werewolf's death of s2374, and the page is loaded anew in the seconds between standing up and turning back: a man or woman, no bounty, not known, alive a minute later.
// IN EVERY PLAY one death is answered once (finding 2807): a second respawn.sent within 3 s is a fault, a later one is only right with via "again".
// RED: 280401, 280402: the plain "settlement:balmora" with the switch on; 280501: up in the plaza; 280601: the robe is on and health falls; 250102: still a wolf, or known for one.
// NOT 3,000 UNITS: whoever falls that near the door is put behind it for that reason alone ("near"), so every death in Balmora is on the hill east of the town, 3,800 units away.
// HOOKED (logged as SEAM): the clan's script in place of the bite; the bounty; rest: for the hour; the way to the hill (snapto:); the deaths of 280402, 280501 and of the evening by a script's loss of
// health. The sun and the robe kill by themselves. The doors are walked through (door:enter).
// NOT PLAYED: the enemy who still stands by the door ("near"), a guard inside the house, the Mantle of Woe, Light of Day, the ring of Hircine.
// Pinned to the retail files by server/test/s2479plan.test.ts. RETAIL DATA (Tribunal, Bloodmoon) + phase tables + managed peer + TEST_HOOKS. A guess: 9, 7, 5, 5 and 6 minutes. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, srvEvents } from './_phase.mjs';
import { LONG, STEP, cellOf, countOf, globalOf, hasExpr, poseOf, reloadPage } from './_journey.mjs';
import { snapTo, throughDoor } from './_dayone.mjs';
import { clearWindows } from './_dialogue.mjs';
import { globalByHook, jump, runLine, seam } from './_trib.mjs';
import { hourOf, restTo, wolfRow } from './_bm2.mjs';
import { settledAfterRespawn } from './_probe.mjs';
import { Unjudged, hurtWithin, inTree, low, players, runParts, tablesEnv, until } from './_parts.mjs';
import { control, rulesOff, turn } from './_switch.mjs';
import { DEN, START as TAVERN, TOWN, isWolf, wolfDies } from './s2374-left-alone-after-a-death.mjs';

export const SWITCHES = [['rules', 'respawnInside', 'false', 'true'], ['rules', 'respawnGraceSeconds', '5', '30'], ['rules', 'wolfDeathEndsNight', 'false', 'true']];
export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n[rules]\npvp = true\ndowned = false\nrespawnCellKey = ""\nrestSky = "personal"\n[time]\nscale = 0\n${rulesOff(SWITCHES)}`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  280401: 'a vampire who burned by day stands up behind the town door, and outside it at night',
  280402: 'whoever is wanted dead stands up behind the town door',
  280501: 'whoever dies in a room of Mournhold stands up in the room before it',
  280601: 'what burned its wearer to death is in the pack afterwards',
  250102: 'a werewolf who dies at night and loads the page anew is a man or woman, and nobody has seen it',
};
const DOOR = ['server/src/core/comeback.ts', 'export function townReturn'];
export const NEEDS = { 280401: DOOR, 280402: DOOR, 280501: DOOR, 280601: ['openmw/files/data/scripts/mp/deathwait.lua', 'function M.harmfulWorn('], 250102: ['server/src/core/wolfnight.ts', 'export function hoursToMorning'] };
export const { ORDER, EXTRA } = inTree([280401, 280402, 280501, 280601, 250102], NEEDS);
export const LIMIT_MS = { 280401: 16 * 60_000, 280402: 12 * 60_000, 280501: 9 * 60_000, 280601: 9 * 60_000, 250102: 11 * 60_000 };
export const timeoutMs = 60 * 60_000;

export const HOUSE = { cell: "Balmora, Caius Cosades' House", who: 'caius cosades', street: '-2,-2', outside: { x: -15263, y: -12790, z: 541 } }; // the door's own spot in the street (webgpu-walk.mjs)
export const HILL = { x: -11450, y: -12800, z: 3000 }; // z: a height to fall from onto the ground
export const GUARD = 'hlaalu guard_outside'; // a line for the player needs somebody of the files near
export const BAZAAR = { cell: 'Mournhold, Great Bazaar', at: { x: -502, y: -2577, z: 378 } }, PLAZA = 'Mournhold, Plaza Brindisi Dorom', GATE = 'ex_mh_pav_gate_door';
export const ROBE = 'bm_nordic01_robe_whitewalk', HELMET = 'iron_helmet';
const LEFT_MS = 30_000, TWICE_MS = 3_000;
const worn = (id) => `String(window.omw.state.equippedIds||"").toLowerCase().indexOf(${JSON.stringify(id)}) >= 0`;
const deaths = (ctx, c) => srvEvents(ctx, 'player.death').filter((e) => e.name === c.name).length;
const respawns = (ctx) => srvEvents(ctx, 'respawn.sent', 1e9);

/** What is wrong with this way back, or null. sent: the server's answers since the death, { ms after the first, via, cellKey }; cell: where the page has them; want: { via, cell }. */
export function judgeUp({ sent, cell }, want) {
  if (!sent.length) return 'the server sent no respawn';
  const twice = sent.slice(1).find((s) => s.ms < TWICE_MS || s.via !== 'again');
  if (twice) return `one death was answered twice, ${twice.ms} ms apart ("${sent[0].via}", "${twice.via}") (finding 2807)`;
  if (sent[0].via !== want.via || low(sent[0].cellKey) !== low(want.cell)) return `up by "${sent[0].via}" in "${sent[0].cellKey}", not by "${want.via}" in "${want.cell}"`;
  return low(cell) === low(want.cell) ? null : `the server sent them to "${want.cell}" and the page has them in "${cell}"`;
}
/** Lets `die` kill `c` and says how `c` came back. `ms`: how long it may take. */
async function back(ctx, c, die, ms = LONG) {
  const n = respawns(ctx).length, d = deaths(ctx, c);
  await die().catch((e) => { if (deaths(ctx, c) === d) throw e; }); // the sun was quicker than the way to the hill
  if (!await until(ctx, () => respawns(ctx).length > n, ms)) throw new Unjudged(deaths(ctx, c) > d ? `${c.name} fell and the server sent no respawn in ${ms / 1000} s` : `${c.name} did not die in ${ms / 1000} s`);
  const all = () => { // up to the next death, which has an answer of its own
    const s = respawns(ctx).slice(n), t = Date.parse(s[0].ts);
    const next = srvEvents(ctx, 'player.death').filter((e) => e.name === c.name).map((e) => Date.parse(e.ts)).find((x) => x >= t + TWICE_MS) ?? Infinity;
    return s.filter((e) => Date.parse(e.ts) < next).map((e) => ({ ms: Date.parse(e.ts) - t, via: e.via, cellKey: e.cellKey }));
  };
  await ctx.sleep(TWICE_MS);
  await settledAfterRespawn(ctx, c);
  const seen = { sent: all(), cell: await cellOf(c), deaths: d + 1 }; // a second death before this line counts as one
  ctx.log(`   ${c.name} is up: ${JSON.stringify(seen)}, at ${JSON.stringify(await poseOf(c))}`);
  return seen;
}
/** Nothing takes health from `c`, who does nothing, for `ms`, and `c` does not die. What did, or null. */
async function harmed(ctx, c, seen, ms = LEFT_MS) {
  const lost = await hurtWithin(ctx, c, ms), again = deaths(ctx, c) - seen.deaths;
  return again > 0 ? `died again ${again} time(s)` : lost === null ? null : `lost health (${lost})`;
}
/** Was `name` still a wolf when its page went? forms: the server's state.werewolf_form lines, closes: its conn.close lines, both from the respawn on or earlier. true, false, or undefined: the page never went. */
export function wolfAtClose(name, forms, closes, since) {
  const end = closes.find((e) => e.player === name && Date.parse(e.ts) >= since);
  return end && forms.filter((e) => e.from === name && Date.parse(e.ts) <= Date.parse(end.ts)).at(-1)?.isWerewolf === true;
}
const byScript = (ctx, c, via) => async () => { seam(ctx, c, 'dies by Player->ModCurrentHealth -5000'); await runLine(ctx, c, via, 'Player->ModCurrentHealth -5000'); };
const goOut = (ctx, c) => throughDoor(ctx, c, /^-2,-2$/, 'the street');
const goIn = async (ctx, c) => {
  if (low(await cellOf(c)) === low(HOUSE.cell)) return;
  await snapTo(ctx, c, HOUSE.outside, { what: "Caius Cosades' door" });
  await throughDoor(ctx, c, /caius cosades/i, 'the house');
};
/** One character in the house, who has come in by its door: this is what the server keeps. */
async function housed(ctx, P, tag) {
  await turn(ctx, SWITCHES, false);
  const { cs: [a] } = await players(ctx, P, tag, HOUSE.cell, 1);
  await goOut(ctx, a);
  await ctx.sleep(3_000);
  await throughDoor(ctx, a, /caius cosades/i, 'the house');
  await ctx.sleep(3_000);
  return a;
}
const toHill = async (ctx, c) => { await goOut(ctx, c); await snapTo(ctx, c, HILL, { within: 300, what: 'the hill east of Balmora' }); };
const OUTSIDE = { via: 'settlement:balmora', cell: HOUSE.street };
const inside = (why) => ({ via: `settlement:balmora:${why}`, cell: HOUSE.cell });
const wanted = async (ctx, c, n) => { seam(ctx, c, `a bounty of ${n}`); await c.cmd(`bounty:${n}`); await c.waitFor(`String(window.omw.state.bounty||"0") === "${n}"`, STEP, `${c.name}: a bounty of ${n}`); await ctx.sleep(3_000); };

export const PARTS = {
  async 280401(ctx, P) {
    const a = await P.setup('a vampire in the house, who came in by its door', async () => {
      const c = await housed(ctx, P, 's79sun');
      seam(ctx, c, "StartScript Vampire_Quarra_PC (the bite and the three days are s728's)");
      await runLine(ctx, c, HOUSE.who, 'StartScript Vampire_Quarra_PC');
      await c.waitFor(hasExpr('globalVars', 'pcvampire', 1), STEP, `${c.name} is a vampire`);
      await clearWindows(ctx, c, 'after the change').catch(() => {});
      await restTo(ctx, c, 12);
      return c;
    });
    const burn = () => back(ctx, a, () => toHill(ctx, a), 120_000);
    await control(P, 'up outside the door at noon, and burning', async () => {
      const s = await burn(), wrong = judgeUp(s, OUTSIDE);
      return wrong ?? ((await harmed(ctx, a, s)) !== null || 'the sun did them nothing for 30 s');
    });
    await P.setup('in again after dark, the switches on, and noon', async () => {
      for (const h of [22, 23]) { // they die outside the door until it is dark; whoever lies dead does not rest
        await a.waitFor('Number(window.omw.state.hp||"0") > 0', STEP, `${a.name} is on their feet`);
        const now = await hourOf(a);
        if (now >= 5 && now < 20) await restTo(ctx, a, h);
      }
      await settledAfterRespawn(ctx, a);
      await goIn(ctx, a);
      await turn(ctx, SWITCHES, true, [a]);
      await restTo(ctx, a, 12);
    });
    const noon = await P.setup('burned at noon', burn), wrong = judgeUp(noon, inside('sun'));
    if (wrong) P.fault(`by day: ${wrong}`);
    else { const h = await harmed(ctx, a, noon); if (h) P.fault(`up behind the door by day, and ${h} within ${LEFT_MS / 1000} s`); }
    const night = await P.setup('the evening', async () => {
      await restTo(ctx, a, 22);
      await goIn(ctx, a);
      await toHill(ctx, a);
      const h = await hourOf(a);
      if (h < 20 && h >= 5) throw new Unjudged(`it is ${h.toFixed(1)} on their clock, not night`);
      return await back(ctx, a, byScript(ctx, a, GUARD));
    });
    const late = judgeUp(night, OUTSIDE);
    if (late) P.fault(`at night: ${late}`);
  },
  async 280402(ctx, P) {
    let a = await P.setup('A in the house, who came in by its door', () => housed(ctx, P, 's79law'));
    const fall = async (n) => { await goIn(ctx, a); await wanted(ctx, a, n); await toHill(ctx, a); return await back(ctx, a, byScript(ctx, a, GUARD)); };
    await control(P, 'up outside the door with 5000 on the head', async () => judgeUp(await fall(5000), OUTSIDE) ?? true);
    // Somebody new, and 4999 before 5000: the server takes no lower price from anybody but a guard.
    await P.setup('the switches on, for somebody new', async () => { P.off(a); await a.close(); a = await housed(ctx, P, 's79new'); await turn(ctx, SWITCHES, true, [a]); });
    const less = judgeUp(await P.setup('dead with a bounty of 4999', () => fall(4999)), OUTSIDE);
    if (less) P.fault(`bounty 4999: ${less}`);
    const s = await P.setup('dead with a bounty of 5000', () => fall(5000)), wrong = judgeUp(s, inside('guards'));
    if (wrong) P.fault(`bounty 5000: ${wrong}`);
    else { const h = await harmed(ctx, a, s); if (h) P.fault(`bounty 5000: up behind the door, and ${h} within ${LEFT_MS / 1000} s`); }
  },
  async 280501(ctx, P) {
    const a = await P.setup('A in the Great Bazaar', async () => {
      await turn(ctx, SWITCHES, false);
      return (await players(ctx, P, 's79mh', BAZAAR.cell, 1)).cs[0];
    });
    for (const time of ['first', 'second']) { // the second: the room they woke in is no room they walked into
      const s = await P.setup(`by the door into the plaza, and dead there, the ${time} time`, async () => {
        await ctx.sleep(16_000); // within 15 s of a respawn the server takes no door for a door, on purpose
        await snapTo(ctx, a, BAZAAR.at, { cell: BAZAAR.cell, what: "the Bazaar's gate" });
        await throughDoor(ctx, a, /plaza brindisi/i, 'the plaza');
        await ctx.sleep(3_000);
        return await back(ctx, a, byScript(ctx, a, GATE));
      });
      const wrong = judgeUp(s, { via: 'settlement:mournhold:before', cell: BAZAAR.cell });
      assert.equal(wrong, null, `the ${time} death in the plaza: ${wrong}`);
    }
  },
  async 280601(ctx, P) {
    const a = await P.setup('A in the house', () => housed(ctx, P, 's79robe'));
    const s = await P.setup('the Whitewalker kills its wearer', async () => {
      seam(ctx, a, `${ROBE} and ${HELMET} by equip:, which gives the thing and puts it on`);
      await a.cmd(`equip:${HELMET}:0`);
      await a.waitFor(worn(HELMET), 15_000, `${HELMET} is worn`);
      return await back(ctx, a, async () => { await a.cmd(`equip:${ROBE}:11`); await a.waitFor(worn(ROBE), 15_000, `${ROBE} is worn`); }, 240_000);
    });
    if (s.sent.slice(1).some((e) => e.ms < TWICE_MS)) P.fault('one death was answered twice (finding 2807)');
    const on = await a.eval(worn(ROBE)) === true, has = await countOf(a, ROBE), helmet = await a.eval(worn(HELMET)) === true, h = await harmed(ctx, a, s);
    ctx.log(`   up: the robe ${on ? 'worn' : 'not worn'}, ${has} in the pack; the helmet ${helmet ? 'worn' : 'off'}; ${h ?? 'nothing lost'}`);
    if (on) P.fault('stood up in the robe that killed them');
    if (h) P.fault(`after standing up ${h}`);
    if (has !== 1) P.fault(`${has} ${ROBE} in the pack, not 1`);
    if (!helmet) P.fault(`${HELMET} is off too`);
  },
  async 250102(ctx, P) {
    const [a, b] = await P.setup('a werewolf and a friend in the cave, the switches on', async () => {
      await turn(ctx, [...SWITCHES, TOWN], true);
      const { cs } = await players(ctx, P, 's79wolf', TAVERN, 2);
      await globalByHook(ctx, cs[0], 'PCWerewolf', 1, "the three days of the disease are s724's");
      await runLine(ctx, cs[0], 'arrille', 'StartScript WereChangeScript');
      for (const [c, to] of [[cs[0], DEN.a], [cs[1], DEN.b]]) await jump(ctx, c, 'arrille', DEN.cell, to, 'the way to the cave is not played');
      return cs;
    });
    const n = respawns(ctx).length;
    await P.setup('the death, and the page anew at once', async () => {
      await wolfDies(ctx, a, b);
      const idA = Number(await a.eval('window.omw.state.playerId'));
      if (await b.eval(`${wolfRow(idA)}.were === true`) !== true) throw new Unjudged('A had turned back before the page was closed (B sees no wolf)');
      const since = Date.now();
      await reloadPage(a);
      const wolf = wolfAtClose(a.name, srvEvents(ctx, 'state.werewolf_form', 1e9), srvEvents(ctx, 'conn.close', 1e9), since - 1_000);
      if (!wolf) throw new Unjudged(wolf === undefined ? "the server never saw A's page go" : "A had turned back before the page was closed (the server's line)");
    });
    const d = deaths(ctx, a), sent = respawns(ctx).slice(n);
    assert.ok(await isWolf(ctx, a, false, 60_000), 'a minute after the login A is still a wolf');
    if (sent.length !== 1) P.fault(`one death and ${sent.length} respawns`);
    const h = await harmed(ctx, a, { deaths: d }, 60_000);
    if (h) P.fault(`in the minute after the login ${h}`);
    const [bounty, known, hour] = [await a.eval('String(window.omw.state.bounty||"0")'), await globalOf(a, 'PCKnownWerewolf') ?? 0, await hourOf(a)];
    ctx.log(`   A: hour ${hour.toFixed(2)}, bounty ${bounty}, known ${known}`);
    if (bounty !== '0') P.fault(`A has a bounty of ${bounty}`);
    if (known !== 0) P.fault('A is known for a werewolf');
    if (!(hour >= 6 && hour < 7)) P.fault(`A's own clock says ${hour.toFixed(2)}, not the morning`);
  },
};
const SAID = /player\.death|respawn\.sent|\[mp\] respawn:|crime\./;
export const LOOKS = { 280401: [[], [HOUSE.who], SAID], 280402: [[], [GUARD], SAID], 280501: [[], [], SAID], 280601: [[], [HOUSE.who], SAID], 250102: [[], [], /player\.death|respawn\.sent|time\.wolf_morning|crime\./] };

export default async function run(ctx) {
  await runParts(ctx, '-2,-2', { id: 's2479', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2479_ONLY);
}
