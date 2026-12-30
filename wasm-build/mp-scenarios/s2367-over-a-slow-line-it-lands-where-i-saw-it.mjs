// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2367: OVER A SLOW LINE A BLOW AND AN ARROW LAND WHERE THE PLAYER SAW THE ENEMY (findings 1919 and 1926; OT3-3089, OT3-3110; [rules] forgivenLineMs). Two friends, A and B, half a second
// there and back each, and Nilera Ieneth, a farmer who stands alone by the road south of Suran, with 3,000 health.
//   1919. She is afraid and runs; A runs after her PICTURE, REACH behind it, and strikes BLOWS times.
//   1926. She runs after B, who runs up and down a level stretch; A stands 700 units beside it and shoots SHOTS arrows, each led for its flight so that it meets her PICTURE.
// Both are played twice in one run: with forgivenLineMs 0, then, after a restart of the server, with 600.
// COUNTED: what A's own screen struck (selfMet, combat.lua noteContact) and what the simulator let land of it ("[mp] avatar blow: ... victim=", "[mp] avatar arrow hit: victim=").
// WANTED: with 600 at least GOOD of what the screen struck lands. RED WITHOUT THE MEND: the second pass is like the first. THE CONTROL is the first pass: more than BAD of it landing means that the
// line cost nothing here (she stood still, or A was too near), and it is NOT JUDGED, as with fewer than LEAST strikes on A's own screen. By the model of the findings: 0 against all.
// THE LINE: OMWMP_NET_DELAY_MS holds every message of a player, there and back; OMWMP_NET_DELAY_PEER=0 leaves the simulator beside the server, as on the live box: with a slow line of its own the
// picture would be twice as old as the line the server measures, and nobody forgives that.
// HOOKED (SEAM): her health (SetHealth), her fear (castspellat: "eye of fear", 30 s, again every FEAR_MS), skills, the places, the keys of the chase (walk:, face:, press: from inside the page, since a
// harness that asks over the network is too slow for it). THE SWITCH AND THE MEND ARE ON ot3-jan-walk: until they are in this tree the run is a SKIP, and S2367_ONLY=1919,1926 plays it all the same.
// NOT PLAYED: a duel (the switch never counts there: lagrewind1919.test.ts, arrowpicture1926.test.ts), a wall between, a creature.
// Pinned by server/test/s2367plan.test.ts. Two clients, RETAIL DATA, managed peer, TEST_HOOKS. About 16 minutes. Unrun at commit time.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BOOT, RETAIL, ROOT, SCRIPT_CLASSES_RULES, partyUp, rowOf, standingExpr } from './_phase.mjs';
import { LONG, toughen } from './_journey.mjs';
import { setStat } from './_contract.mjs';
import { snapTo } from './_dayone.mjs';
import { parseBlow } from './_hitroll.mjs';
import { armMelee, focus, tapKeyOf } from './_realfight.mjs';
import { keepFull, maxHp } from './_bm2.mjs';
import { readyBow } from './_sides.mjs';
import { restartAndRejoin } from './_systems.mjs';
import { seam } from './_trib.mjs';
import { ORDER_SCRIPT, strengthen } from './_orders.mjs';
import { inTree, leftOut, wantedOf } from './_parts.mjs';
import { verdicts } from './_verdicts.mjs';

export const RTT_MS = Number(process.env.S2367_RTT) || 500, FORGIVEN_MS = 600; // S2367_RTT=250: a quarter of a second, as many players have it; there the counts are read, for half of it may land without the switch (NOT JUDGED)
export const CLAIMS = { 1919: 'a blow at somebody who runs away lands when it struck them on the screen', 1926: 'an arrow at somebody who runs across lands when it struck them on the screen' };
const LINES = ['server/src/core/lines.ts', 'forgivenLines'];
export const NEEDS = { 1919: LINES, 1926: ['openmw/apps/openmw/mwmp/lagrewind.hpp', 'flyThroughPicture'] };
export const { ORDER, EXTRA } = inTree([1919, 1926], NEEDS);
const KNOWN = existsSync(join(ROOT, LINES[0])); // an older server does not know the setting
export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + (KNOWN ? '[rules]\nforgivenLineMs = 0\n' : ''); // her health is an order (_orders.mjs)
export const serverEnv = { OMWMP_NET_DELAY_MS: String(RTT_MS), OMWMP_NET_DELAY_PEER: '0' };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 32 * 60_000;

