// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2224 (OT3-3246, finding 1681): THE LOSSES LIVE PLAYERS HAD THAT NO OTHER SCENARIO SHOWS, one VERDICT line each. The list with the live numbers
// is docs/graphics-overhaul/missing-textures-checklist.md; the rest of it is s2003, s1999, s1715, s2205, s2148, s1911, s1712 and s2135.
//   1681  (OT3-1800, OT3-1834; 15 live sessions) Enchanted and mended gear, torches and lanterns were not drawn on WebGPU, and an
//         inventory opened with some of them on threw the page over to WebGL2. OUTFITS holds one thing for every kind of
//         material a worn or held thing of the game has. Each outfit is worn in the world, then on the figure of the inventory
//         window: no shader is missing or stood in for, no draw is left out, the figure is there, the page stays on WebGPU.
//   1680  (OT3-2979) What a page lacked is in the server's log when the player leaves: the "[miss] ... end=1" line arrives and
//         holds zeros for this session. That is the line the release is judged by. The page posts its lines to its own origin, and
//         the harness's play server hands them on to an address where nobody listens: logRoad() stands there for this step and passes
//         them to the scenario's server (first run, 65b8c54f: FAIL for want of it). A line of our own goes first to prove the road.
//   664   (OT3-1983; 16 live sessions, 15 of them on WebGPU) The pages of books in the free demo: the journal's page is a
//         compressed texture of 500 x 256. Once on each renderer: the page is parchment and the engine did not drop it.
// NOT JUDGED, never a fail, when the test did not get there: a thing not on or the inventory not open in 30 s, no numbers from the engine,
// under 6 windows counted, no road from the page to the server's log, a demo that does not start, a journal that does not open. One place not judged leaves its finding so.
// NOT HERE: a card without EXT_clip_control (s1999), a real enchantment's sparkle (only that it is drawn), Firefox.
// RETAIL DATA, the sim peer, a WebGPU container, TEST_HOOKS (equip:, cam:3p, ui:). About 8 minutes, a guess.
// RUN: 65b8c54f, 23 December: 1681 and 664 PASS, 1680 as above; 1680 with logRoad() is unrun at commit time.
//   HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s2224 ... bash ci/jenkins/run-harness.sh
// Out: harness-out/s2224/<outfit>-worn.png, <outfit>-figure.png, book-<renderer>-<before|after>.png
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodePng } from '../image-diff.mjs';
import { FIGURE_MIN, figureShare } from '../webgpu-accept.mjs';
import { acceptSkip, bootClient } from './_abrun.mjs';
import { verdicts } from './_verdicts.mjs';
import { WGSL_GAP, decision, healthWindows, lines } from './_wgproof.mjs';

const OUT = join(dirname(dirname(dirname(fileURLToPath(import.meta.url)))), 'wasm-build', 'harness-out', 's2224');
export const managedPeer = true;
export const windowSize = '1280,720'; // FIGURE_BOXES are measured on it
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const CLAIMS = {
  1681: 'every kind of worn and held thing is drawn on WebGPU, in the world and on the figure',
  1680: 'the server\'s log says on leaving that the page lacked nothing',
  664: 'the pages of the demo\'s journal are there on both renderers',
};
/** [record, slot] (types.Actor.EQUIPMENT_SLOT). server/test/s2224plan.test.ts holds them against the game's files. */
export const OUTFITS = {
  // a mirror (environment map), blended, blended with holes, a part without a texture, flames that add and smoke that does not
  torch: [['ebony_cuirass_soscean', 1], ['daedric_helm_clavicusvile', 0], ['indoril_almalexia_boots', 7], ['fiend tanto', 16], ['torch', 17]],
  // fur with holes and no blending, a burning blade, blended glass around a flame
  lantern: [['bm bear helmet eddard', 0], ['indoril_almalexia_gauntlet_l', 5], ['indoril_almalexia_gauntlet_r', 6], ['sword of almalexia', 16], ['light_com_lantern_01', 17]],
  // particles with a glow map of their own, plain cloth and steel under an enchantment
  shield: [['bm_bear_helmet_snow', 0], ['bm_mace_aevar_uni', 16], ['robe of st roris', 11], ['shield_of_light', 17]],
};
/** The left page of the journal, which is empty in a new game. */
export const PAGE_BOX = { x: 0.34, y: 0.3, w: 0.11, h: 0.3 };
const STEP = 60_000;
const ROAD = 's2224: is there a road from the page to the log';
const SPACE = { key: ' ', code: 'Space', keyCode: 32, text: ' ' };
const JOURNAL = { key: 'j', code: 'KeyJ', keyCode: 74, text: 'j' };
const mode = (want) => `String(window.omw.state.uiMode||"none") === "${want}"`;
const NPOT = /not a power of two/i, REFUSED = /\[gpu\] texture (?:upload failed|skipped)/; // WebGL2's word and WebGPU's
const LOSS = /\[gpu\] (?:wgsl (?:miss|fallback)|texture (?:missing|skipped|upload failed|not bindable)|error)|Failed to (?:open image|load|render)|Error loading/; // the engine's words for what it lacks

