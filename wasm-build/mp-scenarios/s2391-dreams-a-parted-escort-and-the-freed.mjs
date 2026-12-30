// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2391 (OT3-1055): PARTS OF THE MAIN QUEST NO RUN HAS PLAYED FOR TWO FRIENDS. Four parts, each with two new players in one party; S2391_ONLY=239101 plays only that one. Every part
// prints one line for each player (PLAYER ... HELD or FAIL) and one verdict.
//   239101  HULEEYA, AND THE PARTY PARTS IN THE MIDDLE OF HIS WALK (finding 1186). Both have his quest and set out with him. A takes him back into the Cornerclub and B stays in the hall.
//           CONTROL: B is still in the party, so he is gone from the hall for B. Then B leaves the party, and nothing else changes: within a minute he must wait for B in the hall, where the
//           two last stood. A brings A's to Jobasha's (20), B stays at 18; then B brings B's (20).
//           RED WITHOUT THE MEND: he never comes back for B. NOT JUDGED: B was not credited with setting out, or he stayed in the hall for B all along.
//   239102  THE DREAMS, one each (finding 108). Both sleep in the same moment: a box and A1_Dreams 5 for each. Then A alone sleeps (10) and B lies awake beside: B stays at 5, and has the
//           dream later, in B's own sleep. NOT JUDGED: B stayed at 5 and the server never said that it had a dream to refuse.
//   239103  THE ATTACK IN THE NIGHT (Sleepers, A1_SleepersAwake 3, an Ash Zombie). A sleeps and is attacked; B is awake and keeps B's own night; then B sleeps and is attacked as well.
//   239104  A FREED SLEEPER THANKS EACH ONE ONCE. Dralas Gilu, after the end of Dagoth Ur. CONTROL: before it she speaks as the Sixth House's. Then A has the thanks and one reputation,
//           B still has none; B asks and has the same; A asks again and has nothing more. The reputation is read in the server's record.
// THE RED CONTROL OF 239102 AND 239103: S2391_RED=1 S2391_ONLY=239102,239103 plays them on the tables without their `dreams`, as before finding 108. Both must FAIL there, with the line that B
// was handed what A dreamt. It needs no other image.
// WHAT OTHER SCENARIOS PLAY: Huleeya's whole walk by one player (s2238), by two friends who stay together (s2057), by two strangers (s1650); dreams 1 and 15 (s2057); a scripted attacker for
// two strangers by a hook (s345).
// SEAMS (logged): the stages before, the script Sleepers started by its line (Caius's orders start it: s2019), the ways by PositionCell, more health, the zombies killed by hitn:. The Dark
// Brotherhood's own night attack is set past (TR_DBAttack 50), for its box and its assassin would be taken for these.
// RETAIL DATA, real tables, managed peer, TEST_HOOKS. About 26 minutes, a guess. Unrun at commit time. Pinned by server/test/s2391plan.test.ts.
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SCRIPT_CLASSES_RULES, killUntil, partyUp, realTables, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { LONG, STEP } from './_journey.mjs';
import { restTo } from './_bm2.mjs';
import { aiProbeUntil } from './_companion.mjs';
import { closeAll } from './_dialogue.mjs';
import { CAIUS, CAIUS_HOUSE } from './_mq.mjs';
import { W } from './_realfight.mjs';
import { STORY_RULES } from './_story.mjs';
import { goOut, pressBox, waitBox } from './_solstheim.mjs';
import { converse, jump, runLine, seam, stageByHook, stageNow, stageWithin } from './_trib.mjs';
import { Unjudged, low, ofPlayer, players, recordOf, runParts, strong, until } from './_parts.mjs';
import { HULEEYA } from './s2238-three-of-the-main-quest-walk-to-their-place.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
/** The tables before finding 108: no stage is a dream. */
export const undreamt = (quests) => Object.fromEntries(Object.entries(quests).map(([id, { dreams, ...q }]) => [id, q]));
export function serverEnv() {
  const real = realTables();
  if (!real || !process.env.S2391_RED) return real ? { OMW_PHASE_TABLES: real } : {};
  const dir = mkdtempSync(join(tmpdir(), 'ot3-1055-tables-')), f = join(dir, 'phase-quests.json');
  cpSync(real, dir, { recursive: true });
  writeFileSync(f, JSON.stringify(undreamt(JSON.parse(readFileSync(f, 'utf8')))));
  return { OMW_PHASE_TABLES: dir };
}
export const CLAIMS = {
  239101: 'Huleeya waits for the friend who left the party in the middle of the walk, and each brings him to the end',
  239102: "each friend dreams the main quest's dreams in their own sleep",
  239103: 'each friend is attacked in their own night after Ilunibi',
  239104: 'a freed Sleeper thanks each friend once',
};
export const ORDER = [239101, 239102, 239103, 239104], EXTRA = [], NEEDS = {};
export const LIMIT_MS = { 239101: 14 * 60_000, 239102: 10 * 60_000, 239103: 11 * 60_000, 239104: 11 * 60_000 };
export const timeoutMs = 50 * 60_000;
export const LOOKS = {
  239101: [['a1_7huleeyainformant'], ['huleeya'], /phase\.escort_|follow_claim|party_credit/], 239102: [['a1_dreams'], [], /party_credit/],
  239103: [['a1_sleepersawake', 'a1_dreams'], ['ash_zombie'], /party_credit|scriptspawn|script_spawn/], 239104: [['a1_sleepers_dralas', 'c3_destroydagoth'], ['dralas gilu'], /party_credit|reputation/],
};
export const CLUB = { cell: HULEEYA.start, via: 'in_velothismall_stairslong_01', at: { x: 445, y: -318, z: -64 } };
export const HALL = { cell: HULEEYA.hall, via: 'in_vs_pitfloor_01', at: { x: 5120, y: 4096, z: 13440 } };
export const SHOP = { cell: HULEEYA.last, at: { x: 760, y: -100, z: -400 } };
export const DRALAS = { rec: 'dralas gilu', topic: 'sixth house', cell: '0,-7', at: { x: 1145, y: -56978, z: 1400 }, quest: 'a1_sleepers_dralas', from: 'Pelagiad, Halfway Tavern', via: 'drelasa ramothran',
  BOUND: ['27838159622142612029', '2228820944513115945'], FREED: '106822524524143702', AGAIN: '766510841054417088' };
