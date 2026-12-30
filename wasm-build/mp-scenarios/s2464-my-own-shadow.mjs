// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2464 (OT3-1211): IN FIRST PERSON THE PLAYER HAS A SHADOW. One place, one hour, two boots: ?ownshadow=0 and ?ownshadow=1. The sun at the player's back, the eye 45 degrees down: the player's shadow
// lies in the middle of the picture. Standing, crouching, a sword drawn, a torch in the other hand, a werewolf; then the sword held up towards the sun.
// WANTED, picture against picture: the ground before the player is darker with the switch on, in every posture; the far part of the picture is the same (the body itself is nowhere to be seen); the sword and
// the hand towards the sun are as bright as without it (no blotch of the player's own body on them). Whether the shadow crouches, holds the sword and has a wolf's shape is for the eye: harness-out/s2464/.
// SEAMS (logged): snapto:, face:, equip:, stance:, walk:0,0 with sneak held, mwscript: BecomeWerewolf. BY HAND, not here: swimming, invisible, a room, a third person's view and back,
// and a bow with an arrow on it, then darts in its place: their sound is heard once.
// ASSUMPTION ONLY A REAL RUN CAN CONFIRM: at three the sun stands 35 to 60 degrees high on the hill, so the shadow ends inside the picture; the light is read from the page and logged.
// S2464_TIER=high|mid|low. Needs an image with OT3-1211. RETAIL, managed peer, TEST_HOOKS. Unrun at commit time.
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { filmSheet } from '../film.mjs';
import { decodePng } from '../image-diff.mjs';
import { REGIONS, SERVER_RULES, WEATHER, poseOf } from '../look-ab.mjs';
import { atPose, bootClient, faultLines, sameWorld } from './_abrun.mjs';
import { RETAIL } from './_phase.mjs';
import { RENDERER, TIERS } from './_shore.mjs';
import { runLine, seam } from './_trib.mjs';
import { yawAlong } from './s2004-shadow-from-behind.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 40 * 60_000;
export const serverRules = SERVER_RULES;
export const windowSize = '1280,720';
export const SPOT = 'hill-coast', HOUR = 15, DOWN = 45;
export const SWORD = ['iron longsword', 16], TORCH = ['torch', 17];
/** Of the picture. GROUND: where the shadow of somebody 130 high lies. FAR: ground it cannot reach. HANDS: the sword and the hand that holds it. */
export const GROUND = { x: 0.44, y: 0.74, w: 0.12, h: 0.16 }, FAR = { x: 0, y: 0, w: 1, h: 0.3 }, HANDS = { x: 0.55, y: 0.5, w: 0.4, h: 0.4 };
export const DARKER = 0.1, SAME = 0.02, BLOTCH = 0.08;
export const STEPS = ['stand', 'crouch', 'sword', 'towards-the-sun', 'torch', 'wolf'];
const TIER = TIERS.includes(process.env.S2464_TIER ?? '') ? process.env.S2464_TIER : 'high';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's2464', `${RENDERER}-${TIER}`);

