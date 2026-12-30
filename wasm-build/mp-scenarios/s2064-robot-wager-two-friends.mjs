// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2064 (OT3-1063): IGNATIUS'S ROBOTS, TWO FRIENDS IN A PARTY, ONE SAYS NO AND ONE BETS (findings 472 and 473).
//
// Both help him with his robots (MS_BattleBots1 to 20: his script brings them in once the player has been out of the
// house). A turns the wager down (90, an ending): B, beside A, stays at 20 (473). That answer starts A's fight, and
// the robot that falls in it is not counted for B (472): it stands again for B once B has left the
// party (a member beside the leader stands in the leader's world). B bets, sees their own fight and is told they won or
// lost (70 or 80), while A keeps 90. The minutes of the fight are logged (472's rule remembered who ordered it for two minutes; since 1478 for as long as they stand by).
//
// THE WALK OUT (finding 1478), a line of its own: "s2064 1478: PASS | FAIL | NOT JUDGED". B pays 50, sees both robots on their feet, leaves the house
// for OUT_S seconds with A still in it, and comes back. PASS: one of them falls, B reads 70 with the 50 gone or 80 with 50 more than before, and ten
// seconds later neither the stage nor the gold has moved. NOT JUDGED (no pass): a robot had fallen before the door, or lay there on the return. FAIL
// is a finding as well: the run is red. It adds about 40 s. Not covered: a reload, a restart (server/test/botfight1478.test.ts).
//
// [sharing] scriptClasses is on here only: with it off the server drops the robots' own StartCombat (finding 184) and
// no wager is ever settled. SEAMS: the scrap and the cogs (give:), the walk out of the house and back.
import assert from 'node:assert/strict';
import { closeAll } from './_dialogue.mjs';
import { converse } from './_contract.mjs';
import { LONG, countOf, countUntil, mirror } from './_journey.mjs';
import { SCRIPT_CLASSES_RULES, srvEvents } from './_phase.mjs';
import { STORY_RULES, playStory, stageNow, storyEnv } from './_story.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = storyEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

const HOUSE = "Mournhold, Ignatius Flaccus' House", OUTSIDE = 'Mournhold Temple: Reception Area', Q = 'ms_battlebots1';
const HOST = 'ignatius_flaccus', BOTS = ['centurion_sphere_bbot1', 'centurion_steam_bbot2'];
const ignatius = { npc: HOST, cell: HOUSE, at: [155, -330, -370] };

export const ANCHORS = { "mournhold, ignatius flaccus' house": 'in_mh_int_stairs_01', 'mournhold temple: reception area': 'granny varis' };

/** Until one of the robots lies dead for `c`; the seconds it took. */
async function settled(S, c, t0) {
  let said = 0;
  for (const until = Date.now() + 300_000; Date.now() < until; await S.ctx.sleep(1_000)) {
    const p = await mirror(c, 'actorProbe');
    // Where they are: r-s2064 (28 December) had them walk for five minutes without a blow, and nothing said where.
    if (Date.now() - said > 15_000) { said = Date.now(); S.log(`   ${c.name}: ${BOTS.map((r) => `${r} ${p[r] ? `(${Math.round(p[r].x)},${Math.round(p[r].y)},${Math.round(p[r].z)}) hp ${p[r].hp ?? p[r].health ?? '?'}` : 'not seen'}`).join('; ')}`); }
    if (BOTS.some((r) => p[r]?.dead === true)) { const s = Math.round((Date.now() - t0) / 1000); S.log(`   ${c.name}'s robots fought ${s} s`); return; }
  }
  throw new Error(`${c.name}: no robot fell within 5 minutes (${JSON.stringify(BOTS)})`);
}

async function decline(S, c, m) {
  for (const x of S.both) for (const r of BOTS) await S.sees(x, r);
  await converse(S.ctx, c, HOST, [{ topic: 'friendly wager', expectInfo: '182162439343607829' }, { choice: 2, expectInfo: '2787025319301892573' }]);
  const t0 = Date.now();
  await S.at(c, Q, 90);
  await settled(S, c, t0);
  await closeAll(c).catch(() => {});
  if (Number(await stageNow(m, Q)) !== 20) S.find(`${m.name} reads ${Q} ${await stageNow(m, Q)} after ${c.name} turned the wager down: the other's ending (finding 473)`);
}

const OUT_S = 10, STAKE = 50, FELL_OUT = 'a robot fell while they were out';
const fallen = async (c) => { const p = await mirror(c, 'actorProbe'); return BOTS.filter((r) => p[r]?.dead === true); };
/** Out of the house and in again while the robots fight; why the verdict cannot be given, or null. */
async function walkOut(S, c) {
  await closeAll(c).catch(() => {});
  if ((await fallen(c)).length) return 'a robot had fallen before the door';
  const again = () => srvEvents(S.ctx, 'quest.fight_again').filter((e) => e.from === c.name).length, n0 = again();
  await S.move(c, OUTSIDE, [-273, -180, -754], 'out in the middle of the fight');
  await S.ctx.sleep(OUT_S * 1000);
  await S.move(c, HOUSE, [155, -330, -370], 'and in again');
  await S.sees(c, HOST);
  const lies = await fallen(c);
  await S.ctx.sleep(6_000); // the server's pass gives the order again a moment after they are back
  S.log(`   s2064 1478: readings: out ${OUT_S} s, fallen on the return: ${lies.join(', ') || 'none'}; the server gave the fight again ${again() - n0} times`);
  return lies.length ? FELL_OUT : null;
}

