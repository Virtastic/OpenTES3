// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2031: THE ENDS OF THE MAIN QUESTS. One journey (OT3-2375) through findings 690, 692, 693, 694 and 887: two players,
// Dagoth Ur's first form, a relog before the Heart and one after it, and the Clockwork City. One VERDICT line each.
//
// THE RUN, and what the build before each fix would show:
//   1. While A gets strong in Arrille's, B (a new character, TR_SothaSil 20) is killed by the fabricants of the Central
//      Gearworks. 692: B wakes in the Outer Flooded Halls. BEFORE: in Seyda Neen, and no door leads back in.
//   2. A leads a party of two. B strikes dagoth_ur_1 first (a private fight of the party: Fight 40), falls to him and wakes
//      in Seyda Neen; A finishes him. A logs out and in.
//      690: both akula doors stand open for A. BEFORE: 90 and 0 degrees, shut, with nobody left to open them.
//      690: B, who was elsewhere as he fell, walks in beside A and finds them open. BEFORE: shut for B.
//      B leaves the party and comes back alone. 693: Dagoth Ur stands for B. BEFORE: dead for B, who has no kill.
//   3. A destroys the Heart (real swings) and EndGame runs, while B gets strong. A goes out and comes back in with B in the
//      chamber, so the sim peer holds it and refuses the Heart's own Disable; then A logs out and in there.
//      887: no Heart on A's screen, before and after. BEFORE: it stands there after the relog. (If the Heart's script gets a
//      frame with CellChanged before its doOnce 2 comes back, the old build hides it too: only a run can say.)
//   4. The party is over: strangers. A kills the Imperfect and goes. 694: after 2 game hours it stands for B, B kills it and
//      the door lets B through to Sotha Sil. BEFORE: its body for 72 game hours (36 minutes at this scale).
//
// A PARTY FIRST, STRANGERS LAST: 693 needs a shared private fight, 694 the kill of somebody else.
// The friend of 690: since 693 a member who was elsewhere holds no death, so what opens the doors for B is the leader's
// world. Alone, B has Dagoth Ur and shut doors, which is 693.
// SEAMS (logged): stages by hook, the ways by PositionCell, A's and B's killing blows by hitn:, health kept up by sethp:.
// LEFT OUT: a death in Hircine's maze (the same rule, questplace692.test.ts), the statues of 887 (hiddenonce887.test.ts).
// NEEDS: Morrowind.esm + Tribunal.esm, the managed peer, TEST_HOOKS=1, a peer image with the phase tables of finding 887.
// Run on 65b8c54f (24 December): 692 693 694 PASS, 690 red as it must be there, 887 not judged (A was weak again after the relog; mended since, unrun). server/test/s2031plan.test.ts reads every id, place and script line used here from the masters.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, disabledExpr, killUntil, partyUp, probeAll, scriptClassesEnv, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { LONG, STEP, barsOf, cellOf, partySizeExpr, relogFresh, storedDocs, toughen } from './_journey.mjs';
import { closeWindows, snapTo, throughDoor } from './_dayone.mjs';
import { keepFull, maxHp } from './_bm2.mjs';
import { ARRIVAL, CELL as CHAMBER, HEART, PREP_CELL as SHOP, QUEST as DAGOTH, destroyHeart, toughened } from './_heart.mjs';
import { jump, pair, seam, skipped, stageByHook } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES + '\n[time]\nscale = 120\n'; // 2 game hours a minute; a death wakes in Seyda Neen (the harness's point)
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 25 * 60_000;