export const SHE = 'nilera ieneth', CELL = '4,-8', AT = { x: 35586, y: -63179, z: 873 }, FEAR = 'eye of fear', FEAR_MS = 20_000;
/** A level stretch without a stone on it, and the place beside it. */
export const RUN = { from: { x: 37336, y: -65429, z: 780 }, to: { x: 37336, y: -63429, z: 784 }, stand: { x: 38036, y: -64429, z: 969 } };
export const FAR_OFF = { x: 37336, y: -65429, z: 800 }; // where B waits out the blows: farther than the 2,048 within which nobody may frighten a shared person
export const BLOWS = 14, SHOTS = 16, LEAST = 6, GOOD = 0.7, BAD = 0.4, REACH = 105;

/** r: { met, landed } of each pass, 0 and 600. ['ok' | 'bad' | 'skip', why]. */
export function judge(off, on) {
  const say = (r) => `${r.landed} of ${r.met}`, both = `without the switch ${say(off)}, with it ${say(on)}`;
  if (off.met < LEAST || on.met < LEAST) return ['skip', `too few struck on A's own screen to tell (${both} landed)`];
  if (off.landed / off.met > BAD) return ['skip', `the slow line cost A little in the first place (${both} landed)`];
  return on.landed / on.met >= GOOD ? ['ok', `${both} landed`] : ['bad', `what A's screen struck is still lost: ${both} landed`];
}

/** Runs in A's page. Where her picture is and how fast it goes, from the poses the page received (index.html's actor tap): `old` ms behind them, as the engine draws it. */
export function pictureOf(w, key, old) {
  const h = (w.__omwActorTap?.hist ?? {})[key] ?? [], n = h.length;
  if (n < 3) return null;
  const a = h[n - 1], b = h.findLast((p) => a.t - p.t >= 250) ?? h[0], s = Math.max(0.05, (a.t - b.t) / 1000), v = { x: (a.x - b.x) / s, y: (a.y - b.y) / s }, back = (old - (w.Date.now() - a.t)) / 1000;
  return { x: a.x - v.x * back, y: a.y - v.y * back, z: a.z, v, stale: w.Date.now() - a.t };
}
/** Runs in A's page: after her picture, `reach` behind it, `n` strikes, one each `every` ms when the picture runs and is near enough (the first one begins the fight). w.__chase tells. */
export function chase(w, picture, key, n, reach, every) {
  const C = w.__chase = { asked: 0, snaps: 0, gone: 0, far: [], on: true };
  let last = -1e9;
  const step = () => {
    if (!C.on || C.asked >= n) { C.on = false; return; }
    const p = JSON.parse(w.omw.state.pose || 'null'), t = picture(w, key, 120), now = w.performance.now();
    if (p && t && t.stale < 1500) {
      const d = Math.hypot(t.x - p.x, t.y - p.y), run = Math.hypot(t.v.x, t.v.y) || 1;
      w.omw.send(`face:${Math.round(t.x)},${Math.round(t.y)},${Math.round(t.z + 60)}`);
      if (d > 900) { C.snaps++; w.omw.send(`snapto:${Math.round(t.x - (t.v.x / run) * reach)},${Math.round(t.y - (t.v.y / run) * reach)},${Math.round(t.z + 10)}`); } else if (d > reach) w.omw.send('walk:0,1,160:run');
      if (d < reach + 45 && (run > 120 || !C.asked) && now - last > every) { last = now; C.asked++; C.far.push(Math.round(d)); w.omw.send('press:200'); }
    } else C.gone++;
    w.setTimeout(step, 80);
  };
  step();
  return 'ok';
}
/** Runs in B's page: up and down between `ends`, waiting for her when she falls more than `lead` behind. w.__kite.on = false ends it. */
export function kite(w, picture, key, ends, lead) {
  const K = w.__kite = { on: true, turns: 0, behind: 0 };
  let to = 1;
  const step = () => {
    if (!K.on) return;
    const p = JSON.parse(w.omw.state.pose || 'null'), t = picture(w, key, 120);
    if (p) {
      if (Math.hypot(ends[to].x - p.x, ends[to].y - p.y) < 150) { to = 1 - to; K.turns++; }
      K.behind = t ? Math.hypot(t.x - p.x, t.y - p.y) : Infinity;
      w.omw.send(`face:${ends[to].x},${ends[to].y},${ends[to].z + 60}`);
      if (K.behind < lead) w.omw.send('walk:0,1,260:run');
    }
    w.setTimeout(step, 150);
  };
  step();
  return 'ok';
}
/** Runs in A's page: one arrow, drawn for `hold` ms and turned with her all the time, so that it meets her picture `flight` seconds (for each 1,000 units) after it leaves. Asks first whether she runs
 *  across: at least `least` units a second, and long enough before the end of the stretch. 'no: why' or 'shot'. w.__shot.done when it is off. */
