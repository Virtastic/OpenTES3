// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s472: AN INN ROOM LASTS ONE PERSONAL DAY (OT3-153). Vanilla rents a room through the publican's
// "Beds" topic: the result runs `set rent to 1` on the publican, and its local script
// (Pub_Balmora_Eight for Dulnea Ralaal, Balmora's Eight Plates) stamps Day and Month into its own
// locals, sets the per-character global Rent_Balmora_Eight (the bed's ownership flag, OT3-56) and,
// on the first cell change after Day differs, ends the rental (rent, setup -> 0, the global -> 0).
// The script is client class (it writes a story global); the client's Day carries the character's
// rest offset (OT3-108, world.lua MP_TimeOffset; whole days under the default shared sky), so a
// rest of a day ends the rester's rental and nobody else's.
//
// What it proves, in order:
//   1. A and B, both in the Eight Plates, rent from Dulnea through real dialogue (choice 1). Each
//      engine's Rent_Balmora_Eight reads 1.
//      OT3-514: between A's rent and B's, the room door (Rent_Balmora_Eight_Door, unlocked by the
//      publican's script) is A's alone: the server holds A's lock{0} fact on it, captured from A's
//      engine, and B holds none (before, the script's unlock reached the shared lock row and the
//      room opened for everyone). Needs phase tables from a scanner with the OT3-514 rule (the
//      peer image's); without the door in phase-refs.json that part is skipped with a WARN.
//      1b. (finding 1568, OT3-3300) B pays beside A, in A's party, where the door stands open already: B then holds the lock{0} fact on it, too, and keeps it when the party is over. Before: only the
//      unlocking of a locked door was told, so B had paid and held nothing, and the room was shut to B with A's day. The mend is on ot3-jan-items: until it is in this tree B rents alone, as
//      before, and the run says so with a SKIP line (_parts.mjs); S472_ONLY=1568 plays it all the same.
//   2. A rests 24 h (personal). A's calendar day moves on; B's does not.
//      2b. (finding 2788) A signs out and in again in the inn: a login is no visit, as a loaded save is none. The room stands open for A, and the rental ends in step 3, when A comes in.
//      Before: the publican's script heard of an arrival and locked the room, with whoever had signed out in it inside.
//   3. A leaves and comes back (the script waits for CellChanged): A's Rent_Balmora_Eight is 0.
//      B leaves and comes back too: B's is still 1 (unless the SHARED day turned meanwhile: then
//      B's rental ended by the shared clock, which is correct, and the scenario says so and skips
//      that one assertion).
//   4. THE INN RENTS AGAIN (the OT3-153 fix): A leaves and comes back once more, so the server
//      replays A's stored publican locals at the entry, then asks Dulnea about beds. Before the
//      fix the end of the rental (written by the script with nobody talking) was never filed,
//      every entry replayed rent = 1, and Dulnea answered "I hope everything is adequate" (INFO
//      792795413069525055) for good. Now the topic opens the yes/no choice again and choice 1
//      rents the room (Rent_Balmora_Eight 1).
//
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - a start in "Balmora, Eight Plates" lands near Dulnea and the cell has a load door
//     (changeCellAndBack goes out through the nearest one and back);
//   - "beds" is offered to a fresh character (a publican's greeting adds it); if not, it is taught
//     with topic: (teachTopic) and the conversation reopened, logged;
//   - give:gold_001 hands one drake per command (the rent filter wants 10 in the pack, and each
//     rental takes 10: rent() tops the pack up before it asks and checks the fare was taken);
//   - rest:24 is the clock-only personal rest (s135) and the day turns on A's engine within the
//     slew (~12 s).
// Default config ([sharing] scriptClasses off): the server names the rent scripts to the client
// with OwnScripts ([sharing] ownLocalScripts = ["pub_*"]). RETAIL DATA + managed peer + an engine
// baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, factsOf, ownerToken, partyUp, resolveRef, scriptClassesEnv, srvEvents } from './_phase.mjs';
import { STEP, countOf, countUntil, give, globalOf, relogFresh } from './_journey.mjs';
import { changeCellAndBack, choose, goodbye, pickTopic, talkTo, teachTopic, topicsOf } from './_dialogue.mjs';

import { inTree, leftOut } from './_parts.mjs';

