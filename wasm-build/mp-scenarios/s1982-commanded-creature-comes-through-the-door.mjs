// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1982 (OT3-1063 finding 749): A CREATURE UNDER COMMAND COMES THROUGH THE DOOR WITH ITS CASTER, AND A FRIEND SEES IT.
// The original carries every creature that follows the player. The sim peer carried recruited followers and summons
// (s1482), so a commanded creature stood at the door until the spell ended.
//
// The play (retail; A and B are a party): the store room of Varo Tradehouse in Vos has one rat (level 2, attacks on
// sight) and one door, into the tradehouse, where nobody is hostile.
//   1. B waits in the tradehouse. A goes into the store room and casts Command Beast (5 points, 60 s) at the rat.
//   2. A walks out: the rat is in the tradehouse, on A's screen and on B's, who has never been in the store room (finding 2057).
//   3. B looks into the store room: no second rat there. B comes back.
//   4. The spell is over. A goes into the store room again: the rat, nobody's now, stays in the tradehouse (B sees it),
//      as in the original.
// SEAMS: the spell is parked on the rat by castspellat: (it costs 225 magicka, which no new character has); both players' health.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: ?start= takes the tradehouse's name; the rat, let loose after the spell, is
// still alive 20 s later (nobody strikes it; a dead one counts as there too).
// RETAIL DATA + managed peer + TEST_HOOKS. Peer with finding 749's Lua. About 7 minutes. Unrun at commit time.
// s1982plan.test.ts holds the room, the doors, the rat and the spell to the retail data.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, STEP, partyUp, peerLines, realTables, rowOf, standingExpr } from './_phase.mjs';
import { toughen, waitInCell } from './_journey.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;

export const HOUSE = 'Vos, Varo Tradehouse', STORE = 'Vos, Varo Tradehouse Storage';
export const BIGGEST = 763; // things in the largest cave
export const RAT = 'rat', SPELL = 'command beast', SPELL_S = 60;
/** Where the store room's door puts you in the tradehouse, and the tradehouse's in the store room. */
export const AT = { house: { x: -475, y: 122, z: 472 }, store: { x: 273, y: 35, z: 248 } };

const snap = (c, p) => c.cmd(`snapto:${p.x},${p.y},${p.z + 8}`);
const thereExpr = (rec) => `!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(rec)}]`;

async function through(ctx, c, from, to) {
  await snap(c, from);
  await ctx.sleep(2_000);
  await c.cmd('door:enter');
  await waitInCell(c, to, STEP, `${c.name} went through the door into ${to}`);
  await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none" && window.omw.state.isHolder !== "true"', 60_000, `${c.name}: the sim peer holds ${to}`);
}
/** The room is loaded and held; for ten seconds no rat is seen in it. */
async function noRat(ctx, c, what) {
  await ctx.sleep(4_000);
  for (let i = 0; i < 10; i++) {
    const r = await rowOf(c, RAT);
    assert.ok(!r, `${what}: ${JSON.stringify(r)}`);
    await ctx.sleep(1_000);
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const boot = { ...BOOT, startCell: HOUSE };
  const a = await ctx.launchClient('cmd-a', '', boot);
  const b = await ctx.launchClient('cmd-b', '', boot);
  for (const c of [a, b]) {
    await waitInCell(c, HOUSE, 180_000, `${c.name} starts in ${HOUSE}`);
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 120_000, `${c.name}: the sim peer holds the tradehouse`);
    assert.equal(await rowOf(c, RAT), null, `${c.name} sees a rat in the tradehouse before anything happened`);
  }
  await partyUp(ctx, a, [[b, 'cmd-b']]);
  for (const c of [a, b]) await toughen(ctx, c, 1); // B stands alone with the rat once the spell is over

  // --- 1. the store room, and the spell.
  await through(ctx, a, AT.house, STORE);
  await a.waitFor(standingExpr(RAT), 60_000, 'the rat of the store room');
  await ctx.sleep(3_000); // the avatar stands in the room on the peer too
  const mark = peerLines(ctx).length;
  const landed = () => peerLines(ctx).slice(mark).filter((l) => l.includes('CombatSpellHit on peer') && l.toLowerCase().includes(SPELL));
  await a.eval('window.omw.state.castAt = ""; 1');
  await a.cmd(`castspellat:${SPELL}:${RAT}`);
  await a.waitFor(`window.omw.state.castAt === ${JSON.stringify(`cast:${SPELL}`)}`, STEP, `the hook cast ${SPELL}`);
  for (const until = Date.now() + STEP; !landed().length && Date.now() < until;) await ctx.sleep(500);
  assert.ok(landed().length, `${SPELL} never reached the sim peer: nothing was tested`);
  const cast = Date.now();
  ctx.log(landed()[0].slice(-200));
  await ctx.sleep(3_000);

  // --- 2. out, with it.
  await through(ctx, a, AT.store, HOUSE);
  const peerSaid = () => peerLines(ctx).slice(mark).filter((l) => /\brat\b|carried|command/i.test(l)).slice(-10).join('\n    ');
  for (const c of [a, b]) {
    await c.waitFor(thereExpr(RAT), STEP, `the rat came out`).catch((e) => {
      throw new Error(`${c.name} sees no rat in the tradehouse: it stayed behind (finding 749). ${e.message}\n    the peer: ${peerSaid() || 'nothing'}`);
    });
  }
  const took = Math.round((Date.now() - cast) / 1000);
  assert.ok(took < SPELL_S, `SCENARIO ASSUMPTION: all this while the spell held (${took} s of ${SPELL_S})`);
  const r = await rowOf(b, RAT);
  ctx.log(`the rat stands in the tradehouse ${took} s after the cast, on both screens; on B's at (${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.z)})`);

  // Finding 2057: B had never loaded the store room, so B's page had to load it to know the rat at all. B is waiting in the room and
  // must not see the picture stop. The store room has 68 things; the largest cave of the game has 763 (Vassamsi Grotto).
  const line = b.logMatches(/actor rat came out of .* loaded in [\d.]+ ms/).at(-1);
  if (line) {
    const [, ms, n] = /loaded in ([\d.]+) ms \((\d+) things\)/.exec(line) ?? [];
    ctx.log(`B's page loaded the store room in ${ms} ms (${n} things): ${Math.round(ms / n * BIGGEST)} ms for the largest cave at that rate`);
    assert.ok(ms / n * BIGGEST < 500, `finding 2057: the largest cave would stop B's picture for ${Math.round(ms / n * BIGGEST)} ms`);
  } else ctx.log("B's page knew the rat already: finding 2057 was not tested");

  // --- 3. one rat.
  await through(ctx, b, AT.house, STORE);
  await noRat(ctx, b, 'a second rat in the store room, on B\'s screen');
  await through(ctx, b, AT.store, HOUSE);
  await b.waitFor(thereExpr(RAT), STEP, 'B sees the rat in the tradehouse again');

  // --- 4. the spell is over: it stays where it is.
  await ctx.sleep(Math.max(0, cast + (SPELL_S + 20) * 1000 - Date.now()));
  await through(ctx, a, AT.house, STORE);
  await noRat(ctx, a, 'the spell is over, and the rat came along all the same');
  assert.ok(await rowOf(b, RAT), 'the rat is in neither room: it was lost at the door');

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: the commanded rat came through the door with A, B saw it, there was never a second one, and it stayed when the spell was over');
}