export const SLEEPERS = 'StartScript Sleepers', ZOMBIE = 'ash_zombie', BACK_MS = 60_000, STAYS_MS = 10_000;

/** What B sees of him after leaving the party. before: B was credited with setting out (18); away: he was gone from the hall while B was still in the party; back: he stands there again.
 *  null = held, or [is it a verdict?, why]. */
export function judgeParted({ credited, away, back }) {
  if (!credited) return [false, 'B was not credited with setting out: the two did not walk with him together'];
  if (!away) return [false, 'he stood in the hall for B while A had him in the Cornerclub: B never lost sight of him'];
  return back ? null : [true, `B left the party and he did not wait where the two last stood within ${BACK_MS / 1000} s`];
}
/** One who slept: `boxes` seen, the quest's stage before and after, the stage of this night. */
export function judgeSlept({ boxes, had, now, want }) {
  if (had >= want) return `they had ${want} before they slept`;
  if (now === want) return boxes > 0 ? null : `${want} is written and no box came: it was handed over, not dreamt`;
  return `slept, and the journal has ${now} instead of ${want} (${boxes} box(es))`;
}
/** One who lay awake beside it. `refused`: the server said that it kept this from them. */
export function judgeAwake({ had, now, refused, want }) {
  if (now >= want && had < want) return [true, `awake beside the sleeper and handed ${want}, their own night is over (from ${had})`];
  if (now !== had) return [true, `awake, and the journal went from ${had} to ${now}`];
  return refused ? null : [false, `stayed at ${had}, but the server never had ${want} to refuse: the credit was not at work`];
}
/** One conversation with her: `infos` heard, the quest's stage and the reputation since the beginning; `want` = 'thanks' or 'again'. */
export function judgeThanks({ infos, stage, rise }, want) {
  const id = want === 'thanks' ? DRALAS.FREED : DRALAS.AGAIN;
  if (!infos.includes(id)) return `she said ${infos.join(', ') || 'nothing'} instead of ${id}`;
  if (Number(stage) !== 1) return `her thanks stand at ${stage ?? 'nothing'} in the journal`;
  return rise === 1 ? null : `the reputation rose by ${rise} instead of 1`;
}

