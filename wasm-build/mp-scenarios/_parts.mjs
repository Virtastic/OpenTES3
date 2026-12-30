// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// A scenario of separate parts, each with its own players, a time limit and a verdict line (the frame of s2241, for s2360 to s2399). Library, not a scenario.
// A part is `async (ctx, P)`: what it throws is a FAIL, unless it is an Unjudged. P.setup(what, fn): whatever goes wrong in there is NOT JUDGED, never a FAIL:
// the thing to be proved had not begun. P.fault(msg): a check that failed and does not end the part. P.on / P.off: pages to be closed at its end. P.stops: loops to be stopped.
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, RETAIL, ROOT, realTables, rowOf, srvEvents } from './_phase.mjs';
import { STEP, docByGlobal, hasExpr, toughen } from './_journey.mjs';
import { keepFull, maxHp } from './_bm2.mjs';
import { cellOf, poseOf, srvLines } from './_dayone.mjs';
import { MARK, stageNow } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const tablesEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const low = (s) => String(s ?? '').toLowerCase();
export const first = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);
/** The part could not be put to the test: neither a pass nor a fail. */
export class Unjudged extends Error {}
const gone = (e) => e?.mainThreadBlocked === true || /tab killed|main thread blocked|target closed|websocket is not open|not connected/i.test(String(e?.message ?? e));

/** The parts named in `only` ("1, 2"), in the order they are played; all of `order` for none. `extra`: parts played only when they are named. */
export function wantedOf(only, order, extra = []) {
  const some = String(only ?? '').split(/[\s,]+/).filter(Boolean).map(Number), all = [...order, ...extra];
  const odd = some.filter((n) => !all.includes(n));
  if (odd.length) throw new Error(`no part ${odd.join(', ')}: one or more of ${all.join(', ')}`);
  return some.length ? all.filter((n) => some.includes(n)) : [...order];
}
/** Parts whose mend may still be on another branch: `needs` = { part: [file of this tree, a text the mend brings into it] }. ORDER: the parts of `all` whose mend is in this
 *  tree, played in every sweep; EXTRA: the others, red until the merge and played only when they are named. A part without a row in `needs` is always played. The text is code, never a
 *  comment. The rows go when the mends are merged; until then leftOut() says what was not played. */
export function inTree(all, needs) {
  const there = (n) => { const w = needs[n]; return !w || (existsSync(join(ROOT, w[0])) && readFileSync(join(ROOT, w[0]), 'utf8').includes(w[1])); };
  return { ORDER: all.filter(there), EXTRA: all.filter((n) => !there(n)) };
}
/** Says which parts a run without names leaves out. The harness counts the whole scenario as SKIPPED for such a line, not as passed, whatever the others say (a FAIL stays a FAIL). */
export function leftOut(ctx, extra, needs = {}) {
  if (extra.length) ctx.log(`SKIP: not played, for the mend is not in this tree: ${extra.map((n) => `${n} (${needs[n] ? `no "${needs[n][1]}" in ${needs[n][0]}` : 'played only when named'})`).join('; ')}`);
}
/** Asks `fn` until it says something true or `ms` is over; its last answer. */
export async function until(ctx, fn, ms, every = 500) {
  for (const end = Date.now() + ms; ; await ctx.sleep(every)) { const r = await fn(); if (r || Date.now() > end) return r; }
}
const markOf = new Map();
/** `n` characters in `cell` at the same time, `<tag>-a`, `<tag>-b`; the server's record of each can be told by its mark (recordOf). `more`: for launchClient (newDocScript); `empty`: a quest hides everybody in the cell at the start. */
export async function players(ctx, P, tag, cell, n = 2, { empty = false, ...more } = {}) {
  const boot = { ...BOOT, startCell: cell, ...more };
  const cs = await Promise.all(['a', 'b', 'c'].slice(0, n).map((x) => ctx.launchClient(`${tag}-${x}`, '', boot).then((c) => { P.on(c); return c; })));
  await Promise.all(cs.map(async (c, i) => {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: the journal is there`);
    await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(low(cell))}`, 120_000, `${c.name} starts in "${cell}"`);
    // Nobody there after 90 s is no fault here: the people may be hidden until their quest begins (s2431). The part looks for whom it needs.
    if (empty) await ctx.sleep(5_000);
    else if (!await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 90_000, 'people').then(() => true, () => false)) ctx.log(`   ${c.name} sees nobody in "${cell}"; going on`);
    const m = 2360 + markOf.size;
    markOf.set(c.name, m);
    await c.cmd(`gvar:${MARK}:${m}`);
    await c.waitFor(hasExpr('globalVars', MARK, m), STEP, `${c.name}: the marker is set`);
  }));
  return { cs, boot };
}
/** The server's stored record of the character `name` (written in batches), once `pred` holds or `ms` is over; undefined when it never did. */
export async function recordOf(ctx, name, pred = () => true, ms = 20_000) {
  return await until(ctx, async () => { const d = await docByGlobal(ctx, MARK, markOf.get(name)); return d && pred(d) ? d : undefined; }, ms, 1_000);
}
/** More health for each of `cs`, kept full until the part ends (or the returned function is called for that page). It takes eleven seconds a step, and is no shelter meanwhile: whoever died in it stands
 *  somewhere else now, with the new health full (s2422 on update 1: drowned in the hold, "max 275, filled", awake in Seyda Neen). That is NOT JUDGED and said by name. */
