// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2221 (OT3-3036, finding 1930): A FIRST VISIT WAITS ONLY FOR THE BYTES THE START READS, and nothing is missing for it.
// Four cold starts, each in an empty browser, everything the page and its workers fetch through ONE line of LINE.kbps with
// LINE.latencyMs of delay (ctx.shapeStreamedData line: the harness's play server carries it):
//   new, newwhole    a new character with the opening film: as shipped, then with ?startbytes=0 (whole pieces, as before);
//   back, backwhole  a character saved in Seyda Neen, on a new device: the same two.
// Neither has ?start: a start that names a cell (every ordinary harness boot, s1719 too) uses none of the three byte lists.
// JUDGED, the shipped start against the other: the lists were used; the first picture comes sooner; less had come when the engine
// started (author's figures: 74 MB against 251, 67 against 153); the engine stood still no longer for its files, up to the first
// picture and for AFTER_S after the loading screen; no file is said missing that the other start had; both pictures are scenes.
// PRINTED for each: MB at the engine's start and at the first picture, seconds to both and to the world, reads that waited.
// NOT HERE: another edition of the archives (whole pieces, startbytes1930.test.ts), Firefox, single player's title menu.
// Out: harness-out/s2221/<start>-first.png, <start>-later.png, index.json.
// RETAIL DATA with the films. Either renderer. About 11 minutes, a guess from the author's times. Unrun at commit time.
//   HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s2221 ... bash ci/jenkins/run-harness.sh
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, RETAIL } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';
import { decodePng, sceneStats } from '../image-diff.mjs';
import { isScene } from '../webgpu-walk.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 35 * 60_000;
export const LINE = { latencyMs: 40, kbps: 25_000, line: true };
export const AFTER_S = 25;
export const WHOLE = '&startbytes=0';
/** sooner: s the shipped start must have its first picture before the other. */
export const PAIRS = [{ kind: 'new', sooner: 20 }, { kind: 'back', sooner: 8 }];
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's2221');

