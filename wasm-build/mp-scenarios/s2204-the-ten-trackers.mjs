// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2204: THE TEN SKAAL TRACKERS (BM_BearHunt2 10 -> 30, OT3-2308), the one fight of the main lines nothing played: s1462 sets the 30 by hook.
// weretrackerScript (on a marker in -22,23) counts the three trackers that stand there once the quest is at 10, and while the player is a
// werewolf it places another every 25 s when fewer than three stand, until ten are dead. Each tracker's own script adds one to `trackersdead`
// and takes one off `trackercount`; the stage 30 comes at ten dead and a count of EXACTLY zero.
//   1. A werewolf at stage 10 comes to the marker. The three trackers of the start are there.
//   2. Two of them are killed. The third is killed and the page is reloaded before the count has moved.
//      VERDICT 1459  the login does not count three trackers anew
//   3. Back in the woods, a werewolf again, the player kills whoever comes.
//      VERDICT 1555  the hunt ends: BM_BearHunt2 30, trackercount 0 on the page and in the record, and trackersdead read 10 or more by itself.
// NOT JUDGED (red): for 1459 a count that never came down to one before the reload; for 1555 a count that had moved before the page was gone,
// or a tracker the server never owed (a late report counted it). The number of real deaths is logged beside trackersdead.
// [sharing] scriptClasses is ON (SCRIPT_CLASSES_RULES). The three of the start, and the Spirit Bear beside them, are hidden until their quest
// begins only with finding 1570 (OT3-2776) in the server image: here the quest has begun, the bear is left alone (s1462 kills it).
// SEAMS (logged): stage 10 (s1464 dreams it), the shape (mwscript: BecomeWerewolf, after the reload too), the trip (Position), toughen, health
// kept up; hitn: blows of 900, so what a claw does is not judged. PCWerewolf is not set: no dawn turns this wolf back, whatever the hour.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: hitn: strikes in that shape (s1885 does it too); the trackers walk to the player's place, where their
// script sends them. About 8 minutes, estimated. RETAIL DATA (with Bloodmoon) + managed peer + TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { keepFull, maxHp, stage0 } from './_bm2.mjs';
import { go } from './_daedric.mjs';
import { mirror, reloadPage, toughen } from './_journey.mjs';
import { BOOT, SCRIPT_CLASSES_RULES, STEP, scriptClassesEnv, srvEvents } from './_phase.mjs';
import { SOL_ANCH, solSkip } from './_solsplay.mjs';
import { gOf, seam, seamStage } from './_solstheim.mjs';
import { MARKS, runLine, stored, storedGlobal } from './_trib.mjs';
import { MARK } from './_contract.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 16 * 60_000;

export const QUEST = 'bm_bearhunt2', HUT = "Skaal Village, Shaman's Hut", WOODS = '-22,23', NEEDED = 10, FIRST = 3;
export const TRACKERS = ['skaal_tracker', 'skaal_tracker2', 'skaal_tracker3'];
export const ANCHORS = { ...SOL_ANCH, [WOODS]: 'terrain_rock_bm_23' };
/** Where every tracker is sent by its own script. */
export const AT = { x: -172097, y: 192226, z: 640 };
const OWED = ['world.counted_spawn_owed', 'world.counted_spawn_again'];
const HUNT_MS = 420_000; // seven more trackers, one every 25 s, and one that is owed after 20 s

/** How the hunt stands: '' when it has ended well, else what the player is left with. */
export const huntLeft = ({ stage, count, dead }) => (stage >= 30 && count === 0 && dead >= NEEDED ? '' : `${QUEST} ${stage}, trackersdead ${dead}, trackercount ${count}`);

