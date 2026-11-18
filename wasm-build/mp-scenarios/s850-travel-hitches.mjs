// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s850 (OT3-648): THE WORST FRAMES WHILE TRAVELLING, with the game data streamed over a shaped
// link. A measurement, not a gate: it SKIPS unless MEASURE_ON=1 (docs/MEASUREMENTS.md), like
// s470/s471/s742. Every other frame measurement stands still (s90, s177, s470); what a player
// feels online is the stall at a cell edge, behind a load door, and on first sight of a crowd.
//
// One retail client, its link shaped from before the boot (the page by CDP; the streamed game data,
// which the streamfs WORKER reads and CDP cannot shape on a worker target (sweep 468af73c: "Not
// supported"), at the play server: ctx.shapeStreamedData, each /mwdata/ range read RTT late and
// its body at the rate, per request, not shared between parallel requests; MEASURE_NET_KBPS down, default 20000 = 20 Mbit/s, MEASURE_NET_RTT_MS, default 60; MEASURE_NET=off
// for the bare loopback), at MEASURE_TIER (default: the page's own pick). Each PASS (MEASURE_PASSES,
// default cold,warm: a fresh browser profile, then the same profile after a reload, so the chunk
// store is warm and the in-memory LRU empty, as for a returning player) runs three segments:
//   route  Seyda Neen to Balmora on foot: face the next waypoint, run 8 s, again; a leg that gains
//          under 500 u is stuck and is teleported 1,500 u along the line (marked 'teleport', so
//          its hitch is not blamed on the road). Waypoints: MEASURE_ROUTE="x,y;x,y;...".
//   doors  MEASURE_DOORS (default 10) door transitions in Balmora: in and out of the nearest load
//          door at five spots around the arrival point (each spot reached by a marked teleport).
//   crowd  MEASURE_CROWD_BOTS (default 30) protocol bots (bots/soak.ts --attach, as s470) gather
//          in the exterior cell outside a door while the client waits inside; then it walks out
//          and sees them all at once. 0 skips it.
// Per segment and per pass: frame time p50/p95/p99/max and frames over 100/250/500 ms, over every
// frame and over the frames without the loading overlay; each door's seconds from the activation
// to the first frame drawn in the new cell; and EVERY frame over 100 ms with its causes
// (_hitch.mjs analyse: asset-fetch with the URL, offset, bytes and ms of each streamed read it
// waited on; cell-crossing; door-load; teleport; actor-spawn; loading-screen; unattributed).
// Result: wasm-build/harness-out/measure-hitches-<tier>-<net>.json
// Verdict, on the WARM pass only (provisional targets from the ticket, to be agreed):
//   no overlay-free frame over MEASURE_MAX_FRAME_MS (250), and every door under MEASURE_MAX_DOOR_S (3).
// LIMITS: the route's waypoints are a straight-ish line across the Ascadian Isles toward Balmora,
// not the road (no pathing hook), so teleports stand in for terrain it cannot cross. The GPU is
// the box's (HARNESS_GPU=auto: the Arc on the laptop; HARNESS_GPU=0 is SwiftShader and its frame
// times are a property of the CPU, not the game). Unrun at commit time.
//
//   MEASURE_ON=1 [MEASURE_TIER=low|mid|high] [MEASURE_NET_KBPS=20000 MEASURE_NET_RTT_MS=60] \
//     [MEASURE_PASSES=cold,warm] [MEASURE_DOORS=10] [MEASURE_CROWD_BOTS=30] \
//     SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:test PEER_TAG=openmw-mp:tier2 \
//     SCENARIOS="s850" LOG=/tmp/s850.log bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num, writeResult } from './_measure.mjs';
import { RECORDER, TAKE, analyse, combine, markExpr } from './_hitch.mjs';
import { cellOf, poseOf } from './_journey.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const TIER = /^(low|mid|high)$/.test(process.env.MEASURE_TIER ?? '') ? process.env.MEASURE_TIER : null;
const NET_OFF = /^(0|off|no)$/i.test(process.env.MEASURE_NET ?? '');
const NET_KBPS = num('MEASURE_NET_KBPS', 20_000);
const NET_RTT = num('MEASURE_NET_RTT_MS', 60);
const PASSES = (process.env.MEASURE_PASSES ?? 'cold,warm').split(',').map((s) => s.trim()).filter((s) => s === 'cold' || s === 'warm');
const DOORS = num('MEASURE_DOORS', 10);
const BOTS = num('MEASURE_CROWD_BOTS', 30);
const MAX_FRAME_MS = num('MEASURE_MAX_FRAME_MS', 250);
const MAX_DOOR_S = num('MEASURE_MAX_DOOR_S', 3);
const LEG_MS = 8_000;
const BOOT = { retail: true, joinTimeoutMs: 600_000,
  ...(NET_OFF ? {} : { network: { latencyMs: NET_RTT, downKbps: NET_KBPS, upKbps: Math.max(1_000, Math.round(NET_KBPS / 4)) } }) };
