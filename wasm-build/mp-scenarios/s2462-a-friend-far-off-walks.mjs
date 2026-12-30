// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2462: A FRIEND FAR OFF WALKS (OT3-3660). Two of a party stand 10,500 to 11,000 units apart with nothing between them. A walks, runs and jumps along a lane there and back; B stands, looks and films.
//   366001  GRAZELANDS: from a hill, level ground, over a cell border.         First with [limits] lodPartyMid = false (the control: B must see A stand and hop), then as it ships.
//   366002  AZURA'S COAST: across the sea, down a slope, over a cell border.   As it ships.
//   WANTED: on B's page A's body never moves more than STEP units at once and is never more than STEP from where A is, and is always there (at the cell border the page takes bodies away). RED before the mend: it stands until A is 2,048 units on, then is put there.
// ON THE CHRISTMAS IMAGES (S2462_ONLY=366001,366002, for its tree has not the mend): no switch to turn, so the one pass is what players have, and red. This folder has to come from January: _parts.mjs is newer.
// THE PLACES come from the land heights and every mesh of the game files (rays from B's eyes to A's feet, middle and head each 100 units of the lane; no creature within 2,200 units of B or 2,500 of A):
// server/test/s2462plan.test.ts looks again. Both are nearer than 12,288 units: medium draws them too (S2462_TIER=mid). Low does not, and nobody is walked there.
// NOT JUDGED: A did not get along the lane, B's page draws less far, the page itself stood still. WHAT IT LOOKS LIKE is for the eye: harness-out/s2462/<part>.html, the middle of B's picture once a second (A is
// about 11 points high), and the whole picture. NOT PLAYED: thirteen near ones who take the places (wasm-build/lua-tests/otherplayers.lua has it), a named friend outside the party, who still hops.
// SEAMS: snapto:, face:, walk:, jump. RETAIL DATA + managed peer + TEST_HOOKS. About 18 minutes, a guess. Unrun at commit time.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { film, filmSheet, frameName } from '../film.mjs';
import { SERVER_RULES, WEATHER } from '../look-ab.mjs';
import { poseOf, snapTo } from './_dayone.mjs';
import { forceWeather, pinHour, pinViewDistance, settleScene, setupCamera } from './_fixedpose.mjs';
import { Unjudged, inTree, runParts, strong } from './_parts.mjs';
import { BOOT, ROOT, SEYDA, partyUp } from './_phase.mjs';
import { control, known, rulesOff, turn } from './_switch.mjs';
import { awaitSky } from './_webgpuab.mjs';

export const SWITCH = [['limits', 'lodPartyMid', 'false', 'true']];
export const managedPeer = true;
export const windowSize = '1920,1080';
export const serverRules = `${SERVER_RULES}\n${rulesOff(SWITCH)}`;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  366001: 'a party member 10,500 units off on open land is seen walking and running, not hopping',
  366002: 'the same across the sea and down a slope',
};
const MEND = ['openmw/files/data/scripts/mp/global.lua', 'function kit.walkR2('];
export const NEEDS = { 366001: MEND, 366002: MEND };
export const { ORDER, EXTRA } = inTree([366001, 366002], NEEDS);
export const LIMIT_MS = { 366001: 24 * 60_000, 366002: 13 * 60_000 };
export const timeoutMs = 40 * 60_000;
export const LOOKS = { 366001: [[], [], /player\.(join|leave|death)|party/], 366002: [[], [], /player\.(join|leave|death)|party/] };

