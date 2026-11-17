// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s453: THE LEVEL-UP THAT FOLLOWS A REAL REST, AND THE HEALTH POOL OF THE BODY THAT FIGHTS.
// Ticket OT3-439 ("level-up by real rest with max health on the peer body"). In Morrowind a level
// is earned by play and taken at rest: you sleep, the level-up dialog opens, three attributes are
// raised, and Health goes up by 10 % of Endurance (NpcStats::levelUp, fLevelUpHealthEndMult).
// s121 proves a base-health claim reaches the avatar (sethpbase:, a stand-in for the level-up);
// s150 proves a sleep heals. This ties them together with the engine's own level-up code.
//
// What it proves:
//   1. A sleeps eight hours through the real rest loop (sleep: hook: MWMechanics::rest + the
//      clock, per hour; not the clock-only rest:) and the server files the hours as A's personal
//      rest offset (time.personal). Under the default [rules] restSky = "shared" (053a05f4) only
//      whole days of that offset reach A's clock, so A's engine clock slews back onto the shared
//      sky: it is A's offset, not A's sky, that an 8 h rest moves (s150, s472).
//   2. The level-up the dialog's OK button makes (levelup: hook = mwmp applyLevelup =
//      MWMechanics::applyLevelup, the same call as levelupdialog.cpp) raises the level by one,
//      raises Endurance, and raises the health maximum by about a tenth of Endurance.
//   3. THE PEER'S BODY AGREES: the peer-reported bars (selfStats, the avatar's own report) show
//      the new, larger maximum within 20 s and keep it for a dozen further reports (no
//      snap-back to the old cap, s121/s150's shape), and the current health rose with it.
//   4. A fresh login keeps both: the level is one higher and the peer reports the new maximum.
// THE HOOKS, plainly: sleep: and levelup: stand in for the Rest window's button and the level-up
// dialog's OK; the arithmetic they run is the engine's.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM:
//   - fLevelUpHealthEndMult is the game's 0.1 (the assert allows 2 points of rounding slack).
//   - levelUp() with no pending level progress is accepted (its comment says "might be
//     necessary when levelup was invoked via console").
//   - the server accepts a +level step and a base-health rise of that size in one claim
//     (production checks are off in the harness; s390 covers them on).
// RETAIL DATA + the managed sim peer + an engine baked with TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, SEYDA } from './_phase.mjs';
import { STEP, barsOf, relogFresh } from './_journey.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const HOURS = 8;
const read = async (c, cmd, key) => {
  await c.eval(`window.omw.state.${key} = null; 'cleared';`);
  await c.cmd(cmd);
  await c.waitFor(`typeof window.omw.state.${key} === 'string'`, 15_000, `${cmd} answered`);
  return String(await c.eval(`window.omw.state.${key}`));
};
const levelOf = async (c) => Number(await read(c, 'levelof', 'levelOf'));
const enduranceOf = async (c) => Number(String(await read(c, 'attrof:endurance', 'attrOf')).split('/')[0]);
const timeOf = async (c) => JSON.parse(await c.eval('window.omw.state.gameTime||"{}"'));

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  let a = await ctx.launchClient('lvl-rest', '', BOOT);
  await a.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'the peer reports the bars (driving)');
  await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', STEP * 4, 'settled');
  const level0 = await levelOf(a), end0 = await enduranceOf(a);
  const bars0 = await barsOf(a);
  const t0 = await timeOf(a);
  ctx.log(`start: level ${level0}, endurance ${end0}, peer bars ${bars0.c}/${bars0.b}`);

  // --- 1. the rest.
  // OT3-757: Tribunal's dbattackScript rolls a Dark Brotherhood ambush on every rest (GetPCSleep,
  // Random 100, any level): WakeUpPC in the first hour, 0 hours slept, nothing filed (sweep of
  // ee5bc661, FLAKY). Its own exit is TR_dbAttack >= 50; this scenario is about the level-up.
  await a.cmd('quest:tr_dbattack:50');
  await a.waitFor(`Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()==="tr_dbattack"&&v>=50)`,
    STEP, 'TR_DBAttack reads 50 (the ambush script stands down)');
  await a.eval('window.omw.state.slept = ""; 1');
  await a.cmd(`sleep:${HOURS}`);
  await a.waitFor('String(window.omw.state.slept||"") !== ""', STEP, 'the engine answered the sleep');
  const slept = String(await a.eval('window.omw.state.slept'));
  assert.notEqual(slept, '-1', 'mp.restHours is not bound on this engine');
  assert.equal(slept, String(HOURS), `A slept ${slept} of ${HOURS} h: something woke A (WakeUpPC) or A died`);
  // The rest is PERSONAL (OT3-108): the server files it as A's own offset (m7.ts personalRest ->
  // time.personal). Under the default [rules] restSky = "shared" (053a05f4, OT3-278) only WHOLE
  // DAYS of it reach A's clock, so after 8 h the engine clock is back on the shared sky by design:
  // the old "+8 h on A's clock" check could only pass by catching the slew mid-way (s150's fix).
  let total = NaN;
  for (const until = Date.now() + STEP; Date.now() < until && !(total >= HOURS - 0.5); await ctx.sleep(1_000)) {
    const filed = String(ctx.serverLogTail(200_000)).split(String.fromCharCode(10))
      .filter((l) => l.includes('"event":"time.personal"') && l.includes(`"from":${JSON.stringify(a.name)}`))
      .map((l) => { try { return JSON.parse(l.slice(l.indexOf('{'))); } catch { return null; } }).filter(Boolean);
    total = filed.length ? Number(filed[filed.length - 1].total) : NaN;
  }
  const t1 = await timeOf(a);
  ctx.log(`the rest: time.personal offset ${total} h; A's engine clock ${t0.abs} -> ${t1.abs}`);
  assert.ok(total >= HOURS - 0.5, `the server did not file A's ${HOURS} h rest as A's personal offset (${Number.isNaN(total) ? 'no time.personal line for A' : `time.personal total ${total}`})`);
  await ctx.sleep(3_000);

  // --- 2. the level-up the dialog's OK makes.
  await a.cmd('levelup:endurance,strength,agility');
  let level1 = level0;
  for (const until = Date.now() + 20_000; Date.now() < until && level1 === level0; await ctx.sleep(1_000)) level1 = await levelOf(a);
  assert.equal(level1, level0 + 1, `the level did not rise by one (${level0} -> ${level1})`);
  const end1 = await enduranceOf(a);
  assert.ok(end1 > end0, `Endurance did not rise with the level-up (${end0} -> ${end1})`);
  const wantGain = Math.floor(end1 * 0.1);

  // --- 3. the peer's body.
  let bars1 = bars0;
  for (const until = Date.now() + 20_000; Date.now() < until; await ctx.sleep(500)) {
    bars1 = (await barsOf(a)) ?? bars1;
    if (bars1.b >= bars0.b + wantGain - 2 && bars1.b > bars0.b) break;
  }
  ctx.log(`after the level-up: peer bars ${bars1.c}/${bars1.b} (was ${bars0.c}/${bars0.b}; Endurance ${end1}, expected gain about ${wantGain})`);
  assert.ok(bars1.b > bars0.b, `the new maximum never reached the avatar (peer still reports ${bars1.b}): a level-up after a rest is lost on the body that fights`);
  assert.ok(bars1.b >= bars0.b + wantGain - 2, `the maximum rose by ${bars1.b - bars0.b}, not about ${wantGain} (a tenth of Endurance ${end1})`);
  assert.ok(bars1.c >= bars0.c, `current health fell across the level-up (${bars0.c} -> ${bars1.c})`);
  let low = bars1.b;
  for (let i = 0; i < 12; i++) { await ctx.sleep(250); const b = await barsOf(a); if (b && b.b < low) low = b.b; }
  assert.ok(low >= bars1.b, `a later report of the avatar snapped the maximum back down (${bars1.b} -> ${low})`);

  // --- 4. a fresh login.
  await ctx.sleep(6_000); // the progression diff and the base claim reach the server
  a = await relogFresh(ctx, a, 'lvl-rest', BOOT);
  await a.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'the peer reports the bars after the relog');
  assert.equal(await levelOf(a), level1, 'the level did not survive the relog');
  let again = await barsOf(a);
  for (const until = Date.now() + 20_000; Date.now() < until && again.b < bars1.b; await ctx.sleep(1_000)) again = (await barsOf(a)) ?? again;
  assert.ok(again.b >= bars1.b, `after a fresh login the peer reports maximum ${again.b}, not the levelled ${bars1.b}`);
  assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  ctx.log(`PASS: rest, level-up (${level0} -> ${level1}), the avatar's maximum ${bars0.b} -> ${bars1.b}, kept across a fresh login`);
}
