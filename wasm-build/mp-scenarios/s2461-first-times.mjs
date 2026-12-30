// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2461 (OT3-3697): WHAT THE FIRST TIME COSTS. No log times a player's first talk, first trade, first look at the map, the
// inventory, the journal or a book, the first spell, the first fight, the first friend who comes, or the first save. Here a page
// that was never opened before does each of them ONCE, one every ten seconds or so, and then all of them AGAIN: the second time
// is the control (what is slow twice is slow by itself; what is slow once was made or fetched on the spot).
//
// IT MEASURES, IT DOES NOT JUDGE: no number makes it fail (the run says DIAG). An action that did not happen is NOT JUDGED,
// with the reason, and never counted as quick. One line each (table() at the end, both rounds side by side):
//   longest   the longest frame from the press until TAIL_MS after it was seen to have happened
//   over 100  the frames over 100 ms, and their sum
//   rest      the longest frame of the REST_MS before the press, when nothing was asked: a figure no higher than this says nothing
//   shaders   WebGL2: the stops for new shaders (glWait=, OT3-3688); WebGPU: pipelines begun, draws left out meanwhile
//   files     reads the game stood still for, their sum, the longest, how many nobody had named ahead; stops over 300 ms by name
//   Lua gc    Lua's collector in the whole stretch, and in the longest frame
//   parts     what the engine says its own longest frame was spent on (long=): it names one frame a second, over 100 ms only
//   save      what the engine says its own save was spent on: begin, the menu picture, collect (every record), file (finding 2754).
//             A large collect is not all writing: the "Saving" bar draws whole pictures in it, and a wait for the map's read back falls there
// and beside it the GUESS, made by reading alone on 25 December 2026, before any run: held, or wrong.
//
// THE LINE is LINE for the whole visit, from the empty browser on (S2461_LINE=0: none; S2461_LINE=5000: as many kbit/s). For OT3-3704
// play it at 5000 with and without S2461_QUERY=iconsfirst=0: at 25,000 the spell effects are through before the pictures of goods are
// even named, 15 s after the start, and the two orders are the same. On the harness's own line every file is
// there at once and the reads cost nothing. It is off while the friend's page starts, which is another household's line.
//
// WHAT IT DOES NOT SAY: the friend's second coming is the same friend (a stranger in other gear is a first time again); a new
// character's journal is almost empty; the save is one of the small demo world (Online has none, and retail single player has no
// way into the harness yet), so a real one is larger; the friend's page shares this machine, so A is slower with B beside it
// (rest says by how much). Drawing the sword and raising the hand for the spell happen on the way: their own first times are in no
// row. The trade window brings the inventory with it, so the inventory is opened before it. The second crab may stand behind the first
// one's corpse, which then hides it from the page: NOT JUDGED. The live site may serve the archives in play order (server/tools/play-order.mjs),
// where the pictures of goods come early; the harness serves them as they were shipped, so trade and inventory may be better there. Run it ALONE and on a quiet machine: the graphics driver keeps finished shaders of an earlier run in
// the same container.
//
// SEAMS (logged): the way to the open country and back, the spell and the skills, the gold, the book, the sword, and the crab
// (scriptspawn:, what a script's PlaceAtPC sends). The windows, the talk, the trade window, the cast, the blows and F5 are the real ones.
// Run: HARNESS_RENDERER=both (the harness plays it twice, WebGL2 and WebGPU, a container each); HARNESS_LANES=1. S2461_QUERY adds
// to the address (e.g. sfxwait=0). RETAIL + managed peer + TEST_HOOKS. About 15 min a renderer, reckoned, not measured.
// WRITTEN, NOT RUN (2026-12-25).
import { BOOT, RETAIL, STEP, rowOf } from './_phase.mjs';
import { closeWindows, poseOf, snapTo } from './_dayone.mjs';
import { closeAll, moveNear, openService, talkTo } from './_dialogue.mjs';
import { countOf, countUntil, enterDoor, give, toughen } from './_journey.mjs';
import { castAt, prepareCast } from './_spell.mjs';
import { armMelee, focus, swingUntil } from './_realfight.mjs';
import { asyncPipes, decision, webgpuRun } from './_wgproof.mjs';
import { RECORD, take } from './_smooth.mjs';

