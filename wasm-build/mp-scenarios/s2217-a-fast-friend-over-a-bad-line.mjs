// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2217: A FAST FRIEND OVER A BAD LINE (OT3-1063 finding 1915; OT3-3055). A lost packet holds every pose behind it, and
// then all of them come at once. A friend at 450 u/s or more was then over 256 u ahead of their copy, and the copy was
// teleported after them at nearly every such hole. Now it runs on.
//   A, Speed 90 and Athletics 100 (about 520 u/s), runs 4 s legs past B on s2020's level, empty ground: 4 of them while
//   B's line is good (the control), 8 while it is bad.
// THE LINE is made bad in B's PAGE ALONE (shapeLine below: the game's own socket hands its messages on later, in their
// order): LAG_MS behind, and a hole of HOLE_MS every EVERY_MS, at fixed times, so that two builds get the same line. What
// A sends and B sends is not held. A's page, the server and the peer have a good line all the time. B's page is told before it
// loads to keep its game socket for this (CATCH): the page itself keeps it only since 95aedf071, so 60271e3a could not be played.
// JUDGED on B: the teleports of A's copy (the engine's own "[mp] puppet snap #id (why)" lines). Lua model with the same line
// and legs, at 25 and 60 fps: 24 in 16 legs on 60271e3a, 0 with the fix. So 8 legs: about 12 without it; more than MAX is a FAIL.
// NOT JUDGED, and red: A was not that fast, B's line did not have its holes (or the socket was replaced), or the copy was
// teleported on the good line too: then it is not the line.
// LOGGED for each line, to compare builds: teleports a minute, how far the copy is behind (B's drift lines, p50 and p95),
// its steps back, what the line held back and for how long, B's frames a second.
// THEN FINDING 1924, about a minute, whatever 1915 said: B spends magicka four times (setmp: does to the bar what a cast does) with the
// line still bad, and the bar must not go up again: a report from before the spend put it back, and it paid for another spell.
// Not covered: a hole of 1 s and more still ends in a teleport; finding 1917 (NPCs) is counted in s2166.
// Two clients, managed peer, retail data, TEST_HOOKS. About 8 to 10 minutes. Unrun at commit time.
import { setStat } from './_contract.mjs';
import { snapTo } from './_dayone.mjs';
import { CATCH, judgeMagicka, spendMagicka } from './_heldline.mjs';
import { poseOf } from './_journey.mjs';
import { BOOT, RETAIL } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';
import { FROM, TO, WATCH } from './s2020-friends-copy-keeps-up.mjs';

export { CATCH };
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const LAG_MS = 250, HOLE_MS = 800, EVERY_MS = 2_600;
export const RUN_MS = 4_000, GOOD_LEGS = 4, BAD_LEGS = 8;
export const FAST_U = 1_700; // of A in one leg: 425 u/s with the start and the stop in it
export const MAX = 2;        // teleports on the bad line
const DROP_Z = 400, REST_MS = 3_500, SPEED = 90;

/** Runs in B's page. `w`: its window. From now on the game's socket hands each message on `lag` ms late, and those that come
 *  in a hole when it is over; never out of order. Answers 'ok', or why not. w.__s2217 counts; `.on = false` ends it. */
export function shapeLine(w, lag, hole, every) {
  const sock = () => w.__s2217Sock || w.__omwSock, s = sock(), clock = () => w.performance.now();
  if (!s) return 'the page kept no socket (neither __s2217Sock nor __omwSock)';
  if (typeof s.onmessage !== 'function') return `the socket the page kept has no onmessage handler (it is ${typeof s.onmessage}, readyState ${s.readyState}, ${s.url})`;
  if (w.__s2217) return 'shaped already';
  const real = s.onmessage, q = [], L = w.__s2217 = { on: true, same: () => sock() === s && s.readyState === 1, frames: 0, held: 0, holes: 0, worst: 0, waiting: () => q.length };
  const t0 = clock();
  let last = 0, timer = 0, lastHole = -1;
  const drain = () => {
    timer = 0;
    while (q.length && q[0].due <= clock()) real.call(s, q.shift().e);
    if (q.length) timer = w.setTimeout(drain, Math.max(0, q[0].due - clock()));
  };
  s.onmessage = (e) => {
    const now = clock();
    if (!L.on && !q.length) return real.call(s, e);
    let due = now;
    if (L.on) {
      const n = Math.floor((now - t0) / every), into = (now - t0) % every;
      L.frames++;
      due = now + lag;
      if (into < hole) { due = now - into + hole + lag; L.held++; if (n !== lastHole) { L.holes++; lastHole = n; } }
    }
    last = due = Math.max(due, last);
    L.worst = Math.max(L.worst, due - now);
    q.push({ due, e });
    if (!timer) timer = w.setTimeout(drain, Math.max(0, q[0].due - now));
  };
  return 'ok';
}

