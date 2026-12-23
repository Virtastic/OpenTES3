// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2188: A FRIEND WHO IS HURT TOO FAR AWAY TO BE DRAWN FREEZES YOUR PAGE (findings 1398 and 1511). Past 7,168 units the
// engine hides a body; a hidden body has no box, and the blood of a blow somebody else landed was put at its middle:
// z = -1.4e38. From then on the page's view was no number, and the page never answered again (s131 on fa9f1157).
//   1. CONTROL: B drowns on the sea bed, A stands on the shore 4,700 units off: blood at B's body, A's page lives.
//   2. A goes to 7,400 units and B drowns on: for 30 s A's page answers, draws, and no value is "not a number" (13981).
//   3. B strikes Darvame Hleran three times while A stands 7,600 units from her: the same (13982).
// 1511 is the cause itself: no blood is put at a place that is none, also when the engine's guards save the page.
// Part 3 needs a page that survived part 2; else it is NOT JUDGED.
// Since finding 1512 a friend is drawn past that range: A plays with "far players = 0" (_pagecfg.mjs), as somebody without a
// place is seen in a crowd; a friend who is drawn and drowns 7,400 units off is s131's case. ?tier=mid, for its 7,168 units.
// EXPECTED: FAIL of 13981 and 1511 on fa9f1157; on a build with 1398's guards alone 1511 FAIL, 13981 either way; all PASS
// with the fix of 1511. ASSUMPTION ONLY A REAL RUN CAN CONFIRM: Darvame, who stands still by her silt strider, takes blows
// from B's page (hitn:). RETAIL DATA + managed peer + TEST_HOOKS (snapto:, walk:, sethpbase:, hitn:). Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, STEP, partyUp } from './_phase.mjs';
import { toughen } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { drown, SEABED } from './_death.mjs';
import { verdicts } from './_verdicts.mjs';
import { watchViews } from './_viewwatch.mjs';
import { settingOf, settingsScript } from './_pagecfg.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;
export const HIDDEN = 7_168; // [Game] actors processing range
export const SHORE = { x: -16_064, y: -68_712, z: 260 }; // near B on the sea bed, far from Darvame
export const TOWN = { x: -12_288, y: -69_632, z: 160 }; // far from B: where s131's host stood
export const NPC = 'darvame hleran';
export const NPC_AT = { x: -8_604, y: -70_205, z: 831 };
export const LIVE_MS = 30_000, ANSWER_MS = 10_000;
const NAN = /detected NaN/, REFUSED = /Refused, not a number|Not a number, found by OSG/;
const SPRAY = /OT3-1220 spray (\S+)/;

/** The blood a page's log says it drew: places, a number too large to be one included. */
export const spraysIn = (lines) => lines.map((l) => SPRAY.exec(l)?.[1]).filter(Boolean).map((s) => s.split(',').map(Number));
/** A place in the world: three numbers, none beyond any cell. */
export const isPlace = (p) => p.length === 3 && p.every((n) => Number.isFinite(n) && Math.abs(n) < 1e7);
/** Finding 1511. */
export function bloodInTheWorld(sprays) {
  const bad = sprays.filter((p) => !isPlace(p));
  assert.equal(bad.length, 0, `${bad.length} of ${sprays.length} sprays of blood at a place that is none, the first at ${bad[0]?.map((n) => n.toPrecision(3)).join(', ')}`);
}
/** Finding 1398, one look: `fps` is undefined when the page gave no answer. */
export function pageLives({ fps, nan, s }) {
  assert.ok(fps !== undefined, `A's page gives no answer any more (after ${s} s; "detected NaN" lines: ${nan})`);
  assert.equal(nan, 0, `A's page looked at a value that is not a number (after ${s} s)`);
  assert.ok(fps > 0, `A's page draws no frame (after ${s} s)`);
}

