// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1755: THE TWO VAMPIRE DUELS THAT ARE JUDGED BY A SCRIPT ON THE PLAYER'S OWN SCREEN, FOR TWO VAMPIRES
// (VA_VampRich 60 -> 65 -> 70 -> 80 and VA_VampCurse 70 -> 90). OT3-1906 (docs/quest-audit/guilds.md). No scenario plays
// either; both rest on what a client-class script reads and orders about an NPC the sim peer runs.
// The ids, read from Morrowind.esm (pinned by server/test/scenarios1906.test.ts):
//   VA_VampRich, "Ald-ruhn, Llethri Manor Bedrooms": Fathasa Llethri asks (20, choice 1: 30), her son Sanvyn (sanvynScript,
//     AI Fight 30) is argued with (50, 60), then fought: the script waits for GetTarget Player, remembers half the player's
//     health, and when it is reached stops the fight, writes 65 and greets (70). Fathasa pays with a ring (80).
//   VA_VampCurse, "Salvel Ancestral Tomb": Mastrius (mastriusScript, AI Fight 30) is told his story, asks for a shield and a
//     daedra's heart, asks for the player's strength (60, choice 1: 70); the script fades the screen, drains the player and
//     greets, the greeting writes 90 and starts the fight, and at 90 the script gives him his strength back.
// What it proves, per character: every INFO is the retail one; each duel is the duellist's own fight (B, standing beside,
//   is not hurt, sees the man standing and keeps their stage); the yield at half health comes from the duellist's own
//   health; the ring is paid once each; Mastrius, killed by A, still stands for B, who then plays both; the records and a
//   relog keep the stages. 90 is the last stage retail writes for VA_VampCurse.
// SEAMS (logged): the clan by mwscript: StartScript Vampire_Aundae_PC (s728 plays the infection), the shield and the heart
// by give: (Bthuand is not played), the trip by PositionCell, one hitn: blow to begin Sanvyn's fight, the kill of
// Mastrius by hitn:, bounty:0 after each blow (an assault in his mother's sight), toughen before each duel.
// NOT PROVED: Mastrius' restored statistics on the peer (phasefork.test.ts has the orders); a fight won by the player's
// own swings.
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SCRIPT_CLASSES_RULES, killUntil, scriptClassesEnv, standingExpr } from './_phase.mjs';
import { STEP, barsOf, countOf, give, hasExpr, toughen } from './_journey.mjs';
import { goodbye } from './_dialogue.mjs';
import { clearOf } from './_guildline.mjs';
import { MARKS, converse, findings, inDialogue, jump, pair, reaches, relogBoth, runLine, seam, stageNow, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 75 * 60_000;

export const MANOR = 'Ald-ruhn, Llethri Manor Bedrooms', TOMB = 'Salvel Ancestral Tomb';
export const SON = 'sanvyn llethri', MOTHER = 'fathasa llethri', CURSED = 'mastrius';
export const SON_AT = { x: -104, y: 860, z: -110 }, CURSED_AT = { x: 1286, y: -3410, z: 590 };
export const RICH = 'va_vamprich', CURSE = 'va_vampcurse', RING = 'ring_fathasa_unique', SHIELD = 'spell_breaker_unique', HEART = 'ingred_daedras_heart_01';
/** Every line by speaker, in order: { topic } or { choice }, the INFO, and the stage it writes. */
export const ASK = [{ topic: 'because of my son', expectInfo: '1456843831407910377', stage: 20 }, { choice: 1, expectInfo: '287729144134582816', stage: 30 }];
export const ARGUE = [{ topic: 'submit myself', expectInfo: '27705168951333023459' }, { choice: 2, expectInfo: '89033079519326591', stage: 50 },
  { choice: 4, expectInfo: '30742075127519401' }, { choice: 6, expectInfo: '2400831361214927528' }, { choice: 8, expectInfo: '847686501806225829', stage: 60 },
  { choice: 10, expectInfo: '114258073139804507' }];
export const PAID = [{ topic: 'convinced my son', expectInfo: '2644813540383817125', stage: 80 }];
export const TELL = [{ topic: 'my imprisonment', expectInfo: '668886872354931319', stage: 20 }, { topic: 'way to escape', expectInfo: '3145650071658710677', stage: 30 },
  { choice: 1, expectInfo: '31931137473110828419', stage: 40 }];
export const FREE = [{ topic: 'way to escape', expectInfo: '820545132715116915' }, { topic: 'spell breaker', expectInfo: '156044058427417824', stage: 55 },
  { topic: 'one thing further', expectInfo: '12020956056429542', stage: 60 }, { choice: 1, expectInfo: '6541224493213219367', stage: 70 }];
/** The lines the scripts force: { npc, INFO, the stage it writes }. */
export const FORCED = { [RICH]: { npc: SON, info: '16645616668429975', from: 65, stage: 70 }, [CURSE]: { npc: CURSED, info: '25867274131901607', from: 70, stage: 90 } };
const CLAN = 'Vampire_Aundae_PC';

const health = async (c) => { const h = await barsOf(c); assert.ok(h, `${c.name} reports no health (selfStats)`); return h.c; };
const last = (lines) => lines.filter((l) => l.stage).at(-1).stage;
async function talk(ctx, c, npc, lines, quest, side) {
  await converse(ctx, c, npc, lines, { side });
  await reaches(c, quest, last(lines), `${npc}'s lines`);
}
/** Closes the greeting a script forced, if it is still up. */
const close = async (c) => { if (await inDialogue(c)) await goodbye(c).catch(() => {}); };

async function sanvyn(ctx, f, c, other, side) {
  await talk(ctx, c, MOTHER, ASK, RICH, side);
  await talk(ctx, c, SON, ARGUE, RICH, side);
  const theirs = await stageNow(other, RICH), hurt = await health(other), start = await health(c);
  seam(ctx, c, `one hitn: blow begins the fight with ${SON}`);
  await c.cmd(`hitn:${SON}:1`);
  await c.cmd('bounty:0');
  let low = start;
  for (const until = Date.now() + 6 * 60_000; Date.now() < until && !((await stageNow(c, RICH)) >= 65); await ctx.sleep(1_000)) low = Math.min(low, await health(c));
  const at = await stageNow(c, RICH);
  assert.ok(at >= 65, `${c.name}: ${SON} never yielded: ${RICH} reads ${at}, health went from ${start} to ${low} (65 is written at half)`);
  if (low > start * 0.6) f.add(`${c.name}: ${SON} yielded at ${low} of ${start} health, long before half`);
  await reaches(c, RICH, 70, `${SON}'s greeting after the yield`);
  await close(c);
  const after = await health(c);
  await ctx.sleep(15_000);
  if ((await health(c)) < after - 1) f.add(`${c.name} was still being hurt after ${SON} yielded (${after} -> ${await health(c)})`);
  if ((await health(other)) < hurt - 1) f.add(`${other.name} was hurt in ${c.name}'s duel (${hurt} -> ${await health(other)})`);
  if (!(await other.eval(standingExpr(SON)))) f.add(`${other.name} does not see ${SON} standing during ${c.name}'s duel`);
  if ((await stageNow(other, RICH)) !== theirs) f.add(`${other.name}'s ${RICH} moved with ${c.name}'s duel: ${await stageNow(other, RICH)}, was ${theirs}`);
  const [mine0, theirs0] = [await countOf(c, RING), await countOf(other, RING)];
  await talk(ctx, c, MOTHER, PAID, RICH, side);
  if ((await countOf(c, RING)) !== mine0 + 1) f.add(`${c.name} holds ${await countOf(c, RING)} ${RING} after the hand-in, had ${mine0}`);
  if ((await countOf(other, RING)) !== theirs0) f.add(`${other.name}'s ${RING} count moved with ${c.name}'s hand-in`);
}

async function mastrius(ctx, f, c, other, side) {
  await talk(ctx, c, CURSED, TELL, CURSE, side);
  seam(ctx, c, `${SHIELD} and ${HEART} by give: (Bthuand is not played)`);
  await give(ctx, c, SHIELD);
  await give(ctx, c, HEART);
  const theirs = await stageNow(other, CURSE), hurt = await health(other);
  await talk(ctx, c, CURSED, FREE, CURSE, side);
  const full = await health(c);
  // the fade (7 s), the drain, 7 s more, the forced greeting that writes 90 and starts the fight
  await reaches(c, CURSE, 90, `${CURSED}'s forced greeting after the drain`, 90_000);
  if ((await health(c)) > full * 0.6) f.add(`${c.name}: ${CURSED} took no strength (${full} -> ${await health(c)}, the script takes 60 %)`);
  await close(c);
  seam(ctx, c, `${CURSED} killed by hitn: blows through the peer's holder`);
  const k = await killUntil(ctx, c, CURSED, { dmg: 400, every: 1_500, budgetMs: 180_000 });
  assert.ok(k.n >= 0, `${c.name} could not kill ${CURSED} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await c.cmd('bounty:0');
  if ((await stageNow(other, CURSE)) !== theirs) f.add(`${other.name}'s ${CURSE} moved with ${c.name}'s duel: ${await stageNow(other, CURSE)}, was ${theirs}`);
  if ((await health(other)) < hurt - 1) f.add(`${other.name} was hurt in ${c.name}'s fight with ${CURSED} (${hurt} -> ${await health(other)})`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,6')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'duels', MANOR);
  for (const c of [a, b]) {
    await c.waitFor(standingExpr(SON), 120_000, `${c.name} sees ${SON}`);
    seam(ctx, c, `StartScript ${CLAN} (the infection is s728's ground)`);
    await runLine(ctx, c, SON, `StartScript ${CLAN}`);
    await c.waitFor(hasExpr('globalVars', 'pcvampire', 1), STEP, `${c.name}: PCVampire 1`);
    // At 40 health one blow of his flameblade (a vampire is weak to fire) goes from above half to dead.
    await toughen(ctx, c, 3);
  }
  // --- VA_VampRich: A with B beside, then B.
  await sanvyn(ctx, f, a, b, 0);
  await sanvyn(ctx, f, b, a, Math.PI);
  ctx.log('ok: each of them fought Sanvyn Llethri down to their own half');

  // --- VA_VampCurse: A with B beside, then B on a Mastrius A has already killed.
  for (const c of [a, b]) {
    await toughen(ctx, c, 3); // 400: Mastrius takes 60 % of it and then strikes with a daedric katana
    await jump(ctx, c, SON, TOMB, CURSED_AT, 'the way to the tomb is not played');
    await c.waitFor(standingExpr(CURSED), 120_000, `${c.name} sees ${CURSED}`);
  }
  // in_tomb_all_lev puts one 700 units off: its blows on the one who stands by would read as the duel's.
  await clearOf(ctx, a, 'ancestor_ghost');
  await mastrius(ctx, f, a, b, 0);
  await b.waitFor(standingExpr(CURSED), 30_000, 'gone').catch(() => f.add(`B does not see ${CURSED} standing after A killed him`));
  await mastrius(ctx, f, b, a, Math.PI);
  ctx.log('ok: each of them freed and fought Mastrius');

  // --- the records and a relog.
  await ctx.sleep(6_000);
  for (const who of ['a', 'b']) {
    const d = await stored(ctx, MARKS[who]);
    for (const [q, st] of [[RICH, 80], [CURSE, 90]]) if (storedStage(d, q) !== st) f.add(`the server's record of ${who.toUpperCase()} holds ${q} at ${storedStage(d, q)}, not ${st}`);
  }
  [a, b] = await relogBoth(ctx, a, b, 'duels', boot);
  for (const c of [a, b]) for (const [q, st] of [[RICH, 80], [CURSE, 90]]) if ((await stageNow(c, q)) !== st) f.add(`${c.name} came back with ${q} at ${await stageNow(c, q)}, not ${st}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the two clan duels for two vampires');
  ctx.log("PASS: both duels are each vampire's own, judged by their own health, and the stages held over a relog");
}
