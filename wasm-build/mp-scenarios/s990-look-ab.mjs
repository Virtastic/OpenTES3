// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s990 (OT3-955, OT3-956, OT3-957, OT3-958, OT3-925, OT3-918, OT3-964, OT3-1108, OT3-1104, OT3-1126, OT3-1110, OT3-1131, OT3-1175): THE LOOK A/B OF THE OT3-917
// AUDIT'S FOUR GRAPHICS CALLS, and of the WebGL2 sun glare and the bloomlinear technique, side by
// side, for a person to choose from. A measurement, not a gate: it SKIPS unless
// MEASURE_ON=1 (docs/MEASUREMENTS.md), like s989. Retail, the managed sim peer, WebGL2 clients on
// the images as baked (no rebuild: every variant is one of the page's existing QA switches).
//
// The plan is wasm-build/look-ab.mjs (pinned by server/test/lookab.test.ts):
//   OT3-955 composite maps   high: base, ?complevel=1, ?compres=1024, ?vlod=0, all three
//                            views grazing, hill-coast, hill-isles
//   OT3-956 shadows          high: base, ?objshadow=1; mid: base, ?objshadow=1; low: base,
//                            ?shadowdist=768; views ground, street, and ground again 1 s later
//                            standing still (the swim: the pair's ssim, 1 = no swim)
//   OT3-957 water            high: base (sky only), ?refldetail=2, ?refldetail=3; mid: base,
//                            ?refldetail=2; views coast, bay, shore
//   OT3-958 land fog         mid, forced Foggy: base (24576, decided by this A/B), ?fogend=16384
//                            (the old default), ?fogend=40960;
//                            views inland, coast, grazing
//   OT3-925 sun glare        high, rested to hour 8 (look-ab.mjs SUN_HOUR): ?sunglare=0 (the
//                            baseline: the old WebGL2 look), base (the glare, on by default since
//                            2026-11-30); view hill-sun (into the sun, 7 deg below it). FAILS
//                            unless the base frame is brighter and warmer than the ?sunglare=0 one
//                            at the same pose (glareVerdict: the full-screen glare's orange wash),
//                            i.e. unless the glare draws; frame cost as for every shot
//   OT3-918 bloomlinear      high: base (chain adjustments), ?ppchain=bloomlinear,adjustments;
//                            views inland, coast. FAILS on any shader compile/link failure or
//                            technique error in that boot's console (shaderErrors); every boot's
//                            such lines are recorded
//   OT3-964 mesh fix alpha   high, both with ?glcount=1: ?meshalpha=0 (before: every alpha entry
//                            of the fix list off) against the default page (after); views
//                            hill-isles, isles-paddy, isles-trees (the Ascadian Isles paddy),
//                            bc-pond, bc-ferns (a Bitter Coast swamp), gash-chokeweed (the West
//                            Gash chokeweed field). Per shot the GL draw calls per frame
//                            (window.__glPerFrame, the median of 12 readings: glDraws, and
//                            glDrawsDelta against the before): the draw-call drop the fix buys.
//                            FAILS only when the counter did not arm; the drop itself is recorded
//   OT3-1108 actors' draws   high, all with ?glcount=1: the default page against ?noactors=1 (every
//                            actor and the player hidden in the main view, the TEST_HOOKS export
//                            omw_debug_hide_actors) and ?noactors=1&noshadow=1; views ground,
//                            street (Seyda Neen), balmora-street. Per shot also the engine's own
//                            actor count (window.__omwActorDraws: actorDraws { main, shadow,
//                            actors } per frame). The actors' share (actorShare: glDraws with less
//                            without, over with) is logged per view. FAILS when a ?noactors=1 boot
//                            still draws actors (the engine count's main > 0: a release engine or
//                            the hook missing) or the counter did not arm; the share is recorded
//                            (>= 25% at balmora-street: OT3-1114; under 10%: drop it)
//   OT3-1104 night dither    high, rested to hour 23 (look-ab.mjs NIGHT_HOUR), Clear: ?dither=0
//                            (the baseline: the 8-bit scene write and the gamma pass undithered)
//                            against the default page (both dithered, [Shaders] web scene dither);
//                            views ground, street, hill-coast. FAILS when a default-page shot has
//                            an empty green level from 3 to 30 above the HUD (levelGaps,
//                            levelsVerdict: the posterized night levels); the baseline's empty
//                            levels are recorded beside it
//   OT3-1126 bc trees        rides OT3-964's two boots (?meshalpha=0 / the default, ?glcount=1):
//                            views bc-tree (a flora_bc_tree_01 at ~28 m from the bc spot) and
//                            bctree-near (spot bctree, ~5 m under its crown, looking up): the
//                            trees' soft-alpha cards tested at 64; glDrawsDelta and the look
//                            (holes, dark halos) are recorded, not judged
//   OT3-1110 HDR scene       high: base (the 8-bit scene, the noon base boot) against
//                            ?floatscene=1 (RGBA16F and the highlight shoulder, white point 2);
//                            views inland, street, hill-coast. FAILS on any shader compile/link or
//                            technique error in the float boot's console (shaderErrors); its
//                            "[pp] scene target" line says whether the float target was used;
//                            and ?floatscene=1&filmic=1&adapt=1 (high-hdr: steps 2-3, the filmic
//                            curve and eye adaptation) at noon (OT3-1110), dusk 19:00 (-dusk: inland,
//                            street, hill-coast), night 23:00 (-night: ground, street, hill-coast,
//                            'levels' on the hdr boot). MEASURE_LOOK_TICKETS=1110 selects all three.
//                            The interior walk-out (eye adaptation settling) lands with OT3-1194's
//                            interior spots
//   OT3-1131 MOP rebuild     the same before/after for the alpha pass over every placed world mesh
//                            (views hill-isles, isles-trees, bc-ferns, bc-pond, gash-chokeweed); the
//                            after boot FAILS on a NIF load error or a mesh fix mismatch ('nif',
//                            look-ab.mjs nifErrors). Also run alone as s1350.
//   OT3-1175 sunless light   high, noon: Overcast (forced, ?wxlight=0 against the default page) and Clear
//                            (?wxlight=0 against the default page, the noon base boot the other tickets
//                            share); views ground, street, hill-isles. The weather's Glare_View splits
//                            the sun's light into a shadowed beam and unshadowed sky light
//                            (lib/light/skylight.glsl): Overcast should have no shadow-map edges and a wall
//                            facing away from the sun near one facing it, Clear should not change (its
//                            diff share should be 0). Recorded, not judged; the maintainer picks.
//   OT3-1185 first-person     high: ?vmdepth=0 (before: the arms in the world's depth) against
//            arms at a wall   ?vmdepth=1 (after: the default, written so the boot is its own); views
//                            fp-wall-claymore, fp-wall-longsword, fp-wall-hands (first person 41
//                            units from Caius Cosades' house wall, an iron claymore / longsword
//                            drawn, bare hands in the spell stance) and fp-back-claymore (200 units
//                            back, the control). A view's `hold` (look-ab.mjs VIEWS) is equipped
//                            (equip:<id>:16) and drawn (stance:) before the pose, read back from
//                            the mirror (equippedIds, stance); views without one are posed with
//                            nothing drawn
//   OT3-1157 generated maps  high: base against ?gennormals=2 (full size + gloss) and ?gennormals=1
//                            (half size); views balmora-street and vivec-walls (noon); the lamp-lit
//                            interiors are s1280's (DRAWUP_PLACES=balmora-mages,arkngthand
//                            DRAWUP_QUERY=&gennormals=2). The 'on' boots FAIL on a shader error;
//                            the look is the maintainer's call
//   OT3-1199 PBR-lite        high and mid: base against ?pbr=1 (the tier's parts; high also without
//                            the hemisphere, ?pbrambient=0) at balmora-street, glass-closeup (glass
//                            armour laid on the Seyda Neen street with PlaceItem through the
//                            mwscript: hook, VIEWS place), noon, clear (Arkngthand is s1280's). The frame
//                            p50/p95 pairs are the per-tier budget's record (perf-budget.md)
//   OT3-1216 wetness         high and mid in RAIN at balmora-street: base, ?pbr=1&wet=1, and on high
//                            ?pbr=1&wet=0 (wetness alone off)
//   OT3-1186 / OT3-1115     the volumetric look (aerial haze, god rays; OFF by default until the
//   volumetric look          look call): ?volfog=0&godrays=0 against ?volfog=1&godrays=1, an
//                            Ashlands ash storm at ash-vista (high and mid), Balmora at dusk
//                            (19:00), the Bitter Coast at dawn (07:00, Foggy); OT3-1115 ?godrays=0
//                            against ?godrays=1 into the morning sun (hill-sun). The 'on' boots FAIL
//                            on a shader or technique error
//   OT3-1170 enchant glow    high at hour 1 (night): ?glowlit=1 (before: the glow in the lit
//                            env-map slot) against ?glowlit=0 (after: its own slot, an emission;
//                            the default written explicitly); views fp-glow-fireblade (Fireblade:
//                            the NIF's shine plus the fire glow) and fp-glow-flamesword, first
//                            person on the Balmora street, the blade drawn (`hold`)
//   OT3-1174 ripple map      low: ?ripplemap=1024&ripplesleep=0 (before: the old map, both passes
//                            every exterior frame) against ?ripplemap=512&ripplesleep=1 (after:
//                            low's default written explicitly); views shore and balmora-street.
//                            The pictures should agree; the call is the frame time per shot
//   OT3-1260 storm puffs     high in a forced ash storm: ?eyefade=0 (before: puffs at full alpha
//                            to the near plane) against ?eyefade=1 (after); views street and
//                            balmora-street
// Variants that boot alike share one boot (high with no switch is the baseline of five tickets),
// so the default selection is 74 boots, one after the other, one client at a time.
//
// Per boot: the tier and switches on the URL; the settings the page wrote (/settings.cfg) are read
// back and each switch's engine key checked (a switch that did not reach the engine fails the run:
// its pictures would compare nothing). The world clock is frozen ([time] scale = 0) and the
// character rests to MEASURE_LOOK_HOUR (12, noon; rest: = the clock only, personal; [rules]
// restSky = "personal" so the rester's clock shows the whole rest, OT3-979: under the shipped
// "shared" a 3 h rest slewed back to 9), checked after the rest and again after the last shot, and the
// weather is forced in the Bitter Coast, the Ascadian Isles and the West Gash (OT3-964's
// chokeweed) by the MWScript line a quest would
// run (`ChangeWeather "<region>" <n>` on Fargoth, the mwscript: test hook: the character's own sky,
// OT3-278, s628): Clear for 955/956/957 (MEASURE_LOOK_WEATHER=0 leaves the sky as it is), Foggy
// for 958 (MEASURE_LOOK_FOG=ash|blight|blizzard for another thick weather); then
// MEASURE_LOOK_WEATHER_S (90 s: a weather's transition delta is 0.015/s, ~67 s) for the sky to get
// there.
//
// THE SAME CAMERA ON EVERY BOOT (the 17eabffd run could decide nothing: the same named view was a
// different camera per boot -- the idle vanity orbit, camera.lua's 30 s without input, had turned
// it by up to 180 degrees and put the character's body in frame -- and far objects had streamed
// in on one boot and not on the next). Per boot, before any view: stance none, `DisableVanityMode`
// and `PCForce1stPerson` (mwscript:, the MWScript lines), and the pose mirror must say FirstPerson.
// Each view is an absolute pose (look-ab.mjs VIEWS: spot x/y, yaw/pitch in degrees) applied the
// same way every time: snapto: (onGround) at the spot, face: along yaw/pitch from the measured
// position, then READ BACK from the pose mirror (position within POSE_TOL.xy, the body's and the
// camera's yaw/pitch within POSE_TOL.deg, camera FirstPerson) and redone up to
// MEASURE_LOOK_POSE_TRIES (4) times, else the shot fails with the measured pose. A run poses at
// every view of a spot up to its last shot one (plan `path`), so a view is reached in the same
// order and after the same steps on every boot. Then the SETTLE: the page counters (look-ab.mjs
// SETTLE_SAMPLE: StreamFS misses/bytes/reads in flight, the engine's object paging chunk counters
// __omwPagingStats, the engine frame mean) polled every 500 ms until none moved for
// MEASURE_LOOK_QUIET_S (4) and the frame is steady, at least MEASURE_LOOK_MIN_S (6; the first
// view at a spot MEASURE_LOOK_SPOT_MIN_S, 15) and at most MEASURE_LOOK_CAP_S (90; an unsettled
// shot is taken, marked and logged). The pose is read again just before the shot. Then a
// screenshot and MEASURE_SAMPLE_S (5) of displayed frame times (rAF, Chrome's cap off unless
// MEASURE_UNCAPPED=0) and the engine's 1 s means (window.__frameMs), the cost side of the call;
// per shot the pose read back, the settle time and verdict, seconds since arriving at the spot,
// and the StreamFS / paging counters (absolute and since the spot) so a far-object difference
// between variants shows as a counter difference; per boot the wasm heap, JS heap and GPU memory.
// After every boot: each view's read-back poses must agree across boots (poseSpread: x/y, the
// snap's z, yaw, pitch) and the boots' clocks within 0.25 h.
//
// Out, in wasm-build/harness-out/look-ab/: <ticket>-<variant>-<view>.png (a shared boot's shot is
// hard-linked under every ticket that uses it), <ticket>-<variant>-<view>-diff.png against the
// ticket's baseline variant (wasm-build/image-diff.mjs: ssim, share of pixels perceptually
// different), index.json (per shot: variant, view, file, frame p50/p95, engine p50, ssim/diffShare
// against the baseline, the still pair's ssim; per boot: query, settings, hour, weather, memory)
// and index.html (a contact sheet: per ticket, a row per view and a column per variant).
// PASS: every planned shot taken at its pose and a rendered scene, every boot's switches applied,
// every forced weather filed, the camera first person, every clock at MEASURE_LOOK_HOUR or its
// ticket's own hour (within 0.25 h, after the rest and after the last shot; OT3-979), the poses
// and clocks alike across boots (clocks per wanted hour), and the variants' asserts above.
// Unsettled shots are reported, not failed. NOT judged: which picture is better. That is the call
// the pictures are for.
//
//   MEASURE_ON=1 SCENARIOS="s990" [MEASURE_LOOK_TICKETS=955,958] [MEASURE_LOOK_VARIANTS=high-base,high-all] \
//     ENGINE_TAG=... PEER_TAG=... bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { measuring, num } from './_measure.mjs';
import { runLine } from './_trib.mjs';
import { compareImages, decodePng, diffImage, encodePng, levelGaps, sceneStats } from '../image-diff.mjs';
import { gpuProcessMemory } from '../gpu-memory.mjs';
import { frameSummary } from '../renderer-ab.mjs';
import { ACTOR_SAMPLE, GL_SAMPLE, NIF_ERROR_RE, nifErrors, POSE_TOL, actorDrawsOf, actorShare, REGIONS, SETTLE_SAMPLE, SHADER_ERROR_RE, STILL_SUFFIX, VIEWS, WEATHER, buildPlan, channelMeans, contactSheet, counterDelta, engineStopped, faceCommand, glSummary, glareVerdict,
  placements, hourSpreadOf, holdCommands, STANCE_MIRROR, LEVELS_FROM, LEVELS_TO, levelsVerdict, pickSettings, planMinutes, poseCheck, poseOf, poseSpread, restHoursTo, settingsMismatch, settleVerdict, shaderErrors, snapCommand, SERVER_RULES, hourCheck } from '../look-ab.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', 'look-ab');
