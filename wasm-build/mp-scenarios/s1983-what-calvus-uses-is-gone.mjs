// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1983 (OT3-1063 finding 751): WHAT CALVUS SHOOTS AND DRINKS IN A FIGHT IS GONE FROM HIS PACK, ONCE.
// The server keeps a companion's pack and nothing told it what his body used: the arrows were all there after every
// fight, and a potion he had drunk could be taken back and drunk again.
//
// The play (retail Tribunal, the courtyard of the Royal Palace; one player, nobody else is needed):
//   1. A hires him (s1981's lines) and gives him a steel longbow, 12 iron arrows and 3 potions of fire shield.
//   2. A scamp appears beside A (it attacks on sight) and A strikes nothing. He drinks and shoots until it is dead.
//   3. Every arrow and potion the sim peer said he used is off his pack: the share shows what is left, no more, no less.
//   4. A logs in again. He is stood up anew from the pack: still what was left.
//   5. A takes it all back: A holds what they had, less what he used.
// WHY HE DOES IT (openmw's combat AI, aicombataction.cpp; worked out from the retail numbers, not seen): in a fight an
// actor does what rates highest. A fire shield potion rates about 140, wounded or not; the longbow about 25 while the
// enemy cannot reach him; his broadsword about 15. So he drinks them all first and then shoots.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: that he joins A's fight, and those numbers. If he uses nothing the run says "nothing was tested".
// If he only drinks, or only shoots, it says so and the count still has to be right for what he used.
// SEAMS: the 400 gold is a script's AddItem, his things are given by hook and moved by the share: hooks, the scamp is
// placed as a script's PlaceAtPC is (scriptspawn:), A's health.
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Peer (server and Lua) with finding 751. About 8
// minutes. Unrun at commit time. s1983plan.test.ts holds the things and the scamp to the retail data.
import assert from 'node:assert/strict';
import { BOOT, realTables, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { GOLD, STEP, countUntil, give, relogFresh, toughen, waitInCell } from './_journey.mjs';
import { aiProbe, aiProbeUntil, shareHolds as shareOf } from './_companion.mjs';
import { converse, runLine, skipped } from './_trib.mjs';
import { COURT, HIRE, REC, REF } from './s1981-two-hire-the-same-mercenary.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 18 * 60_000;

export const BOW = 'steel longbow', FOE = 'scamp';
export const GIVEN = { 'iron arrow': 12, p_fire_shield_s: 3 };
const FIGHT_MS = 120_000, QUIET_MS = 8_000; // the peer looks every 2 s

const usedSince = (ctx, since) => {
  const sum = Object.fromEntries(Object.keys(GIVEN).map((id) => [id, 0]));
  for (const e of srvEvents(ctx, 'world.follower_used', 1e9)) {
    if (Date.parse(e.ts) < since || !String(e.key).startsWith(`c:${REF}:`)) continue;
    for (const [id, n] of Object.entries(e.used ?? {})) sum[id.toLowerCase()] = (sum[id.toLowerCase()] ?? 0) + n;
  }
  return sum;
};
const words = (o) => Object.entries(o).map(([id, n]) => `${n} x ${id}`).join(', ');

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const boot = { ...BOOT, startCell: COURT };
  let a = await ctx.launchClient('shot-a', '', boot);
  await waitInCell(a, COURT, 180_000, 'A starts in the courtyard');
  await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'A: journal synced');
  await a.waitFor(standingExpr(REC), 60_000, `A sees ${REC}`);

  // --- 1. hired, and armed.
  await runLine(ctx, a, REC, `Player->AddItem ${GOLD} 400`);
  assert.ok(await countUntil(ctx, a, GOLD, (n) => n >= HIRE.price) >= HIRE.price, 'A can pay him');
  await toughen(ctx, a, 2);
  await converse(ctx, a, REC, [{ topic: HIRE.topic, expectInfo: HIRE.offer }, { choice: HIRE.choice, expectInfo: HIRE.taken }], { side: 0 });
  const f = await aiProbeUntil(ctx, a, REC, (s) => /Follow/.test(s) && /player=true/.test(s), 60_000);
  assert.ok(f.ok, `${REC} does not follow A (followprobe: ${f.said})`);
  const had = {};
  for (const [id, n] of Object.entries(GIVEN)) had[id] = await give(ctx, a, id, n);
  await give(ctx, a, BOW);
  const handed = [`share:give:${BOW}`, ...Object.entries(GIVEN).flatMap(([id, n]) => Array(n).fill(`share:give:${id}`))];
  await shareOf(ctx, a, REC, BOW, 0, { act: handed });
  assert.equal(await shareOf(ctx, a, REC, BOW, 1), 1, 'he has the bow');
  for (const [id, n] of Object.entries(GIVEN)) assert.equal(await shareOf(ctx, a, REC, id, n), n, `he has the ${n} x ${id}`);
  await ctx.sleep(5_000);
  const early = usedSince(ctx, 0);
  assert.ok(Object.values(early).every((n) => n === 0), `he used ${words(early)} before any fight`);

  // --- 2. the fight.
  const since = Date.now();
  await a.cmd(`scriptspawn:${FOE}`);
  await a.waitFor(standingExpr(FOE), 60_000, 'the scamp stands beside A');
  let over = false;
  for (const until = Date.now() + FIGHT_MS; !over && Date.now() < until;) { await ctx.sleep(1_000); const r = await rowOf(a, FOE); over = !r || r.dead === true; }
  const ai = over ? '' : await aiProbe(a, REC).catch((e) => e.message);
  let used = usedSince(ctx, since);
  for (let same = Date.now(); Date.now() - same < QUIET_MS;) { await ctx.sleep(1_000); const u = usedSince(ctx, since); if (words(u) !== words(used)) { used = u; same = Date.now(); } }
  ctx.log(`the scamp ${over ? 'is dead' : 'still stands'} after ${Math.round((Date.now() - since) / 1000)} s; he used ${words(used)}`);
  assert.ok(over, `the scamp outlived ${FIGHT_MS / 1000} s of him (${words(used)} used; followprobe: ${ai}): the counts below would move`);
  const [arrow, potion] = Object.keys(GIVEN);
  assert.ok(used[arrow] + used[potion] > 0, `he used nothing: nothing was tested (either he never fought, or the peer says nothing: finding 751)`);
  if (!used[arrow] || !used[potion]) ctx.log(`WARNING: he ${used[arrow] ? 'only shot' : 'only drank'}; the other half of finding 751 was not tested`);

  // --- 3. and 4. what is left, now and when he is stood up again.
  const left = Object.fromEntries(Object.entries(GIVEN).map(([id, n]) => [id, n - used[id]]));
  assert.ok(Object.values(left).every((n) => n >= 0), `more was used than he had: ${words(used)}`);
  const holdsLeft = async (when) => { for (const [id, n] of Object.entries(left)) assert.equal(await shareOf(ctx, a, REC, id, n), n, `${when}: his ${id}, given ${GIVEN[id]}, used ${used[id]}`); };
  await holdsLeft('after the fight');
  a = await relogFresh(ctx, a, 'shot-a', boot);
  await waitInCell(a, COURT, 120_000, 'A is back in the courtyard');
  await a.waitFor(standingExpr(REC), 120_000, `${REC} is with A after the relog`);
  await ctx.sleep(4_000);
  await holdsLeft('after the relog');
  assert.equal(words(usedSince(ctx, since)), words(used), 'he used more while nobody fought');

  // --- 5. back into A's pack.
  await shareOf(ctx, a, REC, arrow, left[arrow], { act: Object.entries(left).flatMap(([id, n]) => Array(n).fill(`share:take:${id}`)) });
  for (const [id, n] of Object.entries(had)) {
    assert.equal(await countUntil(ctx, a, id, (x) => x === n - used[id]), n - used[id], `A's ${id}: had ${n}, he used ${used[id]}`);
    assert.equal(await shareOf(ctx, a, REC, id, 0), 0, `none of the ${id} is left with him`);
  }

  const errs = a.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log(`PASS: he used ${words(used)}, and that and nothing else is gone, through a relog and back in A's pack`);
}
