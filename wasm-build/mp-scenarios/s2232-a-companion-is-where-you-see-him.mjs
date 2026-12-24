// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2232: A COMPANION STANDS WHERE YOU SEE HIM, AFTER EVERY DOOR (finding 1062, OT3-3441; bm_smugglers alone on 65b8c54f, 24 December: twice in three
// attempts the simulator had Saenus Lusius beside the player and the page still drew him at the cavern's entry, 21 s long). One client.
// THE CASE: a companion carried through a door is set aside from the player's landing point and given the new room's phase. When the simulator
// does both in ONE frame ("carried followers step aside" and "re-homed to" within some 4 ms in its log), the body kept the old room's phase
// and nobody was sent his places any more, until a door where the two fell into different frames. Played without the mend on 65b8c54f: twice in
// 8 doors, both frozen, both into rooms already loaded; before that sixteen such doors in a row with a gap of 47 to 52 ms. So it is chance.
//   1. A hears Carius, hires Saenus and asks him (BM_Smugglers 10 to 40, nothing else of the quest).
//   2. The armory, then large rooms this server has not loaded yet, and after every second one back into a room it has, he with A, some 3 s in
//      each. Then A goes to a second spot of the room, he with A: is he drawn there? It ends early when the case has come three times (after
//      8 doors at least). S2232_ROOMS=old: only to and fro between armory and quarters; =new: only rooms not loaded yet.
//   3. Twice a second: which body the page draws (id, enabled, puppet, its place, how far from A), whether the position messages name him, and
//      where the simulator has him: the newest pose sent, else its own log. Apart by more than 200 units for 3 s in a row = he stands frozen.
//   4. One DOOR line each: the gap between the two log lines, and frozen or not. The first time he is frozen A goes back to where he is drawn
//      and then once more to another spot (HEAL going back); the next doors show whether a door puts him right; frozen after the last door: a
//      relog and another spot (HEAL a relog). NOT SHOWN: the simulator did not move him, so a copy that stands still says nothing.
// FAIL: frozen after any door. PASS: never, and the case came at least once. NOT JUDGED: the case never came, or his place was never known.
// SEAMS (logged): PositionCell between the rooms, snapto: inside a room, health.
// Script classes ON. RETAIL DATA with Bloodmoon + managed peer + TEST_HOOKS + phase tables. 5 to 8 minutes.
import assert from 'node:assert/strict';
import { converse, scriptMove } from './_contract.mjs';
import { closeWindows } from './_dayone.mjs';
import { BOOT, SCRIPT_CLASSES_RULES, relog, srvEvents, waitClasses } from './_phase.mjs';
import { aiProbe } from './_companion.mjs';
import { SOL_ANCH, solSkip, tablesEnv } from './_solsplay.mjs';
import { seam } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';
import { tapKeyOf } from './_realfight.mjs';
import { poseOf } from './_journey.mjs';
import { SMUG_A, START } from './s1743-frostmoth-smugglers-two-partners-two-players.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 14 * 60_000;

export const N = 1062;
export const CLAIMS = { [N]: 'a companion is drawn where the simulator has him after every door, also when he is set aside and re-homed in one frame' };
export const HIM = 'saenus lusius';
/** [room, somebody or something placed there once (PositionCell runs on them), where a door leads in, where another does]: large, nobody
 *  hostile, the two spots 350 to 780 units apart: further than player.lua's SNAP_DIST, near enough that a companion is carried along. */
