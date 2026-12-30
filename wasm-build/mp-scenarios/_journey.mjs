// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Shared steps for the player-journey scenarios s425-s439 (OT3-158; audit report
// player-journey-and-test-coverage.md). Library, not a scenario (leading underscore).
// WRITTEN WITHOUT A RUN (no harness in the authoring session): every helper here is built from
// commands and mirrors existing scenarios already use, named beside each one.
import assert from 'node:assert/strict';

export const STEP = 30_000;
export const LONG = 60_000;
export const GOLD = 'gold_001';

// ---------------------------------------------------------------- mirrors
/** A JSON mirror, parsed ({} when unset). */
export const mirror = async (c, key) => JSON.parse(await c.eval(`window.omw.state[${JSON.stringify(key)}]||"{}"`));
/** Case-insensitive lookup in a {name: value} mirror (journalEngine, globalVars, factions). */
export const pick = (obj, name) => { for (const [k, v] of Object.entries(obj)) if (k.toLowerCase() === name.toLowerCase()) return v; return undefined; };
export const stageOf = async (c, quest) => pick(await mirror(c, 'journalEngine'), quest);
export const globalOf = async (c, name) => pick(await mirror(c, 'globalVars'), name);
export const factionOf = async (c, id) => pick(await mirror(c, 'factions'), id);
/** Expression: mirror `key` holds `name` (case-insensitive) with exactly `value`. */
export const hasExpr = (key, name, value) =>
  `Object.entries(JSON.parse(window.omw.state[${JSON.stringify(key)}]||"{}")).some(([k,v])=>k.toLowerCase()===${JSON.stringify(String(name).toLowerCase())}&&v===${JSON.stringify(value)})`;
export const cellOf = async (c) => String(await c.eval('window.omw.state.cell||""'));
/** Expression: the client stands in `cell`. The cell mirror is shared.cellKeyOf (global.lua
 *  puppetTick): "gx,gy" outdoors, the LOWER-CASED name indoors, so a record name such as
 *  "Balmora, Lucky Lockup" never equals it as written (s460, s690: both moves landed and the
 *  wait timed out on the case). */
export const inCellExpr = (cell) =>
  `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(String(cell).toLowerCase())}`;
/** Waits until the client stands in `cell` (case-insensitive); the timeout names the cell it
 *  is in THEN, not the one it was in before the wait began. */
export const waitInCell = async (c, cell, timeoutMs, what) => {
  try { await c.waitFor(inCellExpr(cell), timeoutMs, what); }
  catch (e) { e.message = `${e.message.split('\n')[0]} (cell now "${await cellOf(c).catch(() => '?')}")\n${e.message.split('\n').slice(1).join('\n')}`; throw e; }
};
export const poseOf = async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'));
export const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y, (p.z ?? 0) - (q.z ?? 0));
/** OT3-867: TWO STAND POINTS BESIDE AN ACTOR, IN ITS OWN EXTERIOR CELL. The actor probe lists the
 *  actors of the client's OWN cell only (actors.lua cellActors(ownCell)), so a player stood across
 *  a cell line from the actor stops seeing it: s651 on 80f43aa0 had the shore mudcrab 30 u inside
 *  -2,-9 and put A 400 u west of it, in -3,-9 -- every sample read "no crab" and the verdict said
 *  it died while the peer had it at hp 3. Returns {near, far} ({x, y} each): `near` u to one side
 *  of `at` and `far` u to the opposite side, both at least `margin` u inside at's cell. Tried in
 *  order: near east / far west (the old layout), mirrored, then the same along y; null when none
 *  fits (an actor within near+margin of two crossing lines). */
export const CELL_SIZE = 8192;
export function flankInCell(at, near, far, margin = 64) {
  const inside = (v, of) => {
    const lo = Math.floor(of / CELL_SIZE) * CELL_SIZE;
    return v >= lo + margin && v <= lo + CELL_SIZE - margin;
  };
  for (const axis of ['x', 'y']) {
    for (const side of [1, -1]) {
      const n = at[axis] + side * near, f = at[axis] - side * far;
      if (inside(n, at[axis]) && inside(f, at[axis])) {
        return { near: { x: at.x, y: at.y, [axis]: n }, far: { x: at.x, y: at.y, [axis]: f } };
      }
    }
  }
  return null;
}
/** The peer-reported health bar "cur/base" (selfStats, player.lua MP_SelfStats); null before it flows. */
export const barsOf = async (c) => {
  const m = String(await c.eval('window.omw.state.selfStats||""')).match(/^(-?[\d.]+)\/(-?[\d.]+)$/);
  return m ? { c: Number(m[1]), b: Number(m[2]) } : null;
};

