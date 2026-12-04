// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1578: A STALE PEER-WRITTEN CLIENT-CLASS LOCAL IN A SHARED CELL RECORD IS NOT REPLAYED.
// Ticket OT3-1668 (finding 185, docs/sp-with-friends/185-stale-shared-client-locals.md).
// Live 2026-11-16..28 the sim peer's dummy run of client-class scripts filed their locals in shared
// cell records (the OT3-792 run showed hircine2Script `speech 11 / messageOn 1` in the Huntsman's
// Hall). A character with no own value got them at every cell entry, so its engine started
// hircine2Script mid-state and polled a MessageBox that never opened: no Journal 85.
//
// What it proves, with [sharing] scriptClasses = true (the live switch of pass 131):
//   0. SEED (the DB seam: world/world.db `cells`, as s1290 reads it): before anyone enters the hall,
//      bm_hircine2's shared memberVars are set to the dummy's { speech: 11, messageon: 1 }. The
//      cell is not loaded yet (cellstore get() reads the row lazily), so the server takes the seed.
//   1. A fresh character A enters the hall: its engine's hircine2Script does NOT read speech 11
//      (lscript:, as s726's hircineScript).
//   2. Karstaag down (A's blows, as s726), BM_WildHunt 82 (SEAM), A walks up: Hircine's three-button
//      box comes and the journal reads 85 -- the vanilla beat runs from the script's own start.
//   3. The seeded row is still in world.db: the fix is a send-time filter, nothing is rewritten.
// THE HOOKS: setenabled-free (Karstaag by hitUntil, s726), quest: (SEAM), snapto:, lscript:, bot:msgbox.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the hall's cell key in world.db is the lowercased name
// (an existing row is matched case-insensitively); the seed's refKey is refsOf()'s wire key.
// SKIPS without Bloodmoon.esm or phase tables. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { BOOT, deadOrGoneExpr, hitUntil, standingExpr } from './_phase.mjs';
import { LONG, toughen } from './_journey.mjs';
import { stageOf } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { boxOf, noLuaErrors, refsOf, seamStage, skipWithoutBloodmoon, stageIs, tablesEnv, waitBox } from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = `[sharing]
scriptClasses = true
`;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;
const HALL = "Solstheim, Mortrag Glacier: Huntsman's Hall";
const HIRCINE = 'bm_hircine2', GIANT = 'bm_frost_giant', HUNT = 'bm_wildhunt';
const HIRCINE_AT = { x: 330, y: 5616, z: -960 };
export const STALE = { speech: 11, messageon: 1 };

const worldDb = (ctx, readOnly) => new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly });

/** Files the dummy's locals for `refKey` in the hall's shared record (the 11-16..28 residue). */
export function seedStale(ctx, refKey) {
  const db = worldDb(ctx, false);
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const row = db.prepare('SELECT cellKey, doc FROM cells WHERE lower(cellKey) = ?').get(HALL.toLowerCase());
    const key = row?.cellKey ?? HALL.toLowerCase();
    const doc = row ? JSON.parse(row.doc) : { placed: {}, deleted: [], moved: {}, locks: {}, doors: {}, containers: {} };
    doc.memberVars = { ...(doc.memberVars ?? {}), [refKey]: { ...STALE } };
    db.prepare('INSERT OR REPLACE INTO cells (cellKey, doc) VALUES (?, ?)').run(key, JSON.stringify(doc));
  } finally { db.close(); }
}
const storedVars = (ctx, refKey) => {
  const db = worldDb(ctx, true);
  try {
    const row = db.prepare('SELECT doc FROM cells WHERE lower(cellKey) = ?').get(HALL.toLowerCase());
    return row ? JSON.parse(row.doc)?.memberVars?.[refKey] : undefined;
  } finally { db.close(); }
};
/** hircine2Script's locals on this engine (lscript:, s726). */
async function hircineVars(ctx, c) {
  const n = `h${Date.now() % 1e9}`;
  await c.cmd(`lscript:${HIRCINE}:${n}`);
  for (const until = Date.now() + 10_000; Date.now() < until; await ctx.sleep(500)) {
    const r = JSON.parse(String(await c.eval('window.omw.state.localScript||"{}"')));
    if (r.nonce === n) return r.vars ?? {};
  }
  return null;
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  const [ref] = refsOf(HALL, HIRCINE);
  if (!ref) { ctx.log(`SKIP: no phase tables listing ${HIRCINE} in the hall (HARNESS_PHASE_TABLES off?)`); return; }
  if (!ctx.startSimPeer('-26,26')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }

  // --- 0. the seed, before the cell is loaded.
  seedStale(ctx, ref);
  ctx.log(`  seeded ${HALL} ${ref} memberVars ${JSON.stringify(STALE)} (pre-OT3-792 dummy values)`);

  // --- 1. a fresh character enters.
  const a = await ctx.launchClient('sl-a', '', { ...BOOT, startCell: HALL });
  await a.waitFor('window.omw.state.journalSynced === "true"', LONG, 'A: journal synced');
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A: the hall is simulated');
  assert.equal(await stageOf(a, HUNT), undefined, `A already has ${HUNT}`);
  const v0 = await hircineVars(ctx, a);
  ctx.log(`  A's hircine2Script on entry: ${JSON.stringify(v0)}`);
  assert.ok(v0, 'lscript: gave no answer for hircine2Script');
  assert.notEqual(Number(v0.speech), STALE.speech, `the shared record's stale speech ${STALE.speech} reached A's engine (finding 185)`);

  // --- 2. the beat runs from the script's start.
  await a.waitFor(standingExpr(GIANT), LONG, `A does not see ${GIANT} in the hall`);
  await toughen(ctx, a, 8);
  const blows = await hitUntil(ctx, a, GIANT, deadOrGoneExpr(GIANT), { dmg: 900, every: 1_000, budgetMs: 60_000 });
  assert.ok(blows >= 0, `A: ${GIANT} never died from A's blows`);
  if (Number(await stageOf(a, HUNT) ?? 0) < 82) await seamStage(ctx, a, HUNT, 82, 'the maze, Carius and Heart-Fang are not played');
  await snapTo(ctx, a, HIRCINE_AT, { cell: HALL, within: 300, what: "Hircine's place" });
  const box = await waitBox(ctx, a, { buttons: 3, ms: 120_000 });
  assert.ok(box, `A: Hircine's box never came (BM_WildHunt ${await stageOf(a, HUNT)}; on screen ${JSON.stringify((await boxOf(a)).msgboxButtons)}; hircine2Script ${JSON.stringify(await hircineVars(ctx, a))})`);
  await stageIs(a, HUNT, 85, "Hircine's question");

  // --- 3. nothing rewritten in the store.
  assert.deepEqual(storedVars(ctx, ref), STALE, 'the shared row was rewritten (the fix is send-time only)');
  noLuaErrors(a);
  ctx.log('ok: the stale shared hircine2Script locals were not replayed; the box came; the row is untouched');
}
