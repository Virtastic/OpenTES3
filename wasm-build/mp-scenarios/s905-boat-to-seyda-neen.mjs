// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s905 (OT3-762): THE LOADING SCREEN COMING OFF THE BOAT, every new player's first exterior, with
// the game data streamed over a shaped link. A measurement, not a gate: it SKIPS unless
// MEASURE_ON=1 (docs/MEASUREMENTS.md), like s850.
//
// Each PASS is a fresh new character (newGame: the Imperial Prison Ship, a fresh browser profile,
// so the chunk store is cold, as for a first visit) on a link shaped from before the boot (the page
// by CDP; the streamed game data, which the streamfs worker reads and CDP cannot shape on a worker
// target, at the play server: ctx.shapeStreamedData, per request; MEASURE_NET_KBPS down, default 20000; MEASURE_NET_RTT_MS, default 60;
// MEASURE_NET=off for the bare loopback). It stays on the ship MEASURE_SHIP_S (default 60: Jiub,
// the name, the walk to the hatch; nothing on screen is answered, so no creation window opens)
// while the page streams what it was told to, then goes out by the hatch (door:enter: the
// chargen_shipdoor to Seyda Neen, -2,-9) and measures:
//   seconds   the door mark to the first frame drawn in Seyda Neen without the loading overlay
//             (_hitch.mjs analyse, as s850's doors);
//   misses    the streamed reads the load waited on (StreamFS.missLog inside the load): how many,
//             their total ms, their bytes, and how many a prefetch had named;
//   streamfs  the counters at the hatch and after (pfArea: chunks the OT3-762 area prefetch
//             named; pfUrgent, pfFetched, misses, stallMs).
// MEASURE_PASSES (default "area,noarea"): "area" is the page as shipped; "noarea" boots with
// &pfarea=0, which drops the OT3-762 door-landing area prefetch (the engine's mode 2), so ONE bake
// gives the before/after of the prefetch on the ship. (The other half of OT3-762, the grid load
// naming its area before the synchronous terrain load, is in both passes; compare against a bake
// of the commit before OT3-762 for that.) "nobites" boots with &bites=0, the reader before OT3-2209, which waits for
// the whole 2 MB piece round the bytes it needs: MEASURE_PASSES=area,nobites compares the two. MEASURE_TIER as s850.
// A pass can also be a page switch, name=value. NOT preparse=1 (OT3-1679): the page turns the reading ahead behind doors off,
// so on the ship that switch does nothing and the pass would be "area" again (finding 1214). Two "area" passes say how much two runs differ.
//   parts     (OT3-2405) where the load's time went, as the engine counts it (globalThis.__omwCross and its line "[cell] load to="):
//             ms and of that files (sfs), models (nif), textures, collision shapes (phys), ground (land), statics merged (page),
//             things (obj), people (act), the ship going (out), loading-screen frames (scr), names of files (name), references (ref),
//             paths (nav), the map; `unnamed` = ms less all but files. Files lie inside the others, or in `unnamed` when none was open:
//             look at them first. links: programs linked in WebGL meanwhile, over the 5 s windows that ended in the 8 s behind the
//             door. On WebGPU that is the hidden context, long quiet by then: only programs the shader bake lacks. At least so many
//             ms: what the driver takes for compiling is not timed. Those inside a loading-screen frame are in `scr` too: do not add.
// Result: wasm-build/harness-out/measure-boatload-<tier>-<net>.json. Verdict: none (a measurement);
// it fails only when a pass never got off the boat or recorded no frames. Unrun at commit time.
//
//   MEASURE_ON=1 [MEASURE_TIER=low|mid|high] [MEASURE_NET_KBPS=20000 MEASURE_NET_RTT_MS=60] \
//     [MEASURE_PASSES=area,noarea] [MEASURE_SHIP_S=60] \
//     SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 \
//     SCENARIOS="s905" LOG=/tmp/s905.log bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num, writeResult } from './_measure.mjs';
import { RECORDER, TAKE, analyse, markExpr } from './_hitch.mjs';
import { cellOf } from './_journey.mjs';
import { crossParts, linksOf, partsLine, passesOf, restOf } from './_boatload.mjs';
import { decision } from './_wgproof.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const TIER = /^(low|mid|high)$/.test(process.env.MEASURE_TIER ?? '') ? process.env.MEASURE_TIER : null;
const NET_OFF = /^(0|off|no)$/i.test(process.env.MEASURE_NET ?? '');
const NET_KBPS = num('MEASURE_NET_KBPS', 20_000);
const NET_RTT = num('MEASURE_NET_RTT_MS', 60);
const SHIP_S = num('MEASURE_SHIP_S', 60);
const PASSES = passesOf(process.env.MEASURE_PASSES ?? 'area,noarea');
const SHIP = 'Imperial Prison Ship';
// OT3-1010: the page's cell mirror is shared.cellKeyOf, which lower-cases an interior's name, so
// the wait compares lower case (as s183, s405 and s900 do); "Imperial Prison Ship" never matched.
const SHIP_KEY = SHIP.toLowerCase();
const OUTDOORS = /^-?\d+,-?\d+$/;

