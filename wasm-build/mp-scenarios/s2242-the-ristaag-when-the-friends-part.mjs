// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2242 (OT3-3506, OT3-1063): THE RISTAAG, WHEN THE FRIENDS PART WITH ONE OF THEM A SCENE BEHIND.
//
// trackerScript goes from scene to scene by its own `state` and asks for the journal at exactly 45 and exactly 60. A friend's credit moves the journal
// on by itself. So here: both find Sattir (40). B stays beside him, more than 500 units from Rolf, where B's own script halts (state -1, statereset 20);
// A talks to Rolf, walks the second way, finds Grerid and talks again (45, 50, 55, 60). Then A goes home. B logs out, comes back in and must be
// able to finish alone: the third walk, the werewolves (70), the bear (75), the heart (80) and Korst (100), none of it by a hook.
//
// First B's record must SHOW the case (journal 50 or more, script still at the scene of 40); without that the run is NOT JUDGED, which is no PASS.
// SEAMS: those of s2066, B is put beside Rolf after the login, and is given the hook's health again there.
import assert from 'node:assert/strict';
import { RETAIL, SCRIPT_CLASSES_RULES, acctName, partyUp, realTables, srvEvents } from './_phase.mjs';
import { LONG, docByGlobal, joinFresh, mirror, toughen } from './_journey.mjs';
import { closeAll } from './_dialogue.mjs';
import { hourOf, maxHp } from './_bm2.mjs';
import { solSkip } from './_solsplay.mjs';
import { STORY_RULES, Story, spot, stageNow, storyEnv } from './_story.mjs';
import { MARK, MARKS, findings, pair } from './_trib.mjs';
import { ANCHORS, STEPS, STOPS } from './s2066-the-ristaag-walked-by-two-friends.mjs';

export const managedPeer = true;
export const serverRules = STORY_RULES + SCRIPT_CLASSES_RULES;
export const serverEnv = storyEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;

const ROLF = 'rolf long-tooth', WOLF = 'werewolf_bearhunt', GRERID = 'grerid axe-wife', Q = 'bm_bearhunt1', WOODS = '-22,23', HUT = "Skaal Village, Shaman's Hut";

/** The locals of trackerScript in a record, wherever the marker that carries it stands: the entry that has `statereset` and `greriddone`. */
export function trackerOf(doc) {
  for (const refs of Object.values(doc?.memberVars ?? {})) for (const vars of Object.values(refs ?? {})) {
    const v = Object.fromEntries(Object.entries(vars ?? {}).map(([k, n]) => [k.toLowerCase(), Number(n)]));
    if ('greriddone' in v || 'statereset' in v) return v;
  }
  return null;
}
/** The scene the script is in: while it halts (state -1) the scene is kept in statereset. A local that is not in the record is 0. */
export const sceneOf = (v) => (v ? ((v.state ?? 0) === -1 ? v.statereset ?? 0 : v.state ?? 0) : null);
/** Is this the case of OT3-3506: the journal has passed a stage the script still waits for? */
export const behind = (stage, scene) => scene !== null && ((stage > 45 && stage < 100 && scene <= 20) || (stage > 60 && stage < 100 && scene <= 50));

/** rolfScript ends the hunt (105) in the first daylight: the clock must stay in the night, also over the logout. */
/** Where Rolf stands for B after the login. Both are the game's (583dfd775 and 6fdbbb6f9): the second stop when B's own record has his walk, the place
 *  where the hunt began when only A's has it. Null: not seen, or elsewhere, as on the third way without B. */
export const PLACES = { 'the second stop': STOPS.second, 'his first place': [-172076, 196573] };
export const placeOf = (p) => (p ? Object.keys(PLACES).find((k) => Math.hypot(p.x - PLACES[k][0], p.y - PLACES[k][1]) < 500) ?? null : null);
/** May B's part begin: the health given again, nobody fell meanwhile, and Rolf in one of the two places? */
export const ready = ({ hp, deaths, place }) => hp >= 500 && deaths === 0 && place !== null;
export const night = (h) => h >= 21 || h < 6;

