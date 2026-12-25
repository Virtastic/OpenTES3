// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2216: THE GRAPHICS CARD IS LOST WHILE YOU PLAY, AND THE PICTURE COMES BACK (findings 1773 and 1775, OT3-3032, OT3-3034). Written for
// Firefox, which showed the last picture for good after a lost WebGPU device, also after the reload; Chrome plays it as the control.
// One player online in Seyda Neen, drawing. The engine's own device is destroyed under it (GPUDevice.destroy(), the page keeps every
// device it was given), first once, then until the page gives WebGPU up. After each loss, within BACK_MS:
//   VERDICT 1773  the player is Joined again and the tab shows new pictures: more than FRAMES animation frames in 10 s (0 before the mend). In
//                 Firefox the page went round by gpu-back.html once for each loss, in Chrome never. The first loss ends on WebGPU, the last on WebGL2.
//   VERDICT 1775  the new page says so: "[renderer] back to=<renderer> why=device-lost fam=<browser> after=<seconds>".
// The ladder (omwGpuLostPlan): a second loss within 30 minutes is WebGPU with lighter graphics, or WebGL2 when that was tried. A loss in the first two
// minutes of a page starts lighter at once, so it is two losses here on a quick machine and three on a slow one.
// NOT JUDGED (red): the page gave no device to destroy, or drew nothing before the first loss.
// A screenshot proves nothing here: Firefox paints it apart from the window. A loss made by the driver itself is s2135's, in Chrome.
//   HARNESS_BROWSER=firefox HARNESS_RENDERER=webgpu HARNESS_LANES=1 HARNESS_RETRY=0 SCENARIOS=s2216 ... bash ci/jenkins/run-harness.sh
// Page of beaf36ea5 and 13912b603. Retail data + managed peer. One client, 5 to 8 minutes, a guess. Unrun at commit time.
import assert from 'node:assert/strict';
import { BOOT, RETAIL, SEYDA } from './_phase.mjs';
import { KEEP_PAGE_LINES, decision, pageLines, webgpuRun } from './_wgproof.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 20 * 60_000;
export const allowGpuErrors = 'the graphics device is destroyed on purpose';
export const allowFlatPictures = 'the picture stands still between the loss and the reload';
export const FRAMES = 100, BACK_MS = 240_000, LOSSES = 3;
const PLAY_MS = 15_000;

/** Before every page of the tab: keep the devices it is given, and count the visits to the page that leads back. */
export const KEEP_DEVICES = `(function(){
  if (/\\/gpu-back\\.html$/.test(location.pathname)) { sessionStorage.setItem('s2216.round', String(1 + Number(sessionStorage.getItem('s2216.round') || 0))); return; }
  window.__s2216 = [];
  if (typeof GPUAdapter === 'undefined') return;
  var real = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = function(){ return real.apply(this, arguments).then(function(d){ window.__s2216.push(d); return d; }); };
})();`;

/** After a loss: { joined, frames (in 10 s), round (visits to gpu-back.html for this loss), firefox }. */
export function cameBack({ joined, frames, round, firefox }) {
  assert.ok(joined, 'the player is not in the world');
  assert.ok(frames > FRAMES, `the tab stands still: ${frames} animation frames in 10 s`);
  assert.equal(round, firefox ? 1 : 0, `${round} visits to gpu-back.html for one loss`);
}
/** What the page must say after a loss that ended on `to`, or null. */
export const backLine = (lines, to, firefox) => lines.find((l) => new RegExp(`^\\[renderer\\] back to=${to} why=device-lost fam=${firefox ? 'firefox' : 'chrome-desktop'} after=\\d+`).test(l)) ?? null;
/** The renderer each loss ended on: WebGPU first, WebGL2 last, nothing after it. */
export function ladder(ends) {
  assert.equal(ends[0], 'webgpu', `the first loss ended on ${ends[0]}`);
  assert.equal(ends.at(-1), 'webgl2', `after ${ends.length} losses the page is still on ${ends.at(-1)}`);
}

