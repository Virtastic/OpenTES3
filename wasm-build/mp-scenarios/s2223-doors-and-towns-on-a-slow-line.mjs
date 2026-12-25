// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2223 (OT3-3206, finding 2074): THE EXACT BYTES OF A PLACE COME FIRST. A house or a town entered with nothing of it here no longer stands
// still for all the pieces of 2 MB around its files, and no file is missing for it. One player, two passes, each in an empty browser:
//   exact   as shipped;
//   whole   with ?exact=0: whole pieces only, as before.
// The start is NOT on the slow line (both passes alike). Once the world is there, everything goes through one line of LINE.kbps with
// LINE.latencyMs of delay (ctx.shapeStreamedData line), and the same four steps follow in the same order:
//   balmora   set down in Balmora, which nobody named before (Player->Position);
//   clagius   at once through the door of Clagius Clanler's shop, a house a little over the middle one (52 pieces, 2.7 MB);
//   gindrala  set down in Gindrala Hleran's house in Ald-ruhn (49 pieces, 2.4 MB), which nobody named (PositionCell);
//   aldruhn   at once out of its only door into the town.
// JUDGED, a step at a time: the reads that waited for files, from the step's first moment until SETTLE_S after the new place is there. FAIL when the
// shipped pass used no exact bytes, a read was given up, a file is said missing that the other pass had, a step waited over SLOWER_S longer than
// with whole pieces (0.5 s and more is printed), or all four together waited more than MOST of it.
// THE LINE was 25 Mbit/s until the first run (65b8c54f, 24 December): 0.7 s of waiting as shipped against 5.3 s with whole pieces, NOT JUDGED for
// LEAST_S. Nearly all of it was Balmora (0.5 against 4.9 s); both houses and Ald-ruhn were as good as here. The line is half as fast since; no limit was moved.
// NOT JUDGED when ?exact=0 used exact bytes all the same, or when the whole pass waited less than LEAST_S: then the files were here already.
// PRINTED: for each step the wait, the longest read, the engine's own line ([cell] load: ms in all, sfsStallMs of it for files), and how long the door
// had been in reach before it was used.
// SEAMS (logged): the two journeys (Position, PositionCell), snapto: to the doors. The doors are used by door:enter.
// Out: harness-out/s2223/<pass>-<step>.png, index.json.
// RETAIL DATA + managed peer + TEST_HOOKS. Either renderer. About 3.5 minutes (3.1 at 25 Mbit/s). Not played yet at 12.5 Mbit/s.
//   HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s2223 ... bash ci/jenkins/run-harness.sh
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, RETAIL } from './_phase.mjs';
import { snapTo, throughDoor } from './_dayone.mjs';
import { runLine, seam } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';
import { lostOf, waitsIn } from './s2221-first-visit-waits-only-for-what-it-reads.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
export const LINE = { latencyMs: 40, kbps: 12_500, line: true };
export const SETTLE_S = 6;
/** The shipped pass may wait this share of the other's time; under LEAST_S there was nothing to win. */
export const MOST = 0.5, LEAST_S = 6;
/** One step may be this much slower: a neighbour's file can come one step later than with its whole piece. */
export const SLOWER_S = 1.5;
export const CLAGIUS = 'Balmora, Clagius Clanler: Outfitter', GINDRALA = "Ald-ruhn, Gindrala Hleran's House";
/** Where the doors lead out (the retail doors' own landings), and a spot before Gindrala's door. server/test/s2223plan.test.ts holds them to the files. */
export const AT = { balmora: { x: -24136, y: -14911, z: 643 }, gindrala: { x: 0, y: -240, z: -32 } };
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's2223');

/** ours, whole: { steps: { <name>: { s, n, most } }, exact, readErrors, lost }. { skip } or { bad: [...], slower: [...], said }. */
export function judge(ours, whole) {
  const sum = (x) => Math.round(Object.values(x.steps).reduce((a, w) => a + w.s, 0) * 10) / 10, a = sum(ours), b = sum(whole);
  if (whole.exact) return { skip: `?exact=0 used exact bytes all the same (${whole.exact} reads)` };
  const bad = [], say = (is, m) => { if (is) bad.push(m); };
  say(!ours.exact, 'the shipped pass used no exact bytes');
  say(ours.readErrors > whole.readErrors, `${ours.readErrors} reads were given up`);
  const lost = ours.lost.filter((l) => !whole.lost.includes(l));
  say(lost.length, `${lost.length} files missing: ${lost.slice(0, 5).join('; ')}`);
  if (!bad.length && b < LEAST_S) return { skip: `with whole pieces the four steps waited only ${b} s for files: they were here already` };
  const slower = [];
  for (const [k, w] of Object.entries(ours.steps)) {
    const more = whole.steps[k] ? w.s - whole.steps[k].s : 0, m = `${k}: ${w.s} s of waiting for files, with whole pieces ${whole.steps[k]?.s} s`;
    if (more > SLOWER_S) bad.push(m); else if (more > 0.5) slower.push(m);
  }
  say(b >= LEAST_S && a > b * MOST, `${a} s of waiting in all four steps, with whole pieces ${b} s`);
  return { bad, slower, said: `${a} s of waiting for files in four steps against ${b} s` };
}