export const diagnostic = true;
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 75 * 60_000;

export const LINE = { latencyMs: 40, kbps: 25_000, line: true };
export const lineOf = (v) => (v === '0' ? null : Number(v) > 0 ? { ...LINE, kbps: Number(v) } : LINE);
export const SLOW_MS = 100, REST_MS = 6_000, TAIL_MS = 6_000;
const SHOP = { cell: "Seyda Neen, Arrille's Tradehouse", outsideCell: '-2,-9', outside: { x: -12415, y: -70046, z: 427 } };
const MERCHANT = 'arrille', FIELD = { x: -12500, y: -53100, z: 512 }, FIELD_CELL = '-2,-7', FAR = { x: -11200, y: -71100, z: 300 }; // FAR: Seyda Neen's street, two cells from the field
const BOOK = 'bk_briefhistoryempire1', CRAB = 'mudcrab', SPELL = 'fireball';
const KEY = {
  j: { key: 'j', code: 'KeyJ', keyCode: 74, text: 'j' }, space: { key: ' ', code: 'Space', keyCode: 32, text: ' ' }, f5: { key: 'F5', code: 'F5', keyCode: 116, text: '' },
};

// THE GUESSES, by reading alone. first / again: 'slow' = a frame over SLOW_MS. A renderer's own guess stands in place of the common one.
export const GUESS = {
  map: { first: 'quick', again: 'quick', why: 'the world map is painted beside the game after the start; the window only shows it' },
  inventory: { first: 'slow', again: 'quick', why: 'the pictures of what is carried, few, but this early they may not have come yet (as in the trade); the figure and the four windows are there since the start' },
  journal: { first: 'quick', again: 'quick', why: 'its pictures come with the start, and a new journal has next to nothing to set' },
  book: { first: 'quick', again: 'quick', why: 'the paper comes with the start and the sound of a page is fetched ahead; a few pages to set' },
  talk: { first: 'slow', again: 'slow', why: 'a greeting looks for an answer in every topic of the game, twice in a row (updateActorKnownTopics; once with OT3-3703, twice again with topicsonce=0); the first also builds the tree of all topic words' },
  trade: { first: 'slow', again: 'quick', why: 'every ware is a picture of its own, made ready in the frame that opens the window; all pictures are fetched in idle time (finding 929) but after the spell effects, and one that has not come is read with the game stopped' },
  spell: { webgl2: { first: 'slow', again: 'quick' }, webgpu: { first: 'quick', again: 'quick' }, why: 'its files are fetched ahead (finding 929); on WebGL2 the shader of the bolt and its burst is made in the frame that draws it, on WebGPU beside the game' },
  fight: { first: 'quick', again: 'quick', why: 'the sounds of the blows, the cries and the music are fetched ahead (findings 1667, 1768), and the crab is of a kind that stands there anyway' },
  friend: { first: 'slow', again: 'quick', why: 'the body and all its gear are put together in one frame, and what of it was never seen is made ready for the graphics card then' },
  save: { first: 'slow', again: 'slow', why: 'the whole save is written in one frame, with a picture of the scene read back from the graphics card; nothing of it is kept for the next' },
};
export const ACTIONS = Object.keys(GUESS);
export const guessOf = (name, round, renderer) => (GUESS[name][renderer] ?? GUESS[name])[round];

/** In the page before its own scripts: the frames (RECORD), every long frame the engine names, and the file stops the page takes for its log. */
export const LISTEN = `${RECORD};(function(){
  var L = window.__s2461 = { long: [], stops: [] }, v = globalThis.__omwLong || null;
  Object.defineProperty(globalThis, '__omwLong', { configurable: true, get: function(){ return v; },
    set: function(x){ v = x; if (x && x.ms) L.long.push(x); } });
  var w = setInterval(function(){
    var S = window.StreamFS;
    if (!S || !S.stops) return;
    clearInterval(w);
    var own = S.stops;
    S.stops = function(){ var s = own.apply(S, arguments); if (s) L.stops.push(s); return s; };
  }, 250);
})();`;

