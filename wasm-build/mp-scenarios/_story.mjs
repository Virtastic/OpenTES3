// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-1063: A MAIN QUEST PLAYED BY TWO FRIENDS IN ONE PARTY, FROM A TABLE. Shared by s2057 to s2067.
// Library, not a scenario (leading underscore).
//
// _tribplay.mjs plays a table for two STRANGERS, so every beat is played twice. Here the two are in a
// party and stand side by side: one of them (`by`, they take turns) plays a beat, the other must be
// credited with it, exactly as [rules] partyCredit = "adjacent" says. So one beat proves the solo play
// of the one and the credit of the other, and what the next beat needs (a topic, an item, a placed or
// moved person) must have reached whoever plays it.
//
// A STEP (server/test/storyplan.test.ts replays every table on the retail dialogue, for both friends):
//   { by, q, stage, npc, cell, at, talk: [[topic | choice number | 'greets', INFO id]...] }   a conversation
//   { by, q, stage, cell, at, run: async (S, w, m, own) => {} }   an engine's beat: a fight, a door, a dream
//   { set: [[quest, stage]...], why }        plain talk in between, by the quest: hook for both
//   friend: 'credit' (default) the other reads the stage without a click;
//           'first'  the quest starts here, so nothing is credited: the other plays the same beat;
//           'own'    the stage is each character's own: it must NOT be handed over; the other plays it too;
//           'free'   nothing is said about the other (a side quest of one of them)
//   pre / preBoth    hooks before the beat for the player / for both: { item: [id, n] } { gvar: [name, v] }
//                    { quest: [q, n] } { disp: [npc, at least] } { line: [rec, script line] } { cmd: 'hook:...' }
//   gets, hands      items the player holds after the beat, items the credited friend holds after it
//   alone            only the player of the beat goes to `cell`; the friend stays where they are
//   mine             a loose thing the credited friend now takes for themselves (each character has their own copy)
//   takes            items the player no longer holds
//   also             async (S, w, m): what both must read once the beat and its credit are done
//   alsoGets         what the friend takes in `also` (read by the replay)
//   noGive           items of the beat no hook gives when it fails: a missing one stays missing, for both
//
// A beat that fails is a FINDING: the stage is then set by the hook for both and the story goes on, so one
// run names every broken beat. The scenario fails at the end with all of them. Nothing here sleeps for a
// result: each wait names the state it waits for.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, acctName, partyUp, realTables, srvEvents, standingExpr } from './_phase.mjs';
import { STEP, LONG, countOf, countUntil, docByGlobal, give, hasExpr, joinFresh, mirror, pick, toughen } from './_journey.mjs';
import { closeAll } from './_dialogue.mjs';
import { closeWindows, snapTo, throughDoor } from './_dayone.mjs';
import { converse } from './_contract.mjs';
import { slay, takeFrom } from './_daedric.mjs';
import { ensureDisposition } from './_mq.mjs';
import { hourOf, keepFull, maxHp } from './_bm2.mjs';
import { pressBox, waitBox } from './_solstheim.mjs';
import { W } from './_realfight.mjs';
import { MARK, MARKS, findings, pair, runLine, seam, snapshotOf, stageByHook, stageNow, stageWithin, stored, storedHas, storedStage } from './_trib.mjs';

export { seam, stageNow, stageWithin };
export const storyEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
/** What the live server runs, but for the one sun (each rest here moves its own sleeper's clock) and the respawn (where one falls). */
export const STORY_RULES = '\n[rules]\npartyCredit = "adjacent"\nrespawnCellKey = ""\nrestSky = "personal"\n';
const STRANGER = 63; // the marker of the third character (MARKS are 61 and 62)
const low = (s) => String(s).toLowerCase();
const first = (e) => String(e?.message ?? e).split('\n').slice(0, 2).join(' / ').slice(0, 600);
const spellsOf = (d) => (d?.spells ?? []).map((s) => low(typeof s === 'string' ? s : s?.id ?? ''));
const talkSteps = (talk) => talk.map(([k, info]) => (typeof k === 'number' ? { choice: k, expectInfo: info } : k === 'greets' ? { greets: info } : { topic: k, expectInfo: info }));
const isExt = (cell) => /^-?\d+,-?\d+$/.test(cell);
export const spot = (at, i) => ({ x: Math.round(at[0] + 60 + 45 * i), y: Math.round(at[1]), z: Math.round(at[2] + 10) }); // _mq.mjs besideNpc

