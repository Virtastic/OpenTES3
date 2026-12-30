// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2374: BACK FROM DEATH AND NOT KILLED AGAIN: two switches that go on together, [rules] respawnGraceSeconds and wolfDeathEndsNight, and deathEndsAggro in a part of its own (off in the other two).
// Whoever dies here stands up where they fell.
//   243002. Finding 2430, the maintainer's order of 27 December (OT3-3342): whoever killed A is done with A, with no time limit. ON (respawnGraceSeconds = 5): Tanisie Verethi has killed A, who stands up
//           at her side and does nothing for 60 s: not touched. B comes in: B is struck as always, and A still is not. B goes; A strikes her: she strikes back at once, and A has no bounty. She kills A
//           again; A goes out of the cave and comes in again: she attacks. OFF: she is at A again within 40 s.
//   243001. Finding 2430 (OT3-3342). A, alone in Addamasartus, is killed by Tanisie Verethi, who attacks on sight, and stands up at her side.
//           ON (45 s here): A does nothing and is not touched for 25 s; A strikes her and she strikes back at once. Killed once more, A does nothing: when the time is over she comes at A again.
//           OFF (5 s): she is at A again within 40 s of doing nothing.
//   250101. Finding 2501 (OT3-2058). A is a werewolf in Gloomy Cave at night, B a friend, and B kills A in a duel.
//           ON, and the next night A comes back among the people of Seyda Neen: within a minute A is a man or woman again, a quarter past six by A's own clock, with no bounty and not known for a werewolf,
//           nobody touches A, and B's clock has not moved. OFF: half a minute after standing up A is still a wolf.
// THE CONTROL: each part is played with the switches off first. When that does not show what is said under OFF, the part is NOT JUDGED.
// RED: with the switches on it is still as under OFF; or the time after a death never ends; or somebody saw the change and A is known for it.
// HOOKED (logged as SEAM): health set to 5 before each of her kills (sethp:), A's own blow (hitn:), the days of the disease (PCWerewolf, StartScript WereChangeScript, as in s2101), the ways, the duel's blow (hitp:).
// The switches are written into config.toml and the server started anew. For the second part the place to come back to is turned with them, from where they fell to Seyda Neen.
// THE SWITCHES ARE ON ot3-jan-walk AND ot3-jan-items AND NOT YET HERE: until then the parts are a SKIP, and red when they are named (S2374_ONLY=243001).
// NOT PLAYED: of 243002 a relog, a new body, an enemy outdoors, a guard, a quest's opponent, a summons' blow (deathendsaggro.test.ts, the Lua runner); a hostile spell, a summons or a theft that ends the time, the Ring of Hircine, a reload before they have turned back is s2479 (respawngrace2430.test.ts, wolfmorning2501.test.ts).
// Pinned to the retail files by server/test/s2374plan.test.ts. RETAIL DATA (with Bloodmoon) + phase tables + managed peer + TEST_HOOKS. A guess: 7, 9 and 8 minutes. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { CAVE, LONG, STEP, enterCave, globalOf } from './_journey.mjs';
import { snapTo, throughDoor } from './_dayone.mjs';
import { globalByHook, jump, runLine, seam } from './_trib.mjs';
import { hourOf, isNight, restTo, wolfRow } from './_bm2.mjs';
import { duel } from './_downed.mjs';
import { Unjudged, hurtWithin, inTree, players, recordOf, runParts, tablesEnv, until } from './_parts.mjs';
import { control, rulesOff, turn } from './_switch.mjs';