/** What the page has counted so far; null where this engine or renderer does not count it. */
export const COUNTS = `JSON.stringify((function(){
  var C = window.__omwGlCount, W = C && C.waits, gl = { n: 0, ms: 0 }, P = globalThis.__omwPhases;
  if (W) ['start', 'door', 'play'].forEach(function(k){ if (W[k]) { gl.n += W[k].n; gl.ms += W[k].ms; } });
  return { gl: W ? gl : null, gc: P && P.lua ? P.lua.gc : null };
})())`;
const HEARD = '(function(){ var L = window.__s2461, s = JSON.stringify(L); L.long = []; L.stops = []; return s; })()';

const r0 = (x) => Math.round(x);
/** One action's figures out of the stretch (_smooth take()), the counters before and after, and what was heard. */
export function figures({ a }, before, after, heard) {
  const long = a.hitches.filter((h) => h.ms > SLOW_MS && !h.causes.includes('loading-screen'));
  const most = heard.long.reduce((m, f) => (!m || f.t > m.t ? f : m), null);
  const parts = most ? Object.entries(most.ms).filter(([k, ms]) => k !== 'gc' && ms >= 10).sort((x, y) => y[1] - x[1]).slice(0, 3) : [];
  const unnamed = a.hitches.flatMap((h) => h.fetch).filter((f) => !f.named).length;
  return { frames: a.play.frames, longest: r0(a.play.max), n: long.length, sum: r0(long.reduce((s, h) => s + h.ms, 0)),
    gl: before.gl && after.gl ? { n: after.gl.n - before.gl.n, ms: r0(after.gl.ms - before.gl.ms) } : null,
    pipes: before.pipes && after.pipes ? { started: after.pipes.started - before.pipes.started, left: after.pipes.deferred - before.pipes.deferred } : null,
    files: { n: a.reads.misses, ms: a.reads.stallMs, most: r0(Math.max(0, ...a.hitches.flatMap((h) => h.fetch.map((f) => f.ms)))), unnamed },
    stops: heard.stops.map((s) => s.trim()).filter(Boolean),
    gc: before.gc === null || after.gc === null ? null : r0(after.gc - before.gc), gcLong: most ? r0(most.ms.gc || 0) : null,
    parts: parts.map(([k, ms]) => `${k} ${r0(ms)}`), named: most ? r0(most.t) : null };
}
/** held | wrong | '-' for one action: '-' also when the rest before it was as slow, for then its figure says nothing. */
export const against = (guess, f) => (!f || f.missing || (f.longest > SLOW_MS && f.longest <= f.rest) ? '-' : (f.longest > SLOW_MS ? 'slow' : 'quick') === guess ? 'held' : 'wrong');

/** One line of the table. `f`: figures(), or { missing: why }. */
export function row(name, round, renderer, f) {
  const g = guessOf(name, round, renderer), head = `${renderer.padEnd(6)} ${name.padEnd(9)} ${round.padEnd(5)}`;
  if (f.missing) return `${head} NOT JUDGED: ${f.missing}`;
  return `${head} longest ${f.longest} ms, over ${SLOW_MS} ms: ${f.n} frames, ${f.sum} ms (rest ${f.rest} ms) | shaders ${f.gl ? `${f.gl.n} stops ${f.gl.ms} ms` : f.pipes ? `${f.pipes.started} begun, ${f.pipes.left} draws left out` : '-'}`
    + ` | files ${f.files.n} reads ${f.files.ms} ms, in long frames up to ${f.files.most} ms, ${f.files.unnamed} not named ahead${f.stops.length ? ` [${f.stops.join(' ')}]` : ''}`
    + ` | Lua gc ${f.gc ?? '-'} ms, ${f.gcLong ?? '-'} in the longest | parts ${f.parts.length ? `${f.parts.join(', ')} of ${f.named}` : '-'}${f.save ? ` | save ${f.save}` : ''} | guess ${g}: ${against(g, f)}`;
}
/** The engine's own words about the newest save, without its name: "123.4ms (begin 1, menu picture 40, collect 70, file 9)". */
export const savedIn = (lines) => /' is saved in (.+)$/.exec(String(lines.at(-1) ?? '').trim())?.[1] ?? 'not said';
/** The whole table with its sum; a row for every action and round, also for what was never reached. */
export function table(done, renderer) {
  const rows = [], n = { held: 0, wrong: 0, '-': 0 };
  let missing = 0;
  for (const name of ACTIONS) {
    for (const round of ['first', 'again']) {
      const f = done[`${name} ${round}`] ?? { missing: 'never reached' };
      if (f.missing) missing++;
      n[against(guessOf(name, round, renderer), f)]++;
      rows.push(row(name, round, renderer, f));
    }
    rows.push(`${''.padEnd(6)} ${name}: ${GUESS[name].why}`);
  }
  rows.push(`${renderer}: ${ACTIONS.length * 2 - missing} of ${ACTIONS.length * 2} measured, ${missing} NOT JUDGED; guesses held ${n.held}, wrong ${n.wrong}, ${n['-'] - missing} no slower than the rest before`);
  return rows;
}

