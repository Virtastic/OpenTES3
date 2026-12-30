// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2149 (OT3-2375): BLOWS THAT COUNT, AND ONE SPELL THAT MUST NOT. One player in Ghorak Manor (Caldera), three findings,
// one VERDICT line each (_verdicts.mjs). What the build before each fix shows:
//   881  A casts Command Creature at Creeper, the merchant every player sells to, and walks off across the floor. He
//        stays where he is. Before: he followed A, and stayed where A left him, for everybody.
//   427  Two mudcrabs pinch A, who strafes left and right all the while: the feet keep moving through every blow.
//        Before: each blow held A still for half a second and more.
//   686  A gives Duma gro-Lag the gold and the book for the shrine of Boethiah, as the quest does. Then A strikes him: the
//        fight starts and he is hurt. Before: every blow of that player on him did nothing, for good.
// "NOTHING WAS TESTED" IS A FAIL: the spell has to reach Creeper on the sim peer; five blows have to cost A health, and the
// feet have to move well without blows; the server must hold the gift, and a sword blow must connect on the peer.
// SEAMS (logged): skills, magicka and health by hook; the crabs by scriptspawn: (what a script's PlaceAtPC sends), killed
// by hitn:; the quest's three result lines by mwscript:, not by clicks in the talk; the way about the manor by snapto:.
// REAL: the cast, the strafe keys, the sword.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: three base steps pay for Command Creature (169 magicka); one of STRAFE has room.
// NEEDS retail data, managed peer, TEST_HOOKS, phase tables. Peer with OT3-1832 and OT3-2134, server with OT3-2115, engine of the
// same build. One client, one start, about 8 minutes. Unrun.
import assert from 'node:assert/strict';
import { closeAll, goodbye } from './_dialogue.mjs';
import { aiProbe } from './_companion.mjs';
import { hasExpr, storedDocs, toughen } from './_journey.mjs';
import { BOOT, RETAIL, STEP, peerLines, realTables, resolveRef, rowOf, srvEvents } from './_phase.mjs';
import { armMelee, focus, poseOf, snapBeside, swingUntil } from './_realfight.mjs';
import { parseHit, readySpell, refusedOn, spellHits } from './_sides.mjs';
import { castAt } from './_spell.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;

export const HOME = 'Caldera, Ghorak Manor', CREEPER = 'scamp_creeper', DUMA = 'duma gro-lag', CRAB = 'mudcrab';
export const COMMAND = 'command creature', COMMAND_COST = 169;
export const AWAY = { x: -295, y: -290, z: 400 }; // Creeper's floor, by a bedroll, 740 u from him
/** The result of Duma's answer to "sculptor" once the player has the gold and the book (server/test/s2149plan.test.ts reads it). */
export const QUEST = 'da_boethiah', STAGE = 60;
export const GIFT = [`Journal "DA_Boethiah" ${STAGE}`, 'AddItem "Gold_001" 2000', 'AddItem "bk_Boethiah\'s Glory_unique" 1'];
const STRAFE = [AWAY, { x: -256, y: -640, z: 160 }, { x: -700, y: -620, z: 400 }];
const [A, D] = [{ key: 'a', code: 'KeyA', keyCode: 65 }, { key: 'd', code: 'KeyD', keyCode: 68 }];
export const WINDOW_MS = 450; // the hold lasted 500 ms after the last report of a stagger
export const MIN_BLOWS = 5, MIN_WALK = 25, MIN_SHARE = 0.4;

/** [t, x, y, health] every 40 ms: what the player's own game says. */
export const SAMPLE = `(function(){ clearInterval(window.__s2149i); var s = window.__s2149 = []; window.__s2149i = setInterval(function(){
  try { var p = JSON.parse(window.omw.state.pose), h = parseFloat(window.omw.state.selfStats); s.push([Math.round(performance.now()), p.x, p.y, h]); } catch (e) {} }, 40); return 1; })()`;
const TAKE = '(function(){ clearInterval(window.__s2149i); return JSON.stringify(window.__s2149 || []); })()';

const median = (list) => { const s = [...list].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : 0; };
/** How far the feet went in the WINDOW_MS from sample i on, or null when the samples end before that. */
function walked(samples, i) {
  let way = 0;
  for (let k = i + 1; k < samples.length; k++) {
    if (samples[k][0] - samples[i][0] > WINDOW_MS) return way;
    way += Math.hypot(samples[k][1] - samples[k - 1][1], samples[k][2] - samples[k - 1][2]);
  }
  return null;
}
/** The way per window without blows, and the way after each blow (a fall of the health). */
export function feet(quiet, struck) {
  const calm = quiet.map((_, i) => walked(quiet, i)).filter((w) => w !== null);
  const blows = struck.map((s, i) => (i > 0 && s[3] < struck[i - 1][3] ? walked(struck, i) : null)).filter((w) => w !== null);
  return { calm: median(calm), blows };
}

