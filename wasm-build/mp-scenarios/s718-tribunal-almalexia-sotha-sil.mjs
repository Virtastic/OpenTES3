// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s718: TRIBUNAL, THE END IN THE CLOCKWORK CITY: SOTHA SIL'S BODY, ALMALEXIA'S FIGHT AND NO
// TELEPORTING, FOR TWO PLAYERS (OT3-646, beat "the Almalexia fight in Sotha Sil: a protected story
// actor, licence and fork; the Clockwork City with teleporting disabled"). From Tribunal.esm,
// Sotha Sil, Dome of Sotha Sil:
//   - TribunalMain (a startup global script): DisableTeleporting while the player's cell starts
//     "Sotha Sil,": an Intervention cast there takes the magicka and moves nobody.
//   - Sotha_SothaSil on in_sotha_sil00 (his body): on activation, a message box and Journal
//     TR_SothaSil 50, its local `state` 1 -- a LOCAL OF A SHARED OBJECT, which the next
//     character's activation needs at 0. At TR_SothaSil >= 100 it also puts Mournhold's weather
//     back (ModRegion + ChangeWeather "Mournhold Region" 1) on the engine that runs it.
//   - Sotha_Alma on almalexia_warrior: disabled while the body's state is 0; within 240 u she
//     appears (enable, DisablePlayerControls, her speech), then SetFight 100 and Journal 70;
//     OnDeath: Journal 100 (story-kills.json: the licence to hurt her while on the quest).
// What it proves:
//   1. A (TR_SothaSil 20 by hook) casts Almsivi Intervention in the dome: magicka is spent and A
//      is still in the dome (teleporting disabled on A's engine).
//   2. A activates the body (the box answered by its button): 50. B beside A without the quest:
//      journal unchanged, Almalexia still disabled for B.
//   3. A walks up: Almalexia appears for A, speaks, and A's journal reads 70; B still sees no
//      Almalexia (FINDING otherwise: A's quest put a hostile goddess into B's world).
//   4. A kills her with real blows: 100 on A's journal; B's journal does not move (the
//      bystander's OnDeath report refused, killEffectCheck enforce); A's weather overrides get
//      the Mournhold reset (w:mournhold region=1), B's do not.
//   5. B plays the same beat (FINDINGS: the body already used for B, Almalexia dead or missing
//      for B), then both relog; the stored records agree.
// THE HOOKS: quest: (TR_SothaSil 20: Almalexia's "must be stopped" and the transport, and the
// city's levers and machines between the Outer Flooded Halls and the dome, NOT played),
// learnspell:/setskill:/setmp: (prepareCast), press: (the real use key), activate:, toughen,
// hitn:, the quest bot (bot:msgbox:0 presses the body's Ok).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Sotha Sil, Dome of Sotha Sil" is a valid ?start= cell
// held by the peer; her speech's SayDone ends within 4 minutes in a harness browser;
// 60-point blows bring down her 3000 health within 7 minutes; her disabled state shows in actorProbeOff.
// SERVER CONFIG: killEffectCheck = "enforce", the scanner's real tables (story-kills).
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { disabledExpr, killUntil, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP, barsOf, cellOf, toughen } from './_journey.mjs';
import { bot } from './_dialogue.mjs';
import { prepareCast } from './_spell.mjs';
import { snapTo } from './_dayone.mjs';
import { MARKS, findings, pair, reaches, relogBoth, sameAs, skipped, snapshotOf, stageByHook, stageNow, stageWithin, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = '\n[sharing]\nkillEffectCheck = "enforce"\n';
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
const DOME = 'Sotha Sil, Dome of Sotha Sil';
const BODY = { rec: 'in_sotha_sil00', at: { x: 4032, y: 4096, z: 12288 } };
const ALMA = { rec: 'almalexia_warrior', at: { x: 4048, y: 3358, z: 12287 } };
const QUEST = 'tr_sothasil', RESET = 'w:mournhold region=1';
const WATCH = { quests: [QUEST], globals: [], actors: [ALMA.rec] };
// cd895b59 rerun (diag/s718.md, try 1): OT3-786 let the speech finish (70), then almalexia_warrior
// (level 100, 3000 health, 100-point attacks) killed A (335 health, 60-point blows) and killUntil
// read A's respawn as a kill. Now A's health is refilled every 2 s through the speech and the fight,
// blows are at the 1000 cap, and a death of either player or the striker leaving the dome fails by
// name. (Her fight being the shared copy, which also attacks B, is OT3-787.)
const ALMA_BLOW = 1000;
const maxHp = {}; // client name -> its toughened maximum
const lastBlows = (ctx) => String(ctx.serverLogTail(1e9)).split('\n')
  .filter((l) => /hit on peer/.test(l) && /almalexia/i.test(l)).slice(-4).map((l) => l.slice(0, 240));
const deathsOf = (ctx, re = /^sts-[ab]-/) => srvEvents(ctx, 'player.death').filter((e) => re.test(String(e.name)));
/** sethp to the toughened maximum every 2 s until `stop()` (a refill no fight outpaces). */
function keepFull(ctx, c) {
  let on = true;
  const run = (async () => { while (on) { if (maxHp[c.name]) await c.cmd(`sethp:${maxHp[c.name]}`).catch(() => {}); await ctx.sleep(2_000); } })();
  return async () => { on = false; await run; };
}

async function noTeleport(ctx, c) {
  await prepareCast(c, ctx, 'almsivi intervention', 'mysticism');
  const cell0 = await cellOf(c);
  for (let i = 0; i < 4; i++) {
    await c.cmd(`setmp:${c.mpPool}`);
    await ctx.sleep(1_500);
    await c.cmd('press:500');
    await ctx.sleep(3_000);
    const m = String(await c.eval('window.omw.state.selfMagicka||""')).split('/');
    if (Number(m[0]) < (c.mpPool || 100) - 5) break;
  }
  const spent = Number(String(await c.eval('window.omw.state.selfMagicka||""')).split('/')[0]) < (c.mpPool || 100) - 5;
  await ctx.sleep(5_000);
  assert.ok(spent, `${c.name}: the Intervention was never cast in the dome (no magicka spent): the check below would prove nothing`);
  assert.equal(await cellOf(c), cell0, `${c.name}: Almsivi Intervention took ${c.name} out of the Clockwork City (TribunalMain's DisableTeleporting did not hold)`);
  await c.cmd('stance:none');
}

async function endgame(ctx, c, side, f) {
  await snapTo(ctx, c, { x: BODY.at.x + 150, y: BODY.at.y + (side ? 100 : -100), z: BODY.at.z }, { cell: DOME, within: 400, what: "at Sotha Sil's body" });
  await c.cmd(`activate:${BODY.rec}`);
  let box = null;
  for (const until = Date.now() + STEP; !box && Date.now() < until;) { const r = await bot(c, 'msgbox', { allowFail: true }); if (r.msgbox) box = r; else await ctx.sleep(1_000); }
  if (box) await bot(c, 'msgbox:0', { what: "Ok on the body's box" });
  if (!(await stageWithin(c, QUEST, 50, STEP))) { f.add(`${c.name}: activating Sotha Sil's body did not write 50 (box ${box ? 'shown' : 'never shown'}): its local state already 1 from another character?`); return false; }
  await snapTo(ctx, c, { x: ALMA.at.x + 120, y: ALMA.at.y + 100, z: ALMA.at.z }, { cell: DOME, within: 300, what: 'where Almalexia appears' });
  if (!(await c.waitFor(standingExpr(ALMA.rec), LONG, 'x').then(() => true, () => false))) { f.add(`Almalexia never appeared for ${c.name} (${await c.eval(`JSON.stringify(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(ALMA.rec)}]||null)`)})`); return false; }
  // OT3-786 (sweeps of 468af73c and d28601ee): the peer's Sotha_Alma ran through her speech in ~4 s
  // (SayDone true at once on a --no-sound engine), went SetFight 100 in the shared world and killed
  // A, then B, while A's client was still on the first line; A respawned in -2,-9, left the dome and
  // never wrote 70. A death of either player during the speech now fails at once, by name, with the
  // peer's last blows on them, instead of waiting out 240 s.
  const deathsBefore = srvEvents(ctx, 'player.death').length;
  const stopFull = keepFull(ctx, c);
  const speech = reaches(c, QUEST, 70, "Almalexia's speech (Sotha_Alma)", 240_000);
  for (let done = false; !done;) {
    done = await Promise.race([speech.then(() => true), ctx.sleep(2_000).then(() => false)]);
    const died = srvEvents(ctx, 'player.death').slice(deathsBefore).filter((e) => /^sts-[ab]-/.test(String(e.name)));
    if (!done && died.length) {
      speech.catch(() => {});
      await stopFull();
      const blows = lastBlows(ctx); // the peer's "hit on peer" lines are simpeer.output text, not event names
      throw new Error(`${died.map((e) => `${e.name} died${e.killedBy ? ` (killed by ${JSON.stringify(e.killedBy)})` : ''}`).join(', ')} during Almalexia's speech, before ${c.name}'s ${QUEST} 70: the peer's Sotha_Alma did not wait on her lines (OT3-786) or fought in the shared world; last blows naming her: ${JSON.stringify(blows).slice(0, 800)}`);
    }
  }
  const k = await killUntil(ctx, c, ALMA.rec, { dmg: ALMA_BLOW, every: 800, budgetMs: 120_000 }); /* OT3-756: gone counts unless the striker left */
  await stopFull();
  const died = srvEvents(ctx, 'player.death').slice(deathsBefore).filter((e) => /^sts-[ab]-/.test(String(e.name)));
  assert.equal(died.length, 0, `${died.map((e) => e.name).join(', ')} died in Almalexia's fight; the peer's last blows naming her: ${lastBlows(ctx).join(' | ') || '(none in the tail)'}`);
  assert.ok(k.n >= 0, `Almalexia never died from ${c.name}'s blows (${k.why ?? k.how}; bars ${JSON.stringify(await barsOf(c))})`);
  assert.equal((await cellOf(c)).toLowerCase(), DOME.toLowerCase(), `${c.name} is not in the dome after killing Almalexia`);
  await reaches(c, QUEST, 100, 'her death (Sotha_Alma OnDeath)', LONG);
  await c.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf(${JSON.stringify(RESET)}) >= 0`, LONG, 'x')
    .catch(async () => f.add(`${c.name}: Sotha_SothaSil's Mournhold weather reset is not in the overrides ("${await c.eval('window.omw.state.weatherOverrides||""')}")`));
  return true;
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'sts', DOME);
  [maxHp[a.name], maxHp[b.name]] = await Promise.all([toughen(ctx, a, 5), toughen(ctx, b, 5)]);
  await stageByHook(ctx, a, QUEST, 20, "Almalexia's 'must be stopped', the transport and the Clockwork City's machines");

  // --- 1. no teleporting in the city.
  await noTeleport(ctx, a);

  // --- 2-4. A's end of the story; B beside A without it.
  for (const c of [a, b]) await c.waitFor(disabledExpr(ALMA.rec), LONG, `${c.name}: Almalexia is not disabled before the body is found`);
  await snapTo(ctx, b, { x: BODY.at.x + 250, y: BODY.at.y - 250, z: BODY.at.z }, { cell: DOME, within: 400, what: 'beside A' });
  const b0 = await snapshotOf(b, WATCH);
  const bBars0 = await barsOf(b);
  assert.ok(await endgame(ctx, a, 0, f), "A's end of the story stopped (see the findings)");
  await ctx.sleep(10_000);
  f.add(sameAs(b0, await snapshotOf(b, WATCH), 'B', 'A found the body and killed Almalexia'));
  // B IS NOT ATTACKED: A's Almalexia is A's (OT3-787 makes her fight A's private fork).
  assert.equal(deathsOf(ctx, new RegExp(`^${b.name}$`)).length, 0, `B (no quest) was killed during A's fight with Almalexia; the peer's last blows naming her: ${lastBlows(ctx).join(' | ') || '(none in the tail)'}`);
  const bBars1 = await barsOf(b);
  if (bBars0 && bBars1 && bBars1.c < bBars0.c) f.add(`B (no quest) lost health during A's fight with Almalexia (${bBars0.c} -> ${bBars1.c}): her shared copy attacked B (OT3-787)`);
  if (String(await b.eval('window.omw.state.weatherOverrides||""')).split(',').includes(RESET)) f.add("B's weather overrides hold A's Mournhold reset");

  // --- 5. B, the same beat.
  await stageByHook(ctx, b, QUEST, 20, 'B takes the same road');
  await endgame(ctx, b, Math.PI, f);
  await ctx.sleep(6_000);
  [a, b] = await relogBoth(ctx, a, b, 'sts', boot);
  assert.equal(await stageNow(a, QUEST), 100, `A's journal after the relog: ${await stageNow(a, QUEST)}`);
  const sa = await stored(ctx, MARKS.a), sb = await stored(ctx, MARKS.b);
  assert.equal(storedStage(sa, QUEST), 100, `A's stored ${QUEST}: ${storedStage(sa, QUEST)}`);
  if (storedStage(sb, QUEST) !== 100) f.add(`B's stored ${QUEST}: ${storedStage(sb, QUEST)}`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check('the Clockwork City for two players');
  ctx.log('PASS: no teleporting in the Clockwork City; each character found Sotha Sil, met and killed its own Almalexia; the bystander never saw her');
}