const counts = async (c, renderer) => ({ ...JSON.parse(String(await c.eval(COUNTS))), pipes: renderer === 'webgpu' ? await asyncPipes(c).then((p) => (p.started < 0 ? null : p)) : null });
const why = (e) => String(e?.message ?? e).split(String.fromCharCode(10))[0].slice(0, 220);

/** One action on one page: a rest, the press, the wait until it is seen to have happened (`go` throws when it did not), a tail. */
async function measure(ctx, c, done, name, round, renderer, go) {
  const id = `${name} ${round}`;
  try {
    await take(c);
    await ctx.sleep(REST_MS);
    const rest = r0((await take(c)).a.play.max);
    await c.eval(HEARD);
    const before = await counts(c, renderer);
    await go();
    await ctx.sleep(TAIL_MS);
    const seen = await take(c), heard = JSON.parse(String(await c.eval(HEARD)));
    done[id] = seen.a.play.frames > 30 ? { ...figures(seen, before, await counts(c, renderer), heard), rest } : { missing: `only ${seen.a.play.frames} frames were drawn` };
  } catch (e) { done[id] = { missing: why(e) }; }
  ctx.log(row(name, round, renderer, done[id]));
}

const modeIs = (c, mode) => c.waitFor(`String(window.omw.state.uiMode||"") === ${JSON.stringify(mode)}`, 20_000, `the window (${mode}) is open`);
/** A window that is still open would count as opened by the press. */
const nothingOpen = async (c) => { const m = String(await c.eval('window.omw.state.uiMode||"none"')); if (m !== 'none') throw new Error(`a window was open before the press (${m})`); };
const sent = async (c) => Number(await c.eval('window.omw.state.projSent||0'));

