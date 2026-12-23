// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1773: Firefox shows nothing more in a tab that lost its WebGPU device in play, not even after a reload (measured in
// Firefox 161: no animation frame in the reloaded page). The page goes round by gpu-back.html, the one page without an opener
// policy, and Firefox gives the tab a new place to draw in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { html, rendererBlock } from './rendererboot';
import { srcMatch } from './srcassert';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Any = any;
const at = (p: string) => new URL('../../' + p, import.meta.url);
const opts = html ? {} : { skip: 'play/ is not part of the server image' };
const FF = 'Mozilla/5.0 (X11; Linux x86_64; rv:161.0) Gecko/20100101 Firefox/161.0', CH = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/159.0 Safari/537.36';
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise((r) => setImmediate(r)); };

/** One page load: the reload block and the panel block of the page, in a tab with this storage. */
function page(ua: string, ss: Map<string, string>, answer: (url: string) => number = () => 200, chosen = 'webgpu') {
  const went: string[] = [], asked: string[] = [];
  const win: Any = { __omwRenderer: { chosen }, __omwMPEnabled: true };
  const loc = { pathname: '/index.html', search: '?tier=low', hash: '#mp=1', reload: () => went.push('reload'), replace: (u: string) => went.push(u) };
  const store = { getItem: (k: string) => ss.get(k) ?? null, setItem: (k: string, v: string) => { ss.set(k, String(v)); }, removeItem: (k: string) => { ss.delete(k); } };
  const net = async (u: string) => { asked.push(u); const s = answer(u); if (!s) throw new TypeError('offline'); return { status: s }; };
  const args = { window: win, location: loc, sessionStorage: store, fetch: net, navigator: { userAgent: ua }, append() {}, fatalOverlay() {},
    document: { getElementById: () => null }, setTimeout: (f: () => void, ms: number) => (ms >= 5000 ? 0 : setImmediate(f)), clearTimeout() {} };
  const panel = new Function(...Object.keys(args), rendererBlock('GPURELOAD') + rendererBlock('GPUSAVE') + '\nreturn omwGpuOverlay;')(...Object.values(args));
  return { went, asked, lose: async () => { panel('Graphics context lost', ''); win.__omwGpuReload(); await settle(); } };
}
/** The way round itself: where gpu-back.html sends the tab. */
function back(ss: Map<string, string>): string {
  const code = /<script>([\s\S]*)<\/script>/.exec(readFileSync(at('play/gpu-back.html'), 'utf8'))![1]!;
  let to = '';
  new Function('sessionStorage', 'location', code)({ getItem: (k: string) => ss.get(k) ?? null, removeItem: (k: string) => ss.delete(k) }, { replace: (u: string) => { to = u; } });
  return to;
}

test('Firefox: a lost device goes round by gpu-back.html and comes back to the same address, once', opts, async () => {
  const ss = new Map<string, string>(), a = page(FF, ss);
  await a.lose();
  assert.deepEqual(a.went, ['gpu-back.html']);
  assert.equal(back(ss), '/index.html?tier=low#mp=1', 'the game, with everything the address carried');
  const b = page(FF, ss); await settle();
  assert.deepEqual([b.went, b.asked], [[], []], 'and there it stays');
});

test('Firefox: the player\'s own F5 on the frozen picture goes round too', opts, async () => {
  const ss = new Map<string, string>([['opentes3.gpuFrozen', '1']]), b = page(FF, ss);
  await settle();
  assert.deepEqual(b.went, ['gpu-back.html']);
  assert.equal(ss.has('opentes3.gpuFrozen'), false);
});

test('a server without that page, and no network', opts, async () => {
  const old = page(FF, new Map(), (u) => (u === 'gpu-back.html' ? 404 : 200));
  await old.lose();
  assert.deepEqual(old.went, ['reload'], 'as before');
  let n = 0;
  const off = page(FF, new Map(), () => (++n < 4 ? 0 : 200));
  await off.lose(); await settle();
  assert.deepEqual(off.went, ['gpu-back.html'], 'waits for the network first (finding 823)');
});

test('Chromium, and Firefox on WebGL2, reload as they did', opts, async () => {
  for (const p of [page(CH, new Map()), page(FF, new Map(), undefined, 'webgl2')]) { await p.lose(); assert.deepEqual(p.went, ['reload']); }
});

test('gpu-back.html leads only to this site', opts, () => {
  for (const bad of ['https://elsewhere.example/', '//elsewhere.example/', '/\\elsewhere.example/', 'javascript:0', ''])
    assert.equal(back(new Map([['opentes3.gpuBackTo', bad]])), '/', bad);
});

test('it is served without the opener policy, every other page with it, and it is in the image', { skip: !existsSync(at('deploy/Caddyfile')) && 'deploy/ is not in this image' }, () => {
  const c = readFileSync(at('deploy/Caddyfile'), 'utf8');
  srcMatch(c, /@isolated not path \/gpu-back\.html\n\s*header @isolated Cross-Origin-Opener-Policy "same-origin"/);
  assert.equal(c.match(/^\s*(header .*)?Cross-Origin-Opener-Policy/gm)?.length, 1, 'set nowhere else');
  srcMatch(readFileSync(at('play/server.py'), 'utf8'), /!= '\/gpu-back\.html':[^\n]*\n\s*self\.send_header\('Cross-Origin-Opener-Policy', 'same-origin'\)/);
  srcMatch(readFileSync(at('Dockerfile'), 'utf8'), /^COPY play\/index\.html .*play\/gpu-back\.html .*\/srv\/$/m);
});