const TAG = 'heart';
export const CAVERN = 'Dagoth Ur, Facility Cavern', GEARWORKS = 'Sotha Sil, Central Gearworks', HALLS = 'Sotha Sil, Outer Flooded Halls';
export const DOME = 'Sotha Sil, Dome of the Imperfect', BEYOND = 'Sotha Sil, Dome of Sotha Sil';
export const UR1 = 'dagoth_ur_1', BOSS = 'imperfect', BOSS_DOOR = 'door_sotha_imp_door', BOSS_SCRIPT = 'sothaimperfect';
export const SOTHA = 'tr_sothasil', SENT = 20;
/** The akula doors as his death script leaves them, in degrees. */
export const DOORS = { 'akula door a': 135, 'akula door b': 315 };
export const RESET_HOURS = 2;
export const AT = {
  shop: { x: -200, y: 40, z: 140 },
  nearUr1: { x: 4180, y: 3950, z: 14200 }, asideUr1: { x: 4420, y: 3800, z: 14200 }, // s963's two spots
  chamberDoor: { x: 4740, y: 3776, z: 14210 }, // s963's, beside door_dwrv_double00, past the akula doors
  gearworks: { x: 128, y: -648, z: 12432 }, // where the door of the Hall of Delirium sets a player down
  boss: { x: 3904, y: 3900, z: 12300 }, // within 1500 units, where he wakes, and one snap (1024) from the door
  bossDoor: { x: 3904, y: 4880, z: 12310 },
};
/** A static of each cell the run leaves by PositionCell. */
export const VIA = {
  [SHOP.toLowerCase()]: 'in_c_door_arched', [CAVERN.toLowerCase()]: 'furn_6th_platform', [CHAMBER.toLowerCase()]: 'furn_dwrv_well00',
  [GEARWORKS.toLowerCase()]: 'in_sotha_spiral_stair', [HALLS.toLowerCase()]: 'in_sotha_pre_load', [DOME.toLowerCase()]: 'in_sotha_dome00',
  [BEYOND.toLowerCase()]: 'in_sotha_pillars01', '-2,-9': 'ex_common_house_tall_02',
};

/** The whole server log: the default tail slides in a run this long, and a count would fall. */
const evs = (ctx, event) => srvEvents(ctx, event, 1e9);
const lower = (s) => String(s ?? '').toLowerCase();
const inCell = (cell) => `String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(lower(cell))}`;
const deathsOf = (ctx, c) => evs(ctx, 'player.death').filter((e) => e.name === c.name).length;
const gameAbs = async (c) => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"')) || '{}').abs);

/** From wherever `c` stands to `cell` (the ways are not played). */
async function go(ctx, c, cell, at, why) {
  const here = lower(await cellOf(c));
  assert.ok(VIA[here], `${c.name} is in "${here}": no way on from there is known`);
  await jump(ctx, c, VIA[here], cell, at, why);
}
const home = (ctx, c) => go(ctx, c, SHOP, AT.shop, 'the way back is not played');

/** The yaw of the nearest `rec` on this screen, 0..359 degrees, or null. */
async function yawOf(c, rec) {
  await c.eval("window.omw.state.objPose = ''; 1");
  await c.cmd(`objpose:${rec}`);
  await c.waitFor('String(window.omw.state.objPose||"").length > 0', 10_000, 'objpose').catch(() => {});
  const p = String(await c.eval('window.omw.state.objPose||""')).split('|');
  return p.length === 7 ? (Math.round(Number(p[3]) * 180 / Math.PI) + 360) % 360 : null;
}
async function doorsOpen(ctx, c, what) {
  let yaws = {};
  const open = () => Object.entries(DOORS).every(([d, want]) => yaws[d] !== null && Math.abs(yaws[d] - want) <= 5);
  for (const until = Date.now() + STEP; ;) {
    yaws = {};
    for (const d of Object.keys(DOORS)) yaws[d] = await yawOf(c, d);
    if (open() || Date.now() > until) break;
    await ctx.sleep(2_000);
  }
  ctx.log(`${c.name}, ${what}: the doors read ${JSON.stringify(yaws)} degrees (open: ${JSON.stringify(DOORS)})`);
  assert.ok(open(), `${c.name}, ${what}, finds the doors to the Heart shut: ${JSON.stringify(yaws)} degrees, open is ${JSON.stringify(DOORS)}`);
}

/** Waits for a death of `c` beyond `n`, then for its respawn: the cell it wakes in, or null without a death. */
async function diesAndWakes(ctx, c, n, from, ms, prod = async () => {}) {
  for (const until = Date.now() + ms; deathsOf(ctx, c) <= n; await ctx.sleep(1_000)) {
    if (Date.now() > until) return null;
    await prod();
  }
  await c.waitFor(`String(window.omw.state.cell||"") !== "" && !(${inCell(from)})`, LONG, `${c.name} never woke anywhere after dying in "${from}"`);
  await ctx.sleep(3_000);
  return cellOf(c);
}

