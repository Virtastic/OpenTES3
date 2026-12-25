// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1751: A VAMPIRE CLAN'S LINE TO ITS END, FOR TWO VAMPIRES OF THE CLAN (VA_VampHunter 90 -> 100, then the penalty 110).
// OT3-1906 (docs/quest-audit/guilds.md). No scenario plays any of the clans' 13 quests. The three clan lines end the same
// way: the clan's head wants twelve rival vampires dead (the global VampKills, counted by each dead vampire's own script)
// and then lets the character feed from the clan's cattle; killing one of the cattle takes that right away again. The
// count is the character's own (finding 036). The cattle exist only as LEVELLED SPAWNS, the one quest target of its kind,
// so their script runs on a runtime body on the server's OnDeath grant (server/test/ondeathcredit.test.ts).
// The ids, read from Morrowind.esm (pinned by server/test/scenarios1906.test.ts):
//   clan:    Vampire_Aundae_PC: the clan's abilities, PCVampire 1, VampClan 1.
//   rivals:  RIVALS in "Druscashti, Upper Level", script Vampire_Quarra (AI Fight 90): OnDeath at VA_VampHunter 90 and
//            VampClan 1: VampKills + 1.
//   reward:  Dhaunayne Aundae, "Ashmelech", "future rewards": VampKills >= 12 = INFO 103726518175493063: 100; fewer =
//            INFO 3134424486613623741, no journal.
//   cattle:  LEVC in_vamp_cattle_aun (six refs, all in Ashmelech): CATTLE, each with cattleScript: OnDeath at 100: 110.
// What it proves, per character:
//   1. Both stand at eleven. A kills a rival with B beside: A reads twelve, B eleven.
//   2. Dhaunayne gives A the reward (100) and turns B away (still 90).
//   3. A kills one of the cattle: A reads 110. B, beside them, does not move.
//   4. B kills another rival: twelve, and B gets the reward too. A's stage and count do not move.
//   5. The server's records and a relog keep both.
// SEAMS (logged): the clan by mwscript: StartScript Vampire_Aundae_PC (s728 plays the infection), VA_VampHunter 90 by
// quest:, the first eleven kills by gvar:, the trips by PositionCell, the kills by hitn: through the holder, toughen.
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SCRIPT_CLASSES_RULES, killUntil, scriptClassesEnv, standingExpr } from './_phase.mjs';
import { STEP, globalOf, hasExpr, toughen } from './_journey.mjs';
import { MARKS, converse, findings, globalByHook, jump, pair, reaches, relogBoth, seam, stageByHook, stageNow, stored, storedGlobal, storedStage } from './_trib.mjs';
import { START, turnInto } from './_vampclan.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;

export const LAIR = 'Ashmelech', VIA = 'in_velothismall_ndoor_01', HEAD = 'dhaunayne aundae', HEAD_AT = { x: 3697, y: 4560, z: 3210 };
const SHOP_AT = { x: -197, y: -261, z: 145 }; // beside Arrille
export const RIVAL_LAIR = 'Druscashti, Upper Level', RIVAL_VIA = 'door_dwrv_load00', RIVALS = { a: 'pelf', b: 'knurguri' };
export const RIVAL_AT = { a: { x: 493, y: -20, z: -1000 }, b: { x: 349, y: -2480, z: -1004 } };
export const QUEST = 'va_vamphunter', COUNT = 'vampkills', WANTED = 12, TOPIC = 'future rewards';
export const INFO = { reward: '103726518175493063', notYet: '3134424486613623741' };
export const LIST = 'in_vamp_cattle_aun', CATTLE = ['cattle_dun_f01', 'cattle_dun_m01', 'cattle_red_f01', 'cattle_red_m01', 'cattle_bre_f01', 'cattle_bre_m01'];

