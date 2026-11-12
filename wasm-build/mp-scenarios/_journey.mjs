// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// Shared steps for the DAY-ONE JOURNEY scenarios (s400 onward, OT3-158; JOURNEY.md lists them).
// Library, not a scenario (leading underscore). Nothing here is new machinery: each step is the
// form an existing scenario already uses (named beside it), with a wait on state and a failure
// message that says what was missing and prints the server's side of it.
import { NL, STEP, srvEvents } from './_phase.mjs';

export const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
export const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));
export const uiModeOf = async (c) => String(await c.eval('window.omw.state.uiMode||"none"')) || 'none';
export const barsOf = async (c) => {
  const m = /^(\d+)\/(\d+)$/.exec(String(await c.eval('window.omw.state.selfStats') ?? ''));
  return m ? { c: Number(m[1]), b: Number(m[2]) } : null;
};

/** Server log lines matching `re`, newest last, clipped: what a failure message appends. */
export function srvLines(ctx, re, n = 20) {
  return String(ctx.serverLogTail(200_000)).split(NL).filter((l) => re.test(l)).slice(-n).map((l) => '  srv ' + l.slice(0, 320)).join(NL);
}
/** Runs `fn`; on failure appends the server lines matching `re` and each client's `[mp]` tail. */
export async function withEvidence(ctx, clients, re, fn) {
  try { return await fn(); } catch (e) {
    const cl = clients.map((c) => `--- ${c.name} [mp] lines ---${NL}` + c.logMatches(/\[mp\]/).slice(-12).map((l) => '  ' + l.slice(0, 260)).join(NL)).join(NL);
    e.message = `${e.message}${NL}--- server lines matching ${re} ---${NL}${srvLines(ctx, re) || '  (none)'}${NL}${cl}`;
    throw e;
  }
}

/** The pack's count of a record, through the count: hook, waited for (s198's countOf). */
export async function countOf(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.count = null; 'cleared';");
  await c.cmd(`count:${id}`);
  await c.waitFor("typeof window.omw.state.count === 'string'", 15_000, `${c.name}: the count: hook answered for ${id}`);
  return Number(await c.eval('window.omw.state.count'));
}

// "<record>=<n>": the character's own server tally for the last record it was told about
// (actors.lua killCountOf; s198).
export const tallyOf = async (c, rec) => {
  const m = String(await c.eval('window.omw.state.killCountOf||""')).match(/^(.*)=(\d+)$/);
  return m && m[1].toLowerCase() === rec.toLowerCase() ? Number(m[2]) : 0;
};
export const tallyExpr = (rec, n) => `(function(){var m=String(window.omw.state.killCountOf||"").match(/^(.*)=(\\d+)$/);`
  + `return !!m&&m[1].toLowerCase()===${JSON.stringify(rec.toLowerCase())}&&Number(m[2])===${Number(n)};})()`;

/** A bigger health pool by one legal base step (+60), filled (s118, s149): a level-1 character
 *  does not outlast a cave. */
