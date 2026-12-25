// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2134: A STORY MOVIE BESIDE A HOSTILE SMUGGLER. Finding 1306 (OT3-2560), in Addamasartus.
// What it proves:
//   1. B stands by Tanisie Verethi (she attacks on sight). A arrives and the movie of Azura's ending starts for A at
//      once. She strikes B, who watches nothing, and A loses no health while the movie plays.
//   2. Escape: the server hears that the movie is over within seconds. B leaves, and she strikes A: she would have.
//      Finding 2109 (OT3-3210): the game's clock on A's page stood still while the movie played.
//   3. B, whose story has no such movie, starts the same one: the server protects nobody for it.
// STAND-IN: play/mwdata/Video holds no story movie. For the run mw_end.bik is a hard link to the game's own intro
// (mw_intro.bik), taken away again at the end. So this proves a movie that PLAYS, and its skip. The missing file (over
// on the next frame) is not played here.
// SEAMS (logged): C3_DestroyDagoth 20 by quest:, both put in place and PlayBink started by mwscript: (the same opcode a
// script runs, OpPlayBink); the werewolf change itself is not played.
// NOT JUDGED rather than failed: A was struck before the movie began (no protection then, as decided), she never struck
// B, or she never struck A afterwards.
// NEEDS: retail data with mw_intro.bik in a play/mwdata that can be written to, the managed peer, TEST_HOOKS=1, engine,
// peer and server with OT3-2560. Unrun at commit time.
import assert from 'node:assert/strict';
import { existsSync, linkSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { barsOf, toughen } from './_journey.mjs';
import { stageByHook } from './_mq.mjs';
import { RETAIL, STEP, seydaPair, srvEvents } from './_phase.mjs';
import { seam } from './_trib.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 14 * 60_000; // about seven minutes are expected
export const serverRules = '\n[content]\nenforce = "off"\n[rules]\nrespawnCellKey = ""\n';

export const NPC = 'tanisie verethi', CAVE = 'Addamasartus', MOVIE = 'mw_end.bik', STAGE = ['c3_destroydagoth', 20];
/** A step or two from her post, on the side of the cave's door. */
export const SPOT = { a: { x: 960, y: 1620, z: 215 }, b: { x: 890, y: 1655, z: 205 } };
const ANYONE = 'fargoth'; // in Seyda Neen: the ref whose line moves the player
const VIDEO = join(fileURLToPath(new URL('../..', import.meta.url)), 'play', 'mwdata', 'Video');
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };
const IN_MOVIE = 'window.Module.__omwVideo === 1';

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, { 1306: 'nobody is hurt while a story movie plays for them, and nobody else is spared',
    2109: 'the game\'s clock stands still while a movie plays' });
  const file = join(VIDEO, MOVIE), intro = join(VIDEO, 'mw_intro.bik');
  // Ours also when a run that was killed left it behind: the same file as the intro.
  const ours = !existsSync(file) || (existsSync(intro) && statSync(file).ino === statSync(intro).ino);
  try {
    await v.play(async () => {
      if (!existsSync(file)) await v.need('the stand-in for the movie', async () => linkSync(intro, file));
      const [a, b] = await v.need('both in Seyda Neen', async () => {
        const two = await seydaPair(ctx, ['mv-a', 'mv-b']);
        await Promise.all(two.map((c) => toughen(ctx, c)));
        for (const c of two) await c.dismissTour(5_000); // a new character's tour: it takes the first Escape for itself (60271e3a, 2026-12-23)
        await stageByHook(ctx, two[0], ...STAGE, 'the end of the main quest is not played');
        return two;
      });
      const idA = Number(await a.eval('window.omw.state.playerId')), idB = Number(await b.eval('window.omw.state.playerId'));
      const said = (event, id) => srvEvents(ctx, event).filter((e) => e.id === id);
      const hp = async (c) => Number((await barsOf(c))?.c);
      const below = (n) => `Number(String(window.omw.state.selfStats||"").split("/")[0]) < ${n}`;
      const into = async (c, at) => {
        seam(ctx, c, `into ${CAVE} beside ${NPC}`);
        await c.cmd(`mwscript:${ANYONE}:Player->PositionCell ${at.x} ${at.y} ${at.z} 0 "${CAVE}"`);
        await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === "${CAVE.toLowerCase()}"`, STEP, `${c.name} in ${CAVE}`);
      };
      const skip = async (c) => {
        await c.eval("document.getElementById('canvas').focus()");
        await c.key(ESC);
        await c.waitFor(`!(${IN_MOVIE})`, 20_000, `${c.name}: Escape ends the movie`);
      };

      // 1. B is there first, so she has somebody to fight; A comes into the movie.
      await v.need('into the cave', async () => {
        await into(b, SPOT.b);
        await b.waitFor(`!!JSON.parse(window.omw.state.actorProbe||"{}")["${NPC}"]`, STEP, `B sees ${NPC}`);
      });
      const clock = async (c) => {
        await c.eval("window.omw.state.bars = ''; 1");
        await c.cmd('bars');
        await c.waitFor('!!window.omw.state.bars', 20_000, `${c.name}'s own clock`);
        return { game: Number(JSON.parse(String(await c.eval('window.omw.state.bars'))).t), real: Date.now() / 1000 };
      };
      const hpA = await hp(a);
      let before, began;
      await v.need('A in the movie', async () => {
        await into(a, SPOT.a);
        before = await clock(a);
        await a.cmd(`mwscript:${NPC}:PlayBink "${MOVIE}" 1`);
        await a.waitFor(IN_MOVIE, 30_000, 'the movie plays for A');
        began = Date.now() / 1000;
      });
      await ctx.sleep(1_500);
      const no = said('movie.unprotected', idA).at(-1);
      if (no) { v[no.why === 'fighting' ? 'skip' : 'fail'](1306, `A was not protected: ${no.why}`); return; }
      if (!await v.beat([1306], 'the server knows A\'s movie', async () => assert.equal(said('movie.protected', idA).length, 1, 'the page did not say so'))) return;
      const hpB = await hp(b);
      const struckB = await b.waitFor(below(hpB), 45_000, `${NPC} strikes B`).then(() => true, () => false);
      await ctx.sleep(10_000);
      const plays = await a.eval(IN_MOVIE);
      ctx.log(`after the wait: the movie ${plays ? 'still plays' : 'is over'}, B ${hpB} -> ${await hp(b)}`);
      if (!plays) { v.skip(1306, 'the stand-in ended before the check was made'); return; }

      // 2. skipped.
      // No Lua runs during a movie: a loss shows only when the page works off what waited. So A's bar is wiped first,
      // and the first one written after the movie is the one the movie left. None in 5 s: it never changed.
      await a.eval("window.omw.state.selfStats = ''; 1");
      await skip(a);
      const ended = Date.now() / 1000;
      const wrote = await a.waitFor('/^-?[0-9.]+\\//.test(String(window.omw.state.selfStats||""))', 5_000, 'A\'s bar after the movie').then(() => true, () => false);
      const after = wrote ? await hp(a) : hpA;
      const over = said('movie.over', idA).at(-1);
      ctx.log(`A ${hpA} -> ${wrote ? after : 'no new word'} after the movie (over at ${over?.ts ?? '?'}, read at ${new Date().toISOString()})`);
      await v.beat([1306], 'A lost no health, and it was over with the movie', async () => {
        assert.ok(after >= hpA, `A's health ${hpA} -> ${after} during the movie`);
        await ctx.sleep(1_300); // the log
        assert.equal(said('movie.over', idA).at(-1)?.why, 'over', 'the server did not hear the end');
      });
      await v.beat([2109], 'the clock of A\'s game left the movie out', async () => {
        const now = await clock(a), game = now.game - before.game, real = now.real - before.real, movie = ended - began;
        ctx.log(`A's clock: ${game.toFixed(1)} s of the game in ${real.toFixed(1)} s, ${movie.toFixed(1)} s of them a movie`);
        assert.ok(movie > 8, `the movie was too short to tell (${movie.toFixed(1)} s)`);
        assert.ok(game > 0 && game < real - movie * 0.8, `${game.toFixed(1)} s of the game went by in ${real.toFixed(1)} s`);
      });
      seam(ctx, b, 'out of the cave');
      await b.cmd(`mwscript:${NPC}:Player->Position -11290 -70635 300 0`);
      const struckA = await a.waitFor(`/^-?[0-9.]+\\//.test(String(window.omw.state.selfStats||"")) && ${below(after)}`, 90_000, 'somebody in the cave strikes A').then(() => true, () => false);
      if (struckA) ctx.log('somebody in the cave (she, or another smuggler) strikes A once the movie is over');
      // Thrown and not skipped: a skip after a beat that held would still read PASS.
      if (!struckB || !struckA) throw new Error(`nobody struck ${[!struckB && 'B during the movie', !struckA && 'A after it'].filter(Boolean).join(', nor ')}: nothing says A would have been struck`);

      // 3. a movie B's story does not have.
      await v.beat([1306], 'a movie of nobody\'s story protects nobody', async () => {
        await b.waitFor('String(window.omw.state.cell||"") === "-2,-9"', STEP, 'B in the village');
        await b.cmd(`mwscript:${ANYONE}:PlayBink "${MOVIE}" 1`);
        await b.waitFor(IN_MOVIE, 30_000, 'the movie plays for B');
        await ctx.sleep(1_500);
        assert.equal(said('movie.unprotected', idB).at(-1)?.why, 'not_their_stage');
        assert.equal(said('movie.protected', idB).length, 0);
        await skip(b);
      });

      const errs = a.luaErrors().concat(b.luaErrors());
      assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
    });
  } finally {
    if (ours && existsSync(file)) unlinkSync(file);
  }
}
