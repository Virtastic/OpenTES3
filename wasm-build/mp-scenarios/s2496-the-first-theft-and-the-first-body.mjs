// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2496 (OT3-3829, OT3-3830; findings 2911 and 2912): TWO THINGS SEEN LIVE ON 25 DECEMBER. Two parts with a verdict each.
//   291101 A new character, still being made, steals in the Census and Excise Office with a guard in the room. The guard
//          speaks up, takes it back and lets them go, as in the original. The price on the head is 0 on the page and on the
//          server, the server refused nothing (quest.crime_drop_refused) and noted nothing against the player. The page's
//          own overlay is up while the guard speaks (uimode:on): that is the case in which the talk was not reported.
//   291201 A kills Thavere Vedrano in a private fight and clicks on the body at once, before the simulator has said what is on
//          it: nothing is refused. Then "Dispose of Corpse", which takes everything and hides the body in one frame: what the
//          window held is in the pack six seconds later, and again after a new login; the server refused none of it.
// ASSUMPTIONS ONLY A RUN CAN CONFIRM (written without one):
//   - a guard sees the platter on the shelf or the things beside the captain being taken; no theft reported = NOT JUDGED
//     (takeowned took the vase and the books beside the door, where nobody saw it: 26 December);
//   - the guard's window closes on "Goodbye" by Escape;
//   - activate: on the fresh body opens the loot window (uiMode "Container"), and her body has something on it that is no quest
//     thing (empty = NOT JUDGED).
// RETAIL DATA + real tables + managed peer + TEST_HOOKS, on an engine and a server with both mends. Not played.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { BOOT, RETAIL, killUntil, probeAll, srvEvents, standingExpr } from './_phase.mjs';
import { cellOf, chargenNameOwn, chargenPicks, escapeWindows, leaveShip, snapTo } from './_dayone.mjs';
import { LONG, STEP, countOf, docByGlobal, hasExpr, relogFresh, toughen } from './_journey.mjs';
import { noLuaErrors, tablesEnv } from './_solstheim.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const windowSize = '1280,720'; // the creation windows' geometry (s590)
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

const OFFICE = 'Seyda Neen, Census and Excise Office', CUSTOMS_DOOR = 'chargen customs door', CUSTOMS_IN = '-48 -135 270'; // s1609
const IN_OFFICE = `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(OFFICE.toLowerCase())}`;
const LIGHTHOUSE = 'Seyda Neen, Lighthouse', THAVERE = 'thavere vedrano', REF = '129174'; // s1345
const uiMode = (c) => c.eval('String(window.omw.state.uiMode||"none")');
const MARK = 2496;
/** Owned things of the office: the one of the live case, on the shelf, and three beside the captain, who is a guard too. */
const BY_DOOR = { x: 40, y: 90, z: 220 }, BY_CAPTAIN = { x: 1420, y: -410, z: 205 };
const THINGS = [['misc_lw_platter', BY_DOOR], ['misc_imp_silverware_plate_03', BY_CAPTAIN], ['misc_com_pitcher_metal_01', BY_CAPTAIN], ['misc_com_metal_goblet_02', BY_CAPTAIN]];
class NotJudged extends Error {}
/** The killer's pack by the server's own record: id -> how many. */
async function pack(ctx) {
  const doc = await docByGlobal(ctx, 'FreedSlavesCounter', MARK), n = {};
  assert.ok(doc, 'the killer has no record on the server');
  for (const i of doc.inventory ?? []) n[i.id.toLowerCase()] = (n[i.id.toLowerCase()] ?? 0) + i.n;
  return n;
}

