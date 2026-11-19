// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s150: SLEEPING HEALS YOU, AND IS YOURS ALONE. One player rests eight hours: the wound closes
// on the body the peer rules (a local heal that must be claimed -- the same channel a potion
// uses, s146 -- but over eight game hours at once), and (OT3-108) the clock jump is a personal
// offset: the other player, who never rested, keeps the shared sky. s70 and s135 prove the
// personal clock; nothing had proven that the sleeper's own sleep does what sleep is for.
import assert from 'node:assert/strict';

const STEP = 30_000;
const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const HOURS = 8;

const parseBars = (s) => { const m = /^(\d+)\/(\d+)$/.exec(String(s ?? '')); return m ? { c: Number(m[1]), b: Number(m[2]) } : null; };
const bars = async (c) => parseBars(await c.eval('window.omw.state.selfStats'));
const timeOf = async (c) => JSON.parse(await c.eval('window.omw.state.gameTime||"{}"'));

export default async function run(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [host, guest] = await Promise.all([ctx.launchClient('bot-a', '', BOOT), ctx.launchClient('bot-b', '', BOOT)]);
  await host.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'the peer reports the host bars');
  await host.waitFor('String(window.omw.state.baselineReady||"") === "1"', STEP, 'the character is settled (identity diffs may speak)');
  await guest.waitFor('Number(window.omw.state.timeApplied||"0") > 0', STEP, 'the guest has the clock');

  // A wound, the honest way (s144): raise the max by a legal base step; current stays put.
  const start = await bars(host);
  await host.cmd(`sethpbase:${start.b + 60}`);
  await host.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[1]) >= ${start.b + 58}`, STEP, 'the max rose');
  const wounded = await bars(host);
  assert.ok(wounded.c < wounded.b - 20, `no wound to sleep off (${wounded.c}/${wounded.b})`);
  const t0 = await timeOf(host), g0 = await timeOf(guest);
  ctx.log(`host ${wounded.c}/${wounded.b} at ${t0.abs?.toFixed?.(2)} h; guest clock ${g0.abs?.toFixed?.(2)} h`);

  // Sleep. actorBatchesIn is the host's liveness (s114/s42): the peer holds Seyda Neen, so its
  // actor frames tick this on every frame the host's engine takes.
  const batchesIn = () => host.eval('Number(window.omw.state.actorBatchesIn||0)');
  const in0 = await batchesIn();
  // OT3-757: Tribunal's dbattackScript rolls a Dark Brotherhood ambush on every rest (GetPCSleep,
  // Random 100): WakeUpPC and an assassin. Its own exit is TR_dbAttack >= 50 (as s453).
  await host.cmd('quest:tr_dbattack:50');
  await host.waitFor(`Object.entries(JSON.parse(window.omw.state.journalEngine||"{}")).some(([k,v])=>k.toLowerCase()==="tr_dbattack"&&v>=50)`,
    STEP, 'TR_DBAttack reads 50 (the ambush script stands down)');
  await host.cmd(`sleep:${HOURS}`);
  await host.waitFor('String(window.omw.state.slept||"") !== ""', STEP, 'the engine answered the sleep');
  assert.notEqual(await host.eval('window.omw.state.slept'), '-1', 'mp.restHours is not bound on this engine');

  // The heal must stick on the peer-reported bars.
  let after = wounded;
  const by = Date.now() + 40_000;
  while (Date.now() < by && !(after.c > wounded.c + 10)) { await ctx.sleep(1_000); after = (await bars(host)) || after; }
  // WHICH HALF LOST IT (backlog 460): the client's own bar (identity's `hp` mirror) says whether
  // the engine healed at all, `hpClaim` whether identity.lua said so (`<bar>+<gain>`), and the
  // peer's word above whether the server and the avatar took it. Three reds gave only the last.
  const ownBar = await host.eval('window.omw.state.hp');
  ctx.log(`after sleeping ${HOURS} h: peer says ${after.c}/${after.b}; the client's own bar says ${ownBar},`
    + ` last hp claim ${await host.eval('window.omw.state.hpClaim || "none"')}; host took ${await batchesIn() - in0} actor frames since the sleep`);
  // #115: bar 59, claim `59+24.0`, peer 35 for the whole 40 s -- and the peer's 35 reports
  // (MP_SelfStats writes the bar back every <= 3 s) never pulled the bar down, so the host had
  // stopped taking frames right after the claim (backlog 478's shape). The server lands both
  // claim shapes (avatarstats.test.ts, the s150 ladder) and s146 walks the same avatar channel
  // green; a stopped host is a client fault, and the verdict must say so, not blame the heal.
  if (!(after.c > wounded.c + 10) && await batchesIn() === in0) {
    ctx.log(`host jsErrors: ${host.jsErrors().slice(-4).join(' || ')} || luaErrors: ${host.luaErrors().slice(-4).join(' || ')}`);
    ctx.log('host tail: ' + host.logTail(12).split(String.fromCharCode(10)).join(' || '));
    assert.fail(`the host's engine stopped after the sleep (actorBatchesIn stuck at ${in0} for 40 s; its own bar reads ${ownBar} against the peer's ${after.c}): a client fault, not the heal ladder`);
  }
  assert.ok(after.c > wounded.c + 10, `sleeping ${HOURS} h healed nothing that stuck (${wounded.c} -> ${after.c})`);
  assert.ok(after.c <= after.b, 'never past the maximum');
  // OT3-300: THE PEER'S BODY HEALED, AND STAYS HEALED. selfStats is the peer's own report of the
  // avatar (MP_SelfStats, ~4 Hz), so the rise above is already the peer side; what it cannot say
  // is whether a later report snaps the bar back to the pre-rest value (an avatar that never
  // took the gain, mirrored onto our bar). Watch a dozen reports: each must keep the heal.
  {
    let low = after.c;
    for (let i = 0; i < 12; i++) {
      await ctx.sleep(250);
      const b = await bars(host);
      if (b && b.c < low) low = b.c;
    }
    ctx.log(`the peer's reports over 3 s after the heal: lowest ${low} (healed to ${after.c}, wounded at ${wounded.c})`);
    assert.ok(low > wounded.c + 10, `the peer's report snapped the bar back down after the sleep (${after.c} -> ${low}; wounded at ${wounded.c}): the avatar did not keep the rest's gain`);
  }

  // The rest is PERSONAL (OT3-108): the server files the hours as the host's own clock offset
  // (m7.ts personalRest -> time.personal), and the guest, who never rested, keeps the shared sky.
  // OT3-278: under the default [rules] restSky = "shared" only WHOLE DAYS of that offset reach the
  // rester's clock and sky (MP_TimeOffset `sky`; one sun outdoors, the one the peer burns a vampire
  // by), so after an 8 h sleep the host's engine clock slews BACK onto the shared sky: it must sit
  // with the guest's, not 8 h ahead. (This scenario asserted "+8 h on the host" from before OT3-278
  // and failed on every bake since: 3745234.41 -> 3745235.13 with time.personal hours=7.98 filed.)
  // s472 proves the whole-day part (a 24 h rest turns the rester's calendar day).
  const filed = String(ctx.serverLogTail(200_000)).split(String.fromCharCode(10))
    .filter((l) => l.includes('"event":"time.personal"') && l.includes(`"from":${JSON.stringify(host.name)}`))
    .map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const total = filed.length ? Number(filed[filed.length - 1].total) : NaN;
  ctx.log(`the server filed the host's rest as personal: ${filed.length} time.personal, offset now ${total} h`);
  assert.ok(total >= HOURS - 0.5, `the server did not file the host's ${HOURS} h sleep as its personal offset (time.personal total ${total})`);
  await ctx.sleep(12_000); // past a periodic WorldTime (it would pull a lost offset back, or move the guest on a shared skip)
  const [t1, g1] = await Promise.all([timeOf(host), timeOf(guest)]);
  ctx.log(`clocks after: host ${t1.abs.toFixed(2)} h (was ${t0.abs.toFixed(2)}), guest ${g1.abs.toFixed(2)} h (was ${g0.abs.toFixed(2)})`);
  assert.ok(Math.abs(g1.abs - g0.abs) < 1, `the guest's clock moved ${(g1.abs - g0.abs).toFixed(2)} h on the host's personal sleep`);
  // restSky = "personal" (a run that merges it via HARNESS_EXTRA_CONFIG) shows the whole offset.
  const hostAhead = t1.abs - g1.abs;
  assert.ok(Math.abs(hostAhead) < 1 || Math.abs(hostAhead - HOURS) < 1,
    `the host's clock is ${hostAhead.toFixed(2)} h off the shared sky after an ${HOURS} h sleep: neither the shared sky (restSky "shared", 0 h) nor the whole offset (restSky "personal", ${HOURS} h)`);
  ctx.log(`PASS: the host slept ${HOURS} h and healed ${after.c - wounded.c}; the shared sky did not skip for the guest`);
}
