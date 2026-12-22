// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1891: A SLAVE BOUGHT AND FREED, BY TWO STRANGERS, THE SAME SLAVE (findings 640 and 641, OT3-1957
// and OT3-1959). Freeing slaves has no journal entry: it is a counter (FreedSlavesCounter) that the
// Twin Lamps ask for later. Read from Morrowind.esm (pinned by server/test/s1891plan.test.ts):
//   - Savile Imayn stands outside at Tel Aruhn (15,5) and sells the slaves of the pit, "Tel Aruhn,
//     Underground", by name. Topic "ciralinde": 536523139115938165 (choice 1 buy), choice 1 with 1000
//     drakes: 100781054114564566 (his ciralindeBought 1, the gold, `"Ciralinde"->PositionCell 1030
//     -2660 180` in the pit's hall, `Set "Ciralinde".slaveStatus to 2`). Asked again: 82913059060309922.
//   - "go free" to a slave at slaveStatus 2 (choice 1): slaveStatus 3, FreedSlavesCounter + 1.
//     slaveScript then Disables her on the next cell change.
// What it proves:
//   1. A buys Ciralinde. In A's pit she waits at the hall; in B's (a stranger who bought nothing) she is
//      still in her pen, and Savile still offers her to B.
//   2. B buys the same slave: its own 1000 drakes, and she waits at the hall for B too.
//   3. A frees her (A's counter + 1, B's not) and changes cells: she is gone for A and stands for B.
//   4. Both relog. A: still gone, and Savile says "already bought". B, who bought and did not free her
//      yet: she still knows B owns her (finding 640: she was back to "I cannot be freed without the
//      key", 1000 drakes gone) and B frees her: B's counter + 1.
//   5. The stored records hold each one's own counter.
// THE HOOKS: mwscript: AddItem (the 1000 drakes: SEAM, not earned) and Position/PositionCell (the walk
// through the door beside Savile: SEAM), topic: when not offered (converse), gvar: (the counters start
// at 60 and 80, so the two stored records can be told apart; the counter itself is what is judged).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a static of the hall answers the mwscript: hook as the
// anchor for the way out; a bought slave who follows is still within talkTo's reach after a relog.
// RETAIL DATA + managed peer + TEST_HOOKS (bot:, mwscript:, gvar:). Unrun at commit time. Needs an
// engine with finding 499's client half and a peer with the tables of findings 640 and 641.
import assert from 'node:assert/strict';
import { goldOf } from './_dialogue.mjs';
import { hasExpr, pick, relogFresh } from './_journey.mjs';
import { BOOT, RETAIL, probeAll, standingExpr } from './_phase.mjs';
import { scriptMove } from './_contract.mjs';
import { MARK, converse, findings, seam, stored } from './_trib.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const MARKET = '15,5';
export const PIT = 'Tel Aruhn, Underground';
export const SAVILE = 'savile imayn';
export const SLAVE = 'ciralinde';
export const PRICE = 1000;
/** Where the sale puts her, her own pen, and the two ends of the door beside Savile. */
export const AT = { hall: { x: 1030, y: -2660 }, pen: { x: -416, y: -2119 }, inside: { x: 1030, y: -3217, z: 313 }, outside: { x: 123751, y: 48182, z: 923 } };
/** A static in the pit's hall, the anchor of the way out (she herself is Disabled for A by then). */
export const HALL_STATIC = 'in_t_l_hall_01';
export const INFO = {
  offer: '536523139115938165', bought: '100781054114564566', already: '82913059060309922',
  free: ['31183117942325532704', '306708653098526208'], freed: ['2615847683142510678', '57342934926223481'],
};
/** FreedSlavesCounter before the scenario. */
export const START = { a: 60, b: 80 };

const pitRe = new RegExp(`^${PIT}$`, 'i');
const intoPit = (ctx, c) => {
  seam(ctx, c, 'into the pit by PositionCell to the arrival spot of the door beside Savile');
  return scriptMove(ctx, c, SAVILE, `Player->PositionCell ${AT.inside.x} ${AT.inside.y} ${AT.inside.z} 0 "${PIT}"`, pitRe, 'down in the pit');
};
const outOfPit = (ctx, c) => {
  seam(ctx, c, "out of the pit by Position to the same door's outer side");
  return scriptMove(ctx, c, HALL_STATIC, `Player->Position ${AT.outside.x} ${AT.outside.y} ${AT.outside.z} 0`, /^15,5$/, 'back beside Savile');
};

/** 'hall' or 'pen': the spot she stands nearer to on this screen; null when she is not on it. */
async function whereIsShe(c) {
  const r = (await probeAll(c))[SLAVE];
  if (!r || r.dead) return null;
  const d = (p) => Math.hypot(r.x - p.x, r.y - p.y);
  return d(AT.hall) < d(AT.pen) ? 'hall' : 'pen';
}
const seesHer = (c, ms = 90_000) => c.waitFor(standingExpr(SLAVE), ms, 'she stands').then(() => true, () => false);
const freedCount = async (c) => pick(JSON.parse(await c.eval('window.omw.state.globalVars||"{}"')), MARK) ?? 0;

