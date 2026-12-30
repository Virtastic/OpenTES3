// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3534: the server keeps 2,000 characters of a client line, and the page's [telemetry] line of a bad window has 3,000 and more.
// census= stood last and settling=1, chargen=1, cell= behind the long middle: cut off, and a window of loading was read as play.
// Here the page's own expression is filled in with every field at its longest, on both renderers, and cut as the server cuts it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { withPageFns } from './pagecut';
import { observeClientActorDraws, observeClientDraws, observeClientFileWaits, observeClientGpuClass, observeClientMemory, observeClientRenderHealth, observeClientUnderwater } from '../src/net/http';

const ROOT = join(import.meta.dirname, '..', '..'), PAGE = join(ROOT, 'play', 'index.html');
const opts = { skip: existsSync(PAGE) ? false : 'play/ is not in this build context' };
const between = (s: string, a: string, b: string): string => {
  const i = s.indexOf(a), j = s.indexOf(b, i);
  assert.ok(i >= 0 && j > i, `the page has "${a}" and after it "${b}"`);
  return s.slice(i, j);
};
const all = (names: string, v: unknown): Record<string, unknown> => Object.fromEntries(names.split(' ').map((k) => [k, v]));

function longest(gpu: boolean): string {
  const html = readFileSync(PAGE, 'utf8');
  const phases = 'inp snd lua scr mech phys wrld gui upd focus rend', lua = 'gc lists inb timers events engine local global send sync';
  const cross = 'n parts ms sfs nif tex phys land page obj act out scr';
  const g = {
    __omwWgpuPerf: gpu ? { ...all('missModules missTextures missUniforms skippedDraws pendingPipelines asyncFail texSkipped pipelinesNew draws', 1000), keptSum: 1e6,
      ...all('gpuShadow gpuBefore gpuScene gpuPost gpuCanvas gpuMs', 100.55), ...all('gpuMaxMs pipelineMs', 1000.5) } : undefined,
    __omwAtlas: { on: 1, ...all('meshes merged buildMs', 10000), ...all('liveMb peakMb', 100.5), ...all('refusedFit refusedWaste refusedBudget', 1000) },
    __omwActorDraws: { frame: 1, main: 1000, shadow: 1000, actors: 100 }, __omwUw: { frame: 1, uw: 1 }, __omwWaterPictures: { drawn: 1000, skipped: 1000 },
    __omwCross: { ...all(cross, 10000), n: 1 }, // __omwUnref: only a measuring run has it (?wgunref=1)
    __omwPhases: { n: 1, ms: all(phases, 1000), lua: all(lua, 1000) }, __omwLong: { t: 12000, ms: all(`${phases} gc`, 1000) },
    __omwCensus: { ...Object.fromEntries(['Cell Count', 'Image Count', 'Node Count', 'Shape Count', 'Terrain Chunk Count', 'Physics Objects', 'LeftBehind Count'].map((k) => [k, 10000])),
      'Ref Count': 1e6, 'Lua UsedMemory': 1e9, 'Image Bytes': 4e9, 'Image Read Bytes': 9e10 },
  };
  const window = {
    __fps: 60, __frameMs: 1000.55, __renderW: 2560, __renderH: 1440, __omwMPSettling: true, __omwTier: { tier: 'high', gpu: 'igpu', cores: 16, deviceMemory: 32 },
    __omwRenderer: { chosen: gpu ? 'webgpu' : 'webgl2' }, __omwRt: gpu ? { n: 9, mask: 512, last: 'PostProcessing', start: 512 } : null,
    __omwGlPerf: { frames: 1, draws: 1000, progs: 1000, texb: 10000, gpuMs: 100.55, gpuMaxMs: 1000.5, programsNew: 100, linkMs: 10000.5, linkMaxMs: 1000.5 },
    __omwGlCount: { waits: all('start door play', { n: 1000, ms: 100000, max: 10000 }) },
    __omwDynRes: { conf: { mode: 'auto' }, scale: 0.75, downs: 10, ups: 10, undone: 10 }, __omwCardTier: { on: true, next: 1, level: 1, verdict: 2, k: 50, n: 59 },
  };
  const V = {
    gpu, s: { cell: 'Vivec, Arena Hidden Area, Lower Level Storage Room Number One', authorityHolder: 'none', actorCount: 100, puppetedActors: 100, chargenDone: '0',
      puppetDrift: 'p50=100 p95=1000 max=10000 n=1000 delayMs=300 late=100 resets=10 puppets=100 back=100:1000:100:10 npcBack=100:1000:100:10 lag=1', puppetMark: 'failed:' + 'z'.repeat(200),
      selfSnap: '-100000,-100000,-10000 d=10000', selfStale: '-100000,-100000,-10000 seq=1000000', viewDistance: '24576', viewDistanceWhy: 'futile-paid 100.0ms c24576', crossState: '2:30000' },
    renderer: { source: 'policy', chosen: window.__omwRenderer.chosen, adapter: gpu ? 'nvidia/lovelace' : '', adapterInfo: gpu ? { description: 'x'.repeat(80) } : null, fellBack: !gpu,
      reason: 'failed-this-browser:gpu-errors-pipeline', lost: 1, gpuErr: 1000 },
    lastCross: { ...all(cross, 0), sn: 0, sms: 0 }, lastPhases: { n: 0, ms: all(phases, 0), lua: all(lua, 0) },
    stops: ' stops=10/30000:' + Array(3).fill('place1000,10000,1000,1,net,' + 'x'.repeat(64)).join(';'),
    waited: ' sfsWaited=' + 'voice music sound tex mesh video content archive other net'.split(' ').map((k) => `${k}:1000/10000`).join(','),
    held: ' still=120000/eng:120000,timer:120000,worker:120000,ui=Interface>Interface,focus=1>0,in=Escape:120000,by=event-listener:' + 'f'.repeat(40) + ':120000,pause:120000 gpuWait=60', // omwHeld, its longest
    sfs: { ...all('parts bites biteFail workerStarts pageReads warmed warmDone cacheSlow pfFiles pfFetched idleFetched soon soonMs soonLost readErrors roomMb evictions cached lruMax', 10000), store: 'file', warmErr: 'no room: 100 MB free' },
  };
  const body = withPageFns(html, [
    between(html, 'var OMW_FX_EFFECTS', '];') + '];', 'OMW_FX_EFFECTS = OMW_FX_EFFECTS.concat(Object.keys(omwOutdoorLooks()));',
    'var OMW_RT_HDR = 8, OMW_RT_LAST = 9, omwGpuMem = { on: true, tex: 4e9, buf: 9e8 }, omwMissing = { field: function(){ return " miss=999/999/999"; } };',
    'function omwStops(){ return V.stops; } function omwWaited(){ return V.waited; } function omwUsedHeapTelemetry(){ return " usedMb=16384"; }',
    'var s = V.s, sfs = V.sfs, sfsD = { m: 100, ms: 30000, slow: 10, pf: 10, nopf: 10 }, slowTop = "openmw-web-assets.bsa:100,menu_background_name.bik:90", frames = 300, secs = 5, worstGap = 12000;',
    'var heapMb = 16384, jsMb = 2048, taps = 100, wasHidden = true, snaps = 10, div = [1], mouse = { big: 100, max: 1000, drop: 100, free: 100, raw: 1 }, held = { take: function(){ return V.held; } };',
    'var rate = function(){ return "1000.0"; }, q = rate, gq = rate, pq = rate, npcGap = [1], npcPath = [1], npcWorst = { d2: 1e8, rec: "y".repeat(32), p: "p" }, npcLocalFar = 10, npcNoPose = 100, npcNoPoseRec = {};',
    'var npcFacingBad = 10, npcFacingN = 100, npcFacingWhy = ["63/1000/180"], wsRx = { 200: 1000 }, lastCross = V.lastCross, lastPhases = V.lastPhases;',
    'var lastActorDraws = { frame: 0, main: 0, shadow: 0, actors: 0 }, lastUw = { frame: 0, uw: 0 }, lastWaterPics = { drawn: 0, skipped: 0 };',
    'window.__omwRendererTelemetry = function(){ return omwRendererTelemetry(V.renderer); };',
    'window.__omwFx = { off: ["farfriends", "startbytes", "exact", "wgkeep"], igpucap: true }; OMW_FX_EFFECTS.forEach(function(k){ window.__omwFx[k] = window.__omwFx.off.indexOf(k) < 0; });',
    between(html, "var line = '[telemetry] fps=", '// Once per load'),
    'return line;',
  ].join('\n'));
  return new Function('V', 'window', 'globalThis', 'document', 'navigator', body)(V, window, g, { hidden: true }, { userAgent: 'Mozilla Chrome/143 Safari/537' }) as string;
}