const probe = async (c) => JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')) || '{}');
const count = async (c) => Number(await globalOf(c, COUNT));
async function kill(ctx, c, rec) {
  seam(ctx, c, `${rec} killed by hitn: blows through the peer's holder (the fight is not played)`);
  const k = await killUntil(ctx, c, rec, { dmg: 400, every: 1_500, budgetMs: 180_000 });
  assert.ok(k.n >= 0, `${c.name} could not kill ${rec} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await c.cmd('bounty:0');
}
const go = (ctx, c, from, to, at) => jump(ctx, c, from === LAIR ? VIA : RIVAL_VIA, to, at, 'the way between the two lairs is not played');

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  // Not in the lair: its vampires attack everybody who is not of the clan yet (as s1722 to s1724).
  let { a, b, boot } = await pair(ctx, 'clan', START.cell);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(START.rec), 180_000, `${c.name} sees ${START.rec}`);
    await toughen(ctx, c, 6); // the rivals' lair is full of them, and both stand in it
    await turnInto('aundae')(ctx, c);
    await stageByHook(ctx, c, QUEST, 90, "the hunter's own part of the quest is not played here");
    await globalByHook(ctx, c, COUNT, WANTED - 1, 'the first eleven rivals are not played');
    await jump(ctx, c, START.rec, LAIR, HEAD_AT, 'the way to the lair is not played');
  }
  const refused = async (c, side) => {
    await converse(ctx, c, HEAD, [{ topic: TOPIC, expectInfo: INFO.notYet }], { side });
    assert.equal(await stageNow(c, QUEST), 90, `${c.name} got the reward with ${await count(c)} kills`);
  };

  // --- 1. the twelfth rival is A's.
  for (const c of [a, b]) { await go(ctx, c, LAIR, RIVAL_LAIR, RIVAL_AT.a); await c.waitFor(standingExpr(RIVALS.a), 120_000, `${c.name} sees ${RIVALS.a}`); }
  await kill(ctx, a, RIVALS.a);
  await a.waitFor(hasExpr('globalVars', COUNT, WANTED), STEP, `A's ${COUNT} did not reach ${WANTED} after killing ${RIVALS.a} (it reads ${await count(a)})`);
  await ctx.sleep(5_000);
  if ((await count(b)) !== WANTED - 1) f.add(`B's ${COUNT} reads ${await count(b)} after A's kill, not ${WANTED - 1}`);

  // --- 2. the reward is A's.
  for (const c of [a, b]) { await go(ctx, c, RIVAL_LAIR, LAIR, HEAD_AT); await c.waitFor(standingExpr(HEAD), 120_000, `${c.name} sees ${HEAD}`); }
  await converse(ctx, a, HEAD, [{ topic: TOPIC, expectInfo: INFO.reward }], { side: 0 });
  await reaches(a, QUEST, 100, `${HEAD}'s reward (INFO ${INFO.reward})`);
  await refused(b, Math.PI);
  ctx.log('ok: A has the reward at twelve, B is turned away at eleven');

  // --- 3. the penalty: one of the cattle, a levelled spawn.
  let cow;
  for (const until = Date.now() + 90_000; Date.now() < until && !cow; await ctx.sleep(2_000)) { const p = await probe(a); cow = CATTLE.find((r) => p[r] && !p[r].dead); }
  assert.ok(cow, `A sees none of the cattle standing in ${LAIR} (probe: ${Object.keys(await probe(a)).join(' ')})`);
  await kill(ctx, a, cow);
  await reaches(a, QUEST, 110, `cattleScript's OnDeath on ${cow}`).catch((e) => f.add(`${e.message}: a levelled spawn's death script did not run for its killer`));
  if ((await stageNow(b, QUEST)) !== 90) f.add(`B reads ${QUEST} ${await stageNow(b, QUEST)} after A killed one of the cattle`);

  // The clan attacks its outcast on sight (finding 982), and Dhaunayne answers nobody while she fights: A leaves.
  await jump(ctx, a, VIA, START.cell, SHOP_AT, 'the outcast leaves the lair');

  // --- 4. B's own twelfth.
  await go(ctx, b, LAIR, RIVAL_LAIR, RIVAL_AT.b);
  await b.waitFor(standingExpr(RIVALS.b), 120_000, `B sees ${RIVALS.b}`);
  const before = { stage: await stageNow(a, QUEST), kills: await count(a) };
  await kill(ctx, b, RIVALS.b);
  await b.waitFor(hasExpr('globalVars', COUNT, WANTED), STEP, `B's ${COUNT} did not reach ${WANTED} after killing ${RIVALS.b} (it reads ${await count(b)})`);
  await go(ctx, b, RIVAL_LAIR, LAIR, HEAD_AT);
  await b.waitFor(standingExpr(HEAD), 120_000, `B sees ${HEAD}`);
  await converse(ctx, b, HEAD, [{ topic: TOPIC, expectInfo: INFO.reward }], { side: Math.PI });
  await reaches(b, QUEST, 100, `${HEAD}'s reward for B`);
  if ((await stageNow(a, QUEST)) !== before.stage || (await count(a)) !== before.kills) f.add(`A moved while B finished: ${QUEST} ${await stageNow(a, QUEST)}, ${COUNT} ${await count(a)}`);

  // --- 5. the records and a relog.
  await ctx.sleep(6_000);
  const want = { a: before.stage, b: 100 };
  for (const who of ['a', 'b']) {
    const d = await stored(ctx, MARKS[who]);
    if (storedStage(d, QUEST) !== want[who]) f.add(`the server's record of ${who.toUpperCase()} holds ${QUEST} at ${storedStage(d, QUEST)}, not ${want[who]}`);
    if (Number(storedGlobal(d, COUNT)) !== WANTED) f.add(`the server's record of ${who.toUpperCase()} holds ${COUNT} at ${storedGlobal(d, COUNT)}, not ${WANTED}`);
  }
  [a, b] = await relogBoth(ctx, a, b, 'clan', boot);
  for (const [c, st] of [[a, want.a], [b, want.b]]) {
    if ((await stageNow(c, QUEST)) !== st) f.add(`${c.name} came back with ${QUEST} at ${await stageNow(c, QUEST)}, not ${st}`);
    if ((await count(c)) !== WANTED) f.add(`${c.name} came back with ${COUNT} at ${await count(c)}, not ${WANTED}`);
  }
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("the clan's line for two vampires");
  ctx.log("PASS: each vampire's own twelfth kill earned their own reward, A's kill of the cattle cost only A, and a relog kept both");
}