async function buyHer(ctx, f, c, side) {
  const had = await goldOf(c);
  seam(ctx, c, `${PRICE} drakes by Player->AddItem (mwscript: hook): the price is not earned`);
  await c.cmd(`mwscript:${SAVILE}:Player->AddItem gold_001 ${PRICE}`);
  for (const until = Date.now() + 30_000; (await goldOf(c)) < had + PRICE && Date.now() < until;) await ctx.sleep(1_000);
  assert.equal(await goldOf(c), had + PRICE, `${c.name}: the ${PRICE} drakes never reached the pack`);
  await converse(ctx, c, SAVILE, [{ topic: SLAVE, expectInfo: INFO.offer }, { choice: 1, expectInfo: INFO.bought }], { side });
  await ctx.sleep(3_000);
  if ((await goldOf(c)) !== had) f.add(`${c.name} holds ${await goldOf(c)} drakes after the sale, ${had} expected`);
}
async function freeHer(ctx, c, before) {
  await converse(ctx, c, SLAVE, [{ topic: 'go free', expectInfo: INFO.free }, { choice: 1, expectInfo: INFO.freed }]);
  await c.waitFor(hasExpr('globalVars', MARK, before + 1), 30_000, `${c.name}: ${MARK} did not go ${before} -> ${before + 1}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(MARKET)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  const boot = { ...BOOT, startCell: MARKET };
  let a = await ctx.launchClient('bs-a', '', boot);
  let b = await ctx.launchClient('bs-b', '', boot);
  for (const [c, n] of [[a, START.a], [b, START.b]]) {
    await c.waitFor('window.omw.state.journalSynced === "true"', 60_000, `${c.name}: journal synced`);
    await c.waitFor(standingExpr(SAVILE), 180_000, `${c.name} sees Savile Imayn on ${MARKET}`);
    await c.cmd(`gvar:${MARK}:${n}`);
    await c.waitFor(hasExpr('globalVars', MARK, n), 30_000, `${c.name}: ${MARK} starts at ${n}`);
  }

  // --- 1. A buys her; B, who bought nothing, finds her in the pen and still for sale.
  await buyHer(ctx, f, a, 0);
  await intoPit(ctx, a);
  await intoPit(ctx, b);
  assert.ok(await seesHer(a), 'A does not see Ciralinde in the pit after buying her');
  if (!(await seesHer(b))) f.add("B, who bought nothing, does not see Ciralinde after A's purchase");
  await ctx.sleep(5_000);
  if ((await whereIsShe(a)) !== 'hall') f.add(`A bought Ciralinde and she is not at the hall (${await whereIsShe(a)})`);
  if ((await whereIsShe(b)) === 'hall') f.add("A's purchase moved B's Ciralinde out of her pen");
  await outOfPit(ctx, b);
  await b.waitFor(standingExpr(SAVILE), 90_000, 'B sees Savile again');

  // --- 2. B buys the same slave (buyHer fails when Savile answers "already bought").
  await buyHer(ctx, f, b, Math.PI);
  await intoPit(ctx, b);
  assert.ok(await seesHer(b), 'B does not see Ciralinde in the pit after buying her');
  await ctx.sleep(5_000);
  if ((await whereIsShe(b)) !== 'hall') f.add(`B bought Ciralinde and she is not at the hall (${await whereIsShe(b)})`);
  ctx.log('ok: A and B each bought Ciralinde with their own drakes');

  // --- 3. A frees her and changes cells: gone for A alone.
  await freeHer(ctx, a, START.a);
  await outOfPit(ctx, a);
  await ctx.sleep(3_000);
  await intoPit(ctx, a);
  await ctx.sleep(10_000);
  if (await a.eval(standingExpr(SLAVE))) f.add('the slave A freed still stands in the pit for A after a cell change');
  if (!(await b.eval(standingExpr(SLAVE)))) f.add("the slave A freed is gone for B, who owns its own (finding 641)");
  if ((await freedCount(b)) !== START.b) f.add(`A's deed moved B's ${MARK} to ${await freedCount(b)}`);
  ctx.log("ok: A freed her; B's world was looked at");

  // --- 4. Both relog.
  await ctx.sleep(6_000);
  a = await relogFresh(ctx, a, 'bs-a', boot);
  b = await relogFresh(ctx, b, 'bs-b', boot);
  await ctx.sleep(10_000);
  if (await a.eval(standingExpr(SLAVE))) f.add('the slave A freed is back for A after the relog');
  if ((await freedCount(a)) !== START.a + 1) f.add(`A's ${MARK} reads ${await freedCount(a)} after the relog, ${START.a + 1} expected`);
  if (!(await seesHer(b))) f.add('the slave B bought is not there after B relogged');
  else await freeHer(ctx, b, START.b).then(() => ctx.log('ok: B freed the slave it bought before the relog'), (e) => f.add(`B relogged with a bought slave and could not free her (finding 640): ${e.message}`));
  await outOfPit(ctx, a);
  await a.waitFor(standingExpr(SAVILE), 90_000, 'A sees Savile again');
  await converse(ctx, a, SAVILE, [{ topic: SLAVE, expectInfo: INFO.already }]).catch((e) => f.add(`Savile forgot A's purchase: ${e.message}`));

  // --- 5. The records.
  await ctx.sleep(6_000);
  for (const [who, n] of [['A', START.a + 1], ['B', START.b + 1]]) await stored(ctx, n).catch(() => f.add(`no stored record has ${MARK} = ${n} (${who})`));
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('one slave, bought and freed by two strangers');
  ctx.log("PASS: A and B each bought and freed the same slave: her place, her owner and the count are each character's own, through a relog");
}