const KEEPS = Number(/^const MAX_CLIENT_LOG_LINE = (\d+);/m.exec(readFileSync(join(import.meta.dirname, '..', 'src', 'net', 'http.ts'), 'utf8'))?.[1]);
const NEEDED = ' tier= gpu= frameMs= mpix= usedMb= hidden=1 settling=1 chargen=1 cell= holder= actors= census= sfsStallMs= renderer= draws= gpuMs= gpuMaxMs= vd= actorDraws= actorsDrawn= uw= crossN= crossState= luaParts= phases= long= still= gpuWait='.split(' ').filter(Boolean);

for (const gpu of [true, false]) test(`OT3-3534: ${gpu ? 'WebGPU' : 'WebGL2'}: with every field at its longest, what every window is read for is in the part the server keeps`, opts, () => {
  const line = longest(gpu), kept = line.slice(0, KEEPS);
  assert.ok(KEEPS >= 2000, 'the server says how much it keeps');
  assert.ok(line.length > 3000, `the long case is long: ${line.length}`);
  assert.deepEqual(NEEDED.map((k) => ` ${k}`).filter((k) => !kept.includes(k)), [], 'lost');
  assert.match(kept, / census=cells:\d+,\S*,picReadMb:\d+ /, 'the whole census');
  assert.match(kept, / phases=\S+ long=\S+ still=\S+ gpuWait=60 /, 'the whole of what explains a stop');
  // The server's own readers, on the cut line.
  assert.equal(observeClientMemory(kept), 'heap');
  for (const [name, f] of Object.entries({ observeClientDraws, observeClientGpuClass, observeClientActorDraws, observeClientUnderwater })) assert.equal(f(kept), true, name);
  if (!gpu) assert.ok(observeClientFileWaits(kept) >= 1, 'stops: on WebGPU the very longest line has no room for them');
  assert.equal(observeClientRenderHealth(kept)?.[0], gpu ? 'all' : undefined);
  // live-three.py reads the last of a name that stands twice: these stand once.
  for (const k of ['gpu', 'tier', 'frameMs', 'fps', 'actorsDrawn', 'gpuMs', 'mpix', 'renderer', 'hidden']) assert.equal(line.split(` ${k}=`).length, 2, `${k} once`);
});