export default async function run(ctx) {
  const v = verdicts(ctx, {
    13981: 'the page lives while a friend out of sight loses health',
    13982: 'the page lives while a person out of sight loses health',
    1511: 'blood is only ever put at a place in the world',
  });
  await v.play(async () => {
    const [a, b] = await v.need('two players in Seyda Neen', () => Promise.all([ctx.launchClient('far-a', '&tier=mid', { ...BOOT, newDocScript: settingsScript([['Game', 'far players', '0']]) }), ctx.launchClient('far-b', '', BOOT)]));
    const views = watchViews([a], ctx); // names who was looking, and cuts the flood off at 300 lines
    try {
      const barsOfB = async () => Number(/^(-?[\d.]+)\//.exec(String(await b.eval('window.omw.state.selfStats||""')))?.[1] ?? NaN);
      const nan = () => a.logMatches(NAN).length;
      const ask = async (t0) => {
        let late;
        const fps = await Promise.race([a.eval('Number(window.__fps||0)').catch(() => undefined), new Promise((r) => { late = setTimeout(() => r(undefined), ANSWER_MS); })]);
        clearTimeout(late);
        return { fps, nan: nan(), s: Math.round((Date.now() - t0) / 1000) };
      };
      /** A's page is asked every second for `ms`; `step` runs in between. */
      const watch = async (ms, step = async () => {}) => {
        const t0 = Date.now(), fps = [];
        do { const k = await ask(t0); pageLives(k); fps.push(k.fps); await step(); await ctx.sleep(1_000); } while (Date.now() - t0 < ms);
        return `${fps.length} answers, ${Math.min(...fps)} to ${Math.max(...fps)} fps`;
      };
      const blood = () => spraysIn(a.logMatches(SPRAY));
      const off = async (c, p) => { const q = JSON.parse(await c.eval('window.omw.state.pose||"null"')); return Math.hypot(q.x - p.x, q.y - p.y); };

      await v.need('A draws nobody past 7,168 units', async () => {
        assert.deepEqual([await settingOf(a, 'far players'), await settingOf(a, 'actors processing range')], ['0', String(HIDDEN)]);
      });
      await v.need('one party, and B with health for two minutes under water', async () => {
        await partyUp(ctx, a, [[b, 'far-b']]); // a person struck by a stranger is another copy of them
        await a.waitFor('Object.keys(JSON.parse(window.omw.state.puppets||"{}")).length > 0', 120_000, 'A sees B');
        await Promise.all([toughen(ctx, b, 5), a.dismissTour(), b.dismissTour()]);
      });
      await v.need('A on the shore, B on the sea bed, and B\'s blood on A\'s screen (the control)', async () => {
        await snapTo(ctx, a, SHORE, { within: 300, what: 'the shore' });
        await drown(b, ctx);
        const near = (p) => isPlace(p) && Math.hypot(p[0] - SEABED.x, p[1] - SEABED.y) < 300;
        for (const until = Date.now() + 90_000; !blood().some(near);) {
          assert.ok(Date.now() < until, `no blood at B's body on A's page in 90 s (B's health ${await barsOfB()}; blood at ${JSON.stringify(blood().slice(-3))})`);
          await ctx.sleep(500);
        }
        pageLives(await ask(Date.now()));
        ctx.log(`control: A ${Math.round(await off(a, SEABED))} units from B, blood at ${blood().find(near).join(',')}, the page lives`);
      });

      // THE FRIEND
      let hp = await barsOfB(), falls = 0;
      const lives = await v.beat([13981], 'B drowning out of A\'s sight', async () => {
        await a.cmd(`snapto:${TOWN.x},${TOWN.y},${TOWN.z}`);
        const said = await watch(LIVE_MS, async () => { const now = await barsOfB(); if (now < hp) falls++; hp = now; });
        const d = await off(a, SEABED);
        assert.ok(d > HIDDEN, `A stood only ${Math.round(d)} units from B: nothing was tested`);
        assert.ok(falls >= 5 && hp > 0, `B lost health ${falls} times and has ${hp}: nothing was tested`);
        ctx.log(`${Math.round(d)} units from B, who lost health ${falls} times: ${said}`);
      });

      // A PERSON
      if (!lives) v.skip(13982, 'A\'s page did not come through the first part');
      else {
        let ready = false;
        try {
          await b.cmd('walk:0,0,0');
          await snapTo(ctx, a, SHORE, { within: 300, what: 'the shore again' });
          await snapTo(ctx, b, { ...NPC_AT, x: NPC_AT.x + 90 }, { within: 300, what: 'Darvame Hleran' });
          const row = `(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(NPC)}]||{})`;
          for (const c of [a, b]) await c.waitFor(`${row}.puppet === true && ${row}.hp > 0`, 2 * STEP, `${c.name} has Darvame, held by the simulator`);
          await a.waitFor(`${row}.far === true`, STEP, 'she is out of A\'s sight');
          ready = true;
        } catch (e) { v.skip(13982, String(e.message).split('\n')[0]); }
        if (ready) await v.beat([13982], 'Darvame struck out of A\'s sight', async () => {
          const hpOn = async (c) => Number(JSON.parse(await c.eval('window.omw.state.actorProbe||"{}"'))[NPC]?.hp);
          let last = await hpOn(a), told = 0, blows = 0, at = 0;
          const said = await watch(LIVE_MS, async () => {
            const now = await hpOn(a);
            if (now < last) told++;
            if (Number.isFinite(now)) last = now;
            if (blows < 6 && Date.now() - at > 3_000) { at = Date.now(); blows++; await b.cmd(`hitn:${NPC}:3`); }
          });
          assert.ok(told >= 2, `A's page heard of ${told} falls of her health after ${blows} blows: nothing was tested`);
          ctx.log(`Darvame's health fell ${told} times on A's page: ${said}`);
        });
      }
      await v.beat([1511], 'every spray on A\'s page', async () => bloodInTheWorld(blood()));
      const refused = a.logMatches(REFUSED);
      ctx.log(`${blood().length} sprays; values the engine refused: ${refused.length}${refused.length ? `, the first: ${refused[0].slice(0, 300)}` : ''}`);
    } finally { await views.stop().catch((e) => ctx.log(`the views could not be told: ${e}`)); }
  });
}
