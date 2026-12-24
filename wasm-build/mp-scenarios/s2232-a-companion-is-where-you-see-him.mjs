// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2232: A COMPANION STANDS WHERE YOU SEE HIM, AFTER EVERY DOOR (finding 1062, OT3-2666; bm_smugglers alone on 65b8c54f, 24 December: twice in three
// attempts the simulator had Saenus Lusius beside the player and the page still drew him at the cavern's entry, 21 s long). One client.
// THE CASE: a companion carried through a door is set aside from the player's landing point and given the new room's phase. When the simulator
// does both in ONE frame ("carried followers step aside" and "re-homed to" within some 4 ms in its log), the body kept the old room's phase
// and nobody was sent his places any more, until a door where the two fell into different frames.
//   1. A hears Carius, hires Saenus and asks him (BM_Smugglers 10 to 40); the armory (70 by hook), seconds later Gandrung Caverns, he with A.
//      He fights a rat there at once, as in those attempts. 25 s later A goes on to Gualtierus Spurius, 7,400 units off, he with A.
//   2. To and fro between the armory and the quarters, 6 doors at least, 16 at most, until the case has come twice. In each room A goes to
//      a second spot, he with A: is he drawn there?
//   3. Twice a second: which body the page draws (id, enabled, puppet, its place, how far from A), whether the position messages name him, and
//      where the simulator has him: the newest pose sent, else its own log. Apart by more than 200 units for 4 s in a row = he stands frozen.
//   4. One DOOR line each: the gap between the two log lines, and frozen or not. The first time he is frozen A goes back to where he is drawn
//      (HEAL going back); the next doors show whether a door puts him right; frozen after the last door: a relog (HEAL a relog).
// FAIL: frozen after any door. PASS: never, and the case came at least once. NOT JUDGED: the case never came, or his place was never known.
// SEAMS (logged): PositionCell between the rooms and through the caverns, snapto: inside a room, BM_Morale 10 and BM_Smugglers 70 by hook, health.
// Script classes ON. RETAIL DATA with Bloodmoon + managed peer + TEST_HOOKS + phase tables. 6 to 9 minutes. Unrun at commit.
import assert from 'node:assert/strict';
import { converse, scriptMove } from './_contract.mjs';
import { closeWindows } from './_dayone.mjs';
import { toughen } from './_journey.mjs';
import { keepStanding } from './_mqk.mjs';
import { BOOT, SCRIPT_CLASSES_RULES, relog, srvEvents, waitClasses } from './_phase.mjs';
import { aiProbe } from './_companion.mjs';
import { SOL_ANCH, solSkip, tablesEnv } from './_solsplay.mjs';
import { seam, stageByHook } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';
import { tapKeyOf } from './_realfight.mjs';
import { SMUG_A, START } from './s1743-frostmoth-smugglers-two-partners-two-players.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 14 * 60_000;

export const N = 1062;
export const CLAIMS = { [N]: 'a companion is drawn where the simulator has him after every door, also when he is set aside and re-homed in one frame' };
export const HIM = 'saenus lusius', CAVE = 'solstheim, gandrung caverns', ARMORY = 'fort frostmoth, armory', QUARTERS = 'fort frostmoth, general quarters';
/** Two spots of each room, further apart than 256 units (player.lua SNAP_DIST: he is carried along) and nearer than 800 where it matters not. */
export const SPOTS = { [ARMORY]: [[-177, 519, -98], [40, -5, -77]], [QUARTERS]: [[-1391, 37, -103], [400, 23, -73]] };
export const DOORS = { min: 6, max: 16, cases: 2 }, ONE_FRAME = 4;
/** Apart: further than a drawn companion ever hangs back; for how long; after a change of place this long is nobody's fault. */
export const APART = 200, FOR_MS = 4_000, SETTLE_MS = 4_000, MOVED = 100;
/** By stage, from s1743's table (s1741plan replays its lines on the retail masters). */
export const at = (stage) => SMUG_A.find((s) => s.q === 'bm_smugglers' && s.stage === stage);
export const STEPS = [10, 20, 30, 40, 70].map(at), ENTRY = [at(80).at[0] + 60, ...at(80).at.slice(1)], SPURIUS = at(90).at;

