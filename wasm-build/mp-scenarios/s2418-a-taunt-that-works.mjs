// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2418: A TAUNT THAT WORKS (OT3-1063, finding 2653). Whoever a talk has set on the player attacks when it ends, and it was they who began it. S2418_ONLY=265301 plays one part.
//   265301. Raflod the Braggart in Arrille's Tradehouse, two friends. An ordinary talk first: nothing comes of it. Then A taunts him, by the box and the keys, until he has had enough ("Taunt Success"
//           with Goodbye, INFO 32383357016832965) and says goodbye. WANTED: he goes for A and hurts A, who does nothing; then B strikes him once and A kills him, and neither has a price on the head.
//   265302. Foryn Gilnith in his shack (MV_DeadTaxman), two strangers. A means to punish him (85: his line has SetFight 100 and no StartCombat). WANTED: he goes for A and hurts A; for B he stands there and
//           fights nobody, before and after A has killed him; no price on A's head.
// RED (the live release): the window closes and he stands there; whoever strikes him then has begun it, and pays for a murder. RED too: he attacks after the ordinary talk; the stranger is fought as well.
// NOT JUDGED: another button of the box was hit, ten taunts were not enough, a kill that did not succeed.
// HOOKED (logged as SEAM): speech, personality and luck for the taunt, more health, the way to the shack, MV_DeadTaxman 40, the blows (hitn:).
// NOT PLAYED: a taunt that works a little (the Lua runner, "finding 2653"); a talk ended by walking off or by a closed page; a guard; somebody under a calm spell.
// Pinned to the retail files by server/test/s2418plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 8 and 7 minutes, a guess. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, partyUp, standingExpr } from './_phase.mjs';
import { LONG } from './_journey.mjs';
import { bot, dispositionOf, goldOf, goodbye, talkTo } from './_dialogue.mjs';
import { setStat } from './_contract.mjs';
import { aiProbeUntil } from './_companion.mjs';
import { converse, reaches, stageByHook } from './_trib.mjs';
import { Unjudged, hurtWithin, players, runParts, strong, tablesEnv } from './_parts.mjs';
import { HOME, allTo, beside, countedAs, fights, stillStands, strikes } from './_errand.mjs';
import { SHOP, TRAINER as RAFLOD } from './s1240-training-two-players.mjs';
import { TAX, WHO } from './s2386-what-the-other-left-me.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  265301: 'the one I have taunted attacks me, and neither I nor my friend is a murderer for it',
  265302: 'Foryn Gilnith goes for the one who came to punish him, and for nobody else',
};
export const NEEDS = {};
export const ORDER = [265301, 265302], EXTRA = [];
export const LIMIT_MS = { 265301: 13 * 60_000, 265302: 12 * 60_000 };
export const timeoutMs = 28 * 60_000;

export { RAFLOD, SHOP };
export const FORYN = WHO.foryn;
/** The line that ends the talk, and where "Taunt" stands: so many below "Admire", which has the focus as the box opens (openmw_persuasion_dialog.layout). */
export const ENOUGH = '32383357016832965', TAUNT_DOWN = 2, TRIES = 10;

const priceOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"')) || 0;
/** A fault for each of `cs` with a price on the head, after the time a report of a crime takes. */
async function noCrime(ctx, P, cs, why) {
  await ctx.sleep(8_000);
  for (const c of cs) { const n = await priceOf(c); if (n > 0) P.fault(`${c.name} has a price of ${n} on the head: ${why}`); }
}
/** `who` has gone for `c` by itself, and it is a real fight: it costs `c` health, who stands still and is not kept full. */
async function goesFor(ctx, c, who) {
  const f = await aiProbeUntil(ctx, c, who, (said) => /Combat/.test(said), 20_000);
  assert.ok(f.ok, `the talk is over and ${who} stands there (${f.said})`);
  const hurt = await hurtWithin(ctx, c, 60_000);
  assert.ok(hurt, `${who} fights ${c.name} on the page only: no harm in a minute`);
  ctx.log(`   ${who} goes for ${c.name}: ${hurt}`);
}
/** Taunts `who`, whose talk is open, by the box and the keys until the line that ends the talk. */
async function tauntUntilEnough(ctx, c, who) {
  const press = async (key, keyCode) => { await c.key({ key, code: key, keyCode }); await ctx.sleep(350); }, gold = await goldOf(c);
  for (let i = 1; i <= TRIES; i++) {
    await bot(c, 'persuade');
    await c.eval(`document.getElementById('canvas').focus()`);
    for (let k = 0; k < TAUNT_DOWN; k++) await press('ArrowDown', 40);
    await press('Enter', 13);
    await ctx.sleep(1_500);
    const r = await bot(c, 'question');
    if (r.question) throw new Unjudged('the box is still open: the keys did not reach it');
    if (await goldOf(c) !== gold) throw new Unjudged('another button was hit: gold was paid');
    ctx.log(`   taunt ${i}: liking ${await dispositionOf(c, who)}${r.goodbye ? ', and that was enough' : ''}`);
    if (r.goodbye) return;
  }
  throw new Unjudged(`${TRIES} taunts were not enough, or another button was hit`);
}

