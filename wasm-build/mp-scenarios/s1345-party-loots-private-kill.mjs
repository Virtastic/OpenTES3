// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1345: A PARTY LOOTS THE STORY NPC IT KILLED IN A PRIVATE FIGHT (OT3-1063 finding 069). Live on
// release 7, three party members killed Thavere Vedrano in "Seyda Neen, Lighthouse": the fight forked
// (OT3-644: a story actor, an unlicensed blow forks into the attacker's world), the copy died, and all
// 19 of their opens and takes of her body were refused absent_in_phase ("not here in the story you
// are in"): the copy and its inventory were gone, and their `dead` fact put the ref out of their
// phase. Now the holder is asked for the copy's body at its death and each killer loots their own
// copy of it (worldstate.ts seedForkCorpse / forkCorpseOf; DECISIONS-V2 finding 069).
// What it proves, real tables, A and B in the lighthouse:
//   1. A invites B, B accepts: a party of two, beside Thavere Vedrano (c:129174 in Morrowind.esm).
//   2. A's blows kill her: the fight forks with both members (phase.fork members 2), the copy dies.
//   3. The server asks the holder for the body (world.container_seed_ask why fork_corpse) and seeds
//      the killers' row (phase.fork_corpse_seeded). Should her roll hold nothing but quest items
//      (phase.fork_corpse_empty), the body leaves both screens instead (phase.private_corpse_hidden
//      naming both) and the loot step is logged as not exercised.
//   4. A loots the body (loot: hook, the game window's path) and keeps the item; then B loots their
//      own copy and gets something too (A's take did not empty B's copy); neither open nor take
//      is refused (no phase.refused on her ref since the death).
//   5. No Lua error.
// THE HOOKS: social: (the party), hitn: (killUntil), sethp:/toughen, loot:, count:.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Seyda Neen, Lighthouse" is a valid ?start= cell the
// managed peer holds; B, in A's party and beside A, joins A's fork (party sharers: present or
// licensed); her body's roll is not empty.
// RETAIL DATA + real tables + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, killUntil, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, countOf, toughen } from './_journey.mjs';
import { acct, noLuaErrors, pairIn, tablesEnv } from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

const LIGHTHOUSE = 'Seyda Neen, Lighthouse';
const THAVERE = 'thavere vedrano';
const REF = '129174'; // her content index (refKey c:129174:<file>)
const MARKS = [1345, 1346];

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await pairIn(ctx, LIGHTHOUSE, 'f69', MARKS);
  for (const c of [a, b]) await c.waitFor(standingExpr(THAVERE), LONG, `${c.name} does not see ${THAVERE} in the lighthouse`);
  await Promise.all([toughen(ctx, a, 8), toughen(ctx, b, 8)]);

  // 1. The party.
  await a.eval("window.omw.state.socialResult = ''; 'cleared'");
  await a.cmd(`social:PartyInvite:${acct(ctx, 'f69-b')}`);
  await a.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'`, STEP, 'the party invite was answered');
  assert.ok(JSON.parse(await a.eval('window.omw.state.socialResult')).ok, 'PartyInvite refused');
  await b.waitFor(`JSON.parse(window.omw.state.partyInvites||'[]').length > 0`, STEP, 'B got the invite');
  await b.cmd(`social:PartyAccept:${JSON.parse(await b.eval("window.omw.state.partyInvites||'[]'"))[0].acct}`);
  for (const c of [a, b]) await c.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2`, STEP, `${c.name} sees a party of two`);

  // 2. A kills her in a private fight.
  const forks0 = srvEvents(ctx, 'phase.fork').length;
  const k = await killUntil(ctx, a, THAVERE, { dmg: 900, every: 1_000, budgetMs: 120_000 });
  assert.ok(k.n >= 0, `A: ${THAVERE} never died from A's blows (${k.why ?? k.how})`);
  const fork = srvEvents(ctx, 'phase.fork').slice(forks0).find((e) => String(e.refId).toLowerCase() === THAVERE);
  assert.ok(fork, `no phase.fork for ${THAVERE}: the fight did not fork (story tables loaded?)`);
  assert.ok(Number(fork.members) >= 2, `the fork had ${fork.members} member(s): B, in A's party beside A, did not share it`);
  const deathAt = srvEvents(ctx, 'phase.refused').length;

  // 3. The killers' body.
  const ofHer = (e) => String(e.refKey ?? e.key ?? '').includes(`:${REF}:`);
  const until = Date.now() + 20_000;
  let seeded = null, empty = null;
  while (Date.now() < until && !seeded && !empty) {
    seeded = srvEvents(ctx, 'phase.fork_corpse_seeded').find(ofHer) ?? null;
    empty = srvEvents(ctx, 'phase.fork_corpse_empty').find(ofHer) ?? srvEvents(ctx, 'phase.fork_corpse_unanswered').find(ofHer) ?? null;
    if (!seeded && !empty) await ctx.sleep(1_000);
  }
  const asks = srvEvents(ctx, 'world.container_seed_ask').filter((e) => e.why === 'fork_corpse' && ofHer(e));
  assert.ok(asks.length > 0, `the holder was never asked for ${THAVERE}'s body (world.container_seed_ask why fork_corpse)`);
  if (!seeded) {
    assert.ok(empty, `${THAVERE}'s body: neither phase.fork_corpse_seeded nor _empty/_unanswered within 20 s`);
    const hidden = srvEvents(ctx, 'phase.private_corpse_hidden').filter(ofHer);
    assert.ok(hidden.some((e) => (e.viewers ?? []).length >= 2), `nothing to loot (${empty.event}), and the body was not hidden from both: ${JSON.stringify(hidden)}`);
    ctx.log(`note: ${THAVERE}'s body held nothing to loot (${empty.event}); it left both screens; the loot step was not exercised`);
    noLuaErrors(a, b);
    ctx.log('PASS (partial): the killers were not left with a body that refuses every open');
    return;
  }
  ctx.log(`ok 3: the killers' body was seeded (${JSON.stringify(seeded)})`);

  // 4. Each loots their own copy.
  const took = {};
  for (const [c, label] of [[a, 'A'], [b, 'B']]) {
    await c.eval('window.omw.state.lootTest = ""; window.omw.state.lootItem = ""; 1');
    await c.cmd(`loot:${THAVERE}:*`);
    await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${label}: the loot: hook never answered for ${THAVERE}`);
    const res = String(await c.eval('window.omw.state.lootTest')), item = String(await c.eval('window.omw.state.lootItem||""'));
    assert.notEqual(res, 'no-corpse', `${label}: no dead ${THAVERE} to loot on this screen`);
    assert.ok(item, `${label}: ${THAVERE}'s body gave nothing (${res})`);
    await ctx.sleep(6_000);
    took[label] = { res, item, n: await countOf(c, item) };
    assert.ok(took[label].n > 0, `${label}: the ${item} looted from ${THAVERE} did not stay in the pack (${res})`);
  }
  ctx.log(`loot: ${JSON.stringify(took)}`);
  const refused = srvEvents(ctx, 'phase.refused').slice(deathAt).filter((e) => ofHer(e) && /^Container/.test(String(e.name)));
  assert.equal(refused.length, 0, `opens/takes of ${THAVERE}'s body were refused: ${JSON.stringify(refused.slice(0, 5))}`);
  ctx.log('ok 4: each killer looted their own copy of the body; nothing was refused');

  noLuaErrors(a, b);
  ctx.log(`PASS: a party that killed ${THAVERE} in a private fight looted her body, each from their own copy`);
}
