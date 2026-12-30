// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// Steps shared by the scenarios of short errands for two players (s2382 on; OT3-1059, OT3-1060, OT3-1062). Library, not a scenario.
// PLACES of such a scenario: { name: { cell, at: [x, y, z] of a free spot beside `who`, door: something placed in that room to jump from, who, stands: [x, y, z] of `who` } };
// each is pinned to the retail files by the scenario's plan test (server/test/errandplan.ts).
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readRecords, zstr } from '../../server/tools/esm-reader.mjs';
import { ensureDisposition, goTo, greet, room } from './_mq.mjs';
import { GOLD, LONG, STEP, countOf, countUntil, pick } from './_journey.mjs';
import { ROOT, killUntil, partyUp, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { aiProbe, aiProbeUntil } from './_companion.mjs';
import { converse, scriptMove } from './_contract.mjs';
import { goodbye } from './_dialogue.mjs';
import { inDialogue, reaches, seam, stageNow, stageWithin } from './_trib.mjs';
import { Unjudged, low, players, recordOf, strong, until } from './_parts.mjs';

/** `c` into `PLACES[name]` by PositionCell from a door of the room it is in (SEAM: the walk is not played), and `who` is seen there unless `who` is false. */
export async function to(ctx, c, PLACES, name, why, { i = 0, who = true } = {}) {
  const p = PLACES[name], here = low(await c.eval('window.omw.state.cell||""')), from = Object.values(PLACES).find((x) => low(x.cell) === here);
  await goTo(ctx, c, room(p.cell, { x: p.at[0], y: p.at[1], z: p.at[2] }), why, { via: from?.door ?? null, i });
  if (who && p.who) await c.waitFor(standingExpr(p.who), 90_000, `${c.name} sees ${p.who} in "${p.cell}"`);
}
/** `who` likes `c` at least `min`: what the line asks for; how it was earned is not played (ensureDisposition's SEAM). */
export const liked = async (ctx, c, who, min = 30) => ensureDisposition(ctx, c, who, min);
/** `c` strikes `who` dead with the kill hook; if it cannot, the part is not judged. */
export async function strikes(ctx, c, who, budgetMs = 90_000) {
  const k = await killUntil(ctx, c, who, { dmg: 400, every: 1_000, budgetMs });
  if (!(k.n >= 0)) throw new Unjudged(`${c.name} did not get ${who} down (${k.why ?? k.how})`);
  ctx.log(`   ${c.name} killed ${who} (${k.n} blows, ${k.how})`);
}
/** `c` strikes whoever of the record `who` lives nearest, until the server's record of `c` counts `n` of them dead: for several of one kind in one place. */
export async function strikesAll(ctx, c, who, n, budgetMs = 120_000) {
  for (const end = Date.now() + budgetMs; ;) {
    for (let i = 0; i < 5; i++) { await c.cmd(`hitn:${who}:400`); await ctx.sleep(1_500); }
    const d = await deathsOf(ctx, c, [who], (x) => x[who] >= n);
    if (d?.[who] >= n) return;
    if (Date.now() > end) throw new Unjudged(`the server's record of ${c.name} counts ${d?.[who] ?? 'no'} ${who} dead, not ${n}`);
  }
}
/** Whatever price is on `c`'s head goes: guards and their greeting are not played. */
export async function noPrice(ctx, c) {
  const n = Number(await c.eval('window.omw.state.bounty||"0"')) || 0;
  if (n > 0) seam(ctx, c, `the price of ${n} on its head set to 0 (guards are not played)`);
  await c.cmd('bounty:0');
}
/** How often the server's record of `c` counts each of `whos` dead, once `good` is content or 20 s are over; undefined without a record. */
export async function deathsOf(ctx, c, whos, good) {
  let last;
  await recordOf(ctx, c.name, (d) => { last = Object.fromEntries(whos.map((w) => [w, Number(pick(d.kills ?? {}, w) ?? 0)])); return good(last); });
  return last;
}
/** A fault for each of `whos` that the server's record of `c` does not count `n` times. */
export async function countedAs(ctx, P, c, whos, n, why) {
  const d = await deathsOf(ctx, c, whos, (x) => whos.every((w) => x[w] === n));
  if (!d) throw new Unjudged(`no record of ${c.name} was found`);
  for (const w of whos) if (d[w] !== n) P.fault(`the server's record of ${c.name} counts ${w} dead ${d[w]} time(s), not ${n}: ${why}`);
}
/** A fault unless `c` holds `n` of each of `items`, now and after a moment (a second one comes late). */
export async function holds(ctx, P, c, items, n, why) {
  for (const id of items) await countUntil(ctx, c, id, (x) => x === n, STEP / 2);
  await ctx.sleep(3_000);
  for (const id of items) { const x = await countOf(c, id); if (x !== n) P.fault(`${c.name} holds ${x} ${id}, not ${n}: ${why}`); }
}
/** `who` stands before `c` at the end of `ms` as at its beginning. */
export async function stillStands(ctx, c, who, ms, why) {
  for (const end = Date.now() + ms; ; await ctx.sleep(1_000)) {
    const there = await c.eval(standingExpr(who));
    if (Date.now() > end) { assert.ok(there, `${who} is gone for ${c.name}: ${why}`); return; }
  }
}
/** True once `expr` holds on `c` and still does 3 s later, within `ms`. */
export const holdsTrue = (ctx, c, expr, ms) => until(ctx, async () => { if (!(await c.eval(expr))) return false; await ctx.sleep(3_000); return await c.eval(expr); }, ms);

// ---------------------------------------------------------------- people who come along (s2383, s2384)
const gridOf = (x, y) => `${Math.floor(x / 8192)},${Math.floor(y / 8192)}`;
/** From a game file's records: where each of `ids` is placed, { id: [{ cell, x, y, z }] }, and where every load door puts whoever goes through, [{ cell, x, y, z }], and exits: a load door of each room, { cell: id }. Cells in lower case, "x,y" outdoors. */
export function placesIn(records, ids) {
  const at = Object.fromEntries(ids.map((id) => [low(id), []])), landings = [], exits = {};
  for (const r of records) {
    if (r.type !== 'CELL') continue;
    const n = r.subs.findIndex(([k]) => k === 'FRMR'), head = n < 0 ? r.subs : r.subs.slice(0, n), data = head.find(([k]) => k === 'DATA')?.[1];
    if (n < 0 || !data) continue;
    const room_ = data.readUInt32LE(0) & 1 ? low(zstr(head.find(([k]) => k === 'NAME')?.[1])) : null, xyz = (d) => ({ x: d.readFloatLE(0), y: d.readFloatLE(4), z: d.readFloatLE(8) });
    const place = (cell, p) => ({ cell: cell || gridOf(p.x, p.y), ...p });
    let who = null, to = null, into = '';
    for (const [k, d] of [...r.subs.slice(n), ['FRMR', null]]) {
      if (k === 'FRMR') { if (to) { landings.push(place(into, to)); if (room_) exits[room_] = who; } who = to = null; into = ''; } // DATA is a ref's last word, a door's target stands before it
      else if (k === 'NAME') who = low(zstr(d));
      else if (k === 'DODT') to = xyz(d);
      else if (k === 'DNAM') into = low(zstr(d));
      else if (k === 'DATA' && d.length === 24 && at[who]) at[who].push(place(room_, xyz(d)));
    }
  }
  return { at, landings, exits };
}
/** A place to stand beside `id` in `file` (placesIn): where a door beside it puts a player, else 60 units from it, or 150 towards `toward` ({ x, y }). `door`: how far that door may put one from it. */
export function spotBy(file, id, toward = null, door = 350) {
  const p = file.at[low(id)]?.[0];
  if (!p) throw new Error(`the game's files place no ${id}`);
  const to = toward ? null : file.landings.filter((d) => d.cell === p.cell && Math.hypot(d.x - p.x, d.y - p.y, d.z - p.z) < door)[0];
  if (to) return { cell: to.cell, at: [to.x, to.y, to.z] };
  const far = toward ? Math.hypot(toward.x - p.x, toward.y - p.y) || 1 : 1, [dx, dy] = toward ? [(toward.x - p.x) / far * 150, (toward.y - p.y) / far * 150] : [60, 0];
  return { cell: p.cell, at: [p.x + dx, p.y + dy, p.z + 20] };
}
/** The retail file's places of `ids`. */
export const gamePlaces = (ids) => placesIn(readRecords(join(ROOT, 'play', 'mwdata', 'Morrowind.esm')), ids);
/** `c` to `p` = { cell, at }, out of doors or into a room, said by `via`, something of the place it is in now (SEAM: the way is not played). */
export async function away(ctx, c, via, p, why, { i = 0 } = {}) {
  const [x, y, z] = [p.at[0] + 45 * i, p.at[1], p.at[2]].map(Math.round), out = /^-?\d+,-?\d+$/.test(p.cell);
  if (!out) return await goTo(ctx, c, room(p.cell, { x, y, z }), why, { via });
  seam(ctx, c, `out to ${gridOf(x, y)} by Position on ${via} (${why})`);
  await scriptMove(ctx, c, via, `Player->Position ${x} ${y} ${z} 0`, new RegExp(`^${gridOf(x, y)}$`), `placed in ${gridOf(x, y)}`);
}
const behind = (said) => /Follow/.test(said) && /player=true/.test(said);
/** `who` has begun to follow `c`, and `c` sees exactly one of him or her. */
export async function comesAlong(ctx, P, c, who) {
  const f = await aiProbeUntil(ctx, c, who, behind, LONG);
  assert.ok(f.ok, `${who} said yes to ${c.name} and does not follow (${f.said})`);
  const n = (await rowOf(c, who))?.n ?? 1;
  if (n !== 1) P.fault(`${c.name} sees ${n} of ${who}`);
}
/** `c` goes to `p` with `who` behind, and is there no longer alone. */
export async function brings(ctx, c, who, p, why) {
  await ctx.sleep(3_000);
  await away(ctx, c, who, p, why);
  assert.ok(await c.waitFor(standingExpr(who), LONG, who).then(() => true, () => false), `${who} followed ${c.name} and did not come along to ${p.cell}`);
}
/** `quest` reads `stage` for `c` within `ms`; whoever speaks to `c` meanwhile is said goodbye to (their scripts stand still while a talk is open). */
export async function arrives(ctx, c, quest, stage, what, ms = LONG) {
  for (const end = Date.now() + ms; !(await stageWithin(c, quest, stage, 2_000));) {
    if (await inDialogue(c)) await goodbye(c).catch(() => {});
    assert.ok(Date.now() < end, `${c.name}: ${quest} reads ${await stageNow(c, quest)}, not ${stage}: ${what}`);
  }
}
/** The greeting `info`, which `who` forces on `c` or `c` asks for, brings `quest` to `stage`. */
export async function thanked(ctx, c, who, info, quest, stage, what) {
  if (!(await stageWithin(c, quest, stage, 15_000))) {
    if (await inDialogue(c)) await goodbye(c).catch(() => {});
    if ((await stageNow(c, quest)) !== stage) await greet(ctx, c, who, info);
  }
  if (await inDialogue(c)) await goodbye(c).catch(() => {});
  await reaches(c, quest, stage, what);
}
/** What the server itself paid `c` since `t0` for standing beside a friend whose step gave `c` nothing (core/helperrewards.ts, 40 gold and 60 for a mentor): nobody's reward for the quest, and counted off. */
export function helped(ctx, c, t0) {
  const n = srvEvents(ctx, 'party.helper_reward').filter((e) => e.helper === c.name && Date.parse(e.ts) >= t0).reduce((s, e) => s + Number(e.gold), 0);
  if (n) ctx.log(`   ${c.name} has ${n} gold from the server for helping a friend, counted off`);
  return n;
}
/** A fault unless `c` has `n` gold more than `had`. */
export async function paid(ctx, P, c, had, n, why) {
  await countUntil(ctx, c, GOLD, (x) => x === had + n, STEP / 2);
  await ctx.sleep(3_000);
  const got = await countOf(c, GOLD) - had;
  if (got !== n) P.fault(`${c.name} was paid ${got}, not ${n}: ${why}`);
}
/** Where the players of the traveller scenarios begin, with something to jump from. */
export const HOME = { cell: 'Balmora, Council Club', door: 'rent_balmora_council_door' };
/** A spot beside `w` = { cell, stands }. */
export const beside = (w, dx = 60) => ({ cell: w.cell, at: [w.stands[0] + dx, w.stands[1], w.stands[2] + 20] });
/** All of `cs` to `p`, where each sees `who`. */
export async function allTo(ctx, cs, via, p, who, why = 'the way there') {
  for (const [i, c] of cs.entries()) await away(ctx, c, via, p, why, { i });
  for (const c of cs) await c.waitFor(standingExpr(who), 90_000, `${c.name} sees ${who}`);
}
/** Two players with more health beside `w` (setup): strangers, or a party that A leads. */
export const meet = (ctx, P, tag, w, { friends = false } = {}) => P.setup(`two ${friends ? 'friends' : 'strangers'} beside ${w.who}`, async () => {
  const { cs } = await players(ctx, P, tag, HOME.cell);
  await strong(ctx, P, cs, 5);
  if (friends) await partyUp(ctx, cs[0], [[cs[1], `${tag}-b`]]);
  await allTo(ctx, cs, HOME.door, beside(w), w.who);
  return cs;
});
/** Only `a` says it, for whoever says it is the one followed; the friend `b` beside `a`, one step behind, has the stage with `a` ([rules] partyCredit). */
export async function forBoth(ctx, P, [a, b], w, steps, stage) {
  await converse(ctx, a, w.who, steps);
  await reaches(a, w.quest, stage, `the talk with ${w.who}`);
  if (!(await stageWithin(b, w.quest, stage, 20_000))) P.fault(`${b.name} stands beside ${a.name}, one step behind, and ${w.quest} reads ${await stageNow(b, w.quest)} there, not ${stage}`);
}
/** The first of `cs` says it; the friend beside has the stage with the first, or says it too (a greeting that began the talk is not asked of the friend). */
export async function together(ctx, [a, b], w, steps, stage) {
  await converse(ctx, a, w.who, steps);
  await reaches(a, w.quest, stage, `the talk with ${w.who}`);
  await ctx.sleep(8_000);
  if ((await stageNow(b, w.quest)) === stage) { ctx.log(`   ${b.name} has ${w.quest} ${stage} with the friend`); return; }
  await converse(ctx, b, w.who, steps.filter((s) => s.greets === undefined));
  await reaches(b, w.quest, stage, `the talk with ${w.who}`);
}
/** `c` takes all of `item` off the dead `who` and has `n` of it; what the server gave for the kill by itself counts as taken. */
export async function strips(ctx, P, c, who, item, n, had = 0) {
  if ((await countUntil(ctx, c, item, (x) => x >= had + n, 10_000)) < had + n) {
    await c.eval('window.omw.state.lootTest = ""; 1');
    await c.cmd(`loot:${who}:${item}`);
    await c.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, `${c.name}: the loot: hook never answered for ${who}`);
    ctx.log(`   ${c.name} takes ${item} off ${who}: ${await c.eval('window.omw.state.lootTest')}`);
    await countUntil(ctx, c, item, (x) => x >= had + n, 15_000);
  }
  await ctx.sleep(3_000);
  const got = await countOf(c, item) - had;
  if (got !== n) P.fault(`${c.name} has ${got} ${item} off ${who}, not ${n}`);
}
/** Does `who` fight a player, as `c`'s page has it? */
export const fights = async (c, who) => /Combat/.test(await aiProbe(c, who).catch(() => ''));

// ---------------------------------------------------------------- the Daedric quests' other branches (s2389, s2390)
/** A place of another scenario `m` (its AT and ANCHOR, pinned by that scenario's plan test): { cell, at, via: something of it to jump from, dx: how far apart two players land }. */
export const placeIn = (m, key, cell, dx) => ({ cell, at: [m.AT[key].x, m.AT[key].y, m.AT[key].z], via: m.ANCHOR[low(cell)], dx });
/** All of `cs` to `p`, each from wherever it is: `places` are those that can be left again ({ cell, via }). */
export async function allFrom(ctx, cs, places, p, why) {
  for (const [i, c] of cs.entries()) {
    const here = low(await c.eval('window.omw.state.cell||""')), via = low(HOME.cell) === here ? HOME.door : Object.values(places).find((x) => low(x.cell) === here)?.via;
    if (!via) throw new Unjudged(`${c.name}: nothing to jump from is known in "${here}"`);
    await away(ctx, c, via, { cell: p.cell, at: [p.at[0] + i * (p.dx ?? 60), p.at[1], p.at[2]] }, why);
  }
}
