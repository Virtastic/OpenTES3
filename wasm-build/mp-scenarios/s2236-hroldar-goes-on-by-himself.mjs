// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2236 (OT3-2673, finding 1463): HROLDAR THE STRANGE GOES ON FROM HIS FIRST HALT BY HIMSELF. One player on Carnius' side in "Stop the Messenger"
// (CO_9a). Hroldar's script orders two escorts, one after the other; the second was never carried out, he stood at the first halt for good, and
// stage 30 (and with it the messenger) never came.
//   1. By the gate of Fort Frostmoth the player talks to him: his greeting writes 20.
//   2. The player walks behind him, keys and all, to the first halt. Nobody talks to him again and no stage is written by a hook.
// VERDICT 1463: he comes to the first halt, leaves it by himself, comes to the second place, and 30 is written there, not before. FAIL says where he stood,
// the journal and the server's lines. NOT JUDGED: the talk never came about, or he was killed on the way (Solstheim has wolves).
// Printed, not judged: whether his own words open at 30 (ForceGreeting), and how often the player had to be put behind him.
// SEAMS (logged): ColonySide 2 and CO_9a 10 (Carnius' word), the way out of the shrine, more health; when the walking player is stuck on the ground they are put
// where he has walked himself.
// Out: harness-out/s2236/walk.json. RETAIL DATA with Bloodmoon + phase tables + managed peer + TEST_HOOKS. server/test/s2236plan.test.ts holds the
// places and the lines to the retail file. About 7 minutes, a guess (one start); the walk ends after WALK_MS at the latest. Unrun at commit time.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BOOT, SCRIPT_CLASSES_RULES, realTables, standingExpr } from './_phase.mjs';
import { STEP, toughen } from './_journey.mjs';
import { keepFull, maxHp } from './_bm2.mjs';
import { converse } from './_contract.mjs';
import { closeAll, stageOf } from './_dialogue.mjs';
import { poseOf, srvLines } from './_dayone.mjs';
import { W, focus } from './_realfight.mjs';
import { goOut } from './_solstheim.mjs';
import { solSkip } from './_solsplay.mjs';
import { globalByHook, inDialogue, reaches, seam, stageByHook } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

export const HROLDAR = 'hroldar the strange_b', QUEST = 'co_9a', GREETS = '114270181938618692';
export const SHRINE = 'Fort Frostmoth, Imperial Cult Shrine', FORT = '-22,17', VIA = 'carnius magius';
export const BESIDE = { x: -174876, y: 143116, z: 960 };
/** Where ColonyHroldar_B sends him: the first halt, and the place of the ambush. */
export const FIRST = { x: -175218.828, y: 144654.516 }, SECOND = { x: -178127.469, y: 146951.734 };
/** He is at a place within this; a walk ends some 130 units short of its goal (s2066), and he is seen about once a second. */
export const NEAR = 250;
export const WALK_MS = 8 * 60_000, STANDS_MS = 90_000;
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's2236');
const d2 = (p, q) => Math.hypot(p.x - q.x, p.y - q.y), at = (p) => (p ? [p.x, p.y, p.z ?? 0].map(Math.round).join(',') : '?');

/** path: [{ s, x, y }] as he was seen; stageS: the second 30 was read, or null; dead: he was seen dead. { ok } | { fail } | { skip }. */
export function judge(path, stageS, dead = false) {
  if (!path.length) return { skip: 'he was not seen on the way' };
  const last = path.at(-1), near = (q, from = 0) => Math.min(...path.slice(from).map((p) => d2(p, q))), units = (n) => `${Math.round(n)} units`;
  const i1 = path.findIndex((p) => d2(p, FIRST) <= NEAR);
  const bad = (() => {
    if (i1 < 0) return `he never came to the first halt: ${units(near(FIRST))} away at the nearest, last seen at ${at(last)}`;
    const after = path.slice(i1), i2 = after.findIndex((p) => d2(p, SECOND) <= NEAR);
    if (Math.max(...after.map((p) => d2(p, FIRST))) < 2 * NEAR && stageS === null) return `he stands at his first halt (${at(last)}) for ${Math.round(last.s - path[i1].s)} s and does not go on: finding 1463`;
    if (i2 < 0) return `he left the first halt and never came to the second place: ${units(near(SECOND, i1))} away at the nearest, last seen at ${at(last)}${stageS === null ? '' : `; 30 was written after ${Math.round(stageS)} s all the same`}`;
    if (stageS === null) return `he is at the second place (${at(last)}) and 30 was never written`;
    return stageS < after[i2].s - 2 ? `30 was written ${Math.round(after[i2].s - stageS)} s before he was at the second place` : null;
  })();
  if (!bad) return { ok: `at the first halt after ${Math.round(path[i1].s)} s, on by himself, 30 written after ${Math.round(stageS)} s at ${at(last)}` };
  return dead && stageS === null ? { skip: `he was killed on the way (${bad})` } : { fail: bad };
}

/** `c` behind the walking `rec` with the key W, close enough that he need not wait (he halts for who is over 450 units off and goes on at 250),
 *  until `done(row, path)`. Where the ground stops the player for some strides, or `rec` is far, they are put where he has walked: counted, logged. */
