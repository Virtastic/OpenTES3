// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1011 (OT3-253, WG11 acceptance): MENUS, CHARGEN, INVENTORY, DIALOGUE, JOURNAL, SPELLMAKING
// AND BOTH MAPS ON WEBGPU AGAINST WEBGL2, WITH THE MOUSE. One retail client per renderer on the
// same engine, one after the other (launchClient opts.renderer, s989's way), in Arrille's
// Tradehouse (webgpu-accept.mjs GUI_CELL: an interior, so no sky, weather or clock differs behind
// the windows), first person with the vanity orbit off, at one fixed pose read back from the pose
// mirror (GUI_POSE, looking at the counter). The tour (GUI_STEPS), each window opened, settled
// S1011_WINDOW_S (2) s, shot, closed:
//   inventory      ui:Interface (inventory, map, magic and stats windows)
//   journal        ui:Journal
//   chargen-race   ui:ChargenRace (its character preview is a render-to-texture camera)
//   chargen-class  ui:ChargenClassPick
//   chargen-birth  ui:ChargenBirth
//   spellmaking    svc:open:SpellCreation:arrille
//   local-map      uimode:map (the map window alone: the local map and its fog of war)
//   global-map     A REAL CLICK on the map window's World button (worldButtonPoints: its centre
//                  from the layout and the guiScale mirror, then points around it), until the map
//                  window's box changes (mapToggled): the world map and its explored overlay; then
//                  the same button clicked AGAIN, and the local map must come back (mapBack: the
//                  window keeps the world map otherwise, and the second tour's maps were swapped)
//   main-menu      a real Escape, then A REAL CLICK down the menu's button column from above
//                  (menuScanPoints) until the menu closes: the top button, Return
//   dialogue       the quest bot's Activate on Arrille (_dialogue.mjs talkTo), then Goodbye;
//                  paired on the dialogue window alone (pairBox: the walk up ends anywhere)
// OT3-253 (the first run, webgpu-b7c6786): the clients boot with &autochargen=0 (GUI_BOOT_QUERY:
// the ?start= deep-link's QA auto-chargen answered every chargen window the frame it opened), and
// svc:close:Chargen* removes the window unapplied (WindowManager::closeChargenWindowOf, chargen
// over). Every shot is judged by the dim rule (guiSceneProblem: a dark interior behind dark
// panels). A click remembered from the first tour is tried first, then the whole scan (retryFirst).
// Then the whole tour a SECOND time (shot, not paired): every window has been open once, so every
// batch size and pipeline it needs was met. On WebGPU the [gpu] lines printed during the second
// tour must hold no "[gpu] vertex ring grown" and no "vertex ring full: chained" (a buffer
// created from the GUI after warm-up), no "gui ring buffer grown after warm-up" and no "pipelines
// created after warm-up" (webgpu-accept.mjs guiBufferProblems); the first tour's lines are logged,
// not judged. Also on WebGPU: "[gpu] MyGUI batches recorded through the scene" once, and no
// validation error, "not recorded" or device-lost line.
// VERDICT 3074 (OT3-3074): the player's figure is in the inventory window on WebGPU as on WebGL2, in both tours (figureShare: the box
// judged alone, the pair of whole frames does not see it). The race window's figure is judged the same way, a line of its own.
// FAILS on: no figure in one of these boxes (NOT JUDGED, red, when WebGL2 shows none either); a client on the other renderer; a window whose uiMode never came up; a shot that is
// not a rendered scene; a click on the World button that never changed the map window, or a menu
// click that never closed the main menu (the mouse); a first-tour WebGL2/WebGPU pair outside
// ssim >= 0.80 / <= 10 % differ (PAIR, provisional) or the clients more than 64 u apart; the
// WebGPU lines above. Out: wasm-build/harness-out/s1011/ (PNGs, diffs, index.json, index.html).
//
// Needs an engine baked with OMW_WEBGPU=1 TEST_HOOKS=1 (ui:, uimode:map, svc:open, bot:, snapto:,
// face:, mwscript:) and the tier2 peer; HARNESS_RENDERER=webgpu builds the WEBGPU=1 harness image
// (a webgl2-only container SKIPS this scenario):
//   SRC=$PWD HOST_SRC=$PWD ENGINE_TAG=morrowind:webgpu-<tag> PEER_TAG=openmw-mp:tier2 \
//     HARNESS_RENDERER=webgpu HARNESS_GPU=intel SCENARIOS="s1011" LOG=<file> bash ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareImages, decodePng, encodePng } from '../image-diff.mjs';
import { FIGURE_BOXES, GUI_BOOT_QUERY, GUI_CELL, GUI_NPC, GUI_POSE, GUI_STEPS, MYGUI_RE, PAIR, RING_CHAINED_RE, RING_GROWN_RE, PIPELINES_LATE_RE, boxFile, cropImage, figureShare, figureVerdict,
  guiBufferProblems, guiSceneProblem, mapBack, mapBox, mapToggled, menuScanPoints, pairBoxPx, retryFirst, shotFile, worldButtonPoints } from '../webgpu-accept.mjs';
