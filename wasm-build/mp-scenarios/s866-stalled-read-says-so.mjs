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
//      After the block, StreamFS.missLog says when the long read began and how long it took; a
//      frame from late in that read must show the notice where a frame from early in it did not
//      (top centre; the game's canvas is frozen in both, so the notice is the difference).
//   4. The data link is restored: the load finishes, A is still Joined (or rejoined by itself,
//      never Failed), simulated, and the urgent prefetch (StreamFS stats pfUrgent) named the cells.
import assert from 'node:assert/strict';

export const managedPeer = true;
export const timeoutMs = 25 * 60_000;

const BOOT = { retail: true, joinTimeoutMs: 420_000 };
const FAR = '102400,-61440,2500'; // the middle of 12,-8 (Molag Mar), far from anything A loaded
const STALL_MS = 3000;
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

  // When did the game block, and for how long? The longest read since the snap.
  const misses = JSON.parse(await a.eval(`JSON.stringify(StreamFS.missLog(${since}))`));
  const longest = misses.reduce((m, r) => (r[1] > (m ? m[1] : 0) ? r : m), null);
  assert.ok(longest && longest[1] >= STALL_MS + 2000,
    `the snap must have blocked the game on a streamed read for over ${STALL_MS + 2000} ms (longest ${longest ? longest[1] : 0} ms of ${misses.length} misses)`);
  const t0 = view.origin + longest[0], t1 = t0 + longest[1];
  ctx.log(`longest read: ${Math.round(longest[1])} ms (${String(longest[2]).split('/').pop()} @${longest[3]}); ${shots.length} screencast frame(s)`);
  const early = shots.filter((s) => s.t > t0 + 200 && s.t < t0 + STALL_MS - 500).at(-1);
  // The notice fades in over 250 ms after STALL_MS and then nothing on the page changes, so the
  // compositor sends no more frames: the last frame inside the read comes at about STALL_MS + 250
  // (d28601ee, diag/s866.md). Take the last one after STALL_MS + 100; the pixel check is the proof.
  ctx.log(`frame offsets in the read (ms from t0): ${shots.filter((s) => s.t > t0 && s.t < t1).map((s) => Math.round(s.t - t0)).join(' ')}`);
  const late = shots.filter((s) => s.t > t0 + STALL_MS + 100 && s.t < t1 - 100).at(-1);
  assert.ok(late, `the compositor must have drawn a frame late in the blocked read (the notice fading in); frames in the read: ${shots.filter((s) => s.t > t0 && s.t < t1).length}`);
  assert.ok(early, 'a frame early in the blocked read, before the notice, to compare against');

  // Top centre, where #omw-stall sits (top 28 px). Decoded in the page now that it runs again.
  const box = { x: 0.3, y: 20 / view.h, w: 0.4, h: 50 / view.h };
  const diff = await a.evalAsync(`(async () => {
    const load = async (d) => { const i = new Image(); i.src = 'data:image/jpeg;base64,' + d; await i.decode(); return i; };
    const [A, B] = [await load(${JSON.stringify(early.data)}), await load(${JSON.stringify(late.data)})];
    const r = ${JSON.stringify(box)};
    const px = (img) => { const x = Math.floor(img.width * r.x), y = Math.floor(img.height * r.y);
      const w = Math.max(1, Math.floor(img.width * r.w)), h = Math.max(1, Math.floor(img.height * r.h));
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const g = cv.getContext('2d'); g.drawImage(img, x, y, w, h, 0, 0, w, h); return g.getImageData(0, 0, w, h).data; };
    const pa = px(A), pb = px(B);
    let sum = 0; for (let i = 0; i < pa.length; i += 4) sum += Math.abs(pa[i] - pb[i]) + Math.abs(pa[i + 1] - pb[i + 1]) + Math.abs(pa[i + 2] - pb[i + 2]);
    return sum / (pa.length / 4) / 3;
  })()`);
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
  ctx.log(`ok: blocked ${Math.round(longest[1])} ms with the notice painted; reconnects ${reconnects0} -> ${await st(a, 'reconnectTotal')}; pfUrgent ${pfUrgent0} -> ${pfUrgent1}`);
}
