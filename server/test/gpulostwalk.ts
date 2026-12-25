// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// A lost graphics card from the browser's event to the game drawing again, over as many page loads as it takes: the real
// code of play/index.html (panels, WebGL 2 check, waiting, reload, renderer choice) in a browser and a clock of the test's own.
// The browser does what Chromium was measured to do (159, its GPU process crashed on purpose): the WebGPU device and the hidden
// WebGL context go together, and after a second loss within two minutes the page gets neither until the two minutes are over.
// Firefox (finding 1773, measured in 161): the tab shows nothing more after a lost WebGPU device, reloaded or not, until the page
// has gone round by gpu-back.html.
import vm from 'node:vm';
import { adapter, html, rendererBlock } from './rendererboot';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const cut = (from: string, to: string): string => { const a = html.indexOf(from), b = html.indexOf(to, a); if (a < 0 || b < 0) throw new Error('not in the page: ' + from); return html.slice(a, b); };
const HOLD = 2 * 60_000;

export interface Shown { title: string; detail: string; button: string }

export function walk(o: { webgl?: boolean; webgpu?: boolean; chromium?: boolean; online?: boolean; policy?: Any; ls?: Map<string, string> } = {}) {
  const has = { webgl: o.webgl !== false, webgpu: o.webgpu !== false }, chromium = o.chromium !== false;
  let now = 1_800_000_000_000, awayUntil = 0, network = true, page: Any = null, loads = 0, frozen = false;
  const lost: number[] = [], ss = new Map<string, string>(), ls = o.ls ?? new Map<string, string>(), logs: string[] = [], closed: string[] = [];
  ls.set('opentes3.rendererPolicy', JSON.stringify(o.policy ?? { webgpu: 'default', webgpuFor: ['chrome-desktop', 'firefox'] }));
  const held = () => now < awayUntil || (chromium && lost.filter((t) => now - t < HOLD).length >= 2);
  const store = (m: Map<string, string>) => ({ getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, String(v)), removeItem: (k: string) => m.delete(k) });

  async function load(): Promise<void> {
    loads++;
    const timers: { id: number; at: number; f: () => void }[] = [], on: Record<string, ((e: Any) => void)[]> = {}, nodes: Any[] = [];
    let ids = 0;
    const node = (tag: string): Any => ({ tag, style: {}, children: [] as Any[], on: {} as Record<string, (e: Any) => void>, width: 640, height: 360, textContent: '',
      setAttribute() {}, focus() {}, remove() {}, appendChild(c: Any) { this.children.push(c); nodes.push(c); return c; },
      querySelector(q: string) { return nodes.find((n) => n.tag === q) ?? null; },
      addEventListener(t: string, f: (e: Any) => void) { this.on[t] = f; }, dispatchEvent(e: Any) { this.on[e.type]?.({ preventDefault() {}, ...e }); return true; },
      getContext: (t: string) => (t === 'webgl2' && has.webgl && !held() ? { getExtension: () => null, getParameter: () => 'ANGLE (Intel)', RENDERER: 1 } : null) });
    const canvas = node('canvas'), me: Any = { timers, playing: '', gone: false };
    const timer = (f: () => void, ms = 0) => { timers.push({ id: ++ids, at: now + ms, f }); return ids; };
    const g: Any = me.g = {
      navigator: { userAgent: chromium ? 'Mozilla/5.0 (X11; Linux x86_64) Chrome/159.0 Safari/537.36' : 'Mozilla/5.0 (X11; Linux x86_64; rv:162.0) Gecko/20100101 Firefox/162.0', maxTouchPoints: 0,
        ...(chromium ? { userAgentData: { brands: [{ brand: 'Chromium' }] } } : {}),
        ...(has.webgpu ? { gpu: { requestAdapter: async () => (held() ? null : adapter(['texture-compression-bc'])) } } : {}) },
      location: { pathname: '/index.html', search: '', hash: '#mp=1', reload: () => { if (!me.gone) { me.gone = true; timers.length = 0; } }, replace(to: string) { if (to === 'gpu-back.html') { frozen = false; this.reload(); } } },
      document: { body: node('body'), visibilityState: 'visible', hidden: false, addEventListener() {}, createElement: node,
        getElementById: (id: string) => (id === 'canvas' ? canvas : nodes.find((n) => n.id === id) ?? null) },
      WebAssembly: { Memory: class {} }, SharedArrayBuffer: class {}, isSecureContext: true, crossOriginIsolated: true, stop() {},
      Event: class { type: string; constructor(t: string) { this.type = t; } }, AbortController, console,
      Date: class extends Date { static override now() { return now; } },
      localStorage: store(ls), sessionStorage: store(ss), setTimeout: timer, clearTimeout: (id: number) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
      setInterval: (f: () => void, ms: number) => { const again = () => { if (!me.gone) { timer(again, ms); f(); } }; return timer(again, ms); }, clearInterval() {},
      fetch: async (url: string) => { if (!network) throw new TypeError('offline'); return { ok: true, status: 200, json: async () => ({ renderer: JSON.parse(ls.get('opentes3.rendererPolicy') ?? 'null') }), text: async () => String(url) }; },
      addEventListener: (t: string, f: (e: Any) => void) => { (on[t] ||= []).push(f); }, dispatchEvent() {},
      append: (t: string) => logs.push(t), __omwMPEnabled: o.online !== false,
    };
    g.window = g.self = g;
    me.sock = { readyState: 1, onclose() {}, onmessage() {}, onerror() {}, close(code: number, why: string) { this.readyState = 2; closed.push(`${code} ${why}`); } };
    page = me;
    vm.runInNewContext([cut('function killEngine()', '// OT3-247 (WG5)'), rendererBlock('RENDERER'), rendererBlock('RENDERER_BOOT')].join('\n'), g);
    if (nodes.some((n) => n.id === 'omw-fatal')) return; // refused at the start
    void Promise.resolve(g.omwSelectRenderer()).then((d: Any) => {
      if (me.gone || me !== page) return;
      g.Module = { canvas: 'orig', __omwRuntimeUp: true, __omwRunning: true, calledRun: true, _omw_webgpu_start: () => 1, _omw_webgpu_state: () => 2, _omw_webgpu_frames: () => 0 };
      g.omwRendererEngineReady(g.Module);
      if (o.online !== false) g.__omwSock = me.sock;
      me.playing = d.chosen;
    });
  }
  const settle = async () => { for (let i = 0; i < 4; i++) await new Promise((r) => setImmediate(r)); };
  const pass = async (s: number) => {
    for (const end = now + s * 1000; ;) {
      await settle();
      if (page.gone) { await load(); continue; }
      page.timers.sort((a: Any, b: Any) => a.at - b.at);
      if (!page.timers.length || page.timers[0].at > end) { now = end; return; }
      const t = page.timers.shift(); now = Math.max(now, t.at); t.f();
    }
  };
  return {
    ls, ss, logs, closed, pass,
    /** The page's socket is open: the server has the character in the world. */
    inWorld: () => !!page.g.__omwSock && page.sock.readyState === 1,
    start: async () => { await load(); await pass(1); },
    /** What the player has in front of them: 'webgpu', 'webgl2' (the game drawing with it) or 'panel'. */
    sees: () => (page.g.document.getElementById('omw-fatal') ? 'panel' : page.playing), loads: () => loads,
    panel: (): Shown => { const g = page.g, b = g.document.getElementById('omw-fatal')?.children[0]?.children.find((n: Any) => n.tag === 'button');
      return { title: g.document.getElementById('omw-fatal-t')?.textContent ?? '', detail: g.document.getElementById('omw-fatal-d')?.textContent ?? '', button: b?.textContent ?? '' }; },
    press: () => page.g.document.getElementById('omw-fatal').children[0].children.find((n: Any) => n.tag === 'button').on.click({}),
    /** The server ended the session for good: the page's own modal stands there (mpErrorModal). */
    ended: () => { const m = page.g.document.createElement('div'); m.id = 'mp-error-modal'; page.g.document.body.appendChild(m); },
    network: (up: boolean) => { network = up; },
    /** The GPU process dies: the device and the hidden context are gone, and it is back after `back` s. */
    lose: (message = 'A valid external Instance reference no longer exists.', back = 1) => {
      lost.push(now); awayUntil = now + back * 1000;
      const wg = page.playing === 'webgpu';
      if (wg) { frozen = !chromium; page.g.omwWebGpuDeviceLost(1, message); }
      if (has.webgl) page.g.document.getElementById('canvas').dispatchEvent({ type: 'webglcontextlost' });
    },
    /** Seconds until the game draws again with `what`, or -1 after `most`. */
    until: async (what: string, most: number): Promise<number> => {
      const t0 = now;
      for (let s = 0; s < most; s++) { await pass(1); if (!frozen && page.playing === what && !page.g.document.getElementById('omw-fatal')) return Math.round((now - t0) / 1000); }
      return -1;
    },
  };
}
