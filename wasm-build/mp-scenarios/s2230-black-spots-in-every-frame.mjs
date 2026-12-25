// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2230 (OT3-1065; found in a picture of smaa, 2026-12-23, 65b8c54f, high, WebGPU): BLACK SPOTS ON PEOPLE, AND THE BLACK BAND THE GOD RAYS MAKE OF ONE.
// One picture of 82 had a band: Seyda Neen, noon, 110 units before Fargoth; it begins at the wrist or hip of the man in the orange collar (Vodunius Nuccius by
// his looks) and runs over the right half, exactly 0,0,0. a50abe833deafaa0b's reading: a spot of a few points whose colour is not a number, smeared by the god
// rays away from the middle of the picture. So the SPOT is searched, in every frame: how often, how long, on whom, and with which switch it goes.
//   One player at that place. A worker reads the game's canvas frame after frame, every point, for S2230_S seconds and searches exactly black ones (from one
//   point up; the clean pictures of the place had none at noon). HUD (lowest 9 %) and a black screen do not count. A place on the picture where spots began more
//   than PLACE times is a dark thing that stands there: it is counted apart. Each new spot is kept: the picture, the one before, a cut-out of 64 points, enlarged.
//   Legs of S2230_LEGS ("&godrays=0|" : without the rays first, then as it is; an empty leg is the page as it is), a boot each, all at the place of the first.
// READ: "SPOTS <leg>: ..." and one line for each: when, how long, how large, who stood there by the page's own places (0.5 s old at most) and their gesture.
//   Nothing seen says only that it is rarer than the run is long.
// It FAILS when it could not look (under 5 frames a second), and with S2230_ZERO=1 (the final build) when a leg has a band or one black spot, on
// a person or not (a50abe833deafaa0b: a single black point would speak against the mend of finding 2335).
// Out: harness-out/s2230/<leg>-<nn>-<before|at|cut>.png, <leg>-client.log (the whole log of the client), index.json.
// RETAIL DATA + managed peer + TEST_HOOKS. SKIPS unless MEASURE_ON=1. A leg takes its looking and about 2.5 min (a guess).
//   MEASURE_ON=1 HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s2230 ... bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { REGIONS, SERVER_RULES, WEATHER, poseOf } from '../look-ab.mjs';
import { forceWeather, pinHour, poseNow, reachPose, settleScene, setupCamera, standBeforeNpc } from './_fixedpose.mjs';
import { measuring } from './_measure.mjs';
import { awaitSky } from './_webgpuab.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url)))), OUT = join(ROOT, 'wasm-build', 'harness-out', 's2230');
const TIER = process.env.S2230_TIER || 'high';
/** The legs of a run, one boot each; '' is the page as it is. Pure. */
export function legsOf(spec = '', seconds = 240) {
  return String(spec).split('|').map((word) => {
    const q = word === 'as-it-is' ? '' : word; // an empty variable never reaches the container, so the page as it is has a word
    if (q && !/^(&\w+=[\w.-]+)+$/.test(q)) throw new Error(`S2230_LEGS: "${q}" is not &name=value`);
    return { name: q ? q.slice(1).replace(/[^\w]+/g, '-') : 'as-it-is', query: q, seconds };
  });
}
export const LEGS = legsOf(process.env.S2230_LEGS ?? '&godrays=0|', Number(process.env.S2230_S || 240));
export const windowSize = '1920,1080';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = LEGS.reduce((n, l) => n + l.seconds + 600, 0) * 1000;
export const serverRules = SERVER_RULES;

/** A band is an area of 300 points and a span of 200 (find-black-bands.py); more than `screen` of the picture black is a loading screen. */
export const RULE = { hud: 0.09, bandPoints: 300, bandSpan: 200, screen: 0.3 };
/** The exactly black areas of a picture, largest first (null: a black screen): [{ n, box: [x0,y0,x1,y1], band }]. `px`: Uint32Array, a point each, alpha in the highest byte.
 *  Runs in the worker: no names from outside. */
export function blackSpots(px, width, height, rule) {
  const end = width * Math.floor(height * (1 - rule.hud)), left = new Set(), out = [];
  for (let p = 0; p < end; p++) if ((px[p] & 0xffffff) === 0) { left.add(p); if (left.size > end * rule.screen) return null; }
  for (const p of left) {
    left.delete(p);
    const stack = [p], box = [width, height, 0, 0];
    let n = 0;
    while (stack.length) {
      const q = stack.pop(), x = q % width, y = (q - x) / width;
      n++; box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const r = q + dy * width + dx;
        if (x + dx >= 0 && x + dx < width && left.delete(r)) stack.push(r);
      }
    }
    out.push({ n, box, band: n >= rule.bandPoints && Math.max(box[2] - box[0], box[3] - box[1]) + 1 >= rule.bandSpan });
  }
  return out.sort((a, b) => b.n - a.n);
}
/** Follows the spots from frame to frame. see(spots, t) returns the ones that BEGIN there; `st` is the result. A spot goes on when one was within NEAR points
 *  of it in the frame before. Runs in the worker as well. */
