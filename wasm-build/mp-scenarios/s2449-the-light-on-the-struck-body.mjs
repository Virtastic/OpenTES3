// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2449: WHAT A SPELL SHOWS ON THE BODY IT LANDS ON (findings 2692, 2693 and 2654; OT3-3667, OT3-3668, OT3-3607). A acts, B stands
// by; both pages say in their log which lights they drew by the simulator's word ("[mp] OT3-3667 light ...").
//   269201: A heals the shore's mudcrab by touch. B's page shows one light for each time it landed; A's page none by that word, for
//           it drew them as A cast.
//   269202: A strikes it with an iron flameblade (fire at each blow that lands). A and B see the same number of lights: one for each
//           blow that landed (the one that killed it may have none), and none for a miss.
//   269301: it dies under A's Soul Trap with a gem in A's pack: the light of a caught soul, once on A's page and once on B's.
//   265401: a duel. B has drunk eight Potions of Reflection (20 points each): A's Fire Bite is thrown back. Both pages show it on B,
//           and the fire on A.
//   265402: the same with eight Potions of Spell Absorption: both pages show it on B.
// The pictures themselves are not judged here: they need a look (B's screen at each part).
// NOT JUDGED: 269201 when no cast landed; 269202 when no blow did, or more than the blade has charge for; 269301 when the crab died without A's trap on it; 265401 and 265402 when no
// Fire Bite reached B on the simulator. By chance (0.8^8 = 17 % for each cast) none of TRIES casts is turned once in 40,000 runs.
// HOOKS: learnspell:, setskill:, setmp*:, stance:, face:, press:, give:, equip:, use:, snapto:, sethpbase:. RETAIL DATA + managed
// peer; the engine and the peer of OT3-3607's commit or later. ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a touch lands on the crab
// while it fights; eight potions can be drunk one after the other. Two clients, about 9 minutes, estimated. Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, give, toughen } from './_journey.mjs';
import { poseOf, raisePool, snapTo } from './_dayone.mjs';
import { duel } from './_downed.mjs';
import { parseBlow } from './_hitroll.mjs';
import { RETAIL, SEYDA, deadOrGoneExpr, peerLines, seydaPair, srvEvents } from './_phase.mjs';
import { focus, probeOf, swingUntil } from './_realfight.mjs';
import { FIRE_BITE, HEAL_COMPANION, castAt, prepareCast } from './_spell.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const CLAIMS = {
  269201: 'a friend sees a touch spell land', 269202: 'both see the fire of a blade at each blow that lands',
  269301: 'both see a soul go into the gem', 265401: 'both see a spell thrown back, and it burns its caster', 265402: 'both see a spell taken in',
};
export const CRAB = 'mudcrab', CRAB_AT = { x: -15218, y: -67712, z: 200 }; // Morrowind.esm ref 341046, cell -2,-9 (s1339)
export const BLADE = 'iron flameblade', GEM = 'misc_soulgem_common', TRAP = 'soul trap';
export const REFLECT = 'p_reflection_e', ABSORB = 'p_spell_absorption_e'; // 20 points for 60 s
export const CHARGE = 10; // the blade's (flame_enu), 1 for each blow that lands: after that it rightly shows nothing
export const POTIONS = 8, TRIES = 6, HEALS = 3;

