// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2032: ONE WEREWOLF HUNT PLAYED BY TWO FRIENDS THROUGH EVERYTHING THAT USED TO BREAK IT: a crash of the simulator, a dropped
// connection, a relog, and the leader leaving the party. OT3-2375; findings 631, 632, 636, 637, 704, 705, 889, 890. One verdict each.
//
// BM_Ceremony2 in the Tombs of Skaalara (Bloodmoon.esm; s1221 passed it on the GPU with one player). Five skaal_hunter2 stand there
// from stage 10; each death adds one to the character's `huntersdead`. From 4 dead, hunterScript on EACH character's engine places a
// skaal_hunter every 18 s, three at a time, and adds one to that character's `huntercount`; the hunter's OnDeath takes it off and adds
// one to huntersdead. At 12 dead and a count of exactly zero the hunter's script writes 50. A count that is wrong by one never gets there.
//   So the rule of the whole journey is: living skaal_hunters in sight = A's huntercount + B's huntercount ("balanced").
//
//   0. Strangers still: A kills two of the ten frost atronachs of Aesliip's Lair (judged at the end, 632).
//   1. In one party, A leading and first on the server, they kill the five together.
//      631: both huntersdead read 5. Before the fix B's stayed 0.
//   2. Both engines place their first hunter in the same second; the two friends strike each of them together.
//      637: two hunters for two counts, and each death comes off ONE count. Before: one body for two counts, or both counts fell.
//   3. The sim peer is killed with hunters alive.
//      705: the same hunters stand after it and die to a blow. Before: their rows went with the peer.
//      889: a hunter that came due while nobody simulated the tomb stands as well. Before: counted, asked for once, forgotten.
//   4. B's connection drops, then B logs out for good; meanwhile A kills A's hunters and one of B's; B comes back on a new page.
//      636: B's other hunters are there after the drop and after the relog, and one of them comes off B's count. Before: gone at logout.
//      890: B's count and the hunters agree again. Before: the one A killed stayed on B's count for good.
//   5. A, the leader, leaves the party.
//      704: B still sees a hunter B's own script placed and can kill it. Before: it stood in A's world only.
//   6. Each finishes the hunt, no longer in a party (so no stage is credited from friend to friend): 50 for both (637).
//   7. B, a stranger to A's kills, goes to Aesliip's caverns more than 2 game hours after them.
//      632: ten atronachs for B: deaddaedra 10, BM_Draugr 80. Before: two were gone for 72 hours, 8 of 10 for ever.
// A failed check is followed by mend(): the hunters in sight are killed and both counts set to 0 (a SEAM), so the next one starts level.
//
// SEAMS (logged): the stages before (quest:), the trips (PositionCell), toughen and health kept up. The blows are hitn: / hitnet:.
// [time] scale 60: 2 game hours are 2 real minutes, 72 are 72. PCWerewolf is not set: no script of the hunt asks for it, and a night
// would turn A. NOT PLAYED: a restart of the server (705's other half, huntsurvivespeer.test.ts), BM_BearHunt1/2 (the same rules).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: a hunter due in the outage (18 s apart, the outage was 20 and 30 s in s2013 and before) - else
// 889 is NOT JUDGED; beside the chest, where the hunters go, they fight the players and none gets out with the totem (105).
// Pinned to the retail masters by server/test/s2032plan.test.ts. RETAIL DATA (with Bloodmoon) + managed peer + TEST_HOOKS.
// Unrun at commit time.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { keepFull, maxHp, stage0 } from './_bm2.mjs';
import { go } from './_daedric.mjs';
import { joinFresh, partySizeExpr, toughen } from './_journey.mjs';
import { restartPeer, until } from './_peerdown.mjs';
import { BOOT, SCRIPT_CLASSES_RULES, STEP, partyUp, scriptClassesEnv, srvEvents } from './_phase.mjs';
import { SOL_ANCH, solSkip } from './_solsplay.mjs';
import { gOf, noLuaErrors, pairIn, seam, seamStage } from './_solstheim.mjs';
import { stageWithin } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
const OUT = join(dirname(dirname(fileURLToPath(import.meta.url))), 'harness-out', 's2032');
/** HARNESS_SCRIPT_CLASSES=0 (a line named -classoff) plays it with script classes off, to compare; else they are on, whatever the run says. */
export const OFF = process.env.HARNESS_SCRIPT_CLASSES === '0';
export const serverRules = `${OFF ? SCRIPT_CLASSES_RULES.replace('true', 'false') : SCRIPT_CLASSES_RULES}\n[time]\nscale = 60\n`;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

