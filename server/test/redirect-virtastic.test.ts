// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1019: the page morrowind.virtastic.app (v1, openmw-web) serves once it has moved
// (deploy/redirect/virtastic/index.html, served by Caddyfile.snippet beside it). It explains that
// openmw-web is now OpenTES3 and sends the visitor to play.opentes3.com after a visible countdown.
// Checked here: the old-address mapping (openTes3Target, evaluated on its own), the countdown and
// its "Stay" stop (the page script run against a stub DOM and clock), the no-script fallback, the
// canonical and noindex, that the page makes no network request at all, and the Caddy snippet's
// routing. deploy/ is not in the peer image's build context, so everything skips without it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import vm from 'node:vm';

const dir = join(import.meta.dirname, '..', '..', 'deploy', 'redirect', 'virtastic');
const pagePath = join(dir, 'index.html');
const snippetPath = join(dir, 'Caddyfile.snippet');
const skip = existsSync(pagePath) && existsSync(snippetPath) ? false : 'deploy/redirect/virtastic is absent';
const page = skip ? '' : readFileSync(pagePath, 'utf8');
const snippet = skip ? '' : readFileSync(snippetPath, 'utf8');

const BASE = 'https://play.opentes3.com';

type Target = { url: string; label: string };

function mapScript(): string {
  const m = /<script id="target-map">([\s\S]*?)<\/script>/.exec(page);
  assert.ok(m, 'the mapping is its own <script id="target-map"> block');
  return m[1] ?? '';
}

/** openTes3Target from the page, evaluated in an empty context (proves it needs no DOM). */
function mapper(): (path: string, search: string) => Target {
  const ctx = vm.createContext({});
  vm.runInContext(mapScript(), ctx);
  const fn = (ctx as { openTes3Target?: unknown }).openTes3Target;
  assert.equal(typeof fn, 'function');
  return (p, s) => JSON.parse(JSON.stringify((fn as (a: string, b: string) => Target)(p, s))) as Target;
}

test('the old address maps to its place on play.opentes3.com', { skip }, () => {
  const t = mapper();
  const cases: Array<[string, string, string]> = [
    // the front door
    ['/', '', BASE + '/'],
    ['', '', BASE + '/'],
    ['/index.html', '', BASE + '/'],
    ['/launcher.html', '', BASE + '/'],
    ['/some/old/page', '?x=1', BASE + '/'],
    ['/admin', '', BASE + '/'],
    // single player: the chooser's Morrowind step
    ['/', '?nomw', BASE + '/?play=sp'],
    ['/index.html', '?nomw', BASE + '/?play=sp'],
    ['/index.html', '?nomw=1&autochargen=0', BASE + '/?play=sp'],
    ['/index.html', '?src=local', BASE + '/?play=sp'],
    ['/index.html', '?src=hosted', BASE + '/?play=sp'],
    ['/', '?play=sp', BASE + '/?play=sp'],
    ['/', '?play=sp&safe=1', BASE + '/?play=sp&safe=1'],
    ['/', '?safe=1&play=sp', BASE + '/?play=sp&safe=1'],
    // online: the sign-in page; no v1 ticket, account or server value is carried
    ['/play', '', BASE + '/play'],
    ['/play/', '', BASE + '/play'],
    ['/PLAY', '', BASE + '/play'],
    ['/join', '', BASE + '/play'],
    ['/', '?play=online', BASE + '/play'],
    ['/index.html', '?mp=wss%3A%2F%2Fmorrowind.virtastic.app%2Fws&mpticket=SECRET', BASE + '/play'],
    ['/index.html', '?mpserver=wss://evil.example/ws', BASE + '/play'],
    ['/auth/google/callback', '?code=abc', BASE + '/play'],
    ['/worlds', '', BASE + '/play'],
    // the mods page
    ['/mods.html', '', BASE + '/mods.html'],
    // look-alikes are not matches
    ['/player', '', BASE + '/'],
    ['/', '?nomwx=1', BASE + '/'],
    ['/', '?play=spx', BASE + '/'],
    ['/', '?mpx=1', BASE + '/'],
    ['/', '?play=sp&safe=10', BASE + '/?play=sp'],
  ];
  for (const [path, search, want] of cases) {
    const got = t(path, search);
    assert.equal(got.url, want, `${path}${search}`);
    assert.ok(got.label.length > 0, `${path}${search} has a label`);
  }
  // Nothing from the old query survives except the fixed values the mapping writes itself.
  for (const [path, search] of cases) {
    const url = t(path, search).url;
    assert.ok(/^https:\/\/play\.opentes3\.com\/(\?play=sp(&safe=1)?|play|mods\.html)?$/.test(url), url);
  }
});

