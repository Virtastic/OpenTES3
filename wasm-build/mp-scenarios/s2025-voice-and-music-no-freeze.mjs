// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2025 (OT3-1124, OT3-1657; findings 920, 921): THE FIRST LINE A VOICE SPEAKS, AND A TRACK'S FIRST PLAY, DO NOT
// STOP THE GAME. Every streamed read takes LATENCY_MS longer (ctx.shapeStreamedData), so a read the game stands
// still for shows as one long frame.
//
// Two passes, each a fresh client (a cold store) in Seyda Neen:
//   "wait"   the page as it ships;
//   "block"  the same bake with &voicewait=0: the game waits as before (the control, logged and asserted: a pass that
//            never blocks there proves nothing about the other).
// Each pass has a townsperson Say three voice files nobody has heard yet, one after another (mwscript:, the line a
// dialogue result or a quest script runs), then one script StreamMusic when the data folder has battle music (the
// harness's usually has none: logged). Read: StreamFS.missLog's .mp3 rows (reads the game stood still for), the
// longest frame, and StreamFS.stats().soon (files that waited instead).
// VERDICT: "wait" has no .mp3 row, at least 3 waited files, none lost, and no frame of LATENCY_MS; "block" has one or more.
// WHAT IT DOES NOT SHOW: that the voice is heard. s590 (Jiub waits on SayDone), s718 (Almalexia's four lines), s761
// (a fork's lines) and s525 ("Thief!") are the regression set for that.
// RETAIL DATA + TEST_HOOKS + an engine bake with OT3-1124. Unrun at commit time.
//   SCENARIOS="s2025" ... ci/jenkins/run-harness.sh
import assert from 'node:assert/strict';
import { num } from './_measure.mjs';
import { BOOT, PEACEFUL, RETAIL, SEYDA, pickShared } from './_phase.mjs';
import { draftMissing } from './_draft.mjs';

export const LATENCY_MS = num('S2025_LATENCY_MS', 700);
export const LINES = ['Atk_DM001', 'Atk_DM002', 'Atk_DM003'];
const TRACK = 'Battle/MW battle1.mp3';
export const timeoutMs = 25 * 60_000;

/** missLog rows [t0, waited, file, start, bytes, named] that were sound files. */
export const soundReads = (rows) => rows.filter((m) => /\.mp3(\?|$)/i.test(String(m[2]))).map((m) => ({ file: String(m[2]).split('/').pop().replace(/\?.*$/, ''), ms: Math.round(m[1]) }));

/** null when the pass is what it should be, else why not. */
export function verdict(p, latencyMs = LATENCY_MS) {
  if (p.pass === 'block') return p.reads.length ? null : 'the control never blocked: the lines were on the device already, or the link was not shaped';
  if (p.reads.length) return `the game stood still for ${p.reads.map((r) => `${r.file} ${r.ms} ms`).join(', ')}`;
  if (p.soon < LINES.length) return `only ${p.soon} of ${LINES.length} lines waited for their bytes`;
  if (p.lost) return `${p.lost} file(s) could not be fetched`;
  if (p.worstFrame >= latencyMs) return `a frame of ${p.worstFrame} ms`;
  return null;
}

const FRAMES = `(function(){ if (window.__s2025) { window.__s2025.worst = 0; return 'reset'; }
  var s = window.__s2025 = { worst: 0 }, last = performance.now();
  (function tick(){ var n = performance.now(); if (n - last > s.worst) s.worst = n - last; last = n; requestAnimationFrame(tick); })(); return 'installed'; })()`;

async function onePass(ctx, pass) {
  const c = await ctx.launchClient(`snd-${pass}`, pass === 'block' ? '&voicewait=0' : '', BOOT);
  try {
    await c.dismissTour().catch(() => {});
    await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${pass}: the peer holds Seyda Neen`);
    const who = await pickShared(ctx, [c], PEACEFUL);
    await ctx.sleep(20_000); // the arrival's own reads are not this scenario's
    const stat = async () => JSON.parse(await c.eval('JSON.stringify(StreamFS.stats())'));
    const before = await stat(), t0 = Number(await c.eval('performance.now()'));
    await ctx.shapeStreamedData({ latencyMs: LATENCY_MS });
    await c.eval(FRAMES);
    for (const f of LINES) {
      await c.cmd(`mwscript:${who}:Say "Vo\\d\\m\\${f}.mp3" "${f}"`);
      await ctx.sleep(4_000);
    }
    const music = Boolean(await c.eval(`StreamFS.mounted(/\\/Music\\/Battle\\/MW battle1\\.mp3$/i).length`));
    if (music) {
      await c.cmd(`mwscript:${who}:StreamMusic "${TRACK}"`);
      await ctx.sleep(10_000);
      assert.ok(c.logMatches(/Playing "music\/battle\/mw battle1\.mp3"/i).length, `${pass}: the track never started`);
    } else ctx.log(`${pass}: no Music folder here: voices only`);
    const after = await stat();
    const reads = soundReads(JSON.parse(await c.eval(`JSON.stringify(StreamFS.missLog(${t0}))`)));
    return { pass, who, music, reads, soon: (after.soon || 0) - (before.soon || 0), lost: (after.soonLost || 0) - (before.soonLost || 0),
      worstFrame: Math.round(Number(await c.eval('window.__s2025.worst'))) };
  } finally {
    await ctx.shapeStreamedData({}).catch(() => {});
    try { c.close(); } catch { /* gone */ }
  }
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (draftMissing(ctx, 'openmw/apps/openmw/mwsound/soundmanagerimp.cpp', 'deferSay(', 'the voice line that waits (OT3-1124)')) return;
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const passes = [];
  for (const pass of ['wait', 'block']) {
    passes.push(await onePass(ctx, pass));
    ctx.log(`RESULT ${JSON.stringify(passes.at(-1))}`);
  }
  for (const p of passes) assert.equal(verdict(p), null, `s2025 ${p.pass}: ${verdict(p)}`);
}
