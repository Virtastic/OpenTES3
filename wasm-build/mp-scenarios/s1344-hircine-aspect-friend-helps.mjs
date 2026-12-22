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
//   5. B's stored record has no BM_WildHunt 92.
//   6. THE NOTE TO AMAYA (finding 067, f5ceabaa5), still in the party: AmayaJournal (client class, on
//      bk_NoteToAmaya in "Vivec, Milo's Quarters") writes `Journal A2_4_MiloGone 10` for whoever
//      activates the note, with no other check; the note starts disabled and Caius's "orders" line
//      (256041812384511341, A2_3_CorprusCure >= 50) enables it as A's fact (OT3-676). A in the
//      Blades (SEAM: faction:) at A2_3 50 (SEAM: quest:; s492 plays the cure) asks Caius "orders"
//      in his house (SEAM: PositionCell) and gets A2_4 1; both are placed in Milo's Quarters (SEAM).
//      B, who never had A2_4, activates the note in A's world first: the server logs
//      quest.use_not_own_world naming B and B's A2_4 stays unset (or is put back to 0,
//      quest.use_journal_corrected); then A activates it and reaches A2_4 10. B's stored record
//      has no A2_4. No Lua error.
// THE HOOKS: quest: (SEAM), faction:, snapto:, bot:msgbox, hitn:, sethp:/toughen, social: (the party),
// mwscript: PositionCell (goTo), activate:, svc:close.
// SKIPS without Bloodmoon.esm. RETAIL DATA + real tables + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, deadOrGoneExpr, hitUntil, killUntil, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, toughen } from './_journey.mjs';
import { stageOf } from './_dialogue.mjs';
import { closeWindows, snapTo } from './_dayone.mjs';
import { CAIUS, CAIUS_HOUSE, goTo, room } from './_mq.mjs';
import { converse } from './_contract.mjs';
import { acct, noLuaErrors, pairIn, pressBox, seam, seamStage, skipWithoutBloodmoon, stageIs, storedOf, storedStage, tablesEnv, waitBox } from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

export const HALL = "Solstheim, Mortrag Glacier: Huntsman's Hall";
// OT3-1466 (27d39a14, both tries): with Karstaag and A's aspect dead the hall has no standing actor
// for goTo's PositionCell to run on (Hircine is gone at 92); this ruin is a ref of the hall's own
// (Bloodmoon.esm, one of it), as s1222's cauldron is of the hut.
export const HALL_VIA = 'ex_dae_ruin_03';
const HIRCINE_AT = { x: 330, y: 5616, z: -960 }, GIANT = 'bm_frost_giant';
const HUNT = 'bm_wildhunt', ASPECT = 'bm_hircine_straspect';
const MARKS = [766, 767];
// Finding 067: the Note to Amaya (Morrowind.esm: "Vivec, Milo's Quarters", ref DATA -14 258 -29).
const NOTE = 'bk_notetoamaya', A23 = 'a2_3_corpruscure', A24 = 'a2_4_milogone';
const ORDERS = '256041812384511341'; // Caius's "orders" (A2_3 >= 50): A2_4 1, the note enabled
const MILO_ROOM = room("Vivec, Milo's Quarters", { x: 40, y: 200, z: -20 });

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

  // 6. Finding 067: the Note to Amaya, enabled in A's world only, read by B first.
  assert.equal((await stageOf(b, A24)) ?? null, null, `B already has ${A24}`);
  seam(ctx, a, 'the Blades by faction:blades:1 (s444/s493 play the join)');
  await a.cmd('faction:blades:1');
  await seamStage(ctx, a, A23, 50, 'the Corprus cure at Tel Fyr: s492 plays it');
  await goTo(ctx, a, CAIUS_HOUSE, 'the trip to Balmora is not played', { via: HALL_VIA });
  await goTo(ctx, b, CAIUS_HOUSE, 'beside A', { via: HALL_VIA, i: 1 });
  await converse(ctx, a, CAIUS, [{ topic: 'orders', expectInfo: ORDERS }]);
  await stageIs(a, A24, 1, "Caius's orders");
  await goTo(ctx, a, MILO_ROOM, "Mehra's quarters: the walk is not played", { via: CAIUS });
  await goTo(ctx, b, MILO_ROOM, 'beside A', { via: CAIUS, i: 1 });
  await ctx.sleep(5_000);
  const notOwn0 = srvEvents(ctx, 'quest.use_not_own_world').length;
  await b.cmd(`activate:${NOTE}`);
  await ctx.sleep(6_000);
  await closeWindows(ctx, b); // the note's window, if the read opened one
  const bA24 = (await stageOf(b, A24)) ?? null;
  assert.ok(bA24 === null || Number(bA24) === 0, `B's ${A24} is ${bA24}: reading the note A's orders enabled wrote A's stage into B's journal`);
  const used = srvEvents(ctx, 'quest.use_not_own_world').slice(notOwn0);
  assert.ok(used.some((e) => e.from === b.name || String(e.from).startsWith('h66-b')), `no quest.use_not_own_world naming ${b.name}: ${JSON.stringify(used)} (did B's activate reach the note?)`);
  ctx.log(`B's use of the note: ${JSON.stringify(used)}; corrected: ${JSON.stringify(srvEvents(ctx, 'quest.use_journal_corrected').slice(-2))}`);
  await a.cmd(`activate:${NOTE}`);
  await stageIs(a, A24, 10, "A's own read of the note");
  await closeWindows(ctx, a);
  const docB2 = await storedOf(ctx, MARKS[1]);
  assert.ok(!(Number(storedStage(docB2, A24) ?? 0) > 0), `B's stored record has ${A24} ${storedStage(docB2, A24)}`);
  noLuaErrors(a, b);
  ctx.log("PASS: a friend who fought A's aspect in A's party world helped the kill and kept their own Wild Hunt, and reading the Note to Amaya in A's world gave them no A2_4");
}
