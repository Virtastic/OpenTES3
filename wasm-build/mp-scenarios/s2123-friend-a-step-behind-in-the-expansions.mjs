// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2123: A FRIEND A STEP BEHIND, OR ON THE OTHER SIDE, IN TRIBUNAL AND BLOODMOON (findings 1273, 1271, 1272). One party of two in
// Fort Frostmoth, one verdict line each:
//   1273. A (CO_9a 70) kills Hroldar in front of the gate while B, who has not heard him yet (10), strikes nothing. A has 80. B
//         leaves the party and the place, comes back, and Hroldar stands there and speaks (20).
//   1271. TR_Champion 80 credited to B, who was not there when Karrod went down: B's KarrodBeaten is A's 2, not 0 (at 0 both
//         doors of Helseth's throne room are barred to them; the doors are not tried here).
//   1272. CO_10 100 is said to Falco's side (ColonySide 1) only: B, on Carnius's side, stays at 90.
// Then, in the shrine, a party again. Each part is judged by itself: a page that is gone is opened again before the next one.
//   What the leader does that is not the friend's, both on the same stage before:
//   1851. A breaks the vow of silence (TT_SanctusShrine 70); B's vow holds (20).
//   1854. A reports the guards to Falco (CO_11 60); B, who is Carnius's, has reported nobody (50).
//   1853. somebody of the Dissapla mine died for A (FG_DissaplaMine 110); B's contract goes on (70).
//   1857. A lies to Trebonius about Ranis (MG_SpyCatch 110); B has said nothing (80).
//   1856. B has brought Hannat home (MS_Hannat 60); A set out later and lost him on the way (110). B's thanks from his father are still to come.
//   1620. A hands Tarer's book in (MS_Apologies 10). B gets the stage, not the two potions: B still holds a book to be paid for.
//         B's own way to Trebonius is not played.
//   A step taken while a page is away:
//   1560. B's page is closed, A takes two steps (FG_RatHunt 50, 100). B is back and has both, with the key of the first, once.
//   1561. A's line is dead as A takes a step (MS_Lookout 20) and the page is loaded again: A has it, and B beside A as well.
//   1562. last, for nothing after it can be trusted: the server stops and starts, A is back first and takes a step (DA_Azura 20);
//         B's page is opened later and has it.
//   1563. in the same part: B was handed the lead before the stop and stays away for more than the two minutes a leader may be away,
//         counted from A's return. Whoever was playing as the server stopped has ten to load their page: B still leads, for A at the end
//         of the wait and for B when they are back. NOT JUDGED when the lead was not B's, or B was not written down as playing. About 100 s.
// SEAMS (logged): every stage and global before the checks (quest:, gvar:), toughen, hitn: blows, the bounty cleared, the trips
// (PositionCell, Position).
// ASSUMPTION ONLY A REAL RUN CAN CONFIRM: the garrison may turn on A for the murder; A is toughened and the bounty is cleared.
// Pinned to the retail masters by server/test/s2123plan.test.ts. RETAIL DATA with Bloodmoon + phase tables + managed peer +
// TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, countUntil, give, globalOf, joinFresh, toughen } from './_journey.mjs';
import { converse } from './_contract.mjs';
import { cellOf } from './_dayone.mjs';
import { clearWindows } from './_dialogue.mjs';
import { STEP, deadOrGoneExpr, killUntil, memberAcct, partyUp, srvEvents, standingExpr, waitSrv } from './_phase.mjs';
import { goInto, goOut } from './_solstheim.mjs';
import { MARKS, globalByHook, pair, reaches, skipped, stageByHook, stageNow, stageWithin, stored, storedHas } from './_trib.mjs';
import { deadLineAt } from './_deadline.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000; // expected: 11 to 13 min (the first three took 2.7 on 60271e3a); it counts from the first boot
export const HROLDAR = 'hroldar the strange_b', GREETS = '114270181938618692';
export const SHRINE = 'Fort Frostmoth, Imperial Cult Shrine', FORT = '-22,17';
/** What the trips are run on: Carnius in the shrine, the frame of the fort's gate outside. */
export const VIA = { in: 'carnius magius', out: 'ex_imp_kdoorframe_01' };
export const AT = { shrine: { x: 3504, y: 4553, z: 16407 }, a: { x: -174876, y: 143116, z: 960 }, b: { x: -175026, y: 143216, z: 960 } };
/** What A does and B does not get: finding, quest, where B is, what A writes, the server's reason, what it is; where A is, if not beside B. */
export const HELD = [
  [1851, 'tt_sanctusshrine', 20, 70, 'quest.party_credit_slip', 'A broke the vow of silence'],
  [1854, 'co_11', 50, 60, 'quest.party_credit_side', 'A reported the guards to Falco'],
  [1853, 'fg_dissaplamine', 70, 110, 'quest.party_credit_choice', "somebody of the Dissapla mine died in A's story"],
  [1857, 'mg_spycatch', 80, 110, 'quest.party_credit_slip', 'A told Trebonius that Ranis is the spy'],
  [1856, 'ms_hannat', 60, 110, 'quest.party_credit_road', 'A lost Hannat on the way', 50],
];
/** What A takes while a page is away and B gets: quest, where both are, A's steps. */
export const TAKEN = { 1560: ['fg_rathunt', 10, [50, 100]], 1561: ['ms_lookout', 10, [20]], 1562: ['da_azura', 10, [20]] };
/** [limits] partyLeadGraceSec as the server has it by itself, and what the wait of 1563 adds: its pass runs every 2 s. */
export const LEAD_GRACE_MS = 120_000, LEAD_WAIT_MS = LEAD_GRACE_MS + 8_000;
export const RATKEY = 'key_drarayne_thelas';
export const APOLOGIES = { quest: 'ms_apologies', from: 5, to: 10, book: 'bk_aedra_tarer_unique', pay: ['p_cure_common_unique', 'p_levitation_e'] };
export const CLAIMS = {
  1273: 'the friend who had not heard Hroldar yet still can, after the leader killed him',
  1271: 'the friend credited past the duel has the end of the duel too',
  1272: "the friend on the other side of Raven Rock keeps to that side's stage",
  1851: "the leader's broken vow is not the friend's",
  1854: "the guards reported to one side's man are not reported by the friend on the other side",
  1853: "a death in the leader's story does not end the friend's contract",
  1857: "the leader's lie about Ranis is not the friend's word",
  1856: 'the friend who has brought Hannat home is not moved onto the road where he died',
  1620: 'the friend who still has a book to hand in is not paid with the credit as well',
  1560: 'the friend whose page was away has the two steps taken meanwhile',
  1561: 'a step the leader took on a dead line counts for the friend beside them once the page is back',
  1563: 'the leader whose page loads for longer than two minutes after a restart of the server still leads',
  1562: 'the friend who is back later than the leader after a restart of the server has the step taken meanwhile',
};
const low = (s) => String(s ?? '').toLowerCase();