// Seyda Neen's prison marker (-2,-9; OT3-743 read it from the ESM): open ground by the census office.
const START = { x: -10204, y: -71510, z: 328 };
// Toward Balmora (-3,-2) across the Ascadian Isles, ~60,000 u. MEASURE_ROUTE overrides.
const ROUTE = (process.env.MEASURE_ROUTE ?? '-9000,-60000;-12000,-45000;-15000,-30000;-19000,-18000;-20500,-12300')
  .split(';').map((p) => p.split(',').map(Number)).filter((p) => p.length === 2 && p.every(Number.isFinite)).map(([x, y]) => ({ x, y }));
// The door spots around the arrival point in Balmora (offsets, u).
const SPOTS = [[0, 0], [1500, 0], [-1500, 0], [0, 1500], [0, -1500]];

export const timeoutMs = 120 * 60_000;
export const serverRules = `\n[server]\nmaxPlayers = ${BOTS * 2 + 16}\n`
  + `\n[content]\nenforce = "off"\n`
  + `\n[limits]\nmaxConnsPerIp = ${BOTS * 4 + 16}\nloginPerMinPerIp = 100000\nmaxVisiblePlayers = 0\n`;

const OUTDOORS = '/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))';
const INDOORS = `(String(window.omw.state.cell||"") !== "" && !${OUTDOORS})`;

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  // OT3-648: the streamed data's link, shaped at the play server for this scenario only (the play
  // server outlives it: always put back).
  const streamShape = NET_OFF ? null : await ctx.shapeStreamedData({ latencyMs: NET_RTT, kbps: NET_KBPS });
  try { return await measure(ctx, streamShape); } finally { if (!NET_OFF) await ctx.shapeStreamedData({}).catch(() => {}); }
}

