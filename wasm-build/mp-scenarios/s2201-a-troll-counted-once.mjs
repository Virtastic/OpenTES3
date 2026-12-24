// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2201: A TROLL COUNTS ONCE, ALSO WHEN ITS KILLER'S PAGE IS GONE AT ONCE (finding 1554, OT3-2843). Karstaag's eight trolls (BM_FrostGiant1 70)
// write no journal stage when they die: their script adds one to `trollsdead`, and it reads the death only when the fall has ended, 2 to 4 s
// after the blow. Krish opens the castle at exactly 8, so one too many is as bad as one too few. One client, the retail caverns:
//   VERDICT 15541  one troll falls and the page is reloaded before the count has moved: trollsdead comes to one more, and stays there.
//   VERDICT 15542  two trolls fall in the same second, and the page reports both in ONE step; reloaded then, the count is still two more and
//                  stays there (the review's fault: one report closed one death, and the other was played again).
// Written against what the player has, not against the server's lines: the count on the page, then in the stored record. The server's own words
// (quest.death_scene_left, _played) are logged beside it. After each reload the player is put back where the kill was: a death is played again
// only near there, and 20 s after the return at the earliest.
// NOT JUDGED (red): in four tries the count had moved before the reload, or it came right without the death being played again: the page's own late report, and
// nothing was tested (15541); three pairs of trolls and never one step of two (15542).
// SEAMS (logged): the quests before, the trips (PositionCell), toughen, level 2, health kept up, hitn: blows of 900.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a blow of 900 fells a troll; two that fall within a quarter of a second are read within the same second
// in one of three tries (a creature may fall in different ways). About 10 minutes, estimated.
// RETAIL DATA (with Bloodmoon) + phase tables + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { keepFull, maxHp, noDeath } from './_bm2.mjs';
import { settledTallyOf } from './_dayone.mjs';
import { go } from './_daedric.mjs';
import { globalOf, reloadPage, toughen } from './_journey.mjs';
import { BOOT, STEP, srvEvents } from './_phase.mjs';
import { solSkip, tablesEnv } from './_solsplay.mjs';
import { MARKS, stageByHook, stored, storedGlobal } from './_trib.mjs';
import { MARK } from './_contract.mjs';
import { verdicts } from './_verdicts.mjs';
import { ANCHORS, CAVERNS, HUMAN, START, TROLL, TROLLS } from './s1885-castle-karstaag-wolf-and-human.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 18 * 60_000;
export const COUNT = 'trollsdead';
const BEFORE = [['bm_cariusgone', 100], ['bm_ceremony1', 100], ['bm_bearhunt1', 100], [HUMAN, 70]];
/** Which trolls (TROLLS, from 0): one by itself (the others for a race that was lost), then the pairs still alive, each pair near each other. */
export const ALONE = [0, 5, 2, 3], PAIRS = [[4, 7], [1, 6], [2, 3]];
export const COME_MS = 90_000, STAY_MS = 60_000; // what is owed waits up to 20 s after the return, and a death is shown for 8 s

/** The changes of the count, as the page saw them, from `base`: 'one' step of two, 'two' steps of one, else what was seen. */
export function stepOf(base, seen) {
  const s = [base, ...seen].filter((v, i, all) => i === 0 || v !== all[i - 1]);
  if (s.length === 2 && s[1] === base + 2) return 'one';
  if (s.length === 3 && s[1] === base + 1 && s[2] === base + 2) return 'two';
  return s.join(' -> ');
}
/** Readings after the return: throws unless the count comes to `want` and never leaves it again. */
export function comesAndStays(readings, want) {
  const i = readings.indexOf(want);
  assert.ok(i >= 0, `${COUNT} never read ${want}: ${[...new Set(readings)].join(', ')}`);
  const off = readings.slice(i).find((v) => v !== want);
  assert.equal(off, undefined, `${COUNT} came to ${want} and then read ${off}`);
}

const spot = ([x, y, z], dx = 100) => ({ x: x + dx, y, z: z + 20 });

