// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-294 helpers for the downed / hold-to-revive scenarios. Library, not a scenario.
//
// The server rules turn the feature on (it ships off) with short bleed-outs so a run is not
// minutes of waiting, and PvP on: the KILL is B's hitp: blow through the server's hit path
// (no test hook spawns a hostile creature; the downed path does not care what killed you).
// rules.pvp is only the master switch: since OT3-163 a player blow also needs CONSENT, and the
// pvp builtin blocked every hitp: here as "no consent" (2026-11-12 run). The two agree to a
// DUEL first -- the one consent that also holds in Seyda Neen -- and again before each kill,
// because a death ends the duel.
export const DOWNED_RULES = `
[content]
enforce = "off"
[rules]
pvp = true
downed = true
reviveBy = "anyone"
reviveHoldSec = 5
reviveRange = 150
reviveProtectSec = 3
reviveFacingDeg = 75
reviveHpFraction = 0.25
bleedOutSec = [30, 30, 30, 30]
downsWindowMin = 1
`;
export const BOOT = { retail: true, joinTimeoutMs: 420_000 };
export const STEP = 30_000;
// Morrowind's default Activate key.
export const SPACE = { key: ' ', code: 'Space', keyCode: 32, text: ' ' };
export const G = { key: 'g', code: 'KeyG', keyCode: 71, text: 'g' };

export const downedOf = async (c) => JSON.parse(String(await c.eval('window.omw.state.downed||"{}"')) || '{}');
export const bars = async (c) => {
  const m = /^(\d+)\/(\d+)$/.exec(String(await c.eval('window.omw.state.selfStats') ?? ''));
  return m ? { c: Number(m[1]), b: Number(m[2]) } : null;
};

// Two players side by side, both peer-driven, ids known, each puppeting the other.
export async function twoPlayers(ctx, nameA = 'downa', nameB = 'downb') {
  const [a, b] = await Promise.all([ctx.launchClient(nameA, '', BOOT), ctx.launchClient(nameB, '', BOOT)]);
  for (const c of [a, b]) {
    await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, 'the peer reports the bars (driving)');
    await c.waitFor('Number(window.omw.state.playerId||0) > 0', STEP, 'knows its id');
  }
  const idA = Number(await a.eval('window.omw.state.playerId'));
  const idB = Number(await b.eval('window.omw.state.playerId'));
  await b.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(String(${idA}))`, STEP, 'B puppets A');
  return { a, b, idA, idB };
}

// OT3-163: A and B agree to a duel (the Players row's duel button, both ways) and the server
// starts it. Same cell only, which twoPlayers and the scenarios keep.
const duelStarts = (ctx) => (ctx.serverLogTail(1e9).match(/pvp\.duel_start/g) || []).length;
export async function duel(ctx, { a, b }) {
  const n = duelStarts(ctx);
  await b.cmd(`social:DuelRequest:${a.name}`);
  await ctx.sleep(500);
  await a.cmd(`social:DuelRequest:${b.name}`);
  const until = Date.now() + 15_000;
  while (duelStarts(ctx) <= n) {
    if (Date.now() > until) throw new Error('timeout (15000ms) waiting for: the server starts the A-B duel (pvp.duel_start)');
    await ctx.sleep(250);
  }
}

// B kills A (raw damage far past any health) and both see A downed.
// opts.duel = false when a duel is already running (a second request would be refused as
// "already in a duel" and no pvp.duel_start would come).
export async function downA(ctx, { a, b, idA }, opts = {}) {
  if (opts.duel !== false) await duel(ctx, { a, b });
  await b.cmd(`hitp:${idA}:500`);
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.on&&d.self);})()', 60_000, 'A is DOWNED (overlay state), not respawned');
  await a.waitFor('document.getElementById("omw-downed").classList.contains("on")', 5_000, 'the overlay is on screen');
  await b.waitFor(`(function(){var d=JSON.parse(window.omw.state.downed||"{}");return (d.others||[]).some(function(o){return o.id===${idA};});})()`, 10_000, 'B sees A downed');
  ctx.log(`A down: ${JSON.stringify((await downedOf(a)).self)}`);
}

// B stands right beside the body and looks at it (the prompt must appear).
export async function bToBody(ctx, { a, b, idA }) {
  const pa = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  await b.cmd(`snapto:${Math.round(pa.x + 70)},${Math.round(pa.y)},${Math.round(pa.z + 8)}`);
  await ctx.sleep(1_500);
  await b.cmd(`face:${Math.round(pa.x)},${Math.round(pa.y)},${Math.round(pa.z)}`);
  await b.waitFor(`(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.prompt&&d.prompt.id===${idA});})()`, 10_000, 'B is prompted to revive A')
    .catch(async (e) => { throw new Error(`${e.message}\n${await reviverState(b)}`); });
}

// OT3-278: what B's client saw, for a failure message -- the UI mode (no prompt and no hold in
// a menu), the last thing the downed module said (it names why a hold ended), prompt/revive.
export async function reviverState(b) {
  const ui = await b.eval('String(window.omw.state.uiMode||"?")').catch(() => '?');
  const d = await downedOf(b).catch(() => ({}));
  return `B: uiMode=${ui} msg=${JSON.stringify(d.msg ?? null)} prompt=${JSON.stringify(d.prompt ?? null)} revive=${JSON.stringify(d.revive ?? null)}`;
}