export function shootAcross(w, picture, key, ends, hold, flight, least) {
  const at = () => { const p = JSON.parse(w.omw.state.pose || 'null'), t = picture(w, key, 120); return p && t && t.stale < 500 ? { p, t } : null; };
  const now = at();
  if (!now) return 'no: she is not seen';
  const { p, t } = now, dx = t.x - p.x, dy = t.y - p.y, d = Math.hypot(dx, dy), v = Math.hypot(t.v.x, t.v.y), across = Math.abs(t.v.x * dy - t.v.y * dx) / d;
  const end = ends.reduce((a, b) => ((b.x - t.x) * t.v.x + (b.y - t.y) * t.v.y > (a.x - t.x) * t.v.x + (a.y - t.y) * t.v.y ? b : a));
  if (across < least) return `no: ${Math.round(across)} u/s across`;
  if (Math.hypot(end.x - t.x, end.y - t.y) < v * (hold / 1000 + 0.6)) return 'no: she is about to turn';
  const S = w.__shot = { done: false, across: Math.round(across), d: Math.round(d) }, t0 = w.performance.now();
  w.omw.send(`press:${hold}`);
  const turn = () => {
    const n = at();
    if (n) {
      const s = (Math.hypot(n.t.x - n.p.x, n.t.y - n.p.y) / 1000) * flight + 0.05;
      w.omw.send(`face:${Math.round(n.t.x + n.t.v.x * s)},${Math.round(n.t.y + n.t.v.y * s)},${Math.round(n.t.z + 70)}`);
    }
    if (w.performance.now() - t0 < hold + 250) w.setTimeout(turn, 50); else S.done = true;
  };
  turn();
  return 'shot';
}