/** One judge for each finding: throws what a player would have seen. */
export const JUDGE = {
  881({ reached, refused, casts, moved, ai }) {
    assert.ok(reached > 0, `none of ${casts} casts reached Creeper on the sim peer: nothing was tested`);
    assert.ok(moved < 200, `Creeper went ${Math.round(moved)} u after A, away from his spot`);
    assert.ok(!/active=follow|pkg:follow/i.test(ai), `Creeper follows A: ${ai}`);
    assert.ok(refused >= reached, `${reached} reached Creeper and ${refused} were refused`);
  },
  427({ calm, blows }) {
    assert.ok(calm >= MIN_WALK, `the feet went ${Math.round(calm)} u in ${WINDOW_MS} ms without any blow: nothing was tested`);
    assert.ok(blows.length >= MIN_BLOWS, `only ${blows.length} blow(s) cost A health: nothing was tested`);
    const after = median(blows);
    assert.ok(after >= calm * MIN_SHARE, `the feet stood after a blow: ${Math.round(after)} u in ${WINDOW_MS} ms against ${Math.round(calm)} without (${blows.length} blows)`);
  },
  686({ gift, landed, forked, lost }) {
    assert.ok(gift, 'the server holds no gift on Duma for this character: nothing was tested');
    assert.ok(landed > 0, 'no blow of A connected on the sim peer: nothing was tested');
    assert.ok(forked, `${landed} blow(s) connected and no fight started: they did nothing`);
    assert.ok(lost > 0, 'the fight started and Duma has lost no health');
  },
};
export const CLAIMS = {
  427: 'a blow does not stop the feet of the player who takes it',
  686: 'an NPC who was given a quest item can be fought',
  881: 'nobody leads Creeper away with a spell',
};

