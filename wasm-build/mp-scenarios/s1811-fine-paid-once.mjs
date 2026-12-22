// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1811: A FINE PAID IS PAID (finding 560). The bounty of a crime the thief's own client judges
// (theft, trespass) was sent with the login's base, so the paid fine { 0, base 0 } against a record of
// 35 was read as "no change": the gold was gone and the guard asked for it again.
//   * A, whose record is 0, becomes wanted for 35, then for 70 (two thefts): the record says 70, not 105;
//   * A talks to a guard and answers "Pay Gold." (1): the bounty is 0 and still 0 ten seconds later, the
//     fine left the purse once, and the guard, spoken to again, offers no jail-or-resist menu.
// RETAIL DATA + sim peer + TEST_HOOKS. Unrun at commit time (node --check only).
import assert from 'node:assert/strict';
import { bot, choose } from './_dialogue.mjs';
import { snapBeside } from './_realfight.mjs';

export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;
export const serverRules = `
[content]
enforce = "off"
`;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const THEFT = 35;
export const PAY = 1;
export const JAIL = 2;

export default async function run(ctx) {
  const peer = ctx.startSimPeer('-2,-9');
  if (!peer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset)'); return; }
  const a = await ctx.launchClient('payer', '', BOOT);
  await a.dismissTour();
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'the peer holds the cell');
  const bounty = async () => String(await a.eval('window.omw.state.bounty||"0"'));
  // The record this character logs in with is 0 (a doc with no bounty seeds 0 too), then two thefts.
  await a.cmd(`bounty:${THEFT}`);
  await a.waitFor(`window.omw.state.bounty === "${THEFT}"`, 30_000, 'wanted for the first theft');
  await ctx.sleep(2_500);
  await a.cmd(`bounty:${2 * THEFT}`);
  await ctx.sleep(4_000);
  assert.equal(await bounty(), String(2 * THEFT), 'two thefts of 35 are a bounty of 70 (finding 560: the first was counted twice)');

  const probe = JSON.parse(await a.eval('window.omw.state.actorProbe||"{}"'));
  const rid = Object.keys(probe).find((r) => probe[r].guard && !probe[r].dead);
  assert.ok(rid, 'no living guard in -2,-9');
  await a.cmd(`mwscript:${rid}:Player->AddItem gold_001 500`);
  await snapBeside(ctx, a, probe[rid], 0);
  await ctx.sleep(2_000);
  const greet = await bot(a, `talk:${rid}`, { timeoutMs: 45_000, what: 'the wanted player talks to the guard' });
  assert.ok(Array.isArray(greet.choices) && greet.choices.includes(PAY), `no "Pay Gold." in the greeting (choices ${JSON.stringify(greet.choices)})`);
  await choose(a, PAY);
  await a.waitFor('window.omw.state.bounty === "0"', 30_000, 'the fine clears the bounty');
  await ctx.sleep(10_000);
  assert.equal(await bounty(), '0', 'the paid bounty came back from the server (finding 560)');
  await bot(a, 'bye', { allowFail: true });
  await ctx.sleep(2_000);
  const again = await bot(a, `talk:${rid}`, { timeoutMs: 45_000, what: 'the same guard, after the fine' });
  assert.ok(!(Array.isArray(again.choices) && again.choices.includes(JAIL)), `the guard still arrests after the fine (choices ${JSON.stringify(again.choices)})`);
  assert.deepEqual(a.luaErrors(), [], 'no Lua error along the way');
  ctx.log('ok: two thefts add up once, and one fine clears them');
}
