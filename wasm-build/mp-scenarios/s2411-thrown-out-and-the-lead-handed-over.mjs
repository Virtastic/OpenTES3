// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2411: THROWN OUT OF THE PARTY, AND THE LEAD HANDED OVER BY HAND. Three friends in Seyda Neen, all in the world of A, who leads. In C's own story Vodunius Nuccius is gone: whether he stands
// on a screen says whose world it shows. Two parts, each with its own players; S2411_ONLY=241101 plays only that one.
//   241101. C has a companion and a quest of their own, and talks to somebody. A throws C out. WANTED for C: no party, and within HOME_MS the own world (Vodunius gone); the talk stays open; the
//           stages and the pack as they were, on the page and in the server's record; the companion comes along up the street; C can talk again and kill a mudcrab. A takes a step of the common
//           quest: B, who stayed, has it, C beside them has not. Then A invites C again: C is in A's world once more, and A's next step counts for C too.
//   241102. A hands the lead to C with the button. WANTED: C leads on all three pages, and within HOME_MS B, the third, and A see C's world. A cannot throw anybody out any more. C's step counts for
//           both. C throws A out: A is back in their own world (Vodunius stands there), and B stays with C, in C's.
// RED: any of that not so. NO FAULT IS KNOWN HERE and no build has to be red: nobody was ever thrown out of a party in a run, and the lead was handed over by hand only in s2123 (1563) and s2379,
// neither with a pass. A red one is therefore to be read before it is believed.
// NOT JUDGED: the two stories did not differ on the screen; a step of A did not count for B and C before; no companion, or he did not come along up the street before the button either; no talk. Within
// 241101 the mudcrab is not judged (it is logged) when A's blows do not kill it either or C left the place, and the record is not when the server had not written it before.
// SEAMS (logged): Vodunius taken out of C's story as his own script does it (setenabled:), the stages (quest:), the companion asked along by follow: in a real talk (s2036), the blows (hitn:), the ways
// (snapto:). The buttons are the page's own social: commands (play/index.html "Kick", "Make leader").
// NOT PLAYED: thrown out in the middle of a fight (s2369 has the parting there), of a walk with the leader's companion (s2379), or while offline; talking to somebody who is gone from the new world
// (s2379 254801); the fare the leader pays for all. NOT JUDGED BY THIS ONE: whether the companion goes from A's and B's screens when C is out; by reading he should (finding 2069).
// RETAIL DATA + phase tables + managed peer + TEST_HOOKS, script classes on. Three clients, about 11 and 6 minutes, a guess. Unrun at commit time. Pinned by server/test/s2411plan.test.ts.
import assert from 'node:assert/strict';
import { FARGOTH, SCRIPT_CLASSES_RULES, SEYDA, VODUNIUS, deadExpr, goneExpr, killUntil, memberAcct, partyUp, pickShared, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, countOf, dist, give, partySizeExpr, poseOf } from './_journey.mjs';
import { aiProbeUntil, goToCompanion } from './_companion.mjs';
import { goodbye, talkTo } from './_dialogue.mjs';
import { snapTo } from './_dayone.mjs';
import { inDialogue, reaches, seam, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { invCount, markAs, recordUntil } from './_systems.mjs';
import { storedStage } from './_solstheim.mjs';
import { first, runParts, tablesEnv, until } from './_parts.mjs';
import { STREET, farEnd, mustCome } from './s2036-evening-on-the-road.mjs';
import { beside, twoStories } from './s2379-the-party-parts-beside-him.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  241101: 'thrown out of the party I am in my own world at once, keep my quests, my companion and my pack, and can be asked again',
  241102: 'the lead handed over by hand is the new one\'s: the third is in their world, and their steps count',
};
export const NEEDS = {}, ORDER = [241101, 241102], EXTRA = [];
export const LIMIT_MS = { 241101: 17 * 60_000, 241102: 11 * 60_000 };
export const timeoutMs = 30 * 60_000;
export const HOME_MS = 20_000, TALK_MS = 8_000, NOT_MS = 10_000, AGAIN_MS = 32_000;
/** The common quest and its steps, the step after the second invitation, and C's own: where each begins. */
export const HUNT = { quest: 'fg_rathunt', from: 10, first: 50, then: 100 }, LATER = { quest: 'da_azura', from: 10, step: 20 }, OWN = { quest: 'ms_lookout', at: 10 };
/** Somebody on the ground of the town: Darvame Hleran stands up by the silt strider, and the companion would have to come down from there. */
export const TALKERS = ['indrele rathryon', 'teleri helvi'];
export const PACK = { id: 'p_restore_fatigue_b', n: 3 }, CRAB = 'mudcrab', MARKED = 2411;
const V = VODUNIUS.id, F = FARGOTH.id, follows = (s) => /Follow/.test(s);

