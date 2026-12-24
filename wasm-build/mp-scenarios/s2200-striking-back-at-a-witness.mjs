// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2200: STRIKING BACK AT A WITNESS (findings 1615 and 1616, OT3-2810, OT3-2811). Both found by reading, neither ever seen in a run.
// Arrille's Tradehouse: Arrille and Tolvise Othralen (Alarm 100, Fight 30, not respawning) attack a thief (s654 saw both do it).
//   1. (1616) B steals and is attacked. B strikes nobody; B's scamp strikes back. The blow must open B's private fight: A, who did nothing,
//      sees the witness stand unhurt the whole time, the server counts no death for everybody, and B's bounty stays what the theft made it.
//      Before: the scamp's blow landed on the body everybody shares, and the trader of Seyda Neen lay dead for all.
//   2. (1615) A steals and is attacked, then strikes back once, for 1 health. That opens A's private fight and A's bounty stays the theft's.
//      Before: 40 gold more, an assault, reported by the witness who had begun it.
// Both parts are run, and each gives its own verdict line. NOT JUDGED (red) when nobody attacks, or the scamp strikes nobody within two minutes.
// HOOKS: takeowned (the hand's own take), learnspell / the cast key, sethpbase: and sethp: (both kept alive), hitn: (A's one blow).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: the scamp meets a witness and not only Arrille's summoned skeleton; a second owned item is in reach
// for A. Retail data + managed peer (C++ and Lua of 1265986ec). Two clients, about 7 minutes, estimated. Unrun at commit time.
import assert from 'node:assert/strict';
import { aiProbe } from './_companion.mjs';
import { toughen } from './_journey.mjs';
import { RETAIL, STEP, peerLines, probeAll, srvEvents } from './_phase.mjs';
import { pairIn } from './_solstheim.mjs';
import { SUMMON_SCAMP, prepareCast } from './_spell.mjs';
import { keepAlive } from './s654-arrest-files-stolen-goods.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 14 * 60_000;
export const serverRules = '\n[rules]\nrespawnCellKey = ""\n';
export const SHOP = "Seyda Neen, Arrille's Tradehouse";
export const WITNESSES = ['arrille', 'tolvise othralen'];
const SCAMP_MS = 120_000, SETTLE_MS = 10_000;

/** Finding 1616: what A saw of the witnesses ({ rec: { first, low, dead } }), the private fights B's side opened, deaths for all, B's bounty. */
export function judgeCreature({ seen, forks, sharedDeaths, bounty }) {
  const bad = [];
  for (const [rec, s] of Object.entries(seen)) {
    if (s.dead) bad.push(`${rec} lies dead for A, who did nothing`);
    else if (s.low < s.first - 0.5) bad.push(`${rec} lost health for A, who did nothing: ${s.first} -> ${s.low}`);
  }
  if (sharedDeaths) bad.push(`${sharedDeaths} death(s) counted for everybody`);
  if (!bad.length && !forks) return { judged: false, why: 'B\'s scamp struck no witness: no private fight opened and nobody lost health' };
  if (bounty[1] !== bounty[0]) bad.push(`B's bounty went from ${bounty[0]} to ${bounty[1]} for a blow of the scamp's`);
  return { judged: true, pass: !bad.length, why: bad.join('; ') };
}

/** Finding 1615: one blow at somebody who fights A already. `died`: A's death between the attack and the blow. It ends every fight with A
 *  (OT3-788), so a blow after it is an assault and says nothing of 1615 (the run on 60271e3a: dead at 06:06:59.2, the blow at 06:07:00.8). */
export function judgeSelf({ forks, bounty, died = false }) {
  if (died) return { judged: false, why: 'A died before the blow, which ended the fight' };
  if (!forks) return { judged: false, why: 'A\'s blow opened no private fight' };
  return { judged: true, pass: bounty[1] === bounty[0], why: bounty[1] === bounty[0] ? '' : `A's bounty went from ${bounty[0]} to ${bounty[1]} for striking back` };
}

/** Did A die before the blow, or so close to it that nobody can say? The simulator knows a death first; the server's player.death followed it
 *  by 130 ms on 36aaf16f6 (dead there at 45.151, the blow played at 45.157, the fight's note at 45.215, player.death at 45.281). */
export const DEATH_LATE_MS = 1_000;
export const diedBeforeBlow = (deaths, fork) => deaths.some((e) => !fork || Date.parse(e.ts) <= Date.parse(fork.ts) + DEATH_LATE_MS);

const bountyOf = async (c) => Number(await c.eval('window.omw.state.bounty||"0"') || 0);