const nth = (at, i) => ({ x: at.x + 60 * i, y: at.y, z: at.z });
const follows = (s) => /Follow/.test(s) && /player=true/.test(s);
const num = async (c, q) => Number((await stageNow(c, q)) ?? 0);
const verdict = (wrong) => { if (wrong && !wrong[0]) throw new Unjudged(wrong[1]); return wrong?.[1] ?? null; };
/** Two friends in `cell`, each with `stages`, in a party. */
async function friends(ctx, P, tag, cell, stages, { health = 0, before = async () => {} } = {}) {
  return P.setup(`two friends in "${cell}"`, async () => {
    const { cs } = await players(ctx, P, tag, cell);
    for (const c of cs) await waitClasses(c);
    if (health) await strong(ctx, P, cs, health);
    for (const c of cs) { for (const [q, n, why] of stages) await stageByHook(ctx, c, q, n, why); await before(c); }
    await partyUp(ctx, cs[0], [[cs[1], `${tag}-b`]]);
    return cs;
  });
}
/** Both were at the keyboard just now: credit asks for it. */
const stir = (cs) => Promise.all(cs.map((c) => c.keyHold(W, 250).catch(() => {})));
/** `cs` sleep six hours in the same moment; how many boxes each of them saw. */
const night = (ctx, cs) => Promise.all(cs.map(async (c) => {
  await c.eval("window.omw.state.slept = ''; 1");
  await c.cmd('sleep:6');
  await c.waitFor('String(window.omw.state.slept||"") !== ""', 90_000, `${c.name}: the engine answers the sleep`);
  let n = 0;
  for (; n < 4 && await waitBox(ctx, c, { ms: n ? 1_500 : 15_000 }); n++) await pressBox(c, 0);
  return n;
}));
let nonce = 0;
/** The script that brings the dreams and the attacks, by its own line, and it runs. */
async function sleepersRun(ctx, c) {
  seam(ctx, c, `${SLEEPERS} by mwscript: (Caius's orders)`);
  await runLine(ctx, c, CAIUS, SLEEPERS);
  const n = `s2391-${++nonce}`;
  await c.cmd(`gscript:sleepers:${n}`);
  await c.waitFor(`(function(){var s=JSON.parse(window.omw.state.globalScript||"{}");return s.nonce===${JSON.stringify(n)}&&s.running===true;})()`, STEP, `${c.name}: Sleepers runs`);
}
const PAST = ['tr_dbattack', 50, "the Dark Brotherhood's night attack, past"], ORDERS = ['a1_2_antabolisinformant', 10, 'the first informant (s2057)'];
/** So often the server kept `index` of `quest` from `c`. */
const refusals = (ctx, c, quest, index) => srvEvents(ctx, 'quest.party_credit_dream').filter((e) => low(e.questId) === quest && Number(e.index) === index && e.to === c.name).length;
/** `a` sleeps alone; what became of the stage for both. */
async function oneSleeps(ctx, n, P, a, b, quest, want) {
  const { hadA, hadB, r0, boxes } = await P.setup(`${a.name} sleeps, ${b.name} is awake`, async () => {
    await stir([a, b]);
    const s = { hadA: await num(a, quest), hadB: await num(b, quest), r0: refusals(ctx, b, quest, want) };
    return { ...s, boxes: (await night(ctx, [a]))[0] };
  });
  await stageWithin(a, quest, want, 10_000);
  ofPlayer(ctx, P, n, a, judgeSlept({ boxes, had: hadA, now: await num(a, quest), want }), `${quest} ${want} in their own sleep`);
  await until(ctx, async () => await num(b, quest) !== hadB, STAYS_MS);
  const wrong = judgeAwake({ had: hadB, now: await num(b, quest), refused: refusals(ctx, b, quest, want) > r0, want });
  if (wrong && !wrong[0]) throw new Unjudged(wrong[1]);
  ofPlayer(ctx, P, n, b, wrong?.[1], `awake, and still at ${hadB}`);
}
const zombies = async (c) => Object.values(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'))).filter((r) => low(r) === ZOMBIE).length;

export const PARTS = {
  async 239101(ctx, P) {
    const Q = HULEEYA.quest, H = HULEEYA.rec;
    const [a, b] = await friends(ctx, P, 'hul', CLUB.cell, [['a1_v_vivecinformants', 1, "Caius's orders (s1101)"], [Q, 15, 'the three were talked round (s1650)']]);
    const askAlong = async (c) => {
      await converse(ctx, c, H, HULEEYA.TALK);
      await closeAll(c).catch(() => {});
      const f = await aiProbeUntil(ctx, c, H, follows, LONG);
      if (!f.ok) throw new Error(`${c.name}: he does not follow after the line (${f.said})`);
      await ctx.sleep(4_000); // the simulator is still making their copy (s2238)
    };
    const credited = await P.setup('they set out with him', async () => {
      await stir([a, b]);
      await askAlong(a);
      return stageWithin(b, Q, 18, 20_000);
    });
    verdict(judgeParted({ credited, away: true, back: true }));
    await P.setup('all three in the Waistworks', async () => {
      await jump(ctx, a, CLUB.via, HALL.cell, HALL.at, 'the door, he comes along');
      await a.waitFor(standingExpr(H), LONG, 'A sees him in the hall');
      await jump(ctx, b, CLUB.via, HALL.cell, nth(HALL.at, 1), 'the door, after them');
      await b.waitFor(standingExpr(H), LONG, 'B sees him in the hall');
      await ctx.sleep(8_000); // the server notes where the two stand together
    });
    const away = await P.setup('A takes him back into the Cornerclub, B stays', async () => {
      await jump(ctx, a, HALL.via, CLUB.cell, CLUB.at, 'back through the door, he comes along');
      await a.waitFor(standingExpr(H), LONG, 'A sees him in the Cornerclub');
      if (!await until(ctx, async () => !await b.eval(standingExpr(H)), 30_000)) return false;
      await ctx.sleep(20_000); // longer than the server waits for somebody who has parted
      return !await b.eval(standingExpr(H));
    });
    verdict(judgeParted({ credited, away, back: true }));
    const parted = () => srvEvents(ctx, 'phase.escort_parted').length, p0 = parted();
    await P.setup('B leaves the party', async () => {
      await b.cmd('social:PartyLeave:');
      await b.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length < 2`, STEP, 'B is in no party');
    });
    const back = await b.waitFor(standingExpr(H), BACK_MS, 'he waits for B').then(() => true, () => false);
    ctx.log(`   after B left the party: the server let B out of the walk ${parted() - p0} time(s), and B ${back ? 'sees him in the hall' : 'does not see him'}`);
    ofPlayer(ctx, P, 239101, b, verdict(judgeParted({ credited, away, back })), 'he waits in the hall');
    // Both walks to their end, the one of the leader first.
    await jump(ctx, a, CLUB.via, SHOP.cell, SHOP.at, "to Jobasha's, he comes along");
    const doneA = await stageWithin(a, Q, 20, LONG);
    ofPlayer(ctx, P, 239101, a, doneA ? null : `brought him to Jobasha's and the journal has ${await num(a, Q)} instead of 20`, "brought him to Jobasha's, 20");
    if (await num(b, Q) !== 18) P.fault(`${b.name}: at ${await num(b, Q)} by the walk of somebody they no longer play with`);
    if (!back) return;
    if (!(await aiProbeUntil(ctx, b, H, follows, 20_000)).ok) { ctx.log('   he waits and does not follow by himself: B asks him again'); await askAlong(b); }
    await ctx.sleep(4_000);
    await jump(ctx, b, HALL.via, SHOP.cell, nth(SHOP.at, 1), "to Jobasha's, he comes along");
    const doneB = await stageWithin(b, Q, 20, LONG);
    ofPlayer(ctx, P, 239101, b, doneB ? null : `brought him to Jobasha's and the journal has ${await num(b, Q)} instead of 20`, "brought him to Jobasha's, 20");
  },
  async 239102(ctx, P) {
    const Q = 'a1_dreams';
    const [a, b] = await friends(ctx, P, 'dream', CAIUS_HOUSE.cell, [ORDERS, PAST, [Q, 1, 'the first dream: s2057'], ['a1_6_addhiranirrinformant', 45, 'the informant in Vivec (s1101)']], { before: (c) => sleepersRun(ctx, c) });
    const boxes = await P.setup('both sleep in the same moment', () => night(ctx, [a, b]));
    for (const [i, c] of [a, b].entries()) {
      await stageWithin(c, Q, 5, 10_000);
      ofPlayer(ctx, P, 239102, c, judgeSlept({ boxes: boxes[i], had: 1, now: await num(c, Q), want: 5 }), 'the second dream, both asleep');
    }
    await P.setup('the third dream is due', async () => {
      for (const c of [a, b]) if (await num(c, Q) !== 5) throw new Error(`${c.name} is not at 5`);
      for (const c of [a, b]) await stageByHook(ctx, c, 'a1_10_mehramilo', 50, 'the priestess (s2057)');
    });
    await oneSleeps(ctx, 239102, P, a, b, Q, 10);
    const had = await num(b, Q), [n] = await P.setup('B sleeps', () => night(ctx, [b]));
    await stageWithin(b, Q, 10, 10_000);
    ofPlayer(ctx, P, 239102, b, judgeSlept({ boxes: n, had, now: await num(b, Q), want: 10 }), 'the third dream, a night later');
  },
  async 239103(ctx, P) {
    const Q = 'a1_sleepersawake';
    const [a, b] = await friends(ctx, P, 'attack', CAIUS_HOUSE.cell, [ORDERS, PAST, ['a1_dreams', 15, 'the four dreams: s2057 and 239102'], [Q, 1, 'a Sleeper spoke to them: s1107'], ['a2_2_6thhouse', 50, 'Ilunibi (s492)']],
      { health: 5, before: (c) => sleepersRun(ctx, c) });
    const attacked = async (c, z0) => {
      const came = await until(ctx, async () => await zombies(c) > z0, 30_000);
      ofPlayer(ctx, P, 239103, c, came ? null : 'the box came and no Ash Zombie did', 'attacked by an Ash Zombie');
    };
    const [za, zb] = [await zombies(a), await zombies(b)];
    await oneSleeps(ctx, 239103, P, a, b, Q, 3);
    await attacked(a, za);
    ctx.log(`   B, awake beside, sees ${await zombies(b) - zb} new Ash Zombie(s)`);
    seam(ctx, a, 'the zombie killed by hitn: blows');
    const k = await killUntil(ctx, a, ZOMBIE, { dmg: 400, every: 1_500, budgetMs: 60_000 }).catch((e) => ({ how: String(e.message).split('\n')[0] }));
    ctx.log(`   the zombie: ${k.how}`);
    const { had, z, n } = await P.setup('B sleeps', async () => ({ had: await num(b, Q), z: await zombies(b), n: (await night(ctx, [b]))[0] }));
    await stageWithin(b, Q, 3, 10_000);
    ofPlayer(ctx, P, 239103, b, judgeSlept({ boxes: n, had, now: await num(b, Q), want: 3 }), 'the attack in their own sleep');
    await attacked(b, z);
  },
  async 239104(ctx, P) {
    const D = DRALAS;
    const cs = await friends(ctx, P, 'freed', D.from, [ORDERS]), [a, b] = cs;
    const ask = async (c) => {
      const r = await converse(ctx, c, D.rec, [{ topic: D.topic }], { side: c === a ? 0 : Math.PI, keepOpen: true });
      await closeAll(c).catch(() => {});
      return [String(r.info), ...(r.responses ?? []).filter((x) => x && x.type !== 'voice').map((x) => String(x.info))];
    };
    const repOf = (d) => Number(d?.stats?.reputation ?? 0);
    /** The reputation in the server's record: `want`, or what it is after `ms`. */
    const rep = async (c, want, ms) => { await recordOf(ctx, c.name, (d) => repOf(d) === want, ms); return repOf(await recordOf(ctx, c.name)); };
    await P.setup('beside her, at noon', async () => {
      for (const c of cs) await restTo(ctx, c, 12); // at night she speaks first
      for (const [i, c] of cs.entries()) { await goOut(ctx, c, D.via, { x: D.at.x + 60 + 45 * i, y: D.at.y, z: D.at.z + 10 }, D.cell); await c.waitFor(standingExpr(D.rec), LONG, `${c.name} sees her`); }
      const said = await ask(a);
      if (!said.some((i) => D.BOUND.includes(i))) throw new Error(`the control: she is not the Sixth House's before the end (${said.join(', ')})`);
      for (const c of cs) await stageByHook(ctx, c, 'c3_destroydagoth', 50, 'the end of Dagoth Ur (s2059)');
      await stir(cs);
    });
    const had = await P.setup('their reputation before', async () => { await ctx.sleep(10_000); return Promise.all(cs.map(async (c) => { const d = await recordOf(ctx, c.name); if (!d) throw new Error(`no record of ${c.name}`); return repOf(d); })); });
    const visit = async (i, want) => {
      const c = cs[i], infos = await ask(c);
      await stageWithin(c, D.quest, 1, 10_000);
      if (want === 'again') await ctx.sleep(12_000); // a second one would be written by now
      const s = { infos, stage: await stageNow(c, D.quest), rise: await rep(c, had[i] + 1, 40_000) - had[i] };
      ofPlayer(ctx, P, 239104, c, judgeThanks(s, want), want === 'again' ? 'asked again, nothing more' : 'her thanks, and one reputation');
    };
    await visit(0, 'thanks');
    await ctx.sleep(STAYS_MS);
    const [stage, now] = [await stageNow(b, D.quest), repOf(await recordOf(ctx, b.name))];
    ofPlayer(ctx, P, 239104, b, stage || now !== had[1] ? `did not ask, and has ${stage ?? 'nothing'} in the journal and a reputation of ${now} after ${had[1]}` : null, "nothing yet by the friend's thanks");
    await visit(1, 'thanks');
    await visit(0, 'again');
  },
};

export default async (ctx) => runParts(ctx, '2,-13', { id: 's2391', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2391_ONLY);
