// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1558: THE HOLAMAYAN COVER OPENS AT THE WAITER'S OWN DAWN (OT3-1063 finding 128, OT3-1592).
// HolamayanCover (Morrowind.esm, on ex_holamayan_cover_01, 19,-4) sets its local BeOpen while
// 6 < GameHour < 8 or 18 < GameHour < 20 and turns the cover for 5 s, then sets open 1. Before 128
// it was a world script: the sim peer judged it by the world's hour, so a character who waited to
// dawn on their own clock (OT3-1096) found the monastery shut. Now it is client class (override,
// textHash d5e66f8babc58e76): each engine runs it by its own character's clock.
//   0. The world clock is frozen at the new world's 09:00 ([time] scale = 0): shut for everyone.
//      A and B boot in Holamayan Monastery, are placed outside by the load door (SEAM: Position),
//      and the class table is applied.
//   1. At 09:00 the cover's locals read BeOpen 0, open 0 on both engines.
//   2. A waits 22 h, to 07:00 on A's own clock (rest:, the jump detector's real request). A's
//      clock settles at 07:00, B's stays at 09:00.
//   3. On A's engine the script opens the cover (BeOpen 1, then open 1 once it has turned); on
//      B's it stays shut (BeOpen 0, open 0). On the old code (world class) A's copy never ran:
//      BeOpen 0, open 0 on A too.
//   4. A goes in through the load door (door:enter, SEAM: the walk past the cover is not
//      played) and stands in Holamayan Monastery.
// RETAIL DATA + managed peer + the scanner's tables with [sharing] scriptClasses + TEST_HOOKS
// (mwscript:, rest:, lscript:, door:). Peer rebuild (tables) and engine rebake with 1f18bef90.
// Unrun at commit time (node --check and s1558plan.test.ts only).
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SCRIPT_CLASSES_RULES, scriptClassesEnv, waitClasses } from './_phase.mjs';
import { STEP, hasExpr } from './_journey.mjs';
import { MARK, scriptMove } from './_contract.mjs';
import { seam } from './_mq.mjs';
import { localsOf } from './_mwread.mjs';
import { hourOff } from './s1096-rest-brings-own-night.mjs';

export const managedPeer = true;
export const serverEnv = scriptClassesEnv;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[rules]\nrespawnCellKey = ""\n[time]\nscale = 0\n';
export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;

export const COVER = 'ex_holamayan_cover_01';
export const MONASTERY = 'Holamayan Monastery';
export const CELL = '19,-4';
// The exterior load door into the monastery stands at 159106 -30298 2077 (Morrowind.esm, 19,-4).
export const OUTSIDE = { x: 159106, y: -30298 - 220, z: 2077 + 60 };
const GILVAS = 'gilvas barelo'; // a content ref in the monastery to run the Position line on
const MARKS = [1558, 1559];
const WORLD_HOUR = 9;
const DAWN = 7;

const clockOf = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').gameHour);
const cover = async (c) => {
  const l = await localsOf(c, COVER);
  assert.ok(l.present, `${c.name}: no ${COVER} on this engine (outside ${CELL}?)`);
  return { beopen: Number(l.vars?.beopen ?? NaN), open: Number(l.vars?.open ?? NaN), d: l.d };
};

async function clockSettles(ctx, c, hour, what) {
  let h = NaN;
  for (const until = Date.now() + 30_000; Date.now() < until; await ctx.sleep(1_000)) {
    h = await clockOf(c);
    if (hourOff(h, hour) < 0.5) { ctx.log(`  ${c.name}: clock ${h}`); return; }
  }
  assert.fail(`${what}: ${c.name}'s clock reads ${h}, wants ${hour}:00`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: MONASTERY };
  const a = await ctx.launchClient('cover-a', '', boot);
  const b = await ctx.launchClient('cover-b', '', boot);

  // --- 0. marks, the class table, outside by the door at the world's 09:00.
  for (const [c, mark, i] of [[a, MARKS[0], 0], [b, MARKS[1], 1]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.cmd(`gvar:${MARK}:${mark}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: marker global set`);
    await waitClasses(c);
    seam(ctx, c, 'out of the monastery by its load door (19,-4) by Position: the boat and the walk are not played');
    await scriptMove(ctx, c, GILVAS, `Player->Position ${OUTSIDE.x + 60 * i} ${OUTSIDE.y} ${OUTSIDE.z} 0`, /^19,-4$/, 'placed outside the Holamayan door');
    await clockSettles(ctx, c, WORLD_HOUR, 'the frozen world clock');
  }

  // --- 1. 09:00: shut on both engines.
  await ctx.sleep(3_000);
  for (const c of [a, b]) {
    const s = await cover(c);
    ctx.log(`  ${c.name} at ${WORLD_HOUR}:00: BeOpen ${s.beopen}, open ${s.open}, ${s.d} units away`);
    assert.equal(s.beopen, 0, `${c.name}: the cover wants open at ${WORLD_HOUR}:00`);
    assert.equal(s.open, 0, `${c.name}: the cover is open at ${WORLD_HOUR}:00`);
  }
  ctx.log(`ok 1: at ${WORLD_HOUR}:00 the cover is shut for both`);

  // --- 2. A waits to dawn on A's own clock.
  const by = (DAWN - WORLD_HOUR + 24) % 24;
  seam(ctx, a, `waits ${by} h to ${DAWN}:00 (rest:, the engine's own clock write; the jump detector asks the server)`);
  await a.cmd(`rest:${by}`);
  await ctx.sleep(5_000);
  await clockSettles(ctx, a, DAWN, "A's wait");
  await clockSettles(ctx, b, WORLD_HOUR, "B (who never waited) after A's wait");
  ctx.log(`ok 2: A's clock reads ${DAWN}:00, B's ${WORLD_HOUR}:00`);

  // --- 3. A's cover opens, B's stays shut.
  await ctx.sleep(8_000); // the 5 s turn, and a margin
  let sa = await cover(a);
  for (const until = Date.now() + 20_000; sa.open !== 1 && Date.now() < until; await ctx.sleep(2_000)) sa = await cover(a);
  const sb = await cover(b);
  ctx.log(`  A at ${DAWN}:00: BeOpen ${sa.beopen}, open ${sa.open}; B at ${WORLD_HOUR}:00: BeOpen ${sb.beopen}, open ${sb.open}`);
  assert.equal(sa.beopen, 1, `A waited to ${DAWN}:00 but A's cover script does not want it open (BeOpen ${sa.beopen}): it is judged on another clock (finding 128)`);
  assert.equal(sa.open, 1, `A's cover never finished opening (open ${sa.open})`);
  assert.equal(sb.beopen, 0, `B's cover wants open at B's ${WORLD_HOUR}:00 (A's dawn leaked to B)`);
  assert.equal(sb.open, 0, `B's cover opened at B's ${WORLD_HOUR}:00 (A's dawn leaked to B)`);
  ctx.log(`ok 3: the cover opened at A's dawn on A's engine only`);

  // --- 4. A goes in.
  seam(ctx, a, 'in through the load door (door:enter): the walk past the turned cover is not played');
  await a.cmd('door:enter');
  await a.waitFor(`/^holamayan monastery$/i.test(String(window.omw.state.cell||""))`, 60_000, `A: door:enter did not bring A into ${MONASTERY}`);
  ctx.log(`ok 4: A stands in ${MONASTERY}`);

  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: the Holamayan cover opened at A's own dawn for A only; B's stayed shut; A went in");
}