/** How many of `id` the pack holds (count: hook; s198's reader). */
async function countNow(c, id) {
  await c.eval("if (window.omw.state) window.omw.state.count = null; 'cleared';");
  await c.cmd(`count:${id}`);
  await c.waitFor("typeof window.omw.state.count === 'string'", 15_000, `${c.name} reported its count of ${id} (count: hook)`);
  return Number(await c.eval('window.omw.state.count'));
}
// ONE COUNT AT A TIME PER CLIENT: every answer goes into the one state.count, so two counts asked at once read each
// other's (s1410: the scrap metal's 1 as the gold before the pay, "1 -> 500"). countonce.test.ts.
const counting = new WeakMap();
export function countOf(c, id) {
  const turn = (counting.get(c) ?? Promise.resolve()).then(() => countNow(c, id));
  counting.set(c, turn.catch(() => {}));
  return turn;
}
/** Polls countOf until `pred(n)`; returns the last count either way. */
export async function countUntil(ctx, c, id, pred, timeoutMs = STEP) {
  let n = await countOf(c, id);
  for (const until = Date.now() + timeoutMs; !pred(n) && Date.now() < until;) { await ctx.sleep(1_000); n = await countOf(c, id); }
  return n;
}
/** give: one at a time (mpGrantItem makes one object per command), then wait for the pack.
 *  `cmd` replaces the hook (givecond:<id>:<n> grants one already worn). */
export async function give(ctx, c, id, n = 1, cmd = `give:${id}`) {
  const had = await countOf(c, id);
  for (let i = 0; i < n; i++) await c.cmd(cmd);
  const now = await countUntil(ctx, c, id, (x) => x >= had + n, 20_000);
  assert.ok(now >= had + n, `${c.name}: give:${id} x${n} did not land in the pack (${had} -> ${now}): is ${id} a record of the loaded content?`);
  return now;
}

/** How often `id` runs on `c`'s own engine (actives: hook). */
export async function runningOf(c, id) {
  await c.eval("window.omw.state.actives = null; 1");
  await c.cmd('actives');
  await c.waitFor("typeof window.omw.state.actives === 'string'", 10_000, 'actives answered');
  return String(await c.eval('window.omw.state.actives')).split(',').filter((x) => x === id).length;
}
/** `n` of the potion `id`, given and really drunk one after the other: equal ones add up. Not mintspell:, for since finding 1690 a spell has
 *  its price (that hook pays it), and at its price a long Levitate, Chameleon or Invisibility is beyond anybody's skill and magicka. */
export async function drink(ctx, c, id, n = 1) {
  await give(ctx, c, id, n);
  for (let i = 0; i < n; i++) {
    const had = await runningOf(c, id);
    await c.cmd(`use:${id}`);
    let now = had;
    for (const end = Date.now() + 10_000; now <= had && Date.now() < end;) { await ctx.sleep(400); now = await runningOf(c, id); }
    assert.ok(now > had, `${c.name}: potion ${i + 1} of ${n} (${id}) did not take`);
  }
}
/** Exclusive potions of Levitation: 20 points each for 60 s. */
export const LEVITATION = { id: 'p_levitation_e', points: 20, seconds: 60 };
export const drinkLevitation = (ctx, c, n = 2) => drink(ctx, c, LEVITATION.id, n);