/** The lights a page drew by the simulator's word: [{ kind, effect, on }]; `on` is 'us' or the record of the body. */
export const LIGHT = /\[mp\] OT3-3667 light (strike|spell|catch|absorb|reflect|back)(?: (\w+))? on (.+?)\s*$/;
export function lightsIn(lines) {
  return lines.map((l) => LIGHT.exec(String(l).replace(/["}\]]+\s*$/, ''))).filter(Boolean)
    .map(([, kind, effect, on]) => ({ kind, effect: effect === 'nil' ? undefined : effect, on }));
}
const of = (lights, kind) => lights.filter((l) => l.kind === kind).length;

/** Finding 2692, a touch: `landed` times on the simulator; the lights on A's and B's page. */
export function judgeTouch({ landed, a, b }) {
  if (!landed) return { judged: false, why: 'no heal landed on the crab' };
  const na = of(a, 'spell'), nb = of(b, 'spell');
  return { judged: true, pass: na === 0 && nb === landed, why: `landed ${landed} times; B drew ${nb}, A ${na} by the simulator's word` };
}
/** Finding 2692, a blade: `hits` blows landed, `misses` did not. */
export function judgeBlade({ hits, misses, a, b }) {
  if (!hits) return { judged: false, why: 'no blow landed' };
  if (hits > CHARGE) return { judged: false, why: `${hits} blows landed, and the blade is empty after ${CHARGE}` };
  const na = of(a, 'strike'), nb = of(b, 'strike');
  return { judged: true, pass: na === nb && nb <= hits && nb >= Math.max(1, hits - 1), why: `${hits} blow(s) landed, ${misses} missed; A drew ${na}, B ${nb}${misses ? '' : ' (no miss: that half is not judged)'}` };
}
/** Finding 2693. */
export function judgeSoul({ trapped, a, b }) {
  if (!trapped) return { judged: false, why: 'no soul went into A\'s gem on the simulator\'s word' };
  return { judged: true, pass: of(a, 'catch') === 1 && of(b, 'catch') === 1, why: `A drew ${of(a, 'catch')}, B ${of(b, 'catch')}` };
}
/** Finding 2654: `kind` = 'reflect' or 'absorb', on B's body; a reflected spell also comes back to A. */
export function judgeTurned({ kind, casts, a, b }) {
  if (!casts) return { judged: false, why: 'no Fire Bite reached B on the simulator' };
  const na = a.filter((l) => l.kind === kind && l.on !== 'us').length, nb = b.filter((l) => l.kind === kind && l.on === 'us').length;
  const backA = a.filter((l) => l.kind === 'back' && l.on === 'us').length, backB = b.filter((l) => l.kind === 'back' && l.on !== 'us').length;
  const same = na === nb && nb >= 1, fire = kind !== 'reflect' || (backA === nb && backB === nb);
  return { judged: true, pass: same && fire, why: `${casts} cast(s): on B, A drew ${na} and B ${nb}${kind === 'reflect' ? `; the fire back on A, A drew ${backA} and B ${backB}` : ''}` };
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS);
  const say = (n, r) => (!r.judged ? v.skip(n, r.why) : r.pass ? v.ok(n, r.why) : v.fail(n, r.why));
  await v.play(async () => {
    const [a, b] = await v.need('two players in Seyda Neen', () => seydaPair(ctx, ['li-a', 'li-b']));
    const lights = () => ({ a: lightsIn(a.logMatches(/OT3-3667 light/)), b: lightsIn(b.logMatches(/OT3-3667 light/)) });
    /** What both pages drew since `from`. */
    const since = (from) => { const now = lights(); return { a: now.a.slice(from.a.length), b: now.b.slice(from.b.length) }; };
    const landed = (spell) => peerLines(ctx).filter((l) => l.includes(`CombatSpellHit on peer: spell=${spell}`) && !l.includes(' dropped:')).length;
    const crab = () => probeOf(a, CRAB);
    const touch = async () => {
      const t = await crab();
      if (!t || t.dead) return false;
      const p = await poseOf(a);
      if (!p || Math.hypot(t.x - p.x, t.y - p.y) > 120) await snapTo(ctx, a, { x: t.x + 90, y: t.y, z: t.z }, { what: 'beside the crab', within: 200 });
      const at = await crab() ?? t;
      await castAt(a, ctx, { ...at, z: at.z - 40 }); // castAt aims 60 above: over a crab's back
      return true;
    };
    await v.need('health, the blade and the gem', async () => {
      for (const c of [a, b]) { await toughen(ctx, c, 3); await c.dismissTour(3_000).catch(() => {}); }
      await give(ctx, a, BLADE); await give(ctx, a, GEM);
      for (const s of ['longblade', 'shortblade']) await a.cmd(`setskill:${s}:60`);
      await ctx.sleep(6_000); // the pack reaches the avatar
      for (const [i, c] of [a, b].entries()) await snapTo(ctx, c, { x: CRAB_AT.x + 160, y: CRAB_AT.y + i * 160, z: CRAB_AT.z }, { cell: SEYDA, what: 'the shore', within: 600 });
      for (const c of [a, b]) await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CRAB)}];return !!r&&!r.dead;})()`, 120_000, `${c.name} sees the living crab`);
    });

    // --- a touch that is over at once.
    await prepareCast(a, ctx, HEAL_COMPANION, 'restoration');
    let from = lights(), n = landed(HEAL_COMPANION);
    for (let i = 0; i < 2 * HEALS && landed(HEAL_COMPANION) < n + HEALS; i++) if (!await touch()) break;
    await ctx.sleep(2_000);
    say(269201, judgeTouch({ landed: landed(HEAL_COMPANION) - n, ...since(from) }));

    // --- the soul trap, then the blade until it is dead.
    await prepareCast(a, ctx, TRAP, 'mysticism');
    n = landed(TRAP);
    for (let i = 0; i < TRIES && landed(TRAP) === n; i++) if (!await touch()) break;
    await a.cmd(`equip:${BLADE}:16`);
    await a.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(BLADE)}) >= 0`, 15_000, 'the blade is in hand');
    await focus(a);
    await a.cmd('stance:weapon');
    await a.waitFor('window.omw.state.stance === "weapon"', 10_000, 'the blade is drawn');
    await ctx.sleep(3_000);
    from = lights();
    const t0 = Date.now(), trapOn = landed(TRAP) > n;
    await swingUntil(ctx, a, crab, async () => { const t = await crab(); return !t || t.dead; }, { holdMs: 400, budgetMs: 50_000 });
    for (const c of [a, b]) await c.waitFor(deadOrGoneExpr(CRAB), 20_000, `the crab is dead for ${c.name}`).catch(() => {});
    await ctx.sleep(3_000);
    const blows = srvEvents(ctx, 'simpeer.output', 2_000_000).filter((e) => Date.parse(e.ts) >= t0).map((e) => parseBlow(e.text)).filter((x) => x?.victim === CRAB);
    const hits = blows.filter((x) => x.success).length, drew = since(from);
    say(269202, judgeBlade({ hits, misses: blows.length - hits, ...drew }));
    // the gem says whether a soul was caught: with nobody's light that is the fault itself.
    await a.eval('if (window.omw.state) window.omw.state.itemState = null; 1');
    await a.cmd(`itemstate:${GEM}`);
    await a.waitFor("typeof window.omw.state.itemState === 'string'", 10_000, 'the gem answers');
    const trapped = String(await a.eval('window.omw.state.itemState')).toLowerCase().includes(CRAB);
    if (!trapped) ctx.log(`the gem is empty (the trap ${trapOn ? 'had landed' : 'never landed'})`);
    say(269301, judgeSoul({ trapped, ...drew }));

    // --- the duel: thrown back, then taken in.
    await v.need('the duel', async () => {
      await a.cmd('stance:none');
      await raisePool(a, 60);
      await duel(ctx, { a, b });
      await prepareCast(a, ctx, FIRE_BITE, 'destruction');
    });
    for (const [num, kind, potion] of [[265401, 'reflect', REFLECT], [265402, 'absorb', ABSORB]]) {
      await give(ctx, b, potion, POTIONS);
      await ctx.sleep(4_000);
      for (let i = 0; i < POTIONS; i++) { await b.cmd(`use:${potion}`); await ctx.sleep(400); }
      await ctx.sleep(2_000);
      ctx.log(`B has ${await countOf(b, potion)} of ${POTIONS} ${potion} left`);
      const p = await poseOf(b);
      await snapTo(ctx, a, { x: p.x + 90, y: p.y, z: p.z + 8 }, { what: 'beside B', within: 250 });
      from = lights(); n = landed(FIRE_BITE);
      for (let i = 0; i < TRIES && since(from).b.every((l) => l.kind !== kind); i++) await castAt(a, ctx, await poseOf(b));
      await ctx.sleep(2_000);
      say(num, judgeTurned({ kind, casts: landed(FIRE_BITE) - n, ...since(from) }));
      if (kind === 'reflect') await ctx.sleep(65_000); // the potions run out
    }
    for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  });
}