export const HUT = "Skaal Village, Shaman's Hut", TOMB = 'Solstheim, Tombs of Skaalara', CAVES = "Solstheim, Aesliip's Lair, Caverns";
export const ANCHORS = { ...SOL_ANCH, [TOMB.toLowerCase()]: 'ex_bm_tomb_door_skaalara', [CAVES.toLowerCase()]: 'bm_ic_exit_01' };
export const QUEST = 'bm_ceremony2', DRAUGR = 'bm_draugr';
export const FIRST = 'skaal_hunter2', HUNTER = 'skaal_hunter', ATRONACH = 'atronach_frost_bm';
export const FIVE = 5, NEEDED = 12, ATRONACHS = 10, TAKEN = 2;
/** By the chest every hunter walks to, the tomb's first hall, and where the lair's door sets a player down in the caverns. */
export const AT = { chestA: { x: -70, y: -7180, z: -105 }, chestB: { x: 60, y: -7180, z: -105 }, hall: { x: 16, y: -20, z: 27 }, caves: { x: -207, y: 156, z: 20 }, hut: { x: 0, y: 60, z: -200 } };
const MARKS = [20320, 20321], TAG = 'hunt';

/** The living hunters on `c`'s screen: net ids, without those this run has killed. */
export const huntersIn = (netObjects, dead) => Object.entries(netObjects).filter(([n, rec]) => String(rec).toLowerCase() === HUNTER && !dead.has(n)).map(([n]) => n);

/** Finding 889: every second from the kill until 25 s after the simulator is back, what each page thinks of placed actors: does its own
 *  engine build them (localSpawns), is the simulator ready for it, its huntercount, and the hunters it holds that no net object stands for. */
export function watchOutage(ctx, pages) {
  let until = Date.now() + 180_000;
  const ask = `(function(){var s=window.omw.state,g=JSON.parse(s.globalVars||"{}"),p=JSON.parse(s.actorProbe||"{}")[${JSON.stringify(HUNTER)}],n=JSON.parse(s.netObjects||"{}"),count=null;`
    + `for(var k in g)if(k.toLowerCase()==="huntercount")count=g[k];`
    + `return JSON.stringify({localSpawns:s.localSpawns,dbg:s.localSpawnsDbg,simReady:s.simReady,count:count,probe:p||null,net:Object.keys(n).filter(function(i){return String(n[i]).toLowerCase()===${JSON.stringify(HUNTER)};})});})()`;
  (async () => {
    for (; Date.now() < until; await ctx.sleep(1_000)) {
      const at = new Date().toISOString().slice(11, 23);
      const said = await Promise.all(Object.entries(pages).map(async ([k, c]) => `${k.toUpperCase()} ${await c.eval(ask).catch((e) => String(e.message).split('\n')[0].slice(0, 80))}`));
      ctx.log(`OUTAGE ${at} ${said.join(' | ')}`);
    }
  })().catch(() => {});
  return { back: () => { until = Date.now() + 25_000; } };
}

