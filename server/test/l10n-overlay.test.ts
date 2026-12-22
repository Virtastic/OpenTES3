// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-944: the multiplayer overlays speak through the string table. OT3-721 coded the server's
// lines, the client Lua's notices, the Controls window and the revive HUD; the page's Social panel
// (trade card, fellowship, mail, settings, status lines), the server prompts (trade ask, follow,
// party finder), the downed panel and revive prompt, "whose story" and its Stories section, the
// confirmations, and the engine party frame (scripts/mp/partyui.lua) were still English literals.
// They are page.* / cl.hud.party.* codes now, rendered by pageT / partyui's translator with the
// English table as the fallback. This lint keeps it that way: a new bare English string in those
// overlays fails here, with a short allowlist for the few technical literals that look like words.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { STRINGS, format } from '../src/l10n';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const INDEX = ROOT + 'play/index.html', PARTYUI = ROOT + 'openmw/files/data/scripts/mp/partyui.lua';
const pageOpts = existsSync(INDEX) ? {} : { skip: 'play/ is not part of the server image' };
const luaOpts = existsSync(PARTYUI) ? {} : { skip: 'openmw/ is not part of the server image' };
const html = existsSync(INDEX) ? readFileSync(INDEX, 'utf8') : '';
const en = STRINGS.en;

// The page's overlay code, by stable anchors (each must exist once; a missing one fails loudly).
const JS_REGIONS: [string, string][] = [
  ['function openSocial(){', '// ================================ FEATURE TOUR'], // Social: every tab, fellowship, inspect, trade card
  ['function askConfirm(', 'function showNotice('],
  ['/*PARTYLIVE*/', 'setInterval(partyLiveTick, 500);'], // what the party live region says (OT3-296)
  ['// ==== OT3-273 PARTY WORLD JS: BEGIN', '// ==== OT3-273 PARTY WORLD JS: END'],
  ['// ==== OT3-294 DOWNED JS: BEGIN', '// ==== OT3-294 DOWNED JS: END'],
  ['function tcSettingsRow(', '// ==== OT3-296 TOUCH JS: END'],
  ['// OT3-278: A SERVER PROMPT NEVER TAKES THE SCREEN', 'if (cs > seenChatSeq)'], // trade ask / follow / finder toasts
];
const MARKUP_REGIONS: [string, string][] = [
  ['<div class="omw-sr" id="omw-party-live"', '<!-- ==== OT3-273 PARTY WORLD MARKUP: BEGIN'],
  ['<!-- ==== OT3-273 PARTY WORLD MARKUP: BEGIN', '<!-- ==== OT3-273 PARTY WORLD MARKUP: END'],
  ['<!-- ==== OT3-294 DOWNED MARKUP: BEGIN', '<!-- ==== OT3-294 DOWNED MARKUP: END'],
  ['<div id="omw-social"', '<div id="omw-tour"'], // Social's header and the confirmation dialog
];
// Literals that read like words but are not shown: HTTP, key and tag names, a media query, a
// class list, and a mail op name compared against the server's.
const PAGE_ALLOW = new Set(['Bearer ', 'POST', 'Enter', 'Escape', 'KeyG', 'INPUT', 'TEXTAREA', 'Send', 'btn pri',
  '(prefers-reduced-motion: reduce)']);

function region(src: string, [from, to]: [string, string]): string {
  const a = src.indexOf(from);
  assert.ok(a >= 0 && src.indexOf(from, a + 1) < 0, `exactly one ${JSON.stringify(from)}`);
  const b = src.indexOf(to, a);
  assert.ok(b > a, `${JSON.stringify(to)} after ${JSON.stringify(from)}`);
  return src.slice(a, b);
}

