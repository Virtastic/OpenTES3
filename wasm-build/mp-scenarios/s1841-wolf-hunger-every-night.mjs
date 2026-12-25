// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1841: A WEREWOLF FEEDS EVERY NIGHT. Finding 590 (OT3-1910). Bloodmoon's WereChangeScript takes the
// hunger off as soon as GetWerewolfKills is not 0, and the engine counts from 0 at every change into the
// wolf. The server kept the highest count it had ever seen and handed it back four times a second, so after
// one kill, ever, every later night began fed.
//
// What it proves (one player in Seyda Neen, the sim peer holding the street; s621 is the same-night half):
//   1. A turns (the night script's own instruction) and kills a peaceful townsperson as the wolf: the
//      stored record counts it.
//   2. A turns back and then into the wolf again: the stored count is gone and stays gone for 20 s of the
//      new night, while the peer's avatar goes on reporting.
//   3. A second kill counts again.
// NOT PROVEN HERE: the owner engine's own count and the hunger script's messages (no page mirror reads
// them). The count sent to the owner is unit-tested (wolfkillsnight.test.ts).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: as s621 (the hitn: blow goes through Npc::onHit with A's avatar
// as the attacker; the form is on the avatar 8 s after the change).
// RETAIL DATA + sim peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, PEACEFUL, RETAIL, SEYDA, FARGOTH, STEP, deadOrGoneExpr, hitUntil, pickShared } from './_phase.mjs';
import { storedDocs, toughen } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';

const killsOf = (d) => Number(d?.stats?.werewolfKills ?? 0);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('wn-a', '', BOOT);
  await a.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A puppeted the cell actors (the peer holds Seyda Neen)');
  await a.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', 120_000, 'A: the cell has a holder');
  await toughen(ctx, a, 4); // two nights among the guards of the town

  const mostKills = async () => (await storedDocs(ctx)).reduce((m, d) => Math.max(m, killsOf(d)), 0);
  const isWolf = async () => (await storedDocs(ctx)).some((d) => d?.appearance?.isWerewolf === true);
  async function form(wolf) {
    await a.cmd(`mwscript:${FARGOTH.id}:Player->${wolf ? 'BecomeWerewolf' : 'UndoWerewolf'}`);
    for (const until = Date.now() + STEP; (await isWolf()) !== wolf; await ctx.sleep(1_000)) {
      assert.ok(Date.now() < until, `the stored look never became ${wolf ? 'the wolf' : 'the man'}`);
    }
    await ctx.sleep(8_000); // the form on the peer's avatar
  }
  async function killOne(what) {
    const X = await pickShared(ctx, [a], PEACEFUL);
    const n = await hitUntil(ctx, a, X, deadOrGoneExpr(X), { dmg: 60, budgetMs: 120_000 });
    assert.ok(n >= 0, `"${X}" never died on A's screen after 120 s of hits`);
    let kills = 0;
    for (const until = Date.now() + 60_000; Date.now() < until && kills < 1; await ctx.sleep(1_000)) kills = await mostKills();
    assert.ok(kills >= 1, `60 s after ${what} the record counts no kill`);
    ctx.log(`ok: ${what}: "${X}" is dead and the record counts ${kills}`);
  }

  // --- 1. the first night.
  await form(true);
  assert.equal(await mostKills(), 0, 'the first night did not begin at 0');
  await killOne('the first night\'s kill');

  // --- 2. day, and the second night.
  await form(false);
  await form(true);
  for (const until = Date.now() + 20_000; Date.now() < until; await ctx.sleep(2_000)) {
    assert.equal(await mostKills(), 0, "last night's kill is counted in the new night: the wolf begins it fed");
  }
  ctx.log('ok: the second night began, and stayed, at 0 kills');

  // --- 3. tonight's prey counts.
  await killOne('the second night\'s kill');
  const errs = a.luaErrors();
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  ctx.log('PASS: each night counts its own kills');
}