/** Runs in the page: twice a second a row in w.__copy: t, cell, me, him (as drawn) or null, wire (the newest pose sent) with its age, batches. */
export function watchCopy(w, rec, keyOf) {
  clearInterval(w.__copyTimer);
  w.__copy = [];
  let key = null;
  w.__copyTimer = setInterval(() => {
    const s = w.omw.state, now = Date.now(), r = JSON.parse(s.actorProbe || '{}')[rec] || null, m = JSON.parse(s.pose || 'null');
    key = keyOf(r) || key;
    const last = (w.__omwActorTap || {}).last || {}, p = last[key], sent = {};
    for (const k in last) if (now - last[k].t < 1_000) sent[k] = [last[k].x, last[k].y].map(Math.round);
    w.__copy.push({ t: now, cell: String(s.cell || '').toLowerCase(), me: m && [m.x, m.y, m.z], key, batches: Number(s.actorBatchesIn || 0), off: !!JSON.parse(s.actorProbeOff || '{}')[rec], holds: s.isHolder === 'true', sent,
      him: r && { x: r.x, y: r.y, z: r.z, hz: r.hz, puppet: !!r.puppet, far: !!r.far, n: r.n, dead: !!r.dead, id: r.id, enabled: r.enabled }, wire: p ? { x: p.x, y: p.y, z: p.z, age: now - p.t } : null });
    if (w.__copy.length > 2_000) w.__copy.shift();
  }, 500);
  return 'ok';
}
/** His places by the simulator's own log: [{ t, x, y, z }]: where he was set aside, and about every 5 s while he follows. */
export function simPlaces(events) {
  const out = [];
  for (const e of events) {
    const m = /(?:Follow on peer: saenus lusius .*pos=|carried followers step aside: 1 to )\((-?\d+),(-?\d+),(-?\d+)\)/.exec(String(e.text ?? ''));
    if (m) out.push({ t: Date.parse(e.ts), x: +m[1], y: +m[2], z: +m[3] });
  }
  return out;
}
/** Every door he was carried through: { t, room, gap }: ms from "step aside" to "re-homed to" (null: no such line within a second before it). */
export function homings(events) {
  const out = [];
  let aside = null, room = null;
  for (const e of events) {
    const text = String(e.text ?? ''), t = Date.parse(e.ts);
    if (/carried followers step aside: 1 to /.test(text)) aside = t;
    const m = /variant c:23705:\d+ re-homed to (.+) as \w+/.exec(text);
    if (!m) continue;
    if (m[1] !== room) out.push({ t, room: m[1], gap: aside !== null && t - aside <= 1_000 ? t - aside : null });
    room = m[1];
  }
  return out;
}
export const oneFrame = (h) => !!h && h.gap !== null && h.gap <= ONE_FRAME;
/** Which bodies of the page's position messages stand where the simulator has him ("3:23705", or none): is he in them at all? */
export const sentThere = (r) => (r.sim ? Object.entries(r.sent ?? {}).filter(([, [x, y]]) => Math.hypot(x - r.sim.x, y - r.sim.y) < 60).map(([k]) => k) : []);
const flat = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/** Every row with the simulator's place beside it: `sim`, `from` ('sent': pose not older than 2 s; 'log': not older than 6 s, same room and
 *  not from before A's last jump, `jumps`), `apart`. */