/** The string literals of a JS (or Lua, with luaComments) source, comments skipped. */
function literals(src: string, lua = false): string[] {
  const out: string[] = [];
  for (let i = 0; i < src.length;) {
    const c = src[i]!, d = src[i + 1];
    if (!lua && c === '/' && d === '/') { const j = src.indexOf('\n', i); i = j < 0 ? src.length : j; continue; }
    if (!lua && c === '/' && d === '*') { i = src.indexOf('*/', i + 2) + 2; continue; }
    if (lua && c === '-' && d === '-') { const j = src.indexOf('\n', i); i = j < 0 ? src.length : j; continue; }
    if (c === "'" || c === '"' || (!lua && c === '`')) {
      let j = i + 1, s = '';
      while (j < src.length && src[j] !== c) { if (src[j] === '\\') { s += src[j + 1]; j += 2; } else s += src[j++]; }
      out.push(s); i = j + 1; continue;
    }
    i++;
  }
  return out;
}

const isCode = (s: string) => /^(page|cl)\.[A-Za-z0-9_.]+$/.test(s);
const isCss = (s: string) => /^\s*[a-z-]+\s*:[^;]*(;\s*[a-z-]+\s*:[^;]*)*;?\s*$/.test(s) && s.includes(';');
// What is left once markup is taken out: tag openers, attributes (also a half-written one).
const prose = (s: string) => s.replace(/<\/?[a-zA-Z][\w-]*/g, ' ').replace(/[\w-]+="[^"]*"?/g, ' ').replace(/&#?\w+;/g, ' ');

/** Player-facing English among a region's literals: prose with two words, a capitalised word, or a
 *  sentence; plus a lowercase word in a label position (an action row, a button). */
