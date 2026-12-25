// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2190: TWO SWORDS OF ONE KIND (findings 1523 and 1524, both high). One player, two iron sabers, and Khargol gro-Boguk in the Vacant
// Tower of Dagon Fel: 217 health, nothing in his hands, nobody near who calls a guard.
//   152301  The first saber breaks in the fight, the spare is taken in hand: its blows hurt him, and the spare is the one that wears.
//           Before: the body on the sim peer went on with the first of its kind in the pack, the broken one, and no blow did anything.
//   1524    The broken one is repaired with a hammer while the good one is in hand, then the player walks and strikes: it stays
//           repaired, on the page and in the server's record. Before: the figure went onto the good one, or nowhere.
//   152302  The repaired one is taken in hand, straight from the other: now it wears, and the other does not. Before: nobody was told.
//   152303  The page is reloaded: the same one of the two is in the hand. Before: the first one, whichever it was.
// ORDER MATTERS: the saber that breaks is granted first, so it is the first of its kind in the pack.
// JUDGED BY WHICH SABER WEARS (one point for each blow that lands): the peer's "avatar equip push" line has record names only.
// "NOTHING WAS TESTED" IS A FAIL: blows have to land on the peer, he has to live, and the server has to believe the repair (it does
// only with a cause it saw, which is why the hammer loses a use in the same moment: core/stalestates.ts).
// SEAMS (logged): PositionCell, snapto:, more health, Long Blade 100; givecond: and give: for the sabers; wearone: puts one of the two in
// the hand as a click does; mendone: writes what the repair window writes for one use; gvar: has the record written now. REAL: every blow (mouse), the walk, the reload.
// NEEDS retail data, managed peer, TEST_HOOKS=1. Engine and peer with "CL (OT3-2727)" and "CL (OT3-2735)", engine with this commit (its
// three hooks are client Lua). One client, about 7 minutes. Unrun. Pinned to the retail master by server/test/s2190plan.test.ts.
import assert from 'node:assert/strict';
import { pick, reloadPage, storedDocs, toughen } from './_journey.mjs';
import { keepFull, maxHp } from './_bm2.mjs';
import { BOOT, RETAIL, STEP, rowOf, srvEvents } from './_phase.mjs';
import { S, W, armMelee, focus, snapBeside, swingUntil } from './_realfight.mjs';
import { parseHit } from './_sides.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 15 * 60_000;

export const PLACE = 'Dagon Fel, Vacant Tower', MARK = 'khargol gro-boguk';
export const STAND = { x: -2233, y: 156, z: 1152 };
export const SABER = 'iron saber', FULL = 700, HAMMER = 'hammer_repair', MENDED = 500;
const STORY = 'FreedSlavesCounter';
export const BLOWS = { spare: 5, walk: 2, other: 4 };
export const CLAIMS = {
  152301: 'the spare sword fights when the first one is broken',
  1524: 'the repair of the used one of two swords holds',
  152302: 'the other one of two swords taken in hand is the one that fights',
  152303: 'after a reload the same one of two swords is in the hand',
};

/** itemstates:'s answer as conditions, one for each saber, lowest first. */
export const conditions = (text) => (!text || text === 'none' ? [] : String(text).split(';').flatMap((one) => {
  const m = /^(\d+)x([^/]+)\//.exec(one);
  return m ? Array(Number(m[1])).fill(m[2] === 'nil' ? FULL : Math.round(Number(m[2]))) : [];
}).sort((a, b) => a - b));
/** The same of a stored character's record. */
export const stored = (doc) => (doc?.itemStates?.[SABER] ?? []).flatMap((s) => Array(s.n ?? 1).fill(Math.round(s.condition ?? FULL))).sort((a, b) => a - b);