async function taunted(ctx, P) {
  const { a, b, stop } = await P.setup('two friends in the tradehouse, A with a sharp tongue', async () => {
    const { cs: [x, y] } = await players(ctx, P, 's18taunt', SHOP);
    await partyUp(ctx, x, [[y, 's18taunt-b']]);
    const [halt] = await strong(ctx, P, [x, y], 5);
    for (const c of [x, y]) await c.waitFor(standingExpr(RAFLOD), LONG, `${c.name} sees ${RAFLOD}`);
    for (const [kind, id] of [['skill', 'speechcraft'], ['attribute', 'personality'], ['attribute', 'luck']]) await setStat(ctx, x, kind, id, 100, 'so that a taunt works');
    return { a: x, b: y, stop: halt };
  });
  await P.setup('an ordinary talk', async () => { await talkTo(ctx, a, RAFLOD); await goodbye(a); });
  await ctx.sleep(6_000);
  if (await fights(a, RAFLOD)) throw new Error(`${RAFLOD} attacks after a talk in which nothing was said`);
  await P.setup('A taunts him', async () => { await talkTo(ctx, a, RAFLOD); await tauntUntilEnough(ctx, a, RAFLOD); });
  await stop();
  await goodbye(a);
  await goesFor(ctx, a, RAFLOD);
  await P.setup('B helps, and A kills him', async () => { await b.cmd(`hitn:${RAFLOD}:5`); await ctx.sleep(2_000); await strikes(ctx, a, RAFLOD); });
  await noCrime(ctx, P, [a, b], `${RAFLOD} struck first`);
  await countedAs(ctx, P, a, [RAFLOD], 1, 'A killed him');
}

async function punished(ctx, P) {
  const he = FORYN.who, Q = FORYN.quest;
  const { a, b, stop } = await P.setup('two strangers in the shack', async () => {
    const { cs } = await players(ctx, P, 's18foryn', HOME.cell), [halt] = await strong(ctx, P, cs, 5);
    await stageByHook(ctx, cs[0], Q, 40, 'A has heard of the murder');
    await allTo(ctx, cs, HOME.door, beside(FORYN, 50), he);
    return { a: cs[0], b: cs[1], stop: halt };
  });
  await stop();
  await converse(ctx, a, he, [...FORYN.asks, { choice: 6, expectInfo: TAX.punish }]);
  await reaches(a, Q, 85, 'A means to punish him');
  await goesFor(ctx, a, he);
  await stillStands(ctx, b, he, 3_000, 'a stranger came to punish him');
  if (await fights(b, he)) P.fault(`${he} fights the stranger too, or the stranger sees the fight`);
  await P.setup('A kills him', () => strikes(ctx, a, he));
  await noCrime(ctx, P, [a, b], `${he} struck first`);
  await stillStands(ctx, b, he, 3_000, 'a stranger killed him');
  await countedAs(ctx, P, a, [he], 1, 'A killed him');
  await countedAs(ctx, P, b, [he], 0, 'a stranger killed him');
}
export const PARTS = { 265301: taunted, 265302: punished };
const SAID = /phase\.fork|combat|assault|bounty|crime|talker_ai|npc_kill|player\.death/i;
export const LOOKS = {
  265301: [[], [RAFLOD], SAID],
  265302: [['mv_deadtaxman'], [FORYN.who], SAID],
};

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2418', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2418_ONLY);