/** The Imperfect woken by `c` and killed: he is asleep (Fight 0) for 8 s, and a blow before that starts a private fight. */
async function slayBoss(ctx, c) {
  const n = evs(ctx, 'world.script_order').length, forks = evs(ctx, 'phase.fork').length;
  await go(ctx, c, DOME, AT.boss, 'the way through the city is not played');
  await c.waitFor(standingExpr(BOSS), 120_000, `${c.name} finds no Imperfect standing in the Dome`);
  const stop = keepFull(ctx, c);
  try {
    const awake = () => evs(ctx, 'world.script_order').slice(n).some((e) => e.kind === 'aisetting' && lower(e.script) === BOSS_SCRIPT);
    for (const until = Date.now() + 45_000; !awake() && Date.now() < until;) await ctx.sleep(1_000);
    if (!awake()) ctx.log('NOTE: no setfight of his script reached the server in 45 s; struck all the same');
    await ctx.sleep(3_000);
    seam(ctx, c, 'the Imperfect killed by hitn: blows of 400');
    const k = await killUntil(ctx, c, BOSS, { dmg: 400, every: 1_500, budgetMs: 90_000 });
    assert.ok(k.n >= 0, `${c.name} could not kill the Imperfect (${k.how}${k.why ? `: ${k.why}` : ''})`);
    ctx.log(`${c.name} killed the Imperfect in ${k.n} blows (${k.how})`);
  } finally { await stop(); }
  return { private: evs(ctx, 'phase.fork').slice(forks).some((e) => lower(e.refId) === BOSS) };
}

