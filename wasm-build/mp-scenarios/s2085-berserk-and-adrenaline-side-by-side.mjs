// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2085 (OT3-2394, findings 1121 to 1129): AN ORC'S BERSERK AND A REDGUARD'S ADRENALINE RUSH, SIDE BY SIDE. The bars
// are read on the page (bars:, this engine) and on the sim peer (selfStats, selfMagicka, selfFt: its report).
//   1. The Orc gains two levels in a row (1124: the second one's health is taken at once; 1123: in tenths), learns
//      Almalexia's blessing, spends magicka down to 60% and puts on the Mentor's Ring, Intelligence +10 (1122: the peer
//      does not refill the bar; 1129: the bar moves once).
//   2. Both cast their power, for real. Each picks up what the other dropped (1125: the Fortify stays) and is hit by the
//      other in a duel.
//   3. The Orc logs out and in while Berserk runs: 1121 the share of magicka, 1123 the tenths, 1126 the Fortify counted
//      once, 1127 the blessing counted once. The Redguard stays, so that the end of theirs judges 1125 alone.
//   4. The end of each power: health is what it was less the blow, fatigue is far from zero. The ring comes off.
//   5. The Redguard puts on a cuirass of constant Fortify Health 50, dies in a second duel, respawns, takes it off (1128).
//   6. The Orc casts Absorb Spell Points (touch, 5 to 20 a second for 30 s) at the Redguard, for real, in a third duel. What the
//      Redguard loses on the peer is what the Orc gains there (1786: the page paid it a second time). Judged even when the steps before
//      it failed. A player's spell comes to the page by the same way as an enemy's (combat.lua, avatars.lua effectsAdd, identity.applyPeerEffect).
// SEAMS: applyrace:, levelup: (the level-up window's OK), learnspell:, setmp:, setmpbase:, give:/equip:, hitp: in a duel (the server's
// own path for a blow). The powers are cast with the use key.
// NOT PROVED HERE: the other half of 1786, a death on the page alone (it needs an enemy's strong harm on the last points); Drain Health at a login (1126), a potion instead of a ring, more than one level per rest.
// RETAIL DATA (all three masters) + the managed sim peer + an engine and a peer with 1121-1129 and TEST_HOOKS=1. Unrun.
import assert from 'node:assert/strict';
import { RETAIL, STEP, relog, srvEvents } from './_phase.mjs';
import { twoPlayers, duel } from './_downed.mjs';
import { give, countOf } from './_journey.mjs';
import { markAs, recordUntil } from './_systems.mjs';
import { castAt, prepareCast } from './_spell.mjs';
import { poseOf } from './_dayone.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 17 * 60_000; // about 10 minutes are expected: three boots, a minute of powers, one death, a spell
export const serverRules = `
[content]
enforce = "off"
[rules]
pvp = true
downed = false
respawnDelaySeconds = 5
`;

export const ORC = { race: 'orc', power: 'orc_beserk', health: 20, fatigue: 200 };
export const REDGUARD = { race: 'redguard', power: 'adrenaline rush', health: 25 };
export const BLESSING = { id: 'her_reflected_glory', health: 10 };
export const RING = { id: 'ring_mentor_unique', slot: 12, intelligence: 10 };
export const CUIRASS = { id: 'ebony_cuirass_soscean', slot: 1, health: 50 };
export const ABSORB = { id: 'absorb spell points', cost: 150, pool: 210 };
const THINGS = ['iron dagger', 'chitin dagger']; // what each drops for the other
const MARK_ORC = 2085;

// ---------------------------------------------------------------- the judgements (server/test/scenario2085.test.ts)
const off = (got, want, by, what) => (typeof got === 'number' && Math.abs(got - want) <= by ? null : `${what} is ${got}, not ${want} (within ${by})`);
const all = (...faults) => faults.filter(Boolean).join('; ') || null;
/** Both engines hold health `want`. */
export const health = (now, want, by = 1.5) => all(off(now.page.hp.c, want, by, 'health on the page'), off(now.peer.hp?.c, want, by, 'health on the peer'));
/** Fatigue under a Fortify of `points` still stands at least half of them over the maximum (Berserk also drains Agility,
 *  and the engine scales the whole bar with that). */
