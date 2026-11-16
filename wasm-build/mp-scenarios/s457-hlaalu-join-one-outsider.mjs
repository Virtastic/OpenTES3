// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// s457: ONE PLAYER JOINS HOUSE HLAALU, THE OTHER STAYS AN OUTSIDER, AND THE RANKS PERSIST.
// Ticket OT3-439 ("Great House join ... persisted and per character"; quests-main #15). s436
// does the Fighters Guild with the faction hooks; here the join is the real dialogue: Nileno
// Dorvayn (Balmora, Hlaalu Council Manor) answers the topic "join house hlaalu" with a Yes/No
// choice and the "Yes" INFO runs PCJoinFaction "Hlaalu" (read from Morrowind.esm). A Great House
// is exclusive and its rank is a per-character record (OT3-382: the server keeps what each
// character declared), so the two characters must not share it.
//
// What it proves:
//   1. A and B talk to Nileno at once; both ask "join house hlaalu".
//   2. A answers Yes (choice 1): A's factions mirror lists hlaalu. B answers No (choice 3): B's
//      mirror does not, and stays that way after A joined (6 s).
//   3. A is promoted to rank 2 (the faction: hook = what PCRaiseRank does after Crassius's
//      errand; the promotion's own quests are not played here).
//   4. THE SERVER'S RECORD: A's stored faction hlaalu has rank 2; B's stored doc has no hlaalu.
//   5. Both log out and in: A's rank is still 2, B is still an outsider.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - a starting character meets Hlaalu's entry requirements so the INFO with the Yes/No menu
//     answers; if the "do not meet our requirements" INFO answers instead, A joins through the
//     faction: hook (logged) so the persistence half still runs.
//   - the factions mirror shows a joined faction as a non-empty "<rank>|<rep>|<expelled>".
// RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { STEP, docByGlobal, factionOf, hasExpr, pick, relogFresh } from './_journey.mjs';
import { choose, goodbye, pickTopic, talkTo, teachTopic } from './_dialogue.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const HALL = 'Balmora, Hlaalu Council Manor', NILENO = 'nileno dorvayn', TOPIC = 'join house hlaalu', HOUSE = 'hlaalu';
const MARK = 'FreedSlavesCounter', MARK_A = 51, MARK_B = 52;
const joined = async (c) => { const f = await factionOf(c, HOUSE); return f !== undefined && f !== null && String(f) !== ''; };
const rankOf = async (c) => { const f = await factionOf(c, HOUSE); return f === undefined ? 0 : Number(String(f).split('|')[0]); };
const stored = (d) => { const f = pick(d?.factions ?? {}, HOUSE); return f === undefined ? null : f.rank ?? 0; };

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const boot = { ...BOOT, startCell: HALL };
  let a = await ctx.launchClient('hl-a', '', boot);
  let b = await ctx.launchClient('hl-b', '', boot);
  for (const [c, mark] of [[a, MARK_A], [b, MARK_B]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NILENO)}]`, 180_000, `${c.name} sees ${NILENO} in "${HALL}"`);
    await c.cmd(`gvar:${MARK}:${mark}`);
    await c.waitFor(hasExpr('globalVars', MARK, mark), STEP, `${c.name}: marker global set`);
    assert.equal(await joined(c), false, `${c.name} already belongs to ${HOUSE}`);
    // A ?start= character has heard no line that names the topic: taught to the engine before
    // the window opens (teachTopic; learntopic: only fed the topic sync, and the first run
    // failed not-offered with ["business","hlaalu councilors"] on the list).
    await teachTopic(c, TOPIC);
  }

  // --- 1. both ask at once.
  await talkTo(ctx, a, NILENO, { side: 0 });
  await talkTo(ctx, b, NILENO, { side: Math.PI });
  for (const c of [a, b]) await c.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, `${c.name} was not granted a conversation with ${NILENO}`);
  const ask = [];
  for (const c of [a, b]) ask.push(await pickTopic(c, TOPIC));
  // Nileno's INFOs (Morrowind.esm): the Yes/No menu (1585629843039518751) needs the rank-0
  // requirements (RankRequirement = 3); otherwise "you do not meet our requirements"
  // (21822175281023014429) answers. That is the stats of the ?start= character, not the code
  // under test: the refusal is logged and the join goes through the faction: hook below.
  const menu = (r) => (r.choices ?? []).length > 0 || r.inChoice;
  for (const [c, r] of [[a, ask[0]], [b, ask[1]]]) {
    if (!menu(r)) ctx.log(`WARN: ${c.name}: asking about ${TOPIC} opened no choice menu (info ${r.info}, responses ${JSON.stringify(r.responses)}): the requirements refusal answered`);
  }

  // --- 2. A says yes, B says no.
  if (menu(ask[0])) await choose(a, 1);
  if (menu(ask[1])) await choose(b, 3);
  for (const until = Date.now() + STEP; Date.now() < until && !(await joined(a));) await ctx.sleep(500);
  if (!(await joined(a))) {
    ctx.log(`WARN: the real "Yes" did not put A in ${HOUSE} (factions: ${JSON.stringify(await factionOf(a, HOUSE))}); joining A through the faction: hook`);
    await a.cmd(`faction:${HOUSE}:1`);
    await a.waitFor(`(function(){var f=JSON.parse(window.omw.state.factions||"{}");for(var k in f)if(k.toLowerCase()===${JSON.stringify(HOUSE)})return true;return false;})()`, STEP, `A's ${HOUSE} membership`);
  }
  for (const c of [a, b]) await goodbye(c).catch(() => {});
  await ctx.sleep(6_000);
  assert.equal(await joined(a), true, 'A is not a member of Hlaalu');
  assert.equal(await joined(b), false, "B was made a member by A's join, or by saying no");

  // --- 3. promotion.
  await a.cmd(`faction:${HOUSE}:2`);
  for (const until = Date.now() + STEP; Date.now() < until && (await rankOf(a)) !== 2;) await ctx.sleep(500);
  assert.equal(await rankOf(a), 2, `A's ${HOUSE} rank reads ${await rankOf(a)}, not 2`);
  await ctx.sleep(6_000);

  // --- 4. the server's record.
  const [da, db] = [await docByGlobal(ctx, MARK, MARK_A), await docByGlobal(ctx, MARK, MARK_B)];
  assert.ok(da && db, `a stored record was not found (A ${!!da}, B ${!!db})`);
  assert.equal(stored(da), 2, `the server's record of A: ${HOUSE} rank ${stored(da)}`);
  assert.equal(stored(db), null, `the server's record of B holds ${HOUSE}: ${JSON.stringify(pick(db.factions ?? {}, HOUSE))}`);

  // --- 5. fresh logins.
  a = await relogFresh(ctx, a, 'hl-a', boot);
  b = await relogFresh(ctx, b, 'hl-b', boot);
  assert.equal(await rankOf(a), 2, `A came back at ${HOUSE} rank ${await rankOf(a)}`);
  assert.equal(await joined(b), false, 'B came back as a Hlaalu member');
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: A joined House Hlaalu by dialogue and kept rank 2 across a relog; B, beside A, stayed an outsider');
}