const list = (name) => (process.env[name] ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const FOG = process.env.MEASURE_LOOK_FOG && process.env.MEASURE_LOOK_FOG in WEATHER ? process.env.MEASURE_LOOK_FOG : null;
const PLAN_OPTS = { tickets: list('MEASURE_LOOK_TICKETS'), variants: list('MEASURE_LOOK_VARIANTS'), weatherOn: process.env.MEASURE_LOOK_WEATHER !== '0', fogWeather: FOG };
const SETTLE_S = num('MEASURE_SETTLE_S', 15);
const MIN_S = num('MEASURE_LOOK_MIN_S', 6);
const SPOT_MIN_S = num('MEASURE_LOOK_SPOT_MIN_S', 15);
const QUIET_S = num('MEASURE_LOOK_QUIET_S', 4);
const CAP_S = num('MEASURE_LOOK_CAP_S', 90);
const POSE_TRIES = num('MEASURE_LOOK_POSE_TRIES', 4);
const SAMPLE_S = num('MEASURE_SAMPLE_S', 5);
const WEATHER_S = num('MEASURE_LOOK_WEATHER_S', 90);
const HOUR = num('MEASURE_LOOK_HOUR', 12);
const UNCAPPED = process.env.MEASURE_UNCAPPED !== '0';
const BOOT = { retail: true, joinTimeoutMs: 420_000 };

let PLAN = null, PLAN_ERROR = null;
try { PLAN = buildPlan(PLAN_OPTS); } catch (e) { PLAN_ERROR = String(e?.message ?? e); }

export const windowSize = process.env.MEASURE_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = (PLAN ? planMinutes(PLAN, { settleS: SETTLE_S, weatherS: WEATHER_S, viewS: MIN_S + QUIET_S + 15, sampleS: SAMPLE_S, hillS: SPOT_MIN_S, capS: CAP_S }) : 15) * 60_000;
export const serverRules = SERVER_RULES; // [rules] restSky = "personal", [time] scale = 0 (OT3-979)

const sampleFrames = (ms) => `new Promise(function(r){var d=[],last=null,end=performance.now()+${ms};`
  + 'function f(t){if(last!==null)d.push(+(t-last).toFixed(3));last=t;if(t<end)requestAnimationFrame(f);else r(JSON.stringify(d));}'
  + 'requestAnimationFrame(f);})';
const READ_CFG = "(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()";
const errMsg = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 400);