export function follower() {
  const NEAR = 40, PLACE = 3, places = {}, st = { frames: 0, with: 0, bandFrames: 0, first: 0, last: 0, most: 0, spots: [], begun: 0, standing: {}, blank: 0, error: null };
  let open = [];
  return { st, see(spots, t) {
    st.frames++; st.first = st.first || t; st.last = t;
    if (!spots) { st.blank++; open = []; return []; }
    if (spots.some((s) => s.band)) st.bandFrames++;
    const fresh = [], now = [];
    let counted = false;
    for (const s of spots.slice(0, 40)) {
      const x = (s.box[0] + s.box[2]) >> 1, y = (s.box[1] + s.box[3]) >> 1, key = `${x >> 4},${y >> 4}`;
      const was = open.find((o) => !o.next && ((Math.abs(o.x - x) <= NEAR && Math.abs(o.y - y) <= NEAR) || (o.e.band && s.band)));
      if (was) { was.next = true; was.e.frames++; was.e.until = t; if (s.n > was.e.n) { was.e.n = s.n; was.e.box = s.box; } was.e.band ||= s.band; now.push({ e: was.e, x, y }); if (!was.e.standing) counted = true; continue; }
      places[key] = (places[key] ?? 0) + 1;
      const e = { t, frames: 1, until: t, n: s.n, box: s.box, band: s.band, x, y, standing: places[key] > PLACE && !s.band };
      now.push({ e, x, y });
      if (e.standing) { st.standing[key] = (st.standing[key] ?? 0) + 1; continue; }
      counted = true; st.begun++;
      if (st.spots.length < 200) { e.id = st.spots.length + 1; st.spots.push(e); fresh.push(e); }
    }
    if (counted) st.with++;
    st.most = Math.max(st.most, spots.length);
    open = now;
    return fresh;
  } };
}

/** The worker. VideoFrame.copyTo hands over the points themselves; the last two pictures stay in memory, and a new spot's are kept as PNG (KEEP spots, bands first come too). */
export const WORKER = `const black=${blackSpots.toString()},rule=${JSON.stringify(RULE)},KEEP=16,BANDS=8;const {st,see}=(${follower.toString()})();
const pics=[],buf=[];let stop=false,kept=0,bands=0,k=0,pw=0,ph=0;
const canvas=(b,w,h)=>{const o=new OffscreenCanvas(w,h);o.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(b.slice(0,w*h*4)),w,h),0,0);return o};
const png=async(cv,name)=>{try{pics.push({name,blob:await cv.convertToBlob({type:'image/png'})})}catch(e){st.error='picture: '+e}};
onmessage=async(e)=>{const m=e.data;
  if(m.stop){stop=true;return}
  if(m.ask){postMessage({id:m.id,st:JSON.stringify(st)});return}
  if(m.take){postMessage({id:m.id,pic:pics.shift()||null});return}
  if(!m.frame)return;const f=m.frame;
  try{if(stop){f.close();return}const t=Date.now(),o={format:'RGBA'},w=f.visibleRect.width,h=f.visibleRect.height,z=f.allocationSize(o);k^=1;st.format=f.format;
    if(!buf[k]||buf[k].byteLength!==z)buf[k]=new ArrayBuffer(z);await f.copyTo(buf[k],o);f.close();
    const fresh=see(black(new Uint32Array(buf[k]),w,h,rule),t);
    if(fresh.length){postMessage({hit:fresh.map((s)=>s.id)});const s=fresh.find((x)=>x.band)||fresh[0];
      if(s.band?bands++<BANDS:kept++<KEEP){const n=String(s.id).padStart(2,'0'),cv=canvas(buf[k],w,h),cut=new OffscreenCanvas(512,512),g=cut.getContext('2d');
        g.imageSmoothingEnabled=false;g.drawImage(cv,Math.max(0,s.x-32),Math.max(0,s.y-32),64,64,0,0,512,512);
        await png(cv,n+(s.band?'-band':'')+'-at');await png(cut,n+'-cut');if(pw===w&&ph===h)await png(canvas(buf[k^1],w,h),n+'-before')}}
    pw=w;ph=h;
  }catch(x){st.error=String(x)}finally{postMessage({free:1})}}`;