// ---------------------------------------------------------------- the server
export const NL = String.fromCharCode(10);
/** Parsed server log entries named `event` (the structured log, one JSON object a line). */
export function srv(ctx, event, n = 400_000) {
  const out = [];
  for (const line of String(ctx.serverLogTail(n)).split(NL)) {
    const at = line.indexOf('{');
    if (at < 0 || !line.includes(`"event":"${event}"`)) continue;
    try { out.push(JSON.parse(line.slice(at))); } catch { /* a torn line */ }
  }
  return out;
}
/** Every server log entry whose event name matches `re` (e.g. /refus|anomal/). */
export function srvMatching(ctx, re, n = 400_000) {
  const out = [];
  for (const line of String(ctx.serverLogTail(n)).split(NL)) {
    const at = line.indexOf('{');
    if (at < 0) continue;
    const m = /"event":"([^"]+)"/.exec(line);
    if (!m || !re.test(m[1])) continue;
    try { out.push(JSON.parse(line.slice(at))); } catch { /* a torn line */ }
  }
  return out;
}

// ---------------------------------------------------------------- sessions
/** A full logout and a fresh login on the same account (s203's relog: the tab is closed, a new
 *  browser boots; nothing of the old engine survives, so what it shows came from the server). */
export async function relogFresh(ctx, c, label, boot) {
  c.close();
  await ctx.sleep(3_000);
  return joinFresh(ctx, label, boot);
}
/** The second half of relogFresh, for a tab that is already gone. */
export async function joinFresh(ctx, label, boot) {
  const c2 = await ctx.launchClient(label, '', boot);
  await c2.waitFor('window.omw.state.restored === "1"', 120_000, `${label}: the rejoin restore was applied (restored mirror)`);
  await c2.waitFor('window.omw.state.journalSynced === "true"', LONG, `${label}: JournalSync was consumed after the relog`);
  await c2.waitFor('(window.omw.state.globalVars||"") !== ""', LONG, `${label}: the globals mirror is live after the relog`);
  await ctx.sleep(4_000); // GlobalVarSync, the faction record and the inventory grant land after JournalSync (s203)
  return c2;
}
/** The page reloaded as a player's F5 does (the browser keeps what the server had not acknowledged yet), and the
 *  character back in the world with its journal and globals. */
