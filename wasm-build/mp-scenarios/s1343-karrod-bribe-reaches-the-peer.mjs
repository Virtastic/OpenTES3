// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1343: RA'TESH'S BRIBE WEAKENS THE KARROD WHO FIGHTS, NOT ONLY THE ONE ON THE PLAYER'S SCREEN
// (OT3-1063 finding 065, 2e6a322ae). With [sharing] scriptClasses = true (finding 061's decision),
// karrodScript (Karrod's local script, client class) runs on the character's own client, where
// Karrod is an AI-off puppet of the sim peer's actor. Its bribe section (karrodBribe 1) does
//   ModShortBlade -20, ModBlock -20, ModMediumArmor -20, ModStrength -40, ModSpeed -30,
//   ModHealth -100, ModFatigue -100, RemoveSpell "regenerate [ability]"
// and after the duel (KarrodBeaten > 0) puts every one of them back. Before the fix only the
// health, fatigue and spell reached the peer: the paid-for Karrod fought at full Strength, Speed
// and blade skills. s714 plays the duel itself (class table off); this one proves the orders.
// What it proves, A and B in the throne room, B never bribes:
//   1. A's bribe (karrodBribe 1 by the gvar: seam: Ra'tesh's paid line is not played): the peer
//      logs A's five base-stat orders on karrod (`[mp] script order stat on karrod by player <A>`),
//      with the health / fatigue / spell orders beside them, and none refused (`stat:story`,
//      `not-the-line`, `:no-actor`).
//   2. B's client sends none (B's karrodBribe is 0): no order on karrod by B's id.
//   3. The duel's end (KarrodBeaten 1 by the gvar: seam): A's client orders the five back (five
//      more base-stat orders by A).
//   4. No Lua error on either client.
// THE HOOKS: gvar: (karrodBribe, KarrodBeaten), quest: TR_Bamz 100 (the King back, as s714).
// ASSUMPTION ONLY A RUN CAN CONFIRM: karrodScript runs on A's puppet of Karrod at once (it reads no
// distance). RETAIL DATA (Morrowind + Tribunal) + real tables + managed peer + TEST_HOOKS.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, peerLines, realTables, srvEvents, waitClasses, standingExpr } from './_phase.mjs';
import { LONG } from './_journey.mjs';
import { globalByHook, pair, skipped, stageByHook } from './_trib.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

const THRONE = 'Mournhold, Royal Palace Throne Room';
const KARROD = 'karrod';
const BASE = ['strength', 'speed', 'shortblade', 'block', 'mediumarmor'];

/** The peer's `[mp] script order <kind> on karrod by player <id> (...)` lines, with their kind. The
 *  server folds a run of identical peer lines into one `simpeer.output` event with `times` (the
 *  release 8 proof run: six stat orders logged as one line plus `"times":5`), so each event counts
 *  as many times as it says; the peer's own log tail is the fallback when the server relays none. */
function karrodOrders(ctx, id) {
  const re = new RegExp(`\\[mp\\] script order (\\w+) on karrod by player ${id} \\(`, 'i');
  const out = [];
  for (const e of srvEvents(ctx, 'simpeer.output')) {
    const m = re.exec(String(e.text ?? ''));
    if (m) for (let i = 0; i < Math.max(1, Number(e.times) || 1); i++) out.push(m[1].toLowerCase());
  }
  return out.length ? out : peerLines(ctx).map((l) => re.exec(l)).filter(Boolean).map((m) => m[1].toLowerCase());
}
const refusals = (ctx) => peerLines(ctx).filter((l) => /scriptOrder.*(stat:story|not-the-line|:no-actor)/.test(l));

async function waitOrders(ctx, id, kind, n, what) {
  const until = Date.now() + 60_000;
  let got = [];
  while (Date.now() < until) {
    got = karrodOrders(ctx, id).filter((k) => k === kind);
    if (got.length >= n) return got.length;
    await ctx.sleep(1_000);
  }
  throw new Error(`${what}: ${got.length} ${kind} orders on karrod by player ${id}, want ${n} (all: ${JSON.stringify(karrodOrders(ctx, id))})`);
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: the class table needs the real tables (play/mwdata scan)'); return; }
  const { a, b } = await pair(ctx, 's1343', THRONE);
  for (const c of [a, b]) await waitClasses(c);
  const idA = Number(await a.eval('window.omw.state.playerId'));
  const idB = Number(await b.eval('window.omw.state.playerId'));
  for (const c of [a, b]) {
    await stageByHook(ctx, c, 'tr_bamz', 100, 'the King back in his throne room (helsethScript)');
    await c.waitFor(standingExpr(KARROD), LONG, `${c.name} does not see Karrod`);
  }
  await bribe(ctx, a, b, idA, idB);
}

async function bribe(ctx, a, b, idA, idB) {
  const statBefore = karrodOrders(ctx, idA).filter((k) => k === 'stat').length;
  // 1. A's bribe.
  await globalByHook(ctx, a, 'karrodBribe', 1, "Ra'tesh's paid bribe (his line is not played)");
  // Five base stats + ModHealth -100 + ModFatigue -100 (GetHealth / GetFatigue > 100) = 7 stat orders.
  const n1 = await waitOrders(ctx, idA, 'stat', statBefore + BASE.length, "A's bribe reaches the peer");
  ctx.log(`ok: ${n1 - statBefore} stat orders on karrod by A after the bribe (${BASE.join(', ')} among them); spell orders ${karrodOrders(ctx, idA).filter((k) => k === 'spell').length}`);
  assert.deepEqual(refusals(ctx), [], 'a karrod order was refused on the peer');
  // 2. B sends nothing.
  await ctx.sleep(5_000);
  assert.deepEqual(karrodOrders(ctx, idB), [], 'B (no bribe) ordered something on karrod');
  // 3. The duel's end gives it all back.
  await globalByHook(ctx, a, 'KarrodBeaten', 1, 'the duel over (s714 plays it)');
  const n2 = await waitOrders(ctx, idA, 'stat', n1 + BASE.length, 'the restore after the duel reaches the peer');
  ctx.log(`ok: ${n2 - n1} stat orders on karrod by A after the duel (the restore)`);
  assert.deepEqual(refusals(ctx), [], 'a restore order was refused on the peer');
  for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, `${c.name} Lua errors:\n` + c.luaErrors().join('\n'));
  ctx.log("PASS: Ra'tesh's bribe and the restore after the duel reach the peer's Karrod; B ordered nothing");
}