export const GRACE_S = 45;
export const SWITCHES = [['rules', 'respawnGraceSeconds', '5', String(GRACE_S)], ['rules', 'wolfDeathEndsNight', 'false', 'true']];
export const ENDS = [['rules', 'deathEndsAggro', 'false', 'true']];
/** Not a switch under test: where the dead stand up. "" = where they fell; the other lines of it are the harness's own. */
export const TOWN = ['rules', 'respawnCellKey', '""', '"-2,-9"'];
export const managedPeer = true;
export const serverRules = `${SCRIPT_CLASSES_RULES}\n[rules]\npvp = true\ndowned = false\nrespawnCellKey = ""\nrestSky = "personal"\n[time]\nscale = 0\n${rulesOff([...SWITCHES, ...ENDS])}`;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  243001: 'whoever comes back from death is left alone until they strike or the time is over',
  243002: 'whoever killed a player is done with them until they strike or go away, and with nobody else',
  250101: 'a werewolf who dies at night comes back in the morning, a man or woman again, and nobody has seen it',
};
export const NEEDS = { 243001: ['server/src/config.ts', 'parseRespawnGrace(t)'], 243002: ['openmw/apps/openmw/mwmp/donewith.hpp', 'class DoneWith'], 250101: ['server/src/core/wolfnight.ts', 'export function hoursToMorning'] };
export const { ORDER, EXTRA } = inTree([243001, 243002, 250101], NEEDS);
export const LIMIT_MS = { 243001: 13 * 60_000, 243002: 16 * 60_000, 250101: 14 * 60_000 };
export const timeoutMs = 46 * 60_000;

export const START = "Seyda Neen, Arrille's Tradehouse", FOE = 'tanisie verethi', LANDING = { x: 1280, y: 992, z: 480 }; // where the cave's door puts one; she stands about 920 units from it
export const DEN = { cell: 'Solstheim, Gloomy Cave', a: { x: 129, y: 1291, z: -173 }, b: { x: 40, y: 1240, z: -173 } }; // s2101
const deaths = (ctx, c) => srvEvents(ctx, 'player.death').filter((e) => e.name === c.name).length;
const barOf = async (c) => Number(String(await c.eval('window.omw.state.selfStats||""')).split('/')[0]);

/** Waits for one more death of `c` than `n`, and for `c` to stand again; when that was. */
async function backFrom(ctx, c, n, ms) {
  if (!(await until(ctx, async () => deaths(ctx, c) > n, ms))) throw new Unjudged(`${c.name} was not killed in ${ms / 1000} s`);
  if (!(await until(ctx, async () => (await barOf(c)) > 5, STEP, 250))) throw new Unjudged(`${c.name} did not stand up again`);
  return Date.now();
}
/** A, with 5 health left, beside her until she has killed A; when A stood again. */
async function killedByHer(ctx, a) {
  await a.waitFor(standingExpr(FOE), LONG, `A sees ${FOE}`);
  const n = deaths(ctx, a);
  for (const end = Date.now() + 120_000; Date.now() < end && deaths(ctx, a) === n; await ctx.sleep(6_000)) {
    const her = await rowOf(a, FOE);
    if (her) await snapTo(ctx, a, { x: her.x + 70, y: her.y, z: her.z + 10 }, { what: `beside ${FOE}` });
    await a.cmd('sethp:5');
  }
  return await backFrom(ctx, a, n, 5_000);
}
export const isWolf = async (ctx, a, want, ms) => await recordOf(ctx, a.name, (d) => (d.appearance?.isWerewolf === true) === want, ms) !== undefined;
/** A's night: the wolf, and B's blow that ends it. */
export async function wolfDies(ctx, a, b) {
  if (!isNight(await hourOf(a))) await restTo(ctx, a, 22);
  const idA = Number(await a.eval('window.omw.state.playerId'));
  await b.waitFor(`${wolfRow(idA)}.were === true`, 90_000, 'B sees A turn into the wolf');
  if (!(await isWolf(ctx, a, true, STEP))) throw new Unjudged("the server's record does not say that A is a wolf");
  await ctx.sleep(8_000); // the script is through with the change
  const n = deaths(ctx, a);
  await duel(ctx, { a, b });
  await b.cmd(`hitp:${idA}:500`); // 2000 is over the server's cap for one blow (combat.dropped)
  return await backFrom(ctx, a, n, STEP);
}

