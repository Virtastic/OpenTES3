// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-293 part 1: the front page's chooser ("Morrowind" / "Morrowind Online") in
// play/launcher.html. Its decisions live in one DOM-free block (<script id="chooser-logic">),
// which is run here in a VM; the wiring around it is pinned statically, the same way the other
// page tests pin play/index.html.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';
import { pageFn } from './pagecut';

const PLAY = join(import.meta.dirname, '..', '..', 'play');
const LAUNCHER = join(PLAY, 'launcher.html');
// The tier2 image carries no play/ (authticket/play-front-door skip the same way).
const opts = existsSync(LAUNCHER) ? {} : { skip: 'play/ pages are not part of the server image' };
const html = existsSync(LAUNCHER) ? readFileSync(LAUNCHER, 'utf8') : '';

interface WorldsRes { ok: boolean; body: unknown }
interface Chooser {
  singleUrl(source: string, o?: { verified?: boolean; lockerToken?: string; gwHttp?: string }): string | null;
  deepLink(search: string): 'sp' | 'online' | null;
  hostedOption(signedIn: boolean, verified: boolean | null): 'continue' | 'verify' | 'signin';
  worldStatus(res: WorldsRes | null): { state: string; text: string };
  singlePlayerOn(res: WorldsRes | null): boolean;
  remember(c: string): void;
  recall(): string | null;
  keepRenderer(res: WorldsRes | null): void;
  papers(auth: unknown): string | null;
}

function loadChooser(storage: Record<string, string> | 'throws' = {}): Chooser {
  const m = /<script id="chooser-logic">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, 'the chooser logic block is missing');
  const localStorage = storage === 'throws'
    ? { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } }
    : { getItem: (k: string) => (k in storage ? storage[k]! : null), setItem: (k: string, v: string) => { storage[k] = v; },
        removeItem: (k: string) => { delete storage[k]; } };
  const window: Record<string, unknown> = {};
  vm.runInNewContext(m[1]!, { window, localStorage });
  return window.OmwChooser as Chooser;
}