import { goodbye, talkTo } from './_dialogue.mjs';
import { inBrowserDir } from '../firefox-cdp.mjs';
import { RENDERERS, acceptSkip, apart, atPose, bootClient, errMsg, faultLines, pairRow, sameWorld, shoot, writeReport } from './_abrun.mjs';

const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const OUT = join(ROOT, 'wasm-build', 'harness-out', inBrowserDir('s1011'));
const num = (k, d) => (process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(Number(process.env[k])) ? Number(process.env[k]) : d);
const WINDOW_S = num('S1011_WINDOW_S', 2);
const ESC = { key: 'Escape', code: 'Escape', keyCode: 27, text: '' };

export const windowSize = process.env.S1011_WINDOW || '1280,720';
export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;

const modeOf = async (c) => String(await c.eval('window.omw.state.uiMode||"none"').catch(() => 'none'));
const modeIs = (want) => `String(window.omw.state.uiMode||"none") === ${JSON.stringify(want)}`;
const closed = 'String(window.omw.state.uiMode||"none") === "none"';

/** Nothing open: every window closed (the quest bot's close), then Escape for a menu left up. */
async function closeAll(ctx, c) {
  if ((await modeOf(c)) === 'none') return;
  await c.cmd('bot:close').catch(() => {});
  await c.waitFor(closed, 5_000, 'the windows closed').catch(() => {});
  for (let i = 0; i < 3 && (await modeOf(c)) !== 'none'; i++) { await c.key(ESC); await ctx.sleep(1500); }
}

/** One step of the tour: opened, settled, shot (into `file`), and closed unless `keep`. */
async function tourStep(ctx, c, step, file, state) {
  const out = { step: step.name, file, problems: [] };
  if (step.click !== 'world') await closeAll(ctx, c);
  if (step.open) await c.cmd(step.open);
  else if (step.key === 'Escape') {
    for (let i = 0; i < 4 && (await modeOf(c)) !== 'MainMenu'; i++) { await c.key(ESC); await ctx.sleep(2500); }
  } else if (step.talk) {
    await talkTo(ctx, c, step.talk);
  }
  if (step.click !== 'world') {
    try { await c.waitFor(modeIs(step.mode), 15_000, `${step.name}: uiMode ${step.mode}`); } catch {
      out.problems.push(`${step.name}: the window never came up (uiMode ${await modeOf(c)}, wanted ${step.mode})`);
      return out;
    }
  }
  await ctx.sleep(WINDOW_S * 1000);
  if (step.click === 'world') {
    // The mouse: the World button, until the map window's box changes against the local map.
    const local = state.localMapPng ? decodePng(readFileSync(state.localMapPng)) : null;
    if (!local || (await modeOf(c)) !== 'Interface') { out.problems.push(`${step.name}: the map window is not open (uiMode ${await modeOf(c)})`); return out; }
    const box = mapBox(local.width, local.height);
    const [w, h, guiScale] = [local.width, local.height, Number(await c.eval('window.omw.state.guiScale||1').catch(() => 1))];
    const points = retryFirst(state.worldAt, worldButtonPoints({ w, h, guiScale }));
    let hit = null;
    for (const p of points) {
      const at = await c.clickCanvas(p.fx, p.fy);
      await ctx.sleep(1200);
      out.stats = await shoot(c, join(OUT, file));
      const cmp = compareImages(cropImage(local, box), cropImage(decodePng(readFileSync(join(OUT, file))), box));
      const t = mapToggled(cmp);
      ctx.log(`  ${c.name} World button at ${JSON.stringify(p)} (${JSON.stringify(at)}): map window ssim ${cmp.ssim}, ${Math.round(cmp.diffShare * 1000) / 10}% differ${t.toggled ? ' -> switched' : ''}`);
      if (t.toggled) { hit = p; break; }
    }
    if (hit) { state.worldAt = hit; out.clicked = hit; } else out.problems.push(`${step.name}: no click on the World button switched the map (${points.length} points, guiScale ${guiScale}): the mouse did not reach it`);
    if (hit) {
      // Back to the local map (mapBack), or the next tour opens the map window on the world map.
      const backFile = file.replace(/\.png$/, '-back.png');
      await c.clickCanvas(hit.fx, hit.fy);
      await ctx.sleep(1200);
      await shoot(c, join(OUT, backFile));
      const cmp = compareImages(cropImage(local, box), cropImage(decodePng(readFileSync(join(OUT, backFile))), box));
      const b = mapBack(cmp);
      ctx.log(`  ${c.name} World button again: map window ssim ${cmp.ssim} against the local map${b.back ? ' -> local again' : ''}`);
      if (!b.back) out.problems.push(`${step.name}: ${b.reason}`);
    }
  } else {
    out.stats = await shoot(c, join(OUT, file));
    if (step.name === 'local-map') state.localMapPng = join(OUT, file);
  }
  const notScene = out.stats ? guiSceneProblem(step.name, out.stats) : null;
  if (notScene) out.problems.push(notScene);
  if (step.click === 'menu') {
    // The mouse: down the button column from above until the menu closes (Return is on top).
    let hit = null;
    for (const p of retryFirst(state.menuAt, menuScanPoints())) {
      await c.clickCanvas(p.fx, p.fy);
      await ctx.sleep(900);
      const m = await modeOf(c);
      if (m === 'MainMenu') continue;
      if (m === 'none') { hit = p; break; }
      out.problems.push(`${step.name}: the click at ${JSON.stringify(p)} opened ${m}, not Return`);
      break;
    }
    if (hit) { state.menuAt = hit; out.clicked = hit; ctx.log(`  ${c.name} main menu closed by a click at ${JSON.stringify(hit)}`); } else if (!out.problems.length) out.problems.push(`${step.name}: no click down the button column closed the main menu: the mouse did not reach it`);
  }
  if (step.talk) await goodbye(c).catch((e) => out.problems.push(`${step.name}: goodbye: ${errMsg(e)}`));
  else if (step.close) await c.cmd(step.close).catch(() => {});
  if (!step.keep) await c.waitFor(closed, 8_000, `${step.name} closed`).catch(() => {});
  return out;
}

