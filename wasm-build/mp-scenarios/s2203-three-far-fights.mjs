// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2203: THREE FAR FIGHTS IN A FULL WORLD (finding 1750, OT3-2814). Three players stand in three far places outdoors, each near the
// edge of a cell without a path grid, each before placed enemies that attack on sight. Nobody strikes the enemies first. BOTS more
// (protocol bots, server/bots/soak.ts, cheap: open sea) stand in as many far cells, so that the world has fifteen places.
//   VERDICT 17501, 17502, 17503  (one for each place) an enemy closes in and lands a blow within FIGHT_MS.
//   VERDICT 17504  nobody flees for want of a way (the simulator's "combat way: ... flees"; no enemy here is hurt before that is read).
//   VERDICT 17505  the enemies plan by the navmesh: the last word of each place is "navmesh". "straight" is the fallback of the same fix
//                  and would hide a place without tiles; for a moment, while tiles are being built, it is right.
//   VERDICT 17506  a companion (a pack rat, placed as a script does) follows its owner there and back.
// WHY THE OLD SIMULATOR FAILS, AND WHY THE BOTS: it cut 1,024 tiles (870 units wide) into equal parts, one round its own body (Seyda
// Neen, where all three start) and one round the MIDDLE of each occupied cell. With the three places alone that is 256 tiles, 7,850 units,
// and every corner has its tiles: nothing would be tested. With the bots it is 68 tiles, about 4,000 units, and none of the stands and
// enemies here has one. No tile was "no way", and AiCombat ran. The pool is the one that ships; nothing is set for this run.
// server/test/s2203plan.test.ts does that sum for these places, for the old rule and the new, and checks grid, ground and enemies in the
// retail files. The run itself checks that the simulator holds that many places (its anchors line) and is NOT JUDGED if it does not.
// ORDER: all three go to a spot 2,400 u or more from the enemies, in the same cells (they notice a player at 2,000 at most), the bots come,
// all are made strong and wait SETTLE_MS for the tiles, and step up together. Cells and distances are logged.
// A BLOW is a fall of the health with an enemy within REACH, read ten times a second: the health is kept up all the while (keepFull).
// NOT JUDGED (red): too few places; no enemy of the place was ever seen alive; the simulator said nothing about the ways; no pet came.
// SEAMS (logged): snapto:, toughen, health kept up; the hounds are killed by hitn: before the pet is placed (scriptspawn:).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: snapto: over 16 cells; nothing else kills the enemies; the stands are free of rocks.
// RETAIL DATA + managed peer + TEST_HOOKS; the peer needs the "combat way:" line. Three clients and twelve bots, about 6 minutes after the boot, estimated. Unrun at commit time.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { distTo, keepFull, maxHp } from './_bm2.mjs';
import { poseOf, toughen } from './_journey.mjs';
import { BOOT, RETAIL, STEP, peerLines, probeAll, rowOf, srvEvents } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
// The bots carry no content list (as s216, s2186).
export const serverRules = '\n[content]\nenforce = "off"\n';
/** `foes`: record and Morrowind.esm ref number of the placed enemies. `hold`: the wait out of their sight. `stand`: the fight. */
export const PLACES = [
  { n: 17501, name: 'the nix-hounds', cell: '-3,7', foes: [['nix-hound', 261833], ['nix-hound', 261835]],
    hold: { x: -22526, y: 59599, z: 2243 }, stand: { x: -24320, y: 58450, z: 1061 } },
  { n: 17502, name: 'the rats', cell: '5,-8', foes: [['rat', 476842], ['rat', 476843], ['rat', 476844]],
    hold: { x: 43625, y: -59591, z: 874 }, stand: { x: 41420, y: -58760, z: 975 } },
  { n: 17503, name: 'the camp', cell: '-2,11', foes: [['zanat assarnuridan', 276643], ['dakin kuntarnammu', 276644]],
    hold: { x: -13104, y: 95442, z: 2604 }, stand: { x: -15780, y: 97500, z: 826 } },
];
/** Open sea with nobody in it, one bot each. Every 11 s one of them goes on to the next cell, so two may share one: MIN_FAR are always apart. */
export const FAR = ['-8,22', '-18,10', '-12,20', '-16,17', '10,26', '-14,6', '-5,27', '23,5', '23,-5', '-28,19', '18,-14', '20,10'];
export const MIN_FAR = FAR.length - 1;
export const PET = 'rat_pack_rerlas', PET_AT = { x: -24320, y: 57750, z: 1050 }; // 700 u from the first stand: a jump of 800 leaves a follower behind
export const SETTLE_MS = 75_000, FIGHT_MS = 90_000, PET_MS = 45_000, REACH = 300, NEAR = 350;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';
const recsOf = (p) => [...new Set(p.foes.map(([rec]) => rec))];
const midOf = (cell) => { const [x, y] = cell.split(',').map(Number); return { x: x * 8192 + 4096, y: y * 8192 + 4096 }; };