const stageOfDoc = (d) => Number(Object.entries(d?.journal ?? {}).find(([k]) => k.toLowerCase() === Q)?.[1] ?? -1);
const step = (stage) => STEPS.find((s) => s.stage === stage);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!realTables()) { ctx.log('SKIP: no phase tables (party credit reads the stage lists of the scanner)'); return; }
  if (solSkip(WOODS)(ctx)) return; // Bloodmoon and the simulator
  const f = findings(ctx), t0 = Date.now(), say = (m) => ctx.log(`[${((Date.now() - t0) / 60_000).toFixed(1)} min] ${m}`);
  const { a, b, boot } = await pair(ctx, 'par', HUT);
  const S = new Story(ctx, { start: HUT, anchors: ANCHORS }, f);
  Object.assign(S, { a, b });
  await partyUp(ctx, a, [[b, 'par-b']]);
  S.tough = Promise.all(S.both.map(async (c) => { maxHp[c.name] = await toughen(ctx, c, 8); }));
  S.tough.catch(() => {});

  // --- both, as in s2066: to Sattir's body.
  for (const st of STEPS.slice(0, STEPS.indexOf(step(40)) + 1)) { say(`-- ${st.stage ?? 'set'} ${st.name ?? ''}`); await S.step(st, `${st.q ?? 'set'} ${st.stage ?? ''}`); }

  // --- A alone goes on; B stays with Sattir and is credited from there.
  const alone = { friend: 'free', by: 'a' };
  await S.step({ ...alone, name: 'A goes back to Rolf', run: async () => { await S.stand([a], { x: -171960, y: 194860, z: 790 }); await closeAll(a).catch(() => {}); } }, 'A back');
  say('-- 45, A alone'); await S.step({ ...step(45), ...alone }, '45');
  say('-- 50, A alone behind Rolf');
  await S.step({ ...alone, q: Q, stage: 50, ms: LONG, run: async () => { await S.trail([a], ROLF, () => S.at(a, Q, 50, 500), { from: { x: STOPS.first[0], y: STOPS.first[1], z: 802 } }); await closeAll(a).catch(() => {}); } }, '50');
  say('-- 55, A finds Grerid');
  await S.step({ ...alone, q: Q, stage: 55, ms: LONG, run: async () => {
    await S.stand([a], { x: STOPS.grerid[0], y: STOPS.grerid[1] - 100, z: 150 });
    await ctx.sleep(2_500);
    const g = (await mirror(a, 'actorProbe'))[GRERID];
    if (g) await S.stand([a], g);
  } }, '55');
  await S.step({ ...alone, name: 'A back to Rolf again', run: async () => { await S.stand([a], { x: -172200, y: 193600, z: 490 }); await closeAll(a).catch(() => {}); } }, 'A back again');
  say('-- 60, A alone'); await S.step({ ...step(60), ...alone }, '60');
  await S.at(b, Q, 60, 25_000);

  // --- is the case there? B's own record says so, or nothing is judged.
  let d = null, v = null, stage = -1;
  for (const until = Date.now() + 45_000; Date.now() < until; await ctx.sleep(2_000)) {
    d = await docByGlobal(ctx, MARK, MARKS.b).catch(() => null); v = trackerOf(d); stage = stageOfDoc(d);
    if (behind(stage, sceneOf(v))) break;
  }
  say(`B's record: ${Q} ${stage}, trackerScript ${JSON.stringify(v)}, scene ${sceneOf(v)}; B's page reads ${await stageNow(b, Q)}`);
  assert.ok(behind(stage, sceneOf(v)), `NOT JUDGED: ${b.name} is not a scene behind (journal ${stage}, scene ${sceneOf(v)}): the case of OT3-3506 did not come up`);

  // --- the friends part. From here on A is nowhere and B has nobody's credit.
  a.close(); say('A has gone home');
  await ctx.sleep(8_000);
  b.close();
  await ctx.sleep(4_000);
  const mended = srvEvents(ctx, 'players.stuck_repair').length;
  const c = await joinFresh(ctx, 'par-b', boot);
  S.b = c; Object.defineProperty(S, 'both', { get: () => [c] });
  say(`B is back in "${await S.cell(c)}" with ${Q} at ${await stageNow(c, Q)}; repairs at the login: ${JSON.stringify(srvEvents(ctx, 'players.stuck_repair').slice(mended))}`);
  // The hook's health is gone with the login, and rightly: the server gives a level 1 record the health of its attributes back (OT3-848, players.bases_repaired:
  // 515 to 30). Given again here, or three werewolves and the bear each kill a character of 30 (6fdbbb6f9, 25 December).
  const fell = () => srvEvents(ctx, 'player.death').filter((e) => e.name === c.name).length, fell0 = fell();
  maxHp[c.name] = await toughen(ctx, c, 8);
  let rolf = null;
  for (const until = Date.now() + 15_000; !rolf && Date.now() < until; await ctx.sleep(1_000)) rolf = (await mirror(c, 'actorProbe'))[ROLF] ?? null;
  const place = placeOf(rolf), stands = rolf ? `${place ?? 'neither place'}, ${[rolf.x, rolf.y].map(Math.round)}` : 'not in B\'s cell';
  say(`HELP OF THE TEST: B, level 1, is given ${maxHp[c.name]} health again after the login, as before it. ROLF STANDS AT: ${stands}. B's clock reads ${(await hourOf(c)).toFixed(1)}`);
  assert.ok(ready({ hp: maxHp[c.name], deaths: fell() - fell0, place }), `NOT JUDGED: B's part cannot begin (health ${maxHp[c.name]}, ${fell() - fell0} deaths meanwhile, Rolf: ${stands})`);
  /** Daylight is the scenario's fault, not the game's: said so, and no verdict on the mend. */
  const dark = async (when) => { const h = await hourOf(c), j = Number(await stageNow(c, Q)); assert.ok(night(h) && j !== 105, `NOT JUDGED: ${when} B's clock reads ${h.toFixed(1)} and the journal ${j}: by day Rolf's script ends the hunt`); };
  await dark('after the login');

  /** One beat of B alone, through the same act() as in the stories; `where` says what the player met. */
  const by = async (st, where) => {
    say(`-- ${st.stage}, B alone: ${where}`);
    try {
      if (st.cell) await S.move(c, st.cell, spot(st.at, 0));
      await S.act(st, c, true);
    } catch (e) {
      await dark(`at ${where}`);
      const now = await docByGlobal(ctx, MARK, MARKS.b).catch(() => null);
      assert.fail(`B, a scene behind when the friends parted, cannot finish the Ristaag alone: stuck at ${where} (journal ${await stageNow(c, Q)}, trackerScript ${JSON.stringify(trackerOf(now))}): ${String(e?.message ?? e).slice(0, 400)}`);
    }
  };
  const heart = step(75), thanks = step(100);
  await by({ q: Q, stage: 70, ms: LONG, run: async () => {
    const seen = async () => { const p = (await mirror(c, 'actorProbe'))[WOLF]; return (p && p.dead !== true) || S.at(c, Q, 70, 300); };
    // Five minutes: the third way takes 20 to 41 s from the second stop; from his first place it is 5,500 units, all three ways in one (57 s in s2066).
    await S.trail([c], ROLF, seen, { ms: 300_000, from: rolf });
    await S.fell(c, [WOLF], { dmg: 900, budgetMs: 240_000, done: () => S.at(c, Q, 70, 300) });
  } }, 'the third walk and the werewolves');
  await dark('after the werewolves');
  // 70 and 80 are the proof (B's own third walk and three werewolves; 80 comes from the scene after them). 75 and 100 a character who is a scene behind gets as well.
  assert.equal(Number(await stageNow(c, Q)), 70, 'B\'s own werewolves wrote 70');
  await by({ ...heart, run: async () => { await S.stand([c], { x: -171540, y: 189016, z: 950 }); await S.kill(c, 'bm_bear_spr_unique', { dmg: 900, item: 'bm_bearheart_unique' }); } }, 'the Spirit Bear');
  await by({ q: Q, stage: 80, ms: LONG }, 'the heart in the pack');
  await by(thanks, 'Korst');
  if (c.luaErrors().length) S.find(`Lua errors: ${[...new Set(c.luaErrors())].slice(0, 5).join(' | ')}`);
  f.check('s2242 the Ristaag when the friends part');
  ctx.log(`PASS: ${acctName(ctx, 'par-b')} was a scene behind when the friend went home, came back in and finished the Ristaag alone, to 100`);
}