export async function reloadPage(c) {
  await c.eval('window.__omwAllowLeave = true; 1');
  await c.reload();
  await c.waitFor('window.omw.state.state === "Joined"', 300_000, `${c.name}: back in the world after the reload`);
  await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name}: the character is there after the reload`);
  await c.waitFor('window.omw.state.journalSynced === "true"', LONG, `${c.name}: the journal is there after the reload`);
  await c.waitFor('(window.omw.state.globalVars||"") !== ""', LONG, `${c.name}: the globals are there after the reload`);
}
/** The client noticed a server restart, redialled and is Joined again without the fatal modal (s178). */
export async function rejoinedAfter(ctx, c, before, how) {
  await c.waitFor(`Number(window.omw.state.reconnectTotal || 0) > ${Number(before)}`, LONG, `${c.name}: noticed the ${how} and redialled (reconnectTotal)`);
  await c.waitFor('window.omw.state.state === "Joined"', 180_000, `${c.name}: rejoined by itself after the ${how}`);
  assert.equal(await c.eval(`!!document.getElementById('mp-error-modal')`), false, `${c.name}: the fatal modal was shown after the ${how}`);
}

// ---------------------------------------------------------------- party
/** The party mirror: { id, leader, youLead, members: [{acct, name, online, playerId}], phase }. */
export const partyOf = async (c) => mirror(c, 'party');
export const partySizeExpr = (n) => `(JSON.parse(window.omw.state.party||'{}').members||[]).length === ${Number(n)}`;

// ---------------------------------------------------------------- trade (OT3-177, core/trade.ts)
const tradeOf = async (c) => mirror(c, 'trade');
const tradeExpr = (body) => `(function(){var t=JSON.parse(window.omw.state.trade||'{}');return ${body};})()`;
/**
 * One player-to-player trade through the wire the trade card uses: TradeRequest (by name),
 * TradeAccept, TradeOffer {payload: JSON [{id,n}]}, TradeConfirm twice each (lock, then accept).
 * `aGives` / `bGives`: [{id, n}]. Throws with the server's reason when it ends not ok.
 * An offer of an item the server's record does not hold yet is refused `not_held:<id>` (the
 * inventory declaration lags the pack by up to 2 s): the offer is re-sent for `offerMs`.
 * `between`: an async step run once both sides show as locked and before either accepts (s463).
 */
export async function trade(ctx, a, b, aName, bName, aGives, bGives, { offerMs = STEP, between = null } = {}) {
  // The ask: a refusal comes back to the asker as TradeEnd {ok:false, why} ('busy' while the
  // other side is in a window or inside its arrival grace, 'cooldown' within 10 s of the last ask).
  // OT3-952: a player in any window (uiMode != 'none': the Social panel, an engine window, a
  // message box) claims UiBusy and the server refuses asks to them as 'busy'. The page closes the
  // panel a trade opened when that trade ends; give the target's last trade a moment to go down
  // (the page's poll, then the engine's mode and the UiBusy edge) before the first ask, and name
  // what it still shows when an ask is refused, so a window left up is said, not guessed.
  const modeOf = async (c) => String(await c.eval('String(window.omw.state.uiMode||"")'));
  await b.waitFor('String(window.omw.state.uiMode||"none") === "none"', 10_000, 'target out of windows').catch(() => {});
  let asked = false, lastWhy = '';
  for (let i = 0; i < 4 && !asked; i++) {
    const seqA = Number((await tradeOf(a)).seq || 0), seqB = Number((await tradeOf(b)).seq || 0);
    await a.cmd(`social:TradeRequest:${bName}`);
    for (const until = Date.now() + 15_000; Date.now() < until && !asked;) {
      if (await b.eval(tradeExpr(`t.phase==='ask' && Number(t.seq||0) > ${seqB}`))) { asked = true; break; }
      const ta = await tradeOf(a);
      if (ta.phase === 'end' && Number(ta.seq || 0) > seqA) { lastWhy = String(ta.why); break; }
      await ctx.sleep(500);
    }
    if (!asked) {
      const modes = lastWhy === 'busy' ? `; uiMode ${bName}="${await modeOf(b)}", ${aName}="${await modeOf(a)}" (the server's trade.refused line names the branch)` : '';
      ctx.log(`  trade ask ${i + 1} from ${aName} to ${bName} not delivered (${lastWhy || 'no answer'}${modes}); asking again after the 10 s cooldown`);
      await ctx.sleep(11_000);
    }
  }
  assert.ok(asked, `${b.name}: the trade request from ${aName} never arrived (trade mirror phase 'ask'); the server's last refusal to the asker: "${lastWhy || 'none'}"`
    + `; ${bName}'s uiMode "${await modeOf(b)}"; trade.refused: ${JSON.stringify(srv(ctx, 'trade.refused').slice(-2))}`);
  const from = String((await tradeOf(b)).from || aName);
  await b.cmd(`social:TradeAccept:${from}`);
  for (const c of [a, b]) await c.waitFor(tradeExpr(`t.phase==='open'`), STEP, `${c.name}: the trade never opened (TradeState)`);
  for (const [c, gives, other] of [[a, aGives, b], [b, bGives, a]]) {
    const want = JSON.stringify(gives);
    const sees = tradeExpr(`t.phase==='open' && JSON.stringify((t.theirs||[]).map(function(i){return {id:String(i.id).toLowerCase(),n:i.n};})) === ${JSON.stringify(JSON.stringify(gives.map((i) => ({ id: i.id.toLowerCase(), n: i.n }))))}`);
    let ok = false;
    for (const until = Date.now() + offerMs; Date.now() < until && !ok;) {
      await c.cmd(`social:TradeOffer:${want}`);
      ok = await other.waitFor(sees, 5_000, 'offer').then(() => true, () => false);
      const t = await tradeOf(c);
      // not_held: the op failed, the trade itself is still open on the server (trade.ts fail()).
      if (!ok && t.phase === 'end' && !String(t.why || '').startsWith('not_held')) throw new Error(`${c.name}: the trade ended while offering ${want}: ${JSON.stringify(t)}`);
      if (!ok) await ctx.sleep(1_500);
    }
    assert.ok(ok, `${other.name} never saw ${c.name}'s offer ${want} on the table (trade mirror: ${JSON.stringify(await tradeOf(other))}; ${c.name}: ${JSON.stringify(await tradeOf(c))})`);
  }
  // Lock both, then accept both: a second confirm before the other side locked is ignored.
  for (const c of [a, b]) await c.cmd('social:TradeConfirm:');
  for (const c of [a, b]) await c.waitFor(tradeExpr(`t.phase==='end' || (Number(t.myStage)>=1 && Number(t.theirStage)>=1)`), STEP, `${c.name}: both sides never showed as locked (myStage/theirStage)`);
  // s463: what a player does with the pack between the lock and the accept (a drop, a put).
  if (between) await between();
  for (const c of [a, b]) await c.cmd('social:TradeConfirm:');
  for (const c of [a, b]) {
    await c.waitFor(tradeExpr(`t.phase==='end'`), STEP, `${c.name}: the trade never completed (TradeEnd)`);
    const t = await tradeOf(c);
    assert.equal(t.ok, true, `${c.name}: the trade ended without the swap: ${JSON.stringify(t)}`);
  }
}