/** One of the leader's buttons; the server's answer to it. */
async function press(c, op, acct) {
  await c.eval("window.omw.state.socialResult = ''; 1");
  await c.cmd(`social:${op}:${acct}`);
  await c.waitFor(`JSON.parse(window.omw.state.socialResult||'{}').op === ${JSON.stringify(op)}`, STEP, `${c.name}: the server answered ${op}`);
  return JSON.parse(await c.eval('window.omw.state.socialResult'));
}
const acctOf = async (c, who) => { const k = await memberAcct(c, who.name); if (!k) throw new Error(`${c.name}'s party does not list ${who.name}`); return k; };
const leaderExpr = (acct) => `JSON.parse(window.omw.state.party||'{}').leader === ${JSON.stringify(acct)}`;
/** True once `expr` holds on `c`; false after `ms`. */
const soon = (c, expr, ms, what) => c.waitFor(expr, ms, what).then(() => true, () => false);
/** At the keyboard, or no step counts for them. */
const awake = async (ctx, cs) => { for (const c of cs) await c.walk(0, 1, 400, 10, 2).catch(() => {}); await ctx.sleep(2_000); };
/** `by` takes the step, and each of `who` has it. */
async function counts(ctx, by, who, quest, stage, why) {
  await stageByHook(ctx, by, quest, stage, why);
  for (const c of who) await reaches(c, quest, stage, `${by.name}'s step`);
}
/** `c` stands on the street until Fargoth is there too, then goes to its far end and he comes after: null, or what was wrong. The same walk before and after the button. */
async function comesAlong(ctx, c) {
  const p = await aiProbeUntil(ctx, c, F, follows, STEP), here = await rowOf(c, F);
  if (!p.ok) return `the companion does not follow C (${p.said})`;
  if (!here) return "the companion is not on C's screen";
  const near = async (from, need) => { const row = await rowOf(c, F), me = await poseOf(c); return row && me && dist(row, me) < 320 && (!from || dist(row, from) >= need) ? row : null; };
  await snapTo(ctx, c, STREET.reduce((x, y) => (dist(y, here) < dist(x, here) ? y : x)), { cell: SEYDA, within: 200, what: 'the street' });
  const from = await until(ctx, () => near(), 45_000, 1_000);
  if (!from) return 'the companion did not come to C on the street in 45 s';
  const to = farEnd(from), need = mustCome(dist(from, to));
  await snapTo(ctx, c, to, { cell: SEYDA, within: 200, what: 'the other end of the street' });
  const there = await until(ctx, () => near(from, need), 45_000, 1_000);
  if (there) { ctx.log(`   the companion came ${Math.round(dist(there, from))} units with C (${Math.round(need)} asked)`); return null; }
  const row = await rowOf(c, F);
  return `the companion ${row ? `came ${Math.round(dist(row, from))} units of ${Math.round(need)}` : "went from C's screen"} when C walked off`;
}
/** C kills a mudcrab: null, or what is wrong; what cannot be judged is only logged. */
async function fights(ctx, a, c) {
  const no = (why) => { ctx.log(`   C's fight is not judged: ${why}`); return null; };
  try {
    if (!await rowOf(c, CRAB)) return no('no mudcrab in sight');
    await beside(ctx, [c], CRAB);
    const k = await killUntil(ctx, c, CRAB);
    if (k.n >= 0) return null;
    if (k.how !== 'missed') return no(k.why ?? k.how);
    if (!await rowOf(a, CRAB)) return no('A sees no mudcrab to try it on');
    if (await a.eval(deadExpr(CRAB))) return "C killed the mudcrab, for A it is dead, and on C's own page it still stands";
    await beside(ctx, [a], CRAB);
    const other = await killUntil(ctx, a, CRAB, { budgetMs: 45_000 });
    return other.n >= 0 ? "C's blows do nothing to a mudcrab, and A's kill it" : no(`it does not fall for A either (${other.how})`);
  } catch (e) { return no(first(e)); }
}

