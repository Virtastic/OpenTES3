// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-159: every pre-flight refusal on the engine page (insecure page, unsupported browser, no
// cross-origin isolation, no memory64, touch only, no WebGL2) says what to do, is announced,
// and leaves one line in /clientlog. Executes the WebGL2 probe and the refusal helper.

import { STRINGS } from '../src/l10n';
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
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
  srcMatch(html, /fetch\('\/clientlog'/, 'the endpoint the err lines go to');
});

test('pre-flight: every branch is routed, specific and says what to do', opts, () => {
  const want: [string, RegExp][] = [
    ['insecure-context', /https:\/\//],
    ['unsupported-browser', /Chrome or Edge 133 or later, or Firefox 134 or later/],
    ['not-isolated', /private window without add-ons[\s\S]*another browser or another network[\s\S]*tell whoever runs this server/],
    ['no-memory64', /Chrome or Edge 133 or later, or Firefox 134 or later\. '/],
    ['touch-only', /keyboard and mouse/],
    ['no-webgl2', /graphics \(or hardware\) '\s*\+ 'acceleration/],
  ];
  for (const [check, says] of want) {
    const i = html.indexOf(`omwPreflightFail('${check}'`);
    assert.ok(i > 0, check + ' is routed through omwPreflightFail');
    srcMatch(html.slice(i, i + 600), says, check + ' says what to do');
  }
  srcNoMatch(html, /newer Chrome or Edge \(version 133 or later\)/, 'the old Chromium-only memory64 wording is gone');
  assert.ok(html.indexOf("omwPreflightFail('no-webgl2'") < html.indexOf("__ENGINE_DIR + 'openmw.js'"), 'before the engine download');
  srcMatch(html, /Turn on hardware acceleration in the browser\\'s settings and restart it/, 'software renderer: warned');
  srcMatch(html, /x\.textContent = 'Continue anyway'/, 'and not blocked');
});

test('the refusal panel is announced to screen readers and takes focus', opts, () => {
  srcMatch(html, /o\.setAttribute\('role', 'alertdialog'\)/);
  srcMatch(html, /o\.setAttribute\('aria-labelledby', 'omw-fatal-t'\); o\.setAttribute\('aria-describedby', 'omw-fatal-d'\)/);
  srcMatch(html, /h\.id = 'omw-fatal-t'/);
  srcMatch(html, /d\.id = 'omw-fatal-d'/);
  srcMatch(html, /if \(fb\) \{ try \{ fb\.focus\([^)]*\); \}/);
  srcMatch(html, /w\.id = 'omw-gl-warn'; w\.setAttribute\('role', 'status'\)/);
});

const doorUrl = new URL('../web/play.js', import.meta.url);
test('front door: says which check failed, announces it, logs it', () => {
  const js = readFileSync(doorUrl, 'utf8');
  for (const k of ["return 'browser'", "return 'phone'", "return 'memory64'"]) assert.ok(js.includes(k), k);
  // OT3-721: the sentences are message codes; the English is in the string table.
  srcMatch(js, /memory64: T\('page\.door\.unsupported_memory64'\)/);
  srcMatch(js, /phone: T\('page\.door\.unsupported_phone'\)/);
  srcMatch(STRINGS.en['page.door.unsupported_memory64'] ?? '', /^This browser is too old[^]*Firefox<\/b> 134\+/);
  srcMatch(STRINGS.en['page.door.unsupported_phone'] ?? '', /^This game needs a <b>keyboard and mouse<\/b>/);
  // OT3-326: the supported browsers as AGENTS.md says, with Chromium's version too.
  srcMatch(STRINGS.en['page.door.unsupported_browser'] ?? '', /<b>Chrome<\/b> or <b>Edge<\/b> 133\+, or <b>Firefox<\/b> 134\+/);
  srcMatch(js, /class="note err" role="alert"/);
  srcMatch(js, /'\[preflight\] door refused: ' \+ unsupported/);
});

test('OT3-326: the game page\'s unsupported-browser panel is a message code naming Chrome/Edge 133+ and Firefox 134+', opts, () => {
  srcMatch(STRINGS.en['page.preflight.browser_body'] ?? '', /Chrome or Edge 133 or later, or Firefox 134 or later/);
  assert.equal(STRINGS.en['page.preflight.browser_title'], 'Open this in Chrome, Edge or Firefox');
  const i = html.indexOf("omwPreflightFail('unsupported-browser'");
  srcMatch(html.slice(i, i + 400), /omwPfT\('page\.preflight\.browser_title'[^]*omwPfT\('page\.preflight\.browser_body'/, 'both lines come from the string table');
  assert.ok(html.indexOf('<script src="l10n.js">') < i, 'and the table is loaded before the check runs');
});

// Finding 2065 (OT3-1063): five visitors were told that this server is not set up and that nothing on their side would help. It was
// set up; the line in the log did not say so either.
test('finding 2065: a page that lost its isolation does not blame the server, and the log says what the server answered', opts, async () => {
  srcNoMatch(html, /not set up to run the game|Nothing on '\s*\+ 'your side/);
  const run = async (answer: Record<string, string> | null) => {
    const logs: string[] = [], asked: unknown[] = [];
    const self = { crossOriginIsolated: false } as Record<string, unknown>; self['top'] = self;
    const why = new Function('append', 'self', 'navigator', 'location', 'fetch', 'SharedArrayBuffer', `${block('ISOWHY')}; return omwIsolationWhy;`)(
      (t: string) => logs.push(t), self, {}, { pathname: '/play' },
      (u: string, o: unknown) => { asked.push([u, o]); return answer ? Promise.resolve({ status: 200, headers: { get: (k: string) => answer[k] ?? null } }) : Promise.reject(new Error('offline')); }, undefined) as () => void;
    why(); await new Promise((r) => setImmediate(r));
    assert.deepEqual(asked, [['/play', { method: 'HEAD', cache: 'no-store' }]], 'the address without its query: nothing secret goes along');
    return logs;
  };
  const here = ' isolated=false sab=false framed=false worker=false';
  assert.deepEqual(await run({ 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' }),
    [`[preflight] not-isolated: answer=200 coop=same-origin coep=require-corp${here}`]);
  assert.deepEqual(await run({}), [`[preflight] not-isolated: answer=200 coop=none coep=none${here}`]);
  assert.deepEqual(await run(null), [`[preflight] not-isolated: answer=none${here}`]);
});