function bareEnglish(code: string): string[] {
  const bad = new Set<string>();
  for (const s of literals(code)) {
    if (isCode(s) || PAGE_ALLOW.has(s) || isCss(s)) continue;
    const t = prose(s);
    if (!/[A-Za-z]{2,}/.test(t)) continue;
    if (/[A-Za-z]{2,}\s+[^\s]*[A-Za-z]/.test(t.trim()) || /^\s*[A-Z][a-z]/.test(t) || /[A-Za-z][.?!\u2026]\s*$/.test(t)) bad.add(s);
  }
  // Labels: ['trade', function...] in an action row, el('button', cls, 'close'), pwBtn('...').
  for (const m of code.matchAll(/\[\s*'([^'\\]*[a-z]{2,}[^'\\]*)'\s*,\s*function/g)) bad.add(m[1]!);
  for (const m of code.matchAll(/el\(\s*'button'\s*,\s*[^,()]+,\s*'([^'\\]*[a-z]{2,}[^'\\]*)'\s*\)/g)) bad.add(m[1]!);
  for (const m of code.matchAll(/pwBtn\(\s*'([^'\\]*)'/g)) bad.add(m[1]!);
  return [...bad];
}

/** Text or a labelling attribute in overlay markup that is not marked for translation. */
function bareMarkup(mk: string): string[] {
  const bad: string[] = [];
  // An element marked data-l10n / data-l10n-html: its text is the code's.
  const rest = mk.replace(/<(\w+)\b[^>]*\bdata-l10n(?:-html)?="[^"]*"[^>]*>[\s\S]*?<\/\1>/g, ' ');
  const text = rest.replace(/<!--[\s\S]*?-->/g, ' ').replace(/<[^>]*>/g, ' ').replace(/&#?\w+;/g, ' ');
  for (const w of text.split(/\s{2,}|\n/)) if (/[A-Za-z]{2,}/.test(w)) bad.push(w.trim());
  for (const tag of mk.matchAll(/<\w+\b[^>]*>/g)) {
    for (const [attr, mark] of [['aria-label', 'data-l10n-aria'], ['title', 'data-l10n-title'], ['placeholder', 'data-l10n-placeholder']]) {
      const v = new RegExp(`\\s${attr}="([^"]*)"`).exec(tag[0]);
      if (v && /[A-Za-z]{2,}/.test(v[1]!) && !tag[0].includes(`${mark}=`)) bad.push(`${attr}="${v[1]}"`);
    }
  }
  return bad;
}

test('the lint finds bare English (negative control)', () => {
  assert.deepEqual(bareEnglish(`setStatus('Asked '+p.name+' to trade.'); var b = el('button','btn','close');
    acts.push(['kick', function(){}]); x.textContent = 'Online'; pwBtn('Back to my story', f);`).sort(),
  [' to trade.', 'Asked ', 'Back to my story', 'Online', 'close', 'kick'].sort());
  assert.deepEqual(bareEnglish(`setStatus(pageT('page.trade.lock')); el('div','setrow'); cmd('social:TradeOffer:'+x);
    r.style.cssText = 'display:flex;gap:6px;margin:2px 0'; '<span class="pw-anc" title="' + y; // Not this comment.
    acts.push([pageT('page.social.kick'), function(){}]);`), [], 'codes, classes, commands, CSS, markup and comments pass');
  assert.deepEqual(bareMarkup('<h2 id="t">You are down</h2><button aria-label="Dismiss">&times;</button><div class="x"></div>'),
    ['You are down', 'aria-label="Dismiss"']);
  assert.deepEqual(bareMarkup('<h2 id="t" data-l10n="page.dn.title">You are down</h2><span data-l10n-html="page.dn.help">Help! <kbd>H</kbd></span>'
    + '<button aria-label="Dismiss" data-l10n-aria="page.ov.dismiss">&times;</button>'), []);
});

test('no bare English in the page\'s multiplayer overlay code', pageOpts, () => {
  const found = JS_REGIONS.flatMap((r) => bareEnglish(region(html, r)).map((s) => `${r[0]} … ${JSON.stringify(s)}`));
  assert.deepEqual(found, [], 'a player-facing literal in an overlay: give it a page.* code in src/l10n/en.json and render it with pageT(code, args)');
});

test('no unmarked English in the overlays\' static markup', pageOpts, () => {
  const found = MARKUP_REGIONS.flatMap((r) => bareMarkup(region(html, r)));
  assert.deepEqual(found, [], 'mark it data-l10n / data-l10n-html / data-l10n-aria / data-l10n-title with a page.* code');
});

test('every page.* code the overlays use exists, and the markup is rendered from the table', pageOpts, () => {
  const all = [...JS_REGIONS, ...MARKUP_REGIONS].map((r) => region(html, r)).join('\n');
  const used = new Set([...all.matchAll(/'(page\.[A-Za-z0-9_.]+)'|"(page\.[A-Za-z0-9_.]+)"/g)].map((m) => m[1] ?? m[2]!));
  assert.ok(used.size > 200, `the overlays use the table (${used.size} codes)`);
  assert.deepEqual([...used].filter((c) => !(c in en)), [], 'codes missing from src/l10n/en.json');
  // The markup keeps its English as written (shown before the script runs); it must be the table's.
  for (const m of all.matchAll(/data-l10n(-html)?="(page\.[\w.]+)"[^>]*>([\s\S]*?)<\/(?:h2|span|button|div)>/g)) {
    assert.equal(m[3], m[1] ? en[m[2]!] : en[m[2]!]!.replace(/&/g, '&amp;'), `${m[2]}: the markup's English is the table's`);
  }
  const fn = /\/\*OVERLAYL10N\*\/([\s\S]*?)\/\*END OVERLAYL10N\*\//.exec(html);
  assert.ok(fn, 'the markup translator is present');
  assert.ok(html.includes('try { omwOverlayL10n(document, pageT); } catch (e){}'), 'and it runs on the page');
  // Run it on a fake document: each attribute goes to its sink.
  const el = (attrs: Record<string, string>) => ({ attrs, textContent: '', innerHTML: '', title: '', aria: '',
    getAttribute(k: string) { return this.attrs[k] ?? null; }, setAttribute(k: string, v: string) { if (k === 'aria-label') this.aria = v; } });
  const els = [el({ 'data-l10n': 'page.dn.title' }), el({ 'data-l10n-html': 'page.dn.help' }),
    el({ 'data-l10n-aria': 'page.ov.dismiss', 'data-l10n-title': 'page.social.close_aria' })];
  const run = new Function(`${fn[1]}; return omwOverlayL10n;`)() as (r: unknown, t: (c: string) => string) => void;
  run({ querySelectorAll: () => els }, (c) => `<${c}>`);
  assert.equal(els[0]!.textContent, '<page.dn.title>');
  assert.equal(els[1]!.innerHTML, '<page.dn.help>');
  assert.equal(els[2]!.aria, '<page.ov.dismiss>');
  assert.equal(els[2]!.title, '<page.social.close_aria>');
});

test('the English is what the overlays said before (OT3-944 moved it, word for word)', () => {
  const t = (c: string, a?: Record<string, string | number>) => { assert.ok(c in en, c); return format(en[c]!, a); };
  assert.equal(t('page.prompt.trade', { name: 'Ann' }), 'Ann wants to trade. Y: accept · N: decline');
  assert.equal(t('page.trade.set'), 'Set offer');
  assert.equal(t('page.trade.lock'), 'Lock offer');
  assert.equal(t('page.trade.accept'), 'Accept trade');
  assert.equal(t('page.trade.wait_lock', { name: 'Ann' }), 'Waiting for Ann to lock their offer…');
  assert.equal(t('page.trade.accept_body', { give: '2 × Dagger', get: 'nothing' }), 'You give 2 × Dagger.<br>You get nothing.');
  assert.equal(t('page.social.asked_trade', { name: 'Ann' }), 'Asked Ann to trade (same cell only).');
  assert.equal(t('page.social.inviting_party', { name: 'Ann' }), 'Inviting Ann to your party…');
  assert.equal(t('page.dn.down_say'), 'You are down. Wait for someone to revive you, hold G to give up, or press H to call for help.');
  assert.equal(t('page.rv.label_hold', { name: 'Ann' }), 'Hold to revive Ann');
  assert.equal(t('page.pw.stories'), 'Stories');
  assert.equal(t('page.pw.play_in_q', { name: 'Ann' }), "Play in Ann's story?");
  assert.equal(t('page.fs.head', { name: 'Kin', n: 3, max: 30, online: 1 }), 'Fellowship · Kin <span class="n">3/30 · 1 online</span>');
  assert.equal(t('page.social.report_q', { name: 'Ann' }), 'Report Ann?');
  assert.equal(t('cl.hud.party.in_named', { name: 'Bob' }), "In Bob's story");
  assert.equal(t('cl.hud.party.down_held', { s: 17 }), 'DOWN 17 s, being revived');
});

// The engine party frame: the words in M.headline and M.rows are codes (the same rule as the
// page's, stricter: every word-like literal there is either a code or a type/mode name).
const LUA_ALLOW = new Set(['table', 'string', 'number', 'party']);
test('partyui.lua: the frame\'s words are cl.hud.party.* codes through a translator', luaOpts, () => {
  const lua = readFileSync(PARTYUI, 'utf8');
  const body = (name: string) => {
    const a = lua.indexOf(`function M.${name}(`);
    assert.ok(a >= 0, `M.${name}`);
    return lua.slice(a, lua.indexOf('\nend\n', a));
  };
  const bad = ['headline', 'rows'].flatMap((n) => literals(body(n), true)
    .filter((s) => /[A-Za-z]{2,}/.test(s) && !isCode(s) && !LUA_ALLOW.has(s)).map((s) => `M.${n}: ${JSON.stringify(s)}`));
  assert.deepEqual(bad, [], 'a frame word in partyui.lua: give it a cl.hud.party.* code');
  srcMatch(body('headline'), /^function M\.headline\(w, T\)\n {4}T = T or defaultT/);
  srcMatch(body('rows'), /^function M\.rows\(members, downed, w, myCell, now, T\)/);
  srcMatch(lua, /local T = env\.text or defaultT\n/, 'the controller uses the injected translator');
  const player = readFileSync(ROOT + 'openmw/files/data/scripts/mp/player.lua', 'utf8');
  const hud = /partyUi = partyui\.newHud\(\{[\s\S]*?\n {4}\}, /.exec(player)?.[0] ?? '';
  srcMatch(hud, /text = function\(code, args\) return l10n\.text\(code, args\) end/, 'player.lua passes l10n.text, as it does to reviveui');
});