/** The step's pairBox cut out of `file` into boxFile(file); returns that name, or null. */
function boxCrop(step, file) {
  if (!existsSync(join(OUT, file))) return null;
  const img = decodePng(readFileSync(join(OUT, file)));
  writeFileSync(join(OUT, boxFile(file)), encodePng(cropImage(img, pairBoxPx(step, img.width, img.height))));
  return boxFile(file);
}

async function runClient(ctx, renderer) {
  const out = { renderer, problems: [], tours: [[], []] };
  let c = null;
  try {
    c = await bootClient(ctx, renderer, `gui-${renderer === 'webgpu' ? 'gpu' : 'gl2'}`, GUI_BOOT_QUERY, { startCell: GUI_CELL });
    out.tag = c.renderer?.tag;
    out.problems.push(...await sameWorld(ctx, c, { rec: GUI_NPC }));
    const gpu = () => c.logMatches(/\[gpu\]/);
    for (const pass of [0, 1]) {
      const at = await atPose(ctx, c, GUI_POSE, { snap: true, rec: GUI_NPC }).catch((e) => { out.problems.push(`pass ${pass + 1}: pose: ${errMsg(e)}`); return null; });
      if (pass === 0) out.pose = at?.pose ?? null;
      const mark = gpu().length;
      const state = out.state ?? (out.state = {});
      for (const step of GUI_STEPS) {
        const file = shotFile(renderer, pass === 0 ? 'gui' : 'gui2', step.name);
        try {
          const r = await tourStep(ctx, c, step, file, state);
          out.tours[pass].push(r);
          for (const p of r.problems) out.problems.push(`pass ${pass + 1}: ${p}`);
          ctx.log(`  ${c.name} pass ${pass + 1} ${step.name}: ${r.stats ? `${r.stats.colours} colours lum ${r.stats.meanLum} -> ${file}` : 'no shot'}${r.problems.length ? ` PROBLEM ${r.problems.join('; ')}` : ''}`);
        } catch (e) {
          out.problems.push(`pass ${pass + 1} ${step.name}: ${errMsg(e)}`);
          await closeAll(ctx, c).catch(() => {});
        }
      }
      if (renderer === 'webgpu') {
        const lines = gpu().slice(mark);
        const buffers = lines.filter((l) => RING_GROWN_RE.test(l) || RING_CHAINED_RE.test(l) || PIPELINES_LATE_RE.test(l));
        for (const l of [...new Set(buffers)].slice(0, 8)) ctx.log(`  ${c.name} tour ${pass + 1}: ${l.trim().slice(0, 200)}`);
        if (pass === 1) out.problems.push(...guiBufferProblems(lines));
        out[`tour${pass + 1}Buffers`] = [...new Set(buffers.map((l) => l.trim().slice(0, 200)))].slice(0, 20);
      }
    }
    if (renderer === 'webgpu') {
      if (!gpu().some((l) => MYGUI_RE.test(l))) out.problems.push('no "[gpu] MyGUI batches recorded through the scene" line: the GUI was not recorded');
      out.problems.push(...faultLines(c));
    }
  } catch (e) {
    out.problems.push(`ERROR ${errMsg(e)}`);
  } finally {
    await c?.close?.();
  }
  for (const p of out.problems) ctx.log(`  ${renderer}: PROBLEM ${p}`);
  return out;
}