async function pass(ctx, name, query) {
  await ctx.shapeStreamedData({});
  const c = await ctx.launchClient(`door-${name}`, query, BOOT), steps = {};
  try {
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'the character is settled');
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 180_000, 'the people of Seyda Neen are there');
    await c.dismissTour(5_000).catch(() => {});
    await ctx.sleep(3_000);
    await ctx.shapeStreamedData(LINE);
    const now = () => c.eval('performance.now()').then(Number), loads = () => c.logMatches(/\[cell\] load to=/);
    let reach = null; // when the door of this step came into reach
    const step = async (what, go) => {
      const from = await now(), n0 = loads().length;
      const lead = reach === null ? null : Math.round((from - reach) / 100) / 10;
      await go();
      reach = await now();
      await ctx.sleep(SETTLE_S * 1000);
      const miss = JSON.parse(String(await c.eval(`JSON.stringify(StreamFS.missLog(${from}))`)));
      steps[what] = { ...waitsIn(miss, from, await now()), lead, loads: loads().slice(n0).map((l) => l.slice(l.indexOf('[cell]')).slice(0, 200)) };
      ctx.log(`STEP ${name} ${what}: ${steps[what].n} reads waited ${steps[what].s} s, the longest ${steps[what].most} s${lead === null ? '' : `; in reach for ${lead} s before`}; ${steps[what].loads.join(' | ') || 'no [cell] line'}`);
      await c.screenshot(join(OUT, `${name}-${what}.png`)).catch(() => {});
    };
    const cellIs = (cell) => c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(cell.toLowerCase())}`, 180_000, `${c.name} is in ${cell}`);
    seam(ctx, c, 'the journeys to Balmora and Ald-ruhn are not played (Position, PositionCell)');
    const b = AT.balmora, g = AT.gindrala;
    await step('balmora', async () => { await runLine(ctx, c, 'fargoth', `Player->Position ${b.x} ${b.y} ${b.z} 0`); await cellIs('-3,-2'); });
    await snapTo(ctx, c, b, { what: 'the door of the outfitter' });
    await step('clagius', () => throughDoor(ctx, c, /^balmora, clagius clanler: outfitter$/i, CLAGIUS, 180_000));
    reach = null;
    await step('gindrala', async () => { await runLine(ctx, c, 'clagius clanler', `Player->PositionCell ${g.x} ${g.y} ${g.z} 0 "${GINDRALA}"`); await cellIs(GINDRALA); });
    await step('aldruhn', () => throughDoor(ctx, c, /^-2,6$/, 'Ald-ruhn', 180_000));
    const stats = JSON.parse(String(await c.eval('JSON.stringify(StreamFS.stats())')));
    return { steps, exact: stats.exact || 0, readErrors: stats.readErrors || 0, lost: lostOf(c.logMatches(/Failed to (load|open)|read failed|not found/i)) };
  } finally {
    await ctx.shapeStreamedData({}).catch(() => {});
    try { c.close(); } catch { /* gone */ }
    await ctx.sleep(3_000);
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(OUT, { recursive: true });
  const v = verdicts(ctx, { 2074: 'a house or a town entered with nothing of it here waits for its own bytes only, and nothing is missing' }), all = {};
  await v.play(async () => {
    all.exact = await v.need('the pass as shipped', () => pass(ctx, 'exact', ''));
    all.whole = await v.need('the pass with whole pieces', () => pass(ctx, 'whole', '&exact=0'));
    writeFileSync(join(OUT, 'index.json'), JSON.stringify(all, null, 1));
    const r = judge(all.exact, all.whole);
    for (const m of r.slower ?? []) ctx.log(`slower, not judged: ${m}`);
    if (r.skip) v.skip(2074, r.skip);
    else if (r.bad.length) for (const b of r.bad) v.fail(2074, b);
    else v.ok(2074, r.said);
  });
}