export const NEEDS = { 1568: ['openmw/apps/openmw/mwscript/miscextensions.cpp', 'MWMP::scriptUnlockIsNews('] };
export const { ORDER, EXTRA } = inTree([1568], NEEDS);
const LOGIN = { 2788: ['openmw/apps/openmw/mwworld/scene.cpp', 'mLoginArrival.arrived()'] };
export const managedPeer = true;
// OT3-631: the server reads the same tables the door is resolved from. Without them (sweeps set
// no HARNESS_PHASE_TABLES before OT3-535 decision 12, and the test peer image bakes none) the door was not phase-relevant,
// no OwnScripts went out, and A's lock poll opened the shared row: sweep 4 failed with A's facts
// empty. (scriptClassesEnv = { OMW_PHASE_TABLES: realTables() }; the switch itself stays off.)
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 30 * 60_000;
const INN = 'Balmora, Eight Plates', PUBLICAN = 'dulnea ralaal', TOPIC = 'beds', RENT = 'Rent_Balmora_Eight';
const INFO = { rented: '21432111501574114700', adequate: '792795413069525055' };
// The room costs 10 drakes. With fewer in the pack, choice 1 is answered by INFO
// 1614216812759915904 ("Sorry. Doesn't look like you can afford it."; filter Gold_001 < 10).
const GOLD = 'gold_001', FARE = 10;
const timeOf = async (c) => JSON.parse(await c.eval('window.omw.state.gameTime||"{}"'));
const rentOf = async (c) => Number((await globalOf(c, RENT)) ?? 0);
const DOOR = 'rent_balmora_eight_door';
const doorFact = (facts, key) => {
  for (const c of (facts?.cells ?? [])) if (String(c.cellKey).toLowerCase() === INN.toLowerCase()) for (const f of (c.facts ?? [])) if (f.refKey === key) return f.fact;
  return undefined;
};
async function doorFactWaits(ctx, token, who, key, pred, what) {
  let f;
  for (const until = Date.now() + STEP; Date.now() < until; await ctx.sleep(1_000)) if (pred(doorFact((f = await factsOf(ctx, token, who)), key))) return;
  throw new Error(`${what}: ${JSON.stringify(f).slice(0, 600)}`);
}

async function rentWaits(ctx, c, want, what) {
  for (const until = Date.now() + STEP; Date.now() < until && (await rentOf(c)) !== want;) await ctx.sleep(500);
  assert.equal(await rentOf(c), want, `${c.name}: ${RENT} reads ${await rentOf(c)}, not ${want}: ${what}`);
}

