// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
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
  await Promise.all([a.dismissTour(), b.dismissTour()]); // keysToGame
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
  // OT3-604: when the kill does not land, say what the peer did with it (avatar.lua: the hit
  // line, a veto and its reason, the downed flags), not just that A stayed up.
  await a.waitFor('(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.on&&d.self);})()', 60_000, 'A is DOWNED (overlay state), not respawned')
    .catch((e) => {
      const lines = String(ctx.serverLogTail(1e9)).split('\n')
        .filter((l) => /hit vetoed|hit on peer|CombatHit on peer|\] downed:|downed\.|pvp\.duel|combat\.dropped/.test(l)).slice(-12);
      throw new Error(blowMessage(e.message, lines));
    });
  await a.waitFor('document.getElementById("omw-downed").classList.contains("on")', 5_000, 'the overlay is on screen');
  await b.waitFor(`(function(){var d=JSON.parse(window.omw.state.downed||"{}");return (d.others||[]).some(function(o){return o.id===${idA};});})()`, 10_000, 'B sees A downed');
  ctx.log(`A down: ${JSON.stringify((await downedOf(a)).self)}`);
}

// OT3-159 (playtest 5 on 644b6c49): the blow's lines go right under the timeout's first line,
// before the harness's client log tail. Behind it they were cut by the report's first-14-lines
// (s995's block showed ten client lines and not "combat.dropped ... attacker is downed").
export function blowMessage(message, lines) {
  const [head, ...rest] = String(message ?? '').split('\n');
  return [head, '-- the peer and the server on the blow:', ...(lines.length ? lines : ['(none: no hit line, veto, drop or down)']), ...rest].join('\n');
}

// OT3-3455: THE KEYS GO TO THE GAME. A new character has the page's first-join card open ("You are in the world"), and its
// x has the focus. Since 3a1ecfc4a (finding 1943, 23 December) Space presses the button that has the focus, as a player
// expects of a card that covers the game; before, the engine took it. So a hold with the card up closed the card at its end
// and began nothing (s873 on 65b8c54f). A player has closed the card long before; so do the scenarios.
export async function keysToGame(c, waitMs = 0) {
  await c.dismissTour?.(waitMs);
}

// B stands right beside the body and looks at it (the prompt must appear).
// OT3-604: frame-rate tolerant. snapto is a global event and the teleport lands two or more
// frames later, and face: aims from self.position WHEN THE COMMAND IS READ. The old fixed 1.5 s
// sleep was shorter than two frames of a 2-lane sweep (0.25-0.5 fps), so the face ran from the
// pre-snap spot: s221's C came from 600 u west, faced east, landed 70 u EAST of the body with it
// behind them, and the prompt's facing test could never pass (sweep 4, both attempts). So: wait
// until the reviver's own pose says it is there, aim at the body where the SERVER put it (what
// the prompt measures from), and aim again if the prompt is slow (a turn is two frames too).
// OT3-858 (full sweep on 349d6da7, s221 try 1): C stood 164 u from the body and was never
// prompted, though the snap landed and the face ran. The snap aimed at A's OWN pose, read ~4 s
// after the down, and A's dead body had moved on A's client (its own death motion, not a server move:
// (-12291,-69635,-41) right after the down, (-12202,-69677,105) at C's turn), while the server
// keeps the body where A went down ((-12288,-69632,87), downed.ts: "the marker stays put") and
// both the prompt (downed.lua pickPrompt) and the server's range check measure from there. A
// spot 70 u past the moved pose was 164 u out, past reviveRange 150. How far the body moves
// varies run to run, so it failed once and passed on the retry. The reviver now
// stands beside the server's spot (the marker), and A's pose is only the fallback.
export async function bToBody(ctx, { a, b, idA }) {
  await keysToGame(b);
  const pa = JSON.parse(await a.eval('window.omw.state.pose||"null"'));
  const markOf = async () => ((await downedOf(b).catch(() => ({}))).others || []).find((o) => o.id === idA && (o.x || o.y));
  let mark = await markOf();
  for (const until = Date.now() + 10_000; !mark && Date.now() < until;) { await ctx.sleep(250); mark = await markOf(); }
  const at = mark || pa;
  const tx = Math.round(at.x + 70), ty = Math.round(at.y), tz = Math.round(at.z + 8);
  // The coordinates in brackets: Seyda Neen is at negative x and y, and "p.x--12211" is a
  // decrement, a SyntaxError on every poll (bake-9 sweep: "EVAL NEVER SUCCEEDED").
  const there = `(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${tx}),p.y-(${ty}))<40;})()`;
  await b.cmd(`snapto:${tx},${ty},${tz}`);
  await b.waitFor(there, 15_000, 'the reviver stands at the body (snap landed)').catch(async () => {
    await b.cmd(`snapto:${tx},${ty},${tz}`); // a snap lost to a teleport in flight: once more
    await b.waitFor(there, 30_000, 'the reviver stands at the body (snap landed)');
  });
  const face = () => b.cmd(`face:${Math.round(at.x)},${Math.round(at.y)},${Math.round(at.z)}`);
  const prompted = `(function(){var d=JSON.parse(window.omw.state.downed||"{}");return !!(d.prompt&&d.prompt.id===${idA});})()`;
  const fail = async (e) => {
    const pose = await b.eval('window.omw.state.pose||"null"').catch(() => '?');
    throw new Error(`${e.message}\n${await reviverState(b)}\nreviver pose=${pose} body=${JSON.stringify({ x: at.x, y: at.y, z: at.z })}`);
  };
  await face();
  await b.waitFor(prompted, 15_000, 'B is prompted to revive A').catch(async () => {
    await face();
    await b.waitFor(prompted, 15_000, 'B is prompted to revive A').catch(fail);
  });
}

// Server log events as objects (with ts in ms), for timings on the server's clock.
export function serverEvents(ctx, event, id) {
  const out = [];
  for (const line of String(ctx.serverLogTail(1e9)).split('\n')) {
    if (!line.includes(`"event":"${event}"`)) continue;
    try {
      const o = JSON.parse(line);
      if (o.event === event && (id === undefined || o.id === id)) out.push({ ...o, t: Date.parse(o.ts) });
    } catch { /* not a JSON line */ }
  }
  return out;
}

// OT3-278: what B's client saw, for a failure message -- the UI mode (no prompt and no hold in
// a menu), the last thing the downed module said (it names why a hold ended), prompt/revive, and
// what has the keyboard: a button of the page's own keeps Space from the game (OT3-3455).
export async function reviverState(b) {
  const ui = await b.eval('String(window.omw.state.uiMode||"?")').catch(() => '?');
  const d = await downedOf(b).catch(() => ({}));
  const focus = await b.eval("(function(){ var f = document.activeElement; return f ? (f.id || f.tagName) : 'none'; })()").catch(() => '?');
  return `B: uiMode=${ui} focus=${focus} msg=${JSON.stringify(d.msg ?? null)} prompt=${JSON.stringify(d.prompt ?? null)} revive=${JSON.stringify(d.revive ?? null)}`;
}
