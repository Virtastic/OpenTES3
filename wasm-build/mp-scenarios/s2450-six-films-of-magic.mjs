// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2450: SIX FILMS OF MAGIC: who does it (A), who is struck (B), the friend beside them (C). Each part has its own players; S2450_ONLY=3667,3668 plays only those.
//   3668  soul (OT3-3668), A and C: A traps the crab of the shore, C kills it. WANTED: a light at the corpse on both pages. Before the death C strikes it for one point: no light then, or the part tells nothing.
//   3667  touch (OT3-3667), A, B and C: fire bite, absorb health, a cure. WANTED: a light at B on C's page for all three.
//   3670  blade (OT3-3667, OT3-3670), A, B and C: twenty swings of a sword that casts when it strikes. WANTED: a light on A's and C's page for each blow of the simulator, and for nothing else.
//   3669  bolts (OT3-3669, OT3-1255), A, B and C: fire, frost and shock, without and with an area, at a person and at the ground, then into the sea. WANTED: C sees each fly and end in light. The rest is for the eye.
//   2730  brightness (OT3-2730), A and B: five hits on low, medium and high, each at its brightest. WANTED: every hit was filmed, less the glow of the caster's own hands; how it looks is for the eye.
//   10    ten mages, C and ten bots (server/bots/mages.ts): 20 s of nothing, of shock, of fire: pictures a second and draws. A MEASUREMENT: only with MEASURE_ON=1, and nothing else on the machine.
// THE CONTROL. A light is counted in the pictures (film-light.mjs), at the place where the struck body stands in the middle of the page. It counts only when the same place stayed dark in a film in which nothing may
// shine there (A heals themself; a sword without magic, and the magic one with nobody before it; a scratch). Where something shines there anyway, a bolt in flight or the glow of the caster's own hands (3669, 2730, and
// the caster's page in 3667 and 3668), a film of the same cast at nobody is taken off, moment by moment. "No light" is a fault only where a light of that kind CAN be counted: C sees the fire bite, which lasts and is on
// every screen today; the caster's page shows the absorb and the cure; the page showed the trap land on the crab. A film with under three pictures before the press, or with a hole of 300 ms in the two seconds after it,
// says nothing: it is taken again, and in the end NOT JUDGED. Never a verdict from pictures of nothing.
// A red hit in 3669: look at the film first, for the 250 ms round a passing bolt can take a small light away. In 3668 the friend's page may not show the trap land on a build without OT3-3667: then only the catcher's half can be red there.
// BEFORE THE MENDS: 3667 red for absorb health and the cure and green for fire bite; 3668 red on both pages; 3670 red on A's page (a flash by the page's own dice). AFTER: green. The films are the same.
// s2449 counts the same lights by the pages' own log, on two pages, with the mend only; here are the pictures, and a red before the mend.
// THE PLACE. The crab's shore west of Seyda Neen: nobody within 3,000 units but the crab, so a burst strikes nobody else. Dark is 1:00 there, not a tomb: a tomb's passage has no room for somebody 5 m to the side.
// "A wall" is the ground: the same burst on the same kind of surface, and OT3-1255 asks about the ground. The sea is at the point past the docks.
// SETTINGS: S2450_HOURS=night,noon (the first is judged; the second is filmed for the touches, and judged where the fire bite shows by day), S2450_TIER=high|mid|low. Renderer: HARNESS_RENDERER. One card, one lane.
// LOOK: harness-out/s2450/<renderer>-<tier>/<part>.html, a picture every 50 ms, its time under it.
// SEAMS (logged): snapto:, learnspell:, setskill:, more health and magicka, give:, equip:, hitn: for the crab, the duel by the social: hook, the hour by rest:, the weather by ChangeWeather.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the shore is level for 350 units to one side; the squares of film-light.mjs tell a flash from a body that flinches; the browser sends pictures of three pages often enough.
// Retail ids, reach and area are pinned by server/test/s2450plan.test.ts. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { film, filmSheet } from '../film.mjs';
import { blindOf, boxAt, canTell, dice, gridsOf, isLit, leftOf, lightOf, sayLight } from '../film-light.mjs';
import { duel } from './_downed.mjs';
import { barsOf, poseOf, snapTo } from './_dayone.mjs';
import { give } from './_journey.mjs';
import { measuring } from './_measure.mjs';
import { Unjudged, runParts, until } from './_parts.mjs';
import { SEYDA, rowOf } from './_phase.mjs';
import { CRAB, HOUR, RENDERER, RULES, SHORE, SIDE, TIERS, flat, hour, look, noCrab, players as shorePlayers, shape, stand } from './_shore.mjs';
import { prepareCast } from './_spell.mjs';
import { seam } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const windowSize = '1280,720';
export const serverRules = RULES;