export async function walkBehind(ctx, c, rec, done, { gap = 170, ms = WALK_MS, standsMs = STANDS_MS } = {}) {
  const t0 = Date.now(), path = [], secs = () => (Date.now() - t0) / 1000;
  let put = 0, stuck = 0, best = Infinity, told = 0, moved = Date.now(), stood = null, dead = false, end = 'time';
  while (Date.now() - t0 < ms) {
    const row = JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[rec] ?? null, me = await poseOf(c);
    if (row) {
      path.push({ s: secs(), x: row.x, y: row.y, z: row.z, me: me && Math.round(d2(me, row)) });
      if (row.dead) { dead = true; end = 'dead'; break; }
      if (!stood || d2(stood, row) > 60) { stood = row; moved = Date.now(); }
    }
    if (await done(row, path)) { end = 'done'; break; }
    if (Date.now() - moved > standsMs) { end = 'stands'; break; }
    const to = row ?? path.at(-1), d = to && me ? d2(to, me) : null;
    if (Date.now() - told > 20_000) { told = Date.now(); ctx.log(`   ${Math.round(secs())} s: ${rec} ${row ? `at ${at(row)}` : 'not in the list'}, the player ${d === null ? '?' : Math.round(d)} units behind`); }
    if (d === null || d <= gap) { stuck = 0; best = Infinity; await ctx.sleep(600); continue; }
    if (d < best - 15) { best = d; stuck = 0; } else stuck++;
    if (d > 900 || stuck >= 6) {
      const spot = [...path].reverse().find((p) => d2(p, to) >= 120) ?? to;
      put++; stuck = 0; best = Infinity;
      await c.cmd(`snapto:${Math.round(spot.x)},${Math.round(spot.y)},${Math.round(spot.z + 10)}`);
      await ctx.sleep(1_000);
      continue;
    }
    await c.cmd(`face:${Math.round(to.x)},${Math.round(to.y)},${Math.round(to.z + 100)}`);
    await c.keyHold(W, Math.min(900, Math.max(250, (d - gap) * 3)));
  }
  if (put) seam(ctx, c, `put behind ${rec} ${put} times on the way, where the walk was stuck or he was far`);
  return { path, dead, put, end, secs: secs() };
}

export default async function run(ctx) {
  if (solSkip(FORT)(ctx)) return;
  mkdirSync(OUT, { recursive: true });
  const v = verdicts(ctx, { 1463: 'Hroldar goes on from his first halt by himself, and CO_9a 30 is written at the second place' });
  await v.play(async () => {
    let c, stop = async () => {}, stageS = null;
    const ready = await (async () => {
      c = await ctx.launchClient('hrol-a', '', { ...BOOT, startCell: SHRINE });
      await c.waitFor('window.omw.state.journalSynced === "true"', STEP, 'the journal is there');
      await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(SHRINE.toLowerCase())}`, 180_000, 'the player is in the shrine');
      await globalByHook(ctx, c, 'colonyside', 2, "Carnius' side");
      await stageByHook(ctx, c, QUEST, 10, 'Carnius sends the player to Hroldar');
      await goOut(ctx, c, VIA, BESIDE, FORT);
      await c.waitFor(standingExpr(HROLDAR), 120_000, `${HROLDAR} stands by the gate`);
      maxHp[c.name] = await toughen(ctx, c, 3);
      await focus(c);
      await converse(ctx, c, HROLDAR, [{ greets: GREETS }]);
      await reaches(c, QUEST, 20, 'his greeting');
      await closeAll(c).catch(() => {});
      return true;
    })().catch((e) => { v.skip(1463, `the walk never began: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`); return false; });
    if (!ready) return;
    let walk;
    try {
      stop = keepFull(ctx, c);
      const t0 = Date.now();
      walk = await walkBehind(ctx, c, HROLDAR, async () => {
        if (Number(await stageOf(c, QUEST)) >= 30) stageS = (Date.now() - t0) / 1000;
        return stageS !== null;
      });
    } finally { await stop(); }
    writeFileSync(join(OUT, 'walk.json'), JSON.stringify({ stageS, ...walk }));
    const r = judge(walk.path, stageS, walk.dead);
    if (r.ok) {
      const spoke = await c.waitFor('String(window.omw.state.uiMode||"") === "Dialogue"', 15_000, 'his words').then(() => true, () => inDialogue(c));
      ctx.log(`   his own words at 30 ${spoke ? 'opened' : 'did NOT open by themselves (printed, not judged)'}; the player was put behind him ${walk.put} times in ${Math.round(walk.secs)} s`);
      v.ok(1463, r.ok);
    } else {
      ctx.log(`   journal ${QUEST} ${await stageOf(c, QUEST)}; he ${at(walk.path.at(-1))}, the player ${at(await poseOf(c))}, cell "${await c.eval('window.omw.state.cell||""')}"; the walk ended: ${walk.end} after ${Math.round(walk.secs)} s`);
      ctx.log(`   where he was: ${walk.path.filter((_, i, a) => i % Math.max(1, Math.floor(a.length / 12)) === 0).map((p) => `${Math.round(p.s)}s ${at(p)}`).join(' | ')}`);
      ctx.log(`the server's lines:\n${srvLines(ctx, /escort|hroldar|co_9a|refused/i, 25) || '  (none)'}`);
      if (r.skip) v.skip(1463, r.skip); else v.fail(1463, r.fail);
    }
    await c.screenshot(join(OUT, 'end.png')).catch(() => {});
    if (c.luaErrors().length) ctx.log(`Lua errors (printed, not judged): ${c.luaErrors().slice(0, 3).join(' | ')}`);
  });
}
