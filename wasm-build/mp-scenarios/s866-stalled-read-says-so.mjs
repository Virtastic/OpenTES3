// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s866 (OT3-482): A READ THAT BLOCKS THE GAME SAYS SO WHILE IT BLOCKS, AND THE SESSION SURVIVES IT.
// The engine runs on the page's main thread and a streamed read the store does not have holds it
// (streamfs.js fetchChunkSync spins), so no page timer or DOM change can paint during the read.
// waitoverlay.js's blind notice (#omw-stall) is a compositor opacity animation that every drawn
// frame starts over: a frame that never comes lets it fade in after STALL_MS (3 s).
//   1. A joins (retail, managed peer). The streamed game data alone is then slowed at the play
//      server (ctx.shapeStreamedData: every Range read under /mwdata/ answers after 9 s; CDP
//      cannot shape a dedicated worker, sweep 468af73c): the page and its WebSocket are untouched.
//      9 s, not more: the worker gives up an attempt after 12 s of silence.
//   2. A is snapped to a far exterior it has never loaded (Molag Mar, 12,-8): the cell load reads
//      models the store lacks, and the game blocks on them.
//   3. A screencast (frames come from the compositor, not the page's thread) records the screen.
//      After the block, StreamFS.missLog says when the long read began and how long it took, and a
//      requestAnimationFrame probe says when the page drew its last frame before it (the notice's
//      animation starts over there, not at the read). A frame from STALL_MS after that last drawn
//      frame must show the notice where a frame from early in the stall did not (top centre; the
//      game's canvas is frozen in both, so the notice is the difference).
//   4. The data link is restored: the load finishes, A is still Joined (or rejoined by itself,
//      never Failed), simulated, and the urgent prefetch (StreamFS stats pfUrgent) named the cells.
import assert from 'node:assert/strict';
import { pickStallFrames } from './_stallframes.mjs';

export const managedPeer = true;
export const timeoutMs = 25 * 60_000;

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const FAR = '102400,-61440,2500'; // the middle of 12,-8 (Molag Mar), far from anything A loaded
const STALL_MS = 3000;
// Two misses closer than this are one block: the CPU work of a cell load between two reads of the
// same task, which draws no frame (OT3-841).
const CHAIN_GAP_MS = 500;
const LATENCY_MS = 9_000;
const st = async (c, key) => String(await c.eval(`String((window.omw && window.omw.state && window.omw.state.${key}) || "")`));

// The play server outlives the scenario: its streamed-data shape is always put back.
export default async function run(ctx) {
  try { return await stall(ctx); } finally { await ctx.shapeStreamedData({}).catch(() => {}); }
}

