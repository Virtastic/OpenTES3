// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2430: BACK IN THE WALK. Two friends set out with Huleeya, one of them is away for a moment, and afterwards each must still be able to bring him to Jobasha's. Two mends of the release of
// Christmas 2026 that only host tests played. S2430_ONLY=74101 plays only that part.
//   74101 (741, OT3-1973) B leads the party, and it is A whom he follows. A logs out beside the two and comes back; then all three go through the door into the Waistworks, and A leaves the party there.
//          WANTED: he stands in the hall for A as well as for B, and each brings him to the end (20).
//   206801 (2068, OT3-3387) A leads and asks him along while B, who has not yet had the three talked round (2), only comes along: a guest. Then B gets that far (15) and asks him too. Before anybody has gone through a door, B leaves
//          the party, goes out alone and comes back. WANTED: he stands there for B, follows B without being asked again, and each brings him to the end.
// WHAT OTHER SCENARIOS PLAY: a relog in the middle of a walk without a border after it (s1630), a friend who only came along and finds the walker at home after leaving the party (s1630, VERDICT 1186; that is also what
//   the players notice of finding 496), a party that parts after a door (s2391, 239101).
// WHERE IT IS RED (by reading; no such build has been played). Both mends are in the release (40fbfa0f6), so NO BUILD OF TODAY HAS TO BE RED.
//   74101 on aa7856670^, server: he is nowhere for A once the party has ended.   206801 on 409b63781^, server: he stands there for B and follows nobody. That build has the fault only for
//   a guest: at 15, the stage before the walk's own, the server takes B in as one who is on the quest (atWalk). The log's phase.escort_guest_own says that the mend was needed.
// NOT JUDGED: B was not credited with setting out (74101), did not get 18 by their own word or it went well without phase.escort_guest_own, so B was no guest (206801); he did not follow A at the start; he was not there for A after the login, before any door; the party did not end.
// SEAMS (logged): the stages before, the ways by PositionCell. RETAIL DATA, real tables, managed peer, TEST_HOOKS. About 9 and 8 minutes, a guess. Unrun at commit time. Pinned by server/test/s2430plan.test.ts.
import { BOOT, SCRIPT_CLASSES_RULES, partyUp, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { LONG, STEP, joinFresh, partySizeExpr } from './_journey.mjs';
import { aiProbeUntil } from './_companion.mjs';
import { closeAll } from './_dialogue.mjs';
import { W } from './_realfight.mjs';
import { STORY_RULES } from './_story.mjs';
import { converse, jump, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { Unjudged, ofPlayer, players, runParts, tablesEnv, until } from './_parts.mjs';
import { CLUB, HALL, SHOP } from './s2391-dreams-a-parted-escort-and-the-freed.mjs';
import { HULEEYA } from './s2238-three-of-the-main-quest-walk-to-their-place.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 34 * 60_000;
export const CLAIMS = {
  74101: 'who logged out in the middle of a walk is in it again, also after the next door and the end of the party',
  206801: 'a friend who was told a moment later has the walk too, and he follows them when they are back beside him',
};
export const NEEDS = {}, ORDER = [74101, 206801], EXTRA = [];
export const LIMIT_MS = { 74101: 15 * 60_000, 206801: 14 * 60_000 };
const Q = HULEEYA.quest, H = HULEEYA.rec, LOOK = [[Q], [H], /phase\.escort|follow_claim|party_credit|quest\.credit/];
export const LOOKS = { 74101: LOOK, 206801: LOOK };
/** How long the server waits before it takes somebody for parted, and more; how long he has to be back for somebody. */
export const PARTED_MS = 15_000, BACK_MS = 60_000;

/** What came of the walk for one player. `there`: he stood before them again, `follows`: behind them (null: not looked at), `stage`: the quest's at the end. null = brought to the end. */
export function judgeWalk({ there, follows = null, stage }) {
  if (!there) return `he is nowhere for them within ${BACK_MS / 1000} s`;
  if (follows === false) return 'he stands there and follows nobody';
  return stage === HULEEYA.stage ? null : `they went to Jobasha's with him, and the journal has ${stage ?? 'nothing'} instead of ${HULEEYA.stage}`;
}

const nth = (at, i) => ({ x: at.x + 60 * i, y: at.y, z: at.z });
const behind = (s) => /Follow/.test(s) && /player=true/.test(s);
const shown = (c, ms = BACK_MS) => c.waitFor(standingExpr(H), ms, `${c.name} sees him`).then(() => true, () => false);
const ROUND = 'the three were talked round (s1650)';
/** Two friends in the Cornerclub; `lead` = which of them leads the party, `stages`: how far each of them is. */
const friends = (ctx, P, tag, lead, stages = [15, 15]) => P.setup('two friends in the Cornerclub', async () => {
  const { cs } = await players(ctx, P, tag, CLUB.cell);
  for (const [i, c] of cs.entries()) {
    await waitClasses(c);
    await stageByHook(ctx, c, 'a1_v_vivecinformants', 1, "Caius's orders (s1101)");
    await stageByHook(ctx, c, Q, stages[i], stages[i] === 15 ? ROUND : 'he has told of the three');
  }
  await partyUp(ctx, cs[lead], [[cs[1 - lead], `${tag}-${'ba'[lead]}`]]);
  return cs;
});
/** `c` asks him along with the quest's own lines. */
const asks = async (ctx, c) => { await converse(ctx, c, H, HULEEYA.TALK); await closeAll(c).catch(() => {}); };
/** `a` asks him along, `b` beside has it with them. */
const setOut = (ctx, P, a, b) => P.setup('they set out with him', async () => {
  for (const c of [a, b]) await c.keyHold(W, 250).catch(() => {}); // credit asks for somebody at the keyboard
  await asks(ctx, a);
  const f = await aiProbeUntil(ctx, a, H, behind, LONG);
  if (!f.ok) throw new Unjudged(`he does not follow ${a.name} after the line (${f.said})`);
  if (!await stageWithin(b, Q, 18, 20_000)) throw new Unjudged(`${b.name} was not credited with setting out`);
  await ctx.sleep(4_000); // the simulator is still making their copy (s2238)
});
const leaves = (P, c, both) => P.setup(`${c.name} leaves the party`, async () => {
  await c.cmd('social:PartyLeave:');
  for (const x of both) await x.waitFor(partySizeExpr(0), STEP, `${x.name} is in no party`);
});
/** `c` to Jobasha's with him; the quest's stage then. */
async function brings(ctx, c, via, i) {
  await ctx.sleep(4_000);
  await jump(ctx, c, via, SHOP.cell, nth(SHOP.at, i), "to Jobasha's, he comes along");
  await stageWithin(c, Q, HULEEYA.stage, LONG);
  return Number(await stageNow(c, Q) ?? 0);
}
const walks = (ctx) => srvEvents(ctx, 'phase.escort_end').concat(srvEvents(ctx, 'phase.escort_rejoined'), srvEvents(ctx, 'phase.escort_rebound'), srvEvents(ctx, 'phase.escort_left'), srvEvents(ctx, 'phase.escort_guest_own')).map((e) => `${e.event}${e.why ? ` ${e.why}` : ''}`).join(', ');

export const PARTS = {
  async 74101(ctx, P) {
    let [a, b] = await friends(ctx, P, 'back', 1);
    await setOut(ctx, P, a, b);
    a = await P.setup('A logs out beside them and is back', async () => {
      P.off(a);
      await a.close();
      await ctx.sleep(8_000); // longer than the server's pass of 2 s
      if (!await b.eval(standingExpr(H))) throw new Unjudged('he went away with A: B does not see him');
      const c = await joinFresh(ctx, 'back-a', { ...BOOT, startCell: CLUB.cell });
      P.on(c);
      await waitClasses(c);
      if (!await shown(c)) throw new Unjudged('he is not there for A after the login, before any door');
      await c.waitFor(partySizeExpr(2), STEP, 'A is in the party still');
      const f = await aiProbeUntil(ctx, c, H, behind, 30_000);
      ctx.log(`   after the login he ${f.ok ? 'follows A again' : `does not follow A (${f.said})`}; the server: ${walks(ctx) || 'nothing'}`);
      return c;
    });
    await P.setup('all three in the Waistworks', async () => {
      for (const [i, c] of [a, b].entries()) await jump(ctx, c, CLUB.via, HALL.cell, nth(HALL.at, i), 'the door, he comes along');
      for (const c of [a, b]) if (!await shown(c, LONG)) throw new Unjudged(`${c.name} does not see him in the hall while the two are one party`);
      await ctx.sleep(8_000); // the server notes where they stand together
    });
    await leaves(P, a, [a, b]);
    await ctx.sleep(PARTED_MS);
    const there = [];
    for (const c of [a, b]) there.push(await shown(c));
    ctx.log(`   after the party: he stands there for A ${there[0]}, for B ${there[1]}; the server: ${walks(ctx) || 'nothing'}`);
    for (const [i, c] of [a, b].entries()) {
      const stage = there[i] ? await brings(ctx, c, HALL.via, i) : null;
      ofPlayer(ctx, P, 74101, c, judgeWalk({ there: there[i], stage }), i ? 'kept him as well and brought him to the end' : 'had him back after the login, a door and the end of the party, and brought him to the end');
    }
  },

  async 206801(ctx, P) {
    const guests = () => srvEvents(ctx, 'phase.escort_guest_own').length, owned0 = guests(); // the log is the whole run's: 74101 is in it
    const [a, b] = await friends(ctx, P, 'late', 0, [15, 2]);
    await P.setup('A sets out with him, B only comes along', async () => {
      for (const c of [a, b]) await c.keyHold(W, 250).catch(() => {}); // who has pressed nothing is not taken along (escort.ts sharers)
      const walks0 = srvEvents(ctx, 'phase.escort').length;
      await asks(ctx, a);
      const f = await aiProbeUntil(ctx, a, H, behind, LONG);
      if (!f.ok) throw new Unjudged(`he does not follow ${a.name} after the line (${f.said})`);
      await ctx.sleep(6_000); // the simulator makes their copy, and the server looks once at who walks with him
      if (Number(await stageNow(b, Q) ?? 0) !== 2) throw new Unjudged(`B is at ${await stageNow(b, Q)} and no guest`);
      const walk = srvEvents(ctx, 'phase.escort').slice(walks0).at(-1);
      if (!(walk?.members >= 2)) throw new Unjudged(`B was not taken along: the server's walk has ${walk?.members ?? 'no'} member(s)`);
    });
    const mended = await P.setup('B gets that far and asks him too', async () => {
      await stageByHook(ctx, b, Q, 15, ROUND);
      const n = guests() - owned0; // counted after the 15: that alone makes the walk B's already, and then the line would add nothing
      await asks(ctx, b).catch((e) => { throw new Unjudged(`he did not answer B while he walks with A: ${e.message}`); });
      if (!await stageWithin(b, Q, 18, 20_000)) throw new Unjudged('B asked him and did not get 18');
      const own = !!await until(ctx, () => guests() > owned0, 15_000);
      ctx.log(`   the walk ${!own ? "never became B's own (no phase.escort_guest_own)" : n ? "became B's own with the 15, before the word" : "became B's own with the word"}`);
      return own;
    });
    await leaves(P, b, [a, b]);
    await P.setup('B goes out alone and comes back', async () => {
      await jump(ctx, b, CLUB.via, HALL.cell, HALL.at, 'the door, alone');
      await ctx.sleep(PARTED_MS);
      await jump(ctx, b, HALL.via, CLUB.cell, nth(CLUB.at, 1), 'back through the door');
    });
    const there = await shown(b), f = there ? await aiProbeUntil(ctx, b, H, behind, BACK_MS) : { ok: false, said: 'not there' };
    ctx.log(`   B is back: ${f.said}; the server: ${walks(ctx) || 'nothing'}`);
    const stage = f.ok ? await brings(ctx, b, CLUB.via, 1) : null;
    const wrong = judgeWalk({ there, follows: f.ok, stage });
    ofPlayer(ctx, P, 206801, b, wrong, 'he waited, followed without a word and was brought to the end');
    if (!wrong && !mended) throw new Unjudged('all went well for B, but the server never made the walk theirs (phase.escort_guest_own): B was no guest, and the mend was not needed');
    const own = await shown(a);
    ofPlayer(ctx, P, 206801, a, judgeWalk({ there: own, stage: own ? await brings(ctx, a, CLUB.via, 0) : null }), 'the one who asked first brought theirs too');
  },
};

export default (ctx) => runParts(ctx, CLUB.cell, { id: 's2430', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2430_ONLY);