/** Outside, the cell the spot really lies in: Rolf stands 44 units from the edge of -22,23, so whoever is put beside him stands in -21,23 (s2066 on 65b8c54f). */
export const placeCell = (cell, { x, y }) => (isExt(cell) ? `${Math.floor(x / 8192)},${Math.floor(y / 8192)}` : cell);

/** Where friend `i` of two stands beside `p`: 45 units apart, or, near an outdoor cell's edge, one on each side of it. */
export function borderSpot(p, i, outside) {
  for (const axis of outside ? ['x', 'y'] : []) {
    const edge = Math.round(p[axis] / 8192) * 8192;
    if (Math.abs(p[axis] - edge) <= 250) return { x: p.x, y: p.y, [axis]: edge + (i ? 70 : -70), wide: true };
  }
  return { x: p.x + 45 * i, y: p.y };
}

/** objpose:'s answer ("<rec>|rx|ry|rz|x|y|z", objOn) as a place, or null: this engine has nobody of that record switched on in its nine cells. */
export function poseSaid(pose, on, rec) {
  const p = String(pose ?? '').split('|');
  if (p.length !== 7 || p[0].toLowerCase() !== rec.toLowerCase() || String(on) !== 'true') return null;
  const [x, y, z] = p.slice(4).map(Number);
  return [x, y, z].every(Number.isFinite) ? { x, y, z } : null;
}
/** Where `c`'s own engine has `rec`, in its cell or in the next (the list of actors, actorProbe, knows the own cell only). */
export async function engineHas(c, rec) {
  await c.eval("window.omw.state.objPose = ''; window.omw.state.objOn = ''; 1");
  await c.cmd(`objpose:${rec}`);
  await c.waitFor('String(window.omw.state.objPose||"") !== ""', 10_000, `${c.name}: objpose:${rec} was answered`);
  return poseSaid(await c.eval('window.omw.state.objPose'), await c.eval('window.omw.state.objOn'), rec);
}

/** The two friends and everything a beat's `run` uses. */
export class Story {
  constructor(ctx, spec, f) { Object.assign(this, { ctx, spec, f, last: { a: {}, b: {} }, stirred: 0, seen: new Set() }); }
  key(c) { return c === this.a ? 'a' : 'b'; }
  other(c) { return c === this.a ? this.b : this.a; }
  get both() { return [this.a, this.b]; }
  log(m) { this.ctx.log(m); }
  find(m) { if (m && !this.seen.has(m)) { this.seen.add(m); this.f.add(m); } }
  cell(c) { return c.eval('window.omw.state.cell||""').then(low); }

  /** Party credit asks for a friend at the keyboard within 5 minutes (quests.ts PARTY_CREDIT_AFK_MS). */
  async stir() {
    if (Date.now() - this.stirred < 90_000) return;
    this.stirred = Date.now();
    await Promise.all(this.both.map((c) => c.keyHold(W, 250).catch(() => {})));
  }