export const ROOMS = [
  ['Fort Frostmoth, Armory', 'furn_uni_spearholder_01', [-177, 519, -98], [40, -5, -77]],
  ['Vivec, Library of Vivec', 'balver sarethan', [512, 34, -34], [5, 24, -32]],
  ['Vivec, Telvanni Tower', 'salora salobar', [3845, 5498, 11927], [4356, 5503, 11926]],
  ['Caldera, Shenk\'s Shovel', 'iratian albarnian', [239, 520, 214], [-36, -14, 210]],
  ['Vivec, Saren Manor', 'arns saren', [68, 65, -170], [268, -316, -165]],
  ['Vivec, The Lizard\'s Head', 'arvyn llerayn', [-768, 32, -32], [0, 0, -32]],
  ['Balmora, Guild of Mages', 'masalinie merian', [-253, 8, 97], [-528, -241, 109]],
  ['Buckmoth Legion Fort, Interior', 'segunivus mantedius', [-3, -119, -34], [0, 640, -48]],
  ['Vivec, St. Olms Waistworks', 'bervyn lleryn', [-992, -1024, -32], [-768, -736, -32]],
  ['Ald Velothi, Outpost', 'trivura arenim', [771, -539, -10], [827, -93, -16]],
  ['Vivec, Redoran Waistworks', 'ulveni daram', [1472, -256, 224], [1789, -510, 225]],
  ['Vivec, Telvanni Waistworks', 'favani faryon', [-770, -519, -36], [-752, -1019, -40]],
  ['Vivec, Hall of Justice Secret Library', 'brerayne raloran', [-2, 508, -32], [8, -255, -28]],
  ['Caldera, Governor\'s Hall', 'foves arenim', [524, -680, -36], [4, -104, -68]],
  ['Vivec, Hlaalu Waistworks', 'elo arethan', [-1794, -252, -39], [-1037, -263, -31]],
  ['Vivec, St. Delyn Waistworks', 'deras girando', [-1228, -517, 245], [-686, -501, 237]],
  ['Balmora, Hlaalu Council Manor', 'danar dalomo', [-232, -10, 97], [-238, 489, 88]],
  ['Pelagiad, Fort Pelagiad', 'imperial guard captain', [2185, 387, 212], [2183, -387, 211]],
  ['Vivec, Ordinator Barracks', 'nervana verelas', [258, 1017, -35], [-268, 1007, -39]],
];
const QUARTERS = ['Fort Frostmoth, General Quarters', 'furn_com_rm_table_03', [-1391, 37, -103], [400, 23, -73]];
/** The doors in order: [room, new to the server?]. */
export function route(kind) {
  if (kind === 'old') return Array.from({ length: 18 }, (_, i) => [i % 2 ? QUARTERS : ROOMS[0], i === 0]);
  if (kind === 'new') return ROOMS.map((r) => [r, true]);
  const out = [[ROOMS[0], true]];
  for (let i = 1; i < ROOMS.length; i++) {
    out.push([ROOMS[i], true]);
    if (i % 2 === 0) out.push([ROOMS[i - 2], false]);
  }
  return out;
}
export const DOORS = { min: 8, cases: 3 }, ONE_FRAME = 4;
/** Apart: further than a drawn companion ever hangs back; for how long; after a change of place this long is nobody's fault. */
export const APART = 200, FOR_MS = 3_000, SETTLE_MS = 1_500;
/** By stage, from s1743's table (s1741plan replays its lines on the retail masters). */
export const STEPS = [10, 20, 30, 40].map((stage) => SMUG_A.find((s) => s.q === 'bm_smugglers' && s.stage === stage));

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
export function judge(rows) {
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
  return ['ok', `never more than ${Math.round(Math.max(...seen.map((r) => r.apart ?? 0)))} units apart in ${seen.length} looks`];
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
    let a = await ctx.launchClient('copy-a', '&tier=low', { ...BOOT, startCell: START }), room = START.toLowerCase(), via = SOL_ANCH[room];
    const doors = [], jumps = [];
    const lines = () => srvEvents(ctx, 'simpeer.output', 1e9);
    const watch = () => a.eval(`(${watchCopy})(window, ${JSON.stringify(HIM)}, ${tapKeyOf})`);
    const rowsSince = async (t) => beside(JSON.parse(await a.eval('JSON.stringify(window.__copy||[])')), simPlaces(lines()), jumps).filter((r) => r.t >= t);
    /** A is put at `to` in `cell` from where A stands, and stays 3 s (scriptMove). */
    const go = async (cell, to, anchor, what) => {
      seam(ctx, a, `PositionCell: ${what}`);
      await closeWindows(ctx, a);
      jumps.push(Date.now());
      await scriptMove(ctx, a, via, place(to, cell), re(cell), what);
      room = cell.toLowerCase();
      via = anchor;
    };
    const look = async (what, t0) => {
      const rows = await rowsSince(t0), [r, why] = judge(rows);
      ctx.log(`COPY ${what}: ${r}: ${why}`);
      rows.filter((q, i) => r === 'bad' || i % 4 === 0).forEach((q) => ctx.log(rowText(q, t0)));
      return [r, why];
    };
    let went = false;
    const heal = async (what, spot, act) => {
      try {
        const t = await act();
        await ctx.sleep(2_500);
        const before = (await rowsSince(t)).filter((q) => q.sim).at(-1)?.sim, t2 = await jump(spot);
        await ctx.sleep(6_500);
        const [r, why] = await look(`after ${what}`, t2), after = (await rowsSince(t2)).filter((q) => q.sim).at(-1)?.sim;
        const moved = before && after ? Math.hypot(after.x - before.x, after.y - before.y) : 0;
        ctx.log(`HEAL ${what}: ${r === 'bad' ? 'NO' : r === 'ok' && moved > APART ? 'YES' : 'NOT SHOWN'}: ${why}; the simulator moved him ${Math.round(moved)} units`);
      } catch (e) { ctx.log(`HEAL ${what}: NOT KNOWN: ${String(e?.message ?? e).split('\n')[0]}`); }
    };
    /** The one of the two spots that is further from `p`. */
    const apartFrom = (p, one, two) => (Math.hypot(p.x - one[0], p.y - one[1]) > Math.hypot(p.x - two[0], p.y - two[1]) ? one : two);
    let lastRoom = null;
    const jump = async (to) => { const t = Date.now(); jumps.push(t); await a.cmd(`snapto:${to.map(Math.round).join(',')}`); return t; };

    await v.need('A hires Saenus', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'the journal is there');
      await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(room)}`, 180_000, `A starts in ${START}`);
      await waitClasses(a);
      for (const s of STEPS) {
        if (s.cell !== room) await go(s.cell, [s.at[0] + 80, s.at[1], s.at[2] + 8], SOL_ANCH[s.cell], `to ${s.npc}`);
        await converse(ctx, a, s.npc, s.talk.map(([k, info]) => (typeof k === 'number' ? { choice: k, expectInfo: info } : { topic: k, expectInfo: info })));
        ctx.log(`${s.npc}: ${s.stage}`);
      }
      await watch();
      await ctx.sleep(3_000);
    });
    await v.need('from room to room', async () => {
      const kind = process.env.S2232_ROOMS ?? 'mixed';
      ctx.log(`rooms: ${kind}`);
      for (const [[cell, who, first, second], fresh] of route(kind)) {
        if (doors.length >= DOORS.min && doors.filter((d) => oneFrame(d) && d.r !== 'skip').length >= DOORS.cases) break;
        const n = doors.length + 1, sent = Date.now();
        lastRoom = [first, second];
        await go(cell, first, who, `door ${n}, into ${cell}`);
        const t2 = await jump(second);
        await ctx.sleep(6_500);
        const [r, why] = await look(`door ${n}, at the second spot of ${cell}`, t2);
        const h = homings(lines()).findLast((q) => q.room === room && q.t >= sent);
        doors.push({ fresh, room: cell, gap: h ? h.gap : null, r, why });
        ctx.log(`DOOR ${n} into ${cell} (${fresh ? 'new' : 'loaded before'}): ${h ? `${h.gap === null ? 'no step aside before it' : `step aside -> re-homed ${h.gap} ms`}, ${oneFrame(h) ? 'ONE FRAME' : 'different frames'}` : 'no re-homing in the log'}; he is ${r === 'bad' ? 'FROZEN' : r === 'ok' ? 'where he should be' : `not judged (${why})`}`);
        const him = r === 'bad' && !went ? (await rowsSince(0)).at(-1)?.him : null;
        ctx.log(`  the drawn copy's AI: ${await aiProbe(a, HIM, 5_000).catch((e) => `no answer (${String(e.message).split('\n')[0]})`)}`);
        if (him) { went = true; await heal('going back', apartFrom(him, first, second), () => jump([him.x + 60, him.y, him.z + 8])); }
      }
    });
    if (doors.at(-1).r === 'bad') await heal('a relog', apartFrom(await poseOf(a), ...lastRoom), async () => { a = await relog(ctx, a, 'copy-a'); await watch(); await ctx.sleep(1_000); return Date.now(); });

    ctx.log(`TOGETHER: ${doors.map((d) => `${d.gap ?? '-'}ms${oneFrame(d) ? '=' : ''}${{ bad: ' FROZEN', ok: ' ok', skip: ' ?' }[d.r]}`).join(' | ')} (= : one frame)`);
    const [r, why] = overall(doors);
    if (r === 'bad') v.fail(N, why); else if (r === 'ok') v.ok(N, why); else v.skip(N, why);
    const errs = a.luaErrors();
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  });
}