export const CLAIMS = {
  3668: 'a soul that goes into the gem is seen at the corpse, by who caught it and by a friend',
  3667: 'a friend sees the light of a touch spell on whoever is touched',
  3670: 'a sword that casts when it strikes flashes with each blow and with nothing else',
  3669: "a friend's bolts fly and end in light where they strike",
  2730: 'five hits are filmed at their brightest on low, medium and high',
  10: 'ten mages: pictures a second and draws',
};
const ALL = [3668, 3667, 3670, 3669, 2730, 10];
// 3668 first: it needs the living crab, which every other part does away with.
export const ORDER = ALL.filter((n) => n !== 10 || measuring()), EXTRA = ALL.filter((n) => !ORDER.includes(n)), NEEDS = {};
/** Pages open at the same time. */
export const PAGES = { 3668: 2, 3667: 3, 3670: 3, 3669: 3, 2730: 2, 10: 1 };
export const LIMIT_MS = { 3668: 12 * 60_000, 3667: 20 * 60_000, 3670: 16 * 60_000, 3669: 20 * 60_000, 2730: 30 * 60_000, 10: 10 * 60_000 };
export const timeoutMs = 112 * 60_000;

export { CRAB, SHORE, SIDE };
export const GEM = 'misc_soulgem_common', TRAP = 'soul trap';
/** The waterline lies some 200 units before the point; WATER is 770 out, over water 300 deep. */
export const POINT = { x: -14345, y: -76800, z: 400 }, WATER = { x: -15050, y: -77130, z: 0 };
/** B stands on the shore's middle, A this far east of B, C this far to the side. */
export const REACH = 140, SHOT = 300;
export const TOUCH = [ // [spell, school's skill, what it is]
  ['fire bite', 'destruction', 'fire: lasts, on every screen today'],
  ['absorb health', 'mysticism', 'absorb'],
  ['cure common disease other', 'restoration', 'a cure'],
];
export const SELF = ['hearth heal', 'restoration'];
export const BLADE = 'iron flamesword', PLAIN = 'iron longsword', SWINGS = 20, FRESH_EVERY = 6, SKILL = 40, WRONG_MAY = 2;
export const BOLTS = { // [without an area, with one]; the game has no bolt of frost alone without an area
  fire: ['burning hand', 'fireball'], shock: ['smite the ungodly', 'shockball'],
};
export const HITS = [['fire bite', 'destruction'], ['frostbite', 'destruction'], ['shocking touch', 'destruction'], ['absorb health', 'mysticism'], ['cure common disease other', 'restoration']];
export const MAGES = 10, MAGE_S = 20;
const TIER = TIERS.includes(process.env.S2450_TIER ?? '') ? process.env.S2450_TIER : 'high';
/** "night,noon" -> the hours to film at; the first is the judged one. */
export function hoursOf(text) {
  const some = String(text || 'night,noon').split(',').map((s) => s.trim()).filter(Boolean), odd = some.filter((h) => !(h in HOUR));
  if (odd.length) throw new Error(`S2450_HOURS: ${odd.join(', ')} is none of ${Object.keys(HOUR).join(', ')}`);
  return some;
}
const HOURS = hoursOf(process.env.S2450_HOURS);

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'wasm-build', 'harness-out', 's2450', `${RENDERER}-${TIER}`);
const sheets = {};
/** The films of part `n` so far, in a page that can be looked at while the run goes on. */
function show(n, ...films) {
  (sheets[n] ??= []).push(...films);
  writeFileSync(join(OUT, `${n}.html`), filmSheet(`s2450 ${n}, ${RENDERER}, ${TIER}: ${CLAIMS[n]}`, sheets[n]));
}

/** The simulator's lines since `mark`. */
const said = (ctx, mark) => ctx.serverLogSince(mark).text.split('\n').flatMap((l) => {
  if (!l.includes('"event":"simpeer.output"')) return [];
  try { const e = JSON.parse(l.slice(l.indexOf('{'))); return Array(e.times ?? 1).fill(String(e.text ?? '')); } catch { return []; }
});
const now = (ctx) => ctx.serverLogSince(Infinity).mark;
/** Did this spell reach a body on the simulator? */
export const landed = (lines, spell) => lines.some((l) => l.includes(`CombatSpellHit on peer: spell=${spell} net=`) && !/resolved=NO\b|dropped: body/.test(l));
/** What a page's film says of a light that should be there: 'light', 'none' (a fault: such a light was counted on this page before, `proven`), or null: it cannot say. */
export const verdict = (lit, proven) => (lit ? 'light' : proven ? 'none' : null);
/** Why "no light where the bolt struck" would be no fault: null, or what the pictures cannot tell. `under`: the same bolt without the hit; `proven`: this page has shown a light in the place before. */
export function burstSays(under, proven) {
  if (under && !canTell(leftOf(under))) return 'the place is still lit when the same bolt has gone by';
  return proven ? null : 'no light was ever counted there, not even of a bolt that flew by';
}
/** The swings a page may be judged by: those whose film has no hole, once four blows and four misses are among them. -> dice, or null */
export function counted(swings) { const d = dice(swings); return d.blows >= 4 && d.misses >= 4 ? d : null; }
const full = async (c) => { if (c.top) await c.cmd(`sethp:${c.top}`); };

