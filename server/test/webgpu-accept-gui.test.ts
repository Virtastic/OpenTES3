// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-253 (WG11): what the first run of s1011-webgpu-gui (webgpu-b7c6786, Arc, HARNESS_RENDERER=both)
// showed to be the scenario's own failures, on both renderers, pinned without a browser:
//   - the chargen windows "never came up": the ?start= deep-link's QA auto-chargen (index.html
//     OPENMW_QA_AUTOCHARGEN) answered each the frame it opened. The page leaves it out for
//     &autochargen=0 (GUI_BOOT_QUERY), and a chargen mode closed from outside its buttons takes its
//     window with it once creation is over (WindowManager::closeChargenWindowOf);
//   - the first inventory was "not a rendered scene": a real dim frame (guiSceneProblem, dim rule);
//   - the second tour's main-menu click missed at the remembered point, the only one tried (retryFirst);
//   - the map window kept the world map, so the second tour's maps were swapped (mapBack);
//   - the dialogue pair differed behind the window, where the walk up ended (pairBox).
// Skips when wasm-build/, openmw/ or play/ is absent (the server image).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const LIB = join(ROOT, 'wasm-build', 'webgpu-accept.mjs');
const S1011 = join(ROOT, 'wasm-build', 'mp-scenarios', 's1011-webgpu-gui.mjs');
const WM = join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui', 'windowmanagerimp.cpp');
const CC = join(ROOT, 'openmw', 'apps', 'openmw', 'mwgui', 'charactercreation.cpp');
const PAGE = join(ROOT, 'play', 'index.html');
const SETTINGS = join(ROOT, 'openmw', 'files', 'settings-default.cfg');
const opts = [LIB, S1011, WM, CC, PAGE, SETTINGS].every((p) => existsSync(p)) ? {} : { skip: 'wasm-build/, openmw/ or play/ is not part of the server image' };

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const lib = async (): Promise<Any> => import(LIB);
const read = (p: string) => readFileSync(p, 'utf8');
/** The body of a C++ function, from its signature to the next top-level-in-namespace closing brace. */
function cppBody(src: string, signature: string): string {
  const at = src.indexOf(signature);
  assert.ok(at >= 0, `found ${signature}`);
  const open = src.indexOf('{', at);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(open, i + 1);
  }
  throw new Error(`unbalanced ${signature}`);
}

// What the page does with a query: the OPENMW_QA_AUTOCHARGEN line of index.html, run on its own.
function autochargenFor(search: string): boolean {
  const line = read(PAGE).split('\n').find((l) => l.includes("ENV.OPENMW_QA_AUTOCHARGEN='1'"));
  assert.ok(line, 'index.html sets OPENMW_QA_AUTOCHARGEN');
  const ENV: Record<string, string> = {};
  new Function('location', 'ENV', line as string)({ search }, ENV);
  return ENV.OPENMW_QA_AUTOCHARGEN === '1';
}

test('OT3-253: a deep-link keeps the QA auto-chargen unless the query says &autochargen=0 (the GUI tour does)', opts, async () => {
  const { GUI_BOOT_QUERY } = await lib();
  assert.equal(GUI_BOOT_QUERY, '&autochargen=0');
  const base = "?stream&novid&skipintro=1&start=Seyda%20Neen%2C%20Arrille's%20Tradehouse";
  assert.equal(autochargenFor(base + '&mp=ws%3A%2F%2Fx'), true, 'every other ?start= boot keeps it (s170, the relogs)');
  assert.equal(autochargenFor(base + GUI_BOOT_QUERY + '&mp=ws%3A%2F%2Fx'), false, 'the tour, mid-query');
  assert.equal(autochargenFor(base + '&mp=ws%3A%2F%2Fx' + GUI_BOOT_QUERY), false, 'the tour, last');
  assert.equal(autochargenFor(base + '&autochargen=01'), true, 'only the exact value');
  assert.equal(autochargenFor('?stream&autochargen=0'), false, 'no deep-link, no auto-chargen');
  assert.equal(autochargenFor('?stream&novid'), false);
});