const MP_KEYS = /(^|[?#&])(mp|mphome|mpticket|mpnew|mpchar|mpcharname|mpaccount)=/;

test('single-player URLs carry no multiplayer parameter, for every source', opts, () => {
  const C = loadChooser();
  const urls = {
    demo: C.singleUrl('demo'),
    local: C.singleUrl('local'),
    hostedVerified: C.singleUrl('hosted', { verified: true }),
    hostedVerify: C.singleUrl('hosted', { lockerToken: 'tok', gwHttp: 'https://example.test' }),
  };
  assert.equal(urls.demo, 'index.html?nomw');
  assert.equal(urls.local, 'index.html?src=local');
  assert.equal(urls.hostedVerified, 'index.html?src=hosted#mwdata=1');
  assert.equal(urls.hostedVerify, 'index.html?src=hosted#locker=https%3A%2F%2Fexample.test&mplocker=tok');
  for (const [k, u] of Object.entries(urls)) {
    assert.ok(u, k);
    srcNoMatch(u, MP_KEYS, `${k} must not boot multiplayer`);
    // index.html sends a bare /index.html (no query) back to "/": every boot names a query.
    srcMatch(u, /^index\.html\?[^#]/, `${k} must carry a query`);
  }
  assert.equal(C.singleUrl('hosted'), null, 'no hosted copy without a session');
  assert.equal(C.singleUrl('nonsense'), null);
});

test('deep links: /?play=sp and /?play=online skip the chooser, anything else shows it', opts, () => {
  const C = loadChooser();
  assert.equal(C.deepLink('?play=sp'), 'sp');
  assert.equal(C.deepLink('?play=online'), 'online');
  assert.equal(C.deepLink('?x=1&play=online'), 'online');
  assert.equal(C.deepLink(''), null);
  assert.equal(C.deepLink('?play=spx'), null);
  assert.equal(C.deepLink('?play=mp'), null);
});

test('the hosted copy is offered only to a verified owner; others get the check or a quiet link', opts, () => {
  const C = loadChooser();
  assert.equal(C.hostedOption(true, true), 'continue');
  assert.equal(C.hostedOption(false, true), 'continue', 'the verified cookie alone is a sign-in');
  assert.equal(C.hostedOption(true, false), 'verify');
  assert.equal(C.hostedOption(false, false), 'signin');
  assert.equal(C.hostedOption(true, null), 'continue', '1717: no answer yet is not "this account has no invite"');
  assert.equal(C.hostedOption(false, null), 'signin');
  // And the page wires exactly those three: hidden by default, never a wall.
  srcMatch(html, /<button class="ch-opt" id="src-hosted" type="button" hidden>/);
  srcMatch(html, /<button class="ch-opt" id="src-verify" type="button" hidden>/);
  // OT3-1413: the wording says the server's copy needs a sign-in (with an invite).
  srcMatch(html, /<a class="ch-link" id="src-signin" href="\/play" hidden>Have an invite\? Sign in to play the server’s copy on any device<\/a>/);
  srcMatch(/id="src-hosted"[^]*?<\/button>/.exec(html)![0], /signed in/);
  srcMatch(/id="src-verify"[^]*?<\/button>/.exec(html)![0], /signed in/);
  // The demo and the player's own files never wait on an account.
  srcNoMatch(/<button class="ch-opt" id="src-local"[^>]*>/.exec(html)![0], /hidden|disabled/);
  srcNoMatch(/<button class="ch-opt" id="src-demo"[^>]*>/.exec(html)![0], /hidden|disabled/);
});

test('the Online card status: up, restarting, recovering, maintenance, full and unreachable', opts, () => {
  const C = loadChooser();
  const w = (o: object) => ({ ok: true, body: { worlds: [{ up: true, abandoned: false, playerCount: 0, maxPlayers: 32, ...o }] } });
  assert.equal(C.worldStatus(w({})).state, 'up');
  assert.equal(C.worldStatus(w({ playerCount: 3 })).text, 'Open · 3 playing');
  assert.equal(C.worldStatus({ ok: true, body: { worlds: [] } }).state, 'up', 'no world yet: it starts on join');
  assert.equal(C.worldStatus(w({ up: false })).state, 'restarting');
  assert.equal(C.worldStatus(w({ recovering: true })).state, 'recovering', 'OT3-278: up, but its simulation is down');
  assert.equal(C.worldStatus(w({ recovering: true })).text, 'Recovering, back shortly');
  assert.equal(C.worldStatus(w({ playerCount: 32 })).state, 'full');
  assert.equal(C.worldStatus({ ok: true, body: { worlds: [], maintenance: true } }).state, 'maintenance');
  assert.equal(C.worldStatus(null).state, 'unreachable');
  assert.equal(C.worldStatus({ ok: false, body: null }).state, 'unreachable');
  assert.equal(C.worldStatus({ ok: false, body: { error: 'bad gateway' } }).state, 'unreachable');
});

test('gateway down: the Morrowind card still shows and still works', opts, () => {
  const C = loadChooser();
  assert.equal(C.singlePlayerOn(null), true, 'unreachable gateway = single player still offered');
  assert.equal(C.singlePlayerOn({ ok: false, body: null }), true);
  assert.equal(C.singlePlayerOn({ ok: true, body: { worlds: [] } }), true, 'an older server without the flag');
  assert.equal(C.singlePlayerOn({ ok: true, body: { worlds: [], singlePlayer: false } }), false);
  // The page renders the cards BEFORE it asks the gateway anything, and the status fetch can
  // only change the status line or hide the card on an explicit false.
  // (goOnline above it asks too, but only on a press: finding 1084.)
  const wiring = html.slice(html.indexOf('// First paint: the deep link'));
  assert.ok(wiring.indexOf('showChooser();') >= 0 && wiring.indexOf('showChooser();') < wiring.indexOf("fetch('/worlds'"), 'cards first, status after');
  srcMatch(wiring, /\.catch\(\(\) => null\)/, 'a failed status fetch is an answer, not a dead end');
  srcNoMatch(wiring, /launcherError\(/, 'no error dialog on the chooser path');
});

test('the remembered choice survives a reload and a blocked storage never breaks the page', opts, () => {
  const store: Record<string, string> = {};
  loadChooser(store).remember('sp');
  assert.equal(loadChooser(store).recall(), 'sp');
  loadChooser(store).remember('online');
  assert.equal(loadChooser(store).recall(), 'online');
  store['opentes3.chooser.last'] = 'junk';
  assert.equal(loadChooser(store).recall(), null);
  const blocked = loadChooser('throws');
  assert.doesNotThrow(() => blocked.remember('sp'));
  assert.equal(blocked.recall(), null);
});

test('the chooser never auto-launches; /join stays the online door, unchanged', opts, () => {
  const wiring = html.slice(html.indexOf("THE CHOOSER'S PAGE WIRING"));
  // A remembered choice only focuses a card.
  srcMatch(wiring, /const last = C\.recall\(\);[\s\S]*?if \(target\) target\.focus\(\);/);
  srcNoMatch(wiring.slice(0, wiring.indexOf('const deep')), /bootSingle\([^)]*\);\s*\n\s*\}\s*\n/, 'no boot outside a click');
  // Chooser mode is the bare root only; the door keeps its redirect and its two entry points.
  srcMatch(html, /window\.__omwChooserMode = location\.pathname === '\/';/);
  srcMatch(html, /\} else if \(!\/\[#&\]\(mpticket\|mperror\|characters\)\\b\/\.test\(location\.hash\)\) \{[\s\S]{0,400}if \(signedIn\) [^\n]*'#characters'\); else location\.replace\('\/'\);/);
  srcMatch(html, /\(async function charactersReentry\(\)\{\n\s*if \(window\.__omwChooserMode\) return;/);
  srcMatch(html, /\(async function handleSsoReturn\(\)\{\n\s*if \(window\.__omwChooserMode\) return;/);
  // A sign-in that returns to "/" is handed on to /join (online), unless it was started from the
  // Morrowind card.
  srcMatch(html, /location\.replace\('\/join' \+ h\);/);
});

test('bootSingle sits beside bootGame and never builds a multiplayer fragment', opts, () => {
  const fn = /function bootSingle\(source, opts\)\{[\s\S]*?\n \}/.exec(html);
  assert.ok(fn, 'bootSingle not found');
  srcMatch(fn[0], /window\.OmwChooser\.singleUrl\(source, opts \|\| \{\}\)/);
  srcNoMatch(fn[0], /mpticket|mphome|'&mp=|#mp=|\/worlds|\/auth\/ticket/);
  assert.ok(html.indexOf('function bootSingle(') < html.indexOf('async function bootGame('));
});

test('the cards are real buttons with labels, a live status and visible focus', opts, () => {
  for (const id of ['card-sp', 'card-online', 'src-demo', 'src-local', 'src-hosted', 'src-verify', 'sp-back']) {
    srcMatch(html, new RegExp(`<button[^>]*id="${id}"[^>]*type="button"`), id);
  }
  srcMatch(html, /<span class="nm">Morrowind<\/span>\s*<span class="desc" id="sp-desc">Single player\. Your own saves and mods\.<\/span>/);
  srcMatch(html, /<span class="nm">Morrowind Online<\/span>\s*<span class="desc" id="online-desc">One shared world with other players\.[^<]*<\/span>/);
  srcMatch(html, /id="online-st" role="status" aria-live="polite"/);
  srcMatch(html, /\.ch-card:focus-visible, \.ch-opt:focus-visible, \.ch-link:focus-visible\{outline:2px solid var\(--gold\)/);
  srcMatch(html, /Characters are separate/, 'the one line about separate characters');
  srcNoMatch(html, /id="src-mods"/, 'no mod manager in this part');
});

test('index.html: the own-disk route is single player only and boots no hosted data', opts, () => {
  const index = readFileSync(join(PLAY, 'index.html'), 'utf8');
  srcMatch(index, /var __srcLocal = !window\.__omwMPEnabled && \/\[\?&\]src=local\\b\/\.test\(location\.search\);/);
  assert.ok(index.includes('if (!__mpLocker && !__srcLocal) try {'), 'the hosted fetch stays out of a local boot');
  const fn = /function mountLocalMorrowind\(\)\{[\s\S]*?\n       \}\n/.exec(index);
  assert.ok(fn, 'mountLocalMorrowind not found');
  srcNoMatch(fn[0], /fetch\(|mp\.omwscripts|\/locker\//, 'nothing leaves the browser, no MP content');
  srcMatch(fn[0], /StreamFS\.mountLocal\(/);
  srcMatch(fn[0], /StreamFS\.mountBlob\(/, 'the webkitdirectory fallback (Firefox)');
  // The multiplayer content file is appended only for a multiplayer boot, on every path.
  for (const m of index.matchAll(/cfg\.push\('content=mp\.omwscripts'\)|content=mp\.omwscripts'\)/g)) {
    const before = index.slice(Math.max(0, m.index! - 200), m.index!);
    // The /mwdata path tests __omwMPEnabled inline; the ?nomw append lives inside the `if (mpRaw)`
    // block, where it works on mpCfg.
    srcMatch(before, /__omwMPEnabled|mpCfg/, 'mp.omwscripts must be gated on multiplayer');
  }
});

test('safe mode rides in the query, beside any fragment, once (OT3-293 part 2)', opts, () => {
  const C = loadChooser() as Chooser & { withSafe(u: string): string };
  assert.equal(C.withSafe('index.html?nomw'), 'index.html?nomw&safe=1');
  assert.equal(C.withSafe('index.html?src=hosted#mwdata=1'), 'index.html?src=hosted&safe=1#mwdata=1');
  assert.equal(C.withSafe('index.html?nomw&safe=1'), 'index.html?nomw&safe=1');
  srcNoMatch(C.withSafe(C.singleUrl('local')!), MP_KEYS);
});

test('/?play=sp&safe=1 opens the Morrowind step with safe mode ticked; nothing else does', opts, () => {
  const C = loadChooser() as Chooser & { deepSafe(s: string): boolean };
  assert.equal(C.deepSafe('?play=sp&safe=1'), true);
  assert.equal(C.deepSafe('?safe=1&play=sp'), true);
  assert.equal(C.deepSafe('?play=sp'), false);
  assert.equal(C.deepSafe('?play=online&safe=1'), false, 'online has no player mods to leave out');
  assert.equal(C.deepSafe('?play=sp&safe=10'), false);
  const html = readFileSync(join(import.meta.dirname, '..', '..', 'play', 'launcher.html'), 'utf8');
  srcMatch(html, /if \(C\.deepSafe\(location\.search\)\) \{ const sf = \$\('sp-safe'\); if \(sf\) sf\.checked = true; \}/);
});

test('OT3-258: the chooser keeps the server\'s WebGPU rollout for the game page', opts, () => {
  const ls: Record<string, string> = {};
  const C = loadChooser(ls);
  C.keepRenderer({ ok: true, body: { worlds: [], renderer: { webgpu: 'default', webgpuFor: ['chrome-desktop'] } } });
  assert.deepEqual(JSON.parse(ls['opentes3.rendererPolicy']!), { webgpu: 'default', webgpuFor: ['chrome-desktop'] });
  C.keepRenderer(null); C.keepRenderer({ ok: false, body: null });
  assert.ok(ls['opentes3.rendererPolicy'], 'an unreachable gateway keeps what was known');
  C.keepRenderer({ ok: true, body: { worlds: [] } });
  assert.equal('opentes3.rendererPolicy' in ls, false, 'a server that publishes none: the page falls back to its baked default');
  loadChooser('throws').keepRenderer({ ok: true, body: { renderer: { webgpu: 'off' } } }); // storage blocked: no throw
  srcMatch(html, /worldsRes = res;\s*C\.keepRenderer\(res\);/, 'wired to the one GET /worlds the chooser makes');
});

// OT3-1011: the arrivals notice's "Your papers" is the server's answer (/auth/providers): the open
// beta says no invite and nothing to upload; an invite-only server still says bring your invite.
test('OT3-1011: the arrivals notice says no invite on an open server, bring your invite on an invite-only one', opts, () => {
  const C = loadChooser();
  assert.equal(C.papers(null), null, 'no answer: the page default stays');
  const open = C.papers({ allowRegistration: true, inviteRequired: false, hostedFiles: 'all' })!;
  srcMatch(open, /no invite and nothing to upload/);
  srcNoMatch(open, /bring your invite/);
  srcMatch(C.papers({ allowRegistration: true, inviteRequired: true, hostedFiles: 'invited' })!, /bring your invite\. The whole game/);
  srcMatch(C.papers({ allowRegistration: true, inviteRequired: true, hostedFiles: 'none' })!, /bring your invite and your own Morrowind/);
  const upload = C.papers({ allowRegistration: true, inviteRequired: false, hostedFiles: 'none' })!;
  srcMatch(upload, /your own Morrowind/);
  srcNoMatch(upload, /invite/);
  srcMatch(C.papers({ allowRegistration: false })!, /no new arrivals/);
  // The static text claims neither, and the notice fetches the answer.
  srcNoMatch(html, /For the shared world, bring your invite\. The whole game/, 'no hard-coded invite in the page');
  srcMatch(html, /<p id="nt-papers">/);
  srcMatch(html, /fetch\('\/auth\/providers'[\s\S]{0,200}C\.papers\(auth\)[\s\S]{0,80}\$\('nt-papers'\)\.innerHTML = t/);
});

test('OT3-1413: the game page tells a single player refused the server\'s copy to sign in, not "no data"', opts, () => {
  const page = readFileSync(join(PLAY, 'index.html'), 'utf8');
  const fn = /function noGameData\(why, status\)\{[^]*?\n         \}/.exec(page);
  assert.ok(fn, 'noGameData takes the manifest status');
  srcMatch(fn![0], /status === 404 && !window\.__omwMPEnabled/);
  srcMatch(fn![0], /only for signed-in players with an invite/);
  srcMatch(fn![0], /your own Morrowind files or the free demo/);
  srcMatch(page, /noGameData\('no manifest \(HTTP '\+r\.status\+'\)', r\.status\)/);
});

// OT3-3070: the red flash of a blow can be switched off on the front page, for both games. The page's own two blocks are run here with one browser store,
// and the game page's omwFlashLine reads what they kept.
test('OT3-3070: the box for the red flash: on as before, kept in this browser, and what it says is what the game does', opts, () => {
  const at = html.indexOf("const flash = $('ch-flash')"), last = 'showFlash();\n', cut = html.slice(at, html.indexOf(`\n   ${last}`, at) + 4 + last.length);
  assert.ok(at > 0 && cut.length < 1000, 'the wiring is found');
  srcMatch(html, /<input type="checkbox" id="ch-flash" autocomplete="off" checked> Flash the screen red when I am hit</);
  const page = pageFn(readFileSync(join(PLAY, 'index.html'), 'utf8'), 'omwFlashLine')!, OFF = '[GUI]\nhit fader = false\n';
  for (const reduced of [false, true]) for (const blocked of [false, true]) {
    const store: Record<string, string> = {}, on: Record<string, () => void> = {}, box = { checked: true, addEventListener: (e: string, f: () => void) => { on[e] = f; } };
    const matchMedia = (q: string) => ({ matches: reduced && q === '(prefers-reduced-motion: reduce)' });
    const w = { matchMedia, get localStorage() { if (blocked) throw new Error('blocked'); return { getItem: (k: string) => store[k] ?? null }; } };
    const game = (): string => vm.runInNewContext(`${page}\nomwFlashLine(w)`, { w }) as string;
    vm.runInNewContext(cut, { C: loadChooser(blocked ? 'throws' : store), $: () => box, matchMedia, addEventListener: (e: string, f: () => void) => { on[e] = f; } });
    const agrees = (want: boolean, what: string): void => {
      assert.equal(box.checked, want, `${what} (less motion ${reduced}, storage blocked ${blocked})`);
      assert.equal(game(), want ? '' : OFF, `the game: ${what}`);
    };
    agrees(!reduced, 'nobody has chosen');
    assert.deepEqual(store, {}, 'looking at the page chooses nothing');
    for (const want of [false, true, false]) {
      box.checked = want; on['change']!();
      agrees(blocked ? !reduced : want, `set to ${want}`);
    }
    box.checked = true; on['pageshow']!(); // the browser puts an old tick back
    agrees(blocked ? !reduced : false, 'the page is shown again');
  }
});