export const overFatigue = (now, points) => all(...['page', 'peer'].map((w) => {
  const f = now[w].ft;
  return f && f.c >= f.b + points * 0.5 ? null : `fatigue on the ${w} is ${f?.c} of ${f?.b}: the Fortify's ${points} points are gone`;
}));
/** After the end of a power fatigue is a good part of the maximum. The defect left -40. */
export const rested = (now) => all(...['page', 'peer'].map((w) => {
  const f = now[w].ft;
  return f && f.c >= f.b * 0.4 ? null : `fatigue on the ${w} is ${f?.c} of ${f?.b} after the end`;
}));
/** Magicka is `share` of the maximum the page has now. */
export const magickaShare = (now, share, by = 2) => all(off(now.page.mp.c, share * now.page.mp.b, by, 'magicka on the page'),
  off(now.peer.mp?.c, share * now.page.mp.b, by, 'magicka on the peer'));
/** 1122: the refill. The peer had twice the maximum, so 60% was more than a full bar. */
export const refilled = (now, share) => ((now.peer.mp?.c ?? 0) >= now.page.mp.b * Math.min(0.95, share + 0.25)
  ? `magicka on the peer is ${now.peer.mp.c} of ${now.page.mp.b}: refilled from a share of ${share.toFixed(2)}` : null);
/** 1127 is whole blessings, 1123 the rest of the difference between two maxima. */
export const blessings = (was, is) => (Math.abs(Math.round((is - was) / BLESSING.health)) === 0 ? null
  : `the health maximum went from ${was} to ${is} over one login`);
export const tenths = (was, is) => { const d = is - was, rest = d - Math.round(d / BLESSING.health) * BLESSING.health;
  return Math.abs(rest) < 0.06 ? null : `the health maximum went from ${was} to ${is}: the tenths are lost`; };

/** 1786: over one stretch of the spell the one loses what the other gains. Paid twice it is double. */
export const paidTwice = (lost, gained) => (lost > gained * 1.5 + 5
  ? `the one touched lost ${lost} magicka while the caster gained ${gained}: paid twice` : null);

// ---------------------------------------------------------------- reading
const pair2 = (s) => { const m = /^(-?\d+)\/(-?\d+)$/.exec(String(s ?? '')); return m ? { c: Number(m[1]), b: Number(m[2]) } : null; };
async function read(c) {
  await c.eval("if (window.omw.state) window.omw.state.bars = null; 'cleared';");
  await c.cmd('bars');
  await c.waitFor("typeof window.omw.state.bars === 'string'", 15_000, `${c.name}: the bars: hook answered (an engine without it?)`);
  const s = JSON.parse(await c.eval('JSON.stringify({ bars: window.omw.state.bars, hp: window.omw.state.selfStats, mp: window.omw.state.selfMagicka, ft: window.omw.state.selfFt })'));
  return { page: JSON.parse(s.bars), peer: { hp: pair2(s.hp), mp: pair2(s.mp), ft: pair2(s.ft) } };
}
const bar = (b) => (b ? `${b.c}/${b.b}` : '?');
const say = (r) => ['hp', 'mp', 'ft'].map((k) => `${k} ${bar(r.page[k])} (peer ${bar(r.peer[k])})`).join(', ');
/** Reads until `fault(reading)` is null, at most `ms`; the last reading and its fault. A verdict is never the first look:
 *  the peer reports a moment later than the page. */
async function settle(ctx, c, fault, ms = 12_000) {
  let now, bad;
  for (const until = Date.now() + ms; ;) {
    now = await read(c); bad = fault(now);
    if (!bad || Date.now() >= until) return { now, bad };
    await ctx.sleep(1_000);
  }
}
/** Health settles at `want`; fatigue must never have been near zero in the five seconds after the end, for it comes back
 *  by itself. */