async function theftInCreation(ctx) {
  const c = await ctx.launchClient('fb-new', '', { retail: true, newGame: true, joinTimeoutMs: 420_000, charId: 'c' + randomBytes(12).toString('hex') });
  await c.dismissTour(15_000).catch(() => {});
  await escapeWindows(ctx, c);
  await chargenNameOwn(ctx, c, 'Tavia');
  await chargenPicks(ctx, c, 0);
  await leaveShip(ctx, c);
  for (let i = 0; i < 3 && !(await c.eval(IN_OFFICE)); i++) {
    await escapeWindows(ctx, c);
    await c.cmd(`activate:${CUSTOMS_DOOR}`);
    await c.waitFor(IN_OFFICE, 30_000, 'in the office').catch(() => {});
  }
  if (!(await c.eval(IN_OFFICE))) {
    ctx.log(`SEAM: the customs door did not take (cell=${await cellOf(c)}); PositionCell to its destination`);
    await c.cmd(`mwscript:${CUSTOMS_DOOR}:Player->PositionCell ${CUSTOMS_IN} 0 "${OFFICE}"`);
    await c.waitFor(IN_OFFICE, STEP, 'the newcomer is in the census office');
  }
  // No hand takes a thing before there is an inventory (Class::defaultItemActivate), and the stats sheet in this room gives it (CharGenStatsSheet).
  await c.cmd(`mwscript:chargen captain:EnableInventoryMenu`);
  await ctx.sleep(5_000);
  const thefts = srvEvents(ctx, 'quest.crime_client_report').length, refused = srvEvents(ctx, 'quest.crime_drop_refused').length;
  for (let i = 0; i < 4 && srvEvents(ctx, 'quest.crime_client_report').length === thefts; i++) {
    await escapeWindows(ctx, c);
    const [thing, spot] = THINGS[i % THINGS.length];
    await snapTo(ctx, c, spot, { within: 120, what: 'where a guard sees the hand' }); // takeref: takes from here and puts the thief into the shelf only afterwards
    await ctx.sleep(1_500);
    await c.cmd(`takeref:${thing}`);
    await ctx.sleep(500);
    await snapTo(ctx, c, spot, { within: 120, what: 'down from the shelf, where the guard can reach and see them (AiPursue speaks to nobody 100 units up)' });
    await c.cmd('uimode:on'); // the overlay is up when the guard speaks
    await ctx.sleep(6_000);
    const seen = await probeAll(c), me = JSON.parse(await c.eval('window.omw.state.pose||"null"'));
    const off = (id) => (seen[id] && me ? Math.round(Math.hypot(seen[id].x - me.x, seen[id].y - me.y)) : 'not there');
    ctx.log(`  ${thing}: ${await countOf(c, thing)} in the pack, bounty ${await c.eval('window.omw.state.bounty||"0"')}; the captain ${off('chargen captain')}, the guard at the door ${off('chargen door guard')} units off; uiMode ${await uiMode(c)}`);
    await c.cmd('uimode:off');
    await ctx.sleep(1_000);
  }
  const theft = srvEvents(ctx, 'quest.crime_client_report').slice(thefts);
  if (theft.length === 0) throw new NotJudged(`no theft was seen in the office (${await c.eval('String(window.omw.state.takeRef||"")')})`);
  ctx.log(`the theft: ${JSON.stringify(theft[0])}; then uiMode ${await uiMode(c)}`);
  await ctx.sleep(10_000);
  await escapeWindows(ctx, c);
  const drops = srvEvents(ctx, 'quest.crime_drop_refused').slice(refused);
  const settled = srvEvents(ctx, 'quest.crime_settled_in_chargen');
  const price = Number(await c.eval('window.omw.state.bounty||"0"'));
  assert.deepEqual(drops, [], `the server handed the price back: ${JSON.stringify(drops)}`);
  if (price !== 0 && settled.length === 0) throw new NotJudged(`no guard reached the newcomer (price still ${price}, uiMode ${await uiMode(c)})`);
  assert.equal(price, 0, 'the guard has settled it, and there is still a price on the head');
  noLuaErrors(c);
  return `price 0 after ${JSON.stringify(theft[0]?.total)}; settled in creation ${settled.length} time(s), the rest in a talk the server knew of`;
}

