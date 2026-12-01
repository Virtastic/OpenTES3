// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-721: NO PLAYER-FACING ENGLISH ON THE WIRE WITHOUT A CODE. A sentence the server sends a
// player is a message code plus parameters (src/l10n: msg(), serverLine(), coded()), with the
// English as the fallback text. The types already hold most of it (serverWhisper, refuse's tell,
// every module's tell/chat/give dependency take a Msg); this lint catches what types cannot: an
// object literal that builds a ChatMessage or another event body by hand with a string literal.
// A new exception goes in ALLOWED with the reason; the list only ever shrinks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { STRINGS } from '../src/l10n';

const SRC = fileURLToPath(new URL('../src', import.meta.url));
// Staff and operator surfaces (the dashboard, its help text, the gateway's admin API, mail and
// webhook alerts) are for the operator, in English; admin command replies go to staff too.
const SKIP_DIRS = new Set(['l10n', 'net/admin', 'dev']);
const SKIP_FILES = new Set(['gateway/admin.ts']);

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    const rel = relative(SRC, p).replace(/\\/g, '/');
    if (statSync(p).isDirectory()) { if (!SKIP_DIRS.has(rel)) files(p, out); }
    else if (name.endsWith('.ts') && !SKIP_FILES.has(rel)) out.push(p);
  }
  return out;
}

// A literal string that reads as words (it has a space), not a code like `bound` or `gone`.
const WORDS = String.raw`(?:'[A-Za-z][^'\n]* [^'\n]*'|"[A-Za-z][^"\n]* [^"\n]*"|\`[^\`]* [^\`]*\`)`;
const RULES: { name: string; re: RegExp }[] = [
  // { channel: 'server', text: 'Hello there' } -- any chat body built with a literal text
  { name: 'chat body with a literal text', re: new RegExp(String.raw`\{[^{}]*\bchannel:\s*[^,{}]+,[^{}]*\btext:\s*` + WORDS, 'g') },
  { name: "sendEvent('ChatMessage') with a literal text", re: new RegExp(String.raw`sendEvent\('ChatMessage',\s*\{[^{}]*\btext:\s*` + WORDS, 'g') },
  // an event body carrying an English sentence in a text-like field
  { name: 'event body with an English sentence', re: new RegExp(String.raw`sendEvent\('\w+',\s*\{[^{}]*\b(?:text|note|reason|why|detail|message):\s*` + WORDS, 'g') },
  { name: 'refusal tell as a literal', re: new RegExp(String.raw`\btell:\s*` + WORDS, 'g') },
  { name: 'serverWhisper with a literal', re: new RegExp(String.raw`serverWhisper\([^,()]+,\s*` + WORDS, 'g') },
  { name: 'operatorLine with a literal (operator words only)', re: /operatorLine\(\s*['"`]/g },
];

// Wire values that contain a space but are protocol codes the client matches on (never shown
// as they are): changing them is a protocol change, so they stay, listed.
const ALLOWED: { file: string; has: string; why: string }[] = [
  { file: 'core/m7.ts', has: "reason: 'record quota reached'", why: 'RecordCreateRefused reason code; the client only logs it' },
  { file: 'core/m7.ts', has: "reason: 'record ceiling reached'", why: 'RecordCreateRefused reason code; the client only logs it' },
];

test('OT3-721: no player-facing English literal is sent without a message code', () => {
  const found: string[] = [];
  const allowedHit = new Set<number>();
  for (const f of files(SRC)) {
    const rel = relative(SRC, f).replace(/\\/g, '/');
    const src = readFileSync(f, 'utf8');
    for (const { name, re } of RULES) {
      for (const m of src.matchAll(re)) {
        const at = src.slice(0, m.index).split('\n').length;
        const line = src.split('\n')[at - 1]!;
        const ok = ALLOWED.findIndex((a) => a.file === rel && (m[0].includes(a.has) || line.includes(a.has)));
        if (ok >= 0) { allowedHit.add(ok); continue; }
        found.push(`${rel}:${at}: ${name}: ${m[0].replace(/\s+/g, ' ').slice(0, 140)}`);
      }
    }
  }
  assert.equal(found.length, 0, `use msg()/serverLine()/coded() (src/l10n) for these:\n${found.slice(0, 40).join('\n')}`);
  const stale = ALLOWED.filter((_, i) => !allowedHit.has(i)).map((a) => `${a.file}: ${a.has}`);
  assert.equal(stale.length, 0, `ALLOWED entries that no longer match (drop them):\n${stale.join('\n')}`);
});

test('OT3-721: the lint itself catches what it is for', () => {
  const hits = (s: string): string[] => RULES.filter((r) => { r.re.lastIndex = 0; return r.re.test(s); }).map((r) => r.name);
  assert.ok(hits("p.peer.sendEvent('ChatMessage', { channel: 'server', text: 'You are muted.' });").length > 0);
  assert.ok(hits("api.chat(id, { channel: 'party', text: `${n} is down. Revive them.` });").length > 0);
  assert.ok(hits("p.peer.sendEvent('AdminGive', { recordId, count, note: 'A gift for you.' });").length > 0);
  assert.ok(hits("refuse(p, 'x', 'y', { tell: 'You cannot do that.' });").length > 0);
  assert.ok(hits("serverWhisper(player, 'Pick someone to whisper.');").length > 0);
  assert.ok(hits("broadcastChat(roster, operatorLine('Server going down'));").length > 0);
  // what is fine: a code, a player's own words, a coded message
  assert.equal(hits("p.peer.sendEvent('ChatMessage', { channel: 'say', from: p.name, text: line });").length, 0);
  assert.equal(hits("p.peer.sendEvent('ObjectSpawnRefused', { tempId, ok: false, reason: 'unowned' });").length, 0);
  assert.equal(hits("p.peer.sendEvent('ChatMessage', serverLine(msg('srv.chat.no_party')));").length, 0);
  assert.equal(hits("p.peer.sendEvent('AdminGive', { recordId, count, ...coded('note', note) });").length, 0);
});

test('OT3-721: every srv.* code in the English table is used by the server', () => {
  const all = files(SRC).map((f) => readFileSync(f, 'utf8')).join('\n');
  const unused = Object.keys(STRINGS.en).filter((k) => k.startsWith('srv.') && !all.includes(`'${k}'`));
  assert.deepEqual(unused, [], 'dead server strings: drop them from src/l10n/en.json');
});
