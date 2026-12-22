// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2159: WHAT A FRIEND'S QUEST STEP AND A TRAINER GIVE THE CHARACTER ITSELF (findings 736 and 738; OT3-2545, OT3-2546). Two friends.
//   1. 738: A trains with Raflod in Arrille's Tradehouse through the real window, and the page is reloaded 0.3 s after
//      the skill rose. Twice. By then the page has told the price (four looks a second), so the skill has to be there
//      too. Before the fix it was told only at a look once a second: lost in about seven of ten such reloads. A session of
//      which nothing at all was kept (a very slow frame) is not judged.
//   2. 736: A brings Piernette Beluelle her bowl (MS_Piernette 100, "Your Mercantile skill has increased by 1"), with B
//      beside. Both have one Mercantile more. Before the fix B had none.
//   3. 736: both reload: still one more each, not two, in the record too.
// SEAMS (logged): A's gold and the bowl by give:, the way to the farmhouse by PositionCell, the stage before by
// quest:. The training, the talk, the topic and both answers are played.
// RETAIL DATA + managed peer + TEST_HOOKS + phase tables (`raises` of phase-quests.json). Needs an engine rebake and a peer
// image with both findings. About 8 minutes expected (two boots, four reloads). Unrun at commit.
import assert from 'node:assert/strict';
import { converse, handOver, scriptMove } from './_contract.mjs';
import { goldOf, openService, stageExpr, talkTo } from './_dialogue.mjs';
import { heldByPeer } from './_dayone.mjs';
import { reloadPage } from './_journey.mjs';
import { stageByHook } from './_mq.mjs';
import { W } from './_realfight.mjs';
import { BOOT, RETAIL, partyUp, realTables } from './_phase.mjs';
import { invCount, markAs, recordUntil, skillOf, storedSkill } from './_systems.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 18 * 60_000;

export const SHOP = "Seyda Neen, Arrille's Tradehouse", TRAINER = 'raflod the braggart', TRAINS = 'mediumarmor';
export const HOME = "Piernette's Farmhouse", WIFE = 'piernette beluelle', WIFE_AT = { x: 5487, y: 5818, z: 14482 };
export const QUEST = 'MS_Piernette', BOWL = 'misc_beluelle_silver_bowl', TOPIC = 'missing silver bowl', THANKS = '28566261832327412815', RAISED = 'mercantile';
const PILES = 12, MA = 2159, MB = 2160;

export const CLAIMS = { 736: 'a friend credited with a quest step gets the skill point of its line, once',
  738: 'a page reloaded the moment a trainer is done keeps the skill with the payment' };
/** What was seen, judged. 738: one training session. 736: each friend's Mercantile before, after the line, and after a reload. */
export const JUDGE = {
  738({ from, rose, after, gold0, gold1 }) {
    assert.equal(rose, from + 1, `the session raised the skill ${from} -> ${rose} before the reload`);
    const paid = gold0 - gold1, got = after - from;
    assert.ok(!(paid > 0 && got === 0), `${paid} gold is gone and the skill is ${after} as before`);
    assert.ok(!(paid <= 0 && got > 0), `the skill came back at ${after} and nothing was paid`);
    assert.ok(got <= 1, `one session, ${got} points`);
    return got === 1; // false: the reload came before the first word of it, and proves nothing
  },
  736(friends) {
    for (const [who, f] of Object.entries(friends)) {
      assert.equal(f.line, f.before + 1, `${who}'s Mercantile went ${f.before} -> ${f.line} with the line`);
      assert.equal(f.reload, f.before + 1, `${who}'s Mercantile is ${f.reload} after a reload, not ${f.before + 1}`);
      assert.equal(f.stored, f.before + 1, `${who}'s record says ${f.stored}, not ${f.before + 1}`);
    }
  },
};

