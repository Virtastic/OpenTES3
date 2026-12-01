// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-159: every pre-flight refusal on the engine page (insecure page, unsupported browser, no
// cross-origin isolation, no memory64, touch only, no WebGL2) says what to do, is announced,
// and leaves one line in /clientlog. Executes the WebGL2 probe and the refusal helper.

import { STRINGS } from '../src/l10n';
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
const block = (name: string) => {
  const m = new RegExp(`/\\*${name}\\*/([\\s\\S]*?)/\\*END ${name}\\*/`).exec(html);
  assert.ok(m, name + ' block present');
  return m[1]!;
};

type Gl = { getExtension(n: string): unknown; getParameter(p: unknown): unknown; RENDERER: number };
function fakeCanvas(gl: Gl | null, throws = false) {
  return () => ({ getContext: (t: string) => { if (throws) throw new Error('blocked'); return t === 'webgl2' ? gl : null; } });
}
function fakeGl(renderer: string | null, debugExt = true): Gl & { lost: boolean } {
  const g = {
    lost: false, RENDERER: 7937,
    getExtension(n: string) {
      if (n === 'WEBGL_debug_renderer_info') return debugExt ? { UNMASKED_RENDERER_WEBGL: 37446 } : null;
      if (n === 'WEBGL_lose_context') return { loseContext: () => { g.lost = true; } };
      return null;
    },
    getParameter(p: unknown) { return p === 37446 ? renderer : debugExt ? null : renderer; },
  };
  return g;
}

test('WebGL2 probe: missing, hardware, software, and a browser that hides the renderer', opts, () => {
  const check = new Function(`${block('GLCHECK')}; return omwGlCheck;`)() as (m: () => unknown) => { ok: boolean; software: boolean; renderer: string };
  assert.deepEqual(check(fakeCanvas(null)), { ok: false, software: false, renderer: '' }, 'no WebGL2');
  assert.equal(check(fakeCanvas(null, true)).ok, false, 'getContext throws');
  const hw = fakeGl('ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)');
  const r = check(fakeCanvas(hw));
  assert.equal(r.ok, true); assert.equal(r.software, false); assert.equal(hw.lost, true, 'the throwaway context is released');
  assert.equal(check(fakeCanvas(fakeGl('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)'))).software, true);
  assert.equal(check(fakeCanvas(fakeGl('llvmpipe (LLVM 15.0.7, 256 bits)'))).software, true);
  assert.equal(check(fakeCanvas(fakeGl('Microsoft Basic Render Driver'))).software, true);
  const ff = check(fakeCanvas(fakeGl('Mozilla', false)));
  assert.equal(ff.ok, true); assert.equal(ff.software, false, 'a masked renderer string is never called software');
});