/** The players of a part, strong and filled, at the first hour. */
const players = (ctx, P, tag, names, more = {}) => { mkdirSync(OUT, { recursive: true }); return shorePlayers(ctx, P, `s50${tag}`, names, { tier: TIER, at: HOURS[0], ...more }); };
/** B (or nobody) in the middle, A `far` east of it, C to the side that is level. -> their places, and the middle. */
async function stage(ctx, P, { a, b, c, far = REACH }) {
  return P.setup('everybody in place', async () => {
    const mid = await stand(ctx, b ?? c, SHORE);
    const pa = await stand(ctx, a, { ...SHORE, x: SHORE.x + far }, mid);
    let pc = null;
    for (const dy of c ? [SIDE, -SIDE] : []) { pc = await stand(ctx, c, { ...SHORE, y: SHORE.y + dy }, mid).catch((e) => { ctx.log(`   ${e.message}`); return null; }); if (pc) break; }
    if (c && !pc) throw new Error('no level place beside them');
    if (b) await look(b, pa, 60);
    if (c) await look(c, mid, 60);
    await ctx.sleep(2_000);
    return { mid, pa, pc };
  });
}
const schooled = new Set();
/** The spell in hand; the first one brings the magicka for all of them (the server takes one step of it at a time). */
async function ready(ctx, a, [spell, skill]) {
  if (!schooled.has(a.name)) { schooled.add(a.name); seam(ctx, a, 'spells learned, skill 100, magicka'); return prepareCast(a, ctx, spell, skill); }
  await a.cmd(`learnspell:${spell}`);
  await a.cmd(`setskill:${skill}:100`);
  await a.cmd('stance:spell');
  await ctx.sleep(2_500);
}
/** Films `eyes` = [{ c, who, box, under }] while `act` runs, and for `ms`. The zero is the press. -> [{ who, film, light, blind }]: light = null where there is no box, blind = why the film cannot be trusted, or null.
 *  `under`: the light of the same thing at nobody, taken off. */
async function shoot(ctx, n, name, what, wanted, eyes, act, { ms = 3_600, everyMs = 50, keep = true, size = 960 } = {}) {
  const reels = [];
  for (const e of eyes) reels.push(await film(e.c, OUT, { name: `${n}-${name}-${e.who}`, what: `${what}, on the page of the ${e.who}`, look: wanted, everyMs, fromMs: -900, maxWidth: size, maxHeight: Math.round(size * 9 / 16) }));
  let threw = null;
  await ctx.sleep(900);
  for (const r of reels) r.zero();
  const t0 = Date.now();
  await act().catch((e) => { threw = e; });
  await ctx.sleep(Math.max(0, t0 + ms - Date.now()));
  const films = [];
  for (const r of reels) films.push(await r.stop());
  if (keep) show(n, ...films);
  if (threw) throw threw;
  const out = [];
  for (const [i, e] of eyes.entries()) {
    const grids = e.box ? await gridsOf(e.c, OUT, films[i], e.box) : null, blind = grids && blindOf(grids);
    if (blind) ctx.log(`   ${n}-${name}, ${e.who}: ${blind}: this film says nothing`);
    out.push({ who: e.who, film: films[i], blind, light: grids && !blind ? lightOf(grids, { untilMs: ms, under: e.under?.series ?? null }) : null });
  }
  return out;
}
const whole = (got) => got.every((e) => !e.blind);
/** Takes a film until it has no hole, three times at most: `take(i)` answers what shoot does. */
async function clean(what, take) {
  let got;
  for (let i = 0; i < 3; i++) { got = await take(i); if (whole(got)) return got; }
  throw new Unjudged(`${what}: ${got.find((e) => e.blind).blind}, three times: the page draws too seldom to be counted`);
}
/** `a` turns away from everybody and casts the spell in hand at nobody: what its own hands and the cast itself show at `eyes`. */
async function atNobody(ctx, n, name, spell, a, pa, eyes, opt = {}) {
  return clean(`${spell} at nobody`, async (i) => {
    await a.cmd(`setmp:${a.mpPool}`);
    await look(a, { ...pa, x: pa.x + 400 }, 60);
    await ctx.sleep(1_200);
    return shoot(ctx, n, `${name}-nobody${i ? `-${i + 1}` : ''}`, `${spell}, cast at nobody`, 'What shines here is no hit: it is taken off.', eyes, () => press(a), opt);
  });
}
const press = (c) => c.cmd('press:500');
const boxFor = async (c, dist, w = 40, h = 38) => boxAt(dist, w, h, await shape(c));