/** The same file under another name: a hard link (no extra disk), else a copy. */
function alias(from, to) {
  if (from === to) return;
  rmSync(to, { force: true });
  try { linkSync(from, to); } catch { copyFileSync(from, to); }
}

// The weathers whose fog fills most of a frame: the scene check allows a dominant colour up to 80% in them.
export const THICK = new Set(['foggy', 'overcast', 'ash', 'blight', 'snow', 'blizzard']);

async function forceWeather(ctx, c, weather) {
  const idx = WEATHER[weather];
  const filed = [];
  for (const region of REGIONS) {
    try {
      await runLine(ctx, c, 'fargoth', `ChangeWeather "${region}" ${idx}`);
      const mark = `w:${region.toLowerCase()}=${idx}`;
      await c.waitFor(`String(window.omw.state.weatherOverrides||"").split(",").indexOf(${JSON.stringify(mark)}) >= 0`, 30_000, `${c.name}: ${mark} filed`);
      filed.push(region);
    } catch (e) {
      ctx.log(`  ${c.name}: ${weather} in ${region} not filed: ${errMsg(e)}`);
    }
  }
  return filed;
}

async function sample(ctx, c) {
  const rafP = c.evalAsync(sampleFrames(SAMPLE_S * 1000));
  const eng = [];
  for (const until = Date.now() + SAMPLE_S * 1000; Date.now() < until;) {
    await ctx.sleep(1000);
    const v = Number(await c.eval('window.__frameMs || 0').catch(() => 0));
    if (v > 0) eng.push(v);
  }
  return { frame: frameSummary(JSON.parse(await rafP)), engine: frameSummary(eng) };
}