/** The test did not get to the thing: no verdict about it. */
export class NotJudged extends Error {}
const judgedOnly = (held, why) => { if (!held) throw new NotJudged(why); };

/**
 * One finding looked at in several places. A fail in one is a fail; else a place that was not judged leaves the finding
 * NOT JUDGED (verdicts() alone would say PASS for the places that were); else it passes.
 */
export async function rounds(ctx, v, n, places, look) {
  const missed = [];
  let failed = false;
  for (const p of places) {
    try { await look(p); ctx.log(`ok ${n}: ${p}`); } catch (e) {
      const said = `${p}: ${String(e?.message ?? e).split('\n')[0].slice(0, 700)}`;
      if (e instanceof NotJudged) missed.push(said); else { failed = true; v.fail(n, said); }
    }
  }
  for (const m of missed) v.skip(n, m);
  if (!failed && !missed.length) v.ok(n, places.join(', '));
}

/** The last "[miss] ... end=1" of a server log: { tex, mesh, gpu, land, run, now, renderer } or null. Pure. */
export function endLine(log) {
  const all = [...String(log).matchAll(/\[miss\] tex=(\d+) mesh=(\d+) gpu=(\d+)\/(\d+) (\S+) \d+s land=(\d+) run=(\d+) wait=(\d+) now=(\d) end=1/g)];
  if (!all.length) return null;
  const [, tex, mesh, gpu, windows, renderer, land, run, wait, now] = all.at(-1);
  return { tex: +tex, mesh: +mesh, gpu: +gpu, windows: +windows, land: +land, run: +run, wait: +wait, now: +now, renderer };
}

/**
 * Stands where the play server hands the page's multiplayer paths to, and passes POST /clientlog on to the server at `port`; all else
 * is answered 502, as when nobody stands there. NotJudged when the address is taken. Returns { close }.
 */
export async function logRoad(port) {
  const [host, at] = String(process.env.OPENMW_MP_UPSTREAM || '127.0.0.1:8080').split(':');
  const gate = createServer((q, r) => {
    const parts = [];
    q.on('data', (d) => parts.push(d));
    q.on('end', async () => {
      let status = 502;
      if (q.method === 'POST' && q.url.split('?')[0] === '/clientlog') {
        try {
          const up = await fetch(`http://127.0.0.1:${port}/clientlog`, { method: 'POST', headers: { 'content-type': q.headers['content-type'] || 'application/json' }, body: Buffer.concat(parts), signal: AbortSignal.timeout(10_000) });
          status = up.status;
        } catch { /* the server is away: 502 */ }
      }
      r.writeHead(status, { connection: 'close' });
      r.end();
    });
  });
  gate.on('upgrade', (q, sock) => sock.destroy());
  try { await new Promise((res, rej) => { gate.once('error', rej); gate.listen(Number(at), host, res); }); } catch (e) { throw new NotJudged(`no stand-in at ${host}:${at}: ${e.message}`); }
  return { close() { gate.closeAllConnections?.(); gate.close(); } };
}