/** eye: where B stands; from, to: the ends of A's lane; z: the ground there. */
export const PLACES = {
  366001: { region: 'Grazelands Region', eye: { x: 66_456, y: 68_400, z: 3_683 }, from: { x: 76_389, y: 64_439, z: 1_254 }, to: { x: 76_979, y: 66_496, z: 1_316 } },
  366002: { region: "Azura's Coast Region", eye: { x: 140_944, y: -11_096, z: 2_353 }, from: { x: 136_745, y: -954, z: 1_385 }, to: { x: 139_643, y: -178, z: 857 } },
};
export const FAR = 8_192, DRAWN = 12_250; // the mid radius; what B's page has to draw (a body fades over the last tenth of it: 11,025, and no lane goes beyond 11,000)
export const STEP = 600, HOP = 1_500; // units: more is no walking (a run is about 130 in the half second between two readings); what the control must show
export const LEAST = 3_500, STALL_MS = 1_500;
export const GONE_MS = 1_000, LOST_MS = 1_500; // no body: at once, and in all (the page writes its bodies down twice a second)
const TIER = process.env.S2462_TIER === 'mid' ? 'mid' : 'high', OUT = join(ROOT, 'wasm-build', 'harness-out', 's2462'), T = '__s2462';
const flat = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

/** Runs in the page: every 100 ms where the body `id` is drawn (none: where the player is), as [ms, x, y, z]; [ms, null] when there is none. */
export function sample(mark, id) {
  const s = window[mark] = [];
  setInterval(() => {
    const st = window.omw.state, p = id ? JSON.parse(st.puppets || '{}')[id] : JSON.parse(st.pose || 'null');
    s.push(p ? [Date.now(), p.x, p.y, p.z] : [Date.now(), null]);
  }, 100);
}
/** What was seen of a way: `went`, `seen`: its length for A and on B's page; `hop`: the longest step there; `behind`: the farthest the body was from A; `own`: A's own longest step; `gone`, `lost`: how long there
 *  was no body, at the longest and in all, ms, without the page's own pauses; `stall`: the longest of those. */
export function told(ownRows, rows) {
  const there = (l) => l.filter((r) => r[1] !== null), own = there(ownRows), seen = there(rows);
  const at = (r) => ({ x: r[1], y: r[2] }), steps = (l) => l.slice(1).map((r, i) => flat(at(l[i]), at(r))), sum = (l) => l.reduce((a, b) => a + b, 0), most = (l) => l.reduce((a, b) => Math.max(a, b), 0);
  let i = 0, behind = 0;
  for (const r of seen) {
    while (i + 1 < own.length && own[i + 1][0] <= r[0]) i++;
    if (own.length) behind = Math.max(behind, flat(at(own[i]), at(r)));
  }
  let now = 0, gone = 0, lost = 0;
  rows.forEach((r, n) => {
    if (r[1] !== null) { now = 0; return; }
    const ms = n + 1 < rows.length ? Math.min(rows[n + 1][0] - r[0], 200) : 0;
    now += ms; lost += ms; gone = Math.max(gone, now);
  });
  const a = steps(own), b = steps(seen);
  return { went: sum(a), seen: sum(b), hop: most(b), behind, own: most(a), gone, lost, stall: most(rows.slice(1).map((r, n) => r[0] - rows[n][0])) };
}
/** Why the pass says nothing, or null. */
export function unfit({ went, own }) {
  if (own > STEP) return `A was moved ${Math.round(own)} units at once themselves`;
  return went < LEAST ? `A went ${Math.round(went)} units, not ${LEAST}` : null;
}
/** B's page ran on and had no body of A, or null. */
export function away({ gone, lost }) {
  return gone > GONE_MS || lost > LOST_MS ? `A's body was gone for ${gone} ms at once and ${lost} ms in all` : null;
}
/** What is wrong with what B saw, or null. */
export function wrong(r) {
  const { went, seen, hop, behind } = r, none = away(r);
  if (none) return none;
  if (hop > STEP) return `A's body hopped ${Math.round(hop)} units at once and was up to ${Math.round(behind)} from where A was`;
  if (behind > STEP) return `A's body was up to ${Math.round(behind)} units from where A was`;
  return seen < went * 0.7 ? `A went ${Math.round(went)} units and their body ${Math.round(seen)}` : null;
}