const poseNow = async (c) => JSON.parse(String(await c.eval('window.omw.state.pose||"null"').catch(() => 'null')) || 'null');
const sample1 = async (c) => JSON.parse(String(await c.eval(SETTLE_SAMPLE).catch(() => 'null')) || 'null');

/** The camera every shot is taken with: first person (no body in frame), the vanity orbit off,
 *  nothing in the hands. MWScript lines through the mwscript: hook (runLine), read back. */
async function setupCamera(ctx, c) {
  await c.cmd('stance:none').catch(() => {});
  await runLine(ctx, c, 'fargoth', 'DisableVanityMode');
  await runLine(ctx, c, 'fargoth', 'PCForce1stPerson');
  const until = Date.now() + 20_000;
  let p = null;
  while (Date.now() < until) {
    p = await poseNow(c);
    if (p?.cam?.mode === 'FirstPerson') return p.cam.mode;
    await ctx.sleep(500);
  }
  throw new Error(p && !p.cam ? 'the pose mirror has no camera (an engine baked before the OT3-955 mirror: rebake)'
    : `the camera is ${p?.cam?.mode ?? '?'} after PCForce1stPerson, not FirstPerson`);
}

/** OT3-1185: runs holdCommands' steps, each read back (the item in hand, the stance mirror).
 *  Returns the new held state; a step that does not take is thrown with what the mirror says. */
async function applyHold(ctx, c, held, hold) {
  const { cmds, next } = holdCommands(held, hold);
  for (const cmd of cmds) {
    await c.cmd(cmd);
    const eq = /^equip:(.+):16$/.exec(cmd);
    if (eq) await c.waitFor(`(window.omw.state.equippedIds||"").indexOf(${JSON.stringify(eq[1])}) >= 0`, 15_000, `${eq[1]} is in hand`);
    const st = /^stance:(\w+)$/.exec(cmd);
    if (st) {
      await c.waitFor(`window.omw.state.stance === ${JSON.stringify(STANCE_MIRROR[st[1]])}`, 10_000, `the ${st[1]} stance`);
      await ctx.sleep(1500); // the draw animation ends
    }
  }
  return next;
}

/** Puts the body and the camera at `want` (poseOf) and reads it back until it matches: snap when
 *  the body is not at the spot (always on `snap`), face: from the measured position, then the
 *  mirror (10 Hz) polled for up to 4 s. Throws with the measured pose after POSE_TRIES. */
async function reachPose(ctx, c, want, { snap }) {
  let chk = null, snaps = 0;
  for (let i = 1; i <= POSE_TRIES; i++) {
    if (snap || chk?.moved) {
      await c.cmd(snapCommand(want));
      snaps++;
      snap = false;
      const until = Date.now() + 30_000;
      while (Date.now() < until) {
        const p = await poseNow(c);
        if (p && Math.hypot(p.x - want.x, p.y - want.y) <= POSE_TOL.xy) break;
        await ctx.sleep(500);
      }
      await ctx.sleep(1000); // the onGround trace and a physics step
    }
    const at = await poseNow(c);
    if (!at) throw new Error('no pose mirror');
    await c.cmd(faceCommand(at, want.yaw, want.pitch));
    for (const until = Date.now() + 4000; Date.now() < until;) {
      await ctx.sleep(300);
      chk = poseCheck(want, await poseNow(c));
      if (chk.ok) return { ...chk, tries: i, snaps };
    }
    // A camera that is not first person (the orbit came back, a death camera) is set up again.
    if (chk.camera && chk.measured?.cam && chk.measured.cam.mode !== 'FirstPerson') await setupCamera(ctx, c).catch(() => {});
  }
  throw new Error(`pose not reached after ${POSE_TRIES} tries: wanted ${JSON.stringify({ x: want.x, y: want.y, yaw: want.yaw, pitch: want.pitch })}, `
    + `measured ${JSON.stringify(chk?.measured)}: ${chk?.off.join('; ')}`);
}

/** Polls the page counters until settleVerdict says done. Returns the verdict, the samples' first
 *  (arrival) and last (at the shot) readings. */
async function settle(ctx, c, minS) {
  const t0 = Date.now();
  const samples = [];
  let first = null, last = null, v = null;
  for (;;) {
    const s = await sample1(c);
    if (s) {
      last = { ...s, t: Date.now() - t0 };
      first ??= last;
      samples.push(last);
    }
    v = settleVerdict(samples, { minMs: minS * 1000, quietMs: QUIET_S * 1000, capMs: CAP_S * 1000 });
    if (v.done || Date.now() - t0 > (CAP_S + 30) * 1000) break;
    await ctx.sleep(500);
  }
  return { verdict: v, first, last };
}