export default async function run(ctx) {
  if (solSkip(WOODS)(ctx)) return;
  const v = verdicts(ctx, { 1459: 'a login in the middle of the hunt does not count three trackers anew', 1555: 'ten trackers dead end the hunt, though one died as the page closed' });
  await v.play(async () => {
    const a = await ctx.launchClient('wolf', '', { ...BOOT, startCell: HUT });
    const deaths = () => srvEvents(ctx, 'world.kill', 1e9).filter((e) => TRACKERS.includes(String(e.refId).toLowerCase())).length;
    const now = async () => ({ stage: await stage0(a, QUEST), count: await gOf(a, 'trackercount'), dead: await gOf(a, 'trackersdead') });
    const standing = async () => { const seen = await mirror(a, 'actorProbe'); return TRACKERS.filter((r) => seen[r] && seen[r].dead !== true); };
    const said = () => OWED.map((e) => `${e} ${srvEvents(ctx, e).length}`).join(', ');
    const wolf = async (why) => { seam(ctx, a, `becomes a werewolf by mwscript (${why})`); await runLine(ctx, a, ANCHORS[WOODS], 'Player->BecomeWerewolf'); };
    /** One tracker killed: true the moment the server has the death. */
    const kill = async (ms = 60_000) => {
      const n0 = deaths();
      for (const until = Date.now() + ms; Date.now() < until;) {
        const [rec] = await standing();
        if (!rec) { await ctx.sleep(1_000); continue; }
        await a.cmd(`hitn:${rec}:900`);
        for (const next = Date.now() + 3_000; Date.now() < next; await ctx.sleep(150)) if (deaths() > n0) return true;
      }
      return false;
    };
    await v.need('the start', async () => {
      await a.waitFor('window.omw.state.journalSynced === "true"', STEP, 'journal synced');
      await a.cmd(`gvar:${MARK}:${MARKS.a}`);
      maxHp[a.name] = await toughen(ctx, a, 7);
    });
    let stop = keepFull(ctx, a);
    try {
      await v.need('the first three trackers', async () => {
        await seamStage(ctx, a, QUEST, 10, 'the dream of the Spirit Bear (s1464)');
        await go(ctx, a, ANCHORS, WOODS, AT, 'to the woods of the hunt');
        await wolf('WereChangeScript does it at night');
        for (const until = Date.now() + 60_000; Date.now() < until && (await gOf(a, 'trackercount')) !== FIRST;) await ctx.sleep(500);
        assert.equal(await gOf(a, 'trackercount'), FIRST, 'weretrackerScript never counted the three of the start');
      });
      await v.need('two of the three', async () => {
        for (let i = 1; i < FIRST; i++) { assert.ok(await kill(), `tracker ${i} never died (standing: ${await standing()})`); ctx.log(`tracker ${i} killed: ${JSON.stringify(await now())}`); }
        // Another comes every 25 s; it is killed too, until one is left on the count.
        for (const until = Date.now() + 60_000; Date.now() < until && (await now()).count > 1; await ctx.sleep(500)) if (deaths() >= FIRST - 1 && (await standing()).length > 1) await kill(10_000);
      });

      // --- 2. One dies as the page closes.
      const before = await now();
      assert.ok(await kill(), 'the third tracker never died');
      const at = await now();
      ctx.log(`the third is dead; before the blow ${JSON.stringify(before)}, as the page closes ${JSON.stringify(at)}`);
      const uncounted = at.dead === before.dead;
      await stop();
      await reloadPage(a);
      stop = keepFull(ctx, a);
      await ctx.sleep(3_000); // the marker's script runs in the first frames
      const back = await now();
      ctx.log(`back in the woods: ${JSON.stringify(back)}; the server: ${said()}`);
      if (before.count !== 1) v.skip(1459, `trackercount was ${before.count} before the third blow, not 1`);
      else if (back.count > 2) v.fail(1459, `trackercount was ${at.count} as the page closed and is ${back.count} after the login`);
      else v.ok(1459, `trackercount ${at.count} before the login, ${back.count} after it`);

      // --- 3. The rest of the hunt.
      await v.need('a werewolf again', () => wolf('the shape was given by hook, and so it is again'));
      let s = await now();
      for (const until = Date.now() + HUNT_MS; Date.now() < until && huntLeft(s); s = await now()) {
        if ((await standing()).length && await kill(15_000)) ctx.log(`  a tracker killed (${deaths()} deaths): ${JSON.stringify(await now())}`);
        await ctx.sleep(1_000);
      }
      ctx.log(`the end: ${JSON.stringify(s)} after ${deaths()} deaths; the server: ${said()}`);
      const left = huntLeft(s);
      await ctx.sleep(6_000);
      const kept = Number(storedGlobal(await stored(ctx, MARKS.a), 'trackercount') ?? 0);
      if (left) v.fail(1555, `after ${HUNT_MS / 1000} s and ${deaths()} deaths: ${left}`);
      else if (kept !== 0) v.fail(1555, `the hunt ended, but the record's trackercount is ${kept}`);
      else if (!uncounted) v.skip(1555, 'ten trackers fell and the hunt ended, but the third had been counted before the page was gone');
      else if (!OWED.some((e) => srvEvents(ctx, e).length)) v.skip(1555, 'ten trackers fell and the hunt ended, but the third was never owed: a late report had counted it');
      else v.ok(1555, `the hunt ended after ${deaths()} deaths`);
    } finally { await stop(); }
    assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  });
  ctx.log('PASS: a werewolf killed the ten trackers and the hunt ended, over a login in the middle');
}