async function bodyDisposedOf(ctx) {
  let a = await ctx.launchClient('fb-a', '', { ...BOOT, startCell: LIGHTHOUSE });
  await a.waitFor(standingExpr(THAVERE), LONG, `A sees ${THAVERE} in the lighthouse`);
  await a.cmd(`gvar:FreedSlavesCounter:${MARK}`); // tells her killer's record apart
  await a.waitFor(hasExpr('globalVars', 'FreedSlavesCounter', MARK), STEP, 'the marker is set');
  await toughen(ctx, a, 8);
  await ctx.sleep(3_000);
  const had = await pack(ctx);
  const ofHer = (e) => String(e.refKey ?? e.key ?? e.ref ?? '').includes(`:${REF}:`);
  const before = srvEvents(ctx, 'phase.refused').length, dropped = srvEvents(ctx, 'quest.dropped').length;
  const k = await killUntil(ctx, a, THAVERE, { dmg: 900, every: 1_000, budgetMs: 120_000 });
  assert.ok(k.n >= 0, `${THAVERE} never died from A's blows (${k.why ?? k.how})`);
  await a.cmd(`activate:${THAVERE}`); // at once
  await a.waitFor('String(window.omw.state.uiMode||"") === "Container"', STEP, 'the loot window opened');
  await ctx.sleep(4_000); // the server's list has come
  const row = srvEvents(ctx, 'phase.fork_corpse_seeded').find(ofHer);
  if (!row || !(Number(row.stacks) > 0)) throw new NotJudged(`her body was not seeded, or empty (${JSON.stringify(row ?? null)})`);
  const said = a.logMatches(/mpTestDisposeCorpse/).length;
  const gone = srvEvents(ctx, 'world.corpse_disposed').length;
  await a.cmd('dispose');
  await a.waitFor(`!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(THAVERE)}]`, STEP, 'her body is gone from the screen');
  assert.ok(!a.logMatches(/mpTestDisposeCorpse/).slice(said).some((l) => /without OMW_TEST_HOOKS/.test(l)), 'bake the engine with TEST_HOOKS=1');
  await ctx.sleep(6_000);
  const refused = [...srvEvents(ctx, 'phase.refused').slice(before).filter(ofHer),
    ...srvEvents(ctx, 'quest.dropped').slice(dropped).filter((e) => e.name === 'ObjectActivated')];
  assert.deepEqual(refused, [], `refused at her body: ${JSON.stringify(refused.slice(0, 8))}`);
  // Every stack of her body is in the pack, by the server's record, and is there after a new login.
  const now = await pack(ctx), risen = Object.keys(now).filter((id) => now[id] > (had[id] ?? 0));
  assert.equal(risen.length, Number(row.stacks), `her body held ${row.stacks} stacks, the pack has more of ${JSON.stringify(risen)}`);
  noLuaErrors(a);
  a = await relogFresh(ctx, a, 'fb-a', { ...BOOT, startCell: LIGHTHOUSE });
  for (const id of risen) assert.equal(await countOf(a, id), now[id], `${id} after a new login`);
  return `${row.stacks} stacks, nothing refused, told of the disposal ${srvEvents(ctx, 'world.corpse_disposed').length - gone} time(s); in the pack: ${JSON.stringify(risen)}`;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const failed = [], open = [];
  for (const [id, part] of [['291201', bodyDisposedOf], ['291101', theftInCreation]]) {
    try { ctx.log(`${id}: PASS: ${await part(ctx)}`); } catch (e) {
      const why = String(e?.message ?? e).split('\n').slice(0, 4).join(' | ');
      if (e instanceof NotJudged) { open.push(id); ctx.log(`${id}: NOT JUDGED: ${why}`); } else { failed.push(`${id}: ${why}`); ctx.log(`${id}: FAIL: ${why}`); }
    }
  }
  assert.deepEqual(failed, [], failed.join('\n'));
  assert.deepEqual(open, [], `not judged: ${open.join(', ')}`);
  ctx.log('PASS: s2496');
}