export default async function run(ctx) {
  if (solSkip('-20,25')(ctx)) return;
  const v = verdicts(ctx, {
    631: 'the five hunters killed together count for both friends',
    632: "a stranger finds all ten frost atronachs of Aesliip's Lair and finishes the count",
    636: 'the hunters a friend counts wait for them through a dropped connection and a relog',
    637: 'each hunter comes off the count of the friend whose script placed it, and both get the stage',
    704: "a follower's hunters stay when the leader leaves the party",
    705: 'the living hunters survive a crash of the simulator',
    889: 'a hunter that came due while the simulator was down stands once it is back',
    890: 'a hunter a friend killed while its owner was away does not stay on the count',
  });
  let a, b = null; // b is null while B is logged out
  const dead = new Set(), stops = {};
  const keep = (c, k) => { stops[k] = keepFull(ctx, c); };
  const release = async (k) => { await stops[k]?.(); delete stops[k]; };
  const see = async (c) => huntersIn(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"')), dead);
  const deaths = (rec) => srvEvents(ctx, 'world.kill', 1e9).filter((e) => String(e.refId).toLowerCase() === rec).length;
  const read = async () => ({ da: await gOf(a, 'huntersdead'), db: b ? await gOf(b, 'huntersdead') : 0, ca: await gOf(a, 'huntercount'), cb: b ? await gOf(b, 'huntercount') : 0 });
  /** Both in the tomb, the hunt neither lost (105) nor left by a death. */
  const inTheHunt = (what) => v.need(what, async () => {
    for (const c of [a, b]) {
      if (!c) continue;
      assert.equal(String(await c.eval('window.omw.state.cell||""')).toLowerCase(), TOMB.toLowerCase(), `${c.name} is not in the tomb (deaths ${srvEvents(ctx, 'player.death', 1e9).filter((e) => e.name === c.name).length})`);
      assert.ok(await stage0(c, QUEST) < 100, `a hunter got out with the totem: ${c.name}'s ${QUEST} is ${await stage0(c, QUEST)} (the scenario was too slow)`);
    }
  });
  /** Living hunters on both screens = the two counts. The last reading is in the error. */
  const balanced = async (what, { min = 0, ms = 60_000 } = {}) => {
    let last = '';
    for (const by = Date.now() + ms; Date.now() < by; await ctx.sleep(1_000)) {
      const n = await read(), nets = await see(a), own = b ? (await see(b)).length : nets.length;
      last = `hunters: A sees ${nets.length}, B sees ${own}; huntercount: A ${n.ca}, B ${n.cb}`;
      if (n.ca >= min && n.cb >= min && nets.length === n.ca + n.cb && own === nets.length) { ctx.log(`  ${what}: ${last}`); return { nets, ...n }; }
    }
    throw new Error(`${what}: the counts and the hunters never agreed (${last})`);
  };
  /** One hunter killed by `by` together; whose huntersdead rose. */
  const strike = async (net, by) => {
    const was = await read(), n0 = deaths(HUNTER);
    for (let i = 0; i < 6 && deaths(HUNTER) === n0; i++) {
      for (const [k, c] of by.entries()) await c.cmd(`hitnet:${net}:${k === by.length - 1 ? 900 : 20}`);
      for (const next = Date.now() + 4_000; Date.now() < next && deaths(HUNTER) === n0;) await ctx.sleep(500);
    }
    assert.ok(deaths(HUNTER) > n0, `the blows on hunter ${net} never killed it`);
    dead.add(net);
    const gain = async () => { const n = await read(); return { a: n.da - was.da, b: n.db - was.db }; };
    for (const next = Date.now() + 8_000; Date.now() < next; await ctx.sleep(500)) { const g = await gain(); if (g.a + g.b > 0) break; }
    await ctx.sleep(2_000); // long enough for the other friend's count to move too, if it does
    const g = await gain();
    ctx.log(`  hunter ${net}: huntersdead A +${g.a}, B +${g.b}`);
    return g;
  };
  /** After a failed check: nobody alive, both counts zero. */
  const mend = async (why) => {
    for (const net of await see(a)) await strike(net, [a]).catch(() => dead.add(net));
    for (const c of [a, b]) { seam(ctx, c, `huntercount = 0 by gvar: (level again after: ${why})`); await c.cmd('gvar:huntercount:0'); }
    await ctx.sleep(3_000);
  };

  await v.play(async () => {
    if (OFF) ctx.log('played with script classes OFF, to compare: a red line says how it is without them');
    try {
      // --- 0. Strangers: two atronachs.
      [a, b] = await v.need('both in the world', () => pairIn(ctx, HUT, TAG, MARKS));
      [maxHp[a.name], maxHp[b.name]] = await v.need('health for the fights', () => Promise.all([toughen(ctx, a, 7), toughen(ctx, b, 7)]));
      keep(a, 'a'); keep(b, 'b');
      let taken = 0;
      await go(ctx, a, ANCHORS, CAVES, AT.caves, "to Aesliip's caverns").then(async () => {
        for (const by = Date.now() + 60_000; Date.now() < by && await gOf(a, 'deaddaedra') < TAKEN; await ctx.sleep(1_500)) await a.cmd(`hitn:${ATRONACH}:900`);
        taken = await gOf(a, 'deaddaedra');
      }).catch((e) => ctx.log(`  A in the caverns: ${e.message}`));
      const takenAt = Date.now();
      ctx.log(`A killed ${taken} of the ten atronachs`);

      // --- 1. The five, together.
      await v.need('one party, both at the hunt', async () => {
        await partyUp(ctx, a, [[b, `${TAG}-b`]]);
        for (const c of [a, b]) await seamStage(ctx, c, QUEST, 10, 'the first dream (s724, s1464)');
        await go(ctx, a, ANCHORS, TOMB, AT.chestA, 'to the totem');
        await go(ctx, b, ANCHORS, TOMB, AT.chestB, 'to the totem');
        for (const c of [a, b]) await c.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(FIRST)}]`, 60_000, `${c.name} sees the first hunters`);
        for (let i = 0, by = Date.now() + 90_000; Date.now() < by && deaths(FIRST) < FIVE; i++) { await (i % 2 ? a : b).cmd(`hitn:${FIRST}:900`); await ctx.sleep(1_200); }
        assert.equal(deaths(FIRST), FIVE, `only ${deaths(FIRST)} of the ${FIVE} first hunters died`);
      });
      if (!await v.beat([631], 'the five', async () => {
        await ctx.sleep(4_000);
        const n = await read();
        assert.deepEqual([n.da, n.db], [FIVE, FIVE], `huntersdead after the five: A ${n.da}, B ${n.db}`);
      })) for (const c of [a, b]) if (await gOf(c, 'huntersdead') < FIVE) { seam(ctx, c, `huntersdead = ${FIVE} by gvar: (631 failed)`); await c.cmd(`gvar:huntersdead:${FIVE}`); }

      // --- 2. One hunter each, struck together.
      if (!await v.beat([637], 'one hunter each, killed together', async () => {
        const { nets } = await balanced('the first of each', { min: 1 });
        for (const net of nets.slice(0, 2)) {
          const g = await strike(net, [a, b]);
          assert.equal(g.a + g.b, 1, `the death of one hunter was counted by A ${g.a} and by B ${g.b}`);
        }
        await balanced('after them');
      })) await mend('637');
      await inTheHunt('the hunt after the first hunters');

      // --- 3. The simulator dies.
      const pre = await balanced('before the crash', { min: 1 }).catch((e) => { v.skip(705, e.message); return null; });
      const watched = watchOutage(ctx, { a, b });
      const { stillMs } = await v.need('the simulator is back', () => restartPeer(ctx, a, { settleMs: 0 })).finally(() => watched.back());
      const post = await read(); // at once: what the counts gained up to here was asked for with nobody to place it
      await ctx.sleep(20_000); // the new peer loads the tomb
      if (pre) {
        await v.beat([705], 'after the crash', async () => {
          await until(ctx, 30_000, `of the hunters ${pre.nets.join(', ')} A sees`, async () => { const now = await see(a); return pre.nets.every((n) => now.includes(n)); });
          const g = await strike(pre.nets[0], [b, a]);
          assert.equal(g.a + g.b, 1, `the death of a hunter from before the crash was counted by A ${g.a} and by B ${g.b}`);
        });
      }
      const due = pre && post.ca + post.cb > pre.ca + pre.cb;
      if (due) { if (!await v.beat([889], `the hunters due in ${Math.round(stillMs / 1000)} s without a simulator`, () => balanced('after the crash'))) await mend('889'); }
      else { v.skip(889, `no hunter came due while the simulator was down (${Math.round(stillMs / 1000)} s; counts ${pre ? pre.ca + pre.cb : '?'} -> ${post.ca + post.cb})`); await balanced('after the crash').catch(() => mend('705')); }
      try { // what each page said through the outage (a refused or an unsent ask is told nowhere else), without the [gpu] lines
        mkdirSync(OUT, { recursive: true });
        for (const [k, c] of [['a', a], ['b', b]]) writeFileSync(join(OUT, `page-${k}.log`), c.logMatches(/^(?!\[log\] \[gpu\])/).join('\n'));
      } catch (e) { ctx.log(`the pages' logs were not kept: ${e.message}`); }
      await inTheHunt('the hunt after the crash');

      // --- 4. B's line drops; then B is gone, and A fights on.
      const mine = await v.need('B has two hunters', () => until(ctx, 90_000, 'B\'s huntercount is', async () => (await gOf(b, 'huntercount')) >= 2)
        .then(() => balanced('before the drop')).catch(async (e) => { ctx.log(`  ${e.message}`); return null; }));
      if (!mine) v.skip(636, 'the hunt was not level before the drop');
      else {
        await v.beat([636], 'after a dropped connection', async () => {
          const id0 = String(await b.eval('window.omw.state.playerId'));
          await b.cmd('netdrop');
          await b.waitFor(`window.omw.state.state === "Joined" && String(window.omw.state.playerId) !== ${JSON.stringify(id0)}`, 90_000, 'B is back on the same page');
          await until(ctx, 30_000, `of the hunters ${mine.nets.join(', ')} B sees`, async () => { const now = await see(b); return mine.nets.every((n) => now.includes(n)); });
        });
      }
      await inTheHunt('the hunt after the drop');
      await go(ctx, b, ANCHORS, TOMB, AT.hall, 'away from the fight, to log out');
      const own = await gOf(b, 'huntercount');
      await release('b');
      const gone = b;
      b = null;
      await gone.close();
      await ctx.sleep(4_000);
      let robbed = false; // A killed one of B's
      if (mine && own >= 2) for (const net of (await see(a)).filter((n) => mine.nets.includes(n))) { if (robbed) break; const g = await strike(net, [a]).catch((e) => { ctx.log(`  ${e.message}`); return null; }); robbed = g?.a === 0; }
      b = await v.need('B is back on a new page', () => joinFresh(ctx, `${TAG}-b`, { ...BOOT, startCell: HUT }));
      keep(b, 'b');
      await inTheHunt('the hunt after the relog');
      if (mine) {
        await v.beat([636], 'after a relog', async () => {
          const left = await until(ctx, 30_000, 'the hunters from before B left, on B\'s screen', async () => { const now = (await see(b)).filter((n) => mine.nets.includes(n)); return now.length > 0 && now; });
          let hers = 0;
          for (const net of left) { hers += (await strike(net, [a, b])).b; if (hers) break; }
          assert.ok(hers > 0, `none of the hunters that waited (${left.join(', ')}) came off B's count`);
        });
      }
      if (robbed) await v.beat([890], 'the one A killed', () => balanced('after the relog'));
      else v.skip(890, `A did not kill one of B's hunters while B was away (B had ${own})`);
      if (!await balanced('before the party ends').then(() => true, () => false)) await mend('the relog');

      // --- 5. The leader leaves.
      await v.need('B has a hunter', () => until(ctx, 60_000, 'B\'s huntercount is', async () => (await gOf(b, 'huntercount')) >= 1));
      await ctx.sleep(4_000); // the one just counted is placed
      await v.need('A leaves the party', async () => { await a.cmd('social:PartyLeave:'); await a.waitFor(partySizeExpr(0), STEP, 'A is still in the party'); });
      await v.beat([704], "B's hunters without the leader", async () => {
        await ctx.sleep(8_000);
        const now = await see(b);
        assert.ok(now.length > 0, `B sees no hunter, with ${await gOf(b, 'huntercount')} on the count`);
        let hers = 0;
        for (const net of now) { hers += (await strike(net, [b]).catch(() => ({ b: 0 }))).b; if (hers) break; }
        assert.ok(hers > 0, "no hunter B sees came off B's count");
      });
      await inTheHunt('the hunt after the party');

      // --- 6. The end of it, each alone.
      await v.beat([637], 'both finish the hunt', async () => {
        for (const by = Date.now() + 240_000; Date.now() < by; await ctx.sleep(1_500)) {
          const [sa, sb] = [await stage0(a, QUEST), await stage0(b, QUEST)];
          if (sa >= 50 && sb >= 50) break;
          const theirs = await see(b), [n1] = theirs, n2 = (await see(a)).find((n) => !theirs.includes(n));
          if (n1 && sb < 50) await strike(n1, [b]).catch((e) => ctx.log(`  ${e.message}`));
          if (n2 && sa < 50) await strike(n2, [a]).catch((e) => ctx.log(`  ${e.message}`));
        }
        const n = await read();
        assert.deepEqual([await stage0(a, QUEST), await stage0(b, QUEST)], [50, 50], `${QUEST} (huntersdead A ${n.da}, B ${n.db}; huntercount A ${n.ca}, B ${n.cb})`);
      });

      // --- 7. B and the atronachs.
      if (taken < 1) v.skip(632, 'A killed no atronach');
      else {
        await ctx.sleep(Math.max(0, takenAt + 150_000 - Date.now())); // 2 game hours are 120 s
        await v.beat([632], "the stranger in Aesliip's Lair", async () => {
          await go(ctx, b, ANCHORS, CAVES, AT.caves, "to Aesliip's caverns");
          assert.equal(await gOf(b, 'deaddaedra'), 0, "A's kills are on B's count");
          for (const by = Date.now() + 120_000; Date.now() < by && await gOf(b, 'deaddaedra') < ATRONACHS; await ctx.sleep(1_500)) await b.cmd(`hitn:${ATRONACH}:900`);
          assert.equal(await gOf(b, 'deaddaedra'), ATRONACHS, `B found ${await gOf(b, 'deaddaedra')} of the ten (A had killed ${taken})`);
          assert.ok(await stageWithin(b, DRAUGR, 80, STEP), `ten dead, and ${DRAUGR} reads ${await stage0(b, DRAUGR)}, not 80`);
        });
      }
      noLuaErrors(a, b);
    } finally { for (const k of Object.keys(stops)) await release(k); }
  });
  ctx.log('PASS: one hunt through a crash, a drop, a relog and a parting, finished by both');
}