async function shootRun(ctx, run, plan) {
  const want = run.hour ?? HOUR; // OT3-925's boots rest to the ticket's own hour (the sun's)
  const out = { name: run.name, tier: run.tier, query: run.query, weather: run.weather, wantHour: want, uses: run.uses, path: run.path, asserts: run.asserts, problems: [], shots: {}, passed: [] };
  const shotsOf = (view) => plan.shots.filter((s) => s.run === run.key && s.view === view);
  let c = null;
  const bootT = Date.now();
  try {
    c = await ctx.launchClient(run.name, run.query, { ...BOOT, renderer: 'webgl2', chromeArgs: UNCAPPED ? ['--disable-gpu-vsync', '--disable-frame-rate-limit'] : [] });
    await c.dismissTour();
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, 'the character is settled').catch(() => {});
    await ctx.sleep(SETTLE_S * 1000);
    out.tierLine = (c.logMatches?.(/\[tier\] /)?.slice(-1)[0] ?? '').trim().slice(0, 200);
    out.settings = pickSettings(await c.eval(READ_CFG).catch(() => ''));
    const miss = settingsMismatch(run.params, out.settings);
    for (const m of miss) out.problems.push(`switch not applied: ${m}`);
    ctx.log(`${run.name} ${run.query}: ${out.tierLine}; ${JSON.stringify(out.settings)}${miss.length ? ` MISMATCH ${miss.join('; ')}` : ''}`);
    await c.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, 'the restore hold lapsed').catch(() => {});

    const hourOf = async () => Number(JSON.parse(String(await c.eval('window.omw.state.gameTime||"{}"').catch(() => '{}')) || '{}').gameHour);
    const h0 = await hourOf();
    const rest = restHoursTo(h0, want);
    out.rest = { h0, hours: rest };
    if (rest > 0) {
      // OT3-979: the rest is the engine's clock jump, which the jump detector turns into a
      // WorldTimeRequest; the server's TimeOffset then says how much of it this clock keeps. So
      // wait for the request, then for the clock to stop moving (a handed-back rest slews over
      // ~6 s), and only then read it: 4 s after the rest the 17eabffd boots were still mid-slew.
      const reqs0 = Number(await c.eval('window.omw.state.timeRequests||0').catch(() => 0));
      await c.cmd(`rest:${rest}`).catch((e) => out.problems.push(`rest:${rest}: ${errMsg(e)}`));
      const sent = await c.waitFor(`Number(window.omw.state.timeRequests||0) > ${reqs0}`, 15_000, `rest:${rest} sent its WorldTimeRequest`).then(() => true, () => false);
      if (!sent) out.problems.push(`rest:${rest} sent no WorldTimeRequest (timeRequests stayed ${reqs0})`);
      let hour = await hourOf();
      for (const end = Date.now() + 30_000; Date.now() < end;) {
        await ctx.sleep(2000);
        const prev = hour;
        hour = await hourOf();
        if (Math.abs(hour - prev) < 0.02) break;
      }
      out.rest.requests = Number(await c.eval('window.omw.state.timeRequests||0').catch(() => NaN));
      out.rest.refused = Number(await c.eval('window.omw.state.timeRefused||0').catch(() => NaN));
    }
    out.hour = await hourOf();
    const hourMiss = hourCheck({ h0, rest, hour: out.hour, want });
    if (hourMiss) out.problems.push(`${hourMiss}; timeRequests ${out.rest.requests ?? '-'}, timeRefused ${out.rest.refused ?? '-'}`);
    ctx.log(`  ${run.name}: hour ${h0} -> ${out.hour} (want ${want})${hourMiss ? ` WRONG HOUR: ${hourMiss}` : ''}`);

    if (run.weather !== null) {
      out.weatherFiled = await forceWeather(ctx, c, run.weather);
      if (!out.weatherFiled.length) out.problems.push(`weather ${run.weather} not filed in any region`);
      else if (!out.weatherFiled.includes(REGIONS[0])) out.problems.push(`weather ${run.weather} not filed in ${REGIONS[0]} (the spawn's region)`);
      await ctx.sleep(WEATHER_S * 1000);
    }

    let p0 = await poseNow(c);
    assert.ok(p0, `${run.name}: the client has a pose`);
    out.joinedAt = { x: Math.round(p0.x), y: Math.round(p0.y), z: Math.round(p0.z), region: await c.eval('window.omw.state.region||""') };
    out.camera = await setupCamera(ctx, c);
    ctx.log(`  ${run.name}: camera ${out.camera}, vanity off; path ${run.path.join(' > ')}`);

    let spot = null, spotT = 0, spotCounters = null, region0 = out.joinedAt.region;
    let held = { item: null, stance: 'none' }; // setupCamera's stance:none
    for (const view of run.path) {
      const pose = poseOf(view);
      const uses = shotsOf(view);
      const firstAtSpot = pose.spot !== spot;
      let reached;
      try {
        // OT3-1185: the hands as the view wants them, before the pose (a drawn weapon is posed with).
        held = await applyHold(ctx, c, held, VIEWS[view].hold);
        if (firstAtSpot) {
          // Arrival: the snap, then (into another region) the weather's transition, then the turn.
          reached = await reachPose(ctx, c, pose, { snap: true });
          const region1 = await c.eval('window.omw.state.region||""');
          if (run.weather !== null && spot !== null && region1 !== region0) { await ctx.sleep(WEATHER_S * 1000); reached = await reachPose(ctx, c, pose, { snap: false }); }
          region0 = region1;
          spot = pose.spot;
          spotT = Date.now();
          spotCounters = await sample1(c);
          out[`at_${spot}`] = { ...reached.measured, region: region1, snaps: reached.snaps };
          ctx.log(`  ${run.name}: at the ${spot} ${JSON.stringify(out[`at_${spot}`])}`);
        } else {
          reached = await reachPose(ctx, c, pose, { snap: false });
        }
      } catch (e) {
        out.problems.push(`${view}: ${errMsg(e)}`);
        ctx.log(`  ${run.name} ${view}: POSE FAILED ${errMsg(e)}`);
        for (const s of uses) out.shots[s.file] = { error: `pose: ${errMsg(e)}` };
        if (firstAtSpot) spot = null; // the next view of this spot snaps again
        continue;
      }
      // OT3-1199: a close-up's pieces (VIEWS place), laid in front of the read-back pose once a run.
      if (VIEWS[view].place && !out[`placed_${view}`]) {
        const at = await poseNow(c);
        const lines = placements(view, at);
        try {
          for (const [rec, x, y, z, rot] of lines) await runLine(ctx, c, 'fargoth', `PlaceItem "${rec}" ${x} ${y} ${z} ${rot}`);
          out[`placed_${view}`] = lines;
          ctx.log(`  ${run.name} ${view}: placed ${lines.map((l) => l[0]).join(', ')}`);
        } catch (e) {
          out.problems.push(`${view}: could not place ${lines.map((l) => l[0]).join(', ')}: ${errMsg(e)}`);
        }
      }
      const st = await settle(ctx, c, firstAtSpot ? SPOT_MIN_S : MIN_S);
      // The settle may take a while: the pose is read again right before the shot.
      let chk = poseCheck(pose, await poseNow(c));
      if (!chk.ok) {
        try { reached = await reachPose(ctx, c, pose, { snap: chk.moved }); chk = reached; } catch (e) {
          out.problems.push(`${view}: drifted during the settle: ${errMsg(e)}`);
          for (const s of uses) out.shots[s.file] = { error: `pose drifted: ${errMsg(e)}` };
          continue;
        }
      }
      const settleRec = { settleS: Math.round(st.verdict.atMs / 100) / 10, settled: st.verdict.settled, settleReason: st.verdict.reason,
        sinceSpotS: Math.round((Date.now() - spotT) / 100) / 10, sinceBootS: Math.round((Date.now() - bootT) / 1000),
        counters: st.last, sinceSpot: counterDelta(spotCounters, st.last), duringSettle: counterDelta(st.first, st.last) };
      if (!uses.length) {
        // A view on the path that this run does not shoot: posed and settled like a shot one, so
        // the views after it are reached after the same steps as on the boots that shoot it.
        await ctx.sleep(SAMPLE_S * 1000);
        out.passed.push({ view, pose: chk.measured, ...settleRec });
        ctx.log(`  ${run.name} ${view}: passed (not shot here), settled ${settleRec.settleS} s ${settleRec.settled ? '' : `NOT: ${settleRec.settleReason}`}`);
        continue;
      }
      if (!st.verdict.settled) ctx.log(`  ${run.name} ${view}: NOT SETTLED after ${settleRec.settleS} s: ${st.verdict.reason} (shot anyway, marked)`);
      const first = join(OUT, uses[0].file);
      await c.screenshot(first);
      // A thick weather (OT3-958's Foggy, or ash/blight/blizzard) fills half the frame with its fog
      // colour by design: look14-mid's Foggy coast was 52% one colour on 01d9ab99, a real scene.
      // So does the sky of a view aimed into it (OT3-925's hill-sun, VIEWS sky).
      const img = decodePng(readFileSync(first));
      const stats = sceneStats(img, { maxDominant: THICK.has(run.weather) || VIEWS[view].sky ? 0.8 : 0.5 });
      const means = channelMeans(img);
      let still = null;
      if (run.still.includes(view)) {
        await ctx.sleep(1000);
        still = join(OUT, (uses.find((s) => s.still) ?? uses[0]).file.replace(/\.png$/, `${STILL_SUFFIX}.png`));
        await c.screenshot(still);
      }
      const perf = await sample(ctx, c);
      // OT3-964: the draw calls per frame at this pose, on a boot that counts them (?glcount=1).
      let glDraws = null;
      if (run.params.glcount) {
        const reads = [];
        for (let i = 0; i < 12; i++) { reads.push(JSON.parse(String(await c.eval(GL_SAMPLE).catch(() => 'null')) || 'null')); await ctx.sleep(250); }
        glDraws = glSummary(reads);
        if (!glDraws) out.problems.push(`${view}: no GL call count (?glcount=1 did not arm: window.__glPerFrame never had a draw)`);
      }
      // OT3-1108: the actors' own draws per frame over a second (the engine counter, every boot).
      const ad0 = JSON.parse(String(await c.eval(ACTOR_SAMPLE).catch(() => 'null')) || 'null');
      await ctx.sleep(1000);
      const actorDraws = actorDrawsOf(ad0, JSON.parse(String(await c.eval(ACTOR_SAMPLE).catch(() => 'null')) || 'null'));
      if (run.params.noactors && !(actorDraws && actorDraws.main === 0)) {
        out.problems.push(`${view}: ?noactors=1 did not hide the actors (engine actor draws ${JSON.stringify(actorDraws)}: a release engine, or the hook is missing)`);
      }
      for (const s of uses) {
        alias(first, join(OUT, s.file));
        if (still && s.still) alias(still, join(OUT, s.still));
        out.shots[s.file] = { view, scene: stats, means, frame: perf.frame, engine: perf.engine, glDraws, actorDraws, still: s.still, pose: chk.measured, poseTries: reached.tries ?? 1, ...settleRec };
      }
      if (!stats.scene) out.problems.push(`${view}: not a rendered scene (${stats.colours} colours, ${Math.round(stats.dominant * 100)}% one colour, lum ${stats.meanLum})`);
      const k = st.last ?? {};
      ctx.log(`  ${run.name} ${view}: pose ${JSON.stringify({ x: chk.measured.x, y: chk.measured.y, z: chk.measured.z, yaw: chk.measured.yaw, pitch: chk.measured.pitch, cam: chk.measured.cam?.mode })}; `
        + `settled ${settleRec.settleS} s (${settleRec.sinceSpotS} s at the ${spot}); streamfs ${k.misses} misses ${k.stallMs} ms stall, paging ${k.pagingGroups}/${k.pagingInstances}; `
        + `frame p50 ${perf.frame.p50} p95 ${perf.frame.p95} ms, engine p50 ${perf.engine.p50} ms${glDraws ? `, GL draws/frame ${glDraws.draw} (calls ${glDraws.total})` : ''}, ${stats.colours} colours lum ${stats.meanLum} -> ${uses.map((s) => s.file).join(', ')}`);
    }
    // OT3-979: the hour held for every shot (a later WorldTime or TimeOffset would slew it away).
    out.hourEnd = await hourOf();
    const endMiss = hourCheck({ h0, rest, hour: out.hourEnd, want, when: 'after the last shot' });
    if (endMiss) { out.problems.push(endMiss); ctx.log(`  ${run.name}: WRONG HOUR ${endMiss}`); }
    const heap = await c.cdp('Runtime.getHeapUsage').catch(() => null);
    const mem = JSON.parse(await c.eval('JSON.stringify(window.__omwMem ? { heapMb: window.__omwMem.heapMb, peakMb: window.__omwMem.peakMb } : null)').catch(() => 'null'));
    out.memory = { jsHeapUsedMb: heap ? Math.round(heap.usedSize / 1048576) : null, wasmHeapMb: mem?.heapMb ?? null, wasmPeakMb: mem?.peakMb ?? null, gpu: gpuProcessMemory(c.chromePid) };
  } catch (e) {
    // OT3-925: an engine whose frame threw answers no harness command any more, so the step that
    // failed only says "timeout" (look925 on b7c67860: "DisableVanityMode failed: timeout", while
    // the console said the frame threw in glGenQueriesEXT). Name the exception, not the timeout.
    const stopped = engineStopped(c?.jsErrors?.());
    const msg = stopped ? `the engine stopped (${stopped}); then: ${errMsg(e)}` : errMsg(e);
    out.problems.push(`ERROR ${msg}`);
    ctx.log(`${run.name}: ERROR ${msg}`);
    if (stopped) out.engineStopped = stopped;
  } finally {
    // A frame that threw fails the boot even when every step after it happened to pass.
    if (!out.engineStopped) {
      const stopped = engineStopped(c?.jsErrors?.());
      if (stopped) { out.engineStopped = stopped; out.problems.push(`the engine stopped: ${stopped}`); ctx.log(`  ${run.name}: ENGINE STOPPED ${stopped}`); }
    }
    // OT3-918: what the boot's console says about its shaders and techniques, the whole boot
    // (a technique is built at load and again on a chain change). Recorded for every boot; a run
    // with the 'shaders' assert (?ppchain=bloomlinear) fails on any.
    out.shaderErrors = shaderErrors(c?.logMatches?.(SHADER_ERROR_RE) ?? []);
    for (const l of out.shaderErrors.slice(0, 10)) ctx.log(`  ${run.name}: SHADER ${l.slice(0, 240)}`);
    if (run.asserts?.includes('shaders')) {
      if (!c?.logMatches) out.problems.push('no console to read for shader errors');
      else if (out.shaderErrors.length) out.problems.push(`${out.shaderErrors.length} shader/technique error line(s): ${out.shaderErrors.slice(0, 3).map((l) => l.slice(0, 160)).join(' | ')}`);
      else ctx.log(`  ${run.name}: no shader compile/link failure or technique error in the console (${run.query})`);
    }
    // OT3-1131: what the boot's console says about NIF loads and the mesh fix list. Recorded for
    // every boot; a run with the 'nif' assert fails on any.
    out.nifErrors = nifErrors(c?.logMatches?.(NIF_ERROR_RE) ?? []);
    for (const l of out.nifErrors.slice(0, 10)) ctx.log(`  ${run.name}: NIF ${l.slice(0, 240)}`);
    if (run.asserts?.includes('nif')) {
      if (!c?.logMatches) out.problems.push('no console to read for NIF errors');
      else if (out.nifErrors.length) out.problems.push(`${out.nifErrors.length} NIF / mesh fix error line(s): ${out.nifErrors.slice(0, 3).map((l) => l.slice(0, 160)).join(' | ')}`);
      else ctx.log(`  ${run.name}: no NIF load error or mesh fix mismatch in the console (${run.query})`);
    }
    await c?.close?.();
  }
  return out;
}