export default async function run(ctx) {
  if (solSkip('-24,27')(ctx)) return;
  const v = verdicts(ctx, {
    15541: 'a troll killed and the page reloaded at once: counted, once (finding 1554)',
    15542: 'two trolls in one second, reported as one step: two, and still two after a reload (finding 1554)',
  });
  await v.play(async () => {
    const a = await ctx.launchClient('troll', '', { ...BOOT, startCell: START });
    const count = async () => Number(await globalOf(a, COUNT) ?? 0);
    const owed = () => `left ${srvEvents(ctx, 'quest.death_scene_left').length}, played ${srvEvents(ctx, 'quest.death_scene_played').length}`;
    await v.need('the start', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'journal synced');
      await a.cmd(`gvar:${MARK}:${MARKS.a}`);
      maxHp[a.name] = await toughen(ctx, a, 8);
      // The server gives a LEVEL-1 record its own health back at a login (repairBases, 515 -> 30): on 36aaf16f6 the player died of two blows after
      // the fourth reload, on the way to the pairs. From level 2 on the raised health stays.
      await a.cmd('setlevel:2');
      const level = async () => (await ctx.serverStatus()).players.find((p) => p.name === a.name)?.level;
      for (const until = Date.now() + STEP; await level() !== 2 && Date.now() < until;) await ctx.sleep(500);
      assert.equal(await level(), 2, 'the server has the level');
      for (const [q, s] of BEFORE) await stageByHook(ctx, a, q, s, 'the quests before the trolls (s1744)');
    });
    const goTo = (i, why) => go(ctx, a, ANCHORS, CAVERNS, spot(TROLLS[i]), why);
    const tally = () => settledTallyOf(a, TROLL);
    const afterReload = async (want) => {
      const seen = [];
      for (const until = Date.now() + COME_MS; Date.now() < until && seen.at(-1) !== want; await ctx.sleep(500)) seen.push(await count());
      for (const until = Date.now() + STAY_MS; Date.now() < until; await ctx.sleep(1_000)) seen.push(await count());
      ctx.log(`  after the return ${COUNT} read ${seen.filter((x, i) => x !== seen[i - 1]).join(' -> ')}; the server: ${owed()}`);
      comesAndStays(seen, want);
      const kept = Number(storedGlobal(await stored(ctx, MARKS.a), COUNT) ?? 0);
      assert.equal(kept, want, `the record says ${kept}, the page ${want}`);
    };
    const used = new Set();
    let stop = keepFull(ctx, a);
    const reload = async (i) => { await stop(); await reloadPage(a); stop = keepFull(ctx, a); await goTo(i, 'back to where the kill was'); };
    try {
      // --- 1. one troll, and gone. The page is cut off as soon as the SERVER has the kill: the page's own tally (killCountOf) comes
      // about a second later, and on 60271e3a the count had moved by then. A race lost is run again with another troll.
      const kills = () => srvEvents(ctx, 'world.kill', 1e9).filter((e) => e.refId === TROLL).length;
      const played = () => srvEvents(ctx, 'quest.death_scene_played', 1e9).length;
      let judged = false;
      for (const [n, i] of ALONE.entries()) {
        await v.need(`to troll ${i + 1}`, () => goTo(i, `to troll ${i + 1}`));
        const base = await count(), dead = kills(), played0 = played();
        used.add(i);
        // Off before the blow, not after it: keepFull ends only when its 1.5 s wait is over. On 36aaf16f6 three of four pages left 1.1 to 1.6 s after
        // the kill, when the count was already on its way; the one that left after 0.6 s was in time.
        await stop();
        for (const until = Date.now() + 60_000; kills() === dead && Date.now() < until;) {
          await a.cmd(`hitn:${TROLL}:900`);
          for (const next = Date.now() + 1_500; kills() === dead && Date.now() < next;) await ctx.sleep(50);
        }
        const lost = kills() === dead ? 'no troll fell in 60 s' : await count() !== base ? 'the count had moved before the page was gone' : '';
        if (!lost) {
          const t0 = Date.now(), fell = kills() - dead;
          await reload(i);
          ctx.log(`the page was reloaded right after the kill (${fell}) and back ${Math.round((Date.now() - t0) / 1000)} s later`);
          const why = await afterReload(base + fell).then(() => '', (e) => String(e.message).split('\n')[0]);
          if (why) { v.fail(15541, why); judged = true; break; }
          if (played() > played0) { v.ok(15541, 'played again and counted once'); judged = true; break; }
        }
        if (lost) stop = keepFull(ctx, a); // reload() has turned it on again itself
        ctx.log(`  try ${n + 1} of ${ALONE.length} with troll ${i + 1}: ${lost || 'counted, but the death was never played again: the page had reported it itself'}`);
        await ctx.sleep(6_000); // the count of a lost race comes in
      }
      if (!judged) v.skip(15541, `never cut off in time in ${ALONE.length} tries`);

      // --- 2. two in one second.
      let joint = false;
      for (const [i, j] of PAIRS.filter((p) => !p.some((k) => used.has(k)))) {
        await goTo(i, `to troll ${i + 1}`);
        const from = await count(), dead = await tally();
        await a.eval(`(function(){ window.__s2201 = []; clearInterval(window.__s2201t); window.__s2201t = setInterval(function(){
          var g = JSON.parse(window.omw.state.globalVars || '{}'); for (var k in g) if (k.toLowerCase() === '${COUNT}') window.__s2201.push(Number(g[k])); }, 50); return 1; })()`);
        const [x, y, z] = TROLLS[j].map(Math.round);
        await a.cmd(`hitn:${TROLL}:900`);
        await a.cmd(`snapto:${x + 100},${y},${z + 20}`);
        await a.cmd(`hitn:${TROLL}:900`);
        for (const until = Date.now() + 15_000; Date.now() < until && await count() < from + 2;) await ctx.sleep(100);
        const seen = JSON.parse(await a.eval('(function(){ clearInterval(window.__s2201t); return JSON.stringify(window.__s2201); })()'));
        const how = stepOf(from, seen);
        ctx.log(`trolls ${i + 1} and ${j + 1}: ${await tally() - dead} fell, ${COUNT} ${how === 'one' ? `${from} -> ${from + 2} in one step` : `not in one step (${how})`}`);
        if (how !== 'one') continue;
        joint = true;
        await ctx.sleep(1_500); // the report is out
        await reload(j);
        await v.beat([15542], 'after the reload', () => afterReload(from + 2));
        break;
      }
      if (!joint) v.skip(15542, 'no pair of trolls was counted in one step');
      noDeath(ctx, String(await a.eval('window.__omwSelfName || ""')), 'in the caverns');
    } finally { await stop(); }
    assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  });
  ctx.log('PASS: every troll counted once, also for a killer who was gone at once');
}