export function beside(rows, log, jumps = []) {
  let since = 0, cell = null;
  return rows.map((r) => {
    if (r.cell !== cell) { cell = r.cell; since = r.t; }
    const jumped = jumps.findLast((t) => t <= r.t) ?? 0;
    const l = r.wire && r.wire.age <= 2_000 ? null : [...log].reverse().find((q) => q.t <= r.t && r.t - q.t <= 6_000 && q.t >= Math.max(since, jumped));
    const sim = r.wire && r.wire.age <= 2_000 ? r.wire : l ?? null;
    return { ...r, sim, from: sim ? (sim === l ? 'log' : 'sent') : null, apart: sim && r.him ? flat(sim, r.him) : null };
  });
}
/** One stretch (rows of `beside` from the moment A stood there): ['ok' | 'bad' | 'skip', why]. */
export function judge(rows, { moved = MOVED } = {}) {
  const t0 = rows[0]?.t ?? 0, seen = rows.filter((r) => r.t - t0 >= SETTLE_MS && r.sim);
  if (seen.length < 6) return ['skip', `the simulator's place of him is known in only ${seen.length} looks`];
  let bad = null, start = null;
  for (const r of seen) {
    if (r.him && r.apart <= APART) { start = null; continue; }
    start ??= r;
    if (r.t - start.t >= FOR_MS) bad = { start, end: r };
  }
  const p = (q) => (q ? `(${Math.round(q.x)},${Math.round(q.y)})` : 'not on the screen');
  if (bad) {
    const { start: s, end: e } = bad, sent = seen.filter((r) => r.t >= s.t && r.from === 'sent').length;
    return ['bad', `for ${((e.t - s.t) / 1000).toFixed(1)} s and more he is drawn at ${p(e.him)} and stands at ${p(e.sim)}: ${sent ? 'the page gets his places and does not draw them' : 'the page gets none of his places'}`
      + ` (puppet ${e.him?.puppet}, hz ${s.him?.hz} -> ${e.him?.hz}, his real height ${Math.round(e.sim.z)}, far ${e.him?.far}, batches ${s.batches} -> ${e.batches})`];
  }
  const all = rows.filter((r) => r.sim).map((r) => r.sim), way = Math.max(0, ...all.map((q) => flat(q, all[0])));
  if (way < moved) return ['skip', `he moved only ${Math.round(way)} units here`];
  return ['ok', `never more than ${Math.round(Math.max(...seen.map((r) => r.apart ?? 0)))} units apart in ${seen.length} looks, he moved ${Math.round(way)}`];
}
const rowText = (r, t0) => `  ${((r.t - t0) / 1000).toFixed(1).padStart(5)} s ${r.cell.split(', ').pop()} | A ${r.me ? r.me.map(Math.round).join(',') : '?'} | drawn ${r.him ? `${[r.him.x, r.him.y, r.him.z].map(Math.round).join(',')} puppet=${r.him.puppet} hz=${r.him.hz === undefined ? '-' : Math.round(r.him.hz)} far=${r.him.far} n=${r.him.n} id=${r.him.id} enabled=${r.him.enabled}, ${r.me ? Math.round(Math.hypot(r.him.x - r.me[0], r.him.y - r.me[1])) : '?'} from A` : `nowhere${r.off ? ' (switched off)' : ''}`}`
  + ` | ${r.sim ? `${r.from} ${[r.sim.x, r.sim.y, r.sim.z].map(Math.round).join(',')}` : 'the simulator says nothing'} | apart ${r.apart === null ? '-' : Math.round(r.apart)} | batches ${r.batches}${r.holds ? ' A HOLDS THE ROOM' : ''} | his key ${r.key} in the messages: ${r.key in (r.sent ?? {}) ? 'yes' : 'NO'}, at his place there: ${sentThere(r).join(' ') || 'nobody'}`;