export async function raisePool(c, by = 60) {
  await c.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 300_000, `${c.name}: the peer reports the bars (driving)`);
  const b0 = await barsOf(c);
  if (!b0) throw new Error(`${c.name}: no peer-reported bars (selfStats) to raise: is the cell held by the peer?`);
  await c.cmd(`sethpbase:${b0.b + by}`);
  await c.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[1]) >= ${b0.b + by - 2}`, STEP, `${c.name}: the peer reports the raised health maximum (${b0.b} + ${by})`);
  await c.cmd(`sethp:${b0.b + by}`);
  await c.waitFor(`Number(String(window.omw.state.selfStats||"0/0").split("/")[0]) >= ${b0.b + by - 10}`, STEP, `${c.name}: the peer reports the filled pool`);
}

/** snapto: a spot {x,y,z}, then wait until the pose mirror is within `within` u of it (flat) and,
 *  when `cell` is given, the cell mirror names it. The snap lands on the ground (onGround). */
export async function snapTo(ctx, c, spot, { cell = null, within = 400, what = 'the spot', timeoutMs = 60_000 } = {}) {
  await c.cmd(`snapto:${Math.round(spot.x)},${Math.round(spot.y)},${Math.round(spot.z)}`);
  const near = `(function(){var p=JSON.parse(window.omw.state.pose||"null");return !!p&&Math.hypot(p.x-(${Math.round(spot.x)}),p.y-(${Math.round(spot.y)}))<${Number(within)};})()`;
  const inCell = cell === null ? 'true' : `(String(window.omw.state.cell||"").toLowerCase()===${JSON.stringify(String(cell).toLowerCase())})`;
  try {
    await c.waitFor(`${near} && ${inCell}`, timeoutMs, `${c.name} stands at ${what} (snapto ${Math.round(spot.x)},${Math.round(spot.y)}${cell === null ? '' : ', cell ' + cell})`);
  } catch (e) {
    throw new Error(`${e.message}${NL}after the snap: cell="${await cellOf(c).catch(() => '?')}" pose=${JSON.stringify(await poseOf(c).catch(() => null))}`);
  }
}

/** Through the NEAREST load door (door:enter, s117/s118) and into a cell matching `wantRe`.
 *  The failure names the door the hook chose (the doorEnter mirror) and where the player is. */
export async function throughDoor(ctx, c, wantRe, what, timeoutMs = 60_000) {
  const from = await cellOf(c);
  await c.eval("window.omw.state.doorEnter = ''; 'cleared'");
  await c.cmd('door:enter');
  try {
    await c.waitFor(`String(window.omw.state.cell||"") !== ${JSON.stringify(from)}`, timeoutMs, `${c.name} went through the door to ${what}`);
  } catch (e) {
    throw new Error(`${e.message}${NL}door:enter chose: ${await c.eval('window.omw.state.doorEnter||"(nothing mirrored)"')}; still in "${await cellOf(c)}"`);
  }
  const now = await cellOf(c);
  if (!wantRe.test(now)) throw new Error(`${c.name}: the nearest load door led to "${now}", not ${what} (door:enter chose: ${await c.eval('window.omw.state.doorEnter||"?"')})`);
  return now;
}

/** The cell this client stands in is simulated by the peer, and the client puppets it. */
export async function heldByPeer(c, where, timeoutMs = 180_000) {
  await c.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', timeoutMs, `${c.name}: ${where} has a holder (the managed peer anchors it)`);
  await c.waitFor('window.omw.state.isHolder === "false"', STEP, `${c.name} does not hold ${where} itself (the peer does)`);
  await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', timeoutMs, `${c.name} puppets the actors of ${where}`);
}

/** No engine window is up (a menu holds the use bit: no swing reaches the avatar). Closes what
 *  is open by its mode (svc:close:<Mode>, player.lua), then Escape, as a player would. */
export async function closeWindows(ctx, c) {
  for (let i = 0; i < 4; i++) {
    const mode = await uiModeOf(c);
    if (mode === 'none') return;
    // A tutorial box has no mode of its own ('MessageBox'): Space presses its OK (_realfight.mjs).
    if (mode === 'MessageBox') { await c.eval(`document.getElementById('canvas').focus()`); await c.key({ key: ' ', code: 'Space', keyCode: 32, text: ' ' }); }
    else if (/^[A-Za-z]+$/.test(mode)) await c.cmd(`svc:close:${mode}`);
    if (await c.waitFor('String(window.omw.state.uiMode||"none") === "none"', 4_000, 'the window closed').then(() => true, () => false)) return;
    await c.eval(`document.getElementById('canvas').focus()`);
    await c.key({ key: 'Escape', code: 'Escape', keyCode: 27, text: '' });
    await ctx.sleep(800);
  }
  throw new Error(`${c.name}: an engine window would not close (uiMode=${await uiModeOf(c)})`);
}

/** Server events named `event` whose JSON mentions every one of `needles` (strings). */
export const srvWith = (ctx, event, ...needles) => srvEvents(ctx, event).filter((e) => { const s = JSON.stringify(e); return needles.every((n) => s.includes(n)); });
