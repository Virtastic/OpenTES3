// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1342: A LOVER DIES AND RESPAWNS, AND HER AGILITY STAYS THE SAME. OT3-1063 finding 063
// (docs/sp-with-friends/063-death-lowers-ability-attributes.md; the client fix dc64aefc4, the
// login repair eca0fff74). An ability's Fortify Attribute is BASE in OpenMW, and the engine takes
// a corpse's abilities off (actors.cpp killDeadActors); the client declared the corpse's base, so
// the server stored The Lover's Agility 25 short for the whole death wait, logged the respawn as
// `state.implausible_gain stat_raise agility`, and a tab closed during the wait kept it short.
//
// What it proves, two players in Seyda Neen, [rules] downed = false, respawnDelaySeconds = 20:
//   SETUP: A learns The Lover's ability (`mooncalf ability`, Fortify Agility 25, an ST_Ability)
//     with learnspell:, as a Lover is born with it; A's base Agility rises by exactly 25 (the
//     engine's own ability path) and the server stores it (players.db, polled).
//   DEATH 1 (the wait in place): B kills A in a duel. 8 s into the wait (the death animation
//     over, the abilities off the corpse) the stored Agility is still A's living base; after the
//     respawn A's base Agility (attrof:) is the same, and the server logged no implausible_gain
//     and no stat_deferred for A's agility at any point.
//   DEATH 2 (the tab closed during the wait): A dies again and reloads the page 8 s in. The
//     stored Agility is still the living base when the page goes; after the rejoin and the
//     resumed wait's respawn, A's base Agility is still the same, stored and on A's body.
// On the old client (before dc64aefc4): the stored Agility drops by 25 at the 8 s checks, the
// respawn logs stat_raise agility from <base-25> to <base>, and after DEATH 2 A comes back with
// Agility 25 short. The server log is also checked for players.ability_repair (none expected:
// the login repair has nothing to judge when the client no longer lowers anything).
// RETAIL DATA + the managed sim peer, TEST_HOOKS engine (learnspell:, attrof:, hitp:, snapto:).
// Unrun at commit time.
import assert from 'node:assert/strict';
import { STEP, twoPlayers, duel, serverEvents } from './_downed.mjs';
import { storedDocs } from './_journey.mjs';

export const serverRules = `
[content]
enforce = "off"
[rules]
pvp = true
downed = false
respawnDelaySeconds = 20
`;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;

const LOVER_ABILITY = 'mooncalf ability';
const FORTIFY = 25;
const WAITING = '(function(){var w=JSON.parse(window.omw.state.deathWait||"{}");return w.waiting===true;})()';
const UP = '(function(){var w=JSON.parse(window.omw.state.deathWait||"{}");return w.waiting!==true&&Number(window.omw.state.hp||"0")>0;})()';
const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));

/** base/damage/modifier of one attribute on the client's own body (player.lua attrof:). */
async function attrOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.attrOf = ''; 1");
  await c.cmd(`attrof:${id}`);
  await c.waitFor('/^-?[0-9.]+\\//.test(String(window.omw.state.attrOf||""))', 10_000, `${c.name}: attrof ${id}`);
  return Number(String(await c.eval('window.omw.state.attrOf')).split('/')[0]);
}
/** A's stored base Agility: the one character whose spellbook holds the Lover's ability. */
async function storedAgility(ctx) {
  const docs = (await storedDocs(ctx)).filter((d) => (d.spells ?? []).some((s) => String(s).toLowerCase() === LOVER_ABILITY));
  if (docs.length !== 1) return undefined;
  return docs[0].stats?.attributes?.agility;
}
async function storedBecomes(ctx, want, what, ms = 20_000) {
  const until = Date.now() + ms;
  let got;
  while (Date.now() < until) {
    got = await storedAgility(ctx).catch(() => undefined);
    if (got === want) return;
    await ctx.sleep(500);
  }
  throw new Error(`${what}: stored Agility ${got}, want ${want}`);
}
/** Every server line about A's agility moving the wrong way: the 063 signature. */
function agilityFlags(ctx, name) {
  return ['state.implausible_gain', 'state.stat_deferred', 'state.progress_implausible']
    .flatMap((ev) => serverEvents(ctx, ev).filter((e) => e.player === name || e.from === name))
    .filter((e) => /agility/.test(JSON.stringify(e)));
}