/** In the page: starts the reading. Behind every frame the engine draws (Module._omw_pump_frame), still in the same task, the canvas is taken as a VideoFrame and handed
 *  to the worker, one at a time: a frame that comes while the worker reads is not looked at (`missed`). Not by captureStream: its frames are NV12, half the colours'
 *  resolution, and a black area of 17,280 points came out as 15,818 (tried 2026-12-23). At a new spot the page's list of the people's places is kept. */
export const START = `(function(){try{var cv=document.getElementById('canvas'),M=window.Module,f=M._omw_pump_frame,busy=false,missed=0,
  w=new Worker(URL.createObjectURL(new Blob([${JSON.stringify(WORKER)}],{type:'text/javascript'}))),n=0,wait={},who={};
  w.onmessage=function(e){if(e.data.free){busy=false;return}if(e.data.hit){var a=(window.omw&&window.omw.state&&window.omw.state.actorProbe)||'{}';e.data.hit.forEach(function(k){who[k]=a});return}var g=wait[e.data.id];delete wait[e.data.id];g&&g(e.data)};
  w.onerror=function(e){window.__s2230err=String(e.message||e)};
  M._omw_pump_frame=function(){var r=f.apply(M,arguments);if(busy)missed++;else try{var v=new VideoFrame(cv,{timestamp:Math.round(performance.now()*1000),alpha:'discard'});busy=true;w.postMessage({frame:v},[v])}catch(x){busy=false;window.__s2230err=String(x)}return r};
  window.__s2230={who:who,missed:function(){return missed},ask:function(m){return new Promise(function(ok,no){m.id=++n;wait[n]=ok;w.postMessage(m);setTimeout(function(){no(new Error('the worker did not answer; '+(window.__s2230err||'')))},20000)})},end:function(){w.postMessage({stop:1});M._omw_pump_frame=f}};
  return 'ok'}catch(e){return String(e)}})()`;
export const ASK = "window.__s2230.ask({ask:1}).then(function(r){return r.st})";
export const TAKE = `window.__s2230.ask({take:1}).then(function(r){return r.pic?new Promise(function(ok){var d=new FileReader();d.onload=function(){ok(r.pic.name+' '+String(d.result).split(',')[1])};d.readAsDataURL(r.pic.blob)}):''})`;