test('pre-flight refusal: logs one line naming the check, shows the panel once', opts, () => {
  const logs: [string, string][] = [], shown: string[] = [];
  const make = new Function('append', 'fatalOverlay', 'navigator',
    `${block('PREFLIGHT')}; return { fail: omwPreflightFail, failed: () => omwPreflightFailed };`);
  const p = make((t: string, c: string) => logs.push([t, c]), (t: string) => shown.push(t), { userAgent: 'TestBrowser/1' }) as
    { fail: (c: string, t: string, d: string, o?: unknown) => void; failed: () => string };
  p.fail('no-webgl2', 'A', 'a'); p.fail('touch-only', 'B', 'b');
  assert.deepEqual(shown, ['A'], 'the first refusal wins; no second panel');
  assert.equal(p.failed(), 'no-webgl2');
  assert.deepEqual(logs, [['[preflight] refused: no-webgl2 ua=TestBrowser/1', 'err']], 'err class: shipped to /clientlog');
  assert.match(html, /fetch\('\/clientlog'/, 'the endpoint the err lines go to');
});

test('pre-flight: every branch is routed, specific and says what to do', opts, () => {
  const want: [string, RegExp][] = [
    ['insecure-context', /https:\/\//],
    ['unsupported-browser', /Chrome or Edge 133 or later, or Firefox 134 or later/],
    ['not-isolated', /tell '\s*\+ 'whoever runs this server|tell whoever runs this server/],
    ['no-memory64', /Chrome and Edge 133 or later and Firefox '\s*\+ '134 or later/],
    ['touch-only', /keyboard and mouse/],
    ['no-webgl2', /hardware '\s*\+ 'acceleration/],
  ];
  for (const [check, says] of want) {
    const i = html.indexOf(`omwPreflightFail('${check}'`);
    assert.ok(i > 0, check + ' is routed through omwPreflightFail');
    assert.match(html.slice(i, i + 600), says, check + ' says what to do');
  }
  assert.doesNotMatch(html, /newer Chrome or Edge \(version 133 or later\)/, 'the old Chromium-only memory64 wording is gone');
  assert.ok(html.indexOf("omwPreflightFail('no-webgl2'") < html.indexOf("__ENGINE_DIR + 'openmw.js'"), 'before the engine download');
  assert.match(html, /Turn on hardware acceleration in the browser\\'s settings and restart it/, 'software renderer: warned');
  assert.match(html, /x\.textContent = 'Continue anyway'/, 'and not blocked');
});

test('the refusal panel is announced to screen readers and takes focus', opts, () => {
  assert.match(html, /o\.setAttribute\('role', 'alertdialog'\)/);
  assert.match(html, /o\.setAttribute\('aria-labelledby', 'omw-fatal-t'\); o\.setAttribute\('aria-describedby', 'omw-fatal-d'\)/);
  assert.match(html, /h\.id = 'omw-fatal-t'/);
  assert.match(html, /d\.id = 'omw-fatal-d'/);
  assert.match(html, /if \(fb\) \{ try \{ fb\.focus\(\); \}/);
  assert.match(html, /w\.id = 'omw-gl-warn'; w\.setAttribute\('role', 'status'\)/);
});

const doorUrl = new URL('../web/play.js', import.meta.url);
test('front door: says which check failed, announces it, logs it', () => {
  const js = readFileSync(doorUrl, 'utf8');
  for (const k of ["return 'browser'", "return 'phone'", "return 'memory64'"]) assert.ok(js.includes(k), k);
  // OT3-721: the sentences are message codes; the English is in the string table.
  assert.match(js, /memory64: T\('page\.door\.unsupported_memory64'\)/);
  assert.match(js, /phone: T\('page\.door\.unsupported_phone'\)/);
  assert.match(STRINGS.en['page.door.unsupported_memory64'] ?? '', /^This browser is too old[^]*Firefox<\/b> 134\+/);
  assert.match(STRINGS.en['page.door.unsupported_phone'] ?? '', /^This game needs a <b>keyboard and mouse<\/b>/);
  // OT3-326: the supported browsers as AGENTS.md says, with Chromium's version too.
  assert.match(STRINGS.en['page.door.unsupported_browser'] ?? '', /<b>Chrome<\/b> or <b>Edge<\/b> 133\+, or <b>Firefox<\/b> 134\+/);
  assert.match(js, /class="note err" role="alert"/);
  assert.match(js, /'\[preflight\] door refused: ' \+ unsupported/);
});

test('OT3-326: the game page\'s unsupported-browser panel is a message code naming Chrome/Edge 133+ and Firefox 134+', opts, () => {
  assert.match(STRINGS.en['page.preflight.browser_body'] ?? '', /Chrome or Edge 133 or later, or Firefox 134 or later/);
  assert.equal(STRINGS.en['page.preflight.browser_title'], 'Open this in Chrome, Edge or Firefox');
  const i = html.indexOf("omwPreflightFail('unsupported-browser'");
  assert.match(html.slice(i, i + 400), /omwPfT\('page\.preflight\.browser_title'[^]*omwPfT\('page\.preflight\.browser_body'/, 'both lines come from the string table');
  assert.ok(html.indexOf('<script src="l10n.js">') < i, 'and the table is loaded before the check runs');
});