/** A goes straight to `to`: walking for the first `walk` units, then running, with a jump at each of `jumps` units. */
async function go(ctx, a, to, { walk = 0, jumps = [] }) {
  const from = await poseOf(a), all = flat(from, to), left = [...jumps];
  await a.cmd(`face:${to.x.toFixed(1)},${to.y.toFixed(1)},${(from.z + 100).toFixed(1)}`);
  await ctx.sleep(800);
  await a.cmd(`walk:0,1,90000${walk ? '' : ':run'}`);
  let runs = !walk, best = 0, when = Date.now();
  for (const end = when + 60_000; ;) {
    await ctx.sleep(150);
    const d = flat(from, await poseOf(a));
    if (!runs && d >= walk) { runs = true; await a.cmd('walk:0,1,90000:run'); }
    if (left.length && d >= left[0]) { left.shift(); await a.cmd('jump'); }
    if (d > best + 20) { best = d; when = Date.now(); }
    if (d >= all - 120) break;
    if (Date.now() - when > 6_000 || Date.now() > end) { await a.cmd('walk:0,0,1'); throw new Unjudged(`A stopped after ${Math.round(d)} of ${Math.round(all)} units`); }
  }
  await a.cmd('walk:0,0,1');
}

const films = {};
/** One pass at the place of part `n` with two new players; what B's page showed. */
async function pass(ctx, P, n, tag, what) {
  const L = PLACES[n], names = [`${tag}-a`, `${tag}-b`];
  const { a, b, id } = await P.setup(`${what}: two of a party, far apart`, async () => {
    const [a, b] = await Promise.all(names.map((name, i) => ctx.launchClient(name, `&tier=${i ? TIER : 'low'}`, BOOT).then((c) => { P.on(c); return c; })));
    for (const c of [a, b]) {
      await c.dismissTour().catch(() => {});
      await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 180_000, `${c.name} sees Seyda Neen`);
    }
    await partyUp(ctx, b, [[a, names[0]]]);
    await strong(ctx, P, [a, b], 2); // cliff racers come from far
    const clock = await pinHour(ctx, b, 12);
    if (clock.problem) throw new Unjudged(clock.problem);
    await forceWeather(ctx, b, [L.region], WEATHER.clear);
    await setupCamera(ctx, b);
    const pin = await pinViewDistance(ctx, b, { to: 'max' });
    if (!pin.ok || !(Number(pin.pinned.vd) >= DRAWN)) throw new Unjudged(pin.problem ?? `B's page draws ${pin.pinned.vd} units far, not ${DRAWN}`);
    await Promise.all([snapTo(ctx, b, L.eye, { within: 80, what: 'the look-out', timeoutMs: 120_000 }), snapTo(ctx, a, L.from, { within: 80, what: 'the far lane', timeoutMs: 120_000 })]);
    const id = String(await a.eval('window.omw.state.playerId'));
    await b.waitFor(`(function(){var p=JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(id)}];return !!p&&!p.dead&&Math.hypot(p.x-(${L.from.x}),p.y-(${L.from.y}))<300;})()`, 120_000, 'B has a body of A at the start of the lane');
    const mid = { x: (L.from.x + L.to.x) / 2, y: (L.from.y + L.to.y) / 2, z: (L.from.z + L.to.z) / 2 };
    await b.cmd(`face:${mid.x},${mid.y},${mid.z + 400}`); // the crosshair is over the lane, not on A
    const sky = await awaitSky(ctx, b, WEATHER.clear);
    if (!sky.arrived) ctx.log(`   clear weather did not come in ${sky.waitedS} s: the film may show nothing`);
    await settleScene(ctx, b, { minS: 20, quietS: 4, capS: 60 });
    const off = flat(await poseOf(a), await poseOf(b));
    if (!(off > FAR + 500 && off < DRAWN)) throw new Unjudged(`A is ${Math.round(off)} units from B`);
    ctx.log(`   ${what}: A is ${Math.round(off)} units from B, who has ${TIER} and draws ${pin.pinned.vd}`);
    return { a, b, id };
  });
  await a.eval(`(${sample})(${JSON.stringify(T)}, ""); 1`);
  await b.eval(`(${sample})(${JSON.stringify(T)}, ${JSON.stringify(id)}); 1`);
  mkdirSync(OUT, { recursive: true });
  const reel = await film(b, OUT, { name: `${n}-${tag}-whole`, what: `${what}, the whole picture`, look: 'A small figure goes across the middle and comes back.', everyMs: 1_000, maxWidth: 1920, maxHeight: 1080 });
  const t0 = Date.now(), near = { name: `${n}-${tag}-middle`, what: `${what}, the middle of the picture, once a second`, look: 'WANTED: a little further on in each, the legs moving, one jump each way. BAD: it stands and is somewhere else at once; it slides, hangs in the air or sinks.', frames: [] };
  let over = false;
  const shots = (async () => {
    const box = JSON.parse(await b.eval('JSON.stringify([window.innerWidth,window.innerHeight])'));
    const clip = { x: Math.round(box[0] / 2 - 240), y: Math.round(box[1] / 2 - 100), width: 480, height: 270, scale: 1 };
    while (!over) {
      const ms = Date.now() - t0, shot = await b.cdp('Page.captureScreenshot', { format: 'png', clip }).catch(() => null);
      if (shot?.data) { const file = frameName(near.name, ms).replace('.jpg', '.png'); writeFileSync(join(OUT, file), Buffer.from(shot.data, 'base64')); near.frames.push({ file, ms }); }
      await ctx.sleep(Math.max(50, 1_000 - (Date.now() - t0 - ms)));
    }
  })();
  let r;
  try {
    await P.setup(`${what}: A goes there and back`, async () => {
      await go(ctx, a, L.to, { walk: 500, jumps: [300, 1_500] });
      await ctx.sleep(4_000);
      await go(ctx, a, L.from, { jumps: [1_200] });
      await ctx.sleep(4_000);
    });
  } finally {
    over = true;
    await shots.catch(() => {});
    (films[n] ??= []).push(near, await reel.stop());
    writeFileSync(join(OUT, `${n}.html`), filmSheet(`s2462 ${n}, ${TIER}: ${CLAIMS[n]}`, films[n]).replace('minmax(300px', 'minmax(600px'));
  }
  const read = async (c) => JSON.parse(await c.eval(`JSON.stringify(window.${T})`));
  r = told(await read(a), await read(b));
  ctx.log(`   ${what}: A went ${Math.round(r.went)}, their body ${Math.round(r.seen)}; its longest step ${Math.round(r.hop)}, ${Math.round(r.behind)} from A at the most, gone for ${r.gone} ms at once and ${r.lost} in all; the page's longest pause ${r.stall} ms; tiers ${await b.eval('window.omw.state.puppetTiers||""')}`);
  const no = unfit(r);
  if (no) throw new Unjudged(no);
  for (const c of [a, b]) { P.off(c); await c.close().catch(() => {}); }
  return r;
}
/** The pass as it ships, judged. */
async function judged(ctx, P, n) {
  if (SWITCH.some(known)) await P.setup('the server as it ships', () => turn(ctx, SWITCH, true));
  const r = await pass(ctx, P, n, `far${n % 10}`, 'as it ships'), bad = wrong(r);
  if (!bad) return;
  if (r.stall > STALL_MS && r.hop < HOP && !away(r)) throw new Unjudged(`B's page stood still for ${r.stall} ms, and ${bad}`);
  P.fault(bad);
}

export const PARTS = {
  async 366001(ctx, P) {
    if (SWITCH.some(known)) {
      await P.setup('the switch off', () => turn(ctx, SWITCH, false));
      await control(P, 'A stands and hops', async () => { const r = await pass(ctx, P, 366001, 'off1', 'without it'); return r.hop >= HOP || (wrong(r) ?? `the longest step was ${Math.round(r.hop)}`); });
    } else ctx.log('   this server has no lodPartyMid: what follows is what players have');
    await judged(ctx, P, 366001);
  },
  async 366002(ctx, P) { await judged(ctx, P, 366002); },
};

export default (ctx) => runParts(ctx, SEYDA, { id: 's2462', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2462_ONLY);