const place = ([x, y, z], cell) => `Player->PositionCell ${x} ${y} ${z} 0 "${cell}"`;
const re = (cell) => new RegExp(`^${cell.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');

/** The finding's verdict from the doors played: [{ room, gap, r: 'ok' | 'bad' | 'skip', why }]. */
export function overall(doors) {
  const bad = doors.filter((d) => d.r === 'bad'), cases = doors.filter((d) => oneFrame(d) && d.r !== 'skip');
  if (bad.length) return ['bad', `frozen after ${bad.length} of ${doors.length} doors, ${bad.filter(oneFrame).length} of them in one frame: ${bad[0].room}: ${bad[0].why}`];
  if (!cases.length) return ['skip', `the case never came: in ${doors.length} doors never set aside and re-homed in one frame (gaps ${doors.map((d) => d.gap ?? '-').join(' ')} ms)`];
  return ['ok', `never frozen in ${doors.length} doors, ${cases.length} of them in one frame`];
}

export default async function run(ctx) {
  if (solSkip('-22,17')(ctx)) return;
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    let a = await ctx.launchClient('copy-a', '&tier=low', { ...BOOT, startCell: START }), room = START.toLowerCase();
    const doors = [], jumps = [];
    const lines = () => srvEvents(ctx, 'simpeer.output', 1e9);
    const watch = () => a.eval(`(${watchCopy})(window, ${JSON.stringify(HIM)}, ${tapKeyOf})`);
    const rowsSince = async (t) => beside(JSON.parse(await a.eval('JSON.stringify(window.__copy||[])')), simPlaces(lines()), jumps).filter((r) => r.t >= t);
    /** A is put at `to` in `cell` from where A stands. -> when the page showed A there. */
    const go = async (cell, to, what) => {
      seam(ctx, a, `PositionCell: ${what}`);
      await closeWindows(ctx, a);
      const sent = Date.now();
      jumps.push(sent);
      await scriptMove(ctx, a, SOL_ANCH[room], place(to, cell), re(cell), what);
      room = cell;
      const rows = JSON.parse(await a.eval('JSON.stringify(window.__copy||[])'));
      return rows.find((r) => r.t >= sent && r.cell === cell && r.me && Math.hypot(r.me[0] - to[0], r.me[1] - to[1]) < 400)?.t ?? Date.now();
    };
    const look = async (what, t0, opts) => {
      const rows = await rowsSince(t0), [r, why] = judge(rows, opts);
      ctx.log(`COPY ${what}: ${r}: ${why}`);
      rows.filter((_, i) => i % 2 === 0).forEach((q) => ctx.log(rowText(q, t0)));
      return [r, why];
    };
    const aiOf = async () => ctx.log(`  the drawn copy's AI: ${await aiProbe(a, HIM, 5_000).catch((e) => `no answer (${String(e.message).split('\n')[0]})`)}`);
    /** The door A came through at `t` (the page's time; the simulator's lines come within 3 s before or after), and how he stood after it. */
    const door = async (cell, t, r, why) => {
      const h = homings(lines()).findLast((q) => q.room === cell && Math.abs(q.t - t) < 5_000);
      const d = { room: cell, gap: h ? h.gap : null, r, why };
      doors.push(d);
      ctx.log(`DOOR ${doors.length} into ${cell.split(', ').pop()}: ${h ? `${h.gap === null ? 'no step aside before it' : `step aside -> re-homed ${h.gap} ms`}, ${oneFrame(h) ? 'ONE FRAME' : 'different frames'}` : 'no re-homing in the log'}; he is ${r === 'bad' ? 'FROZEN' : r === 'ok' ? 'where he should be' : `not judged (${why})`}`);
      return d;
    };
    let went = false;
    const heal = async (what, act) => {
      try {
        const t = await act();
        await ctx.sleep(8_000);
        const [r, why] = await look(`after ${what}`, t, { moved: 0 });
        ctx.log(`HEAL ${what}: ${r === 'ok' ? 'YES' : r === 'bad' ? 'NO' : 'NOT KNOWN'}: ${why}`);
      } catch (e) { ctx.log(`HEAL ${what}: NOT KNOWN: ${String(e?.message ?? e).split('\n')[0]}`); }
    };
    /** Only the first time: back to where he is drawn, in the same room. */
    const goBack = async () => {
      const him = (await rowsSince(0)).at(-1)?.him;
      if (went || !him) return;
      went = true;
      await heal('going back', () => go(room, [Math.round(him.x) + 60, Math.round(him.y), Math.round(him.z) + 8], 'back to where he is drawn'));
    };

    await v.need('A hires Saenus', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'the journal is there');
      await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(room)}`, 180_000, `A starts in ${START}`);
      await waitClasses(a);
      await toughen(ctx, a, 3);
      await stageByHook(ctx, a, 'bm_morale', 10, 'Carius\'s first errand; s1743 plays it');
      for (const s of STEPS.slice(0, 4)) {
        if (s.cell !== room) await go(s.cell, [s.at[0] + 80, s.at[1], s.at[2] + 8], `to ${s.npc}`);
        await converse(ctx, a, s.npc, s.talk.map(([k, info]) => (typeof k === 'number' ? { choice: k, expectInfo: info } : { topic: k, expectInfo: info })));
        ctx.log(`${s.npc}: ${s.stage}`);
      }
      await watch();
      await ctx.sleep(3_000);
    });

    // As the runner went: the armory, seconds later the caverns.
    const tArmory = await v.need('into the armory', () => go(ARMORY, SPOTS[ARMORY][0], 'to the armory'));
    await stageByHook(ctx, a, 'bm_smugglers', 70, 'Zeno\'s talk is s1743\'s');
    const t0 = await v.need('into the caverns', () => go(CAVE, ENTRY, 'to the caverns\' entry'));
    await door(ARMORY, tArmory, 'skip', 'A went on at once');
    ctx.log(`the caverns ${((t0 - tArmory) / 1000).toFixed(1)} s after the armory`);
    const alive = await keepStanding(ctx, a, 'the rats and Gualtierus Spurius');
    try {
      await ctx.sleep(21_000); // the runner stood here for some 25 s
      const bites = lines().filter((e) => Date.parse(e.ts) >= t0 && /hit on peer: (rat by saenus|saenus lusius by rat)/.test(String(e.text))).length;
      const [r1, why1] = await look('at the entry', t0);
      ctx.log(`the fight at the entry: ${bites} blows between him and the rat`);
      await aiOf();
      const t1 = await v.need('to Gualtierus Spurius', () => go(CAVE, [SPURIUS[0] + 60, SPURIUS[1], SPURIUS[2] + 8], 'through the caverns to Spurius'));
      await ctx.sleep(9_000);
      const calm = srvEvents(ctx, 'world.hostile_calmed', 1e9).find((e) => (e.recs ?? []).includes('gualtierus spurius') && Date.parse(e.ts) >= t1 - 5_000);
      ctx.log(`CALM of Gualtierus Spurius: ${calm ? `${Date.parse(calm.ts) - t1} ms after A stood there` : 'none in 12 s'}`);
      const [r2, why2] = await look('beside Spurius', t1, { moved: 0 });
      await aiOf();
      const d = await door(CAVE, t0, r1 === 'bad' || r2 === 'bad' ? 'bad' : r2, r2 === 'bad' || r1 !== 'bad' ? why2 : why1);
      if (d.r === 'bad') await goBack();
    } finally { await alive(); }

    const enough = () => doors.length >= DOORS.min + 2 && doors.filter(oneFrame).length >= DOORS.cases && (doors.at(-1).r === 'bad' || !doors.some((d) => d.r === 'bad'));
    await v.need('to and fro', async () => {
      for (let i = 0; i < DOORS.max && !enough(); i++) {
        const cell = i % 2 ? QUARTERS : ARMORY, [first, second] = SPOTS[cell];
        const t = await go(cell, first, `door ${doors.length + 1}, into ${cell.split(', ').pop()}`);
        const t2 = Date.now();
        jumps.push(t2);
        await a.cmd(`snapto:${second.join(',')}`);
        await ctx.sleep(9_500);
        const [r, why] = await look(`door ${doors.length + 1}, at the second spot`, t2, { moved: 0 });
        await door(cell, t, r, why);
        if (r === 'bad') await goBack();
      }
    });
    if (doors.at(-1).r === 'bad') await heal('a relog', async () => { a = await relog(ctx, a, 'copy-a'); room = (await a.eval('window.omw.state.cell||""')).toLowerCase(); await watch(); await ctx.sleep(1_000); return Date.now(); });

    ctx.log(`TOGETHER: ${doors.map((d) => `${d.gap ?? '-'}ms${oneFrame(d) ? '=' : ''}${{ bad: ' FROZEN', ok: ' ok', skip: ' ?' }[d.r]}`).join(' | ')} (= : one frame)`);
    const [r, why] = overall(doors);
    if (r === 'bad') v.fail(N, why); else if (r === 'ok') v.ok(N, why); else v.skip(N, why);
    const errs = a.luaErrors();
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  });
}