/** The teleports of player `id`'s copy in a page's log. The engine writes the number as 1.0 ("puppet snap #1.0 (distance)"): asked for as
 *  "#1 (", none was ever found, and the run on 60271e3a passed. `any`: the first placement too, which every page writes. */
export const snapRe = (id, any = false) => new RegExp(`puppet snap #${id}(?:\\.0)? \\((${any ? 'attach|' : ''}distance|wedged|stuck)\\)`);

/** What a stretch's drift lines say: { p50, p95 } (their middle and their worst), { back, units, walk, jumps } added up. */
export function behind(lines) {
  const n = (l, re) => { const m = re.exec(l); return m ? Number(m[1]) : null; };
  const seen = lines.filter((l) => n(l, /\bn=(\d+)/) > 0);
  const mid = seen.map((l) => n(l, /\bp50=(\d+)/)).sort((a, b) => a - b);
  const out = { lines: seen.length, p50: mid[Math.floor(mid.length / 2)] ?? -1, p95: Math.max(-1, ...seen.map((l) => n(l, /\bp95=(\d+)/))), back: 0, units: 0, walk: 0, jumps: 0 };
  for (const l of lines) {
    const m = /(?:^| )back=(\d+):(\d+):(\d+):(\d+)/.exec(l);
    if (m) { out.back += +m[1]; out.units += +m[2]; out.walk += +m[3]; out.jumps += +m[4]; }
  }
  return out;
}

/** good, bad: { snaps, jumps, legs: [u, ...] } (jumps: moves of the copy no legs make, as B's page counted them by itself), placed: B's log
 *  has the copy's first placement, so its teleports can be read; line: { holes, held, same } of the bad stretch. ['ok' | 'bad' | 'skip', why]. */