// ---------------------------------------------------------------------------------------------------------------- soul
async function soul(ctx, P) {
  const [a, c] = await players(ctx, P, 'soul', ['a', 'c'], { steps: 2 });
  await P.setup('the crab lives', async () => {
    await stand(ctx, a, { ...SHORE, x: SHORE.x + 120 });
    await stand(ctx, c, { ...SHORE, y: SHORE.y + SIDE });
    await c.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CRAB)}];return !!r&&r.dead!==true;})()`, 120_000, `C sees the living ${CRAB}`);
    seam(ctx, a, `one empty ${GEM}`);
    await give(ctx, a, GEM, 1);
    await ctx.sleep(6_000); // the simulator looks for the gem in its own copy of A's pack
    await ready(ctx, a, [TRAP, 'mysticism']);
  });
  const eyes = async () => {
    const r = await rowOf(c, CRAB), pa = await poseOf(a), pc = await poseOf(c);
    if (!r || r.dead) throw new Unjudged(`the ${CRAB} is gone before its time`);
    await Promise.all([look(a, r, 25), look(c, r, 25)]);
    await ctx.sleep(500);
    return [{ c: a, who: 'catcher', box: await boxFor(a, Math.max(60, flat(r, pa)), 45, 40) }, { c, who: 'friend', box: await boxFor(c, flat(r, pc), 45, 40) }];
  };
  const reach = async () => {
    const r = await rowOf(a, CRAB);
    if (!r || r.dead) throw new Error(`the ${CRAB} is gone`);
    if (flat(r, await poseOf(a)) > 130) await stand(ctx, a, { x: r.x + 90, y: r.y, z: r.z + 60 });
    await full(a);
    await a.cmd(`setmp:${a.mpPool}`);
  };
  // Can a light be counted at the crab at all? The trap itself shows one when it lands; the same trap at nobody is taken off it.
  const air = await P.setup('the trap at nobody', async () => {
    await reach();
    const [, e] = await eyes();
    return atNobody(ctx, 3668, 'trap', TRAP, a, await poseOf(a), [{ c: a, who: 'catcher', box: await boxFor(a, 90, 45, 40) }, e]);
  });
  let landing = null;
  const trapped = await P.setup('the trap is laid', async () => {
    for (let i = 0; i < 6; i++) {
      const mark = now(ctx);
      await reach();
      const at = await eyes(), t0 = Date.now();
      const films = await shoot(ctx, 3668, `trap-${i + 1}`, `A casts ${TRAP} at the crab`, 'A light at the crab as it lands: the proof that one can be counted here.', at.map((e, k) => ({ ...e, under: air[k].light })), () => press(a), { ms: 3_000 });
      if (landed(said(ctx, mark), TRAP)) { landing = films; return t0; }
    }
    throw new Error(`${TRAP} never reached it`);
  });
  const proven = landing.map((e) => isLit(e.light));
  landing.forEach((e, i) => ctx.log(`   the trap lands, ${e.who}: ${sayLight(e.light)}: a light can ${proven[i] ? '' : 'NOT '}be counted here`));
  // One film of a blow that does not kill: the same bodies, the same place, and no light may be there.
  const none = await clean('the scratch', async (i) => shoot(ctx, 3668, `scratch${i ? `-${i + 1}` : ''}`, 'C strikes the trapped crab for one point', 'No light at the crab.', await eyes(), () => c.cmd(`hitn:${CRAB}:1`), { ms: 2_500 }));
  for (const e of none) ctx.log(`   without a death, ${e.who}: ${sayLight(e.light)}`);
  const last = await eyes();
  if (Date.now() - trapped > 52_000) throw new Unjudged('the trap had run out before the film was over');
  const got = await shoot(ctx, 3668, 'soul', 'C kills the trapped crab', 'A light at the corpse, on both pages.', last, () => c.cmd(`hitn:${CRAB}:60`), { ms: 4_000 });
  const holds = await until(ctx, async () => {
    await a.eval("window.omw.state.itemState = null; 1");
    await a.cmd(`itemstate:${GEM}`);
    await ctx.sleep(1_000);
    return String(await a.eval('window.omw.state.itemState||""')).split('/')[2]?.toLowerCase() === CRAB;
  }, 20_000);
  if (!holds) throw new Unjudged(`A's gem does not hold the ${CRAB}: no soul was caught, so none can be seen`);
  const doubts = [];
  for (const [i, e] of got.entries()) {
    const control = none[i].light.peak;
    ctx.log(`   ${e.who}: ${sayLight(e.light)}; without a death at most ${Math.round(control * 100)} %`);
    if (e.blind || !canTell(control)) { doubts.push(`the page of the ${e.who}: ${e.blind ?? 'the place of the corpse is as bright without a death'}`); continue; }
    const v = verdict(isLit(e.light, control), proven[i]);
    if (v === 'none') P.fault(`the soul goes into the gem and there is no light at the corpse on the page of the ${e.who}`);
    if (v === null) doubts.push(`the page of the ${e.who} showed no light at the corpse, but none when the trap landed either`);
  }
  if (doubts.length) throw new Unjudged(doubts.join('; '));
}