async function ended(ctx, c, want) {
  let low = null, now;
  for (let i = 0; i < 5; i++) { now = await read(c); low ??= rested(now) && `${rested(now)} [${say(now)}]`; await ctx.sleep(1_000); }
  const s = await settle(ctx, c, (n) => health(n, want), 3_000);
  return { now: s.now, bad: all(s.bad, low) };
}
const must = (bad, now) => { if (bad) throw new Error(`${bad} [${say(now)}]`); };
/** The two engines agree on health and fatigue. Magicka has its own verdicts and must not stop the journey. */
const both = (now) => all(off(now.peer.hp?.c, now.page.hp.c, 1.5, 'health on the peer'), off(now.peer.ft?.c, now.page.ft.c, 12, 'fatigue on the peer'));
async function activesOf(c) {
  await c.eval("if (window.omw.state) window.omw.state.actives = null; 'cleared';");
  await c.cmd('actives');
  await c.waitFor("typeof window.omw.state.actives === 'string'", 15_000, `${c.name}: actives answered`);
  return String(await c.eval('window.omw.state.actives')).toLowerCase().split(',');
}
async function untilActive(ctx, c, id, want, ms) {
  let on = !want;
  for (const until = Date.now() + ms; on !== want && Date.now() < until;) { on = (await activesOf(c)).includes(id); if (on !== want) await ctx.sleep(1_000); }
  return on === want;
}

// ---------------------------------------------------------------- doing
async function born(ctx, c, { race }) {
  await c.cmd(`applyrace:${race}:b_n_${race}_m_head_01:b_n_${race}_m_hair_01`);
  await ctx.sleep(1_500);
  await c.eval("if (window.omw.state) window.omw.state.whoami = null; 'cleared';");
  await c.cmd('whoami');
  await c.waitFor("typeof window.omw.state.whoami === 'string'", 15_000, `${c.name}: whoami answered`);
  const who = JSON.parse(await c.eval('window.omw.state.whoami'));
  assert.equal(String(who.race).toLowerCase(), race, `${c.name} is no ${race}`);
}
/** The power, with the use key. It always succeeds and is good for once a day, so a press that took nothing may be repeated. */
async function usePower(ctx, c, id) {
  await c.cmd(`learnspell:${id}`);
  await ctx.sleep(1_000);
  await c.cmd('stance:spell');
  await c.waitFor('window.omw.state.stance === "spell"', 10_000, `${c.name}: the spell stance is up`);
  for (let i = 0; i < 4; i++) {
    await c.cmd('press:500');
    if (await untilActive(ctx, c, id, true, 4_000)) return Date.now();
  }
  throw new Error(`${c.name}: ${id} is not active after four presses of the use key`);
}
const netIds = async (c) => Object.keys(JSON.parse(String(await c.eval('window.omw.state.netObjects||"{}"'))));
async function handOver(ctx, giver, taker, id) {
  const had = await countOf(taker, id), was = new Set(await netIds(taker));
  await giver.cmd(`drop:${id}`);
  let net;
  for (const until = Date.now() + STEP; !net && Date.now() < until;) { net = (await netIds(taker)).find((n) => !was.has(n)); if (!net) await ctx.sleep(500); }
  assert.ok(net, `${taker.name} never saw the ${id} that ${giver.name} dropped`);
  await taker.cmd(`takenet:${net}`);
  for (const until = Date.now() + STEP; ;) {
    if (await countOf(taker, id) > had) return;
    assert.ok(Date.now() < until, `${taker.name} did not get the ${id}`);
    await ctx.sleep(500);
  }
}
/** A blow through the server's own path; what it took, as the peer says. */
async function hit(ctx, from, to, toId, points) {
  const before = (await read(to)).peer.hp.c;
  await from.cmd(`hitp:${toId}:${points}`);
  await to.waitFor(`Number(String(window.omw.state.selfStats||"").split("/")[0]) < ${before}`, 20_000, `${to.name}: the peer reports the blow`);
  await ctx.sleep(1_500);
  const took = before - (await read(to)).peer.hp.c;
  ctx.log(`${from.name} hit ${to.name}: ${before} -> ${before - took}`);
  return took;
}