const two = (list, where) => assert.equal(list.length, 2, `${where} has ${list.length} saber(s): nothing was tested`);
/** One judge for each finding. `landed`: blows the peer let land; `lost`: his health; before/after: the record's two conditions. */
export const JUDGE = {
  152301({ landed, lost, before, after }) {
    two(before, 'the record before'); two(after, 'the record after');
    assert.equal(before[0], 0, `the first saber is not broken (${before}): nothing was tested`);
    assert.ok(landed >= 3, `only ${landed} blow(s) landed: nothing was tested`);
    assert.ok(lost > 0, `${landed} blows with the spare landed and he lost no health: the body strikes with the broken one`);
    assert.ok(after[1] <= before[1] - 2, `${landed} blows landed and the spare did not wear (${before} -> ${after})`);
    assert.equal(after[0], 0, `the broken one is at ${after[0]}`);
  },
  1524({ taken, landed, before, record, page }) {
    assert.ok(taken, `the server never had the repaired saber at ${MENDED} (record ${record}): it did not believe the repair, or the body took it back within 2 s; nothing was tested`);
    assert.ok(landed > 0, 'no blow landed after the repair, so the body reported nothing: nothing was tested');
    for (const [where, now] of [['record', record], ['page', page]]) {
      two(now, `the ${where}`);
      assert.equal(now[0], MENDED, `the repair is gone: the ${where} says ${now}, it was repaired to ${MENDED}`);
      assert.ok(now[1] <= before[1] && now[1] >= before[1] - 10, `the good one changed with it: the ${where} says ${now}, it was ${before[1]}`);
    }
  },
  152302({ landed, lost, before, after }) {
    two(before, 'the record before'); two(after, 'the record after');
    assert.ok(landed >= 3, `only ${landed} blow(s) landed: nothing was tested`);
    assert.ok(after[1] >= before[1] - 1, `the saber that is not in the hand wore (${before} -> ${after})`);
    assert.ok(after[0] <= before[0] - 2, `${landed} blows landed and the saber in the hand did not wear (${before} -> ${after})`);
    assert.ok(lost > 0, `${landed} blows landed and he lost no health`);
  },
  152303({ was, now, page }) {
    two(page, 'the page'); // the login put both back
    assert.ok(now !== null, `nothing in the hand after the reload, ${was} before`);
    assert.ok(Math.abs(now - was) <= 2, `the saber at ${was} was in the hand, after the reload it is the one at ${now} (${page})`);
  },
};

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    const a = await v.need('A is in the tower', async () => {
      const c = await ctx.launchClient('swordsman', '', { ...BOOT, startCell: PLACE });
      await c.dismissTour().catch(() => {});
      await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'the peer holds the tower');
      await c.cmd(`snapto:${STAND.x},${STAND.y},${STAND.z + 8}`);
      await c.waitFor(`(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(MARK)}]||{}).dead === false`, 120_000, `A sees ${MARK}`);
      return c;
    });
    const ask = async (cmd, key) => {
      await a.eval(`window.omw.state[${JSON.stringify(key)}] = null; 1`);
      await a.cmd(cmd);
      await a.waitFor(`typeof window.omw.state[${JSON.stringify(key)}] === "string"`, 15_000, `${cmd} is answered`);
      return String(await a.eval(`window.omw.state[${JSON.stringify(key)}]`));
    };
    const onPage = async () => conditions(await ask(`itemstates:${SABER}`, 'itemStates'));
    const inHand = async () => { const m = new RegExp(`^${SABER}/([\\d.]+)$`).exec(await ask('wornis', 'wornIs')); return m ? Math.round(Number(m[1])) : null; };
    // The body's reports wait up to 45 s before they are written to disk; a story global that changes takes them along within 2 s.
    let mark = 0;
    const inRecord = async () => {
      await a.cmd(`gvar:${STORY}:${++mark}`);
      for (const until = Date.now() + 15_000; Date.now() < until; await ctx.sleep(300)) {
        const doc = (await storedDocs(ctx).catch(() => [])).find((d) => pick(d.globals ?? {}, STORY) === mark);
        if (doc) return stored(doc);
      }
      throw new Error(`the server's record was not written in 15 s (${STORY} ${mark}): nothing was tested`);
    };
    /** The record once `ok` holds of it, or as it is after `ms`. */
    const recordWhen = async (ok, ms = 20_000) => {
      let now = await inRecord();
      for (const until = Date.now() + ms; !ok(now) && Date.now() < until;) now = await inRecord();
      return now;
    };
    const target = () => rowOf(a, MARK);
    const peerSaid = () => srvEvents(ctx, 'simpeer.output', 1e9).map((e) => String(e.text ?? ''));
    const landedSince = (n) => peerSaid().slice(n).map(parseHit).filter((h) => h && h.ok && h.victim === MARK && h.by.startsWith('generated:')).length;
    /** Strikes until `done(landed)`; what that did to him. */
    const strike = async (done, maxSwings) => {
      const from = peerSaid().length, hp0 = (await target())?.hp ?? 0;
      const near = await target();
      if (near && !near.dead) await snapBeside(ctx, a, near);
      await swingUntil(ctx, a, target, async () => { const t = await target(); return !t || t.dead || await done(landedSince(from)); }, { budgetMs: 75_000, maxSwings });
      await ctx.sleep(1_500);
      const end = await target();
      return { landed: landedSince(from), lost: hp0 - (end && !end.dead ? end.hp : 0) };
    };
    const wield = async (n) => {
      await a.cmd(`wearone:${SABER}:${n}`);
      await ctx.sleep(1_000);
      const now = await inHand();
      assert.ok(now !== null && Math.abs(now - n) <= 10, `the saber at ${n} is not in the hand (${now}): nothing was tested`);
      await a.cmd('stance:weapon');
      await a.waitFor('window.omw.state.stance === "weapon"', 10_000, 'the saber is drawn');
      await ctx.sleep(3_000); // the server and the body on the peer hear of it
    };

    await v.need('A has the two sabers, the worn one first', async () => {
      maxHp[a.name] = await toughen(ctx, a, 2);
      ctx.log(`SEAM: ${SABER} at condition 1 by givecond:, then a new one by give:`);
      await a.cmd(`givecond:${SABER}:1`);
      await recordWhen((l) => l.length === 1, STEP);
      await a.cmd(`give:${SABER}`);
      const both = await recordWhen((l) => l.length === 2, STEP);
      ctx.log(`  the record: ${both}; the page: ${await onPage()}`);
      assert.deepEqual(both, [1, FULL], 'the record has the two sabers');
    });
    const stop = keepFull(ctx, a);
    try {
      // ------------------------------------------------------------- 1. the first one breaks, the spare takes over
      await v.need('the first saber breaks', async () => {
        await focus(a);
        await a.cmd('setskill:longblade:100');
        await wield(1);
        await strike(async () => (await onPage())[0] === 0, 12);
        const now = await recordWhen((l) => l[0] === 0);
        ctx.log(`  the record: ${now}; the page: ${await onPage()}; in the hand: ${await inHand()}`);
        assert.equal(now[0], 0, `the first saber did not break (${now})`);
      });
      await v.beat([152301], 'the spare', async () => {
        await wield(FULL);
        const before = await inRecord(), hit = await strike((n) => n >= BLOWS.spare, 15);
        const seen = { ...hit, before, after: await recordWhen((l) => l[1] <= before[1] - 2) };
        ctx.log(`  the spare: ${JSON.stringify(seen)}`);
        JUDGE[152301](seen);
      }, { ms: 180_000 });

      // ------------------------------------------------------------- 2. the repair
      await v.beat([1524], 'the repair', async () => {
        await a.cmd(`give:${HAMMER}`);
        await ctx.sleep(6_000); // the hammer is in the record, and the wear of the last blow is everywhere
        const before = await inRecord();
        assert.equal(before[0], 0, `no broken saber to repair (${before}): nothing was tested`);
        ctx.log(`SEAM: one use of ${HAMMER} brings the broken one to ${MENDED} (mendone:)`);
        await a.cmd(`mendone:${SABER}:0:${MENDED}:${HAMMER}`);
        const taken = (await recordWhen((l) => l.includes(MENDED), 15_000)).includes(MENDED);
        for (const until = Date.now() + 10_000; Date.now() < until;) { await a.keyHold(S, 500); await a.keyHold(W, 500); }
        const { landed } = await strike((n) => n >= BLOWS.walk, 8);
        await ctx.sleep(5_000); // two of the body's reports
        const seen = { taken, landed, before, record: await inRecord(), page: await onPage() };
        ctx.log(`  the repair: ${JSON.stringify(seen)}`);
        JUDGE[1524](seen);
      }, { ms: 180_000 });

      // ------------------------------------------------------------- 3. the other one in hand, and the reload
      let held = null;
      await v.beat([152302], 'the other one', async () => {
        const [low, high] = await inRecord();
        assert.ok(low > 20 && high - low > 20, `the two sabers cannot be told apart (${low}, ${high}): nothing was tested`);
        await wield(low);
        held = low;
        const before = await inRecord(), hit = await strike((n) => n >= BLOWS.other, 12);
        const seen = { ...hit, before, after: await recordWhen((l) => l[0] <= before[0] - 2) };
        ctx.log(`  the other one: ${JSON.stringify(seen)}`);
        JUDGE[152302](seen);
      }, { ms: 180_000 });
      if (held === null) v.skip(152303, 'the other saber never came into the hand');
      else {
        await v.beat([152303], 'the reload', async () => {
          await ctx.sleep(5_000);
          const was = await inHand();
          assert.ok(was !== null && Math.abs(was - held) <= 20, `the saber at ${held} is not in the hand before the reload (${was}): nothing was tested`);
          await reloadPage(a);
          let now = null;
          for (const until = Date.now() + 20_000; now === null && Date.now() < until; await ctx.sleep(1_000)) now = await inHand();
          await ctx.sleep(4_000); // the states land after the things
          const seen = { was, now: await inHand(), page: await onPage() };
          ctx.log(`  the reload: ${JSON.stringify(seen)}`);
          JUDGE[152303](seen);
        });
      }
    } finally { await stop(); }
    assert.deepEqual(a.luaErrors(), [], 'no Lua error along the way');
  });
  ctx.log('PASS: s2190');
}