/** A stub of everything the page script touches, with a clock the test turns by hand. */
function runPage(opts: { path: string; search: string; reducedMotion?: boolean }) {
  const els = new Map<string, Record<string, unknown>>();
  const listeners = new Map<string, () => void>();
  const ids = [...page.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1] ?? '');
  for (const id of ids) {
    const attrs: Record<string, string> = {};
    const el: Record<string, unknown> = {
      id, textContent: '', href: '', style: {} as Record<string, string>, offsetWidth: 1, focused: false,
      hidden: new RegExp(`id="${id}"[^>]*\\shidden[\\s>]`).test(page),
      setAttribute: (k: string, v: string) => { attrs[k] = v; },
      attrs,
      addEventListener: (type: string, fn: () => void) => { listeners.set(`${id}:${type}`, fn); },
      focus: () => { el.focused = true; },
    };
    els.set(id, el);
  }
  let now = 1_000_000;
  const timers: Array<{ at: number; fn: () => void; id: number }> = [];
  let nextId = 1;
  const replaced: string[] = [];
  const ctx = vm.createContext({
    location: { pathname: opts.path, search: opts.search, replace: (u: string) => { replaced.push(u); } },
    document: { getElementById: (id: string) => els.get(id) ?? null },
    window: { matchMedia: (q: string) => ({ matches: !!opts.reducedMotion && /reduce/.test(q) }) },
    Date: { now: () => now },
    setTimeout: (fn: () => void, ms: number) => { const id = nextId++; timers.push({ at: now + ms, fn, id }); return id; },
    clearTimeout: (id: number) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); },
  });
  const scripts = [...page.matchAll(/<script(?: id="[^"]*")?>([\s\S]*?)<\/script>/g)].map((m) => m[1] ?? '');
  assert.equal(scripts.length, 2, 'the mapping block and the page script, nothing else');
  for (const s of scripts) vm.runInContext(s, ctx);
  const advance = (ms: number) => {
    const until = now + ms;
    for (;;) {
      timers.sort((a, b) => a.at - b.at);
      const t = timers[0];
      if (!t || t.at > until) break;
      timers.shift();
      now = t.at;
      t.fn();
    }
    now = until;
  };
  const el = (id: string) => { const e = els.get(id); assert.ok(e, `#${id}`); return e; };
  const click = (id: string) => { const fn = listeners.get(`${id}:click`); assert.ok(fn, `#${id} click`); fn(); };
  return { el, click, advance, replaced };
}

test('the countdown shows 8 seconds, counts down, then replaces the location with the target', { skip }, () => {
  assert.match(page, /<span class="count" id="secs">8<\/span>/, 'the page says 8 before any script runs');
  const p = runPage({ path: '/index.html', search: '?nomw' });
  assert.equal(p.el('go').href, BASE + '/?play=sp', 'Go now points at the mapped target');
  assert.equal(p.el('dest').textContent, 'play.opentes3.com/?play=sp');
  assert.equal(p.el('secs').textContent, '8');
  assert.equal(p.el('bar').hidden, false, 'the bar is drawn when motion is allowed');
  assert.equal(p.el('stay').hidden, false, 'the visitor can stop it');
  p.advance(3100);
  assert.equal(p.el('secs').textContent, '5');
  p.advance(4000);
  assert.equal(p.el('secs').textContent, '1');
  assert.equal(p.el('unit').textContent, 'second');
  assert.deepEqual(p.replaced, []);
  p.advance(1000);
  assert.deepEqual(p.replaced, [BASE + '/?play=sp']);
});

test('"Stay on this page" stops the countdown for good', { skip }, () => {
  const p = runPage({ path: '/play', search: '' });
  p.advance(2000);
  p.click('stay');
  assert.equal(p.el('stopped').hidden, false);
  assert.equal(p.el('countdown').hidden, true);
  assert.equal(p.el('go').focused, true, 'focus moves to Go now');
  p.advance(60_000);
  assert.deepEqual(p.replaced, []);
  assert.equal(p.el('go').href, BASE + '/play');
});

test('reduced motion: no bar, still counts down and goes', { skip }, () => {
  const p = runPage({ path: '/', search: '', reducedMotion: true });
  assert.equal(p.el('bar').hidden, true);
  assert.equal(p.el('fill').style && (p.el('fill').style as Record<string, string>).transition, undefined);
  p.advance(8000);
  assert.deepEqual(p.replaced, [BASE + '/']);
  // and the CSS stills the ash and the bar
  const rm = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n {2}\}/.exec(page);
  assert.ok(rm, 'a reduced-motion block');
  assert.match(rm[1] ?? '', /animation: none/);
  assert.match(rm[1] ?? '', /\.bar \{ display: none; \}/);
});