  /** `c` into `cell` (an interior, or "x,y") at `at` ([x,y,z] or {x,y,z}): PositionCell on the cell's anchor, or on whoever stands here. */
  async move(c, asked, at, why = 'the walk is not played') {
    const here = await this.cell(c), to = Array.isArray(at) ? { x: at[0], y: at[1], z: at[2] } : at, cell = placeCell(asked, to);
    if (here === low(cell)) return;
    const [x, y, z] = [to.x, to.y, to.z].map(Math.round);
    const line = isExt(cell) ? `Player->Position ${x} ${y} ${z} 0` : `Player->PositionCell ${x} ${y} ${z} 0 ${JSON.stringify(cell)}`;
    const probe = await mirror(c, 'actorProbe');
    const via = [this.spec.anchors[here], ...Object.entries(probe).filter(([k, r]) => !k.includes(':') && r && r.dead !== true).map(([k]) => k)].filter(Boolean).slice(0, 4);
    assert.ok(via.length, `${c.name}: no anchor and nobody in "${here}" to run a PositionCell on`);
    seam(this.ctx, c, `into "${cell}" (${why})`);
    await c.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, 'x').catch(() => {});
    let err = null;
    for (const v of via) {
      err = await runLine(this.ctx, c, v, line, 20_000).then(() => null, (e) => e);
      if (!err) break;
    }
    if (err) throw err;
    await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(low(cell))}`, LONG, `${c.name} arrives in "${cell}"`);
  }
  /** Both into `cell`, the player of the beat nearest to `at`. */
  async bothTo(cell, at, w, why) {
    await Promise.all([w, this.other(w)].map((c, i) => this.move(c, cell, spot(at, i), why)));
  }
  /** Both beside `at` in the cell they stand in. */
  async stand(cs, at, within = 500) {
    for (const [i, c] of [cs].flat().entries()) {
      const here = await c.eval('window.omw.state.cell||""');
      await snapTo(this.ctx, c, { x: at.x + 45 * i, y: at.y, z: at.z }, { cell: isExt(here) ? null : here, within, what: 'the spot' }); // outside, a spot may lie over the cell's edge
    }
  }
  sees(c, rec, ms = LONG) {
    return c.waitFor(standingExpr(rec), ms, `${c.name} sees ${rec} standing`)
      .catch(async (e) => { throw new Error(`${first(e)} (probe ${JSON.stringify((await mirror(c, 'actorProbe'))[rec] ?? (await mirror(c, 'actorProbeOff'))[rec] ?? null)}, cell "${await this.cell(c)}")`); });
  }
  /** Who has just been asked along is still being made when the bot is gone 0.4 s later, and stays behind for good (Huleeya, s2057 on 109ab210, 24 December: gone 10 ms before
   *  his copy was ready; no player is that quick). So before the friends leave a room: the copy the last claim to follow made is ready, and a moment more. */
  async followed() {
    await this.ctx.sleep(700); // the claim itself comes some 0.5 s after the line
    const e = srvEvents(this.ctx, 'phase.escort').at(-1);
    if (!e || this.escorted === e.id) return;
    this.escorted = e.id;
    const ready = () => srvEvents(this.ctx, 'simpeer.output').some((l) => l.ts >= e.ts && String(l.text).includes(`variant ${e.refKey}|`) && / ready$/.test(String(l.text).trim()));
    const t0 = Date.now();
    while (!ready() && Date.now() - t0 < 10_000) await this.ctx.sleep(500);
    await this.ctx.sleep(1_500);
    this.log(`   (${e.refKey} was asked along: ${ready() ? 'their copy is ready' : 'no word of their copy in 10 s'}, ${((Date.now() - t0) / 1000).toFixed(1)} s waited)`);
  }
  /** Health is raised in the background from the first minute; a fight waits for it. */
  async ready() { if (this.tough) { const t = this.tough; this.tough = null; await t; } }
  /** `fn` with both kept at full health, no death of either. */
  async guarded(what, fn) {
    await this.ready();
    const deaths = () => srvEvents(this.ctx, 'player.death').filter((e) => this.both.some((c) => c.name === e.name));
    const n0 = deaths().length, stops = this.both.map((c) => keepFull(this.ctx, c));
    try { return await fn(); } finally {
      for (const s of stops) await s();
      const d = deaths().slice(n0);
      if (d.length) this.find(`${d.map((e) => e.name).join(', ')} died during ${what} (${JSON.stringify(d.at(-1))})`);
    }
  }
  /** `c` kills `rec` with blows through the peer; proven by a corpse or the server's own word (_daedric.mjs slay); `item` then comes from the body. */
  kill(c, rec, { dmg = 500, budgetMs = 120_000, item = null } = {}) {
    return this.guarded(`${c.name}'s fight with ${rec}`, async () => { await closeWindows(this.ctx, c).catch(() => {}); await this.sees(c, rec); await slay(this.ctx, c, rec, { dmg, budgetMs, item }); if (item) await takeFrom(this.ctx, c, rec, item); });
  }
  /** The room's other hostiles, one after the other; one that is not here or will not fall is only logged. */
  async clear(c, recs) {
    for (const rec of recs) await this.sees(c, rec, 15_000).then(() => this.kill(c, rec, { dmg: 900, budgetMs: 40_000 })).catch((e) => this.log(`  (${rec}: not cleared: ${first(e).slice(0, 160)})`));
  }
  /** Every living body of `recs` in the cell, blow by blow at the nearest, until the hook finds no more (or `done()`). */
  async fell(c, recs, { dmg = 600, budgetMs = 180_000, done = async () => false } = {}) {
    await this.guarded(`${c.name}'s fight with ${recs.join(', ')}`, async () => {
      const until = Date.now() + budgetMs, none = (rec) => c.logMatches(new RegExp(`mpTestHit: no victim for .*"${rec}"`)).length;
      for (const rec of recs) for (const n0 = none(rec); none(rec) === n0 && !(await done()); await this.ctx.sleep(1_000)) {
        if (Date.now() > until) throw new Error(`${c.name}: ${rec} still stands after ${budgetMs / 1000} s of blows`);
        await c.cmd(`hitn:${rec}:${dmg}`);
      }
    });
  }
  /** `cs` behind the walking `rec`, on ground it has passed, never nearer than `gap` and never much farther than `far`, until `done()`.
   *  Returns where it was seen on the way and the seconds that took.
   *  actorProbe holds only the actors of the player's OWN cell: missing in it means "not in my cell", never "gone" (s2066 on 65b8c54f: he stood
   *  there, drawn, on the friend's screen). So both pages are read, near a border the friends stand on either side of it, and where nobody
   *  has him they are put there. The same trap lies in every wait for somebody "seen" across a cell's edge.
   *  `from`: where he stood when he set out. Without it a walk that begins over an edge had no place at all, and nobody was moved: Rolf waited four
   *  minutes for his friends, as his script tells him to (24 December, 04:59).
   *  Every 3 s a friend in whose cell he is not is asked for his engine's own word (engineHas). Whom that engine does not have, three times in a row,
   *  while he is near, a player beside him would not see: a finding. */
  async trail(cs, rec, done, { gap = 200, far = gap + 230, ms = 600_000, beside = [], from = null } = {}) {
    const who = [cs].flat(), path = [], t0 = Date.now(), d = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
    let at = from, told = 0, seenAt = Date.now(), askedAt = 0;
    const door = who.map(() => ({ seen: 0, moved: 0, last: null, miss: 0 }));
    const outside = isExt(await this.cell(who[0]));
    const beside2 = (p, i) => borderSpot(p, i, outside && who.length > 1);
    for (; !(await done()); await this.ctx.sleep(700)) {
      const own = await Promise.all(who.map((c) => mirror(c, 'actorProbe'))), probe = Object.assign({}, ...[...own].reverse());
      let r = probe[rec];
      if (outside && Date.now() - askedAt > 3_000) {
        askedAt = Date.now();
        for (const [i, c] of who.entries()) {
          if (own[i][rec]) { door[i].miss = 0; continue; }
          const has = await engineHas(c, rec).catch(() => undefined), w = door[i]; // undefined: no answer, which says nothing
          if (has) { w.seen++; w.miss = 0; if (w.last && d(w.last, has) > 20) w.moved++; w.last = has; r ??= has; } else if (has === null && at) {
            const me = JSON.parse(await c.eval('window.omw.state.pose||"null"'));
            w.miss = me && d(me, at) < 1_500 ? w.miss + 1 : 0;
            if (w.miss === 3) this.find(`${rec}: ${c.name}, in the next cell and less than 1,500 units away, does not have him: a player there would not see him`);
          }
        }
      }
      if (r) { at = r; seenAt = Date.now(); if (!path.length || d(path.at(-1), r) > 40) path.push({ x: r.x, y: r.y, z: r.z }); }
      if (Date.now() - t0 > ms) throw new Error(`${rec} walked ${path.length} steps in ${ms / 1000} s and stands at ${JSON.stringify(at && [at.x, at.y, at.z].map(Math.round))}`);
      const poses = await Promise.all(who.map(async (c) => JSON.parse(await c.eval('window.omw.state.pose||"null"'))));
      if (Date.now() - told > 30_000) {
        told = Date.now();
        const spotOf = (p) => (p ? JSON.stringify([p.x, p.y, p.z].map(Math.round)) : 'null');
        this.log(`   ${rec} at ${spotOf(at)}, ${path.length} steps seen${r ? '' : ` (in nobody's cell for ${Math.round((Date.now() - seenAt) / 1000)} s)`}; the friends stand ${poses.map((m) => (at && m ? Math.round(d(m, at)) : '?')).join(' and ')} from him${beside.map((o) => `; ${o} ${probe[o]?.dead ? 'dead ' : ''}at ${spotOf(probe[o])}`).join('')}`);
        await this.stir();
      }
      // No way behind him was seen (he had walked before the page showed him): beside him then, or nobody ever follows.
      // The same when he was seen at his start and then 1,500 units on (s2066 on 65b8c54f): a point farther off than `far` holds them back for ever.
      // Judged where the friends will really stand: beside an edge the point is moved to either side of it, and 560 units from him the friend's own script
      // holds him for good (s2066 on 36aaf16f6, 24 December, 15:51).
      const back = at && ([...path].reverse().find((p) => d(p, at) >= gap && d(p, at) <= far && who.every((_, i) => d(beside2(p, i), at) <= far)) ?? at);
      const lost = at && Date.now() - seenAt > 6_000;
      for (const [i, c] of who.entries()) {
        const me = poses[i], to = lost ? at : back;
        if (to && me && (lost || d(me, at) > far)) { const p = beside2(to, i); await c.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(to.z + (p.wide ? 25 : 10))}`); }
      }
      if (lost) seenAt = Date.now();
    }
    const secs = (Date.now() - t0) / 1000;
    this.log(`   ${rec} took ${Math.round(secs)} s over this way`);
    for (const [i, w] of door.entries()) if (w.seen || w.miss) this.log(`   NEXT DOOR: ${who[i].name} had him ${w.seen} times from the next cell, ${w.moved} times at a new place${w.miss ? `, and lately not, ${w.miss} times` : ''}`);
    return { path, secs, at };
  }
  /** `c` through the load door beside `at`, into a cell whose name fits `re`. */
  async door(c, at, re, what) { await this.stand(c, at); await throughDoor(this.ctx, c, re, what); }
  /** The loose `rec` in this cell into `c`'s pack with the hand's activation (takeref:). */
  async take(c, rec, item = rec) {
    const n0 = await countOf(c, item);
    await c.eval("window.omw.state.takeRef = ''; 1");
    await c.cmd(`takeref:${rec}`);
    await c.waitFor('(window.omw.state.takeRef||"") !== ""', STEP, `${c.name} reaches for ${rec} (takeref:)`);
    const r = JSON.parse(await c.eval('window.omw.state.takeRef'));
    assert.ok(r.id && !r.none, `${c.name} finds no ${rec} to take in "${await this.cell(c)}": ${JSON.stringify(r)}`);
    return { ...r, n0, held: async () => assert.ok((await countUntil(this.ctx, c, item, (n) => n > n0, STEP)) > n0, `${c.name} took ${rec} and holds none`) };
  }
  /** `c`'s own clock to `hour` (rest: under restSky "personal"). */
  async restTo(c, hour) {
    const by = ((hour - (await hourOf(c))) % 24 + 24) % 24;
    if (by > 0.05) await c.cmd(`rest:${by.toFixed(2)}`);
    await c.waitFor(`Math.abs(Number(JSON.parse(window.omw.state.gameTime||"{}").gameHour)-${hour})<0.6`, STEP, `${c.name}'s clock reads ${hour}:00`);
  }
  /** One real sleep of `h` hours; resolves when the engine answered it. */
  async sleep(c, h) {
    await c.eval("window.omw.state.slept = ''; 1");
    await c.cmd(`sleep:${h}`);
    await c.waitFor('String(window.omw.state.slept||"") !== ""', 90_000, `${c.name}: the engine answers the ${h} h sleep`);
  }
  /** Answers every message box on `c`'s screen (button 0), waiting up to `ms` for the first; returns how many. */
  async boxes(c, ms = 6_000) {
    let n = 0;
    for (; n < 6 && (await waitBox(this.ctx, c, { ms: n ? 1_500 : ms })); n++) await pressBox(c, 0);
    return n;
  }
  /** Polls players.db until `pred(record)`; throws naming what it holds. */
  async storedIs(c, pred, what, ms = 40_000) {
    let d = null;
    for (const until = Date.now() + ms; ; await this.ctx.sleep(2_000)) {
      d = await docByGlobal(this.ctx, MARK, MARKS[this.key(c)]).catch(() => null);
      if (d && pred(d)) return d;
      if (Date.now() > until) throw new Error(`${c.name}'s record in players.db: ${what} (spells ${JSON.stringify(spellsOf(d).slice(-8))})`);
    }
  }
  spells(d) { return spellsOf(d); }
  /** Waits until `quest` reads `stage` or more on `c`'s engine; false after `ms`. */
  async at(c, quest, stage, ms = STEP) {
    return c.waitFor(`(function(){var j=JSON.parse(window.omw.state.journalEngine||"{}");for(var k in j)if(k.toLowerCase()===${JSON.stringify(low(quest))}&&Number(j[k])>=${stage})return true;return false;})()`, ms, 'stage').then(() => true, () => false);
  }
  note(c, quest, stage) { const l = this.last[this.key(c)]; l[low(quest)] = Math.max(l[low(quest)] ?? 0, stage); }
  /** Both to `quest` `stage` by the hook, unless they are there. */
  async hook(cs, quest, stage, why) {
    await Promise.all([cs].flat().map(async (c) => {
      if (Number((await stageNow(c, quest)) ?? -1) < stage) await stageByHook(this.ctx, c, quest, stage, why);
      this.note(c, quest, stage);
    }));
  }
  async pre(c, p, st) {
    if (p.quest) await this.hook(c, p.quest[0], p.quest[1], p.why ?? 'not played here');
    else if (p.item) { if ((p.credited ? await countUntil(this.ctx, c, p.item[0], (n) => n >= p.item[1], p.credited) : await countOf(c, p.item[0])) < p.item[1]) { seam(this.ctx, c, `${p.item[1]} x ${p.item[0]} by give: (${p.why ?? 'finding it is not played'})`); await give(this.ctx, c, p.item[0], p.item[1]); } }
    else if (p.gvar) { seam(this.ctx, c, `${p.gvar[0]} = ${p.gvar[1]} by gvar: (${p.why ?? 'not played here'})`); await c.cmd(`gvar:${p.gvar[0]}:${p.gvar[1]}`); await c.waitFor(hasExpr('globalVars', p.gvar[0], p.gvar[1]), STEP, `${c.name}: ${p.gvar[0]} reads ${p.gvar[1]}`); }
    else if (p.disp) { await this.sees(c, p.disp[0]); await ensureDisposition(this.ctx, c, p.disp[0], p.disp[1]); }
    else if (p.line) { seam(this.ctx, c, `${p.line[1]} on ${p.line[0]} (${p.why ?? 'not played here'})`); await runLine(this.ctx, c, p.line[0], p.line[1]); }
    else if (p.cmd) { seam(this.ctx, c, `${p.cmd} (${p.why ?? 'not played here'})`); await c.cmd(p.cmd); }
    else throw new Error(`unknown pre ${JSON.stringify(p)} of ${st.q} ${st.stage}`);
  }

  /** One beat by `c` (its own turn when `own`), to the stage and the items the data says. */
  async act(st, c, own) {
    for (const p of st.pre ?? []) await this.pre(c, p, st);
    const had = Object.fromEntries(await Promise.all([...(st.gets ?? []), ...(st.takes ?? [])].map(async (i) => [i, await countOf(c, i)])));
    if (st.run) await st.run(this, c, this.other(c), own);
    if (st.talk) {
      await this.sees(c, st.npc);
      await converse(this.ctx, c, st.npc, talkSteps(st.talk), { side: this.key(c) === 'a' ? 0 : Math.PI });
    }
    if (st.q && !(await this.at(c, st.q, st.stage, st.ms ?? STEP))) throw new Error(`${c.name}: the beat did not write ${st.q} ${st.stage} (engine journal ${await stageNow(c, st.q)})`);
    if (st.q) this.note(c, st.q, st.stage);
    for (const i of st.gets ?? []) if ((await countUntil(this.ctx, c, i, (n) => n > (st.run ? 0 : had[i]), 15_000)) <= (st.run ? 0 : had[i])) this.find(`${c.name} got no ${i} from ${st.q} ${st.stage}`);
    for (const i of st.takes ?? []) if ((await countUntil(this.ctx, c, i, (n) => n < had[i], 15_000)) >= had[i]) this.find(`${c.name} still holds ${i} after ${st.q} ${st.stage}`);
  }

  async step(st, label) {
    const w = this[st.by ?? 'a'], m = this.other(w), how = st.friend ?? 'credit';
    await this.stir();
    if (st.set) { for (const [q, n] of st.set) await this.hook(this.both, q, n, st.why ?? 'plain talk'); return; }
    // Nobody leaves the first room, which is a safe one, before their health is up: both came to Arkngthand as new characters and stood in Balmora again when it was (s2057 on 65b8c54f).
    if (st.cell && low(st.cell) !== low(this.spec.start)) await this.ready();
    if (st.cell) await this.followed();
    if (st.cell && st.alone) await this.move(w, st.cell, spot(st.at, 0), st.why);
    else if (st.cell) await this.bothTo(st.cell, st.at, w, st.why);
    for (const p of st.preBoth ?? []) await Promise.all(this.both.map((c) => this.pre(c, p, st)));
    const had = Object.fromEntries(await Promise.all((st.hands ?? []).map(async (i) => [i, await countOf(m, i)])));
    if (how === 'own' && Number((await stageNow(m, st.q)) ?? -1) >= st.stage) this.find(`${label}: ${m.name} already reads ${await stageNow(m, st.q)} before the beat`);
    await this.act(st, w, false);
    if (how === 'credit' && st.q) {
      if (await this.at(m, st.q, st.stage, 25_000)) this.note(m, st.q, st.stage);
      else {
        const why = ['gap', 'choice', 'dream', 'body', 'journey', 'pick', 'clock', 'unreal'].flatMap((x) => srvEvents(this.ctx, `quest.party_credit_${x}`)).filter((e) => low(e.questId) === low(st.q)).at(-1);
        this.find(`${label}: ${m.name}, beside ${w.name}, was not credited (reads ${await stageNow(m, st.q)}; the server: ${JSON.stringify(why ?? null)})`);
        await this.hook(m, st.q, st.stage, 'the credit did not come: FINDING above');
      }
      for (const i of st.hands ?? []) if ((await countUntil(this.ctx, m, i, (n) => n > had[i], 20_000)) <= had[i]) {
        this.find(`${label}: ${m.name} was credited without ${i}`);
        await give(this.ctx, m, i, 1);
      }
      if (st.mine && (await countOf(m, st.mine)) < 1) await (await this.take(m, st.mine)).held().catch((e) => this.find(`${label}: ${m.name} was credited and cannot take their own ${st.mine}: ${first(e)}`));
    } else if (how === 'own' || how === 'first') {
      if (how === 'own') { await this.ctx.sleep(2_000); if (Number((await stageNow(m, st.q)) ?? -1) >= st.stage) this.find(`${label}: ${w.name}'s beat gave ${m.name} the stage, which is each character's own`); }
      await this.act(st, m, true);
    }
    if (st.also) await st.also(this, w, m);
  }
}

const labelOf = (st) => (st.set ? `set ${st.set.map((x) => x.join(' ')).join(', ')}` : `${st.q ?? st.name} ${st.stage ?? ''} ${st.name ?? st.npc ?? ''} (${st.by ?? 'a'}${st.friend ? `, ${st.friend}` : ''})`);

/**
 * @param spec { tag, start, peer: a cell for the sim peer, needs?: master files, anchors: cell -> a static, tough: steps, or async (ctx, c) => its health,
 *   quests: string[], globals?: string[], steps: Step[] | (S) => Step[], opening?(S), items?: { a, b, both }, spells?: { both, neither },
 *   finale?(S), short?: true (the end is left out: steps, findings, over), stranger: { cell, at?, stands?: rec[], hidden?: rec[] }, what, pass }
 */
export async function playStory(ctx, spec) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (spec.skip?.(ctx)) return;
  if (!realTables()) { ctx.log('SKIP: no phase tables (party credit reads the stage lists of the scanner)'); return; }
  if (!ctx.startSimPeer(spec.peer)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx), S = new Story(ctx, spec, f), t0 = Date.now(), mins = () => ((Date.now() - t0) / 60_000).toFixed(1);
  const { a, b, boot } = await pair(ctx, spec.tag, spec.start);
  Object.assign(S, { a, b });
  const watch = { quests: spec.quests, globals: spec.globals ?? [] };
  const fresh = await snapshotOf(a, watch); // what a character without this story reads
  await partyUp(ctx, a, [[b, `${spec.tag}-b`]]);
  if (spec.tough) {
    S.tough = Promise.all(S.both.map(async (c) => { maxHp[c.name] = await (typeof spec.tough === 'function' ? spec.tough(ctx, c) : toughen(ctx, c, spec.tough)); }));
    S.tough.catch(() => {});
  }
  const errsOf = () => [...S.a.luaErrors(), ...S.b.luaErrors()];

  // --- the story, beat by beat.
  for (const [i, st] of spec.steps.entries()) {
    const label = labelOf(st), t1 = Date.now();
    ctx.log(`-- ${i + 1}/${spec.steps.length} [${mins()} min] ${label}`);
    try { await S.step(st, label); } catch (e) {
      S.find(`${label}: ${first(e)}`);
      await Promise.all(S.both.map((c) => c.eval('1'))); // a dead tab ends the run here, by its own name
      await Promise.all(S.both.map((c) => closeAll(c).catch(() => {})));
      if (st.q) await S.hook(S.both, st.q, st.stage, 'the beat failed: FINDING above, the story goes on').catch((x) => S.find(`${label}: ${first(x)}`));
      for (const [c, items] of [[S[st.by ?? 'a'], st.gets], [S.other(S[st.by ?? 'a']), st.friend ? st.gets : st.hands]]) for (const it of (items ?? []).filter((x) => !st.noGive?.includes(x))) if ((await countOf(c, it).catch(() => 1)) < 1) await give(ctx, c, it, 1).catch(() => {});
    }
    ctx.log(`   ${((Date.now() - t1) / 1000).toFixed(0)} s`);
  }
  await S.ready().catch(() => {});
  if (spec.short) { // only the first beats, played often: no stranger, no relog
    if (errsOf().length) S.find(`Lua errors: ${[...new Set(errsOf())].slice(0, 5).join(' | ')}`);
    f.check(`${spec.what}, SHORT`);
    ctx.log(`PASS, SHORT FORM ONLY: ${spec.steps.length} beats in ${mins()} min; the rest of the story was not played`);
    return;
  }
  if (spec.finale) try { await spec.finale(S); } catch (e) { S.find(`the end: ${first(e)}`); } // s2066's says it at once, without a promise
  await Promise.all(S.both.map((c) => closeAll(c).catch(() => {})));

  // --- the end, live: each friend at least where the beats left them, with the items.
  const live = {};
  for (const c of S.both) {
    const k = S.key(c);
    live[k] = (await snapshotOf(c, watch)).journal;
    for (const [q, n] of Object.entries(S.last[k])) if (Number(pick(live[k], q) ?? (await stageNow(c, q)) ?? -1) < n) S.find(`${c.name} ends with ${q} at ${pick(live[k], q)}, not ${n}`);
    for (const it of [...(spec.items?.both ?? []), ...(spec.items?.[k] ?? [])]) if ((await countOf(c, it)) < 1) S.find(`${c.name} ends the story without ${it}`);
  }
  await ctx.sleep(6_000); // the last diffs are on their way to the record
  const lua = errsOf();

  // --- a stranger comes to where the story ended: nothing of it is theirs.
  b.close();
  const c = await ctx.launchClient(`${spec.tag}-c`, '', { ...BOOT, startCell: spec.stranger.cell });
  await c.waitFor('window.omw.state.journalSynced === "true"', STEP, 'the stranger: journal synced');
  await c.cmd(`gvar:${MARK}:${STRANGER}`);
  for (const rec of spec.stranger.stands ?? []) if (!(await c.waitFor(standingExpr(rec), LONG, 'x').then(() => true, () => false))) S.find(`the stranger does not see ${rec} standing where the friends' story ended`);
  const probe = await mirror(c, 'actorProbe');
  for (const rec of spec.stranger.hidden ?? []) if (probe[rec] && probe[rec].dead !== true) S.find(`the stranger sees ${rec}, who only stands in the friends' story`);
  const sc = await snapshotOf(c, watch);
  for (const k of ['journal', 'globals']) for (const [n, v] of Object.entries(sc[k])) if (String(v ?? 0) !== String(fresh[k][n] ?? 0)) S.find(`the stranger's ${k === 'journal' ? 'journal' : 'story global'} ${n} reads ${v}: it leaked from the friends`);
  if (sc.weather !== fresh.weather) S.find(`the stranger's sky holds "${sc.weather}" of the friends' story`);
  await ctx.sleep(5_000);
  const dc = await docByGlobal(ctx, MARK, STRANGER).catch(() => null);
  if (!dc) S.find("the stranger's record was not found in players.db");
  else for (const q of spec.quests) if (storedStage(dc, q) !== undefined) S.find(`the stranger's record holds ${q} ${storedStage(dc, q)}`);
  lua.push(...c.luaErrors());
  c.close();

  // --- both come back: the engine and players.db hold what each had.
  await ctx.sleep(3_000);
  S.b = await joinFresh(ctx, `${spec.tag}-b`, boot);
  a.close();
  await ctx.sleep(3_000);
  S.a = await joinFresh(ctx, `${spec.tag}-a`, boot);
  for (const x of S.both) {
    const k = S.key(x), d = await stored(ctx, MARKS[k]), j = (await snapshotOf(x, watch)).journal;
    for (const q of spec.quests) {
      const v = live[k][q] ?? null;
      if ((j[q] ?? null) !== v) S.find(`${x.name} came back with ${q} at ${j[q]}, not ${v}`);
      if ((storedStage(d, q) ?? null) !== v) S.find(`${x.name}'s record in players.db holds ${q} at ${storedStage(d, q)}, not ${v}`);
    }
    for (const it of [...(spec.items?.both ?? []), ...(spec.items?.[k] ?? [])]) {
      if ((await countOf(x, it)) < 1) S.find(`${x.name} came back without ${it}`);
      if (!storedHas(d, it)) S.find(`${x.name}'s record holds no ${it}`);
    }
    for (const s of spec.spells?.both ?? []) if (!spellsOf(d).includes(s)) S.find(`${x.name}'s record holds no spell "${s}"`);
    for (const s of spec.spells?.neither ?? []) if (spellsOf(d).includes(s)) S.find(`${x.name}'s record still holds "${s}"`);
  }
  lua.push(...errsOf());
  if (lua.length) S.find(`Lua errors: ${[...new Set(lua)].slice(0, 5).join(' | ')}`);
  ctx.log(`   the story took ${mins()} min; ${acctName(ctx, `${spec.tag}-a`)} and ${acctName(ctx, `${spec.tag}-b`)}`);
  f.check(spec.what);
  ctx.log(`PASS: ${spec.pass}`);
}