/** `c` steals the nearest owned thing and is attacked: { who, bounty, deaths }. */
async function stealAndBeAttacked(ctx, c, deathsOf = () => 0) {
  const deaths = deathsOf();
  await c.eval('window.omw.state.takeOwned = ""; 1');
  await c.cmd('takeowned');
  await c.waitFor('String(window.omw.state.takeOwned||"") !== ""', STEP, `${c.name} picked something to steal`);
  const what = String(await c.eval('window.omw.state.takeOwned'));
  assert.ok(!what.startsWith('none'), `NOT JUDGED: nothing owned within ${c.name}'s reach: ${what}`);
  await c.waitFor('Number(window.omw.state.bounty||"0") > 0', 60_000, `${c.name} is wanted for ${what}`);
  for (const until = Date.now() + 60_000; Date.now() < until; await ctx.sleep(1_000)) {
    for (const who of WITNESSES) {
      if (/pkg:combat/i.test(await aiProbe(c, who).catch(() => ''))) {
        const bounty = await bountyOf(c);
        ctx.log(`${c.name} stole ${what}: bounty ${bounty}, attacked by ${who}`);
        return { who, bounty, deaths };
      }
    }
  }
  throw new Error(`NOT JUDGED: nobody attacked ${c.name} within 60 s of the theft of ${what}`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const [a, b] = await pairIn(ctx, SHOP, 'back', [2200, 2201]);
  const id = async (c) => Number(await c.eval('window.omw.state.playerId||0'));
  const forksOf = (pid) => srvEvents(ctx, 'phase.fork').filter((e) => Number(e.attacker) === pid && WITNESSES.includes(String(e.refId).toLowerCase()));
  const sharedDeaths = () => srvEvents(ctx, 'world.kill').filter((e) => WITNESSES.includes(String(e.refId).toLowerCase())).length;
  const [aId, bId] = [await id(a), await id(b)];
  assert.ok(aId > 0 && bId > 0, 'both have a player id');
  for (const c of [a, b]) assert.equal(await bountyOf(c), 0, `${c.name} starts clean`);
  await prepareCast(b, ctx, SUMMON_SCAMP, 'conjuration');
  // Arrille reads Drathis' Winter Guest: its cold killed both within a second at 35 health (36aaf16f6), faster than keepAlive looks.
  await Promise.all([a, b].map((c) => toughen(ctx, c, 4)));
  const stops = [keepAlive(ctx, a), keepAlive(ctx, b)];
  const verdicts = [];
  try {
    // --- 1. B's scamp strikes back.
    const seen = {};
    const look = async () => {
      const p = await probeAll(a);
      for (const rec of WITNESSES) {
        const r = p[rec];
        if (!r) continue;
        const s = (seen[rec] ??= { first: r.hp, low: r.hp, dead: false });
        s.low = Math.min(s.low, r.hp); s.dead ||= r.dead === true;
      }
    };
    await look();
    assert.ok(Object.keys(seen).length, `NOT JUDGED: A sees neither ${WITNESSES.join(' nor ')}`);
    const theft = await stealAndBeAttacked(ctx, b);
    const scamp = async () => Object.entries(await probeAll(b)).some(([k, r]) => /scamp/i.test(k) && r && r.dead !== true);
    let casts = 0;
    for (const until = Date.now() + SCAMP_MS; Date.now() < until && !forksOf(bId).length && !sharedDeaths();) {
      if (!(await scamp()) && casts < 12) {
        casts++;
        if (b.mpPool) await b.cmd(`setmp:${b.mpPool}`);
        await b.cmd('stance:spell');
        await b.cmd('press:500');
        await ctx.sleep(4_000);
      }
      await look();
      await ctx.sleep(1_000);
    }
    for (const until = Date.now() + SETTLE_MS; Date.now() < until; await ctx.sleep(1_000)) await look();
    const one = judgeCreature({ seen, forks: forksOf(bId).length, sharedDeaths: sharedDeaths(), bounty: [theft.bounty, await bountyOf(b)] });
    ctx.log(`B cast ${casts} time(s); private fights ${JSON.stringify(forksOf(bId).map((e) => e.refId))}; A saw ${JSON.stringify(seen)}`);
    verdicts.push(['1616', one]);

    // --- 2. A strikes back.
    const deathsOf = () => srvEvents(ctx, 'player.death').filter((e) => Number(e.id) === aId);
    let back, died = true;
    for (let n = 1; n <= 3 && died; n++) { // a death on the way ends the fight: another theft, another try
      back = await stealAndBeAttacked(ctx, a, () => deathsOf().length);
      if (deathsOf().length > back.deaths) { ctx.log(`A died before the blow (try ${n})`); continue; }
      await a.cmd(`hitn:${back.who}:1`);
      for (const until = Date.now() + STEP; Date.now() < until && !forksOf(aId).length;) await ctx.sleep(500);
      const fork = forksOf(aId)[0];
      if (fork) await ctx.sleep(DEATH_LATE_MS + 1_000); // a death of the same moment is told a little later
      died = diedBeforeBlow(deathsOf().slice(back.deaths), fork);
      if (fork) break; // a second blow would strike the copy
    }
    await ctx.sleep(SETTLE_MS);
    verdicts.push(['1615', judgeSelf({ forks: forksOf(aId).length, bounty: [back.bounty, await bountyOf(a)], died })]);
  } finally {
    for (const stop of stops) { const kept = await stop(); if (kept) ctx.log(kept); }
    for (const [n, v] of verdicts) ctx.log(`FINDING ${n}: ${!v.judged ? 'NOT JUDGED' : v.pass ? 'PASS' : 'FAIL'}${v.why ? `: ${v.why}` : ''}`);
  }
  const bad = verdicts.filter(([, v]) => !v.judged || !v.pass);
  if (bad.length) ctx.log(`peer, on crimes and private fights:\n    ${peerLines(ctx).filter((l) => /fork assault|remembers a crime|withheld/i.test(l)).slice(-12).join('\n    ') || 'nothing'}`);
  assert.deepEqual(bad.map(([n, v]) => `${n}: ${v.why}`), []);
  for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  ctx.log('PASS: who strikes back at a witness, by hand or by a summon, has begun nothing and takes the witness from nobody');
}