// ---------------------------------------------------------------- places (Morrowind.esm, read from the ESM)
// Addamasartus, the slavers' cave beside Seyda Neen: its door stands in exterior cell -1,-9 at
// (-6651,-66866,391); the cave's own exit door leads to OUTSIDE (the DODT of ref 287946).
// Inside: three hostile slavers (Fight 90, levels 1-2: tanisie verethi near the entrance,
// mulvisie othril and melar baram deeper in) and three slaves (Fight 10).
export const CAVE = {
  cell: 'Addamasartus', outsideCell: '-1,-9', outside: { x: -6735, y: -67063, z: 377 },
  slavers: ['tanisie verethi', 'mulvisie othril', 'melar baram'],
};
// Odaishah Yasalmibaal's yurt in Bensiberib Camp (exterior 13,3): one room, one NPC (Fight 90,
// level 7, script BILL_MT_WritYasalmibaal). Its door is the only load door within 6,000 u.
export const YURT = {
  cell: "Bensiberib Camp, Odaishah's Yurt", outsideCell: '13,3', outside: { x: 108467, y: 25856, z: 336 },
  npc: 'odaishah yasalmibaal',
};
/** Stand outside `place`'s door, and STAY there (OT3-618). snapto: moves inside the worldspace
 *  the player is in, so an interior is left through its own door first. The snap is then checked
 *  after the settle: s444's B (rerun 7) declared -2,-2 one second after leaving the census office
 *  by door:enter and was back in -2,-9 a second later, with no refusal or correction from the
 *  server (no conn.move_refused, conn.cell_change_refused or quest.dropped line; harness mode
 *  skips the jump rules), and door:enter then took the nearest load door THERE (the census
 *  warehouse). What moved the client back is not in that run's log (the dump keeps its last 30 distinct lines), so
 *  a snap that does not hold now says so with what the client printed since the command, and is
 *  made again. */
const OUTDOORS = '/^-?\\d+,-?\\d+$/.test(String(window.omw.state.cell||""))';
async function snapOutside(ctx, c, place, tries = 3) {
  const there = `String(window.omw.state.cell||"") === ${JSON.stringify(place.outsideCell)}`;
  for (let i = 0; i < tries; i++) {
    const from = await cellOf(c);
    if (from !== '' && !/^-?\d+,-?\d+$/.test(from)) {
      await c.cmd('door:enter');
      await c.waitFor(OUTDOORS, LONG, `${c.name}: never left "${from}" for the outdoors (door:enter chose: ${await c.eval('String(window.omw.state.doorEnter||"")')})`);
      await ctx.sleep(1_500);
    }
    const mark = c.logMatches(/./).length;
    await c.cmd(`snapto:${place.outside.x},${place.outside.y},${place.outside.z}`);
    const arrived = await c.waitFor(there, LONG, 'outside').then(() => true, () => false);
    await ctx.sleep(1_500); // the cell's doors are in the scene before door:enter looks for the nearest
    const [cell, pose] = [await cellOf(c), await poseOf(c)];
    const off = pose ? Math.round(Math.hypot(pose.x - place.outside.x, pose.y - place.outside.y)) : null;
    if (cell === place.outsideCell && off !== null && off < 1_000) return;
    const said = c.logMatches(/./).slice(mark).filter((l) => !/script enable note|GL Driver Message/.test(l)).slice(-40);
    ctx.log(`  ${c.name}: the snap to ${place.outsideCell} outside ${place.cell} did not hold (try ${i + 1}: ${arrived ? 'arrived, then moved' : 'never arrived'}; cell="${cell}", ${off === null ? 'no pose' : off + ' u from the spot'}, `
      + `selfSnap="${await c.eval('String(window.omw.state.selfSnap||"")')}", selfStale="${await c.eval('String(window.omw.state.selfStale||"")')}", uiMode="${await c.eval('String(window.omw.state.uiMode||"")')}"). The client since the snapto:${said.length ? '\n    ' + said.join('\n    ') : ' (nothing)'}`);
  }
  throw new Error(`${c.name}: never stood outside ${place.cell} in ${place.outsideCell} (snapto: x${tries}); cell is "${await cellOf(c)}"`);
}
/** From anywhere: stand at the spot outside `place`'s door (snapto: crosses exterior cells,
 *  s198) and walk through the nearest load door (door:enter, s117). `place.outside` is the
 *  interior's own exit destination, so the nearest load door there is the way back in. A
 *  door:enter that led somewhere else starts again from the spot, not from where it led. */