/** 6. `a` touches `b`. Throws { unjudged } when the spell never ran long enough to be read. */
async function absorbed(ctx, a, b, idB) {
  const not = (why) => Object.assign(new Error(why), { unjudged: true });
  const mp = async (c) => pair2(await c.eval('window.omw.state.selfMagicka')) ?? { c: 0, b: 0 };
  const seen = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(idB))}])`;
  try {
    // The server takes 60 points of a maximum in ten seconds.
    await Promise.all([[a, ABSORB.pool - 60], [b, ABSORB.pool]].map(async ([c, want]) => {
      for (let base = (await mp(c)).b; base < want; base = (await mp(c)).b) {
        const next = Math.min(want, base + 60);
        await c.cmd(`setmpbase:${next}`);
        await c.waitFor(`Number(String(window.omw.state.selfMagicka||"0/0").split("/")[1]) >= ${next - 1}`, 20_000, `${c.name}: the peer has a magicka maximum of ${next}`);
        await ctx.sleep(11_000);
      }
    }));
    await a.waitFor(`!!${seen}`, STEP, 'the Orc sees the Redguard');
    const p = await poseOf(b);
    await a.cmd(`snapto:${Math.round(p.x + 60)},${Math.round(p.y)},${Math.round(p.z + 8)}`);
    await ctx.sleep(2_000);
    await duel(ctx, { a, b }).catch((e) => ctx.log(`no new duel, one may be running still: ${e.message}`));
    await prepareCast(a, ctx, ABSORB.id, 'mysticism');
    await b.cmd(`setmp:${ABSORB.pool}`);
    await b.waitFor(`Number(String(window.omw.state.selfMagicka||"").split("/")[0]) >= ${ABSORB.pool - 5}`, 20_000, 'the Redguard has full magicka on the peer');
  } catch (e) { throw not(String(e?.message ?? e).split('\n')[0]); }
  const full = (await mp(b)).c;
  let running = false;
  for (let i = 0; i < 8 && !running; i++) { // a cast may fail, and a touch may miss
    await castAt(a, ctx, await poseOf(b));
    for (const until = Date.now() + 3_000; !running && Date.now() < until; await ctx.sleep(200)) running = (await mp(b)).c < full - 1;
  }
  if (!running) throw not('eight casts and the Redguard lost no magicka');
  for (const until = Date.now() + 4_000; (await mp(a)).c > ABSORB.pool - 60 && Date.now() < until;) await ctx.sleep(200); // its price is off the Orc's bar
  if ((await mp(a)).c > ABSORB.pool - 60) throw not("the spell's price never left the Orc's bar on the peer");
  await ctx.sleep(1_000); // a page's claim takes up to a second: from here on both ways are under way
  const both2 = async () => { const [x, y] = await Promise.all([mp(a), mp(b)]); return { a: x.c, max: x.b, b: y.c }; };
  const from = await both2(), t0 = Date.now();
  let to = from;
  while (Date.now() - t0 < 8_000) { // neither bar may meet its end within the stretch
    await ctx.sleep(300);
    const now = await both2();
    if (now.b < 8 || now.a > now.max - 8) break;
    to = now;
  }
  const lost = from.b - to.b, gained = to.a - from.a;
  ctx.log(`Absorb Spell Points on the peer: the Redguard ${from.b} -> ${to.b} (lost ${lost}), the Orc ${from.a} -> ${to.a} of ${to.max} (gained ${gained})`);
  if (gained < 15) throw not(`the Orc gained only ${gained} in the stretch that was read: nothing to compare with`);
  const bad = paidTwice(lost, gained);
  if (bad) throw new Error(bad);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, {
    1121: 'a login under Fortify Intelligence keeps the share of magicka',
    1122: 'a change of Intelligence does not refill magicka',
    1123: 'the health of a level-up keeps its tenths over a login',
    1124: 'the health of a second level-up within ten seconds is taken',
    1125: 'a Fortify of health and fatigue survives a pick-up and ends with what was there before it',
    1126: 'a login under a running Fortify counts its points once',
    1127: "Almalexia's blessing counts once over a login",
    1128: 'a respawn under a worn Fortify Health keeps its points, and taking it off does not kill',
    1129: 'a change of Intelligence moves magicka once',
    1786: "an enemy's Absorb Magicka is paid once",
  });
  await v.play(async () => {
    let { a, b, idA, idB } = await v.need('both in Seyda Neen', () => twoPlayers(ctx, 'orc', 'redguard'));
    try { await journey(); } finally { // 1786 is judged whatever became of the rest
      try { await absorbed(ctx, a, b, idB); v.ok(1786, 'Absorb Spell Points in a duel'); } catch (e) {
        const why = String(e?.message ?? e).split('\n')[0];
        if (e?.unjudged) v.skip(1786, why); else v.fail(1786, why);
      }
    }
    async function journey() {
    let lap = Date.now();
    const time = (what) => { ctx.log(`-- ${what}: ${Math.round((Date.now() - lap) / 1000)} s`); lap = Date.now(); };

    // ---------------- 1. the characters
    await v.need('an Orc and a Redguard', async () => {
      for (const c of [a, b]) {
        await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, `${c.name} is settled`);
        await c.dismissTour(3_000).catch(() => {});
        await c.waitFor('window.omw.state.pvp === "true"', STEP, `${c.name}: PvP is on (the blows are a duel's)`);
      }
      await Promise.all([born(ctx, a, ORC), born(ctx, b, REDGUARD)]);
      await markAs(a, MARK_ORC);
      await Promise.all([give(ctx, a, THINGS[0]), give(ctx, b, THINGS[1])]);
      await ctx.sleep(11_000); // creation's own change of the health maximum is out of the server's ten seconds
      for (const c of [a, b]) { const s = await settle(ctx, c, both, 20_000); must(s.bad, s.now); ctx.log(`${c.name} at the start: ${say(s.now)}`); }
    });
    time('the characters');

    // ---------------- two level-ups in a row (1124)
    const refusals = () => srvEvents(ctx, 'state.implausible_gain').filter((e) => e.kind === 'base_step').length;
    const level0 = await read(a), refused0 = refusals();
    await v.need('two level-ups', async () => {
      for (let i = 0; i < 2; i++) { await a.cmd('levelup:strength,endurance,willpower'); await ctx.sleep(1_500); }
      const now = await read(a);
      assert.ok(now.page.hp.b >= level0.page.hp.b + 4, `two level-ups gave the page ${level0.page.hp.b} -> ${now.page.hp.b} health`);
    });
    await v.beat([1124], 'two level-ups, 1.5 s apart', async () => {
      // 7 s: the client says a refused maximum again after 11 s, and that one was taken.
      const s = await settle(ctx, a, (n) => off(n.peer.hp?.b, n.page.hp.b, 0.6, 'the maximum on the peer'), 7_000);
      must(s.bad, s.now);
      assert.equal(refusals() - refused0, 0, 'the server refused a health maximum (base_step)');
      ctx.log(`two levels: ${level0.page.hp.b} -> ${s.now.page.hp.b}`);
    });

    // ---------------- the blessing, the ring (1122, 1129)
    let share = 0.6;
    await v.need("Almalexia's blessing and 60% of the magicka", async () => {
      const was = (await read(a)).page;
      await a.cmd(`learnspell:${BLESSING.id}`);
      await a.cmd(`setmp:${Math.round(was.mp.b * share)}`);
      const s = await settle(ctx, a, (n) => all(off(n.page.hp.b, was.hp.b + BLESSING.health, 0.06, 'the maximum with the blessing'),
        off(n.peer.hp?.b, n.page.hp.b, 0.6, 'the maximum on the peer'), off(n.page.mp.c, was.mp.b * share, 1, 'magicka on the page'),
        off(n.peer.mp?.c, n.page.mp.c, 1.5, 'magicka on the peer'), both(n)), 25_000);
      must(s.bad, s.now);
      share = s.now.page.mp.c / s.now.page.mp.b;
      await a.cmd(`equip:${RING.id}:${RING.slot}`);
      await ctx.sleep(4_000);
      const on = await read(a);
      assert.ok(on.page.mp.b > s.now.page.mp.b + 5, `the ring did not raise the magicka maximum (${s.now.page.mp.b} -> ${on.page.mp.b}): is it on?`);
      ctx.log(`the ring goes on: ${say(s.now)} -> ${say(on)}`);
    });
    const judgeMagicka = async (what) => {
      const s = await settle(ctx, a, (n) => all(refilled(n, share), magickaShare(n, share)), 6_000);
      const full = refilled(s.now, share);
      await v.beat([1122], what, () => must(full, s.now));
      if (full) v.skip(1129, `${what}: the refill hides it`);
      else await v.beat([1129], what, () => must(s.bad, s.now));
    };
    await judgeMagicka('the ring goes on');
    time('levels, blessing, ring');

    // ---------------- 2. the powers, the pick-ups, the blows
    const rest = (n) => all(both(n), n.page.ft.c >= n.page.ft.b - 1 ? null : 'fatigue is not full yet');
    let before = {}, took = {};
    await v.need('the two powers', async () => {
      for (const [k, c] of [['a', a], ['b', b]]) { const s = await settle(ctx, c, rest, 40_000); must(s.bad, s.now); before[k] = s.now; ctx.log(`${c.name} before: ${say(s.now)}`); }
      await Promise.all([usePower(ctx, a, ORC.power), usePower(ctx, b, REDGUARD.power)]);
      for (const [k, c, p] of [['a', a, ORC], ['b', b, REDGUARD]]) {
        const s = await settle(ctx, c, (n) => health(n, before[k].page.hp.c + p.health), 8_000);
        must(s.bad, s.now); ctx.log(`${c.name} with ${p.power}: ${say(s.now)}`);
      }
    });
    await v.need('each picks up what the other dropped', async () => { await handOver(ctx, b, a, THINGS[1]); await handOver(ctx, a, b, THINGS[0]); });
    await ctx.sleep(3_500); // the peer writes the record to its body on a change, and reports every 3 s at the latest
    await v.beat([1125], 'the pick-up under a Fortify', async () => {
      const x = await read(a), y = await read(b);
      ctx.log(`after the pick-ups: orc ${say(x)}; redguard ${say(y)}`);
      must(all(health(x, before.a.page.hp.c + ORC.health), overFatigue(x, ORC.fatigue)), x);
      must(health(y, before.b.page.hp.c + REDGUARD.health), y);
    });
    await v.need('a blow for each', async () => {
      await duel(ctx, { a, b });
      took.b = await hit(ctx, a, b, idB, 8);
      took.a = await hit(ctx, b, a, idA, 8);
    });
    time('the powers, the pick-ups, the blows');

    // ---------------- 3. the Orc relogs; the Redguard's power ends meanwhile
    let left;
    await v.need("the Orc's record before the logout", async () => {
      assert.ok((await activesOf(a)).includes(ORC.power), 'Berserk ended before the logout: the steps before took a minute');
      left = await read(a);
      const d = await recordUntil(ctx, MARK_ORC, (r) => Math.abs(Number(r?.stats?.dynamic?.hp?.c) - left.page.hp.c) < 1.5, 8_000);
      ctx.log(`the Orc logs out with ${say(left)}; the record: ${JSON.stringify(d?.stats?.dynamic)}`);
    });
    const redguardEnds = v.beat([1125], "the end of the Redguard's power", async () => {
      assert.ok(await untilActive(ctx, b, REDGUARD.power, false, 90_000), 'Adrenaline Rush still runs after 90 s');
      const s = await ended(ctx, b, before.b.page.hp.c - took.b);
      ctx.log(`the Redguard's power has ended: ${say(s.now)}`);
      must(s.bad, s.now);
    });
    // The Orc's login is judged first: Berserk runs on. A failed login still waits for the Redguard's verdict.
    await v.need('the Orc is back', async () => {
      a = await relog(ctx, a, 'orc');
      await a.waitFor('String(window.omw.state.baselineReady||"") === "1"', 120_000, 'the Orc is settled again');
      await a.waitFor('String(window.omw.state.selfStats||"").indexOf("/") > 0', 120_000, 'the peer reports the Orc again');
    }).catch(async (e) => { await redguardEnds; throw e; });
    const runs = await untilActive(ctx, a, ORC.power, true, 10_000);
    let counted = false;
    if (!runs) v.skip(1126, 'Berserk did not come back with the character: too little of it was left, or finding 312');
    else {
      // A maximum that 1127 or 1123 moved takes the health with it: that is theirs, not 1126's.
      const s = await settle(ctx, a, (n) => all(health(n, left.page.hp.c + n.page.hp.b - left.page.hp.b),
        ...['page', 'peer'].map((w) => off(n[w].ft?.c, left[w].ft?.c, 90, `fatigue on the ${w}`))), 6_000);
      ctx.log(`the Orc is back under Berserk: ${say(s.now)}`);
      if (!(await activesOf(a)).includes(ORC.power)) v.skip(1126, 'Berserk ran out while the login was read');
      else counted = await v.beat([1126], 'the login under Berserk', () => must(s.bad, s.now));
    }
    // Against what each engine had before the logout, whatever 1122 and 1129 made of it. The maximum is the same: the ring is on.
    const kept = (n) => all(...['page', 'peer'].map((w) => off(n[w].mp?.c, left[w].mp?.c, 2, `magicka on the ${w}`)));
    const fresh = await settle(ctx, a, (n) => all(off(n.page.hp.b, left.page.hp.b, 0.06, 'the maximum'), kept(n)), 6_000);
    ctx.log(`the Orc is back: ${say(fresh.now)}`);
    await v.beat([1127], 'the login with the blessing', () => must(blessings(left.page.hp.b, fresh.now.page.hp.b), fresh.now));
    await v.beat([1123], 'the login after two level-ups', () => must(tenths(left.page.hp.b, fresh.now.page.hp.b), fresh.now));
    await v.beat([1121], 'the login with the ring on', () => must(kept(fresh.now), fresh.now));
    time('the relog');

    // ---------------- 4. the end of Berserk; the ring comes off
    if (counted) {
      await v.beat([1125, 1126], 'the end of Berserk after the login', async () => {
        assert.ok(await untilActive(ctx, a, ORC.power, false, 75_000), 'Berserk still runs 75 s after the login');
        const s = await ended(ctx, a, before.a.page.hp.c - took.a + fresh.now.page.hp.b - left.page.hp.b);
        ctx.log(`Berserk has ended: ${say(s.now)}`);
        must(s.bad, s.now);
      });
    }
    await redguardEnds; // it ran beside the Orc's; a beat never throws
    const worn = await read(a);
    share = worn.page.mp.c / worn.page.mp.b; // what 1121 left; its own fault is not counted twice
    await a.cmd(`unequip:${RING.slot}`);
    await ctx.sleep(4_000);
    const bare = await read(a);
    ctx.log(`the ring comes off: ${say(worn)} -> ${say(bare)}`);
    if (bare.page.mp.b < worn.page.mp.b - 5) await judgeMagicka('the ring comes off');
    else { v.skip(1122, 'the ring did not come off'); v.skip(1129, 'the ring did not come off'); }
    time('the end of Berserk, the ring');

    // ---------------- 5. a death under a worn Fortify Health (1128)
    const plain = await read(b);
    await v.need('the cuirass and the death', async () => {
      await b.cmd(`equip:${CUIRASS.id}:${CUIRASS.slot}`);
      const s = await settle(ctx, b, (n) => health(n, plain.page.hp.c + CUIRASS.health), 15_000);
      must(s.bad, s.now);
      await a.waitFor(`Object.keys(JSON.parse(window.omw.state.puppets||"{}")).includes(String(${idB}))`, STEP, 'the Orc sees the Redguard');
      await duel(ctx, { a, b });
      const sent = srvEvents(ctx, 'respawn.sent').length;
      await a.cmd(`hitp:${idB}:500`);
      for (const until = Date.now() + 60_000; srvEvents(ctx, 'respawn.sent').length === sent;) {
        assert.ok(Date.now() < until, 'the Redguard was not respawned within 60 s of the blow');
        await ctx.sleep(500);
      }
      await b.waitFor('(function(){var w=JSON.parse(window.omw.state.deathWait||"{}");return w.waiting!==true&&Number(window.omw.state.hp||"0")>0;})()', 40_000, 'the Redguard is up again');
    });
    await v.beat([1128], 'the respawn with the cuirass on, and off with it', async () => {
      // A death in a duel is never weakened (respawn.ts): the bars are full.
      const s = await settle(ctx, b, (n) => health(n, n.page.hp.b + CUIRASS.health, 2), 10_000);
      ctx.log(`the Redguard is up: ${say(s.now)}`);
      const fault = s.bad;
      await b.cmd(`unequip:${CUIRASS.slot}`);
      await ctx.sleep(4_000);
      const e = await settle(ctx, b, (n) => health(n, n.page.hp.b, 2), 6_000);
      ctx.log(`the cuirass comes off: ${say(e.now)}`);
      must(all(fault, e.bad), e.now);
    });
    time('the death');
    }
    for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, `${c.name}: Lua errors:\n${c.luaErrors().join('\n')}`);
  });
}
