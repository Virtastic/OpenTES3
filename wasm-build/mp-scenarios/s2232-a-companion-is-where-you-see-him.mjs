// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2232: A COMPANION STANDS WHERE YOU SEE HIM, ALSO AFTER TWO DOORS IN A FEW SECONDS (OT3-2666; bm_smugglers alone on 65b8c54f, 24 December:
// twice in three
// attempts the simulator had Saenus Lusius beside the player and the page still drew him at the cavern's entry, 21 s long). One client.
//   1. A hears Carius, hires Saenus and asks him (BM_Smugglers 10 to 40), goes into the armory (70 by hook) and seconds later to the caverns, he with A.
//   2. In the caverns he fights a rat at once, as in those attempts (if none comes, A walks 3 s and he after). 25 s later A goes on to Gualtierus
//      Spurius, 7,400 units off, he with A.
//   3. Twice a second the page notes where it draws him (and which body, its place from A, whether the position messages name him), beside where the simulator has him: the pose it was last sent, and, when none
//      comes, the simulator's own "Follow on peer" line of the log. Apart by more than 200 units for 4 s in a row = FAIL.
//   4. Only after a FAIL: what puts him right? A goes back to where he is drawn, then out by a door and in again, then a relog. Three HEAL lines.
// A FAIL says which of the two it is: "the page gets his places and does not draw them", or "the page gets none".
// NOT JUDGED: he never moved in the caverns, he was not hired, or the simulator's place is not known there.
// SEAMS (logged): PositionCell between the rooms and through the caverns, Zeno's disposition, BM_Morale 10 by hook, health. Script classes ON.
// RETAIL DATA with Bloodmoon + managed peer + TEST_HOOKS + phase tables. About 5 minutes, 7 with the healing. Unrun at commit.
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