// ---------------------------------------------------------------------------------------------------------------- touch
async function touch(ctx, P) {
  const [a, b, c] = await players(ctx, P, 'touch', ['a', 'b', 'c']);
  await noCrab(ctx, P, c);
  const { mid, pa } = await stage(ctx, P, { a, b, c });
  await P.setup('a duel', () => duel(ctx, { a: b, b: a }));
  const box = await boxFor(c, SIDE), boxA = await boxFor(a, REACH, 45, 40), doubts = [];
  for (const [k, h] of HOURS.entries()) {
    if (k) await P.setup(h, async () => { await Promise.all([a, b, c].map((x) => hour(ctx, x, h))); await look(c, mid, 60); await look(b, await poseOf(a), 60); await ctx.sleep(3_000); });
    await P.setup('a healing in hand', () => ready(ctx, a, SELF));
    await a.cmd(`setmp:${a.mpPool}`);
    await look(a, mid, 60);
    await ctx.sleep(1_000);
    const [none] = await clean('A heals themself', (i) => shoot(ctx, 3667, `${h}-self${i ? `-${i + 1}` : ''}`, 'A heals themself, B is not touched', 'No light at B.', [{ c, who: 'friend', box }], async () => { await a.cmd(`setmp:${a.mpPool}`); await press(a); }));
    const control = none.light.peak;
    ctx.log(`   ${h}: with B untouched the place shows ${sayLight(none.light)}`);
    const seen = {}, own = {}; // seen: on C's page; own: on the caster's, less what the caster's hands show
    for (const [spell, skill, kind] of TOUCH) {
      await P.setup(`${spell} in hand`, () => ready(ctx, a, [spell, skill]));
      const [air] = await atNobody(ctx, 3667, `${h}-${spell.replace(/ /g, '-')}`, spell, a, pa, [{ c: a, who: 'caster', box: boxA }]);
      let hit = false, eye = null, hers = null;
      for (let i = 0; i < 4 && !(hit && !eye.blind && !hers.blind); i++) {
        await full(b);
        await a.cmd(`setmp:${a.mpPool}`);
        await a.cmd(`face:${Math.round(mid.x)},${Math.round(mid.y)},${Math.round(mid.z + 60)}`);
        await ctx.sleep(1_200);
        const mark = now(ctx);
        [eye, hers] = (await shoot(ctx, 3667, `${h}-${spell.replace(/ /g, '-')}${i ? `-${i + 1}` : ''}`, `${h}: A casts ${spell} (${kind}) on B`, 'A light at B on all three pages.',
          [{ c, who: 'friend', box }, { c: a, who: 'caster', box: boxA, under: air.light }, { c: b, who: 'touched' }], () => press(a)));
        hit = landed(said(ctx, mark), spell);
      }
      if (!hit) throw new Unjudged(`${spell} did not reach B`);
      if (eye.blind) throw new Unjudged(`${spell}: ${eye.blind} on C's page`);
      const off = flat(await poseOf(b), mid);
      if (off > 25) throw new Unjudged(`B was moved ${Math.round(off)} units: the place in the picture is no longer B's`);
      seen[spell] = isLit(eye.light, control);
      own[spell] = isLit(hers.light);
      ctx.log(`   ${h}: ${spell}: ${sayLight(eye.light)}: ${seen[spell] ? 'a light' : 'NO light'} at B on C's page; ${own[spell] ? 'a light' : 'NO light'} on the caster's (${sayLight(hers.light)})`);
    }
    const [first] = TOUCH[0], told = TOUCH.slice(1).map(([s]) => [s, verdict(seen[s], own[s])]), dark = told.filter(([, v]) => v === 'none').map(([s]) => s);
    if (!canTell(control) || !seen[first]) {
      const why = `${h}: ${seen[first] ? `the place is as bright when B is not touched (${Math.round(control * 100)} %)` : `C sees no light at B from ${first} either, which every page shows`}: these pictures tell nothing`;
      if (!k) throw new Unjudged(why);
      ctx.log(`   ${why}; the first hour stands`);
    } else {
      if (dark.length) P.fault(`${h}: C sees the ${first} at B and no light from ${dark.join(' and ')}`);
      for (const [s, v] of told) if (v === null) { const why = `${h}: ${s}: no light on C's page, and none counted on the caster's either`; if (k) ctx.log(`   ${why}; the first hour stands`); else doubts.push(why); }
    }
  }
  if (doubts.length) throw new Unjudged(doubts.join('; '));
}