export default async function run(ctx) {
  if (skipped(ctx)) return;
  const v = verdicts(ctx, {
    690: 'the doors Dagoth Ur opens as he falls are open after a relog, and for a friend who was elsewhere',
    692: 'a death in the Clockwork City comes back at its own way in',
    693: 'a friend who fell in the fight and woke elsewhere still has Dagoth Ur to beat',
    694: "after a stranger's kill the Imperfect stands again and the door opens",
    887: 'the destroyed Heart is gone from the chamber, after a relog too',
  });
  /** A step some findings stand on, the rest of the journey does not. */
  const step = async (nums, what, fn) => {
    try { await fn(); return true; } catch (e) {
      for (const n of nums) v.skip(n, `${what}: ${String(e?.message ?? e).split('\n')[0].slice(0, 300)}`);
      return false;
    }
  };
  await v.play(async () => {
    let { a, b, boot } = await v.need('both are in the game', async () => {
      const p = await pair(ctx, TAG, SHOP);
      for (const c of [p.a, p.b]) { await waitClasses(c); await closeWindows(ctx, c).catch(() => {}); }
      return p;
    });
    const errs = [];

    // --- 1. A gets strong; B dies in the Clockwork City.
    const [strong] = await Promise.allSettled([toughened(ctx, a, 'A'), (async () => {
      let woke = null;
      if (await step([692], 'the death in the Gearworks', async () => {
        await stageByHook(ctx, b, SOTHA, SENT, 'Almalexia sends B in; the line is not played');
        const n = deathsOf(ctx, b);
        await go(ctx, b, GEARWORKS, AT.gearworks, 'the flooded halls are not played');
        woke = await diesAndWakes(ctx, b, n, GEARWORKS, 120_000);
        assert.ok(woke !== null, `no fabricant killed B in two minutes (bars ${JSON.stringify(await barsOf(b))})`);
      })) await v.beat([692], 'B wakes in the Clockwork City', async () => {
        assert.equal(lower(woke), lower(HALLS), `B died in the Clockwork City and woke in "${woke}": nothing leads back in`);
      });
      await home(ctx, b);
    })()]);
    await v.need('A is strong enough for Red Mountain', async () => { if (strong.status === 'rejected') throw strong.reason; });
    maxHp[a.name] = (await barsOf(a))?.b ?? 635;

    // --- 2. Dagoth Ur's first form, in a party.
    const forks = evs(ctx, 'phase.fork').length;
    const felled = await step([690, 693], "the fight with Dagoth Ur's first form", async () => {
      await stageByHook(ctx, a, DAGOTH, 5, 'the talk with Dagoth Ur is not played');
      await partyUp(ctx, a, [[b, `${TAG}-b`]]);
      await go(ctx, a, CAVERN, AT.asideUr1, 'the climb through the citadel is not played');
      await go(ctx, b, CAVERN, AT.nearUr1, 'the climb through the citadel is not played');
      for (const c of [a, b]) await c.waitFor(standingExpr(UR1), 180_000, `${c.name} sees no ${UR1}`);
      const n = deathsOf(ctx, b);
      let last = 0;
      const woke = await diesAndWakes(ctx, b, n, CAVERN, 90_000, async () => {
        if (Date.now() - last < 6_000) return;
        last = Date.now();
        await b.cmd(`hitn:${UR1}:5`); // B strikes, A only stands there: it is B he goes for
      });
      if (woke === null) { ctx.log('NOTE: Dagoth Ur did not kill B in 90 s; B walks out of the fight instead (the same rule of 693)'); await home(ctx, b); }
      else ctx.log(`B fell to Dagoth Ur and woke in "${woke}"`);
      assert.ok(evs(ctx, 'phase.fork').slice(forks).some((e) => lower(e.refId) === UR1), `B's blows on ${UR1} started no private fight`);
      const k = await killUntil(ctx, a, UR1, { dmg: 60, budgetMs: 120_000 });
      assert.ok(k.n >= 0, `A could not finish ${UR1} (${k.how}${k.why ? `: ${k.why}` : ''})`);
      ctx.log(`A finished ${UR1} in ${k.n} blow(s), with B elsewhere`);
      await ctx.sleep(8_000); // his script swings the doors for 4.5 s
    });

    if (felled) {
      errs.push(...a.luaErrors());
      a = await v.need('A is back after the relog before the Heart', () => relogFresh(ctx, a, `${TAG}-a`, boot));
      await v.beat([690], 'A after a relog', async () => {
        assert.equal(lower(await cellOf(a)), lower(CAVERN), 'A did not come back in the cavern');
        await doorsOpen(ctx, a, 'back the next day');
        assert.ok(!(await a.eval(standingExpr(UR1))), `${UR1} stands again for A, who beat him`);
      });
      if (await step([690], 'B beside A', async () => {
        await b.waitFor(partySizeExpr(2), STEP, 'the party did not outlast the relog of its leader');
        await go(ctx, b, CAVERN, AT.asideUr1, 'the way back to A is not played');
      })) await v.beat([690], 'B, who was elsewhere, beside A', () => doorsOpen(ctx, b, 'elsewhere as he fell'));
    }

    // --- 3. Strangers from here on. B: Dagoth Ur, then strength. A: the Heart.
    await v.need('B leaves the party', async () => {
      if (await b.eval(partySizeExpr(0))) return;
      await b.cmd('social:PartyLeave:');
      await b.waitFor(partySizeExpr(0), STEP, 'B is still in the party');
    });
    const [bSide, heart] = await Promise.allSettled([(async () => {
      if (lower(await cellOf(b)) !== lower(SHOP)) await home(ctx, b);
      if (felled && await step([693], 'B goes back alone', () => go(ctx, b, CAVERN, AT.asideUr1, 'the climb is not played'))) {
        const away = evs(ctx, 'phase.fork_member_away').some((e) => lower(e.refId) === UR1);
        const stands = await b.waitFor(standingExpr(UR1), LONG, 'he stands').then(() => true, () => false);
        if (stands && !away) v.skip(693, 'he stands for B, but the server never counted B as a member of the fight who was away at its end');
        else await v.beat([693], 'B comes back alone', async () => {
          assert.ok(stands, `${UR1} is gone for B, who fell to him, has no kill and cannot go on (B sees ${JSON.stringify(Object.keys(await probeAll(b)))})`);
        });
        await home(ctx, b);
      }
      maxHp[b.name] = await toughen(ctx, b, 10);
    })(), (async () => {
      if (felled) {
        // The relog put A's health back to what their level can have (players.bases_repaired: 635 -> 90), and dagoth_ur_2 killed them at the Heart
        // (65b8c54f, 24 December). The attributes stayed.
        maxHp[a.name] = await toughen(ctx, a, 10);
        await snapTo(ctx, a, AT.chamberDoor, { what: 'the door to the chamber' });
        await throughDoor(ctx, a, /akulakhan/i, CHAMBER).catch(async (e) => {
          ctx.log(`  A: ${e.message.split('\n')[0]}; PositionCell instead`);
          await go(ctx, a, CHAMBER, ARRIVAL, 'into the chamber after the door failed');
        });
      } else await go(ctx, a, CHAMBER, ARRIVAL, 'the way to the chamber is not played');
      await a.waitFor(standingExpr(HEART), 180_000, 'A sees the Heart');
      await closeWindows(ctx, a).catch(() => {});
      const stop = keepFull(ctx, a);
      try { await destroyHeart(ctx, a, 'A', 0); } finally { await stop(); }
    })()]);
    await v.need('B is ready for the rest', async () => { if (bSide.status === 'rejected') throw bSide.reason; });

    if (heart.status === 'rejected') v.skip(887, `A did not destroy the Heart: ${String(heart.reason?.message ?? heart.reason).split('\n')[0].slice(0, 300)}`);
    else if (await step([887], 'the second visit', async () => {
      await home(ctx, a);
      await go(ctx, b, CHAMBER, ARRIVAL, 'B looks at the chamber, so that the sim peer holds it');
      const stop = keepFull(ctx, b); // dagoth_ur_2 lives in B's world
      try {
        await b.waitFor(standingExpr(HEART), 120_000, "B, who has not struck it, sees the Heart");
        await b.waitFor('String(window.omw.state.authorityHolder||"none") !== "none"', LONG, 'the sim peer holds the chamber');
        await go(ctx, a, CHAMBER, ARRIVAL, 'A looks in once more');
        await v.beat([887], 'A looks in once more', () => a.waitFor(disabledExpr(HEART), LONG, 'the Heart A destroyed still stands there'));
        await ctx.sleep(8_000); // its script's doOnce 2 is filed by the next poll
      } finally { await stop(); }
      await home(ctx, b);
      errs.push(...a.luaErrors());
    })) {
      const kept = (await storedDocs(ctx)).flatMap((d) => Object.entries(d.memberVars ?? {})).filter(([cell]) => lower(cell) === lower(CHAMBER)).map(([, refs]) => refs);
      ctx.log(`the locals the server keeps in the chamber: ${JSON.stringify(kept).slice(0, 400)}`);
      a = await v.need('A is back after the relog after the Heart', () => relogFresh(ctx, a, `${TAG}-a`, boot));
      await v.beat([887], 'A after a relog in the chamber', async () => {
        assert.equal(lower(await cellOf(a)), lower(CHAMBER), 'A did not come back in the chamber');
        await a.waitFor(disabledExpr(HEART), LONG, 'the Heart A destroyed stands in the chamber again after the relog');
        await ctx.sleep(5_000);
        assert.ok(!(await a.eval(standingExpr(HEART))), 'the Heart came back a moment after the relog');
      });
    }

    // --- 4. The Imperfect, by two strangers.
    let killedAt = NaN;
    if (await step([694], "A's kill of the Imperfect", async () => {
      const k = await slayBoss(ctx, a);
      assert.ok(!k.private, "A's fight with the Imperfect was private: nobody else could have lost him");
      killedAt = await gameAbs(a);
      assert.ok(Number.isFinite(killedAt), 'the game clock is not mirrored: the wait cannot be measured');
      await home(ctx, a);
      for (const until = Date.now() + 4 * 60_000; Date.now() < until && !((await gameAbs(b)) >= killedAt + RESET_HOURS + 0.2);) await ctx.sleep(3_000);
      const waited = (await gameAbs(b)) - killedAt;
      assert.ok(waited >= RESET_HOURS + 0.2, `only ${waited.toFixed(2)} game hours passed in 4 minutes`);
      ctx.log(`${waited.toFixed(1)} game hours after A's kill, B goes in`);
    })) await v.beat([694], 'the next player', async () => {
      await slayBoss(ctx, b);
      await snapTo(ctx, b, AT.bossDoor, { cell: DOME, what: 'the door to Sotha Sil' });
      await b.cmd(`activate:${BOSS_DOOR}`);
      await b.waitFor(inCell(BEYOND), LONG, `B killed the Imperfect and the door to "${BEYOND}" does not let B through`);
    });

    errs.push(...a.luaErrors(), ...b.luaErrors());
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  });
  ctx.log('PASS: the ends of the main quests: the doors, the Heart and the Clockwork City hold for both');
}