/** [t, health, gap to the nearest living enemy or null] -> ['ok' | 'bad' | 'skip', why]. */
export function judgeFight(samples) {
  const seen = samples.filter((s) => s[2] !== null);
  if (!seen.length) return ['skip', 'no enemy was ever seen alive there'];
  const gaps = seen.map((s) => s[2]), said = `the gap went from ${Math.round(gaps[0])} to ${Math.round(Math.min(...gaps))} u`;
  for (let i = 1; i < samples.length; i++) {
    const [t, hp, gap] = samples[i];
    if (hp < samples[i - 1][1] && gap !== null && gap <= REACH) return ['ok', `a blow after ${((t - samples[0][0]) / 1000).toFixed(1)} s; ${said}`];
  }
  return ['bad', `no blow in ${Math.round((samples.at(-1)[0] - samples[0][0]) / 1000)} s; ${said}`];
}
/** The simulator's lines about the ways of `recs` within 4,000 u of `at` (rats fight elsewhere too): { said, flees, straight, last }. */
export function waysOf(lines, recs, at) {
  const mine = [...new Set(lines)].map((l) => /\[mp\] combat way: "?([^"]+?)"? (navmesh\+pathgrid|navmesh|pathgrid|straight|flees|none) at (-?\d+),(-?\d+)/.exec(l)).filter((m) => m && recs.includes(m[1].toLowerCase()) && Math.hypot(m[3] - at.x, m[4] - at.y) < 4_000);
  const of = (way) => mine.filter((m) => m[2] === way).map((m) => `${m[1]} at ${m[3]},${m[4]}`);
  return { said: mine.length, flees: of('flees'), straight: of('straight'), last: mine.at(-1)?.[2] ?? null };
}

/** Ten times a second on the page itself: time, health, the gap to the nearest living enemy. */
const sampler = (recs) => `(function(){ clearInterval(window.__s2203i); var s = window.__s2203 = [], recs = ${JSON.stringify(recs)};
  window.__s2203i = setInterval(function(){ try { var st = window.omw.state, p = JSON.parse(st.pose), all = JSON.parse(st.actorProbe || "{}"), gap = null;
    recs.forEach(function(r){ var q = all[r]; if (q && !q.dead) { var d = Math.hypot(q.x - p.x, q.y - p.y); if (gap === null || d < gap) gap = d; } });
    s.push([Math.round(performance.now()), parseFloat(st.selfStats), gap]); } catch (e) {} }, 100); return 1; })()`;
const samplesOf = async (c) => JSON.parse(await c.eval('JSON.stringify(window.__s2203 || [])'));