export const PARTS = {
  async 243001(ctx, P) {
    const { cs: [a] } = await P.setup('A in the cave', async () => {
      await turn(ctx, SWITCHES, false);
      const r = await players(ctx, P, 's74grace', START, 1);
      await jump(ctx, r.cs[0], 'arrille', CAVE.cell, LANDING, 'the way to the cave is not played');
      return r;
    });
    seam(ctx, a, `5 health before each of ${FOE}'s blows that are to kill`);
    await control(P, 'she comes at A again', async () => { await killedByHer(ctx, a); return (await hurtWithin(ctx, a, 40_000)) !== null || 'she left A alone for 40 s'; });
    await P.setup('the switches on', () => turn(ctx, SWITCHES, true, [a]));
    const near = async () => { const h = await rowOf(a, FOE); if (!h || h.dead) throw new Unjudged(`${FOE} is not there any more`); };
    let at = await P.setup('the second death', () => killedByHer(ctx, a));
    const early = await hurtWithin(ctx, a, 25_000);
    assert.equal(early, null, `A did nothing, and was struck ${Math.round((Date.now() - at) / 1000)} s after standing up (${early})`);
    await near();
    if (Date.now() - at > (GRACE_S - 5) * 1000) throw new Unjudged('the machine is too slow: the time was nearly over before A struck');
    await a.cmd(`hitn:${FOE}:1`);
    if ((await hurtWithin(ctx, a, 25_000)) === null) P.fault('A struck her and she does not strike back');
    at = await P.setup('the third death', () => killedByHer(ctx, a));
    const early2 = await hurtWithin(ctx, a, (GRACE_S - 5) * 1000 - (Date.now() - at));
    if (early2 !== null) P.fault(`A did nothing, and was struck ${Math.round((Date.now() - at) / 1000)} s after standing up (${early2})`);
    else if ((await hurtWithin(ctx, a, 60_000)) === null) { await near(); P.fault(`the ${GRACE_S} s are long over and she still leaves A alone`); }
  },
  async 243002(ctx, P) {
    const { cs: [a, b] } = await P.setup('A in the cave, B in the tradehouse', async () => {
      await turn(ctx, [...SWITCHES, ...ENDS], false);
      const r = await players(ctx, P, 's74ends', START, 2);
      await jump(ctx, r.cs[0], 'arrille', CAVE.cell, LANDING, 'the way to the cave is not played');
      return r;
    });
    seam(ctx, a, `5 health before each of ${FOE}'s blows that are to kill`);
    await control(P, 'she comes at A again', async () => { await killedByHer(ctx, a); return (await hurtWithin(ctx, a, 40_000)) !== null || 'she left A alone for 40 s'; });
    await P.setup('the switch on', () => turn(ctx, ENDS, true, [a, b]));
    const near = async () => { const h = await rowOf(a, FOE); if (!h || h.dead) throw new Unjudged(`${FOE} is not there any more`); };
    const beside = async () => { const h = await rowOf(a, FOE); if (h) await snapTo(ctx, a, { x: h.x + 70, y: h.y, z: h.z + 10 }, { what: `beside ${FOE}` }); };
    const bountyOf = () => a.eval('String(window.omw.state.bounty||"0")');
    const at = await P.setup('the second death', () => killedByHer(ctx, a)), since = () => Math.round((Date.now() - at) / 1000);
    const early = await hurtWithin(ctx, a, 60_000);
    assert.equal(early, null, `A did nothing, and was struck ${since()} s after standing up (${early})`);
    await near();
    // Everybody else is as before.
    await jump(ctx, b, 'arrille', CAVE.cell, LANDING, 'the way to the cave is not played');
    const [onB, onA] = await Promise.all([hurtWithin(ctx, b, 60_000), hurtWithin(ctx, a, 60_000)]);
    if (onB === null) P.fault('she leaves B alone too, whom she never killed');
    if (onA !== null) P.fault(`A did nothing, and was struck ${since()} s after standing up, with B there (${onA})`);
    await P.setup('B goes', async () => { await snapTo(ctx, b, LANDING, { what: 'the door of the cave' }); await throughDoor(ctx, b, /^-?\d+,-?\d+$/, 'the outside of the cave'); await ctx.sleep(5_000); });
    // A strikes her.
    await near();
    const was = await bountyOf();
    if (was !== '0') throw new Unjudged(`A has a bounty of ${was} before the blow`);
    await beside();
    await a.cmd(`hitn:${FOE}:1`);
    if ((await hurtWithin(ctx, a, 25_000)) === null) P.fault('A struck her and she does not strike back');
    const now = await bountyOf();
    if (now !== '0') P.fault(`A has a bounty of ${now} for striking who had killed A`);
    // Gone, and back.
    await P.setup('the third death', () => killedByHer(ctx, a));
    await P.setup('A goes out and comes in again', async () => { await snapTo(ctx, a, LANDING, { what: 'the door of the cave' }); await throughDoor(ctx, a, /^-?\d+,-?\d+$/, 'the outside of the cave'); await ctx.sleep(8_000); await enterCave(ctx, a); });
    await beside();
    if ((await hurtWithin(ctx, a, 60_000)) === null) { await near(); P.fault('A has been outside and she still leaves A alone'); }
  },
  async 250101(ctx, P) {
    const [a, b] = await P.setup('a werewolf and a friend in the cave', async () => {
      await turn(ctx, [...SWITCHES, TOWN], false);
      const { cs } = await players(ctx, P, 's74wolf', START, 2);
      await globalByHook(ctx, cs[0], 'PCWerewolf', 1, "the three days of the disease are s724's");
      await runLine(ctx, cs[0], 'arrille', 'StartScript WereChangeScript');
      for (const [c, to] of [[cs[0], DEN.a], [cs[1], DEN.b]]) await jump(ctx, c, 'arrille', DEN.cell, to, 'the way to the cave is not played');
      return cs;
    });
    await control(P, 'A stands up a wolf', async () => {
      await wolfDies(ctx, a, b);
      await ctx.sleep(30_000);
      return await isWolf(ctx, a, true, 1_000) || 'A is no wolf any more';
    });
    await P.setup('the morning after, and the switches on', async () => {
      await restTo(ctx, a, 8);
      if (!(await isWolf(ctx, a, false, 90_000))) throw new Unjudged('A stays a wolf by day');
      await turn(ctx, [...SWITCHES, TOWN], true, [a, b]);
    });
    const [bounty, known] = [await a.eval('String(window.omw.state.bounty||"0")'), await globalOf(a, 'PCKnownWerewolf') ?? 0], hour = await hourOf(b), said = srvEvents(ctx, 'time.wolf_morning').length;
    if (bounty !== '0' || known !== 0) throw new Unjudged(`A has a bounty of ${bounty} or is known already (${known}) before the second death`);
    await P.setup('the second night, and the death', () => wolfDies(ctx, a, b));
    const man = await isWolf(ctx, a, false, 60_000), told = srvEvents(ctx, 'time.wolf_morning').slice(said);
    ctx.log(`A by the server's record: ${man ? 'no wolf' : 'a wolf'}; ${JSON.stringify(told)}; A's hour ${(await hourOf(a)).toFixed(2)}, in "${await a.eval('window.omw.state.cell||""')}", ${await a.eval('window.omw.state.puppetedActors||"0"')} people and creatures about`);
    assert.ok(man, 'a minute after standing up A is still a wolf');
    const h = await hourOf(a);
    if (!(h >= 6 && h < 7)) P.fault(`A's own clock says ${h.toFixed(2)}, not the morning`);
    if (Math.abs(await hourOf(b) - hour) > 0.2) P.fault(`B's clock went from ${hour.toFixed(2)} to ${(await hourOf(b)).toFixed(2)}`);
    const hit = await hurtWithin(ctx, a, 30_000);
    if (hit !== null) P.fault(`somebody struck A in the town (${hit})`);
    const [b2, k2] = [await a.eval('String(window.omw.state.bounty||"0")'), await globalOf(a, 'PCKnownWerewolf') ?? 0];
    if (b2 !== '0') P.fault(`A has a bounty of ${b2}`);
    if (k2 !== 0) P.fault('A is known for a werewolf');
  },
};
export const LOOKS = {
  243001: [[], [FOE], /player\.death|respawn\.sent|\[mp\] respawn:|avatar blow/],
  243002: [[], [FOE], /player\.death|respawn\.sent|\[mp\] aggro|avatar blow|crime\./],
  250101: [[], [], /player\.death|respawn\.sent|time\.wolf_morning|pvp\.duel|crime\./],
};

export default async function run(ctx) {
  await runParts(ctx, '-2,-9', { id: 's2374', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2374_ONLY);
}