const inPage = (c, fn, ...args) => c.eval(`(${fn})(window, ${[pictureOf, ...args].map((x) => (typeof x === 'function' ? `(${x})` : JSON.stringify(x))).join(', ')})`);
const metOf = async (c) => Number(await c.eval('window.omw.state.selfMet||0')) || 0;
const same = (s) => String(s ?? '').replace(/"/g, '').toLowerCase() === SHE;
export const blowsAt = (lines) => lines.map(parseBlow).filter((b) => b && same(b.victim)).length;
export const arrowsAt = (lines) => lines.map((l) => /\[mp\] avatar arrow hit: victim=("[^"]*"|\S+) actor=/.exec(l)?.[1]).filter(same).length;
/** The simulator's lines since `mark`. */
const said = (ctx, mark) => ctx.serverLogSince(mark).text.split('\n').flatMap((l) => {
  if (!l.includes('"event":"simpeer.output"')) return [];
  try { const e = JSON.parse(l.slice(l.indexOf('{'))); return Array(e.times ?? 1).fill(String(e.text ?? '')); } catch { return []; }
});
/** What A's own screen struck and what landed of it, while `fn` runs. */
async function counted(ctx, a, landed, fn) {
  const met0 = await metOf(a), { mark } = ctx.serverLogSince(Infinity);
  await fn();
  await ctx.sleep(4_000); // the line, and the simulator's log
  return { met: await metOf(a) - met0, landed: landed(said(ctx, mark)) };
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const wanted = wantedOf(process.env.S2367_ONLY, ORDER, EXTRA);
  if (!process.env.S2367_ONLY) leftOut(ctx, EXTRA, NEEDS);
  if (!wanted.length) return;
  if (!ctx.startSimPeer(CELL)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, Object.fromEntries(wanted.map((n) => [n, CLAIMS[n]]))), got = { 1919: [], 1926: [] }, stops = [];
  try { await v.play(async () => {
    const [a, b] = await v.need('two friends near her', async () => {
      const cs = await Promise.all(['a', 'b'].map((x) => ctx.launchClient(`slow-${x}`, '', { ...BOOT, startCell: CELL })));
      for (const c of cs) {
        await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} sees the people of ${CELL}`);
        maxHp[c.name] = await toughen(ctx, c, 6);
        stops.push(keepFull(ctx, c));
        for (const [kind, id, n] of [['attribute', 'speed', 100], ['skill', 'athletics', 60]]) await setStat(ctx, c, kind, id, n, 'to keep up with her');
      }
      await partyUp(ctx, cs[0], [[cs[1], 'slow-b']]);
      return cs;
    });
    for (const pass of [0, FORGIVEN_MS]) {
      if (pass) await v.need(`the server again, with forgivenLineMs ${pass}`, async () => {
        const f = join(ctx.serverDataDir, 'config.toml'), was = readFileSync(f, 'utf8'), now = KNOWN ? was.replace(/^forgivenLineMs = 0$/m, `forgivenLineMs = ${pass}`) : was;
        if (KNOWN && now === was) throw new Error('config.toml has no forgivenLineMs = 0');
        writeFileSync(f, now);
        await restartAndRejoin(ctx, [a, b]);
        await ctx.sleep(20_000); // three pings of 5 s before a line is known
      });
      const key = await v.need('she stands there with more health than A can take', async () => {
        await snapTo(ctx, b, FAR_OFF, { what: 'far off' });
        await snapTo(ctx, a, { x: AT.x + 160, y: AT.y, z: AT.z + 20 }, { what: 'before her' });
        await a.waitFor(standingExpr(SHE), LONG, 'she stands there');
        await strengthen(ctx, a, ORDER_SCRIPT, SHE, 3000);
        return tapKeyOf(await rowOf(a, SHE));
      });
      if (wanted.includes(1919)) await v.need(`blows at her, ${pass} forgiven`, async () => {
        await armMelee(a);
        await focus(a);
        seam(ctx, a, `"${FEAR}" on her every ${FEAR_MS / 1000} s`);
        const r = await counted(ctx, a, blowsAt, async () => {
          await a.cmd(`castspellat:${FEAR}:${SHE}`);
          await ctx.sleep(2_000);
          await inPage(a, chase, key, BLOWS, REACH, 1_600);
          for (let t0 = Date.now(), fear = t0; Date.now() - t0 < 120_000 && await a.eval('window.__chase.on'); await ctx.sleep(1_000)) if (Date.now() - fear > FEAR_MS) { fear = Date.now(); await a.cmd(`castspellat:${FEAR}:${SHE}`); }
          ctx.log(`  the chase: ${await a.eval('window.__chase.on = false; JSON.stringify(window.__chase)')}`);
        });
        ctx.log(`forgivenLineMs ${pass}: A's screen struck her ${r.met} times, ${r.landed} blows landed`);
        got[1919].push(r);
        await a.cmd('stance:none');
        await ctx.sleep(30_000); // the fear is over
      });
      if (wanted.includes(1926)) await v.need(`arrows at her, ${pass} forgiven`, async () => {
        const ends = [RUN.from, RUN.to], provoke = async () => { // B strikes her once, and she is after B
          await b.eval('if (window.__kite) window.__kite.on = false; 1');
          for (let i = 0; i < 8; i++) {
            const t = await rowOf(b, SHE);
            if (!t) throw new Error('B does not see her');
            await b.cmd(`snapto:${Math.round(t.x + 80)},${Math.round(t.y)},${Math.round(t.z + 10)}`);
            await ctx.sleep(900);
            await b.cmd(`face:${Math.round(t.x)},${Math.round(t.y)},${Math.round(t.z + 60)}`);
            await ctx.sleep(300);
            const { mark } = ctx.serverLogSince(Infinity);
            await b.cmd('press:300');
            await ctx.sleep(1_800);
            if (blowsAt(said(ctx, mark))) break;
          }
          await inPage(b, kite, key, ends, 420);
        };
        await armMelee(b);
        await readyBow(ctx, a);
        await snapTo(ctx, a, RUN.stand, { what: 'beside the stretch' });
        await provoke();
        const why = {}, r = await counted(ctx, a, arrowsAt, async () => {
          let idle = Date.now();
          for (let t0 = Date.now(), n = 0; n < SHOTS && Date.now() - t0 < 240_000;) {
            const answer = String(await inPage(a, shootAcross, key, ends, 1_300, 0.4, 150));
            if (answer === 'shot') { n++; idle = Date.now(); await ctx.sleep(2_600); continue; }
            { const k = answer.replace(/\d+/, 'n'); why[k] = (why[k] ?? 0) + 1; }
            if (Date.now() - idle > 12_000) { idle = Date.now(); await provoke(); } // she turned on A, or lost B
            await ctx.sleep(250);
          }
          await b.eval('window.__kite.on = false; 1');
        });
        ctx.log(`forgivenLineMs ${pass}: A's screen struck her with ${r.met} arrows, ${r.landed} landed; not shot: ${JSON.stringify(why)}`);
        got[1926].push(r);
      });
    }
    for (const n of wanted) { const [how, why] = judge(...got[n]); if (how === 'ok') v.ok(n, why); else if (how === 'bad') v.fail(n, why); else v.skip(n, why); }
  }); } finally { for (const f of stops) await f(); }
}