export default async function run(ctx) {
  const p = await twoPlayers(ctx, 'lovera', 'loverb');
  const { a, b, idA } = p;
  await Promise.all([a.dismissTour(), b.dismissTour()]);
  await b.waitFor('window.omw.state.pvp === "true"', STEP, 'pvp on (the kill is a player blow)');

  // ---------------- SETUP: born under The Lover.
  const before = await attrOf(a, 'agility');
  await a.cmd(`learnspell:${LOVER_ABILITY}`);
  const until = Date.now() + 15_000;
  let base = before;
  while (Date.now() < until && base !== before + FORTIFY) { await ctx.sleep(500); base = await attrOf(a, 'agility'); }
  assert.equal(base, before + FORTIFY, `the Lover's ability did not raise A's base Agility by ${FORTIFY} (${before} -> ${base})`);
  await storedBecomes(ctx, base, 'the server stores the Lover\'s Agility');
  const flags0 = agilityFlags(ctx, a.name).length; // the setup's own rise may be flagged; only later lines count
  ctx.log(`A's base Agility ${before} -> ${base} with ${LOVER_ABILITY}; stored`);

  const kill = async (why) => {
    const here = await poseOf(a);
    await b.cmd(`snapto:${Math.round(here.x + 300)},${Math.round(here.y)},${Math.round(here.z + 8)}`);
    await ctx.sleep(2_000);
    await duel(ctx, p);
    await b.cmd(`hitp:${idA}:500`);
    await a.waitFor(WAITING, 60_000, `${why}: A is dead and waiting`);
  };

  // ---------------- DEATH 1: the wait in place.
  await kill('death 1');
  await ctx.sleep(8_000); // the death animation is over: the corpse's abilities are off
  const dead1 = await storedAgility(ctx);
  assert.equal(dead1, base, `8 s into the wait the server stores Agility ${dead1}: the corpse's base (want ${base})`);
  await a.waitFor(UP, 40_000, 'death 1: A respawned');
  await ctx.sleep(3_000);
  const after1 = await attrOf(a, 'agility');
  assert.equal(after1, base, `after the respawn A's base Agility is ${after1} (want ${base})`);
  await storedBecomes(ctx, base, 'death 1: stored after the respawn', 5_000);
  const f1 = agilityFlags(ctx, a.name).slice(flags0);
  assert.equal(f1.length, 0, `the respawn was flagged as an Agility raise: ${JSON.stringify(f1)}`);
  ctx.log(`ok: death 1 kept Agility ${base} (stored through the wait, on the body after it, nothing flagged)`);

  // ---------------- DEATH 2: the tab closed during the wait.
  await ctx.sleep(4_000);
  await kill('death 2');
  await ctx.sleep(8_000);
  const dead2 = await storedAgility(ctx);
  assert.equal(dead2, base, `8 s into the second wait the server stores Agility ${dead2} (want ${base})`);
  ctx.log('A reloads the page 8 s into the wait');
  await a.reload();
  await a.waitFor('window.omw.state.state === "Joined"', 180_000, 'A is back in the world after the reload');
  await a.dismissTour(3_000).catch(() => {});
  await a.waitFor(UP, 60_000, 'death 2: A respawned after the resumed wait');
  await ctx.sleep(3_000);
  const after2 = await attrOf(a, 'agility');
  assert.equal(after2, base, `after the relog and the respawn A's base Agility is ${after2} (want ${base}): the corpse's base came back`);
  await storedBecomes(ctx, base, 'death 2: stored after the respawn', 5_000);
  const f2 = agilityFlags(ctx, a.name).slice(flags0);
  assert.equal(f2.length, 0, `Agility flagged across the deaths: ${JSON.stringify(f2)}`);
  const repairs = serverEvents(ctx, 'players.ability_repair');
  ctx.log(`players.ability_repair lines: ${repairs.length}${repairs.length ? ' ' + JSON.stringify(repairs) : ''}`);

  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, 'Lua errors:\n' + c.luaErrors().join('\n'));
  ctx.log(`PASS: a Lover died twice (once with the tab closed during the wait) and her Agility stayed ${base}`);
}