const settled = (c) => c.waitFor('window.omw.state.outboxDepth === undefined || window.omw.state.outboxDepth === "0"', 30_000, `the server has all ${c.name} said`);
/** Resolves inside the page 0.3 s after the session is done, so the reload is not late by a poll. */
const whenTrained = (seq) => `new Promise((ok) => { const end = Date.now() + 45000, t = setInterval(() => {
  const r = JSON.parse(window.omw.state.bot || 'null');
  if ((r && r.seq > ${seq} && /^bot:train:/.test(r.cmd)) || Date.now() > end) { clearInterval(t); window.__omwAllowLeave = true; setTimeout(() => ok(JSON.stringify(r)), 300); } }, 4); })`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!realTables()) { ctx.log('SKIP: no phase tables (what a line raises comes from the scanner)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    const [a, b] = await v.need('both in the Tradehouse, A with gold', async () => {
      const boot = { ...BOOT, startCell: SHOP };
      const pair = [await ctx.launchClient('bowl-a', '', boot), await ctx.launchClient('bowl-b', '', boot)];
      for (const [c, m] of [[pair[0], MA], [pair[1], MB]]) {
        await c.waitFor('window.omw.state.journalSynced === "true"', 60_000, `${c.name}: the journal is there`);
        await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name} is settled`);
        await markAs(c, m);
        await heldByPeer(c, SHOP);
      }
      await handOver(ctx, pair[0], 'gold_100', PILES, 'fees');
      await pair[0].waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(TRAINER)}]`, 120_000, 'the trainer is there');
      await settled(pair[0]);
      return pair;
    });

    for (const n of [1, 2]) try {
      const from = await skillOf(a, TRAINS), gold0 = await goldOf(a);
      await settled(a);
      await ctx.sleep(2_500); // the pack as it is now has been declared
      await talkTo(ctx, a, TRAINER);
      await openService(a, 'Training');
      const seq = Number(await a.eval('(JSON.parse(window.omw.state.bot||"null")||{}).seq||0'));
      const done = a.evalAsync(whenTrained(seq));
      await a.cmd(`bot:train:${TRAINS}`);
      const r = JSON.parse(await done);
      await reloadPage(a);
      assert.ok(r?.ok, `the training window said ${r?.result}`);
      await ctx.sleep(4_000); // the pack and the numbers of the record are on the body
      const seen = { from, rose: Number(r.to), after: await skillOf(a, TRAINS), gold0, gold1: await goldOf(a) };
      ctx.log(`  session ${n}: ${JSON.stringify(seen)}`);
      if (JUDGE[738](seen)) v.ok(738, `session ${n}`); else v.skip(738, `session ${n}: the reload came before the page had told anything`);
    } catch (e) { v.fail(738, `session ${n}: ${String(e?.message ?? e).split('\n')[0]}`); }

    await v.need('both in the farmhouse, in one party, A with the bowl', async () => {
      await partyUp(ctx, a, [[b, 'bowl-b']]);
      for (const [c, dx] of [[a, 90], [b, -110]]) {
        await scriptMove(ctx, c, c === a ? TRAINER : 'arrille', `Player->PositionCell ${WIFE_AT.x + dx} ${WIFE_AT.y + 60} ${WIFE_AT.z} 0 "${HOME}"`, /piernette's farmhouse/i, 'in the farmhouse');
        await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(WIFE)}]`, 60_000, `${c.name} sees Piernette`);
        await heldByPeer(c, HOME);
      }
      await handOver(ctx, a, BOWL, 1, 'found in Ulummusa');
      for (const c of [a, b]) {
        await stageByHook(ctx, c, QUEST, 10, 'Ygfa told them');
        await settled(c);
      }
    });
    const seen = {};
    await v.beat([736], 'the bowl is handed back: a skill point for each, once', async () => {
      const both = [['A', a, MA], ['B', b, MB]];
      for (const [who, c] of both) seen[who] = { before: await skillOf(c, RAISED) };
      for (const c of [a, b]) await c.keyHold(W, 250); // the party credits who is at the keys
      await converse(ctx, a, WIFE, [{ topic: TOPIC }, { choice: 1 }, { choice: 3, expectInfo: THANKS }]);
      for (const [who, c] of both) {
        await c.waitFor(stageExpr(QUEST, 100), 30_000, `${who} has ${QUEST} 100`);
        await ctx.sleep(2_000);
        seen[who].line = await skillOf(c, RAISED);
      }
      await ctx.sleep(12_000); // past the ten seconds in which the server still adds it to an older number
      for (const [who, c, m] of both) {
        await reloadPage(c);
        await ctx.sleep(4_000);
        seen[who].reload = await skillOf(c, RAISED);
        seen[who].stored = storedSkill(await recordUntil(ctx, m, (d) => storedSkill(d, RAISED) === seen[who].before + 1, 15_000), RAISED);
      }
      ctx.log(`  ${JSON.stringify(seen)}`);
      JUDGE[736](seen);
      assert.equal(invCount(await recordUntil(ctx, MA, (d) => invCount(d, BOWL) === 0, 15_000), BOWL), 0, 'the bowl is hers');
    }, { ms: 420_000 });
    assert.deepEqual([...a.luaErrors(), ...b.luaErrors()], [], 'no Lua error');
  });
}