/** OT3-1104: the empty green levels of a shot (levelGaps over LEVELS_FROM..LEVELS_TO), or null. */
function gapsOf(file) {
  if (!existsSync(file)) return null;
  try { return levelGaps(decodePng(readFileSync(file)), { from: LEVELS_FROM, to: LEVELS_TO }); } catch { return null; }
}

function compare(a, b, diffPath) {
  if (!existsSync(a) || !existsSync(b)) return { error: 'a screenshot is missing' };
  try {
    const ia = decodePng(readFileSync(a)), ib = decodePng(readFileSync(b));
    const cmp = compareImages(ia, ib);
    if (diffPath) writeFileSync(diffPath, encodePng(diffImage(ia, cmp)));
    return { ssim: cmp.ssim, diffShare: cmp.diffShare, meanDelta: cmp.meanDelta };
  } catch (e) {
    return { error: errMsg(e) };
  }
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1; docs/MEASUREMENTS.md)'); return; }
  if (!existsSync(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  assert.ok(PLAN, `the plan: ${PLAN_ERROR}`);
  mkdirSync(OUT, { recursive: true });
  ctx.log(`tickets ${PLAN.tickets.join(', ')}: ${PLAN.runs.length} boots, ${PLAN.shots.length} shots, ${PLAN.pairs.length} pairs; window ${windowSize}; settle ${MIN_S}/${SPOT_MIN_S} s min, ${QUIET_S} s quiet, ${CAP_S} s cap; `
    + `hour ${HOUR}, weather ${PLAN_OPTS.weatherOn ? 'clear' : 'as is'} / ${FOG ?? 'foggy'} (${WEATHER_S} s); ${SAMPLE_S} s a view, frame cap ${UNCAPPED ? 'off' : 'on'}; budget ${Math.round(timeoutMs / 60_000)} min`);
  const runs = [];
  for (const r of PLAN.runs) runs.push(await shootRun(ctx, r, PLAN));

  const rows = PLAN.shots.map((s) => {
    const r = runs.find((x) => x.name === PLAN.runs.find((p) => p.key === s.run).name);
    const shot = r.shots[s.file];
    const row = { ticket: s.ticket, variant: s.variant, view: s.view, file: s.file, boot: r.name, tier: r.tier, query: r.query, weather: r.weather };
    if (!shot || shot.error) return { ...row, error: shot?.error ?? (r.problems.find((p) => p.startsWith('ERROR')) || 'not shot') };
    Object.assign(row, { means: shot.means ?? null, frameP50: shot.frame.p50, frameP95: shot.frame.p95, frameP99: shot.frame.p99, engineP50: shot.engine.p50, glDraws: shot.glDraws ?? null, actorDraws: shot.actorDraws ?? null, colours: shot.scene.colours, meanLum: shot.scene.meanLum,
      pose: shot.pose, poseTries: shot.poseTries, settleS: shot.settleS, settled: shot.settled, settleReason: shot.settleReason, sinceSpotS: shot.sinceSpotS, sinceBootS: shot.sinceBootS,
      streamfs: shot.counters ? { misses: shot.counters.misses, stallMs: shot.counters.stallMs, bytes: shot.counters.bytes, hits: shot.counters.hits, evictions: shot.counters.evictions } : null,
      paging: shot.counters ? { groups: shot.counters.pagingGroups, instances: shot.counters.pagingInstances } : null,
      sinceSpot: shot.sinceSpot, duringSettle: shot.duringSettle });
    if (s.still) {
      const st = compare(join(OUT, s.file), join(OUT, s.still), null);
      Object.assign(row, { still: s.still, stillSsim: st.ssim ?? null, stillDiffShare: st.diffShare ?? null });
    }
    return row;
  });
  for (const p of PLAN.pairs) {
    const diff = p.b.replace(/\.png$/, '-diff.png');
    const cmp = compare(join(OUT, p.a), join(OUT, p.b), join(OUT, diff));
    const row = rows.find((x) => x.ticket === p.ticket && x.variant === p.variant && x.view === p.view);
    Object.assign(row, { against: p.base, ssim: cmp.ssim ?? null, diffShare: cmp.diffShare ?? null, diff: cmp.error ? null : diff, diffError: cmp.error });
    const baseRow = rows.find((x) => x.ticket === p.ticket && x.variant === p.base && x.view === p.view);
    if (row.glDraws && baseRow?.glDraws) row.glDrawsDelta = row.glDraws.draw - baseRow.glDraws.draw;
    // OT3-1108: the share of the base's draws the hidden actors (and, with noshadow, their and
    // everything's shadows) were.
    if (p.ticket === 'OT3-1108') {
      row.actorShare = actorShare(baseRow?.glDraws, row.glDraws);
      ctx.log(`OT3-1108 ${p.view}: ${p.variant}: ${row.actorShare === null ? 'no share (a count missing)' : `${Math.round(row.actorShare * 1000) / 10}% of the draws`}; engine actor draws with them ${JSON.stringify(baseRow?.actorDraws ?? null)}`);
    }
    ctx.log(`${p.ticket} ${p.view}: ${p.variant} vs ${p.base}: ${cmp.error ?? `ssim ${cmp.ssim}, ${Math.round(cmp.diffShare * 1000) / 10}% differ`}; frame p50 ${row.frameP50} vs ${baseRow?.frameP50} ms`
      + (Number.isFinite(row.glDrawsDelta) ? `; GL draws/frame ${row.glDraws.draw} vs ${baseRow.glDraws.draw} (${row.glDrawsDelta >= 0 ? '+' : ''}${row.glDrawsDelta})` : ''));
    if (p.asserts.includes('glare')) {
      // OT3-925: the glare must draw (the variant's frame brighter and warmer than the base's).
      row.glare = glareVerdict(baseRow?.means, row.means);
      ctx.log(`${p.ticket} ${p.view}: ${p.variant} against ${p.base}: ${row.glare.reason} (luminance ${row.glare.dLum}, red - blue ${row.glare.dWarm}; means ${JSON.stringify(row.means)} vs ${JSON.stringify(baseRow?.means ?? null)})`);
    }
    if (p.asserts.includes('levels')) {
      // OT3-1104: the night shot must have every dark green level (the dither reached the frame);
      // the baseline's gaps (?dither=0: the posterized levels) are recorded beside it.
      const ga = gapsOf(join(OUT, p.a)), gb = gapsOf(join(OUT, p.b));
      row.levels = { ...levelsVerdict(gb), gaps: gb?.gaps ?? null, baseGaps: ga?.gaps ?? null };
      ctx.log(`${p.ticket} ${p.view}: ${p.variant}: ${row.levels.reason}; ${p.base} empty levels ${ga ? (ga.gaps.join(',') || 'none') : '?'}`);
    }
  }
  const glareFails = rows.filter((r) => r.glare && !r.glare.ok).map((r) => `${r.ticket} ${r.variant} ${r.view}: ${r.glare.reason}`)
    .concat(rows.filter((r) => r.levels && !r.levels.ok).map((r) => `${r.ticket} ${r.variant} ${r.view}: ${r.levels.reason}`));
  for (const r of rows) if (r.still) ctx.log(`${r.ticket} ${r.variant} ${r.view}: standing still 1 s apart: ssim ${r.stillSsim} (${Math.round((r.stillDiffShare ?? 0) * 1000) / 10}% differ)`);

  // The same named view is the same camera on every boot, and the boots' clocks agree.
  const spread = poseSpread(rows.filter((r) => r.pose).map((r) => ({ view: r.view, boot: r.boot, pose: r.pose })));
  for (const v of spread) ctx.log(`pose spread ${v.view} over ${v.boots} boots: ${JSON.stringify(v.spread)}${v.ok ? '' : ' TOO WIDE'}`);
  const hours = runs.map((r) => r.hour).filter(Number.isFinite);
  // Boots at another hour on purpose (OT3-925's sun) are compared with their own kind only.
  const hourSpread = hourSpreadOf(runs.map((r) => ({ want: r.wantHour, hour: r.hour })));
  const unsettled = rows.filter((r) => r.settled === false).map((r) => `${r.file} (${r.settleReason})`);
  for (const u of unsettled) ctx.log(`NOT SETTLED: ${u}`);
  const failures = runs.flatMap((r) => r.problems.map((p) => `${r.name} ${r.query}: ${p}`))
    .concat(spread.filter((v) => !v.ok).map((v) => `view ${v.view} differs across boots: ${JSON.stringify(v.spread)}`))
    .concat(hourSpread > 0.25 ? [`the boots' clocks differ by ${hourSpread} h (${hours.join(', ')})`] : [])
    .concat(glareFails);
  const index = { measure: 'look-ab', tickets: PLAN.tickets, window: windowSize, smokeGl: process.env.SMOKE_GL ?? null, uncapped: UNCAPPED,
    hour: HOUR, weatherS: WEATHER_S, sampleS: SAMPLE_S, views: Object.fromEntries(Object.entries(VIEWS).map(([k, v]) => [k, { ...poseOf(k), what: v.what }])),
    settle: { signal: 'StreamFS misses/bytes/reads in flight + __omwPagingStats groups/instances unchanged and __frameMs steady', minS: MIN_S, spotMinS: SPOT_MIN_S, quietS: QUIET_S, capS: CAP_S },
    poseTol: POSE_TOL, poseSpread: spread, hourSpread, unsettled,
    boots: runs.map(({ shots, ...r }) => r), shots: rows, pass: failures.length === 0, failures };
  writeFileSync(join(OUT, 'index.json'), JSON.stringify(index, null, 2) + '\n');
  writeFileSync(join(OUT, 'index.html'), contactSheet(PLAN, rows));
  ctx.log(`RESULT: ${failures.length ? 'FAIL' : 'PASS'}: ${rows.filter((r) => !r.error).length}/${rows.length} shots -> ${join(OUT, 'index.json')} (contact sheet index.html)${failures.length ? `: ${failures.slice(0, 8).join('; ')}` : ''}`);
  ctx.log('NOT JUDGED: which picture is better. Read harness-out/look-ab/index.html.');
  assert.equal(failures.length, 0, failures.join('; '));
}