export const timeoutMs = 60 * 60_000;

const sfsOf = async (c) => JSON.parse(await c.eval('JSON.stringify((window.StreamFS && window.StreamFS.stats) ? window.StreamFS.stats() : null)'));
const pick = (s) => (s ? { misses: s.misses, stallMs: Math.round(s.stallMs || 0), bytesMb: Math.round((s.bytes || 0) / 1048576),
  pfArea: s.pfArea || 0, pfUrgent: s.pfUrgent || 0, pfFetched: s.pfFetched || 0, pfJoined: s.pfJoined || 0, bites: s.bites || 0, biteFail: s.biteFail || 0, store: s.store || null } : null);

async function onePass(ctx, pass, label) {
  const params = `${TIER ? `&tier=${TIER}` : ''}${pass === 'noarea' ? '&pfarea=0' : pass === 'nobites' ? '&bites=0' : pass.includes('=') ? `&${pass}` : ''}`;
  const boot = { retail: true, newGame: true, joinTimeoutMs: 600_000, charId: 'c' + randomBytes(12).toString('hex'),
    ...(NET_OFF ? {} : { network: { latencyMs: NET_RTT, downKbps: NET_KBPS, upKbps: Math.max(1_000, Math.round(NET_KBPS / 4)) } }) };
  const c = await ctx.launchClient(label, params, boot);
  try {
    const shaped = c.netShaped ?? null;
    if (!NET_OFF) assert.ok(shaped && shaped.page, `${pass}: the link was not shaped: ${JSON.stringify(shaped)}`);
    await c.dismissTour(15_000).catch(() => {});
    await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(SHIP_KEY)}`, 300_000, `${pass}: on the ship`);
    assert.ok(['installed', 'already'].includes(await c.eval(RECORDER)), 'the hitch recorder installed');
    // The player's minute on the ship: the page streams in the background what it was told to.
    await ctx.sleep(SHIP_S * 1000);
    const atHatch = pick(await sfsOf(c));
    ctx.log(`${pass}: ${SHIP_S} s on the ship; streamfs at the hatch ${JSON.stringify(atHatch)}`);
    await c.eval(TAKE); // the boot and the ship are not the load being measured
    const crossOf = async () => JSON.parse(await c.eval('JSON.stringify(globalThis.__omwCross || null)'));
    const renderer = (await decision(c))?.chosen ?? 'unknown', loads = () => c.logMatches(/\[cell\] load to=/), said = loads().length;
    const before = await crossOf(), glShip = await c.eval('window.__omwGlPerf ? window.__omwGlPerf.at : 0');

    // The hatch. door:enter teleports through the nearest load door (s590's seam), raising the
    // loading overlay as the door's activation does.
    let tries = 0;
    for (; tries < 4 && !OUTDOORS.test(await cellOf(c)); tries++) {
      await c.eval("window.omw.state.doorEnter = ''; 'cleared'");
      await c.eval(markExpr('door', `${pass}: the hatch (try ${tries + 1})`));
      await c.cmd('door:enter');
      await c.waitFor('/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))', 120_000, 'outdoors').catch(() => {});
      ctx.log(`${pass}: hatch try ${tries + 1}: cell=${await cellOf(c)} door=${await c.eval('String(window.omw.state.doorEnter||"")')}`);
    }
    const cell = await cellOf(c);
    assert.match(cell, OUTDOORS, `${pass}: never left "${SHIP}" by its hatch (still in "${cell}")`);
    const gl = [];
    for (let i = 0; i < 8; i++) { // the arrival's first seconds belong to this load
      await ctx.sleep(1_000);
      gl.push(JSON.parse(await c.eval('JSON.stringify(window.__omwGlPerf || null)')));
    }
    const parts = crossParts(before, await crossOf(), restOf(loads().slice(said))), links = linksOf(gl, glShip);
    const seg = JSON.parse(await c.eval(TAKE));
    const a = analyse(seg);
    const load = a.doors.filter((d) => d.kind === 'door').pop() ?? null;
    // The reads the load waited on: the misses inside it (from its mark to its first clear frame).
    const inLoad = (load ? (seg.miss || []).filter((m) => m[0] + m[1] >= load.t && m[0] <= load.end) : []);
    const misses = { n: inLoad.length, ms: Math.round(inLoad.reduce((s, m) => s + m[1], 0)),
      mb: Math.round(inLoad.reduce((s, m) => s + (m[4] || 0), 0) / 104857.6) / 10, named: inLoad.filter((m) => m[5]).length,
      worst: inLoad.sort((x, y) => y[1] - x[1]).slice(0, 5).map((m) => `${String(m[2]).split('/').pop()}@${m[3]} ${Math.round(m[1])} ms${m[5] ? ' named' : ''}`) };
    const after = pick(await sfsOf(c));
    ctx.log(`${pass}: hatch -> ${cell}: ${load?.seconds ?? 'never'} s (worst frame ${load?.worstMs ?? '?'} ms); `
      + `waited on ${misses.n} reads, ${misses.ms} ms, ${misses.mb} MB, ${misses.named} named; worst ${misses.worst.join(', ')}; streamfs after ${JSON.stringify(after)}`);
    ctx.log(`${pass}: ${partsLine(parts, links, renderer)}`);
    if (tries > 1) ctx.log(`${pass}: the hatch took ${tries} tries: the links of the first seconds may be missing`);
    assert.ok(a.all.frames > 20, `${pass}: no frames recorded: the recorder never ran`);
    return { pass, renderer, cell, tries, seconds: load?.seconds ?? null, worstMs: load?.worstMs ?? null, parts, links, misses, atHatch, after,
      link: NET_OFF ? null : { kbps: NET_KBPS, rttMs: NET_RTT, shaped } };
  } finally {
    try { c.close(); } catch { /* gone */ }
  }
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  assert.ok(PASSES.length, 'MEASURE_PASSES names no pass (area, noarea, nobites, or a page switch name=value)');
  const netLabel = NET_OFF ? 'loopback' : `${NET_KBPS}kbps-${NET_RTT}ms`;
  const passes = [];
  // The streamed data's link (the play server outlives the scenario: always put back).
  const streamShape = NET_OFF ? null : await ctx.shapeStreamedData({ latencyMs: NET_RTT, kbps: NET_KBPS });
  if (!NET_OFF) assert.ok(streamShape && streamShape.kbps === NET_KBPS && streamShape.latencyMs === NET_RTT, `the streamed data was not shaped: ${JSON.stringify(streamShape)}`);
  try {
    for (const [i, pass] of PASSES.entries()) passes.push(await onePass(ctx, pass, `boat${i}`));
  } finally { if (!NET_OFF) await ctx.shapeStreamedData({}).catch(() => {}); }
  const file = writeResult(`measure-boatload-${TIER ?? 'default'}-${netLabel}`, { measure: 'boat-to-seyda-neen', ticket: 'OT3-762',
    tier: TIER ?? 'default', shipSeconds: SHIP_S, gl: process.env.SMOKE_GL ?? 'default', passes });
  for (const p of passes) {
    ctx.log(`RESULT ${p.pass}: hatch -> first Seyda Neen frame ${p.seconds ?? 'never'} s; ${p.misses.n} blocking reads (${p.misses.ms} ms, ${p.misses.mb} MB, ${p.misses.named} named); area chunks named on the ship ${p.atHatch?.pfArea ?? 0}`);
    ctx.log(`RESULT ${p.pass}: longest frame ${p.worstMs ?? '?'} ms; ${partsLine(p.parts, p.links, p.renderer)}${p.tries > 1 ? `; ${p.tries} tries at the hatch` : ''}`);
  }
  ctx.log(`RESULT: measured -> ${file}`);
  for (const p of passes) assert.ok(p.seconds !== null, `${p.pass}: no frame was drawn in Seyda Neen without the overlay`);
}