const LOST = /(Failed to load '.*|Failed to open image.*|streamfs: read failed.*|Resource '[^']*' (is )?not found.*)/i;
/** The console lines that say a file could not be had, without their time and place in the log. */
export const lostOf = (lines) => [...new Set(lines.map((l) => LOST.exec(l)?.[1]).filter(Boolean).map((l) => l.trim().slice(0, 200)))];
/** log: [[epoch ms, bytes so far], ...] of the line. MB through it at `at`. */
export const mbAt = (log, at) => Math.round((log.filter(([t]) => t <= at).pop()?.[1] ?? 0) / 1e5) / 10;
/** missLog rows [t0, ms, file, start, bytes, named] that began in [from, to): how many, and s in all and at most. */
export function waitsIn(rows, from, to) {
  const l = rows.filter((m) => m[0] >= from && m[0] < to).map((m) => m[1]);
  return { n: l.length, s: Math.round(l.reduce((a, b) => a + b, 0) / 100) / 10, most: Math.round(Math.max(0, ...l) / 100) / 10 };
}
/** One start, from what was read of it. */
export function sumUp({ boot, origin, log, sent, miss, stats, lines, until }) {
  const at = (k) => (Number.isFinite(boot[k]) ? Math.round(boot[k] / 100) / 10 : null);
  return { engineS: at('engineStart'), firstS: at('firstFrame'), worldS: at('released'), filmS: at('videoStart'),
    engineMB: mbAt(log, origin + boot.engineStart), firstMB: mbAt(log, origin + boot.firstFrame), allMB: Math.round(sent / 1e5) / 10,
    load: waitsIn(miss, boot.engineStart, boot.firstFrame), after: waitsIn(miss, boot.firstFrame, until),
    lists: stats.startBits || 0, readErrors: stats.readErrors || 0, lost: lostOf(lines) };
}
/** Ours against the start with whole pieces: { skip } when they cannot be compared, else { bad: [what is wrong, ...] }. */
export function judge(ours, whole, sooner) {
  for (const [name, x] of [['ours', ours], ['whole pieces', whole]]) if (x.engineS === null || x.firstS === null || x.worldS === null) return { skip: `${name}: the page did not mark its start (${JSON.stringify(x).slice(0, 200)})` };
  if (whole.lists) return { skip: `?startbytes=0 used the lists all the same (${whole.lists} pieces)` };
  if (whole.engineMB < 60) return { skip: `only ${whole.engineMB} MB had come before the engine with whole pieces: the store was not empty or the line did not carry it` };
  const bad = [], say = (b, m) => { if (b) bad.push(m); };
  say(!ours.lists, 'the shipped start did not use the byte lists (another size of an archive?)');
  say(ours.firstS > whole.firstS - sooner, `first picture after ${ours.firstS} s, with whole pieces after ${whole.firstS} s`);
  say(ours.engineMB > whole.engineMB * 0.7, `${ours.engineMB} MB had come when the engine started, with whole pieces ${whole.engineMB}`);
  say(ours.load.s > Math.max(2, whole.load.s + 1), `the engine stood still ${ours.load.s} s in ${ours.load.n} reads before the first picture, with whole pieces ${whole.load.s} s`);
  say(ours.after.s > Math.max(5, whole.after.s + 3), `the game stood still ${ours.after.s} s in ${ours.after.n} reads after it, with whole pieces ${whole.after.s} s`);
  say(ours.readErrors > whole.readErrors, `${ours.readErrors} reads were given up`);
  const lost = ours.lost.filter((l) => !whole.lost.includes(l));
  say(lost.length, `${lost.length} files missing: ${lost.slice(0, 5).join('; ')}`);
  return { bad };
}

async function start(ctx, kind, query) {
  const name = kind + (query ? 'whole' : '');
  await ctx.shapeStreamedData(LINE);
  let c = null;
  try {
    c = await ctx.launchClient(kind === 'new' ? name : 'back1930', query, kind === 'new' ? { ...BOOT, newGame: true, intro: true } : { ...BOOT, startCell: '' });
    await c.waitFor('window.__omwBoot && window.__omwBoot.released !== undefined && !(window.Module && Module.__omwVideo)', 200_000, `${name}: the world is there`);
    const shot = async (when) => {
      const file = join(OUT, `${name}-${when}.png`);
      await c.screenshot(file);
      const stats = sceneStats(decodePng(readFileSync(file)));
      return { when, colours: stats.colours, scene: isScene(stats, { night: true }) };
    };
    const shots = [await shot('first')];
    await c.dismissTour(5_000).catch(() => {});
    await ctx.sleep(AFTER_S * 1000);
    shots.push(await shot('later'));
    const page = JSON.parse(String(await c.eval('JSON.stringify({ boot: window.__omwBoot, origin: performance.timeOrigin, now: performance.now(), miss: StreamFS.missLog(0), stats: StreamFS.stats() })')));
    const line = await ctx.shapeStreamedData({});
    const got = { ...sumUp({ ...page, log: line.log, sent: line.sent, lines: c.logMatches(LOST), until: page.now }), shots };
    ctx.log(`START ${name}: the engine after ${got.engineS} s with ${got.engineMB} MB, first picture ${got.firstS} s (${got.firstMB} MB), world ${got.worldS} s; reads that waited: `
      + `${got.load.n} (${got.load.s} s) before the first picture, ${got.after.n} (${got.after.s} s, longest ${got.after.most}) after it; ${got.lists} pieces from the lists, ${got.lost.length} files said missing; ${got.allMB} MB in all`);
    return got;
  } finally {
    await ctx.shapeStreamedData({}).catch(() => {});
    try { c?.close(); } catch { /* gone */ }
    await ctx.sleep(3_000);
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  mkdirSync(OUT, { recursive: true });
  const v = verdicts(ctx, { 1930: 'a first visit waits only for the bytes its start reads, and nothing is missing' }), all = {};
  await v.play(async () => {
    const saved = await v.need('a character saved in Seyda Neen', () => ctx.launchClient('back1930', '', BOOT));
    await saved.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'the character is settled');
    await saved.eval(`window.omw.send('walk:0,1,1500')`);
    await ctx.sleep(12_000); // the walk, then the save a moment later
    saved.close();
    await ctx.sleep(3_000);
    for (const { kind, sooner } of PAIRS) {
      try {
        const ours = all[kind] = await start(ctx, kind, ''), whole = all[`${kind}whole`] = await start(ctx, kind, WHOLE);
        const r = judge(ours, whole, sooner), dull = ours.shots.filter((s) => !s.scene && whole.shots.find((w) => w.when === s.when)?.scene);
        for (const s of dull) (r.bad ??= []).push(`the ${s.when} picture is no scene (${s.colours} colours), with whole pieces it is`);
        if (r.bad?.length) for (const b of r.bad) v.fail(1930, `${kind}: ${b}`);
        else if (r.skip) v.skip(1930, `${kind}: ${r.skip}`);
        else v.ok(1930, `${kind}: first picture ${ours.firstS} s against ${whole.firstS}, ${ours.engineMB} MB before the engine against ${whole.engineMB}`);
      } catch (e) { v.fail(1930, `${kind}: ${String(e?.message ?? e).split('\n')[0]}`); }
      writeFileSync(join(OUT, 'index.json'), JSON.stringify(all, null, 1));
    }
    // a pair that could not be compared leaves the finding open, however the other went
    if (PAIRS.some(({ kind }) => !all[kind] || !all[`${kind}whole`])) throw new Error('not every start was played');
  });
}