export default async function run(ctx) {
  const skip = acceptSkip(ctx);
  if (skip) { ctx.log(`SKIP: ${skip}`); return; }
  mkdirSync(OUT, { recursive: true });
  ctx.log(`${GUI_CELL}, pose ${JSON.stringify(GUI_POSE)}; tour ${GUI_STEPS.map((s) => s.name).join(', ')} (twice); renderers ${RENDERERS.join(', ')}`);
  const runs = [];
  for (const r of RENDERERS) runs.push(await runClient(ctx, r));
  const failures = runs.flatMap((r) => r.problems.map((p) => `${r.renderer}: ${p}`));
  const [gl, gpu] = runs;
  const rows = GUI_STEPS.map((step) => {
    const a = gl.tours[0].find((x) => x.step === step.name && x.stats), b = gpu.tours[0].find((x) => x.step === step.name && x.stats);
    // A pairBox step is paired on that window alone (a crop of each shot, written beside it).
    const paired = [a?.file, b?.file].map((f) => (f && step.pairBox ? boxCrop(step, f) : f));
    const row = pairRow(OUT, step.name, step.what, paired[0], paired[1], { t: PAIR, poseApart: step.talk ? null : apart(gl.pose, gpu.pose),
      notes: [a?.clicked || b?.clicked ? `clicked at webgl2 ${JSON.stringify(a?.clicked ?? null)}, webgpu ${JSON.stringify(b?.clicked ?? null)}` : '',
        step.pairBox ? `paired on the ${step.pairBox} window only (whole shots ${a?.file ?? '-'}, ${b?.file ?? '-'})` : ''].filter(Boolean) });
    ctx.log(`pair ${step.name}: ${Number.isFinite(row.ssim) ? `ssim ${row.ssim}, ${Math.round(row.diffShare * 1000) / 10}% differ` : 'not compared'} -> ${row.pass ? 'ok' : row.reasons.join('; ')}`);
    if (!row.pass) failures.push(`pair ${step.name}: ${row.reasons.join('; ')}`);
    return row;
  });
  const share = (run, pass, name) => {
    const f = join(OUT, shotFile(run.renderer, pass === 0 ? 'gui' : 'gui2', name));
    return run.tours[pass].some((x) => x.step === name && x.stats) && existsSync(f) ? figureShare(decodePng(readFileSync(f)), name) : null;
  };
  const figures = [];
  for (const name of Object.keys(FIGURE_BOXES)) {
    const seen = [0, 1].map((pass) => { const [a, b] = [share(gl, pass, name), share(gpu, pass, name)]; return a === null || b === null ? { pass: null, text: 'a shot is missing' } : figureVerdict(a, b); });
    const said = seen.some((s) => s.pass === false) ? 'FAIL' : seen.every((s) => s.pass) ? 'PASS' : 'NOT JUDGED';
    const line = `${name === 'inventory' ? 'VERDICT 3074' : `FIGURE ${name}`} ${said}: ${seen.map((s, i) => `tour ${i + 1}: ${s.text}`).join('; ')}`;
    ctx.log(line);
    figures.push(line);
    if (said !== 'PASS') failures.push(line);
  }
  writeReport(OUT, { title: 's1011 WebGPU GUI and maps', intro: 'OT3-253 (WG11) acceptance: every window of the tour on WebGL2 and WebGPU, the World button and the main menu clicked with the mouse. '
    + 'Judge by eye too: text, the fog of war, the explored overlay, the race preview.', rows,
  extra: { runs: runs.map(({ state, tours, ...r }) => ({ ...r, clicked: state ?? null, tours: tours.map((t) => t.map(({ stats, ...x }) => ({ ...x, colours: stats?.colours, meanLum: stats?.meanLum }))) })),
    figures, pass: failures.length === 0, failures } });
  for (const f of failures) ctx.log(`FAIL: ${f}`);
  ctx.log(`RESULT: ${failures.length ? 'FAIL' : 'PASS'}: ${rows.filter((r) => r.pass).length}/${rows.length} pairs -> ${join(OUT, 'index.html')}`);
  assert.equal(failures.length, 0, failures.slice(0, 12).join('; '));
}