async function rent(ctx, c, side) {
  // OT3-631: every rental pays the fare, so the pack is topped up to it first. Step 4 (the
  // second rental, first reached in the bake-9 sweep) asked with the 2 drakes left of the 12
  // and was told "you can't afford it".
  const had = await countOf(c, GOLD);
  const gold = had < FARE ? await give(ctx, c, GOLD, FARE - had) : had;
  await talkTo(ctx, c, PUBLICAN, { side });
  if (!(await topicsOf(c)).includes(TOPIC)) {
    // learntopic: only feeds the topic sync; the engine learns a topic by topic:, and the
    // window reads its list when it opens, so the conversation is reopened after teaching.
    ctx.log(`  (${c.name}: "${TOPIC}" not offered; teaching it with topic: and talking again)`);
    await goodbye(c);
    await teachTopic(c, TOPIC);
    await talkTo(ctx, c, PUBLICAN, { side });
  }
  const ask = await pickTopic(c, TOPIC);
  assert.notEqual(String(ask.info), INFO.adequate,
    `${c.name}: Dulnea answered "${TOPIC}" as if a room were still rented (INFO ${ask.info}): the end of the last rental was not filed, so the inn cannot be rented again`);
  assert.ok(ask.inChoice || (ask.choices ?? []).length > 0, `${c.name}: asking about ${TOPIC} opened no yes/no choice (INFO ${ask.info})`);
  await choose(c, 1, { expectInfo: INFO.rented });
  await goodbye(c);
  const left = await countUntil(ctx, c, GOLD, (n) => n === gold - FARE, 20_000);
  assert.equal(left, gold - FARE, `${c.name}: the room's fare was not taken from the pack (${gold} -> ${left} drakes, fare ${FARE})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const together = ORDER.length > 0 || process.env.S472_ONLY === '1568';
  if (!together) leftOut(ctx, EXTRA, NEEDS);
  const boot = { ...BOOT, startCell: INN };
  let a = await ctx.launchClient('rent-a', '', boot);
  const b = await ctx.launchClient('rent-b', '', boot);
  for (const c of [a, b]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: journal synced`);
    await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(PUBLICAN)}]`, 180_000, `${c.name} sees ${PUBLICAN} in "${INN}"`);
    assert.equal(await rentOf(c), 0, `${c.name} starts with a room rented`);
    await give(ctx, c, GOLD, 12);
  }
  const own = a.logMatches(/\[mp\] own scripts: \d+/);
  ctx.log(own.length ? `ok: ${own[own.length - 1].trim()}` : 'WARN: no "[mp] own scripts" line: is [sharing] scriptClasses on (then the class table names them) or are the tables missing?');

  // --- 1. both rent; between the two, the room door is A's alone (OT3-514).
  const door = resolveRef(DOOR, INN);
  const token = door ? await ownerToken(ctx) : null;
  const [nameA, nameB] = [`rent-a-${ctx.runId}`, `rent-b-${ctx.runId}`];
  if (!door) ctx.log(`WARN: ${DOOR} is not in phase-refs.json (no tables, or a scanner without OT3-514): the door's lock stays shared, not asserted`);
  await rent(ctx, a, 0);
  await rentWaits(ctx, a, 1, 'A rented');
  if (door) {
    await doorFactWaits(ctx, token, nameA, door.key, (f) => f?.t === 'lock' && f.level === 0, `A holds no lock{0} on ${DOOR} (${door.key}) after renting`);
    const cap = srvEvents(ctx, 'phase.capture').find((e) => e.kind === 'unlock' && e.refKey === door.key);
    assert.ok(cap && cap.from === 'human', `the room door's unlock was not captured from A's engine: ${JSON.stringify(cap)}`);
    await ctx.sleep(3_000); // past the window A's own poll report of the unlock is deduplicated in
    assert.equal(doorFact(await factsOf(ctx, token, nameB), door.key), undefined, "B holds a lock fact on A's room door");
    assert.equal(srvEvents(ctx, 'phase.capture').filter((e) => e.refKey === door.key && e.charId !== cap.charId).length, 0,
      "a second character was credited with A's room");
    ctx.log(`ok: ${DOOR} is unlocked for A only (B cannot open A's room)`);
  }
  if (together && door) {
    await partyUp(ctx, a, [[b, 'rent-b']]);
    await ctx.sleep(8_000); // A's world, with the open door, is there
  }
  await rent(ctx, b, Math.PI);
  await rentWaits(ctx, a, 1, 'A rented');
  await rentWaits(ctx, b, 1, 'B rented');
  if (together && door) {
    const paid = (f) => f?.t === 'lock' && f.level === 0;
    await doorFactWaits(ctx, token, nameB, door.key, paid, `B paid beside A and holds no lock{0} on ${DOOR} (finding 1568)`);
    await b.cmd('social:PartyLeave:');
    await b.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length < 2`, STEP, "B has left A's party");
    await ctx.sleep(6_000);
    assert.ok(paid(doorFact(await factsOf(ctx, token, nameB), door.key)), "B's room was lost with the party (finding 1568)");
    ctx.log("ok: B's payment beside A opened B's own room");
  }
  ctx.log('ok: A and B each rented a bed at the Eight Plates');

  // --- 2. A rests a day.
  const [a0, b0] = [await timeOf(a), await timeOf(b)];
  await a.cmd('rest:24');
  await a.waitFor('Number(window.omw.state.timeRequests||"0") >= 1', STEP, "A's rest became a WorldTimeRequest");
  await ctx.sleep(12_000);
  const [a1, b1] = [await timeOf(a), await timeOf(b)];
  assert.ok(a1.abs - a0.abs > 23, `A's clock moved ${(a1.abs - a0.abs).toFixed(2)} h on a 24 h rest`);
  assert.ok(b1.abs - b0.abs < 2, `B's clock moved ${(b1.abs - b0.abs).toFixed(2)} h on A's rest`);
  assert.notEqual(`${a1.month}/${a1.day}`, `${a0.month}/${a0.day}`, "A's calendar day did not turn on a whole day of rest");
  ctx.log(`ok: A's day ${a0.month}/${a0.day} -> ${a1.month}/${a1.day}; B's stays ${b1.month}/${b1.day}`);

  // --- 2b. a login is no visit (finding 2788).
  if (inTree([2788], LOGIN).ORDER.length > 0) {
    a = await relogFresh(ctx, a, 'rent-a', boot);
    await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(PUBLICAN)}]`, 180_000, `${a.name} is back beside ${PUBLICAN}`);
    await ctx.sleep(5_000); // her script has run, and what it did is filed
    assert.equal(await rentOf(a), 1, "A's rental ended at a login: the room was locked behind whoever signed out in it (finding 2788)");
    if (door) await doorFactWaits(ctx, token, nameA, door.key, (f) => f?.t === 'lock' && f.level === 0, "A's room was locked at a login (finding 2788)");
    ctx.log("ok: A signed in again after the night: the room still stands open");
  } else leftOut(ctx, [2788], LOGIN);

  // --- 3. the script ends A's rental on the next cell change, and only A's.
  await changeCellAndBack(ctx, a);
  await rentWaits(ctx, a, 0, "A's rental did not end after a personal day and a cell change");
  if (door) { // the script locks A's room again (Lock 50): A's fact back to the content lock
    await doorFactWaits(ctx, token, nameA, door.key, (f) => f === undefined || (f.t === 'lock' && f.level > 0), `A's room door stayed unlocked after the rental ended`);
    ctx.log(`ok: ${DOOR} locked again for A at the end of the rental`);
  }
  await changeCellAndBack(ctx, b);
  const b2 = await timeOf(b);
  if (`${b2.month}/${b2.day}` !== `${b0.month}/${b0.day}`) {
    ctx.log(`NOTE: the shared day turned during the run (${b0.month}/${b0.day} -> ${b2.month}/${b2.day}); B's rental may end by the shared clock, not asserted`);
  } else {
    await ctx.sleep(3_000);
    assert.equal(await rentOf(b), 1, "B's rental ended with A's personal day");
  }
  ctx.log("ok: A's rest ended A's rental; B's is B's own");

  // --- 4. the inn rents again after an entry replay.
  await changeCellAndBack(ctx, a);
  await rent(ctx, a, 0);
  await rentWaits(ctx, a, 1, 'A rented again');
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log("PASS: a rented room lasts one personal day; the renter's rest ends it, nobody else's, and the inn rents again");
}