export const strong = (ctx, P, cs, steps) => Promise.all(cs.map(async (c) => {
  const deaths = () => srvEvents(ctx, 'player.death').filter((e) => e.name === c.name).length, before = deaths();
  maxHp[c.name] = await toughen(ctx, c, steps);
  if (deaths() > before) throw new Unjudged(`${c.name} died while being given more health`);
  const stop = keepFull(ctx, c);
  P.stops.push(stop);
  return stop;
}));

/** The whole run of such a scenario: `peer` = a cell for the simulator; `s` as for playParts, with ORDER, EXTRA and NEEDS; `only` = the parts named by hand. */
export async function runParts(ctx, peer, s, only) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const wanted = wantedOf(only, s.ORDER, s.EXTRA);
  if (!only) leftOut(ctx, s.EXTRA, s.NEEDS);
  if (!wanted.length) return;
  if (!ctx.startSimPeer(peer)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  await playParts(ctx, s, wanted);
}
/** The line of one player in part `n`: `wrong` = what is wrong for them, or null; `held` = what was seen when nothing is. A wrong is a fault and the part goes on. */
export function ofPlayer(ctx, P, n, c, wrong, held) {
  ctx.log(`PLAYER ${c.name} (${n}) ${wrong ? `FAIL: ${wrong}` : `HELD: ${held}`}`);
  if (wrong) P.fault(`${c.name}: ${wrong}`);
}
const barOf = (t) => { const m = /^(-?[\d.]+)\/(-?[\d.]+)$/.exec(String(t)); return m ? { c: Number(m[1]), b: Number(m[2]) } : null; };
/** Watches the bars of `c`, which does nothing itself. Each call: what `c` has lost since it had most ("200 -> 180", "fatigue 200 -> 180"), null for nothing, undefined while the simulator says no health.
 *  BARE HANDS TAKE FATIGUE and no health while the other still stands (s2418: 17 blows landed and health alone said "never touched"); a weapon, claws and a werewolf take health.
 *  Fatigue only comes back to somebody who stands still; running, jumping and blows of one's own spend it. Its largest value changes with Strength, Willpower, Agility and Endurance
 *  (a login, a werewolf turned back): then it is counted anew. */
export function harm(c, { healthOnly = false } = {}) {
  let hp = null, ft = null;
  return async () => {
    const [h, f] = JSON.parse(await c.eval('JSON.stringify([window.omw.state.selfStats||"",window.omw.state.selfFt||""])')).map(barOf);
    if (!h) return undefined;
    if (hp && h.c < hp - 3) return `${hp} -> ${h.c}`;
    hp = Math.max(hp ?? 0, h.c); // a fill still coming in
    if (healthOnly) return null;
    if (f && ft && f.b === ft.b && f.c < ft.c - 3) return `fatigue ${ft.c} -> ${f.c}`;
    if (f) ft = ft && f.b === ft.b && ft.c > f.c ? ft : f;
    return null;
  };
}
/** Is `c`, doing nothing itself, struck within `ms`? What it lost (harm), or null. Not beside a page that is kept full. `healthOnly`: where a new simulator may start with less
 *  fatigue than the page last heard of, and whoever strikes has a weapon. Without one word about its health all that time: NOT JUDGED. */
