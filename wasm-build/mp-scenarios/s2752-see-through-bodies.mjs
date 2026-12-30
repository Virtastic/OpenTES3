// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2752 (OT3-2752): SEE-THROUGH BODIES STAY OUT OF THE DEPTH OF THE SCREEN EFFECTS, in pictures and in numbers. A MEASUREMENT: it
// SKIPS unless MEASURE_ON=1. Two retail clients, B on high, 8:00, clear, no wind. B looks at A on the street of Seyda Neen, then at A
// in the air before the hill; A solid, under Chameleon 40, 50 and 60, and under Invisibility. Each picture of A is followed by two
// without A: what stands still between those two is compared (strayOf, server/test/s2752plan.test.ts).
// The effects come from the game's own potions: the server refuses a spell of the hook mintspell: as below its price (finding 1690).
//
// FAILS: the most see-through A changes a piece of the picture by more than its limit; a solid A changes next to nothing (not in the
// picture: worthless); an effect is not on; a pose, an effect of A or the hour is missed.
// Somebody who walks through the picture with A alone fails it too: look at the picture first.
// FOR THE EYE: one's own fists under Invisibility, as they always were; and 40, 50 and 60 are equal steps, and the rule changes between 50 and 60. Is that step like the one before it?
//
//   MEASURE_ON=1 HARNESS_LANES=1 HARNESS_RETRY=0 HARNESS_RENDERER=both SCENARIOS=s2752 ENGINE_TAG=... PEER_TAG=... bash ci/jenkins/run-harness.sh
//
// RETAIL DATA REQUIRED; a TEST_HOOKS engine. WRITTEN, NOT RUN (2026-12-25): the poses and the limits are reckoned, not tried.
import assert from 'node:assert/strict';
import { BOOT, RETAIL } from './_phase.mjs';
import { measuring } from './_measure.mjs';
import { errMsg } from './_abrun.mjs';
import { forceWeather, pinHour, poseNow, reachPose, setupCamera, snapToSpot } from './_fixedpose.mjs';
import { awaitSky, openPass } from './_webgpuab.mjs';
import { LEVITATION, drinkLevitation, give } from './_journey.mjs';
import { SERVER_RULES, SPOTS, SUN_HOUR, VIEWS, faceCommand } from '../look-ab.mjs';
import { CLEAR } from '../drawup.mjs';
import { HIDE_PAGE_NOTES } from '../webgpu-walk.mjs';

export const windowSize = '1920,1080';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 60 * 60_000;
export const serverRules = SERVER_RULES; // frozen clock, personal rest sky

const REGIONS = ['Bitter Coast Region', 'Ascadian Isles Region'];
const EFFECTS = ['ssao', 'contact', 'godrays', 'bloom'];
const SUN = VIEWS['hill-sun'];
/** ahead: units from B to A; aside: degrees to the right of the middle; up: A's feet over B's (0: on the ground); away: where A waits, out of sight.
 *  limit: of 255; the body alone, one twentieth there, makes up to 10 before a bright sky. */
export const SCENES = [
  { name: 'street', from: 'spawn', yaw: VIEWS.street.yaw, pitch: 6, ahead: 300, aside: 0, up: 0, away: 'hill', limit: 8, what: 'on the street' },
  { name: 'air', from: 'hill', yaw: SUN.yaw, pitch: SUN.pitch, ahead: 420, aside: 10, up: 160, away: 'spawn', limit: 14, what: 'in the air, the sun beside' },
];
const CHAM20 = 'p_chameleon_e', CHAM10 = 'p_chameleon_s', INVISIBLE = 'p_invisibility_e'; // 20 for 60 s, 10 for 30 s, 60 s
export const STATES = [
  { name: 'solid', drinks: [], alpha: 1, what: 'A solid' },
  { name: 'cham40', drinks: [CHAM20, CHAM20], alpha: 0.6, what: 'Chameleon 40' },
  { name: 'cham50', drinks: [CHAM20, CHAM20, CHAM10], alpha: 0.5, what: 'Chameleon 50' },
  { name: 'cham60', drinks: [CHAM20, CHAM20, CHAM20], alpha: 0.4, what: 'Chameleon 60: is the step from 50 like the step from 40 to 50' },
  { name: 'faint', drinks: [INVISIBLE], alpha: 0.05, judged: true, what: 'Invisibility' },
];
const SOLID_MIN = 30;

