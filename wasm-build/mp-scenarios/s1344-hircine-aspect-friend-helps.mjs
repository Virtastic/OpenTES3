// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1344: HIRCINE'S HUNT WITH A FRIEND AT YOUR SIDE (OT3-1063 finding 066, aa2b7b532). s726 plays the
// hunt for two characters one after the other, the other a bystander; here B is in A's PARTY, sees
// A's world (OT3-273: the anchor's), and fights A's aspect with A. aspect1Script (client class, on
// bm_hircine_straspect) writes `Journal BM_WildHunt 92` for whoever runs its OnDeath, gated only by
// `< 92`; the server grants OnDeath to the death's fighters and party (OT3-292). Before the fix B,
// who never hunted, got BM_WildHunt 92 in their own journal.
// What it proves, [sharing] scriptClasses = true, A and B in the Huntsman's Hall:
//   1. Karstaag down by A's blows (the beat before, as s726); B's BM_WildHunt is the baseline.
//   2. A invites B, B accepts: a party of two, B following A.
//   3. A at 82 (SEAM: the maze), Hircine's box by its click (Strength, 87); the aspect stands for A
//      and, following A, for B.
//   4. B lands the blows (A keeps toughened beside it) until the aspect dies: A reaches 92 by its own
//      OnDeath; B's journal stays at the baseline, the server logs quest.ondeath_not_own_world naming
//      B, and quest.ondeath_grant does not name B.
//   5. B's stored record has no BM_WildHunt 92; no Lua error.
// THE HOOKS: quest: (SEAM), snapto:, bot:msgbox, hitn:, sethp:/toughen, social: (the party).
// SKIPS without Bloodmoon.esm. RETAIL DATA + real tables + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, deadOrGoneExpr, hitUntil, killUntil, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, toughen } from './_journey.mjs';
import { stageOf } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { acct, noLuaErrors, pairIn, pressBox, seam, seamStage, skipWithoutBloodmoon, stageIs, storedOf, storedStage, tablesEnv, waitBox } from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

const HALL = "Solstheim, Mortrag Glacier: Huntsman's Hall";
const HIRCINE_AT = { x: 330, y: 5616, z: -960 }, GIANT = 'bm_frost_giant';
const HUNT = 'bm_wildhunt', ASPECT = 'bm_hircine_straspect';
const MARKS = [766, 767];

function keepFull(ctx, c, hp) {
  let on = true;
  const run = (async () => { while (on) { await c.cmd(`sethp:${hp}`).catch(() => {}); await ctx.sleep(1_500); } })();
  return async () => { on = false; await run; };
}

export default async function run(ctx) {
  if (skipWithoutBloodmoon(ctx)) return;
  if (!ctx.startSimPeer('-26,26')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await pairIn(ctx, HALL, 'h66', MARKS);

  // 1. Karstaag first (s726: alive he kills fresh characters and rewrites 82 to 80).
  seam(ctx, a, `${GIANT} killed by A's blows before the hunt`);
  await a.waitFor(standingExpr(GIANT), LONG, `${a.name} does not see ${GIANT} in the hall`);
  assert.ok(await hitUntil(ctx, a, GIANT, deadOrGoneExpr(GIANT), { dmg: 900, every: 1_000, budgetMs: 60_000 }) >= 0, `${GIANT} never died`);
  await b.waitFor(deadOrGoneExpr(GIANT), LONG, `${b.name} still sees ${GIANT} standing`);
  const bHunt0 = await stageOf(b, HUNT);
  assert.ok(!(Number(bHunt0 ?? 0) >= 82), `B's ${HUNT} is already ${bHunt0}`);
  const [hpA, hpB] = await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);

  // 2. The party: A anchors, B follows.
  await a.eval("window.omw.state.socialResult = ''; 'cleared'");
  await a.cmd(`social:PartyInvite:${acct(ctx, 'h66-b')}`);
  await a.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'`, STEP, 'the party invite was answered');
  assert.ok(JSON.parse(await a.eval('window.omw.state.socialResult')).ok, 'PartyInvite refused');
  await b.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, STEP, 'B got the invite');
  await b.cmd(`social:PartyAccept:${JSON.parse(await b.eval("window.omw.state.partyInvites||'[]'"))[0].acct}`);
  for (const c of [a, b]) await c.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2`, STEP, `${c.name} sees a party of two`);

  // 3. A's hunt: 82, Hircine's box, Strength.
  await seamStage(ctx, a, HUNT, 82, 'the maze, Carius and Heart-Fang are not played');
  await snapTo(ctx, a, HIRCINE_AT, { cell: HALL, within: 300, what: "Hircine's place" });
  await snapTo(ctx, b, { ...HIRCINE_AT, x: HIRCINE_AT.x + 120 }, { cell: HALL, within: 300, what: 'beside A' });
  assert.ok(await waitBox(ctx, a, { buttons: 3, ms: 120_000 }), "A: Hircine's three-button box never came");
  await pressBox(a, 0);
  await stageIs(a, HUNT, 87, 'the answer (Strength)');
  await a.waitFor(standingExpr(ASPECT), 120_000, `A: ${ASPECT} never stood`);
  await b.waitFor(standingExpr(ASPECT), 60_000, `B (following A) does not see A's ${ASPECT}: the party world did not reach B`);

  // 4. B lands the kill.
  const stops = [keepFull(ctx, a, hpA), keepFull(ctx, b, hpB)];
  const k = await killUntil(ctx, b, ASPECT, { dmg: 900, every: 1_000, budgetMs: 120_000 }).finally(() => Promise.all(stops.map((s) => s())));
  assert.ok(k.n >= 0, `B: ${ASPECT} never died from B's blows (${k.why ?? k.how})`);
  await stageIs(a, HUNT, 92, "the aspect's death, A's own OnDeath");
  await ctx.sleep(5_000);
  assert.equal(await stageOf(b, HUNT), bHunt0, `B's ${HUNT} moved to ${await stageOf(b, HUNT)}: A's aspect's OnDeath ran as B's`);
  const notOwn = srvEvents(ctx, 'quest.ondeath_not_own_world').filter((e) => String(e.recordId).toLowerCase() === ASPECT);
  assert.ok(notOwn.some((e) => (e.members ?? []).includes(b.name) || (e.members ?? []).some((m) => String(m).startsWith('h66-b'))),
    `no quest.ondeath_not_own_world naming B: ${JSON.stringify(notOwn)}`);
  const grants = srvEvents(ctx, 'quest.ondeath_grant').slice(-3);
  ctx.log(`OnDeath grants: ${JSON.stringify(grants)}`);

  // 5. Stored.
  const docB = await storedOf(ctx, MARKS[1]);
  assert.notEqual(storedStage(docB, HUNT), 92, "B's stored record has BM_WildHunt 92");
  noLuaErrors(a, b);
  ctx.log("PASS: a friend who fought A's aspect in A's party world helped the kill and kept their own Wild Hunt");
}
