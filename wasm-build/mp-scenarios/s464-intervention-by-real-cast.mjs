// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s464: DIVINE INTERVENTION AND ALMSIVI INTERVENTION, CAST FOR REAL. Ticket OT3-439 ("Mark/Recall
// and Divine Intervention by real cast", journey #22). s452 casts Mark and Recall; s122 only snaps.
// The two Interventions are the other teleport every new character carries: the engine moves the
// caster to the nearest EXTERIOR DivineMarker (Imperial cult) or TempleMarker (Tribunal temple)
// from the caster's last exterior position (MWWorld::World::getClosestMarker; nearest by its cell-grid
// square, not in units: see nearest()), across cells and
// regions in one step. The server sees a jump of 20 000+ units with no door behind it; it must
// take it as the spell's (like a Recall), and the peer's avatar must follow, not drag it back.
// The markers, read from the ESMs for this file (exterior refs only; the Tribunal pair in
// Mournhold's interiors are never the closest from Vvardenfell):
//   DivineMarker: Pelagiad 0,-7; Ebonheart 1,-13; Moonmoth -1,-3; Buckmoth -2,5; Gnisis -10,11;
//     Wolverine Hall 18,3; Fort Frostmoth -22,17 (Bloodmoon).
//   TempleMarker: Vivec 4,-13; Balmora -3,-2; Molag Mar 13,-8; Ald-ruhn -2,6; Gnisis -11,11.
// The expected landing is computed from A's pose at the cast, so the scenario does not depend on
// exactly where in Seyda Neen a ?start= character stands.
//
// What it proves:
//   1. A in Seyda Neen (-2,-9) casts Divine Intervention with the real use key in the spell stance
//      (prepareCast: learned, selected, Mysticism 100, a funded pool): A lands within 600 u of the
//      nearest DivineMarker, in its cell, and is still there 15 s later; magicka was spent.
//   2. From there A casts Almsivi Intervention the same way: A lands beside the nearest
//      TempleMarker to the Divine one, in its cell, and stays.
//   3. B, who stood beside A in Seyda Neen, was not moved by the first cast.
//   5. (Finding 2508, OT3-2696) B then waits 200 u from where Almsivi will bring A. B's page is told that A came by an Intervention (`light` in the PlayerCellChange), so that A's copy
//      stands in the flash A sees round themselves, and it throws no Lua error over it. What it looks like is in harness-out/s464/: three pictures in the first second and a half. OLD BUILD: A
//      is simply there. The mend is on ot3-jan-items: until it is in this tree the run says so with a SKIP line (_parts.mjs leftOut) and is not counted as passed.
//   4. The peer-reported bars still flow after each jump, the server logged no refusal,
//      rubber-band, kick or implausible line for A, and A's stored position is the last landing.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - the Intervention effect needs no server permission beyond what Recall has (s452 PASS);
//   - the cast takes within six presses (refilled before each, s452's OT3-627 rule);
//   - the engine's landing is the marker's own position (DivineMarker / TempleMarker refs are
//     placed on open ground by the game's designers).
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inTree, leftOut } from './_parts.mjs';
import { prepareCast } from './_spell.mjs';
import { BOOT, RETAIL, SEYDA } from './_phase.mjs';
import { STEP, cellOf, dist, docByGlobal, poseOf, srvMatching } from './_journey.mjs';
import { MARK } from './_contract.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const NEEDS = { 2508: ['server/src/net/connection.ts', "body.get('light') === true"] };
export const { EXTRA } = inTree([2508], NEEDS);
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's464');
const CELL = 8192;
const DIVINE = [
  { at: 'Pelagiad', x: 5738, y: -56059, z: 1795 }, { at: 'Ebonheart', x: 8703, y: -100602, z: 1384 },
  { at: 'Moonmoth Legion Fort', x: -5075, y: -18578, z: 1073 }, { at: 'Buckmoth Legion Fort', x: -13360, y: 43071, z: 2615 },
  { at: 'Gnisis', x: -80347, y: 90558, z: 1159 }, { at: 'Wolverine Hall', x: 148882, y: 28454, z: 1495 },
  { at: 'Fort Frostmoth', x: -174584, y: 143875, z: 1174 },
];
const TEMPLE = [
  { at: 'Vivec, Temple', x: 32879, y: -99093, z: 1168 }, { at: 'Balmora', x: -22131, y: -8583, z: 890 },
  { at: 'Molag Mar', x: 110666, y: -61665, z: 2178 }, { at: 'Ald-ruhn', x: -8583, y: 55241, z: 2882 },
  { at: 'Gnisis', x: -86657, y: 93694, z: 1130 },
];
const gridOf = (p) => `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)}`;
const inGrid = (key, grid) => new RegExp(`(^|:)${grid}$`).test(String(key ?? '').toLowerCase()); // the stored cellKey, prefixed or not
// The engine's pick (worldimp.cpp getClosestMarkerFromExteriorPosition), NOT the straight-line
// nearest: the markers on the smallest square of cells around the caster's cell win, and a tie on
// that square goes to the earliest on the SW -> SE -> NE -> NW -> SW walk of its edge. From Pelagiad
// (0,-7) that is Balmora (-3,-2, 5 cells out), not Vivec (4,-13, 6 out) although Vivec is nearer
// in units (the sweep of c2ab0bde, 2026-11-27).
const cellIdx = (p) => ({ x: Math.floor(p.x / CELL), y: Math.floor(p.y / CELL) });
function nearest(list, p) {
  const at = cellIdx(p);
  let min = Infinity, valid = [];
  for (const m of list) {
    const c = cellIdx(m), dx = c.x - at.x, dy = c.y - at.y;
    const grid = Math.max(Math.abs(dx), Math.abs(dy)) * 2;
    if (grid === 0) return m;
    if (grid < min) { min = grid; valid = []; }
    if (grid === min) valid.push({ m, col: grid / 2 + dx, row: grid / 2 + dy });
  }
  let best = null, bestD = Infinity;
  for (const v of valid) {
    const d = v.row === 0 ? v.col : v.col === min ? min + v.row : v.row === min ? min * 3 - v.col : min * 4 - v.row;
    if (d < bestD) { best = v.m; bestD = d; }
  }
  return best;
}
const NOISE = /refus|rubber|kick|implausible|anomal/i;