/** The largest change of brightness (0 to 255, signed) a piece of `size` pixels square shows between `img` and the two pictures without A, where those two agree. */
export function strayOf(img, without, again, size = 16) {
  let worst = 0, still = 0, at = null;
  const lum = (d, o) => 0.2126 * d[o] + 0.7152 * d[o + 1] + 0.0722 * d[o + 2];
  for (let y = 0; y + size <= img.height; y += size) for (let x = 0; x + size <= img.width; x += size) {
    let a = 0, b = 0, c = 0;
    for (let j = y; j < y + size; j++) for (let i = x; i < x + size; i++) {
      const o = (j * img.width + i) * 4;
      a += lum(img.data, o); b += lum(without.data, o); c += lum(again.data, o);
    }
    const n = size * size;
    if (Math.abs(b - c) / n > 1) continue;
    still++;
    const d = (a - (b + c) / 2) / n;
    if (Math.abs(d) > Math.abs(worst)) { worst = d; at = [x, y]; }
  }
  return { worst: Math.round(worst * 10) / 10, at, still: still / (Math.floor(img.width / size) * Math.floor(img.height / size)) };
}

/** Where A stands for B at `from`. */
export const standAt = (from, s) => {
  const r = (s.yaw + s.aside) * Math.PI / 180;
  return { x: from.x + s.ahead * Math.sin(r), y: from.y + s.ahead * Math.cos(r), z: from.z + 60 };
};

/** Is A where it should be: at `spot`, and in the air within the height that keeps it in the picture (a faint A outside it would pass for nothing seen)? */
export const inPlace = (at, spot, s, floor) => Math.hypot(at.x - spot.x, at.y - spot.y) <= 40 && (!s.up || (at.z >= floor + s.up - 40 && at.z <= floor + s.up + 80));

/** A goes straight up until its feet are at height z, and hovers. */
async function climb(ctx, a, z) {
  for (const until = Date.now() + 20_000; (await poseNow(a)).z < z - 15;) {
    const p = await poseNow(a);
    assert.ok(Date.now() < until, `A did not rise to ${Math.round(z)} (at ${Math.round(p.z)})`);
    await a.cmd(`face:${p.x},${p.y + 10},${p.z + 2000}`);
    await a.cmd('walk:0,1,300:run');
    await ctx.sleep(900);
  }
}