/** What A does alone, in the shop and then in the open country. */
async function alone(ctx, a, done, round, renderer) {
  const it = (name, go) => measure(ctx, a, done, name, round, renderer, go), shut = () => closeWindows(ctx, a).catch((e) => ctx.log(`  (${why(e)})`));
  /** The way to the next action; when it fails, that action's own proof says so. */
  const way = async (what, go) => { try { await go(); } catch (e) { ctx.log(`  the way to ${what} (${round}): ${why(e)}`); } };
  if (round === 'again') await way('the shop', () => enterDoor(ctx, a, SHOP));
  await it('map', async () => { await nothingOpen(a); await a.cmd('uimode:map'); await modeIs(a, 'Interface'); });
  await a.cmd('uimode:off');
  await shut();
  await it('inventory', async () => { await nothingOpen(a); await a.cmd('ui:Interface'); await modeIs(a, 'Interface'); });
  await shut();
  await way('the journal', () => a.eval("document.getElementById('canvas').focus(); 1"));
  await it('journal', async () => { await nothingOpen(a); await a.key(KEY.j); await modeIs(a, 'Journal'); });
  await shut();
  await it('book', async () => { await nothingOpen(a); await a.cmd(`use:${BOOK}`); await modeIs(a, 'Book'); });
  await shut();
  await way('the merchant', async () => {
    await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MERCHANT)}]`, 120_000, 'the merchant is there');
    await moveNear(ctx, a, MERCHANT);
  });
  await it('talk', async () => { if ((await talkTo(ctx, a, MERCHANT)).adopted) throw new Error('the talk was open before the press: its greeting was not measured'); });
  await it('trade', () => openService(a, 'Barter'));
  await closeAll(a).catch(() => {});
  await shut();

  await way('the open country', async () => { await snapTo(ctx, a, FIELD, { cell: FIELD_CELL, what: 'the open country' }); await ctx.sleep(10_000); });
  await way('the spell', async () => {
    if (round === 'first') await prepareCast(a, ctx, SPELL, 'destruction');
    else { await a.cmd('stance:spell'); await a.waitFor('window.omw.state.stance === "spell"', 10_000, 'the hand is raised'); }
  });
  await it('spell', async () => {
    const n = await sent(a), p = await poseOf(a);
    for (let i = 0; i < 5; i++) {
      await castAt(a, ctx, { x: p.x + 900, y: p.y, z: p.z });
      if (await sent(a) > n) return;
    }
    throw new Error('no bolt flew in five casts');
  });
  await way('the fight', async () => { await focus(a); await armMelee(a); });
  await it('fight', async () => {
    await a.cmd(`scriptspawn:${CRAB}`);
    await a.waitFor(`(function(){var r=JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CRAB)}];return !!r&&r.dead!==true;})()`, STEP, 'the crab is there');
    const { id, hp } = await rowOf(a, CRAB); // this one: the row is the nearest crab's, and the first round's corpse lies about
    const crab = async () => { const r = await rowOf(a, CRAB); return r && r.id === id && !r.dead ? r : null; };
    const struck = async () => { const r = await rowOf(a, CRAB); return !!r && r.id === id && (r.dead === true || Number(r.hp) < Number(hp)); };
    const end = await swingUntil(ctx, a, crab, struck, { budgetMs: 60_000, maxSwings: 25 });
    if (end.done && !end.swings) throw new Error('the crab was hurt before a blow fell');
    if (!end.done) throw new Error(`the crab (${hp} health) was never struck in ${end.swings} blows${end.died ? ', the player died' : ''}`);
  });
  for (let i = 0; i < 6 && !((await rowOf(a, CRAB).catch(() => null))?.dead ?? true); i++) { await a.cmd(`hitn:${CRAB}:40`); await ctx.sleep(1_000); }
  await a.cmd('stance:none');
}

/** B comes from two cells away into A's sight, goes, and comes again. */
async function friend(ctx, a, done, renderer, line) {
  const b = await line.off(() => ctx.launchClient(`ft-b-${renderer}`, '', { ...BOOT, renderer }));
  try {
    await b.waitFor('Number(window.omw.state.playerId||0) > 0', STEP, 'B is in the world');
    await b.dismissTour(5_000).catch(() => {});
    const id = String(await b.eval('window.omw.state.playerId')), here = `Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(${JSON.stringify(id)})`;
    const beside = { x: FIELD.x + 250, y: FIELD.y, z: FIELD.z };
    for (const round of ['first', 'again']) {
      await snapTo(ctx, b, FAR, { what: 'the street of Seyda Neen' });
      await a.waitFor(`!${here}`, 60_000, 'B is out of sight');
      const p = await poseOf(a);
      await a.cmd(`face:${r0(beside.x)},${r0(beside.y)},${r0((p?.z ?? FIELD.z) + 100)}`);
      await measure(ctx, a, done, 'friend', round, renderer, async () => {
        await b.cmd(`snapto:${beside.x},${beside.y},${beside.z}`);
        await a.waitFor(here, 60_000, 'A sees B');
      });
    }
  } finally { await Promise.resolve(b.close()).catch(() => {}); }
}

/** F5 twice in the single-player demo. */
async function saving(ctx, done, renderer) {
  const s = await ctx.launchClient(`ft-s-${renderer}`, '', { rawPath: '/index.html?nomw', noAuto: true, noJoin: true, renderer, newDocScript: LISTEN });
  const said = () => s.logMatches(/' is saved in /);
  try {
    await s.waitFor('window.__omwBoot && window.__omwBoot.firstFrame !== undefined', bootTimeoutMs, 'the first picture');
    const running = '!!(window.Module && Module.__omwRunning)';
    await s.eval("document.getElementById('canvas').focus(); 1");
    for (const by = Date.now() + 60_000; Date.now() < by && !(await s.eval(running)); await ctx.sleep(3_000)) await s.key(KEY.space);
    await s.waitFor(running, 1_000, 'the game runs');
    await ctx.sleep(10_000);
    const newest = "(function(){ var t = 0; (function walk(d){ FS.readdir(d).forEach(function(e){ if (e === '.' || e === '..') return; var p = d + '/' + e, st = FS.stat(p); if (FS.isDir(st.mode)) walk(p);"
      + " else if (/\\.omwsave$/.test(e)) t = Math.max(t, st.mtime.getTime()); }); })(OmwSpSaves.spPaths('demo').saves); return t; })()";
    for (const round of ['first', 'again']) {
      const t0 = Number(await s.eval(newest).catch(() => 0)) || 0, n = said().length;
      await measure(ctx, s, done, 'save', round, renderer, async () => { await s.key(KEY.f5); await s.waitFor(`${newest} > ${t0}`, 30_000, 'a new save lies there'); });
      const f = done[`save ${round}`];
      if (!f.missing) { f.save = savedIn(said().slice(n)); ctx.log(`  the engine about its save (${round}): ${f.save}`); }
    }
  } finally { await Promise.resolve(s.close()).catch(() => {}); }
}

async function visit(ctx, renderer) {
  const done = {}, shape = lineOf(process.env.S2461_LINE);
  const on = () => (shape ? ctx.shapeStreamedData(shape) : null);
  const line = { off: async (go) => { await ctx.shapeStreamedData({}); try { return await go(); } finally { await on(); } } };
  const q = (process.env.S2461_QUERY ?? '').trim().replace(/^[?&]+/, '');
  /** A page that does not come up, or goes away, leaves its actions NOT JUDGED. */
  const part = async (names, go) => {
    try { await go(); } catch (e) {
      ctx.log(`  ${renderer}: ${why(e)}`);
      for (const n of names) for (const r of ['first', 'again']) done[`${n} ${r}`] ??= { missing: why(e) };
    }
  };
  let a = null;
  try {
    await on();
    await part(ACTIONS.filter((n) => n !== 'save'), async () => {
      a = await ctx.launchClient(`ft-a-${renderer}`, q ? `&${q}` : '', { ...BOOT, startCell: SHOP.cell, renderer, newDocScript: LISTEN });
      ctx.log(`${renderer}: the page draws with ${(await decision(a))?.chosen}`);
      await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'the character is settled');
      await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'the people of the shop are there');
      await a.dismissTour().catch(() => {});
      ctx.log('SEAM: health, gold, a book and a sword are given');
      await toughen(ctx, a, 2);
      const coins = await countOf(a, 'gold_001'); // the pack turns gold_100 into 100 coins: gold_100 itself is never counted
      await a.cmd('give:gold_100');
      const purse = await countUntil(ctx, a, 'gold_001', (n) => n >= coins + 100, 20_000);
      if (purse < coins + 100) throw new Error(`the gold did not land in the pack (${coins} -> ${purse})`);
      await give(ctx, a, BOOK);
      await give(ctx, a, 'iron longsword');
      for (const round of ['first', 'again']) await alone(ctx, a, done, round, renderer);
      await friend(ctx, a, done, renderer, line);
    });
    if (a) await Promise.resolve(a.close()).catch(() => {});
    a = null;
    await part(['save'], () => saving(ctx, done, renderer));
  } finally {
    if (a) await Promise.resolve(a.close()).catch(() => {});
    await ctx.shapeStreamedData({}).catch(() => {});
  }
  return table(done, renderer);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const rows = await visit(ctx, webgpuRun() ? 'webgpu' : 'webgl2');
  ctx.log('FIRST TIMES');
  for (const l of rows) ctx.log(l);
}