export async function hurtWithin(ctx, c, ms, how = {}) {
  const lost = harm(c, how);
  let read = false;
  for (const end = Date.now() + ms; ; await ctx.sleep(500)) {
    const now = await lost();
    if (now) return now;
    read ||= now === null;
    if (Date.now() >= end) break;
  }
  if (!read) throw new Unjudged(`${c.name}: the simulator said nothing about its health in ${ms / 1000} s`);
  return null;
}

/** Plays `wanted` parts of `s` = { id, PARTS, CLAIMS, LIMIT_MS, LOOKS: { n: [quests, people, /server lines/] } } one after the other and prints their verdicts. */
export async function playParts(ctx, s, wanted) {
  const out = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', s.id);
  mkdirSync(out, { recursive: true });
  const v = verdicts(ctx, Object.fromEntries(wanted.map((n) => [n, s.CLAIMS[n]])));
  await v.play(async () => { for (const n of wanted) await part(ctx, v, s, n, out); });
}
/** One part: its own players, its own limit; what goes wrong in it stays in it. */
async function part(ctx, v, s, n, out) {
  const clients = [], stops = [], faults = [], t0 = Date.now(), within = (p, ms) => Promise.race([p, ctx.sleep(ms).then(() => null)]).catch(() => null);
  let step = 'the start', timer, ended = false; // ended: a start or a login still under way at the limit brings its page only now; it is closed at once
  const P = {
    stops: { push: (f) => { if (ended) f().catch(() => {}); else stops.push(f); } },
    fault: (msg) => { faults.push(msg); ctx.log(`   FAULT ${n}: ${msg}`); },
    on: (...cs) => { if (ended) for (const c of cs) within(c.close(), 20_000); else clients.push(...cs); },
    off: (c) => { const i = clients.indexOf(c); if (i >= 0) clients.splice(i, 1); },
    setup: async (what, fn) => { step = what; try { const r = await fn(); step = `after "${what}"`; return r; } catch (e) { throw e instanceof Unjudged ? e : new Unjudged(`${what}: ${first(e)}`, { cause: e }); } },
  };
  ctx.log(`--- ${n}: ${s.CLAIMS[n]}`);
  try {
    const work = s.PARTS[n](ctx, P);
    work.catch(() => {}); // after the limit nobody waits for it
    await Promise.race([work, new Promise((_, no) => { timer = setTimeout(() => no(new Unjudged(`not done in ${s.LIMIT_MS[n] / 60_000} min, at: ${step}`)), s.LIMIT_MS[n]); })]);
    if (faults.length) throw new Error('the rest of it held');
    v.ok(n, `in ${Math.round((Date.now() - t0) / 1000)} s`);
  } catch (e) {
    const [quests, recs, re] = s.LOOKS[n];
    for (const c of clients) {
      const said = await within((async () => {
        const js = [], rows = [], p = await poseOf(c);
        for (const q of quests) js.push(`${q} ${await stageNow(c, q)}`);
        for (const r of recs) rows.push(`${r} ${JSON.stringify(await rowOf(c, r))}`);
        return `${js.join(', ')}, in "${await cellOf(c)}" at ${p ? [p.x, p.y, p.z ?? 0].map(Math.round).join(',') : '?'}; ${rows.join('; ')}`;
      })(), 25_000);
      ctx.log(`   ${c.name}: ${said ?? 'the page does not answer'}`);
      await within(c.screenshot(join(out, `${n}-${c.name.split('-')[1]}.png`)), 15_000);
    }
    ctx.log(`the server's lines:\n${srvLines(ctx, re, 25) || '  (none)'}`);
    if (faults.length) v.fail(n, `${faults.join(' | ')}; then: ${first(e)}`); else if (e instanceof Unjudged || gone(e)) v.skip(n, first(e)); else v.fail(n, first(e));
  } finally {
    clearTimeout(timer);
    ended = true;
    await within(Promise.all(stops.map((f) => f())), 10_000);
    for (const c of clients) {
      if (c.luaErrors().length) ctx.log(`Lua errors of ${c.name} (printed, not judged): ${c.luaErrors().slice(0, 3).join(' | ')}`);
      await within(c.close(), 20_000);
    }
  }
}