export function judge(good, bad, line, placed) {
  const said = `${bad.snaps} teleports in ${bad.legs.length} legs over the bad line (at most ${MAX}; a build without the fix about 12), ${good.snaps} in ${good.legs.length} over the good one; the page itself saw ${bad.jumps} and ${good.jumps} jumps`;
  const slowest = Math.min(...good.legs, ...bad.legs);
  if (bad.legs.length < BAD_LEGS || good.legs.length < GOOD_LEGS) return ['skip', `too few legs: ${said}`];
  if (slowest < FAST_U) return ['skip', `A ran only ${slowest} u in ${RUN_MS / 1000} s, under ${FAST_U}: ${said}`];
  if (!line.same) return ['skip', `B's socket was replaced or closed, so its line was good again: ${said}`];
  if (line.holes < BAD_LEGS || line.held < line.holes) return ['skip', `the line had only ${line.holes} holes, ${line.held} messages held: ${said}`];
  if (good.snaps > 1) return ['skip', `teleported on the good line too, so it is not the line: ${said}`];
  if (bad.snaps > MAX) return ['bad', said];
  if (!placed) return ['skip', `B's log has not even the copy's first placement, so no teleport could be counted: ${said}`];
  if (bad.jumps > bad.snaps + MAX) return ['skip', `the copy jumped more often than it was teleported: ${said}`];
  return ['ok', said];
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, { 1915: 'over a bad line the copy of a fast friend runs on and is not teleported', 1924: 'over a bad line spent magicka does not come back on the bar' });
  await v.play(async () => {
    const [a, b] = await v.need('two clients on the ground', async () => {
      const both = await Promise.all([ctx.launchClient('fast-a', '', BOOT), ctx.launchClient('line-b', '', { ...BOOT, newDocScript: CATCH })]);
      for (const c of both) {
        await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${c.name}: settled`);
        await c.dismissTour(10_000).catch((e) => ctx.log(`${c.name}: ${e.message}`));
      }
      await snapTo(ctx, both[1], { ...WATCH, z: DROP_Z }, { within: 200, what: 'the watcher\'s place' });
      await snapTo(ctx, both[0], { ...FROM, z: DROP_Z }, { within: 200, what: 'the start of the run' });
      return both;
    });
    const id = String(await a.eval('window.omw.state.playerId'));

    // What 1915 needs may fail; 1924 is judged all the same.
    const shape = async () => String(await b.eval(`(${shapeLine.toString()})(window, ${LAG_MS}, ${HOLE_MS}, ${EVERY_MS})`));
    let made = '';
    const fast = async () => {
    // The server takes +10 at once, then +5 every 11 s (_heart.mjs).
    await v.need('A is fast', async () => {
      await setStat(ctx, a, 'skill', 'athletics', 100, 'a trained runner');
      await a.eval('window.omw.state.attrOf = ""; 1');
      await a.cmd('attrof:speed');
      await a.waitFor('/^[0-9.]+\\//.test(String(window.omw.state.attrOf||""))', 10_000, 'attrof speed');
      ctx.log(`SEAM: A's Speed raised to ${SPEED}`);
      for (let s = parseFloat(await a.eval('window.omw.state.attrOf')), by = 10; s < SPEED; by = 5) {
        s = Math.min(SPEED, s + by);
        await a.cmd(`setattr:speed:${s}`);
        if (s < SPEED) await ctx.sleep(11_000);
      }
      await b.waitFor(`(function(){var q=JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(id)}];return !!q&&Math.hypot(q.x-(${FROM.x}),q.y-(${FROM.y}))<250;})()`, 60_000, 'B sees A at the start');
    });

    const snapLines = () => b.logMatches(snapRe(id)).length;
    let leg = 0;
    /** `n` legs; the teleports, A's ways, and what B's page said of the copy meanwhile. */
    const stretch = async (what, n) => {
      await ctx.sleep(11_000); // a window of the drift line: what it says from here on is of this stretch
      const lines = [], from = snapLines(), t0 = Date.now(), legs = [];
      let last = String(await b.eval('window.omw.state.puppetDrift||""')), done = false;
      const reader = (async () => { while (!done) { const l = String(await b.eval('window.omw.state.puppetDrift||""')); if (l !== last) { lines.push(l); last = l; } await ctx.sleep(1_000); } })();
      try {
        for (let i = 0; i < n; i++, leg++) {
          const p = await poseOf(a), to = leg % 2 ? FROM : TO;
          await a.cmd(`face:${to.x},${to.y},${Math.round(p.z + 100)}`);
          await ctx.sleep(400);
          await a.cmd(`walk:0,1,${RUN_MS}:run`);
          await ctx.sleep(RUN_MS + REST_MS - 400);
          const q = await poseOf(a);
          legs.push(Math.round(Math.hypot(q.x - p.x, q.y - p.y)));
        }
        await ctx.sleep(12_000); // the last window, and what the line still holds
      } finally { done = true; await reader; }
      const snaps = snapLines() - from, min = (Date.now() - t0) / 60_000, d = behind(lines);
      const fps = await b.evalAsync('new Promise(function(r){var n=0,t0=performance.now();function f(){n++;if(performance.now()-t0<2000)requestAnimationFrame(f);else r(n/((performance.now()-t0)/1000));}requestAnimationFrame(f);})');
      ctx.log(`${what}: ${snaps} teleports (${(snaps / min).toFixed(1)} a minute), behind by p50 ${d.p50} u, p95 ${d.p95} u, ${d.back} steps back of ${d.units} u and ${d.jumps} jumps in ${d.walk} s of running, B at ${Number(fps).toFixed(0)} fps; A ran ${legs.join(', ')} u`);
      ctx.log(`  B's drift lines: ${lines.join(' / ') || 'none'}`);
      return { snaps, legs, jumps: d.jumps };
    };

    const good = await v.need('the good line', () => stretch('good line', GOOD_LEGS));
    made = await shape();
    if (made !== 'ok') { v.skip(1915, `B's line could not be made bad: ${made}`); return; }
    const bad = await v.need('the bad line', () => stretch('bad line', BAD_LEGS));
    const line = JSON.parse(await b.eval('(function(){var L=window.__s2217;return JSON.stringify({holes:L.holes,held:L.held,frames:L.frames,worst:Math.round(L.worst),same:L.same()});})()'));
    ctx.log(`B's line: ${line.frames} messages ${LAG_MS} ms late, ${line.held} of them held in ${line.holes} holes, ${line.worst} ms at most`);
    const [how, why] = judge(good, bad, line, b.logMatches(snapRe(id, true)).length > 0);
    if (how === 'ok') v.ok(1915, why); else if (how === 'bad') v.fail(1915, `the copy was teleported after its friend: ${why}`); else v.skip(1915, why);
    };
    await fast().catch((e) => v.skip(1915, String(e?.message ?? e).split('\n')[0]));

    try {
      made ||= await shape();
      if (made !== 'ok') { v.skip(1924, `B's line could not be made bad: ${made}`); return; }
      await b.cmd('bars');
      await ctx.sleep(500);
      const full = JSON.parse(await b.eval('window.omw.state.bars||"{}"')).mp;
      if (!full || !(full.c >= 20)) { v.skip(1924, `B has too little magicka to spend: ${JSON.stringify(full)}`); return; }
      const spends = [1, 2, 3, 4].map((i) => Math.round(full.c * (1 - i / 5)));
      await b.eval(`(${spendMagicka.toString()})(window, ${JSON.stringify(spends)}, 6000)`);
      await b.waitFor('window.__spent.done === true', 60_000, 'the four spends');
      const casts = JSON.parse(await b.eval('JSON.stringify(window.__spent.casts)'));
      const [how, why] = judgeMagicka(casts, parseFloat(await b.eval('String(window.omw.state.selfMagicka||"-1")')));
      if (how === 'ok') v.ok(1924, why); else if (how === 'bad') v.fail(1924, `spent magicka came back: ${why}`); else v.skip(1924, why);
    } finally { await b.eval('window.__s2217 && (window.__s2217.on = false); 1').catch(() => {}); }
  });
}