export const N = 1444;
export const CLAIMS = { [N]: 'a companion is drawn where the simulator has him, after every door and every long way inside a room' };
export const HIM = 'saenus lusius', CAVE = 'solstheim, gandrung caverns', ARMORY = 'fort frostmoth, armory';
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
/** His places by the simulator's own log: [{ t, x, y, z }], one about every 5 s while he follows. */
export function followLines(events) {
  const out = [];
  for (const e of events) {
    const m = /Follow on peer: saenus lusius .*pos=\((-?\d+),(-?\d+),(-?\d+)\)/.exec(String(e.text ?? ''));
    if (m) out.push({ t: Date.parse(e.ts), x: +m[1], y: +m[2], z: +m[3] });
  }
  return out;
}
/** Which bodies of the page's position messages stand where the simulator has him ("3:23705", or none): is he in them at all? */
export const sentThere = (r) => (r.sim ? Object.entries(r.sent ?? {}).filter(([, [x, y]]) => Math.hypot(x - r.sim.x, y - r.sim.y) < 60).map(([k]) => k) : []);
const flat = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
/** Every row with the simulator's place beside it: `sim`, `from` ('sent': pose not older than 2 s; 'log': not older than 6 s, same room), `apart`. */
export function beside(rows, log) {
  let since = 0, cell = null;
  return rows.map((r) => {
    if (r.cell !== cell) { cell = r.cell; since = r.t; }
    const l = r.wire && r.wire.age <= 2_000 ? null : [...log].reverse().find((q) => q.t <= r.t && r.t - q.t <= 6_000 && q.t >= since);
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

export default async function run(ctx) {
  if (solSkip('-22,17')(ctx)) return;
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    let a = await ctx.launchClient('copy-a', '&tier=low', { ...BOOT, startCell: START }), alive = null, room = START.toLowerCase();
    const watch = () => a.eval(`(${watchCopy})(window, ${JSON.stringify(HIM)}, ${tapKeyOf})`);
    const rowsSince = async (t) => beside(JSON.parse(await a.eval('JSON.stringify(window.__copy||[])')), followLines(srvEvents(ctx, 'simpeer.output', 1e9))).filter((r) => r.t >= t);
    /** A is put at `to` in `cell` from where A stands; every second row since then goes into the log. -> when A stood there. */
    const go = async (cell, to, what) => {
      seam(ctx, a, `PositionCell: ${what}`);
      await closeWindows(ctx, a);
      const sent = Date.now();
      await scriptMove(ctx, a, SOL_ANCH[room], place(to, cell), re(cell), what);
      room = cell;
      const rows = JSON.parse(await a.eval('JSON.stringify(window.__copy||[])'));
      return rows.find((r) => r.t >= sent && r.cell === cell && r.me && Math.hypot(r.me[0] - to[0], r.me[1] - to[1]) < 400)?.t ?? Date.now();
    };
    const verdict = async (what, t0, opts) => {
      const rows = await rowsSince(t0), [r, why] = judge(rows, opts);
      ctx.log(`COPY ${what}: ${r}: ${why}`);
      ctx.log(`  the drawn copy's AI: ${await aiProbe(a, HIM, 5_000).catch((e) => `no answer (${String(e.message).split('\n')[0]})`)}`);
      rows.filter((_, i) => i % 2 === 0).forEach((q) => ctx.log(rowText(q, t0)));
      return [r, why];
    };

    await v.need('A hires Saenus', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'the journal is there');
      await a.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(room)}`, 180_000, `A starts in ${START}`);
      await waitClasses(a);
      await toughen(ctx, a, 6);
      await stageByHook(ctx, a, 'bm_morale', 10, 'Carius\'s first errand; s1743 plays it');
      for (const s of STEPS.slice(0, 4)) {
        if (s.cell !== room) await go(s.cell, [s.at[0] + 80, s.at[1], s.at[2] + 8], `to ${s.npc}`);
        await converse(ctx, a, s.npc, s.talk.map(([k, info]) => (typeof k === 'number' ? { choice: k, expectInfo: info } : { topic: k, expectInfo: info })));
        ctx.log(`${s.npc}: ${s.stage}`);
      }
      await watch();
      await ctx.sleep(3_000);
    });

    const said = [];
    const zeno = STEPS[4];
    let t0 = await v.need('into the armory', () => go(ARMORY, [zeno.at[0] + 60, zeno.at[1], zeno.at[2] + 8], 'to Zeno'));
    // No longer than the runner stood there: the two doors have to be seconds apart. His 70 is a hook for that.
    await stageByHook(ctx, a, 'bm_smugglers', 70, 'Zeno\'s talk is s1743\'s');
    const tArmory = t0;

    t0 = await v.need('into the caverns', () => go(CAVE, ENTRY, 'to the caverns\' entry'));
    ctx.log(`the caverns ${((t0 - tArmory) / 1000).toFixed(1)} s after the armory`);
    alive = await keepStanding(ctx, a, 'the rats and Gualtierus Spurius');
    try {
      await ctx.sleep(12_000);
      const bites = srvEvents(ctx, 'simpeer.output', 1e9).filter((e) => Date.parse(e.ts) >= t0 && /hit on peer: (rat by saenus|saenus lusius by rat)/.test(String(e.text))).length;
      const places = (await rowsSince(t0)).filter((q) => q.sim).map((q) => q.sim), way = Math.max(0, ...places.map((q) => Math.hypot(q.x - places[0].x, q.y - places[0].y)));
      ctx.log(`the fight at the entry: ${bites} blows between him and the rat, he moved ${Math.round(way)} units`);
      if (way < MOVED) { // no fight brought him away: A walks, he comes after
        await a.cmd(`face:3972,4509,${ENTRY[2]}`);
        await ctx.sleep(500);
        await a.cmd('walk:0,1,3000');
      }
      await ctx.sleep(9_000); // the runner stood here for some 25 s
      said.push(['in the caverns', ...await verdict('in the caverns', t0)]);

      const t1 = await v.need('to Gualtierus Spurius', () => go(CAVE, [SPURIUS[0] + 60, SPURIUS[1], SPURIUS[2] + 8], 'through the caverns to Spurius'));
      await ctx.sleep(15_000);
      const calm = srvEvents(ctx, 'world.hostile_calmed', 1e9).find((e) => (e.recs ?? []).includes('gualtierus spurius') && Date.parse(e.ts) >= t1 - 1_000);
      ctx.log(`CALM of Gualtierus Spurius: ${calm ? `${Date.parse(calm.ts) - t1} ms after A stood there` : 'none in 15 s'}`);
      // He is carried along at once or not at all: his way there needs no second look, only that the simulator knows him there.
      said.push(['beside Spurius', ...await verdict('beside Spurius', t1, { moved: 0 })]);
    } finally { await alive(); }

    for (const [where, r, why] of said) {
      if (r === 'bad') v.fail(N, `${where}: ${why}`); else if (r === 'ok') v.ok(N, `${where}: ${why}`); else v.skip(N, `${where}: ${why}`);
    }
    if (said.some(([, r]) => r === 'bad')) {
      /** Is he drawn where he stands, 8 s after `what`? */
      const heal = async (what, act) => {
        try {
          const t = await act();
          await ctx.sleep(9_000);
          const [r, why] = await verdict(`after ${what}`, t, { moved: 0 });
          ctx.log(`HEAL ${what}: ${r === 'ok' ? 'YES' : r === 'bad' ? 'NO' : 'NOT KNOWN'}: ${why}`);
          return r === 'ok';
        } catch (e) { ctx.log(`HEAL ${what}: NOT KNOWN: ${String(e?.message ?? e).split('\n')[0]}`); return false; }
      };
      const drawn = (await rowsSince(0)).at(-1)?.him;
      const ok = (drawn && await heal('going back to where he is drawn', () => go(CAVE, [Math.round(drawn.x) + 60, Math.round(drawn.y), Math.round(drawn.z) + 8], 'back to the drawn Saenus')))
        || await heal('a door out and in', async () => { await go(ARMORY, [zeno.at[0] + 60, zeno.at[1], zeno.at[2] + 8], 'out to the armory'); await ctx.sleep(5_000); return go(CAVE, ENTRY, 'and in again'); });
      if (!ok) await heal('a relog', async () => { a = await relog(ctx, a, 'copy-a'); await watch(); await ctx.sleep(1_000); return Date.now(); });
    } else if (!said.every(([, r]) => r === 'ok')) throw new Error('one of the two places was not judged');
    const errs = a.luaErrors();
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  });
}