export default async function run(ctx) {
  if (!measuring()) { ctx.log('SKIP: a measurement scenario (set MEASURE_ON=1)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const pass = openPass(ctx, { dir: 's2752', title: 's2752 see-through bodies and the screen effects', ticket: 'OT3-2752', sampleS: 1,
    intro: 'Each state of A, then the same place without A.' });
  const { failures, renderer: R } = pass;
  const fail = (m) => { failures.push(m); ctx.log(`  FAIL ${m}`); };
  const a = await ctx.launchClient('body-a', '&tier=low', { ...BOOT, startCell: 'Seyda Neen' });
  const b = await ctx.launchClient('eye-b', '&tier=high&wind=0&ssao=1&contact=1', { ...BOOT, startCell: 'Seyda Neen' });
  pass.client(b);
  for (const c of [a, b]) {
    await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 180_000, `${c.name} is settled`);
    await c.dismissTour().catch(() => {});
    await setupCamera(ctx, c);
  }
  await b.eval(HIDE_PAGE_NOTES).catch(() => {});
  await b.cmd('plates:off');
  const missing = JSON.parse(await b.eval(`JSON.stringify(${JSON.stringify(EFFECTS)}.filter(function(k){return !(window.__omwFx||{})[k];}))`));
  if (missing.length) fail(`not on for B: ${missing.join(', ')}`);
  const h = await pinHour(ctx, b, SUN_HOUR);
  if (h.problem) fail(h.problem);
  const filed = await forceWeather(ctx, b, REGIONS, CLEAR);
  for (const r of REGIONS) if (!filed.includes(r)) fail(`clear weather not filed for ${r}`);
  await awaitSky(ctx, b, CLEAR, { timeoutS: 180 });

  const idA = await a.eval('window.omw.state.playerId');
  const row = `((JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(idA))}]||{}).fade||null)`;
  const alphaIs = (want) => b.waitFor(`(function(f){return !!f && Math.abs(f.alpha-${want}) < 0.011;})(${row})`, 75_000, `B's engine draws A at ${want}`);
  for (const id of new Set(STATES.flatMap((st) => st.drinks))) {
    await give(ctx, a, id, SCENES.length * STATES.flatMap((st) => st.drinks).filter((x) => x === id).length);
  }
  const seen = [];
  for (const s of SCENES) {
    try {
      await snapToSpot(ctx, a, SPOTS[s.away]);
      await snapToSpot(ctx, b, SPOTS[s.from]);
      const from = await poseNow(b), eye = { ...from, yaw: s.yaw, pitch: s.pitch }, spot = standAt(from, s);
      await reachPose(ctx, b, eye, { snap: false });
      await pass.shot(b, `${s.name}-settled`, { what: 'the place before A comes' });
      for (const st of STATES) {
        const name = `${s.name}-${st.name}`;
        await snapToSpot(ctx, a, spot);
        await alphaIs(1);
        // Everything A drinks is over after a minute, so the place has settled before.
        if (s.up) { await drinkLevitation(ctx, a, 2); await climb(ctx, a, from.z + s.up); }
        await a.cmd(faceCommand(await poseNow(a), s.yaw + 180, 0));
        for (const id of st.drinks) { await a.cmd(`use:${id}`); await ctx.sleep(600); }
        await alphaIs(st.alpha);
        await ctx.sleep(4000); // the swirl of the potions
        const x = await pass.shot(b, name, { what: `${st.what}, ${s.what}`, settle: false });
        const stood = await poseNow(a);
        if (!inPlace(stood, spot, s, from.z)) fail(`${name}: A is not at its place: ${JSON.stringify(stood)}`);
        await alphaIs(st.alpha); // it was still so when the picture was taken
        await snapToSpot(ctx, a, SPOTS[s.away]);
        const p = await pass.shot(b, `${name}-without`, { what: 'the same without A' });
        const q = await pass.shot(b, `${name}-again`, { what: 'once more without A' });
        for (const id of new Set([...st.drinks, LEVITATION.id])) await a.cmd(`dispel:${id}`); // levitation too: it adds up, and A would climb too far
        const m = strayOf(x.img, p.img, q.img);
        seen.push({ scene: s.name, state: st.name, ...m });
        pass.note(name, `largest change of a piece: ${m.worst} of 255 at ${m.at}; ${Math.round(m.still * 100)}% of the picture stood still`);
        ctx.log(`BODY ${name} [${R}]: largest change ${m.worst} of 255 at ${m.at}, ${Math.round(m.still * 100)}% still`);
        if (m.still < 0.4) fail(`${name}: only ${Math.round(m.still * 100)}% of the picture stood still: nothing to compare`);
        if (st.name === 'solid' && Math.abs(m.worst) < SOLID_MIN) fail(`${name}: a solid A changes only ${m.worst}: not in the picture`);
        if (st.judged && Math.abs(m.worst) > s.limit) fail(`${name}: changes a piece of the picture by ${m.worst} of 255 (at most ${s.limit})`);
      }
    } catch (e) { fail(`${s.name}: ${errMsg(e)}`); }
  }
  try { // for the eye: one's own fists, which keep their depth: they must look as they always did
    await give(ctx, b, INVISIBLE, 1);
    await b.cmd('stance:weapon');
    await ctx.sleep(2000);
    await pass.shot(b, 'own-solid', { what: 'my own fists' });
    await b.cmd(`use:${INVISIBLE}`);
    await ctx.sleep(5000);
    await pass.shot(b, 'own-faint', { what: 'my own fists under Invisibility: still hands, not a tangle', settle: false });
  } catch (e) { fail(`own hands: ${errMsg(e)}`); }
  pass.manifest.checks.seen = seen;
  await pass.endClient(b);
  pass.finish();
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  assert.equal(failures.length, 0, failures.slice(0, 20).join('; '));
}