test('OT3-3074: an inventory without the figure fails, whatever the rest of the window shows', opts, async () => {
  const { FIGURE_BOXES, figureShare, figureVerdict } = await lib();
  const shot = (step: 'inventory' | 'chargen-race', figure: boolean, w = 1280, h = 633) => {
    const data = new Uint8Array(w * h * 4).fill(200), b = FIGURE_BOXES[step]; // bright all around: only the box counts
    for (let y = Math.floor(b.y * h) - 1; y <= (b.y + b.h) * h; y++) for (let x = Math.floor(b.x * w) - 1; x <= (b.x + b.w) * w; x++) {
      const inside = figure && Math.abs(x - (b.x + b.w / 2) * w) < b.w * w * 0.12;
      data.fill(inside ? 90 : 10, (y * w + x) * 4, (y * w + x) * 4 + 3);
    }
    return { width: w, height: h, data };
  };
  for (const step of ['inventory', 'chargen-race'] as const) for (const [w, h] of [[1280, 633], [1920, 950]] as const) {
    const full = figureShare(shot(step, true, w, h), step), empty = figureShare(shot(step, false, w, h), step);
    assert.ok(full > 0.18 && full < 0.32 && empty === 0, `${step} ${w}: ${full} ${empty}`);
    assert.equal(figureVerdict(full, full).pass, true);
    assert.equal(figureVerdict(full, empty).pass, false);
    assert.equal(figureVerdict(empty, full).pass, null, 'the box is wrong when WebGL2 has nobody in it');
  }
  assert.equal(figureVerdict(0.21, 0.08).pass, false, 'a corner of it');
  // The shots of webgpu-b7c6786, where this was missed.
  assert.equal(figureVerdict(0.209, 0).pass, false);
});

test('OT3-253: a chargen mode closed from outside its buttons removes its window, unapplied, once creation is over', opts, () => {
  const wm = read(WM), cc = read(CC);
  const pop = cppBody(wm, 'void WindowManager::popGuiMode(bool forceExit)');
  srcMatch(pop, /mGuiModes\.pop_back\(\);\s*mGuiModeStates\[mode\]\.update\(false\);\s*closeChargenWindowOf\(mode\);/, 'popGuiMode (Lua removeMode/setMode, Escape)');
  srcMatch(cppBody(wm, 'void WindowManager::removeGuiMode(GuiMode mode)'), /closeChargenWindowOf\(mode\);/, 'removeGuiMode');
  const close = cppBody(wm, 'void WindowManager::closeChargenWindowOf(GuiMode mode)');
  srcMatch(close, /containsMode\(mode\)/, 'only once the mode has left the stack');
  srcMatch(close, /getGlobalFloat\(MWWorld::Globals::sCharGenState\) != -1\)\s*return;/, 'a character still in creation is left as it was');
  srcMatch(close, /mCharGen->closeDialog\(mode\)/);
  const closeDialog = cppBody(cc, 'bool CharacterCreation::closeDialog(GuiMode mode)');
  for (const d of ['mNameDialog', 'mRaceDialog', 'mClassChoiceDialog', 'mPickClassDialog', 'mBirthSignDialog', 'mReviewDialog']) assert.ok(closeDialog.includes(`close(${d})`), d);
  srcNoMatch(closeDialog, /select(Race|PickedClass|BirthSign|CreatedClass|GeneratedClass)|setPlayer|handleDialogDone|popGuiMode|pushGuiMode/, 'the choice is not applied, and no mode is touched');
  const simple = cppBody(cc, 'bool CharacterCreation::isSimpleDialogMode(GuiMode mode)');
  for (const m of ['GM_Name', 'GM_Race', 'GM_Class:', 'GM_ClassPick', 'GM_Birth', 'GM_Review']) assert.ok(simple.includes(`case ${m}`), m);
  assert.ok(!simple.includes('GM_ClassGenerate') && !simple.includes('GM_ClassCreate'), 'the multi-window class flows are not touched');
  // Every handler of the buttons removes its window BEFORE it pops (so the hook finds nothing).
  for (const sel of ['void CharacterCreation::selectRace()', 'void CharacterCreation::selectPickedClass()', 'void CharacterCreation::selectBirthSign()']) {
    srcMatch(cppBody(cc, sel), /removeDialog\(std::move\(m\w+Dialog\)\)/, sel);
  }
});

test('OT3-253: the tour is judged by the dim rule: the b7c6786 first inventory passes, a blank frame still fails', opts, async () => {
  const { guiSceneProblem } = await lib();
  // webgpu-b7c6786 pass 1 inventory, WebGL2 and WebGPU (sceneStats of the shots in its evidence).
  const gl = { colours: 317, dominant: 0.5524, fineDominant: 0.3966, meanLum: 26, scene: false };
  const gpu = { colours: 308, dominant: 0.5504, fineDominant: 0.3791, meanLum: 26.2, scene: false };
  assert.equal(guiSceneProblem('inventory', gl), null);
  assert.equal(guiSceneProblem('inventory', gpu), null);
  // The rest of that tour passed both rules and still passes.
  assert.equal(guiSceneProblem('spellmaking', { colours: 232, dominant: 0.3197, fineDominant: 0.1966, meanLum: 24.1 }), null);
  assert.equal(guiSceneProblem('journal', { colours: 403, dominant: 0.1593, fineDominant: 0.0666, meanLum: 81.5 }), null);
  // Not a scene: black with the HUD, a flat fill, white, too few colours, no shot.
  srcMatch(guiSceneProblem('inventory', { colours: 40, dominant: 0.97, fineDominant: 0.97, meanLum: 1.2 }), /inventory: not a rendered scene \(40 colours, 97% one colour at 4 bits, 97% at 5, lum 1\.2\)/);
  srcMatch(guiSceneProblem('x', { colours: 260, dominant: 0.9, fineDominant: 0.88, meanLum: 30 }), /not a rendered scene/);
  srcMatch(guiSceneProblem('x', { colours: 260, dominant: 0.2, fineDominant: 0.1, meanLum: 250 }), /not a rendered scene/);
  srcMatch(guiSceneProblem('x', { colours: 120, dominant: 0.2, fineDominant: 0.1, meanLum: 30 }), /not a rendered scene/);
  srcMatch(guiSceneProblem('x', null), /x: no shot/);
});