/** The part could not be put to the test: neither a pass nor a fail. */
class Unjudged extends Error {}
const setup = async (what, fn) => { try { return await fn(); } catch (e) { throw new Unjudged(`${what}: ${String(e?.message ?? e).split('\n')[0]}`); } };
const partySizeExpr = (n) => `(JSON.parse(window.omw.state.party||'{}').members||[]).length === ${n}`;

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    let { a, b, boot } = await v.need('two players in the fort', () => pair(ctx, 'xp', SHRINE));
    // Everything before the party, or each stage would be credited to the other.
    await v.need('Hroldar before the gate', async () => {
      await Promise.all([toughen(ctx, a, 4), toughen(ctx, b, 4)]);
      for (const c of [a, b]) {
        await stageByHook(ctx, c, 'co_9a', 10, 'Carnius sends them to the messenger');
        await stageByHook(ctx, c, 'tr_champion', 70, "Karrod's duel");
        await globalByHook(ctx, c, 'karrodfightstart', 3, 'the duel is on');
        await stageByHook(ctx, c, 'co_10', 90, 'the roots of Raven Rock');
        await globalByHook(ctx, c, 'colonyside', c === a ? 1 : 2, c === a ? "Falco's side" : "Carnius's side");
      }
      await globalByHook(ctx, a, 'karrodbeaten', 2, 'only A saw Karrod give up');
      await goOut(ctx, a, VIA.in, AT.a, FORT);
      await goOut(ctx, b, VIA.in, AT.b, FORT);
      for (const c of [a, b]) await c.waitFor(standingExpr(HROLDAR), 120_000, `${c.name} sees ${HROLDAR} by the gate`);
      await stageByHook(ctx, a, 'co_9a', 70, 'the note is handed over');
      await partyUp(ctx, a, [[b, 'xp-b']]);
    });

    await v.beat([1271], 'TR_Champion 80 beside the friend', async () => {
      await stageByHook(ctx, a, 'tr_champion', 80, "Helseth's word after the duel");
      await reaches(b, 'tr_champion', 80, 'party credit');
      for (const until = Date.now() + STEP; Number(await globalOf(b, 'karrodbeaten')) !== 2 && Date.now() < until;) await ctx.sleep(500);
      assert.equal(Number(await globalOf(b, 'karrodbeaten')), 2, "B's KarrodBeaten: at 0 the throne room is barred to them");
    });
    await v.beat([1272], 'CO_10 100 beside a friend on the other side', async () => {
      const n = srvEvents(ctx, 'quest.party_credit_side').length;
      await stageByHook(ctx, a, 'co_10', 100, "Falco's thanks");
      assert.equal(await stageWithin(b, 'co_10', 100, 10_000), false, "B was moved along Falco's side");
      assert.equal(await stageNow(b, 'co_10'), 90, "B's CO_10");
      assert.ok(srvEvents(ctx, 'quest.party_credit_side').length > n, 'the server logged no quest.party_credit_side: B was passed over for another reason');
    });

    // Not a need: without the kill 1273 is not judged, and the parts after it still are.
    const fell = await setup('Hroldar killed by A', async () => {
      const k = await killUntil(ctx, a, HROLDAR, { dmg: 400, every: 1_500, budgetMs: 120_000 });
      assert.ok(k.n >= 0, `A never killed ${HROLDAR} (${k.how}${k.why ? `: ${k.why}` : ''})`);
      await a.cmd('bounty:0');
      await clearWindows(ctx, a, "a guard's arrest").catch(() => {});
      await a.cmd('bounty:0');
      await reaches(a, 'co_9a', 80, `${HROLDAR}'s death script`);
    }).then(() => true, (e) => { v.skip(1273, e.message); return false; });
    if (fell) await v.beat([1273], 'back at the gate, alone', async () => {
      await b.waitFor(deadOrGoneExpr(HROLDAR), STEP, `${HROLDAR} stands on B's screen beside A, in whose world he is dead`);
      assert.equal(await stageNow(b, 'co_9a'), 10, "B's CO_9a after A's kill");
      await b.cmd('social:PartyLeave:');
      await b.waitFor(partySizeExpr(0), STEP, 'B is still in the party after PartyLeave');
      await goInto(ctx, b, VIA.out, SHRINE, AT.shrine);
      await ctx.sleep(8_000); // the server's 2 s pass takes the death back once B is out of the place
      await goOut(ctx, b, VIA.in, AT.b, FORT);
      await b.waitFor(standingExpr(HROLDAR), 60_000, `B lost ${HROLDAR} to A's kill`);
      await converse(ctx, b, HROLDAR, [{ greets: GREETS }]);
      await reaches(b, 'co_9a', 20, `${HROLDAR}'s greeting (INFO ${GREETS})`);
      if ((await cellOf(a)) !== FORT) ctx.log('A was not there to look: whether Hroldar is still dead for A is not judged');
      else assert.ok(await a.eval(deadOrGoneExpr(HROLDAR)), `${HROLDAR} stands again on A's screen: A's own kill was undone`);
    });

    // --- in the shrine, a party again.
    const lua = [];
    const shut = async (c) => { lua.push(...c.luaErrors()); await c.close(); };
    const alive = (c) => Promise.race([c.eval('window.omw.state.state'), ctx.sleep(10_000)]).then((s) => s === 'Joined', () => false);
    const back = async (c, label) => {
      ctx.log(`${label}'s page does not answer or is not in the world: opened again`);
      await shut(c).catch(() => {});
      return await joinFresh(ctx, label, boot);
    };
    const together = async () => {
      if (!(await alive(a))) a = await back(a, 'xp-a');
      if (!(await alive(b))) b = await back(b, 'xp-b');
      for (const c of [a, b]) {
        if (low(await cellOf(c)) === FORT) await goInto(ctx, c, VIA.out, SHRINE, AT.shrine);
        assert.equal(low(await cellOf(c)), low(SHRINE), `${c.name} is somewhere else`);
      }
      const paired = () => Promise.all([a, b].map((c) => c.waitFor(partySizeExpr(2), 10_000, `${c.name}: a party of two`))).then(() => true, () => false);
      if (!(await paired())) {
        await b.cmd('social:PartyLeave:');
        await ctx.sleep(3_000);
        await partyUp(ctx, a, [[b, 'xp-b']]);
      }
      for (const c of [a, b]) await c.walk(0, 1, 400, 10, 2).catch(() => {}); // at the keyboard, for credit
      await ctx.sleep(2_000);
    };
    /** One finding by itself: the two pages, the place and the party are made good first. */
    const part = async (n, what, fn) => {
      try {
        await setup('the two beside each other', together);
        await fn();
        v.ok(n, what);
      } catch (e) {
        const why = `${what}: ${String(e?.message ?? e).split('\n')[0].slice(0, 400)}`;
        if (e instanceof Unjudged) v.skip(n, why); else v.fail(n, why);
      }
    };
    const bothAt = (q, stage, leader = stage) => setup(`the two at ${q} ${stage} and ${leader}`, async () => {
      for (const [c, at] of [[b, stage], [a, leader]]) await stageByHook(ctx, c, q, at, 'where the two are in it');
      await ctx.sleep(3_000); // the server has both
    });
    const takes = (q, stage, why) => setup(`A's ${q} ${stage}`, () => stageByHook(ctx, a, q, stage, why));
    /** The server's lines `event` about B and `q` since `t0`. */
    const about = (event, q, t0) => (es) => { const l = es.filter((e) => Date.parse(e.ts) >= t0 && low(e.questId) === q && low(e.to) === low(b.name)); return l.length ? l : null; };

    for (const [n, q, from, to, event, why, leader] of HELD) await part(n, `${q} ${to} beside a friend at ${from}`, async () => {
      await bothAt(q, from, leader);
      const t0 = Date.now();
      await takes(q, to, why);
      assert.equal(await stageWithin(b, q, to, 8_000), false, `B was given A's ${q} ${to}`);
      assert.equal(await stageNow(b, q), from, `B's ${q}`);
      await waitSrv(ctx, event, about(event, q, t0), 5_000, `the server did not leave B out for this reason (${q} ${to})`);
    });

    await part(1620, 'the book handed in beside a friend who has one', async () => {
      const { quest, from, to, book, pay } = APOLOGIES;
      await bothAt(quest, from);
      await setup("B's book", async () => {
        await give(ctx, b, book);
        for (const until = Date.now() + 30_000; !storedHas(await stored(ctx, MARKS.b), book); await ctx.sleep(1_000)) assert.ok(Date.now() < until, "the server's record of B has no book");
      });
      const count = async () => { const n = []; for (const p of pay) n.push(await countOf(b, p)); return n.join(' and '); };
      const was = await count(), t0 = Date.now();
      await takes(quest, to, 'Trebonius has the book of A');
      await reaches(b, quest, to, 'party credit');
      await ctx.sleep(5_000);
      assert.equal(await count(), was, `B's ${pay.join(' and ')}: paid with the credit, and once more by Trebonius for the book B still holds`);
      await waitSrv(ctx, 'quest.party_credit_own_hand_in', about('quest.party_credit_own_hand_in', quest, t0), 5_000, "the server did not hold B's pay back for B's own book");
    });

    /** A takes the steps while B is away, B's page is opened, and B has them. */
    const whileAway = async (n, t0, meanwhile = async () => {}) => {
      const [q, , steps] = TAKEN[n];
      for (const s of steps) await takes(q, s, `taken while B is away (${n})`);
      await waitSrv(ctx, 'quest.party_step_waits', (es) => (about('quest.party_step_waits', q, t0)(es) ?? []).length >= steps.length, 10_000, `${q} ${steps.join(', ')} waits for nobody: B is not expected back`);
      await meanwhile();
      b = await setup("B's page opened again", () => joinFresh(ctx, 'xp-b', boot));
      await reaches(b, q, steps.at(-1), 'the step taken while B was away', 60_000);
    };
    await part(1560, "two steps while the friend's page is away", async () => {
      const [q, from] = TAKEN[1560];
      await bothAt(q, from);
      const keys = await countOf(b, RATKEY), t0 = Date.now();
      await setup("B's page closed", async () => {
        await shut(b);
        await waitSrv(ctx, 'player.leave_world', (es) => es.some((e) => Date.parse(e.ts) >= t0 && low(e.name) === low(b.name)), 60_000, 'B never left the world');
      });
      await whileAway(1560, t0);
      await countUntil(ctx, b, RATKEY, (k) => k > keys, 20_000);
      await ctx.sleep(3_000);
      assert.equal(await countOf(b, RATKEY) - keys, 1, `B's ${RATKEY} from the first of the two steps`);
    });

    await part(1561, "a step taken on the leader's dead line", async () => {
      const [q, from, [to]] = TAKEN[1561];
      await bothAt(q, from);
      let loaded = false;
      lua.push(...a.luaErrors());
      const off = a.onCdp('Page.loadEventFired', () => { loaded = true; });
      await setup("A's page loaded again", async () => {
        try {
          await a.eval(`(${deadLineAt})(window, 'JournalEntry', 1500)`);
          a.cmd(`quest:${q}:${to}`).catch(() => {}); // a page that is being replaced may never answer
          for (const by = Date.now() + 60_000; Date.now() < by && !loaded;) await ctx.sleep(250);
        } finally { off(); }
        assert.ok(loaded, 'it never sent the step, so it never reloaded');
        assert.equal(await stageNow(b, q), from, 'the step got out before the line was dead');
        await a.waitFor('window.omw.state.state === "Joined" && window.omw.state.journalSynced === "true"', 300_000, 'A is back after the reload');
        await reaches(a, q, to, "A's own step, kept by the page that went,");
      });
      await reaches(b, q, to, "A's step, said by A's next page,", 60_000);
    });

    const errs = lua.concat(a.luaErrors(), b.luaErrors()); // before the restart: a page cut off by it may say anything

    await part(1562, 'a step before the friend is back after a restart of the server', async () => {
      const [q, from] = TAKEN[1562];
      await bothAt(q, from);
      let lead = null, backAt = 0; // 1563: B's account as the party has it
      const leader = async (c) => JSON.parse(await c.eval("window.omw.state.party||'{}'")).leader;
      const t0 = Date.now();
      try {
        const acct = await memberAcct(a, b.name);
        assert.ok(acct, "A's party does not list B");
        await a.cmd(`social:PartyLead:${acct}`);
        for (const c of [a, b]) await c.waitFor(`JSON.parse(window.omw.state.party||'{}').leader === ${JSON.stringify(acct)}`, STEP, `${c.name}: B leads`);
        await ctx.sleep(2_000);
        lead = acct;
      } catch (e) { v.skip(1563, `B was not given the lead: ${String(e?.message ?? e).split('\n')[0]}`); }
      await setup('the server stopped and started, A back first', async () => {
        const was = Number(await a.eval('window.omw.state.reconnectTotal||0'));
        const up = ctx.serverRestart({ downMs: 25_000 });
        up.catch(() => {}); // awaited below
        await waitSrv(ctx, 'resume.saved', (es) => es.some((e) => Date.parse(e.ts) >= t0), 30_000, 'the server that stops never wrote down who was playing');
        await b.close(); // while nobody is there to see B leave
        await up;
        await a.waitFor(`Number(window.omw.state.reconnectTotal||0) > ${was}`, 120_000, 'A redialled');
        await a.waitFor('window.omw.state.state === "Joined"', 180_000, 'A is back by itself');
        backAt = Date.now();
        await a.waitFor(partySizeExpr(2), 30_000, 'the party is still there for A');
        await ctx.sleep(5_000);
        await a.walk(0, 1, 400, 10, 2).catch(() => {});
      });
      const passed = () => srvEvents(ctx, 'party.lead_away').filter((e) => Date.parse(e.ts) >= t0);
      let held = false;
      await whileAway(1562, t0, async () => {
        if (!lead) return;
        await ctx.sleep(Math.max(0, backAt + LEAD_WAIT_MS - Date.now()));
        held = await v.beat([1563], `${LEAD_WAIT_MS / 1000} s after A's return, B still loading`, async () => {
          assert.deepEqual(passed().map((e) => `${e.from} -> ${e.to}`), [], 'the server passed the lead on');
          assert.equal(await leader(a), lead, 'who leads on A\'s page');
        });
      });
      if (held) await v.beat([1563], 'both back', async () => {
        for (const c of [a, b]) await c.waitFor(`JSON.parse(window.omw.state.party||'{}').leader === ${JSON.stringify(lead)}`, STEP, `${c.name}: B leads`);
      });
    });
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  });
  ctx.log('PASS: a friend a step behind keeps their own way through both expansions, and one whose page was away is not left behind');
}