/** Where on the picture people stand: [{ who, x, away, group }] by the page's places, nearest to column `x` first. `at`: the camera ({x, y, yaw}, radians as in the page's pose), fovY degrees. Pure. */
export function peopleAt(probe, at, x, { width = 1920, height = 993, fovY = 60 } = {}) {
  const half = Math.tan((fovY * Math.PI) / 360) * (width / height);
  return Object.entries(probe).map(([who, r]) => {
    const dx = r.x - at.x, dy = r.y - at.y, a = Math.atan2(dx, dy) - at.yaw, away = Math.hypot(dx, dy);
    if (!(Math.cos(a) > 0.2) || !(away > 1)) return null;
    const col = Math.round((width / 2) * (1 + Math.tan(a) / half));
    return { who, x: col, off: Math.abs(col - x), away: Math.round(away) };
  }).filter((r) => r && r.off < 400).sort((p, q) => p.off - q.off);
}
/** One line for a leg. Pure. */
export function spotsSaid(leg, st) {
  const bands = st.spots.filter((e) => e.band).length;
  return `SPOTS ${leg}: ${st.begun} black spots, ${st.with} of ${st.frames} frames in ${Math.round((st.last - st.first) / 1000)} s; ${bands} bands, ${st.bandFrames} frames; places that are always dark: ${Object.keys(st.standing).length}`;
}
/** What the final build must not show: every band, and every spot (one point is enough) but those at a place that turned out to be dark again and again. Pure. */
export const counted = (st) => st.spots.filter((e) => e.band || !st.standing[`${e.x >> 4},${e.y >> 4}`]);
/** Null, or why nothing was looked at. Pure. */
export const blind = (st, seconds) => (st.error ? st.error : st.frames < seconds * 5 ? `only ${st.frames} frames in ${seconds} s`
  : st.blank > st.frames / 20 ? `${st.blank} of ${st.frames} frames were a black screen` : null);

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(OUT, { recursive: true });
  const rows = [], problems = [];
  for (const [i, leg] of LEGS.entries()) {
    let c = null;
    try {
      c = await ctx.launchClient(`band${i}`, `&tier=${TIER}${leg.query}`, { retail: true, joinTimeoutMs: 420_000 });
      await c.dismissTour();
      await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled');
      await c.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, 'the restore hold lapsed').catch(() => {});
      const clock = await pinHour(ctx, c, 12);
      if (clock.problem) ctx.log(`${leg.name}: NOTE: ${clock.problem}`);
      const clear = () => forceWeather(ctx, c, REGIONS.slice(0, 1), WEATHER.clear);
      await clear();
      const sky = await awaitSky(ctx, c, WEATHER.clear, { reforce: clear });
      if (!sky.arrived) ctx.log(`${leg.name}: NOTE: clear weather did not come in ${sky.waitedS} s`);
      await setupCamera(ctx, c);
      const view = poseOf('coast'); // s2009's edge-hair: from Fargoth's back into the town
      await reachPose(ctx, c, view, {});
      await settleScene(ctx, c, { minS: 6 });
      if (i === 0) await standBeforeNpc(ctx, c, { npc: { rec: 'fargoth', distance: 110 }, yaw: view.yaw });
      else await c.cmd(`snapto:${rows[0].at.x},${rows[0].at.y},${rows[0].at.z}`).catch(() => {});
      await ctx.sleep(2000);
      const at = await poseNow(c);
      if (i === 0) rows.push({ at }); // the later legs stand where the first one stood
      const started = await c.eval(START);
      assert.equal(started, 'ok', `the canvas could not be read: ${started}`);
      let st = null, seen = 0;
      const pull = async () => { for (let k = 0; k < 40; k++) { const p = String(await c.evalAsync(TAKE)); if (!p) return; const s = p.indexOf(' '); writeFileSync(join(OUT, `${leg.name}-${p.slice(0, s)}.png`), Buffer.from(p.slice(s + 1), 'base64')); } };
      for (const end = Date.now() + leg.seconds * 1000; Date.now() < end;) {
        await ctx.sleep(2000);
        st = JSON.parse(await c.evalAsync(ASK));
        if (st.error) break;
        if (st.spots.length > seen) { seen = st.spots.length; await pull(); }
      }
      await c.eval('window.__s2230.end()').catch(() => {});
      await ctx.sleep(500);
      st = JSON.parse(await c.evalAsync(ASK));
      await pull();
      const row = { leg: leg.name, query: leg.query, at, fps: Math.round((st.frames / ((st.last - st.first) / 1000)) * 10) / 10, ...st };
      if (i === 0) rows[0] = row; else rows.push(row);
      const missed = Number(await c.eval('window.__s2230.missed()'));
      const why = blind(st, leg.seconds);
      if (why) problems.push(`${leg.name}: NOT LOOKED: ${why}`);
      ctx.log(`${spotsSaid(leg.name, st)}; ${row.fps} frames a second read (${st.format}, ${missed} missed, ${st.blank} black screens), at ${Math.round(at?.x)},${Math.round(at?.y)}, yaw ${Math.round(((at?.cam?.yaw ?? at?.yaw) * 1800) / Math.PI) / 10}`);
      const who = JSON.parse(String(await c.eval('JSON.stringify(window.__s2230.who)')) || '{}'), gestures = c.logMatches(/\[mp\] gesture /);
      row.gestures = gestures;
      for (const e of st.spots) {
        e.people = peopleAt(JSON.parse(who[e.id] || '{}'), { x: at.x, y: at.y, yaw: at.cam?.yaw ?? at.yaw }, e.x).slice(0, 3);
        e.onSomebody = (e.people[0]?.off ?? 999) <= 60;
        if (e.id <= 30 || e.band) ctx.log(`  ${leg.name} ${e.band ? 'BAND' : 'spot'} ${e.id}: ${new Date(e.t).toISOString().slice(11, 23)}, ${e.frames} frames (${e.until - e.t} ms), ${e.n} points, box ${e.box.join(',')}; ${
          e.people.map((p) => `${p.who} (${p.off} points beside, ${p.away} units away)`).join(', ') || 'nobody near'}`);
      }
      if (process.env.S2230_ZERO === '1') for (const e of counted(st)) problems.push(`${leg.name}: ${e.band ? 'a black band' : 'a black spot'}${e.onSomebody ? ` on ${e.people[0].who}` : ''} (${e.n} points, ${e.frames} frames, box ${e.box.join(',')})`);
    } catch (e) {
      problems.push(`${leg.name}: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`);
      if (i === 0) { ctx.log(`${leg.name}: ${problems.at(-1)}`); break; }
    } finally {
      try { if (c) writeFileSync(join(OUT, `${leg.name}-client.log`), `${c.logMatches(/./).join('\n')}\n`); } catch { /* the log is a help, no result */ }
      await c?.close?.();
    }
  }
  writeFileSync(join(OUT, 'index.json'), `${JSON.stringify({ measure: 's2230', tier: TIER, rule: RULE, rows, problems }, null, 1)}\n`);
  for (const p of problems) ctx.log(`PROBLEM ${p}`);
  assert.equal(problems.length, 0, problems.join('; '));
}