async function refill(ctx, c) {
  const pool = c.mpPool || 100;
  await c.cmd('setmp:' + pool);
  await c.waitFor(`Number(String(window.omw.state.selfMagicka||"").split("/")[0]) >= ${pool - 1}`, 30_000, 'the magicka top-up reached the peer')
    .catch(async () => ctx.log(`refill: the peer still reports ${await c.eval('window.omw.state.selfMagicka')} (pool ${pool}); pressing anyway`));
}
/** Press the use key (refilled first, s452) until A has left `fromCell`; returns the landing. */
async function castAway(ctx, c, fromCell, what) {
  for (let i = 0; i < 6; i++) {
    await refill(ctx, c);
    await c.cmd('press:500');
    await ctx.sleep(3_000);
    if ((await cellOf(c)) !== fromCell) return poseOf(c);
  }
  throw new Error(`${c.name}: ${what} did not move ${c.name} out of ${fromCell} after 6 presses (magicka ${await c.eval('window.omw.state.selfMagicka')})`);
}
/** The landing is the marker's, in its cell, and it sticks for 15 s with the bars flowing. */
async function landedAt(ctx, c, marker, what) {
  const want = gridOf(marker);
  await c.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(want)}`, 40_000, `${c.name}: ${what} landed in ${want} (${marker.at})`)
    .catch(async (e) => { throw new Error(`${e.message}: now in "${await cellOf(c)}" at ${JSON.stringify(await poseOf(c))}`); });
  const p = await poseOf(c);
  assert.ok(Math.hypot(p.x - marker.x, p.y - marker.y) < 600, `${c.name}: ${what} landed ${Math.round(Math.hypot(p.x - marker.x, p.y - marker.y))} u from the ${marker.at} marker (${JSON.stringify(p)})`);
  const seen = new Set();
  for (const until = Date.now() + 15_000; Date.now() < until;) { seen.add(await cellOf(c)); await ctx.sleep(250); }
  assert.deepEqual([...seen], [want], `${c.name}: ${what} was undone: cells seen ${[...seen].join(', ')}`);
  await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 20_000, `the bars still flow after ${what}`);
  ctx.log(`ok: ${what} put ${c.name} ${Math.round(Math.hypot(p.x - marker.x, p.y - marker.y))} u from the ${marker.at} marker (${want}) and it stuck`);
  return p;
}

/** Runs in B's page: keeps every PlayerCellChange that comes in from now on, as [ms, does it name a light]. Event frames: u16 type, u32 seq, u8 length, name. */
export function hearArrivals(w) {
  const s = w.__omwSock, name = 'PlayerCellChange', L = w.__s464 = [];
  if (!s) return 'the page keeps no socket';
  s.addEventListener('message', (e) => {
    if (!(e.data instanceof ArrayBuffer)) return;
    const u = new Uint8Array(e.data);
    if (u[6] !== name.length || ![...name].every((ch, i) => u[7 + i] === ch.charCodeAt(0))) return;
    let text = '';
    for (let i = 7 + name.length; i < u.length; i++) text += String.fromCharCode(u[i]);
    L.push([Math.round(w.performance.now()), text.includes('light')]);
  });
  return 'ok';
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('iv-a', '', BOOT);
  const b = await ctx.launchClient('iv-b', '', BOOT);
  for (const c of [a, b]) {
    await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, `${c.name}: the peer reports the bars (driving)`);
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', STEP * 4, `${c.name}: settled`);
    assert.equal(await cellOf(c), SEYDA, `${c.name} did not start in ${SEYDA} (cell "${await cellOf(c)}")`);
  }
  await a.cmd(`gvar:${MARK}:464`); // tells A's stored record apart (s445)
  const bHome = await poseOf(b);
  const noise0 = srvMatching(ctx, NOISE).length;

  // --- 1. Divine Intervention from Seyda Neen.
  await prepareCast(a, ctx, 'divine intervention', 'mysticism');
  const from1 = await poseOf(a);
  const divine = nearest(DIVINE, from1);
  ctx.log(`A casts Divine Intervention at ${Math.round(from1.x)},${Math.round(from1.y)}: the nearest DivineMarker is ${divine.at} (${gridOf(divine)}, ${Math.round(dist(divine, from1))} u)`);
  await castAway(ctx, a, SEYDA, 'Divine Intervention');
  const p1 = await landedAt(ctx, a, divine, 'Divine Intervention');

  // --- 3. B was not moved.
  assert.equal(await cellOf(b), SEYDA, `B was moved by A's cast (cell "${await cellOf(b)}")`);
  assert.ok(dist(await poseOf(b), bHome) < 600, "B was moved by A's cast");

  // --- 2. Almsivi Intervention from the Divine marker, where (5) B waits for A.
  await a.cmd('learnspell:almsivi intervention'); // selects it (s452's Recall)
  await a.cmd('stance:spell');
  await a.waitFor('window.omw.state.stance === "spell"', 10_000, 'the spell stance is up');
  const temple = nearest(TEMPLE, p1);
  ctx.log(`A casts Almsivi Intervention at ${Math.round(p1.x)},${Math.round(p1.y)}: the nearest TempleMarker is ${temple.at} (${gridOf(temple)}, ${Math.round(dist(temple, p1))} u)`);
  await b.cmd(`snapto:${temple.x + 200},${temple.y},${temple.z + 20}`);
  await b.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(gridOf(temple))}`, 120_000, `B waits in ${gridOf(temple)}`);
  await ctx.sleep(8_000);
  await b.cmd(`face:${temple.x},${temple.y},${temple.z + 60}`);
  mkdirSync(OUT, { recursive: true });
  assert.equal(await b.eval(`(${hearArrivals})(window)`), 'ok');
  const eyes = (async () => { // the pictures begin with the word of it
    for (const until = Date.now() + 90_000; Date.now() < until; await ctx.sleep(100)) if (Number(await b.eval('window.__s464.length')) > 0) break;
    for (let i = 0; i < 3; i++) { await b.screenshot(join(OUT, `arrival-${i}.png`)).catch(() => {}); await ctx.sleep(300); }
  })();
  await castAway(ctx, a, gridOf(divine), 'Almsivi Intervention');
  const p2 = await landedAt(ctx, a, temple, 'Almsivi Intervention');

  // --- 5. B saw A come out of the light.
  await eyes;
  const heard = JSON.parse(await b.eval('JSON.stringify(window.__s464)'));
  ctx.log(`B heard of ${heard.length} arrival(s), with the light: ${heard.filter((h) => h[1]).length}`);
  assert.ok(heard.length > 0, 'B never heard of A at the temple');
  if (!EXTRA.length) assert.ok(heard.some((h) => h[1]), "B's page was not told that A came by an Intervention: A is simply there");

  // --- 4. the server: quiet, and A's stored position is the last landing.
  const noise = srvMatching(ctx, NOISE).slice(noise0).filter((e) => !e.name || e.name === a.name || e.player === a.name);
  assert.deepEqual(noise.map((e) => e.event), [], `the server objected to an Intervention: ${JSON.stringify(noise).slice(0, 600)}`);
  let pos = null;
  for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(3_000)) {
    pos = (await docByGlobal(ctx, MARK, 464))?.position ?? null;
    if (pos && inGrid(pos.cellKey, gridOf(temple)) && Math.hypot(pos.x - p2.x, pos.y - p2.y) < 1000) break;
  }
  assert.ok(pos && inGrid(pos.cellKey, gridOf(temple)) && Math.hypot(pos.x - p2.x, pos.y - p2.y) < 1000, `A's stored position is ${JSON.stringify(pos)}, not the Almsivi landing ${JSON.stringify(p2)} in ${gridOf(temple)}`);
  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, `${c.name}: Lua errors:\n` + c.luaErrors().join('\n'));
  ctx.log(`PASS: Divine Intervention (${divine.at}) and Almsivi Intervention (${temple.at}), cast with the real use key, moved A across cells to the nearest marker, it stuck, B stayed, and the server kept the landing`);
  leftOut(ctx, EXTRA, NEEDS);
}