// ---------------------------------------------------------------------------------------------------------------- blade
async function blade(ctx, P) {
  const [a, b, c] = await players(ctx, P, 'blade', ['a', 'b', 'c']);
  await noCrab(ctx, P, c);
  const { mid } = await stage(ctx, P, { a, b, c, far: 100 });
  await P.setup('a duel', () => duel(ctx, { a: b, b: a }));
  seam(ctx, a, `${PLAIN}, then a fresh ${BLADE} every ${FRESH_EVERY} swings, Long Blade ${SKILL}: some blows miss`);
  const eyes = [{ c, who: 'friend', box: await boxFor(c, SIDE) }, { c: a, who: 'striker', box: await boxFor(a, 100, 40, 34) }];
  const arm = (id) => P.setup(`${id} in hand`, async () => {
    await a.cmd(`equip:${id}:16`);
    await a.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(id)}) >= 0`, 20_000, `${id} is in A's hand`);
    await a.cmd(`setskill:longblade:${SKILL}`);
    await a.cmd('stance:weapon');
    await ctx.sleep(3_000);
  });
  /** One swing. `struck`: B lost health, by the simulator's own report. null: no swing of A's reached B there. */
  const swing = async (name, what, wanted) => {
    await full(b);
    await a.cmd('stance:weapon');
    await look(a, mid, 60);
    await ctx.sleep(1_500);
    const hp = (await barsOf(b)).c, mark = now(ctx);
    let least = hp;
    const got = await shoot(ctx, 3670, name, what, wanted, eyes, async () => {
      await a.cmd('press:700');
      for (let i = 0; i < 9; i++) { await ctx.sleep(200); least = Math.min(least, (await barsOf(b))?.c ?? least); }
    }, { ms: 2_400, everyMs: 90, size: 640 });
    const rolled = said(ctx, mark).some((l) => l.includes('[mp] avatar hit roll:'));
    return { struck: least < hp - 1, rolled, blind: got.map((g) => g.blind), lights: got.map((g) => g.light) };
  };
  // Two controls: a sword without magic that strikes, and the magic one, which glows itself, where there is nobody to strike.
  const control = [0, 0], tame = [0, 0];
  const calm = async (id, k, what) => {
    let struck = 0;
    for (let i = 0; i < k + 3 && tame.some((x) => x < k); i++) {
      const s = await swing(`${id.replace(/ /g, '-')}-${what}-${i + 1}`, `${id}, ${what}`, 'No light in the middle.');
      if (s.struck) struck++;
      s.lights.forEach((l, j) => { if (l) { control[j] = Math.max(control[j], l.peak); tame[j]++; } });
    }
    if (tame.some((x) => x < k)) throw new Unjudged(`${id}, ${what}: the pages draw too seldom to be counted`);
    tame.fill(0);
    ctx.log(`   ${id}, ${what}, ${struck} struck: at most ${control.map((x) => `${Math.round(x * 100)} %`).join(' (friend), ')} (striker) of the place grew brighter so far`);
    return struck;
  };
  await arm(PLAIN);
  if (!await calm(PLAIN, 4, 'at B')) ctx.log('   none of them struck: a flinch and blood are not in this control');
  await P.setup('B steps aside', async () => { await snapTo(ctx, b, { ...SHORE, x: SHORE.x - 700 }, { within: 200, what: 'the side' }); await ctx.sleep(2_000); });
  await arm(BLADE);
  if (await calm(BLADE, 4, 'at nobody')) throw new Unjudged('B was struck 700 units away');
  await P.setup('B is back', async () => { await stand(ctx, b, mid, mid, 'the middle'); await look(b, await poseOf(a), 60); await ctx.sleep(2_000); });
  const all = [[], []];
  for (let i = 0; i < SWINGS; i++) {
    if (i % FRESH_EVERY === 0) await arm(BLADE); // its charge
    const s = await swing(`swing-${String(i + 1).padStart(2, '0')}`, `swing ${i + 1} with ${BLADE}`, 'A light at B if the blow landed, none if not; never two on top of each other.');
    const lit = s.lights.map((l, k) => isLit(l, control[k]));
    ctx.log(`   swing ${i + 1}: ${s.struck ? 'struck' : s.rolled ? 'missed' : 'did not reach B'}; friend ${s.blind[0] ? '?' : lit[0] ? 'light' : '-'}, striker ${s.blind[1] ? '?' : lit[1] ? 'light' : '-'}`);
    if (s.rolled || s.struck) lit.forEach((l, k) => { if (!s.blind[k]) all[k].push({ struck: s.struck, lit: l }); }); // a film with a hole does not count
  }
  if (flat(await poseOf(b), mid) > 40) throw new Unjudged('B was pushed out of the middle of the picture');
  const doubts = [];
  for (const [k, who] of [[0, 'friend'], [1, 'striker']]) {
    const d = counted(all[k]), n = dice(all[k]);
    ctx.log(`   ${who}: ${n.blows} blows, ${n.misses} misses; ${n.bare} blows without a light, ${n.empty} lights without a blow`);
    if (!d) doubts.push(`the page of the ${who}: ${n.blows} blows and ${n.misses} misses in films without a hole: four of each are needed`);
    else if (!canTell(control[k])) doubts.push(`the page of the ${who}: the sword alone makes the place as bright; look at the films`);
    else if (!all[k].some((s) => s.struck && s.lit)) doubts.push(`the page of the ${who} never showed a light at a blow, which fire shows on every page: these pictures tell nothing`);
    else if (d.bare + d.empty > WRONG_MAY) P.fault(`on the page of the ${who} ${d.bare} blows had no light and ${d.empty} lights had no blow, of ${all[k].length} swings`);
  }
  if (doubts.length) throw new Unjudged(doubts.join('; '));
}