test('OT3-253: a remembered click is tried first, then the whole scan (the b7c6786 second-tour menu miss)', opts, async () => {
  const { retryFirst, menuScanPoints, worldButtonPoints } = await lib();
  const scan = menuScanPoints();
  const hit = { fx: 0.5, fy: 0.4 };
  const pts = retryFirst(hit, scan);
  assert.deepEqual(pts[0], hit);
  assert.equal(pts.length, scan.length, 'the remembered point once, the scan after it');
  assert.deepEqual(pts.slice(1), scan.filter((p: Any) => p.fy !== 0.4), 'every other point of the scan, in its order');
  assert.ok(pts.slice(1).some((p: Any) => p.fy === 0.42), 'the next point down the column is still tried');
  assert.deepEqual(retryFirst(null, scan), scan);
  const world = worldButtonPoints({ w: 1280, h: 633, guiScale: 1 });
  assert.deepEqual(retryFirst(world[2], world).slice(1), world.filter((_: Any, i: number) => i !== 2));
});

test('OT3-253: the World button must bring the local map back, judged on the map window', opts, async () => {
  const { mapBack } = await lib();
  // b7c6786: local vs world was ssim 0.186, 79 % differ.
  assert.equal(mapBack({ ssim: 0.1862, diffShare: 0.79 }).back, false);
  srcMatch(mapBack({ ssim: 0.1862, diffShare: 0.79 }).reason, /did not bring the local map back/);
  assert.deepEqual(mapBack({ ssim: 0.99, diffShare: 0.002 }), { back: true, reason: null });
  assert.equal(mapBack({ ssim: NaN, diffShare: NaN }).back, false);
  assert.equal(mapBack(null).back, false);
});

test('OT3-253: the dialogue is paired on its window, the [Windows] dialogue defaults', opts, async () => {
  const { GUI_STEPS, DIALOGUE_WINDOW, pairBoxPx, boxFile } = await lib();
  const cfg = read(SETTINGS);
  for (const k of ['x', 'y', 'w', 'h'] as const) {
    const m = new RegExp(`^dialogue ${k} = ([0-9.]+)$`, 'm').exec(cfg);
    assert.ok(m, `settings-default.cfg dialogue ${k}`);
    assert.equal(DIALOGUE_WINDOW[k], Number(m[1]), `dialogue ${k}`);
  }
  const dialogue = GUI_STEPS.find((s: Any) => s.name === 'dialogue');
  assert.equal(dialogue.pairBox, 'dialogue');
  assert.ok(GUI_STEPS.filter((s: Any) => s.pairBox).length === 1, 'every other window is paired whole (the pose is fixed)');
  // b7c6786's 1280x633 shots: the window at 192..1088 x 317..601.
  assert.deepEqual(pairBoxPx(dialogue, 1280, 633), { x: 192, y: 317, w: 896, h: 285 });
  assert.equal(pairBoxPx(GUI_STEPS[0], 1280, 633), null);
  assert.equal(boxFile('webgpu-gui-dialogue.png'), 'webgpu-gui-dialogue-window.png');
});

test('OT3-253: s1011 boots without the auto-chargen, judges dim, retries clicks, clicks the map back, crops the dialogue', opts, () => {
  const s = read(S1011);
  assert.ok(s.includes("bootClient(ctx, renderer, `gui-${renderer === 'webgpu' ? 'gpu' : 'gl2'}`, GUI_BOOT_QUERY, { startCell: GUI_CELL })"));
  assert.ok(s.includes('guiSceneProblem(step.name, out.stats)') && !s.includes('!out.stats.scene'), 'the dim rule, not sceneStats.scene');
  assert.ok(s.includes('retryFirst(state.worldAt, worldButtonPoints({ w, h, guiScale }))') && s.includes('retryFirst(state.menuAt, menuScanPoints())'));
  assert.ok(!s.includes('state.menuAt ? [state.menuAt]') && !s.includes('state.worldAt ? [state.worldAt]'), 'no remembered point alone');
  assert.ok(s.includes('await c.clickCanvas(hit.fx, hit.fy);') && s.includes('mapBack(cmp)'), 'the World button clicked back');
  assert.ok(s.includes('step.pairBox ? boxCrop(step, f) : f'), 'a pairBox step paired on its crop');
});