/** The whole "[miss]" line as the page sent it: the one with end=1, else the last of all; '' when there is none. Pure. */
export function rawMiss(log) {
  const all = String(log).match(/\[miss\] tex=[^"\n]*/g) ?? [];
  return all.filter((l) => /end=1/.test(l)).at(-1) ?? all.at(-1) ?? '';
}

const parchment = (f) => f.meanLum > 180 && f.dominantRgb[0] >= 200 && f.dominantRgb[0] >= f.dominantRgb[2] && f.dominantRgb[1] >= f.dominantRgb[2];
const say = (f) => `mean ${Math.round(f.meanLum)}, most ${f.dominantRgb}`;

export const JUDGE = {
  /**
   * One outfit in one place. `gaps`: the engine's lines about a shader that is not there; `health`: the worst 5 s window; `worn`:
   * what was on; `named`: the engine's lines that name what it lacks; `stopped`: why the test got no further, if it did not.
   */
  1681({ where, worn = [], gaps, named = [], health, figure, chosen, stopped }) {
    const on = `worn: ${worn.join(', ') || 'nothing'}${named.length ? `; the engine: ${named.slice(0, 3).join(' / ')}` : ''}`;
    if (chosen) assert.equal(chosen, 'webgpu', `${where}: the page left WebGPU; ${on}`);
    assert.ok(!gaps.length, `${where}: a shader is missing: ${gaps[0]}; ${on}`);
    judgedOnly(!stopped, `${where}: ${stopped}`);
    judgedOnly(chosen, `${where}: the page does not say what it draws with`);
    judgedOnly(health, `${where}: the engine sent no numbers`);
    const above = ['missModules', 'missTextures', 'skippedDraws', 'texSkipped', 'asyncFail'].filter((k) => health[k] > 0).map((k) => `${k}=${health[k]}`);
    assert.ok(!above.length, `${where}: ${above.join(' ')}; ${on}`);
    if (figure !== undefined) assert.ok(figure >= FIGURE_MIN, `${where}: the figure fills ${Math.round(figure * 1000) / 10} % of its box; ${on}`);
  },
  1680(end, raw = '') {
    assert.ok(end, `no "[miss] ... end=1" line reached the server; the last one: ${raw || 'none'}`);
    judgedOnly(end.windows > 5, `only ${end.windows} windows were counted: ${raw}`);
    assert.equal(end.renderer, 'webgpu', `the page ended on ${end.renderer}: ${raw}`);
    const lost = ['tex', 'mesh', 'land', 'now'].filter((k) => end[k] !== 0);
    assert.ok(!lost.length, `${lost.join(', ')} not 0 on leaving: ${raw}`);
    assert.ok(end.gpu <= 1, `drawn without a texture or shader in ${end.gpu} windows: ${raw}`); // the first may be caught half loaded
  },
  /**
   * The left page's place: `idle` and `before` 4 s apart with the journal shut, `after` with it open. Parchment is about 243, 237, 215 in
   * the texture. In single player the page does not say which window is open, so the picture has to: no parchment and no more
   * change than the world makes by itself is a journal that did not open.
   */
  664({ renderer, idle, before, after, dropped }) {
    assert.ok(!dropped.length, `${renderer}: the engine would not take a texture: ${dropped[0]}`);
    judgedOnly(!parchment(before), `${renderer}: the place is as bright as parchment without the journal (${say(before)})`);
    if (parchment(after)) return;
    const own = Math.abs(before.meanLum - idle.meanLum);
    judgedOnly(Math.abs(after.meanLum - before.meanLum) > 5 + 3 * own, `${renderer}: nothing changed, the journal did not open (${say(before)}, then ${say(after)})`);
    assert.fail(`${renderer}: no parchment behind the text: ${say(after)}`);
  },
};

async function gear(ctx, v) {
  const c = await v.need('a player on WebGPU', () => bootClient(ctx, 'webgpu', 's2224-gear'));
  const shot = async (name) => { const f = join(OUT, `${name}.png`); await c.frameStats({ x: 0, y: 0, w: 1, h: 1 }, f); return f; };
  await c.cmd('cam:3p').catch(() => {});
  await healthWindows(ctx, c, 2); // the arrival's own windows are not the gear's
  await rounds(ctx, v, 1681, Object.keys(OUTFITS), async (name) => {
    const from = lines(c).length;
    const judge = async (where, more) => {
      const since = lines(c).slice(from).map((l) => l.trim());
      const worn = String(await c.eval('String(window.omw.state.equippedIds||"")').catch(() => '')).split(',').filter(Boolean);
      const seen = { where, worn, gaps: since.filter((l) => WGSL_GAP.test(l)), named: since.filter((l) => LOSS.test(l)), chosen: (await decision(c))?.chosen, ...more };
      ctx.log(`  ${name}, ${where}: ${JSON.stringify(seen)}`);
      JUDGE[1681](seen);
    };
    const reach = async (where, js, what) => { try { await c.waitFor(js, 30_000, what); } catch { await judge(where, { stopped: `not within 30 s: ${what}` }); } };
    for (const [id, slot] of OUTFITS[name]) {
      await c.cmd(`equip:${id}:${slot}`);
      await reach('in the world', `String(window.omw.state.equippedIds||"").toLowerCase().split(",").indexOf(${JSON.stringify(id.toLowerCase())}) >= 0`, `${id} is on`);
    }
    await ctx.sleep(3_000); // its files, and the shaders it is the first to ask for
    const world = await healthWindows(ctx, c, 2);
    await shot(`${name}-worn`);
    await judge('in the world', { health: world });
    try {
      await c.cmd('ui:Interface');
      await reach('on the figure', mode('Interface'), 'the inventory is open');
      await ctx.sleep(3_000);
      const doll = await healthWindows(ctx, c, 2);
      await judge('on the figure', { health: doll, figure: figureShare(decodePng(readFileSync(await shot(`${name}-figure`))), 'inventory') });
    } finally {
      await c.cmd('svc:close:Interface').catch(() => {});
      await c.waitFor(mode('none'), 30_000, 'the inventory is closed').catch(() => {});
    }
  });
  await rounds(ctx, v, 1680, ['leaving the page'], async () => {
    ctx.log("SEAM: a stand-in passes the page's log lines on to the server, as the gateway does for a player");
    const road = await logRoad(ctx.serverPort);
    try {
      const { mark } = ctx.serverLogSince(0), since = () => ctx.serverLogSince(mark).text;
      const posted = await c.evalAsync(`fetch('/clientlog', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ session: 's2224', lines: [${JSON.stringify(ROAD)}] }) }).then((r) => r.status, (e) => String(e))`);
      for (const by = Date.now() + 10_000; !since().includes(ROAD) && Date.now() < by;) await ctx.sleep(500);
      judgedOnly(since().includes(ROAD), `a line of our own did not reach the server's log either (answer ${posted})`);
      await c.eval('window.__omwAllowLeave = true; setTimeout(function(){ location.href = "about:blank"; }, 50); 1');
      let end = null;
      for (const by = Date.now() + 20_000; !end && Date.now() < by; await ctx.sleep(1_000)) end = endLine(since());
      const raw = rawMiss(since());
      ctx.log(`  the page's last line in the server's log: ${raw || 'none'}`);
      JUDGE[1680](end, raw);
    } finally { road.close(); }
  });
  c.close();
}

async function book(ctx, renderer) {
  let c = null;
  const reach = async (p, what) => { try { return await p; } catch (e) { throw new NotJudged(`${what}: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`); } };
  try {
    c = await reach(ctx.launchClient(`s2224-book-${renderer}`, '', { rawPath: `/index.html?nomw&renderer=${renderer}`, renderer, noAuto: true, noJoin: true }), 'the demo did not come up');
    await reach(c.waitFor('window.__omwBoot && window.__omwBoot.firstFrame !== undefined', bootTimeoutMs, 'first frame'), 'the demo gave no first frame');
    await c.eval("document.getElementById('canvas').focus(); 1");
    const running = '!!(window.Module && Module.__omwRunning)';
    for (const by = Date.now() + STEP; !(await c.eval(running)) && Date.now() < by; await ctx.sleep(3_000)) await c.key(SPACE);
    judgedOnly(await c.eval(running), 'the demo never started');
    await c.dismissTour(2_000).catch(() => {}); // no card is due in the demo; one that comes up is not the picture
    await ctx.sleep(8_000);
    const idle = await c.frameStats(PAGE_BOX);
    await ctx.sleep(4_000);
    const before = await c.frameStats(PAGE_BOX, join(OUT, `book-${renderer}-before.png`));
    const from = lines(c).length;
    await c.key(JOURNAL);
    await ctx.sleep(4_000);
    const after = await c.frameStats(PAGE_BOX, join(OUT, `book-${renderer}-after.png`));
    ctx.log(`  the page's place on ${renderer}: ${JSON.stringify({ idle, before, after })}`);
    JUDGE[664]({ renderer, idle, before, after, dropped: lines(c).filter((l, i) => NPOT.test(l) || (i >= from && REFUSED.test(l))).slice(0, 3).map((l) => l.trim()) });
  } finally { c?.close(); }
}

export default async function run(ctx) {
  const why = acceptSkip(ctx);
  if (why) { ctx.log(`SKIP: ${why}`); return; }
  mkdirSync(OUT, { recursive: true });
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    let stopped = null;
    try { await gear(ctx, v); } catch (e) { stopped = e; } // the demo needs nothing of it
    await rounds(ctx, v, 664, ['webgpu', 'webgl2'], (r) => book(ctx, r));
    if (stopped) throw stopped;
  });
}