export async function enterDoor(ctx, c, place) {
  for (let i = 0; i < 3; i++) {
    await snapOutside(ctx, c, place);
    await c.eval('window.omw.state.doorEnter = ""; 1');
    await c.cmd('door:enter');
    const inside = await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(place.cell.toLowerCase())}`, 40_000, 'inside').then(() => true, () => false);
    if (inside) return;
    ctx.log(`  ${c.name}: door:enter try ${i + 1} did not reach ${place.cell} (doorEnter="${await c.eval('String(window.omw.state.doorEnter||"")')}", cell="${await cellOf(c)}")`);
  }
  throw new Error(`${c.name}: could not walk into ${place.cell} through its door (door:enter x3); cell is "${await cellOf(c)}"`);
}
export const enterCave = (ctx, c) => enterDoor(ctx, c, CAVE);

/** More health for a fight that must last: `steps` legal base steps of +60 (playerstate
 *  MAX_BASE_STEP per 10 s; s147's ladder), then the bar filled to it. Returns the new base.
 *  EACH STEP IS SEEN ON THE AVATAR BEFORE THE NEXT (s446 on 1d545cd5, both tries: the server
 *  refused "hp 35 -> 640" as one base step and A met Dagoth Ur at 35 health). The ladder slept
 *  11 s per step and never looked: one step lost or late (a 1 fps bot reads a command seconds
 *  late, and a second step inside the server's 10 s window is refused) and every later one is
 *  +120, +180 ... from the record, refused for good. So each step waits for the peer's report
 *  (selfStats, the avatar's maximum) and the next is said 11 s after that, when the server's
 *  window has surely passed. A step the avatar never shows ends the ladder there (said in the
 *  log); the caller asserts what it needs. No peer report at all (the client's own bars rule):
 *  the old blind ladder. The fill is waited for too, and said once more if it did not land. */
export async function toughen(ctx, c, steps = 2, { onStep } = {}) {
  // OT3-620 (s446 on 468af73c): booted into a cell the peer was only about to take, the first
  // read found no peer report yet and the whole ladder ran blind (no step checked, the fill not
  // awaited). A peer-ruled world reports within seconds: wait for it before choosing.
  await c.waitFor('/^-?[0-9.]+\\/-?[0-9.]+$/.test(String(window.omw.state.selfStats||""))', 60_000, 'the peer reports the bars').catch(() => {});
  const bars = await barsOf(c);
  const watched = !!(bars && bars.b > 0);
  let base = watched ? bars.b : 40;
  const maxIs = (n) => `(function(){var m=String(window.omw.state.selfStats||"").match(/^(-?[\\d.]+)\\/(-?[\\d.]+)$/);return !!m&&Number(m[2])>=${n - 1};})()`;
  for (let i = 0; i < steps; i++) {
    await c.cmd(`sethpbase:${base + 60}`);
    if (!watched) { base += 60; if (onStep) await onStep(i); await ctx.sleep(11_000); continue; }
    let seen = await c.waitFor(maxIs(base + 60), 40_000, `toughen step ${i + 1}`).then(() => true, () => false);
    if (!seen) {
      // OT3-832 (s660 on 0eac52f8, both tries): A STEP SAID INSIDE A REJOIN RESTORE IS UNDONE BY IT.
      // applyPhase2 writes the record's bases over the live engine and seeds the diff cache from
      // them, so the raised maximum never became a claim. Said once more (the server's 10 s step
      // window is long past); a step refused or lost for another reason fails the same way again.
      // OT3-844 (s660, full sweep on 75690b46): A LADDER BASED ON A STALE MIRROR ASKS FOR A STEP
      // THE SERVER REFUSES. The bars read at the start were the previous session's (95) while the
      // record and the avatar held 30, so 95 -> 155 was "base_step hp 30 -> 155", over the 60-point
      // step, on every try. The avatar's own maximum is the truth: re-based on it, the step is
      // one the server takes.
      const now = await barsOf(c);
      if (now && now.b > 0 && Math.abs(now.b - base) > 1) {
        ctx.log(`  toughen: step ${i + 1} (max ${base + 60}) not on the avatar after 40 s, which holds max ${now.b}, not ${base}; the ladder re-bases on it`);
        base = now.b;
      } else {
        ctx.log(`  toughen: step ${i + 1} (max ${base + 60}) not on the avatar after 40 s (peer bars ${JSON.stringify(now)}); said once more`);
      }
      await c.cmd(`sethpbase:${base + 60}`);
      seen = await c.waitFor(maxIs(base + 60), 30_000, `toughen step ${i + 1} (again)`).then(() => true, () => false);
    }
    if (!seen) {
      ctx.log(`  toughen: step ${i + 1} (max ${base + 60}) never reached the avatar in 40 s (peer bars ${JSON.stringify(await barsOf(c))}); the ladder stops at ${base}`);
      await c.cmd(`sethpbase:${base}`); // the client's own maximum back to what the avatar holds
      break;
    }
    base += 60;
    if (onStep) await onStep(i); // OT3-620: s446 climbs its attributes in the same gaps
    if (i < steps - 1) await ctx.sleep(11_000);
  }
  await c.cmd(`sethp:${base}`);
  if (watched) {
    const fullIs = `(function(){var m=String(window.omw.state.selfStats||"").match(/^(-?[\\d.]+)\\//);return !!m&&Number(m[1])>=${Math.floor(base * 0.9)};})()`;
    let full = await c.waitFor(fullIs, 20_000, 'toughen fill').then(() => true, () => false);
    if (!full) { await c.cmd(`sethp:${base}`); full = await c.waitFor(fullIs, 20_000, 'toughen fill').then(() => true, () => false); }
    ctx.log(`  toughen: max ${base}, ${full ? 'filled' : 'NOT filled'} (peer bars ${JSON.stringify(await barsOf(c))})`);
  }
  return base;
}

// ---------------------------------------------------------------- the server's stored characters
/** Every character record in players.db (read-only, as s197 reads it). Call inside try/catch
 *  only when a failed read should not fail the scenario. */
export async function storedDocs(ctx) {
  const { DatabaseSync } = await import('node:sqlite');
  const { join } = await import('node:path');
  const db = new DatabaseSync(join(ctx.serverDataDir, 'players.db'), { readOnly: true });
  try {
    // The facts of a character (who is moved, dead, hidden for them) are rows of their own (playerstore.ts); a record is read with them, as the server puts it together.
    const own = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'player_facts'").get() ? db.prepare('SELECT cell, facts FROM player_facts WHERE key = ?') : null;
    return db.prepare('SELECT key, doc FROM players').all().map((r) => {
      const doc = JSON.parse(r.doc), rows = own && !('facts' in doc) ? own.all(r.key) : [];
      if (rows.length) doc.facts = Object.fromEntries(rows.map((f) => [f.cell, JSON.parse(f.facts)]));
      return doc;
    });
  }
  finally { db.close(); }
}
/** The one stored character whose story global `name` equals `value` (a marker a scenario set). */
export async function docByGlobal(ctx, name, value) {
  const hits = (await storedDocs(ctx)).filter((d) => pick(d.globals ?? {}, name) === value);
  return hits.length === 1 ? hits[0] : null;
}