async function goTo(ctx, c, cell, at) {
  for (let tries = 1; ; tries++) {
    await c.cmd(`snapto:${at.x},${at.y},${at.z + 20}`);
    const there = await c.waitFor(`(function(){var p=JSON.parse(window.omw.state.pose||"{}");return String(window.omw.state.cell||"")===${JSON.stringify(cell)}&&Math.hypot(p.x-(${at.x}),p.y-(${at.y}))<300;})()`,
      STEP, `${c.name} in ${cell}`).then(() => true, () => false);
    if (there) return;
    assert.ok(tries < 3, `${c.name} never came to ${cell} (now in ${await c.eval('String(window.omw.state.cell||"")')}, ${await c.eval('String(window.omw.state.selfSnapAsked||"")')})`);
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, {
    ...Object.fromEntries(PLACES.map((p) => [p.n, `${p.name}: an enemy closes in and lands a blow (finding 1750)`])),
    17504: 'nobody flees for want of a way (finding 1750)',
    17505: 'the enemies plan by the navmesh in all three places (finding 1750)',
    17506: 'a companion follows by the edge of a far cell (finding 1750)',
  });
  const stops = [];
  let soak = null;
  await v.play(async () => {
    try {
      const all = await v.need('three clients', () => Promise.all(['far-a', 'far-b', 'far-c'].map((n) => ctx.launchClient(n, '', BOOT))));
      await v.need('all three in their cells, out of sight of the enemies', async () => {
        for (const c of all) await c.waitFor('window.omw.state.state === "Joined"', 60_000, `${c.name} joined`);
        await Promise.all(all.map((c, i) => goTo(ctx, c, PLACES[i].cell, PLACES[i].hold)));
        soak = spawn(NPX, ['tsx', 'bots/soak.ts', '--attach', String(ctx.serverPort), '--cellkeys', FAR.join(';'), '--bots', String(FAR.length), '--minutes', '12', '--no-join-probe'],
          { cwd: join(ROOT, 'server'), stdio: 'ignore' });
        for (const until = Date.now() + 90_000; (await ctx.serverStatus()).players.length < 3 + FAR.length; await ctx.sleep(1_000)) assert.ok(Date.now() < until, 'the bots did not all come in');
        const came = Date.now();
        await Promise.all(all.map(async (c) => { maxHp[c.name] = await toughen(ctx, c, 2); }));
        await ctx.sleep(Math.max(0, came + SETTLE_MS - Date.now()));
        const held = srvEvents(ctx, 'simpeer.anchors', 1e9).at(-1);
        ctx.log(`the simulator holds ${JSON.stringify(held ?? null)}`);
        assert.ok(Number(held?.exteriors) >= 3 + MIN_FAR, `${3 + MIN_FAR} places outdoors are needed for this run to prove anything`);
      });
      for (const c of all) stops.push(keepFull(ctx, c));

      // --- the three fights, begun together: nobody strikes, the enemies come by themselves.
      await v.need('all three before their enemies', async () => {
        for (const [i, c] of all.entries()) {
          const at = await poseOf(c), cell = await c.eval('String(window.omw.state.cell||"")');
          ctx.log(`${c.name} waits in ${cell}, ${Math.round(distTo(at, PLACES[i].stand))} u from the stand`);
          assert.equal(cell, PLACES[i].cell, `${c.name} did not stay in place`);
        }
        await Promise.all(all.map((c, i) => goTo(ctx, c, PLACES[i].cell, PLACES[i].stand)));
        await Promise.all(all.map((c, i) => c.eval(sampler(recsOf(PLACES[i])))));
      });
      for (const [i, c] of all.entries()) {
        const at = await poseOf(c);
        ctx.log(`${c.name} stands in ${PLACES[i].cell} at ${Math.round(at.x)},${Math.round(at.y)}, ${Math.round(distTo(at, midOf(PLACES[i].cell)))} u from the middle of the cell`);
      }
      const done = {};
      for (const until = Date.now() + FIGHT_MS; Date.now() < until && Object.keys(done).length < 3; await ctx.sleep(1_000)) {
        for (const [i, c] of all.entries()) if (!done[i]) { const j = judgeFight(await samplesOf(c)); if (j[0] === 'ok') done[i] = j; }
      }
      for (const [i, c] of all.entries()) {
        const [how, why] = done[i] ?? judgeFight(await samplesOf(c)), at = await poseOf(c);
        ctx.log(`${PLACES[i].name}: ${why}; ${c.name} is ${Math.round(distTo(at, PLACES[i].stand))} u from the stand; ${JSON.stringify(Object.fromEntries(Object.entries(await probeAll(c)).filter(([r]) => recsOf(PLACES[i]).includes(r))))}`);
        if (how === 'ok') v.ok(PLACES[i].n, why); else if (how === 'skip') v.skip(PLACES[i].n, why); else v.fail(PLACES[i].n, why);
      }
      await ctx.sleep(3_000); // the simulator's lines come through the server's log
      const lines = peerLines(ctx), ways = PLACES.map((p) => waysOf(lines, recsOf(p), p.stand));
      ctx.log(`the ways: ${JSON.stringify(ways)}`);
      const flees = ways.flatMap((w) => w.flees), dumb = PLACES.filter((p, i) => !ways[i].said).map((p) => p.name);
      if (flees.length) v.fail(17504, `ran for want of a way: ${flees.join('; ')}`);
      else if (dumb.length) v.skip(17504, `the simulator said nothing of the ways of ${dumb.join(' and ')}`);
      else v.ok(17504);
      const off = PLACES.filter((p, i) => ways[i].said && !/^navmesh/.test(ways[i].last)).map((p) => `${p.name}: ${ways[PLACES.indexOf(p)].last}`);
      if (off.length) v.fail(17505, `no navmesh at the end: ${off.join('; ')}`);
      else if (dumb.length) v.skip(17505, `the simulator said nothing of the ways of ${dumb.join(' and ')}`);
      else v.ok(17505);

      // --- the companion, where the hounds were. The others stay where they are: as many places still.
      const a = all[0], home = PLACES[0].stand, hound = PLACES[0].foes[0][0];
      for (let i = 0; i < 8; i++) { await a.cmd(`hitn:${hound}:200`); await ctx.sleep(1_000); }
      const claims = () => srvEvents(ctx, 'actor.follow_claim', 1e9).filter((e) => e.follow !== null && e.follow !== undefined).length, before = claims();
      await goTo(ctx, a, PLACES[0].cell, home);
      await a.cmd(`scriptspawn:${PET}`);
      const came = await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(PET)}]`, 60_000, 'the pack rat').then(() => true, () => false);
      for (const until = Date.now() + 30_000; came && claims() === before && Date.now() < until;) await ctx.sleep(500);
      if (!came || claims() === before) v.skip(17506, came ? 'the pack rat never said whom it follows' : 'no pack rat came');
      else {
        await ctx.sleep(3_000);
        await v.beat([17506], 'there and back', async () => {
          for (const [what, to] of [['there', PET_AT], ['back', home]]) {
            const from = await rowOf(a, PET);
            await goTo(ctx, a, PLACES[0].cell, to);
            let gap = Infinity, row = null;
            const t0 = Date.now();
            for (; Date.now() - t0 < PET_MS && !(gap <= NEAR); await ctx.sleep(500)) { row = await rowOf(a, PET); gap = row && !row.dead ? distTo(row, await poseOf(a)) : Infinity; }
            ctx.log(`${what}: the pack rat is ${Math.round(gap)} u from ${a.name} after ${Math.round((Date.now() - t0) / 1000)} s, and went ${from && row ? Math.round(distTo(from, row)) : '?'} u`);
            assert.ok(gap <= NEAR, `${what}: the pack rat ${row ? (row.dead ? 'is dead' : `stayed ${Math.round(gap)} u behind`) : 'is gone'} after ${PET_MS / 1000} s`);
          }
        });
      }
      for (const c of all) assert.equal(c.luaErrors().length, 0, `${c.name}: Lua errors:\n${c.luaErrors().join('\n')}`);
    } finally { if (soak && soak.exitCode === null) soak.kill('SIGTERM'); for (const s of stops) await s(); }
  });
}