async function bet(S, c, m) {
  // The robot that fell for the other stands again for whoever did not lose it.
  // Beside the leader a member stands in the leader's world, and there the robot has fallen for good (z-s2064, 29 December: six minutes). B goes on alone, as a player has to.
  await c.cmd('social:PartyLeave:');
  await c.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length < 2`, 20_000, `${c.name} has left the party`);
  const t0 = Date.now();
  for (const r of BOTS) await S.sees(c, r, 120_000).catch((e) => S.find(`${c.name}, who has not bet and is alone again, has no ${r} after 2 minutes: ${m.name}'s fight was counted for them (finding 472): ${String(e.message).split('\n')[0]}`));
  S.log(`   both robots stood for ${c.name} after ${Math.round((Date.now() - t0) / 1000)} s`);
  const had = await countOf(c, 'gold_001');
  await converse(S.ctx, c, HOST, [{ topic: 'friendly wager', expectInfo: '182162439343607829' }, { choice: 1, expectInfo: '818122406966925399' }, { choice: 3, expectInfo: '1924130161803530107' }, { choice: 5, expectInfo: '2067022270107619326' }], { side: Math.PI });
  const t1 = Date.now(), purse = had - STAKE;
  let why = 'the walk out itself failed', told = false;
  const verdict = (v, said) => { told = true; S.log(`   s2064 1478: ${why ? `NOT JUDGED: ${why}` : v}: ${said}`); };
  try {
    why = await walkOut(S, c);
    // Whoever is out when a robot falls gets their fight when it stands again, minutes later: not waited for here.
    if (why === FELL_OUT) { verdict('', 'the result is not waited for'); await S.hook(c, Q, 70, FELL_OUT); return; }
    await settled(S, c, t1);
    // He speaks first; 70 lost, 80 won.
    if (!(await S.at(c, Q, 70, 45_000))) { await closeAll(c).catch(() => {}); await converse(S.ctx, c, HOST, []); }
    assert.ok(await S.at(c, Q, 70), `${c.name}'s wager is not settled (${Q} ${await stageNow(c, Q)})`);
    await closeAll(c).catch(() => {});
    const stage = Number(await stageNow(c, Q)), right = stage === 80 ? purse + 2 * STAKE : purse;
    const gold = await countUntil(S.ctx, c, 'gold_001', (n) => n === right, 15_000);
    await S.ctx.sleep(10_000);
    const later = [Number(await stageNow(c, Q)), await countOf(c, 'gold_001')];
    const good = (stage === 70 || stage === 80) && gold === right && later[0] === stage && later[1] === right;
    const said = `stage ${stage}, gold ${had} before the bet, ${gold} after the result, right is ${right}; ten seconds later stage ${later[0]}, gold ${later[1]}`;
    verdict(good ? 'PASS' : 'FAIL', said);
    if (!good) S.find(`${c.name}'s wager was not settled once with the right money (finding 1478): ${said}`);
  } catch (e) {
    if (!told) verdict('FAIL', String(e.message).split('\n')[0]);
    throw e;
  }
}

export const STEPS = [
  { by: 'a', friend: 'first', q: Q, stage: 1, ...ignatius, talk: [['repair my bots', '10923285933072112500'], [1, '3156351741324213962']] },
  { by: 'b', q: Q, stage: 10, ...ignatius, pre: [{ item: ['ingred_scrap_metal_01', 10], why: 'the scrap' }], talk: [['repair my bots', '1899319002101522916'], [3, '26701409899124786']] },
  { by: 'a', q: Q, stage: 20, ...ignatius, pre: [{ item: ['misc_dwrv_gear00', 3], why: 'the cogs' }], talk: [['repair my bots', '875679122944424998'], [5, '5583116162348726197']] },
  // IgnatiusCellCheck: the robots are whole when the player has been out; the friend's own runs by the credit.
  { by: 'a', friend: 'free', name: 'out of the house', cell: OUTSIDE, at: [-273, -180, -754], run: (S) => S.ctx.sleep(3_000) },
  { by: 'a', friend: 'free', q: Q, stage: 90, name: 'A turns the wager down', cell: HOUSE, at: [155, -330, -370], ms: LONG, run: decline },
  { by: 'b', friend: 'free', q: Q, stage: 70, name: 'B bets on the sphere', ms: LONG, preBoth: [{ item: ['gold_001', 50], why: 'the stake' }], run: bet,
    also: async (S, w, m) => { if (Number(await stageNow(m, Q)) !== 90) S.find(`${m.name} reads ${Q} ${await stageNow(m, Q)}, not their own 90`); } },
];

export const SPEC = {
  tag: 'st9', start: HOUSE, peer: HOUSE, anchors: ANCHORS, steps: STEPS, tough: 3, quests: [Q],
  stranger: { cell: HOUSE, stands: [HOST], hidden: BOTS },
  what: 's2064 the robot wager by two friends',
  pass: 'A turned the wager down and B, beside A, kept their own: the fight A set off counted for A alone, B bet, saw their own fight and was paid or not; both keep their ending after a relog; a stranger finds no robots',
};

export default (ctx) => playStory(ctx, SPEC);