/** The gift as the server stores it on this one character, or null. */
export function giftIn(docs, refKey) {
  for (const d of docs) for (const cell of Object.values(d.facts ?? {})) {
    const f = cell?.[refKey];
    if (Number(f?.items?.gold_001) > 0) return f;
  }
  return null;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    const a = await v.need('A stands in the manor', async () => {
      const c = await ctx.launchClient('blow-a', '', { ...BOOT, startCell: HOME });
      await c.dismissTour().catch(() => {});
      await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'the peer holds the manor');
      await c.waitFor('Number(window.omw.state.playerId||0) > 0', STEP, 'A knows its id');
      return c;
    });
    const id = Number(await a.eval('window.omw.state.playerId'));
    const since = (n) => peerLines(ctx).slice(n);
    const snap = async (p) => { await a.cmd(`snapto:${Math.round(p.x)},${Math.round(p.y)},${Math.round(p.z + 8)}`); await ctx.sleep(1_500); };

    // --- 881
    await v.beat([881], 'Command Creature at Creeper', async () => {
      ctx.log('SEAM: the spell is taught, Conjuration is 100, the magicka base goes up in legal steps');
      // The base the sim peer holds, not the one asked for: a step the server refused is asked again.
      const pool = async () => Number(String(await a.eval('window.omw.state.selfMagicka||""')).split('/')[1]) || 0;
      for (let i = 0; i < 6 && await pool() < COMMAND_COST; i++) { if (i) await ctx.sleep(11_000); await readySpell(ctx, a, COMMAND, 'conjuration'); }
      const magicka = await pool();
      assert.ok(magicka >= COMMAND_COST, `A has ${magicka} magicka on the peer, the spell costs ${COMMAND_COST}: nothing was tested`);
      const home = await rowOf(a, CREEPER);
      assert.ok(home && !home.dead, 'Creeper is not here: nothing was tested');
      const mark = peerLines(ctx).length, reached = () => spellHits(since(mark), COMMAND, CREEPER).length;
      let casts = 0;
      for (; casts < 8 && !reached(); casts++) {
        const t = await rowOf(a, CREEPER) ?? home, side = casts * 1.1;
        await snap({ x: t.x + 160 * Math.cos(side), y: t.y + 160 * Math.sin(side), z: t.z });
        await castAt(a, ctx, t);
        await ctx.sleep(1_500);
      }
      await snap(AWAY); // the spell lasts 30 s: a follower is on its way within a few of them
      await ctx.sleep(10_000);
      const now = await rowOf(a, CREEPER);
      assert.ok(now, "Creeper is gone from A's screen");
      const ai = await aiProbe(a, CREEPER).catch((e) => `no answer (${e.message})`);
      const seen = { reached: reached(), refused: refusedOn(since(mark), CREEPER, id), casts, moved: Math.hypot(now.x - home.x, now.y - home.y), ai };
      ctx.log(`Creeper: ${JSON.stringify(seen)}`);
      JUDGE[881](seen);
    }, { ms: 240_000 });
    await a.cmd('stance:none');
    await toughen(ctx, a, 2);

    // --- 427
    await v.beat([427], 'two mudcrabs and a strafing player', async () => {
      await focus(a);
      /** Left and right for `ms`, or until `enough` says so; the samples of that time. */
      const strafe = async (ms, enough = () => false) => {
        await a.eval(SAMPLE);
        for (const until = Date.now() + ms; Date.now() < until && !(await enough());) { await a.keyHold(A, 700); await a.keyHold(D, 700); }
        return JSON.parse(await a.eval(TAKE));
      };
      let quiet = [], best = -1, room = STRAFE[0];
      for (const spot of STRAFE) {
        await snap(spot);
        const s = await strafe(5_000), way = feet(s, []).calm;
        ctx.log(`  strafing at ${spot.x},${spot.y}: ${Math.round(way)} u in ${WINDOW_MS} ms`);
        if (way > best) { best = way; quiet = s; room = spot; }
        if (way >= 2 * MIN_WALK) break;
      }
      await snap(room);
      ctx.log('SEAM: two mudcrabs by scriptspawn:');
      for (let i = 0; i < 2; i++) { await a.cmd(`scriptspawn:${CRAB}`); await ctx.sleep(1_000); }
      await a.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(CRAB)}]`, 30_000, 'the crabs are here: nothing was tested without them');
      const drops = 'window.__s2149.filter(function(s, i, l){ return i > 0 && s[3] < l[i - 1][3]; }).length';
      const struck = await strafe(75_000, async () => Number(await a.eval(drops)) >= 12);
      const seen = feet(quiet, struck);
      ctx.log(`the way in ${WINDOW_MS} ms: ${Math.round(seen.calm)} u without a blow; after each blow ${seen.blows.map(Math.round).join(' ')}`);
      JUDGE[427](seen);
    }, { ms: 200_000 });
    for (let i = 0; i < 12; i++) { // both, wherever they went
      const r = await rowOf(a, CRAB);
      if (!r || (r.dead && i > 5)) break;
      await a.cmd(`hitn:${CRAB}:40`);
      await ctx.sleep(1_000);
    }

    // --- 686
    await v.beat([686], 'the sculptor who took the gold and the book', async () => {
      const duma = await rowOf(a, DUMA), key = resolveRef(DUMA, HOME)?.key;
      assert.ok(duma && !duma.dead && key, `Duma is not here, or not in the tables (${key}): nothing was tested`);
      await snap({ x: duma.x + 80, y: duma.y, z: duma.z });
      await a.cmd(`dlg:${DUMA}`);
      await a.waitFor('JSON.parse(window.omw.state.dialogueLock||"{}").granted === true', STEP, 'Duma talks to A');
      ctx.log("SEAM: the result of Duma's answer, line by line, by mwscript:");
      for (const line of GIFT) await a.cmd(`mwscript:${DUMA}:${line}`);
      await a.waitFor(hasExpr('journalEngine', QUEST, STAGE), STEP, `the journal reads ${QUEST} ${STAGE}`);
      let gift = null;
      for (const until = Date.now() + 45_000; !gift && Date.now() < until; await ctx.sleep(1_500)) gift = giftIn(await storedDocs(ctx), key);
      // The hold given back does not close the talk window, and an open window takes the mouse: 25 swings, no press (r-s2149).
      await goodbye(a).catch(() => {});
      await a.cmd('dlg:release');
      await closeAll(a).catch(() => {});
      await a.waitFor('!/dialogue/i.test(String(window.omw.state.uiMode||""))', 20_000, 'the talk window is closed: nothing was tested behind it');
      ctx.log(`the server's fact on Duma (${key}): ${JSON.stringify(gift)}`);
      const n0 = srvEvents(ctx, 'phase.fork').length, mark = peerLines(ctx).length;
      const forked = () => srvEvents(ctx, 'phase.fork').slice(n0).some((e) => String(e.refId ?? '').toLowerCase() === DUMA || e.refKey === key);
      const hits = () => since(mark).map(parseHit).filter((h) => h && h.ok && h.victim === DUMA && h.by.startsWith('generated:')).length;
      const target = () => rowOf(a, DUMA);
      const hp0 = (await target())?.hp ?? 0;
      if (gift) {
        await focus(a);
        await armMelee(a);
        await snapBeside(ctx, a, await target() ?? duma);
        await swingUntil(ctx, a, target, async () => forked() || hits() >= 4, { budgetMs: 90_000, maxSwings: 25 });
        for (const until = Date.now() + 10_000; !forked() && Date.now() < until;) await ctx.sleep(500);
        if (forked()) await swingUntil(ctx, a, target, async () => { const r = await target(); return !r || r.dead || r.hp < hp0 - 1; }, { budgetMs: 60_000, maxSwings: 20 });
      }
      const end = await target(), seen = { gift, landed: hits(), forked: forked(), lost: end ? (end.dead ? hp0 : hp0 - end.hp) : 0 };
      ctx.log(`Duma: ${JSON.stringify(seen)}, pose of A ${JSON.stringify(await poseOf(a))}`);
      JUDGE[686](seen);
    }, { ms: 300_000 });
    assert.deepEqual(a.luaErrors(), [], 'no Lua error along the way');
  });
  ctx.log('PASS: s2149');
}
