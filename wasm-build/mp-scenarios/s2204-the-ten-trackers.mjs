// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2204: THE TEN SKAAL TRACKERS (BM_BearHunt2 10 -> 30, OT3-2308), the one fight of the main lines nothing played: s1462 sets the 30 by hook.
// weretrackerScript (on a marker in -22,23) counts the three trackers that stand there once the quest is at 10, and while the player is a
// werewolf it places another every 25 s when fewer than three stand, until ten are dead. Each tracker's own script adds one to `trackersdead`
// and takes one off `trackercount`; the stage 30 comes at ten dead and a count of EXACTLY zero.
//   1. A werewolf at stage 10 comes to the marker. The three trackers of the start are there.
//   2. Two of them are killed. The page is reloaded at the third death, before the count can move.
//      VERDICT 1459  the login does not count three trackers anew
//   3. A werewolf again, the player kills whoever comes. When no tracker is owed and stands again after the login (the count had
//      moved, or a late report took the debt back), the page is reloaded at a later death again, three times in all.
//      VERDICT 1555  the hunt ends: BM_BearHunt2 30, trackercount 0 on the page and in the record, and trackersdead 10 or more by itself.
// NOT JUDGED (red): for 1459 a count that never came down to one before the reload; for 1555 three reloads after which none stood again.
// The number of real deaths is logged beside trackersdead.
// [sharing] scriptClasses is ON (SCRIPT_CLASSES_RULES), as shipped. The fault of 1459 was with the classes OFF: a PASS here says that the login is
// right in the setting we ship, not that the fix works (hunthall1458.test.ts, fromzero1390.test.ts). The three of the start, and the Spirit
// Bear beside them, are hidden until their quest begins only with finding 1570 (OT3-2776) in the server image: here the quest has begun, the
// bear is left alone (s1462 kills it).
// SEAMS (logged): stage 10 (s1464 dreams it), the shape (mwscript: BecomeWerewolf; after a reload too, and whether the record still has the
// wolf is logged before it: a login puts the form back, finding 1781), the trip (Position), toughen, health kept up; hitn: blows of 900, so
// what a claw does is not judged. PCWerewolf is not set: no dawn turns this wolf back, whatever the hour.
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: hitn: strikes in that shape (s1885 does it too); the trackers walk to the player's place, where their
// script sends them. About 10 minutes with the tries, estimated. RETAIL DATA (with Bloodmoon) + managed peer + TEST_HOOKS. Unrun at commit time.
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
export const timeoutMs = 20 * 60_000;

export const QUEST = 'bm_bearhunt2', HUT = "Skaal Village, Shaman's Hut", WOODS = '-22,23', NEEDED = 10, FIRST = 3;
export const TRACKERS = ['skaal_tracker', 'skaal_tracker2', 'skaal_tracker3'];
export const ANCHORS = { ...SOL_ANCH, [WOODS]: 'terrain_rock_bm_23' };
/** Where every tracker is sent by its own script. */
export const AT = { x: -172097, y: 192226, z: 640 };
const OWED = 'world.counted_spawn_owed', AGAIN = 'world.counted_spawn_again';
export const TRIES = 3;
const HUNT_MS = 600_000; // seven more trackers, one every 25 s, one that is owed after 20 s, and two more reloads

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
    const said = () => [OWED, AGAIN].map((e) => `${e} ${srvEvents(ctx, e, 1e9).length}`).join(', ');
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
      // A login gives a level-1 record its own health back (repairBases, 455 -> 30): z-s2204 died of the trackers 5 s after the first reload. From level 2 on it stays (s2201).
      await a.cmd('setlevel:2');
      const level = async () => (await ctx.serverStatus()).players.find((p) => p.name === a.name)?.level;
      for (const until = Date.now() + STEP; await level() !== 2 && Date.now() < until;) await ctx.sleep(500);
      assert.equal(await level(), 2, 'the server has the level');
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

      // --- 2 and 3. One dies as the page closes; the rest of the hunt.
      let tries = 0;
      const stoodAgain = () => srvEvents(ctx, AGAIN, 1e9).length > 0;
      /** A tracker killed and the page gone at once: nothing sleeps or reads between the two. */
      const cutOff = async () => {
        await stop();
        const fell = await kill();
        if (fell) await reloadPage(a);
        stop = keepFull(ctx, a);
        if (!fell) return false;
        tries++;
        await ctx.sleep(3_000); // the marker's script runs in the first frames
        return true;
      };
      const wolfAgain = async () => {
        const kept = (await stored(ctx, MARKS.a))?.appearance?.isWerewolf === true;
        ctx.log(`the login ${kept ? 'kept the form of the wolf' : 'left no wolf in the record'}`);
        await wolf('the shape was given by hook, and so it is again');
        // An owed tracker stands again 20 s after the login at the earliest; a late report of the page takes the debt back.
        for (const until = Date.now() + 45_000; Date.now() < until && srvEvents(ctx, OWED, 1e9).length && !stoodAgain();) await ctx.sleep(1_000);
      };
      const before = await now();
      assert.ok(await cutOff(), 'the third tracker never died');
      const back = await now();
      ctx.log(`before the third blow ${JSON.stringify(before)}, back in the woods ${JSON.stringify(back)}; the server: ${said()}`);
      if (before.count !== 1) v.skip(1459, `trackercount was ${before.count} before the third blow, not 1`);
      else if (back.count > 2) v.fail(1459, `trackercount was 1 before the third tracker died and is ${back.count} after the login`);
      else v.ok(1459, `trackercount 1 before the third blow, ${back.count} after the login`);
      await v.need('a werewolf again', wolfAgain);

      let s = await now();
      for (const until = Date.now() + HUNT_MS; Date.now() < until && huntLeft(s); s = await now()) {
        if ((await standing()).length) {
          const cut = !stoodAgain() && tries < TRIES;
          if (cut ? await cutOff() : await kill(15_000)) ctx.log(`  a tracker killed${cut ? ` and the page reloaded (try ${tries} of ${TRIES}; the server: ${said()})` : ''}: ${deaths()} deaths, ${JSON.stringify(await now())}`);
          if (cut) await wolfAgain();
        }
        await ctx.sleep(1_000);
      }
      ctx.log(`the end: ${JSON.stringify(s)} after ${deaths()} deaths and ${tries} reload(s); the server: ${said()}`);
      const left = huntLeft(s);
      await ctx.sleep(6_000);
      const kept = Number(storedGlobal(await stored(ctx, MARKS.a), 'trackercount') ?? 0);
      if (left) v.fail(1555, `after ${HUNT_MS / 1000} s, ${deaths()} deaths and ${tries} reload(s): ${left}`);
      else if (kept !== 0) v.fail(1555, `the hunt ended, but the record's trackercount is ${kept}`);
      else if (!stoodAgain()) v.skip(1555, `ten trackers fell and the hunt ended, but after ${tries} reload(s) at a death none stood again: the count had moved, or a late report had counted it`);
      else v.ok(1555, `the hunt ended after ${deaths()} deaths, one tracker owed and standing again`);
    } finally { await stop(); }
    assert.equal(a.luaErrors().length, 0, 'Lua errors:\n' + a.luaErrors().join('\n'));
  });
  ctx.log('PASS: a werewolf killed the ten trackers and the hunt ended, over a login in the middle');
}