test('without scripts: a meta refresh after 8 s and a visible link, both to the front door', { skip }, () => {
  const head = page.slice(0, page.indexOf('</head>'));
  const ns = /<noscript><meta http-equiv="refresh" content="(\d+);url=([^"]+)"><\/noscript>/.exec(head);
  assert.ok(ns, 'the refresh is in <head>, inside <noscript> (a script-run page stops on "Stay")');
  assert.equal(ns[1], '8');
  assert.equal(ns[2], BASE + '/');
  const body = page.slice(page.indexOf('<body'));
  const nb = /<noscript>([\s\S]*?)<\/noscript>/.exec(body);
  assert.ok(nb, 'a <noscript> note in the body');
  assert.match(nb[1] ?? '', /<a href="https:\/\/play\.opentes3\.com\/">/);
  // The buttons work with no script too.
  assert.match(page, /<a class="btn" id="go" href="https:\/\/play\.opentes3\.com\/">Go now<\/a>/);
  assert.match(page, /<a class="more" href="https:\/\/opentes3\.com\/">/);
  // Exactly one meta refresh in the page.
  assert.equal(page.match(/http-equiv="refresh"/g)?.length, 1);
});

test('metadata: title, description, canonical, noindex, theme colour, icon, viewport, lang', { skip }, () => {
  assert.match(page, /<html lang="en">/);
  assert.match(page, /<title>[^<]*OpenTES3[^<]*<\/title>/);
  assert.match(page, /<meta name="description" content="[^"]{60,}">/);
  assert.match(page, /<link rel="canonical" href="https:\/\/play\.opentes3\.com\/">/);
  assert.match(page, /<meta name="robots" content="noindex">/);
  assert.match(page, /<meta name="theme-color" content="#[0-9a-f]{6}">/);
  assert.match(page, /<meta name="viewport" content="width=device-width, initial-scale=1">/);
  assert.match(page, /<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,/);
  assert.match(page, /:focus-visible \{ outline: 2px solid/, 'a focus ring');
});

test('links are tan in every state, never the browser blue or purple, and nothing else keeps a UA look', { skip }, () => {
  // The page's own style block (the fonts block is only @font-face).
  const css = [...page.matchAll(/<style>([\s\S]*?)<\/style>/g)].map((m) => m[1] ?? '').join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '');
  const tokens = new Map<string, string>();
  for (const m of css.matchAll(/(--[\w-]+):\s*(#[0-9a-f]{6})\s*;/gi)) tokens.set(m[1] ?? '', (m[2] ?? '').toLowerCase());
  const resolve = (v: string): string => v.trim().replace(/^var\((--[\w-]+)\)$/, (_, n: string) => tokens.get(n) ?? `unresolved ${n}`);
  const tan = new Set(['--mw-text', '--mw-text-over', '--mw-text-pressed'].map((n) => tokens.get(n)));
  assert.equal(tan.size, 3, 'the three tan text tokens are defined');
  // No colour anywhere in the page's CSS is a blue: blue never outweighs red.
  for (const m of css.matchAll(/#([0-9a-f]{6})\b/gi)) {
    const h = m[1] ?? '';
    const [r, , b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    assert.ok((b ?? 0) <= (r ?? 0), `a blue colour in the page CSS: #${h}`);
  }
  assert.doesNotMatch(css, /--mw-link\b/, 'the game-dialogue link blue is not used on this page');
  // Every rule for a link or the link-styled Stay button sets a tan colour, and together they
  // cover normal, visited, hover, focus and pressed.
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: (m[1] ?? '').trim(), body: m[2] ?? '' }));
  const linkRules = rules.filter((r) => /(^|[\s,(])a(?=[:.\s,{[]|$)|\.stay\b/.test(r.sel) && /(^|;|\s)color:/.test(r.body));
  const states = linkRules.map((r) => r.sel).join(' ');
  for (const st of [':link', ':visited', ':hover', ':focus-visible', ':active']) assert.ok(states.includes(st), `a link rule for ${st}`);
  assert.match(states, /\.stay:hover/);
  for (const r of linkRules) {
    const c = /(?:^|;|\s)color:\s*([^;]+);?/.exec(r.body)?.[1] ?? '';
    assert.ok(tan.has(resolve(c)), `${r.sel} is coloured ${c}, not a tan token`);
  }
  // The visited and plain link rules sit at element weight (:where), so the .btn colours win.
  assert.match(css, /a:where\(:link, :visited\)\s*\{[^}]*color: var\(--mw-text\)/);
  // A visible focus ring in the bright tan.
  assert.match(css, /:focus-visible \{ outline: 2px solid var\(--mw-text-over\); outline-offset: 3px; \}/);
  // UA defaults that would leak: the h2 title strip's bold, the button's look and letter-spacing.
  assert.match(css, /\.win-title \{[^}]*font-weight: normal/);
  const stay = rules.find((r) => r.sel === '.stay')?.body ?? '';
  for (const d of ['appearance: none', 'font: inherit', 'letter-spacing: inherit', 'background: none', 'border: 0']) {
    assert.ok(stay.includes(d), `.stay sets ${d}`);
  }
});

test('the page makes no network request: every absolute URL is a link target', { skip }, () => {
  // Nothing loaded by URL: scripts, styles, images, fonts, frames, imports.
  assert.doesNotMatch(page, /<script[^>]*\ssrc=/i);
  assert.doesNotMatch(page, /<(img|iframe|video|audio|source|embed|object)\b/i);
  assert.doesNotMatch(page, /@import/i);
  for (const m of page.matchAll(/url\(\s*["']?([^"')\s]+)/g)) {
    const u = m[1] ?? '';
    assert.ok(u.startsWith('data:') || u.startsWith('#') || u.startsWith('%23'), `css url() loads only data: (${u.slice(0, 40)})`);
  }
  for (const m of page.matchAll(/<link\b[^>]*>/g)) {
    const tag = m[0];
    if (/rel="canonical"/.test(tag)) continue;
    assert.match(tag, /href="data:/, `a <link> loads nothing: ${tag.slice(0, 60)}`);
  }
  // fetch, XHR, beacons, sockets, workers: none.
  assert.doesNotMatch(page, /\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|Worker|importScripts)\b/);
  // Every absolute URL is one of the targets (or the SVG namespace, an identifier, not a request).
  const allowed = [/^https:\/\/play\.opentes3\.com\/?/, /^https:\/\/opentes3\.com\/$/, /^https:\/\/virtastic\.app$/];
  const urls = [...page.matchAll(/https?:\/\/[^\s"'<>)`]+/g)].map((m) => m[0])
    .filter((u) => !u.startsWith('http://www.w3.org/2000/svg'));
  assert.ok(urls.length > 0);
  for (const u of urls) assert.ok(allowed.some((re) => re.test(u)), `unexpected absolute URL ${u}`);
  // The SVG namespace appears only inside data: URIs.
  for (const m of page.matchAll(/http:\/\/www\.w3\.org\/2000\/svg/g)) {
    const before = page.slice(Math.max(0, (m.index ?? 0) - 400), m.index);
    assert.match(before, /data:image\/svg\+xml,[^"]*$/);
  }
});

test('the fonts are embedded, and their OFL licence texts ship beside the page', { skip }, () => {
  assert.match(page, /font-family: "Mystic Cards";[^}]*src: url\("data:font\/ttf;base64,[A-Za-z0-9+/=]{1000,}"\)/);
  assert.match(page, /font-family: "Demonic Letters";[^}]*src: url\("data:font\/ttf;base64,[A-Za-z0-9+/=]{1000,}"\)/);
  for (const f of ['MysticCardsFontLicense.txt', 'DemonicLettersFontLicense.txt']) {
    assert.ok(existsSync(join(dir, 'fonts', f)), f);
    assert.match(readFileSync(join(dir, 'fonts', f), 'utf8'), /SIL OPEN FONT LICENSE/i);
  }
  assert.ok(page.length < 200_000, `the page stays small (${page.length} bytes)`);
});

test('Caddyfile.snippet: a 200 page for every path, 410 for v1 endpoints, no 301', { skip }, () => {
  assert.match(snippet, /^\(virtastic_redirect\) \{/m, 'an importable snippet');
  assert.match(snippet, /CONFIRM WITH THE MAINTAINER FIRST/);
  assert.match(snippet, /WHY A 200 AND NOT A 301/);
  const code = snippet.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');
  assert.doesNotMatch(code, /\bredir\b/, 'no edge redirect: the visitor reads the page');
  assert.doesNotMatch(code, /reverse_proxy/, 'nothing is proxied to v1 any more');
  assert.match(code, /handle \{\s*rewrite \* \/index\.html\s*file_server\s*\}/, 'the catch-all serves the page');
  assert.match(code, /X-Robots-Tag "noindex"/);
  assert.match(code, /Cache-Control "no-cache"/);
  const gone = /@gone path ([^\n]+)/.exec(code);
  assert.ok(gone);
  const g = (gone[1] ?? '').split(/\s+/);
  for (const p of ['/w/*', '/ws', '/worlds', '/clientlog', '/mwdata/*']) assert.ok(g.includes(p), `${p} answers 410`);
  // The browser-facing v1 pages are not in it: they get the page and its mapping.
  for (const p of ['/', '/play', '/join', '/auth/*', '/index.html']) assert.ok(!g.includes(p), `${p} gets the page`);
  // The CSP lets the page's own inline CSS, script, data: fonts and icon through and nothing else.
  const csp = /Content-Security-Policy "([^"]+)"/.exec(code)?.[1] ?? '';
  assert.match(csp, /default-src 'none'/);
  assert.match(csp, /font-src data:/);
  assert.match(csp, /img-src data:/);
  assert.doesNotMatch(csp, /https?:/);
});