async function stall(ctx) {
  const simPeer = ctx.startSimPeer('-2,-9');
  if (!simPeer) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const a = await ctx.launchClient('bot-a', '', BOOT);
  await a.waitFor('window.omw.state.state === "Joined"', 120_000, 'A joined');
  await a.waitFor("(function(){var el=document.getElementById('loading');return !el || el.classList.contains('hide') || el.style.display === 'none';})()",
    120_000, 'A is looking at the game');
  await a.waitFor('window.omw.state.simReady === "1"', 300_000, 'A is simulated');
  assert.equal(await a.eval('!!(window.__omwStall && document.getElementById("omw-stall"))'), true, 'the blind notice is in the page');
  assert.equal(await a.eval('window.__omwStall.anim.playState'), 'running', 'and armed in the game (each frame starts it over)');
  const view = await a.eval('JSON.stringify({w: innerWidth, h: innerHeight, origin: performance.timeOrigin})').then(JSON.parse);
  const pfUrgent0 = Number(await a.eval('(StreamFS.stats().pfUrgent||0)'));
  const reconnects0 = Number(await st(a, 'reconnectTotal') || 0);
  // The drawn-frame probe: a rAF loop in the same frames as waitoverlay.js's own (which restarts the
  // notice's animation in each). It keeps only the gaps of over a second between two drawn frames,
  // [last frame before, first frame after], in rAF timestamps (performance.now, the animation's own
  // timeline). OT3-841: the stall is timed from the last drawn frame, not from the first read.
  await a.eval(`(function(){ window.__s866Gaps = []; window.__s866Probe = true; var prev = 0;
    var tick = function (ts) { if (prev && ts - prev > 1000) window.__s866Gaps.push([prev, ts]); prev = ts;
      if (window.__s866Probe) requestAnimationFrame(tick); };
    requestAnimationFrame(tick); return 1; })()`);

  // The screencast: small JPEGs, each stamped by the compositor (seconds since the epoch).
  const shots = [];
  const off = a.onCdp('Page.screencastFrame', (p) => {
    shots.push({ t: p.metadata && p.metadata.timestamp ? p.metadata.timestamp * 1000 : Date.now(), data: p.data });
    a.cdp('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {});
  });
  await a.cdp('Page.startScreencast', { format: 'jpeg', quality: 60, maxWidth: 640, maxHeight: 360, everyNthFrame: 1 });

  // forMs: a backstop, the link comes back by itself even if this scenario dies mid-way.
  const shape = await ctx.shapeStreamedData({ latencyMs: LATENCY_MS, forMs: 120_000 });
  assert.equal(shape.latencyMs, LATENCY_MS, `the play server took the shape: ${JSON.stringify(shape)}`);
  ctx.log(`streamed data: +${LATENCY_MS} ms before every range read; snapping A to 12,-8`);
  const since = await a.eval('performance.now()');
  await a.eval(`void window.omw.send(${JSON.stringify('snapto:' + FAR)})`);
  // Let the load block for a while, then give the link back (Node's own timer: the page is stuck).
  await ctx.sleep(25_000);
  await ctx.shapeStreamedData({});
  ctx.log('streamed data link restored');
  await a.waitFor('String(window.omw.state.cell||"") === "12,-8"', 300_000, 'A arrives at 12,-8');
  await a.cdp('Page.stopScreencast').catch(() => {});
  off();
  const gaps = JSON.parse(await a.eval('(window.__s866Probe = false, JSON.stringify(window.__s866Gaps || []))'));

  // When did the game block, and for how long? Every miss is a synchronous wait on the page's main
  // thread (streamfs.js fetchChunkSync), and a cell load chains several inside ONE task: the game
  // draws nothing between them, so the notice's animation is not started over and the block runs
  // from the first read of the chain, not from the longest read's start.
  // OT3-841 (full sweep on 75690b46, try 1): the longest read (19974 ms, a retried Morrowind.bsa
  // chunk) came second in its chain, so the notice had faded in before that read began and the
  // page then sent no frame at all inside it: "frames in the read: 0" with 29 frames captured. The
  // retry's longest read (31971 ms) opened its chain, and passed. Reads less than CHAIN_GAP_MS apart
  // are now one block, and the frames are judged against the block.
  const misses = JSON.parse(await a.eval(`JSON.stringify(StreamFS.missLog(${since}))`)).sort((x, y) => x[0] - y[0]);
  const blocks = [];
  for (const m of misses) {
    const cur = blocks.at(-1);
    if (cur && m[0] <= cur.end + CHAIN_GAP_MS) { cur.end = Math.max(cur.end, m[0] + m[1]); cur.reads.push(m); if (m[1] > cur.longest[1]) cur.longest = m; }
    else blocks.push({ start: m[0], end: m[0] + m[1], reads: [m], longest: m });
  }
  const block = blocks.reduce((b, x) => (x.end - x.start > (b ? b.end - b.start : 0) ? x : b), null);
  const blockMs = block ? block.end - block.start : 0;
  assert.ok(block && blockMs >= STALL_MS + 2000,
    `the snap must have blocked the game on streamed reads for over ${STALL_MS + 2000} ms (longest block ${Math.round(blockMs)} ms over ${misses.length} misses)`);
  const t0 = view.origin + block.start;
  const longest = block.longest;
  ctx.log(`longest block: ${Math.round(blockMs)} ms over ${block.reads.length} read(s) (${block.reads.map((r) => `+${Math.round(r[0] - block.start)}:${Math.round(r[1])}`).join(' ')}); `
    + `longest read ${Math.round(longest[1])} ms (${String(longest[2]).split('/').pop()} @${longest[3]}); ${shots.length} screencast frame(s)`);
  ctx.log(`all frame offsets (ms from the block's start): ${shots.map((s) => Math.round(s.t - t0)).join(' ')}`);
  // OT3-841 (a1f3d200 images, 2 lanes): the notice's animation starts over at the last frame the
  // page DRAWS, and the cell load's own CPU work runs between that frame and its first read, so the
  // fade-in comes STALL_MS after the last drawn frame, not after t0. Block 32601 ms from t0; frames
  // at t0+1..268 (compositor frames, no new page frame), then the fade at t0+2818..3084 (250 ms at 16 ms, then
  // nothing changes, so no more frames): the last drawn frame was ~180 ms before t0, the notice was
  // fully in by t0+3084, and the old window (after t0+3100) found nothing. Judge against the probe's
  // last drawn frame before the block's end (a frame drawn in a gap between two chained reads
  // restarts the animation too, so that one counts).
  const gap = gaps.filter((g) => g[0] < block.end && g[1] > block.start)
    .reduce((b, g) => (!b || Math.min(g[1], block.end) - Math.max(g[0], block.start) > Math.min(b[1], block.end) - Math.max(b[0], block.start) ? g : b), null);
  ctx.log(`drawn-frame gaps over 1 s (ms from the block's start): ${gaps.map((g) => `${Math.round(g[0] - block.start)}..${Math.round(g[1] - block.start)}`).join(' ') || 'none'}`);
  assert.ok(gap, `the page must have drawn no frame through the block (gaps over 1 s seen: ${gaps.length})`);
  const tr = view.origin + gap[0]; // the notice's animation restarted here, for the last time
  const stillMs = Math.min(gap[1], block.end) - gap[0];
  ctx.log(`last drawn frame ${Math.round(gap[0] - block.start)} ms from the block's start; no drawn frame for ${Math.round(stillMs)} ms of the block`);
  // Finding 1329: the animation is started over every 200 ms, so the notice comes 3.0 to 3.2 s after the last drawn frame.
  assert.ok(stillMs >= STALL_MS + 700, `the game must have drawn nothing for over ${STALL_MS + 700} ms inside the block (${Math.round(stillMs)} ms)`);
  const tEnd = view.origin + Math.min(gap[1], block.end);
  // The notice fades in over 250 ms from STALL_MS after the last drawn frame and then nothing on the
  // page changes, so the compositor sends no more frames: the last frame of the stall comes at about
  // STALL_MS + 250 after it. Take the last one after STALL_MS + 100; the pixel check is the proof.
  // OT3-841 (a7c4a005 re-check): the early frame is the LATEST frame after the last drawn frame (+50
  // ms, past the frame that still presents it) and before STALL_MS - 300, not one from a fixed
  // 200..2700 window. The compositor sends a frame only when the screen changes, and nothing changes
  // between the last drawn frame and the fade: that run had frames at +17..183 and then none until
  // +2983, so the fixed window was empty although +183 is the stall's frozen screen without the
  // notice. The latest one keeps the proof honest: a notice fading in early sends its own fade frames
  // before the cutoff, the early frame then shows it, and the pixel difference below fails
  // (_stallframes.mjs, server/test/stallframes.test.ts).
  ctx.log(`frame offsets in the stall (ms from the last drawn frame): ${shots.filter((s) => s.t > tr && s.t < tEnd).map((s) => Math.round(s.t - tr)).join(' ')}`);
  const { early, late, settled, fadeFirst } = pickStallFrames(shots, { tr, tEnd, stallMs: STALL_MS });
  const inStall = shots.filter((s) => s.t > tr && s.t < tEnd).length;
  assert.ok(late, `the compositor must have drawn a frame late in the stall (the notice fading in); frames in the stall: ${inStall}`);
  assert.ok(early, `a frame from the stall's frozen screen, after the last drawn frame and before the notice, to compare against (frames in the stall: ${inStall})`);
  ctx.log(`comparing the frame at +${Math.round(early.t - tr)} ms (before the notice${settled ? '' : `, within the settle time: checked against the fade's first frame at +${Math.round(fadeFirst.t - tr)} ms`}) with +${Math.round(late.t - tr)} ms (after STALL_MS)`);

  // Top centre, where #omw-stall sits (top 28 px). Decoded in the page now that it runs again.
  const box = { x: 0.3, y: 20 / view.h, w: 0.4, h: 50 / view.h };
  const meanDiff = (f1, f2) => a.evalAsync(`(async () => {
    const load = async (d) => { const i = new Image(); i.src = 'data:image/jpeg;base64,' + d; await i.decode(); return i; };
    const [A, B] = [await load(${JSON.stringify(f1.data)}), await load(${JSON.stringify(f2.data)})];
    const r = ${JSON.stringify(box)};
    const px = (img) => { const x = Math.floor(img.width * r.x), y = Math.floor(img.height * r.y);
      const w = Math.max(1, Math.floor(img.width * r.w)), h = Math.max(1, Math.floor(img.height * r.h));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const g = cv.getContext('2d'); g.drawImage(img, x, y, w, h, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
    const pa = px(A), pb = px(B);
    let sum = 0; for (let i = 0; i < pa.length; i += 4) sum += Math.abs(pa[i] - pb[i]) + Math.abs(pa[i + 1] - pb[i + 1]) + Math.abs(pa[i + 2] - pb[i + 2]);
    return sum / (pa.length / 4) / 3;
  })()`);
  // OT3-887: a reference within settleMs of the last drawn frame may still present the canvas
  // before it. It counts only if it matches the fade's first frame (the frozen screen, the notice
  // barely in) in the notice's box: then the late frame's difference is the notice alone.
  if (!settled) {
    const still = await meanDiff(early, fadeFirst);
    ctx.log(`top-centre mean difference reference vs the fade's first frame: ${still.toFixed(1)} (0-255)`);
    assert.ok(still < 4, `the reference frame at +${Math.round(early.t - tr)} ms must be the stall's frozen screen (mean difference ${still.toFixed(1)} from the fade's first frame)`);
  }
  const diff = await meanDiff(early, late);
  ctx.log(`top-centre mean difference early vs late in the block: ${diff.toFixed(1)} (0-255)`);
  assert.ok(diff >= 8, `the notice must have painted while the game was blocked (mean difference ${diff.toFixed(1)}, frozen canvas otherwise)`);

  // And afterwards: in the world, simulated, the notice gone, the session never lost.
  await a.waitFor('window.omw.state.state === "Joined"', 300_000, 'A is in the world after the stall');
  await a.waitFor('window.omw.state.simReady === "1"', 300_000, 'A is simulated at 12,-8');
  assert.notEqual(await st(a, 'state'), 'Failed');
  await ctx.sleep(2_000);
  assert.ok(Number(await a.eval('getComputedStyle(document.getElementById("omw-stall")).opacity')) < 0.1, 'the notice is gone once frames come again');
  const pfUrgent1 = Number(await a.eval('(StreamFS.stats().pfUrgent||0)'));
  assert.ok(pfUrgent1 > pfUrgent0, `the loading screen named its cells to the page first (pfUrgent ${pfUrgent0} -> ${pfUrgent1})`);
  ctx.log(`ok: blocked ${Math.round(blockMs)} ms (longest read ${Math.round(longest[1])} ms) with the notice painted; reconnects ${reconnects0} -> ${await st(a, 'reconnectTotal')}; pfUrgent ${pfUrgent0} -> ${pfUrgent1}`);
}