export default async function run(ctx) {
  if (!webgpuRun()) { ctx.log('SKIP: not a WebGPU run (HARNESS_RENDERER=webgpu)'); return; }
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, {
    1773: 'a player whose graphics card is lost sees the game again without touching anything',
    1775: 'the page says that the player is back, on what and after how long',
  });
  await v.play(async () => {
    const c = await v.need('the join on WebGPU', async () => {
      const x = await ctx.launchClient('lost-card', '', { ...BOOT, renderer: 'webgpu', fallbackOk: true, newDocScript: KEEP_DEVICES + KEEP_PAGE_LINES });
      const d = await decision(x);
      assert.equal(d?.chosen, 'webgpu', `NOT JUDGED: this browser did not start on WebGPU (${JSON.stringify(d)})`);
      assert.ok(Number(await x.eval('(window.__s2216||[]).length')) > 0, 'NOT JUDGED: the page was given no device');
      return x;
    });
    const firefox = await c.eval('/Firefox\\//.test(navigator.userAgent)');
    const round = async () => Number(await c.eval('sessionStorage.getItem("s2216.round")||0'));
    const frames = async () => {
      await c.eval('(function(){window.__s2216n=0;if(window.__s2216on)return 1;window.__s2216on=true;(function f(){window.__s2216n++;requestAnimationFrame(f);})();return 1;})()');
      await ctx.sleep(10_000);
      return Number(await c.eval('window.__s2216n'));
    };
    await v.need('the game draws before the loss', async () => {
      const n = await frames();
      ctx.log(`${firefox ? 'Firefox' : 'not Firefox'}; before any loss: ${n} animation frames in 10 s`);
      assert.ok(n > FRAMES, `NOT JUDGED: ${n} animation frames in 10 s before any loss`);
    });

    /** Destroys the device; the page leaves by itself. Nothing is asked while documents are replaced (s2135): first a load, then 5 s without another. */
    const lose = async (k) => {
      const { at } = await decision(c), before = await round(), t0 = Date.now();
      let last = 0;
      const off = c.onCdp('Page.loadEventFired', () => { last = Date.now(); });
      try {
        await c.eval('window.__s2216[window.__s2216.length-1].destroy(); 1');
        await ctx.sleep(500);
        const said = (await pageLines(c)).filter((l) => /^\[(gpu|renderer)\] .*(device lost|lost the device|webgpu failed|step to=)/.test(l));
        ctx.log(`loss ${k}: ${said.join(' | ') || 'the page said nothing of it'}`);
        for (const end = Date.now() + 90_000; Date.now() < end && !(last && Date.now() - last > 5_000);) await ctx.sleep(250);
      } finally { off(); }
      if (!last) throw new Error('the page did not load again in 90 s');
      await c.waitFor(`window.__omwRenderer && window.__omwRenderer.at > ${at} && window.omw && window.omw.state.state === "Joined"`, BACK_MS, 'Joined again');
      const d = await decision(c), seen = { joined: true, ms: Date.now() - t0, frames: await frames(), round: await round() - before, firefox };
      ctx.log(`loss ${k}: on ${d.chosen}, ${JSON.stringify(seen)}`);
      return { to: d.chosen, seen };
    };

    const ends = [];
    for (let k = 1; k <= LOSSES && ends.at(-1) !== 'webgl2'; k++) {
      await ctx.sleep(PLAY_MS);
      let r = null;
      const held = await v.beat([1773], `loss ${k}`, async () => { r = await lose(k); cameBack(r.seen); });
      if (!r) break; // nobody is in the world: there is nothing to lose again
      ends.push(r.to);
      await v.beat([1775], `the line after loss ${k}`, async () => {
        let line = null;
        for (const end = Date.now() + 60_000; !line && Date.now() < end; await ctx.sleep(1_000)) line = backLine(await pageLines(c), r.to, firefox);
        ctx.log(`loss ${k}: ${line ?? 'no line about the return'}`);
        assert.ok(line, `no "[renderer] back to=${r.to} why=device-lost" in 60 s`);
      });
      if (!held) break;
    }
    if (ends.length) await v.beat([1773], 'the steps down', async () => { ctx.log(`the losses ended on ${ends.join(', ')}`); ladder(ends); });
    await c.close();
  });
}