// ---------------------------------------------------------------------------------------------------------------- bolts
async function bolts(ctx, P) {
  const [a, b, c] = await players(ctx, P, 'bolt', ['a', 'b', 'c']);
  await noCrab(ctx, P, c);
  const { mid } = await stage(ctx, P, { a, b, c, far: SHOT });
  await P.setup('a duel', () => duel(ctx, { a: b, b: a }));
  const idA = String(await a.eval('window.omw.state.playerId'));
  const flown = async () => [Number(await c.eval('window.omw.state.projFlown||0')), String(await c.eval('window.omw.state.projFlownLast||""'))];
  const doubts = [];
  let proven = false; // C's page has shown a light in the place
  /** `under`: the film of the same bolt without what is looked for. -> its light */
  const shot = async (spell, name, what, wanted, at, box, must, under = null) => {
    await P.setup(`${spell} in hand`, () => ready(ctx, a, [spell, 'destruction']));
    await full(b);
    await a.cmd(`setmp:${a.mpPool}`);
    await a.cmd(`face:${Math.round(at.x)},${Math.round(at.y)},${Math.round(at.z)}`);
    await ctx.sleep(1_200);
    let n0 = 0, left = false;
    const [eye] = await clean(what, async (i) => {
      if (i) { await a.cmd(`setmp:${a.mpPool}`); await full(b); await ctx.sleep(1_500); }
      [n0] = await flown();
      const sent = Number(await a.eval('window.omw.state.projSent||0'));
      return shoot(ctx, 3669, `${name}${i ? `-${i + 1}` : ''}`, what, wanted, [{ c, who: 'friend', box, under }, { c: a, who: 'caster' }], async () => {
        await press(a);
        left = await a.waitFor(`Number(window.omw.state.projSent||0) > ${sent}`, 3_000, 'the bolt').then(() => true, () => false);
      });
    });
    if (!left) throw new Unjudged(`${spell} never left A's hand`);
    const [n1, last] = await flown(), flies = n1 > n0 && last === `magic:${spell}:${idA}`;
    ctx.log(`   ${name}: C ${flies ? 'flew it' : `flew nothing new (${last})`}; ${sayLight(eye.light)}`);
    if (!flies) P.fault(`${what}: it never flew on C's page`);
    else if (must && !isLit(eye.light)) {
      const why = burstSays(under, proven);
      if (why) doubts.push(`${what}: ${why}`); else P.fault(`${what}: it flew on C's page and there was no light where it struck`);
    }
    proven ||= isLit(eye.light);
    return eye.light;
  };
  const person = { ...mid, z: mid.z + 60 }, box = await boxFor(c, SIDE, 50, 45);
  // First without B: the same bolt flies on through the place, and its own light is taken off that of the hit. At the ground and at the sea the bolt without an area is what is taken off the burst.
  const by = {};
  await P.setup('B steps aside', async () => { await snapTo(ctx, b, { ...SHORE, x: SHORE.x - 700, y: SHORE.y - 300 }, { within: 200, what: 'the side' }); await look(c, mid, 60); await ctx.sleep(3_000); });
  for (const [kind, [one]] of Object.entries(BOLTS)) by[kind] = await shot(one, `${kind}-by`, `${one}, flying by where nobody stands`, 'A bolt and no hit.', person, box, false);
  await P.setup('at the ground', async () => { await look(c, mid, 10); await ctx.sleep(2_000); });
  const ground = await boxFor(c, SIDE, 60, 45);
  for (const [kind, [one, wide]] of Object.entries(BOLTS)) {
    const end = await shot(one, `${kind}-ground`, `${one}, no area, at the ground`, 'It ends at the ground.', { ...mid, z: mid.z + 4 }, ground, false);
    await shot(wide, `${kind}-ground-area`, `${wide}, with an area, at the ground`, 'A burst at the ground. Is its edge there soft or a hard line (OT3-1255)?', { ...mid, z: mid.z + 4 }, ground, true, end);
  }
  await P.setup('B is back', async () => { await stand(ctx, b, mid, mid, 'the middle'); await look(b, await poseOf(a), 60); await look(c, mid, 60); await ctx.sleep(3_000); });
  for (const [kind, [one, wide]] of Object.entries(BOLTS)) {
    await shot(one, `${kind}-person`, `${one}, no area, at B`, 'The light of the hit on B. A small ball besides it is OT3-3669: today it is there, afterwards not.', person, box, true, by[kind]);
    await shot(wide, `${kind}-person-area`, `${wide}, with an area, at B`, 'The light of the hit and the burst round B, with a soft edge at the ground (OT3-1255).', person, box, true, by[kind]);
  }
  await P.setup('at the sea', async () => {
    const pa = await stand(ctx, a, POINT, null, 'the point past the docks');
    await stand(ctx, c, { ...POINT, x: POINT.x + 120, y: POINT.y - 120 }, pa, 'beside A');
    await look(c, { ...WATER, z: 0 }, 0);
    await ctx.sleep(4_000);
  });
  const sea = await boxFor(c, flat(await poseOf(c), WATER), 110, 90);
  const end = await shot(BOLTS.fire[0], 'sea', `${BOLTS.fire[0]} into the sea`, 'It ends at the surface; no ball of fire goes on under water.', WATER, sea, false);
  await shot(BOLTS.fire[1], 'sea-area', `${BOLTS.fire[1]} into the sea`, 'It bursts at the surface, not below it.', WATER, sea, true, end);
  if (doubts.length) throw new Unjudged(doubts.join('; '));
}

// ----------------------------------------------------------------------------------------------------------- brightness
async function brightness(ctx, P) {
  const best = Object.fromEntries(HITS.map(([s]) => [s, []])), doubts = [];
  for (const tier of TIERS) {
    const [a, b] = await players(ctx, P, `glow${tier}`, ['a', 'b'], { tier });
    await noCrab(ctx, P, a);
    const { mid, pa } = await stage(ctx, P, { a, b });
    await P.setup('a duel', () => duel(ctx, { a: b, b: a }));
    const box = await boxFor(a, REACH, 45, 40);
    for (const [spell, skill] of HITS) {
      await P.setup(`${spell} in hand`, () => ready(ctx, a, [spell, skill]));
      const [air] = await atNobody(ctx, 2730, `${tier}-${spell.replace(/ /g, '-')}`, spell, a, pa, [{ c: a, who: 'caster', box }], { keep: false, size: 1280 }); // the glow of the caster's own hands
      let light = null, eye = null, hit = false;
      for (let i = 0; i < 3 && !(hit && light); i++) {
        await full(b);
        await a.cmd(`setmp:${a.mpPool}`);
        await a.cmd(`face:${Math.round(mid.x)},${Math.round(mid.y)},${Math.round(mid.z + 60)}`);
        await ctx.sleep(1_200);
        const mark = now(ctx);
        [eye] = await shoot(ctx, 2730, `${tier}-${spell.replace(/ /g, '-')}`, `${tier}: ${spell}`, '', [{ c: a, who: 'caster', box, under: air.light }], () => press(a), { keep: false, size: 1280 });
        light = eye.light;
        hit = landed(said(ctx, mark), spell);
      }
      if (!hit || !isLit(light)) { doubts.push(`${tier}: ${spell} ${!hit ? 'did not reach B in three casts' : `struck and no light was filmed (${eye.blind ?? sayLight(light)})`}`); continue; }
      ctx.log(`   ${tier}: ${spell}: ${sayLight(light)}; ${Math.round(light.white * 100)} % of the place burnt out to white`);
      best[spell].push({ file: eye.film.frames.find((f) => f.ms === light.at).file, ms: light.at });
      writeFileSync(join(OUT, '2730.html'), filmSheet(`s2450 2730, ${RENDERER}: each hit at its brightest`, HITS.map(([s]) => ({ name: s, what: `${TIERS.join(', ')}, from left to right`, look: 'The same colour on all three; what the effect is made of can still be seen; no white blot.', frames: best[s] }))));
    }
    for (const x of [a, b]) { P.off(x); await x.close(); }
  }
  if (doubts.length) throw new Unjudged(doubts.join('; ')); // which light there should be is for the eye: no fault without a control
}