async function measure(ctx, streamShape) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent'); return; }
  assert.ok(PASSES.length, 'MEASURE_PASSES names no pass (cold, warm)');
  assert.ok(ROUTE.length, 'MEASURE_ROUTE names no waypoint');

  const netLabel = NET_OFF ? 'loopback' : `${NET_KBPS}kbps-${NET_RTT}ms`;
  const c = await ctx.launchClient('hitch', TIER ? `&tier=${TIER}` : '', BOOT);
  const shaped = NET_OFF ? null : { page: c.netShaped ?? null, streamed: streamShape };
  ctx.log(`link: ${NET_OFF ? 'not shaped (MEASURE_NET=off)' : JSON.stringify(shaped)}`);
  if (!NET_OFF) assert.ok(shaped.page && shaped.page.page, `the page's link was not shaped: ${JSON.stringify(shaped)}`);
  if (!NET_OFF) assert.ok(streamShape && streamShape.kbps === NET_KBPS && streamShape.latencyMs === NET_RTT, `the streamed data was not shaped: ${JSON.stringify(streamShape)}`);

  const mark = (kind, what) => c.eval(markExpr(kind, what));
  const take = async () => JSON.parse(await c.eval(TAKE));
  const snap = async (x, y, z, why) => { await mark('teleport', why); await c.cmd(`snapto:${Math.round(x)},${Math.round(y)},${Math.round(z)}`); };
  const settled = async (what) => {
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${what}: the character is settled`);
  };

  // A door transition: mark, door:enter, wait for the other side. true when it got there.
  const door = async (want, what) => {
    const from = await cellOf(c);
    await c.eval('window.omw.state.doorEnter = ""; 1');
    await mark('door', what);
    await c.cmd('door:enter');
    const ok = await c.waitFor(`${want === 'in' ? INDOORS : OUTDOORS} && String(window.omw.state.cell||"") !== ${JSON.stringify(from)}`, 90_000, what)
      .then(() => true, () => false);
    if (!ok) ctx.log(`  ${what}: did not get ${want} (doorEnter="${await c.eval('String(window.omw.state.doorEnter||"")')}", cell "${await cellOf(c)}")`);
    await ctx.sleep(4_000); // the far side's first seconds belong to this door's load
    return ok;
  };

  const passes = [];
  for (const [pi, pass] of PASSES.entries()) {
    if (pi > 0) {
      // WARM: the same profile (its chunk store holds what the last pass streamed), a new page.
      await c.reload();
      await c.waitFor('window.omw && window.omw.state && window.omw.state.restored === "1"', 600_000, `${pass}: rejoined after the reload`);
    }
    await settled(pass);
    assert.ok(['installed', 'already'].includes(await c.eval(RECORDER)), 'the hitch recorder installed');
    if (!/^-?\d+,-?\d+$/.test(await cellOf(c))) await door('out', `${pass}: out to start`);
    await snap(START.x, START.y, START.z, 'start');
    await c.waitFor('String(window.omw.state.cell||"") === "-2,-9"', 120_000, `${pass}: at the start in Seyda Neen`);
    await ctx.sleep(10_000);
    await take(); // the boot and the snap to the start are not travel

    // 1. The route.
    const t0 = Date.now();
    let legs = 0, teleports = 0;
    for (const wp of ROUTE) {
      for (let tries = 0; ; tries++) {
        const p = await poseOf(c);
        if (!p) { await ctx.sleep(1_000); if (tries >= 40) break; continue; }
        const d = Math.hypot(wp.x - p.x, wp.y - p.y);
        if (d < 600) break;
        if (tries >= 40) { teleports++; await snap(wp.x, wp.y, p.z + 300, `waypoint ${wp.x},${wp.y} after 40 legs`); await ctx.sleep(5_000); break; }
        await c.cmd(`face:${wp.x},${wp.y},${Math.round(p.z + 100)}`);
        await c.cmd(`walk:0,1,${Math.min(LEG_MS, Math.max(1_500, Math.round(d / 0.35)))}:run`);
        await ctx.sleep(Math.min(LEG_MS, Math.max(1_500, Math.round(d / 0.35))) + 300);
        legs++;
        const q = await poseOf(c);
        const gained = q ? d - Math.hypot(wp.x - q.x, wp.y - q.y) : 0;
        if (q && gained < 500 && d > 2_000) {
          const ux = (wp.x - q.x) / d, uy = (wp.y - q.y) / d;
          teleports++;
          await snap(q.x + ux * 1_500, q.y + uy * 1_500, q.z + 300, `stuck at ${Math.round(q.x)},${Math.round(q.y)} (${Math.round(gained)} u gained)`);
          await ctx.sleep(3_000);
        }
      }
    }
    const routeSeg = await take();
    const route = analyse(routeSeg);
    route.legs = legs; route.teleports = teleports; route.minutes = Math.round((Date.now() - t0) / 6_000) / 10; route.arrivedIn = await cellOf(c);
    ctx.log(`${pass} route: ${route.minutes} min, ${legs} legs, ${teleports} teleports, in ${route.arrivedIn}; play p50 ${route.play.p50} p99 ${route.play.p99} max ${route.play.max} ms, ${route.play.over100} > 100 ms; causes ${JSON.stringify(route.byCause)}`);

    // 2. The doors, around where the route ended.
    const here = await poseOf(c);
    let transitions = 0;
    for (let i = 0; transitions < DOORS && i < SPOTS.length * 2; i++) {
      const [ox, oy] = SPOTS[i % SPOTS.length];
      if (here) { await snap(here.x + ox, here.y + oy, here.z + 300, `door spot ${i}`); await ctx.sleep(4_000); }
      if (await door('in', `${pass}: door ${transitions + 1} in`)) transitions++; else continue;
      if (await door('out', `${pass}: door ${transitions + 1} out`)) transitions++;
      else break; // stuck inside: the crowd step needs the outdoors
    }
    const doorSeg = await take();
    const doors = analyse(doorSeg);
    doors.transitions = transitions;
    const dl = doors.doors.filter((d) => d.kind === 'door');
    ctx.log(`${pass} doors: ${transitions} transitions; load s ${dl.map((d) => d.seconds ?? 'never').join(', ')}; play max ${doors.play.max} ms`);

    // 3. The crowd: they gather outside while the client is in; it walks out into them.
    let crowd = null, crowdSeg = null;
    if (BOTS > 0 && /^-?\d+,-?\d+$/.test(await cellOf(c))) {
      const census = JSON.parse(await c.eval('window.omw.state.actorCensus||"[]"'));
      const me = census.find((e) => e.startsWith('player@'));
      const cellKey = me ? me.slice('player@'.length) : null;
      if (cellKey && await door('in', `${pass}: crowd door in`)) {
        const soak = spawn(NPX, ['tsx', 'bots/soak.ts', '--attach', String(ctx.serverPort), '--onecell', '--cellkey', cellKey,
          '--bots', String(BOTS), '--minutes', '6', '--layout', 'cluster', '--prefix', `hitch${pi}_`],
          { cwd: join(ROOT, 'server'), stdio: ['ignore', 'pipe', 'pipe'] });
        ctx.watchChild(`soak${pi}`, soak);
        const exit = new Promise((r) => soak.on('exit', r));
        try {
          let players = 0;
          for (const by = Date.now() + 180_000; Date.now() < by && players < 1 + BOTS;) {
            players = (await ctx.serverStatus()).players.length;
            if (players < 1 + BOTS) await ctx.sleep(1_000);
          }
          ctx.log(`${pass} crowd: ${players - 1}/${BOTS} bots in ${cellKey}`);
          await ctx.sleep(10_000);
          await take();
          await mark('crowd', cellKey);
          await door('out', `${pass}: out into the crowd`);
          await c.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||'{}')).length >= ${Math.floor(BOTS * 0.8)}`, 120_000, 'the crowd is drawn').catch(() => {});
          await ctx.sleep(15_000);
          crowdSeg = await take();
          crowd = analyse(crowdSeg);
          crowd.bots = players - 1;
          crowd.puppetsDrawn = Object.keys(JSON.parse(await c.eval('window.omw.state.puppets||"{}"'))).length;
          ctx.log(`${pass} crowd: ${crowd.puppetsDrawn} drawn; door ${crowd.doors[0]?.seconds ?? 'never'} s; play max ${crowd.play.max} ms; causes ${JSON.stringify(crowd.byCause)}`);
        } finally {
          try { soak.kill('SIGTERM'); } catch { /* gone */ }
          await Promise.race([exit, ctx.sleep(30_000)]);
        }
      }
    }
    const segs = [routeSeg, doorSeg, ...(crowdSeg ? [crowdSeg] : [])];
    passes.push({ pass, total: combine(segs), route, doors, crowd, streamfs: (await take()).sfs });
  }

  // The verdict, on the warm pass (the cold one is reported).
  const failures = [];
  const warm = passes.find((p) => p.pass === 'warm');
  if (warm) {
    for (const [name, seg] of [['route', warm.route], ['doors', warm.doors], ['crowd', warm.crowd]]) {
      if (seg && seg.play.max > MAX_FRAME_MS) failures.push(`warm ${name}: a ${seg.play.max} ms frame with no loading overlay (max ${MAX_FRAME_MS}): ${JSON.stringify(seg.hitches[0])}`);
      for (const d of seg?.doors ?? []) if (d.kind === 'door' && !(d.seconds !== null && d.seconds <= MAX_DOOR_S)) failures.push(`warm ${name}: door "${d.what}" took ${d.seconds ?? 'forever'} s (max ${MAX_DOOR_S})`);
    }
  }
  const pass = failures.length === 0;
  const file = writeResult(`measure-hitches-${TIER ?? 'default'}-${netLabel}`, { measure: 'travel-hitches', ticket: 'OT3-648', tier: TIER ?? 'default',
    link: NET_OFF ? null : { kbps: NET_KBPS, rttMs: NET_RTT, shaped }, gl: process.env.SMOKE_GL ?? 'default',
    targets: { maxFrameMs: MAX_FRAME_MS, maxDoorS: MAX_DOOR_S, on: 'warm' }, passes, pass, failures });
  for (const p of passes) {
    const top = [p.route, p.doors, p.crowd].filter(Boolean).flatMap((s) => s.hitches).sort((a, b) => b.ms - a.ms).slice(0, 5);
    ctx.log(`RESULT ${p.pass}: play p50 ${p.total.play.p50} p95 ${p.total.play.p95} p99 ${p.total.play.p99} max ${p.total.play.max} ms, `
      + `${p.total.play.over100} > 100, ${p.total.play.over500} > 500; worst: ${top.map((h) => `${h.ms} ms ${h.causes.join('+')}${h.fetch[0] ? ` (${h.fetch[0].url.split('/').pop()}@${h.fetch[0].off} ${h.fetch[0].ms} ms)` : ''}`).join('; ')}`);
  }
  ctx.log(`RESULT: ${pass ? 'PASS' : 'FAIL'} -> ${file}${pass ? '' : `: ${failures.join('; ')}`}`);
  assert.ok(passes.every((p) => p.route.all.frames > 100), 'a pass recorded no frames: the recorder never ran');
  assert.ok(pass, failures.join('; '));
}