export const PARTS = {
  async 241101(ctx, P) {
    let invited = 0;
    const [a, b, c] = await P.setup("three friends in A's world, and C's own is another", async () => {
      const cs = await twoStories(ctx, P, 's11out', 3, async (all) => {
        for (const x of all) for (const s of [HUNT, LATER]) await stageByHook(ctx, x, s.quest, s.from, 'where each is in it before the party');
        await stageByHook(ctx, all[2], OWN.quest, OWN.at, "C's own quest");
        await markAs(all[2], MARKED);
        await give(ctx, all[2], PACK.id, PACK.n);
      });
      invited = Date.now();
      return cs;
    });
    await P.setup("a step of A counts for B and C", async () => { await awake(ctx, [a, b, c]); await counts(ctx, a, [b, c], HUNT.quest, HUNT.first, 'taken while C is in the party'); });
    await P.setup('Fargoth goes along with C', async () => {
      const id = Number(await c.eval('window.omw.state.playerId||0')), start = await rowOf(c, F), t0 = Date.now();
      await beside(ctx, [c], F);
      seam(ctx, c, `${F} is asked along by follow: in a real talk`);
      await c.cmd(`dlg:${F}`);
      await c.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', STEP, 'C may talk to him');
      await c.cmd(`follow:${F}`);
      await c.cmd('dlg:release');
      if (!await until(ctx, () => srvEvents(ctx, 'phase.escort', 1e9).some((e) => Date.parse(e.ts) >= t0 && Number(e.player) === id), STEP)) throw new Error('the server has no walk of his with C');
      await goToCompanion(ctx, c, F, start);
      const f = await aiProbeUntil(ctx, c, F, follows, LONG);
      if (!f.ok) throw new Error(`he does not come along (${f.said})`);
    });
    await P.setup('he comes along up the street while C is in the party', async () => { const wrong = await comesAlong(ctx, c); if (wrong) throw new Error(wrong); });
    const who = await P.setup('C talks to somebody of the town', async () => {
      const r = await pickShared(ctx, [a, b, c], TALKERS);
      await beside(ctx, [a, b, c], r);
      await talkTo(ctx, c, r);
      return r;
    });
    const has = async () => ({ [HUNT.quest]: await stageNow(c, HUNT.quest), [OWN.quest]: await stageNow(c, OWN.quest), [LATER.quest]: await stageNow(c, LATER.quest), [PACK.id]: await countOf(c, PACK.id) });
    const sound = (d) => !!d && storedStage(d, HUNT.quest) === HUNT.first && storedStage(d, OWN.quest) === OWN.at && invCount(d, PACK.id) === PACK.n;
    const was = await has(), recorded = sound(await recordUntil(ctx, MARKED, sound));
    if (!recorded) ctx.log("   the server's record did not say so before A's button: the record is not judged");

    const out = await press(a, 'PartyKick', await acctOf(a, c)), t0 = Date.now();
    assert.ok(out.ok, `A leads and cannot throw C out: ${out.detail}`);
    if (!await soon(c, partySizeExpr(0), STEP, 'C is in no party')) P.fault("C's page still shows the party");
    for (const x of [a, b]) if (!await soon(x, partySizeExpr(2), STEP, 'a party of two')) P.fault(`${x.name}'s page does not show a party of two`);
    if (await soon(c, goneExpr(V), HOME_MS, "C's own world")) ctx.log(`   C is in C's own world ${((Date.now() - t0) / 1000).toFixed(1)} s after A's button`);
    else P.fault(`${HOME_MS / 1000} s after A's button C still sees A's world`);
    for (const x of [a, b]) if (!await soon(x, standingExpr(V), 5_000, `${x.name} still sees him`)) P.fault(`${V} is gone for ${x.name} as well`);
    if (await until(ctx, async () => !await inDialogue(c), TALK_MS)) P.fault("C's talk was closed");
    await goodbye(c).catch(() => {});

    const now = await has();
    for (const k of Object.keys(was)) if (now[k] !== was[k]) P.fault(`C's ${k}: ${was[k]} before, ${now[k]} now`);
    if (recorded && !sound(await recordUntil(ctx, MARKED, sound, 15_000))) P.fault("the server's record of C is not what it was");
    const lost = await comesAlong(ctx, c);
    if (lost) P.fault(lost);
    await talkTo(ctx, c, who).then(() => goodbye(c)).catch((e) => P.fault(`C cannot talk to ${who} any more: ${first(e)}`));
    const fight = await fights(ctx, a, c);
    if (fight) P.fault(fight);

    await P.setup('the three beside each other again', () => beside(ctx, [a, b, c], who)); // near enough for a step to count, were C still one of them
    await awake(ctx, [a, b, c]);
    await stageByHook(ctx, a, HUNT.quest, HUNT.then, 'taken after C was thrown out');
    if (!await stageWithin(b, HUNT.quest, HUNT.then, STEP)) P.fault("A's step does not count for B, who stayed");
    if (await stageWithin(c, HUNT.quest, HUNT.then, NOT_MS)) P.fault("A's step counts for C, who is not in the party");

    await ctx.sleep(Math.max(0, invited + AGAIN_MS - Date.now())); // one invitation to the same person in 30 s
    await partyUp(ctx, a, [[c, 's11out-c']], 3).catch((e) => { throw new Error(`C cannot be asked into the party again: ${first(e)}`); });
    if (!await soon(c, standingExpr(V), LONG, "A's world again")) P.fault("C is in the party again and does not see the leader's world");
    await awake(ctx, [a, b, c]);
    await stageByHook(ctx, a, LATER.quest, LATER.step, 'taken with C in the party again');
    if (!await stageWithin(c, LATER.quest, LATER.step, STEP)) P.fault("C is in the party again and A's step does not count for C");
  },

  async 241102(ctx, P) {
    const [a, b, c] = await P.setup("three friends in A's world, and C's own is another", () => twoStories(ctx, P, 's11lead', 3, async (all) => {
      for (const x of all) await stageByHook(ctx, x, HUNT.quest, HUNT.from, 'where each is in it before the party');
    }));
    const { cAcct, aAcct, bAcct } = await P.setup('the three accounts', async () => ({ aAcct: await acctOf(a, a), bAcct: await acctOf(a, b), cAcct: await acctOf(a, c) }));
    await P.setup("A sees Vodunius, in A's own world", async () => { for (const x of [a, b]) await x.waitFor(standingExpr(V), STEP, `${x.name} sees him`); });

    const given = await press(a, 'PartyLead', cAcct), t0 = Date.now();
    assert.ok(given.ok, `A leads and cannot hand the lead over: ${given.detail}`);
    for (const x of [a, b, c]) if (!await soon(x, leaderExpr(cAcct), STEP, 'C leads')) P.fault(`${x.name}'s page does not say that C leads`);
    for (const x of [b, a]) {
      if (await soon(x, goneExpr(V), Math.max(1_000, t0 + HOME_MS - Date.now()), "C's world")) ctx.log(`   ${x.name} sees C's world ${((Date.now() - t0) / 1000).toFixed(1)} s after A's button at the latest`);
      else P.fault(`C leads, and ${HOME_MS / 1000} s later ${x.name} still sees A's world`);
    }
    const old = await press(a, 'PartyKick', bAcct);
    if (old.ok || old.detail !== 'not_leader') P.fault(`A does not lead any more, and throwing B out was answered ${JSON.stringify({ ok: old.ok, detail: old.detail })}`);
    if (!await b.eval(partySizeExpr(3))) P.fault('B is out of the party by the word of A, who does not lead');

    await beside(ctx, [a, b, c], F);
    await awake(ctx, [a, b, c]);
    await stageByHook(ctx, c, HUNT.quest, HUNT.first, 'taken by the new leader');
    for (const x of [b, a]) if (!await stageWithin(x, HUNT.quest, HUNT.first, STEP)) P.fault(`the new leader's step does not count for ${x.name}`);

    const out = await press(c, 'PartyKick', aAcct);
    assert.ok(out.ok, `C leads and cannot throw A out: ${out.detail}`);
    if (!await soon(a, partySizeExpr(0), STEP, 'A is in no party')) P.fault("A's page still shows the party");
    if (!await soon(a, standingExpr(V), HOME_MS, "A's own world")) P.fault(`${HOME_MS / 1000} s after C's button A is not back in A's own world`);
    for (const x of [b, c]) if (!await soon(x, `${partySizeExpr(2)} && ${leaderExpr(cAcct)}`, STEP, 'a party of two')) P.fault(`${x.name}'s page does not show a party of two that C leads`);
    await ctx.sleep(3_000);
    if (!await b.eval(goneExpr(V))) P.fault("B stayed with C and sees A's world again");
  },
};
export const LOOKS = { 241101: [[HUNT.quest, OWN.quest, LATER.quest], [V, F, CRAB], /party|phase\.escort|dialogue/i], 241102: [[HUNT.quest], [V, F], /party/i] };

export default (ctx) => runParts(ctx, SEYDA, { id: 's2411', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2411_ONLY);