// ----------------------------------------------------------------------------------------------------------- ten mages
/** Pictures shown and draws, for `s` seconds. */
const COUNT = (s) => `(async function(){var f=[],last=performance.now(),end=last+${s * 1000},d=[],g=[];
  var t=setInterval(function(){var p=globalThis.__omwWgpuPerf||window.__omwGlPerf||{};if(typeof p.draws==='number')d.push(p.draws);if(typeof p.gpuMs==='number')g.push(p.gpuMs);},1000);
  await new Promise(function(done){requestAnimationFrame(function k(){var n=performance.now();f.push(n-last);last=n;if(n<end)requestAnimationFrame(k);else done();});});
  clearInterval(t);var o=f.slice(1).sort(function(x,y){return x-y;}),m=function(a){return a.length?a.reduce(function(x,y){return x+y;},0)/a.length:null;};
  return JSON.stringify({fps:1000/m(o),p95:o[Math.floor(o.length*0.95)],draws:m(d.slice(5)),gpuMs:m(g.slice(5))});})()`;
async function mages(ctx, P) {
  const [c] = await players(ctx, P, 'mage', ['c'], { steps: 0 });
  await noCrab(ctx, P, c);
  const mid = await P.setup('before the mages', async () => { const at = await stand(ctx, c, SHORE); await stand(ctx, c, { ...SHORE, x: SHORE.x + 500, y: SHORE.y + 250 }); await look(c, { ...at, y: at.y + 200 }, 60); return at; });
  const plan = ['none', BOLTS.shock[1], BOLTS.fire[1]], out = [], got = {};
  const bots = spawn('npx', ['tsx', 'bots/mages.ts', '--port', String(ctx.serverPort), '--bots', String(MAGES), '--cell', SEYDA, '--at', [mid.x, mid.y, mid.z].map(Math.round).join(','), '--plan', plan.join(';'), '--seconds', String(MAGE_S + 14)],
    { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'] });
  P.stops.push(async () => { bots.kill(); });
  for (const s of [bots.stdout, bots.stderr]) s.on('data', (d) => out.push(String(d)));
  for (const spell of plan) {
    if (!await until(ctx, () => out.join('').includes(`PHASE ${spell}\n`), 90_000)) throw new Unjudged(`the ten never began with "${spell}": ${out.join('').slice(-300)}`);
    if (Object.keys(JSON.parse(await c.eval('window.omw.state.puppets||"{}"'))).length < MAGES) throw new Unjudged(`C does not see ${MAGES} mages`);
    await ctx.sleep(8_000); // the counters are means of five seconds
    const n0 = Number(await c.eval('window.omw.state.projFlown||0'));
    got[spell] = JSON.parse(await c.evalAsync(COUNT(MAGE_S)));
    got[spell].flown = Number(await c.eval('window.omw.state.projFlown||0')) - n0;
    await c.screenshot(join(OUT, `10-${spell}.png`));
    const r = got[spell];
    ctx.log(`   ${spell}: ${r.fps.toFixed(1)} pictures a second, 95 of 100 within ${r.p95.toFixed(1)} ms, ${r.draws === null ? 'no count of' : Math.round(r.draws)} draws, the card ${r.gpuMs === null ? '-' : r.gpuMs.toFixed(2)} ms, ${r.flown} bolts flown`);
  }
  for (const spell of plan.slice(1)) if (got[spell].flown < MAGES * MAGE_S / 4) throw new Unjudged(`only ${got[spell].flown} bolts of ${spell} flew on C's page: ten mages were not measured`);
  if (got.none.flown) throw new Unjudged(`${got.none.flown} bolts flew in the quiet part`);
  const extra = plan.slice(1).map((s) => `${s} ${Math.round(got[s].draws - got.none.draws)} draws and ${(1000 / got[s].fps - 1000 / got.none.fps).toFixed(1)} ms more than none`);
  ctx.log(`   MEASURED (${RENDERER}, ${TIER}): ${extra.join('; ')}. Reckoned at most, everything at once: shock 620, fire 230 draws`);
}

export const PARTS = { 3668: soul, 3667: touch, 3670: blade, 3669: bolts, 2730: brightness, 10: mages };
const LINES = /CombatSpellHit on peer|avatar hit roll|pvp\.|player\.death|combat\.dropped/;
export const LOOKS = Object.fromEntries(ALL.map((n) => [n, [[], [CRAB], LINES]]));

export default (ctx) => runParts(ctx, SEYDA, { id: 's2450', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2450_ONLY);