/** The mean brightness of a part of a picture, 0 to 255. */
export function brightness({ width, height, data }, r) {
  let sum = 0, n = 0;
  for (let y = Math.floor(r.y * height); y < Math.floor((r.y + r.h) * height); y++) {
    for (let x = Math.floor(r.x * width); x < Math.floor((r.x + r.w) * width); x++, n++) {
      const i = 4 * (y * width + x);
      sum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    }
  }
  return sum / Math.max(1, n);
}
/** One posture, `off` and `on` each { ground, far, hands }: what is wrong. */
export function ownShadowSays(step, off, on) {
  const out = [], apart = (k) => Math.abs(on[k] - off[k]) / Math.max(1, off[k]);
  if (step === 'towards-the-sun') {
    if (apart('hands') > BLOTCH) out.push(`${step}: the sword and the hand are ${off.hands.toFixed(1)} bright without the shadow and ${on.hands.toFixed(1)} with it`);
    return out;
  }
  if (!(on.ground <= off.ground * (1 - DARKER))) out.push(`${step}: no shadow on the ground before the player (${off.ground.toFixed(1)} without, ${on.ground.toFixed(1)} with the switch)`);
  if (apart('far') > SAME) out.push(`${step}: the far ground changed too (${off.far.toFixed(1)} to ${on.far.toFixed(1)}): something of the body is in the picture, or the light is another`);
  return out;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-2,-9')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  mkdirSync(OUT, { recursive: true });
  const failures = [], got = { off: {}, on: {} }, files = {};
  for (const side of ['off', 'on']) {
    const c = await bootClient(ctx, RENDERER, `ownshadow-${side}`, `&tier=${TIER}&ownshadow=${side === 'on' ? 1 : 0}`);
    const cfg = String(await c.eval("(function(){try{var fs=(typeof FS!=='undefined')?FS:(window.Module&&Module.FS);return fs?fs.readFile('/settings.cfg',{encoding:'utf8'}):''}catch(e){return ''}})()").catch(() => ''));
    if (cfg) assert.equal(/^web own shadow = true$/m.test(cfg), side === 'on', `the page wrote the switch (${side})`);
    failures.push(...await sameWorld(ctx, c, { hour: HOUR, regions: REGIONS.slice(0, 2), weather: WEATHER.clear }));
    const spot = poseOf(SPOT);
    await atPose(ctx, c, spot);
    const sun = JSON.parse(String(await c.eval('JSON.stringify(window.__omwShadowStats||null)')) || 'null');
    assert.ok(sun?.light, `no shadow light at ${HOUR}:00 (${JSON.stringify(sun)}): a release bake, or shadows off`);
    ctx.log(`  ${side}: the sun stands ${sun.elev} degrees high`);
    const yaw = yawAlong(sun.dx, sun.dy), before = { ...spot, yaw, pitch: DOWN }, sunwards = { ...spot, yaw: yaw + 180, pitch: 0 };
    const equip = async ([id, slot]) => {
      seam(ctx, c, `equip:${id}`);
      await c.cmd(`equip:${id}:${slot}`);
      await c.waitFor(`(window.omw.state.equippedIds||"").toLowerCase().indexOf(${JSON.stringify(id)}) >= 0`, 20_000, `${id} in the hand`);
    };
    const take = async (step, pose, held = async () => {}) => {
      await atPose(ctx, c, pose, { snap: step === 'stand' });
      await held();
      await ctx.sleep(2_500);
      const file = `${STEPS.indexOf(step) + 1}-${step}-${side}.png`;
      await c.screenshot(join(OUT, file));
      const img = decodePng(readFileSync(join(OUT, file)));
      got[side][step] = { ground: brightness(img, GROUND), far: brightness(img, FAR), hands: brightness(img, HANDS) };
      (files[step] ??= []).push({ file, ms: side === 'on' ? 1 : 0 });
    };
    await take('stand', before);
    await take('crouch', before, () => c.cmd('walk:0,0,6000:sneak'));
    await ctx.sleep(5_000);
    await equip(SWORD);
    await c.cmd('stance:weapon');
    await take('sword', before);
    await take('towards-the-sun', sunwards);
    await equip(TORCH);
    await take('torch', before);
    await c.cmd('stance:none');
    seam(ctx, c, 'BecomeWerewolf by a script line');
    await runLine(ctx, c, 'fargoth', 'Player->BecomeWerewolf');
    await ctx.sleep(8_000);
    await take('wolf', before);
    if (RENDERER === 'webgpu') failures.push(...faultLines(c));
    c.close();
  }
  for (const step of STEPS) {
    const { off, on } = { off: got.off[step], on: got.on[step] };
    ctx.log(`OWN SHADOW ${step}: ground ${off.ground.toFixed(1)} -> ${on.ground.toFixed(1)}, far ${off.far.toFixed(1)} -> ${on.far.toFixed(1)}, hands ${off.hands.toFixed(1)} -> ${on.hands.toFixed(1)}`);
    failures.push(...ownShadowSays(step, off, on));
  }
  const LOOK = { stand: 'A whole person, feet at the player\'s feet.', crouch: 'It crouches.', sword: 'It holds the sword.', 'towards-the-sun': 'No blotch on the sword and the hand.', torch: 'It holds the torch; one light, not two.', wolf: 'A wolf\'s shape.' };
  writeFileSync(join(OUT, 'index.html'), filmSheet(`s2464, ${RENDERER}, ${TIER}: the player's own shadow, left without, right with the switch`,
    STEPS.map((s) => ({ name: s, what: 'without, with', look: LOOK[s], frames: files[s] }))));
  if (failures.length) assert.fail(failures.join('\n'));
  ctx.log('PASS: in first person the player has a shadow, and nothing else of the picture changed');
}
