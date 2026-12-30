// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-721: message codes on the wire and the string table (src/l10n). The server sends
// {code, args, text}: the client renders the code in the player's language and falls back to the
// English text, which an older client shows as it always did.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LANGS, STRINGS, coded, format, msg, placeholders, render, type MsgCode } from '../src/l10n';
import { LUA_OUT, PAGE_OUTS, luaTables, pageScript } from '../src/l10n/generate';
import { serverLine, serverWhisper, operatorLine } from '../src/core/chat';
import type { Player } from '../src/core/players';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));

test('msg(): the code, its args and the English text', () => {
  const m = msg('srv.pvp.too_far', { name: 'Ann' });
  assert.deepEqual(m, { code: 'srv.pvp.too_far', args: { name: 'Ann' }, text: 'Ann is too far away to duel.' });
  assert.deepEqual(msg('srv.chat.no_party'), { code: 'srv.chat.no_party', text: 'You are not in a party.' }, 'no args, no args field');
  assert.throws(() => msg('srv.nope' as MsgCode), /unknown message code/);
});

test('nested messages, numbers, and an unknown placeholder', () => {
  const m = msg('srv.state.not_saved', { what: msg('srv.state.kind.skills'), why: msg('srv.state.why.level_jump') });
  assert.equal(m.text, 'The server did not save a change to your skills: the level jumped by more than one at once.');
  assert.equal(format('{a} and {b}', { a: 3 }), '3 and {b}');
  assert.equal(format('{a}', { a: '$& $1' }), '$& $1', 'an argument is copied, not a replacement pattern');
  assert.deepEqual(placeholders('{a} {b} {a}'), ['a', 'b']);
});

test('render(): the language\'s table, else English, else the carried text', () => {
  const fr = STRINGS.fr as Record<string, string>;
  fr['srv.chat.no_party'] = "Vous n'êtes pas dans un groupe.";
  fr['srv.state.kind.skills'] = 'compétences';
  try {
    assert.equal(render(msg('srv.chat.no_party'), 'fr'), "Vous n'êtes pas dans un groupe.");
    assert.equal(render(msg('srv.chat.rate'), 'fr'), 'You are sending messages too quickly.', 'untranslated: English');
    const nested = msg('srv.state.not_saved', { what: msg('srv.state.kind.skills'), why: msg('srv.state.why.level_jump') });
    srcMatch(render(nested, 'fr'), /your compétences:/, 'a nested argument renders in the same language');
  } finally {
    delete fr['srv.chat.no_party'];
    delete fr['srv.state.kind.skills'];
  }
  assert.equal(render({ code: 'srv.gone' as MsgCode, text: 'kept' }, 'en'), 'kept');
});

test('the tables: English holds every code; a translation only codes English has, with its placeholders', () => {
  const en = STRINGS.en;
  const bad = Object.entries(en).filter(([k, v]) => !/^(srv|cl|page)\.[A-Za-z0-9_.]+$/.test(k) || typeof v !== 'string' || v === '');
  assert.deepEqual(bad, []);
  for (const lang of LANGS) {
    if (lang === 'en') continue;
    for (const [k, v] of Object.entries(STRINGS[lang])) {
      assert.ok(Object.prototype.hasOwnProperty.call(en, k), `${lang}: ${k} is not an English code`);
      const extra = placeholders(v).filter((p) => !placeholders(en[k]!).includes(p));
      assert.deepEqual(extra, [], `${lang}: ${k} uses placeholders English does not fill`);
    }
  }
});

test('on the wire: serverLine/serverWhisper carry code and args beside the English text; operatorLine none', () => {
  const sent: { name: string; body: unknown }[] = [];
  const p = { peer: { sendEvent: (name: string, body: unknown) => sent.push({ name, body }) } } as unknown as Player;
  serverWhisper(p, msg('srv.chat.whisper_nobody', { name: 'Zed' }));
  assert.deepEqual(sent[0], { name: 'ChatMessage', body: {
    channel: 'server', text: 'Nobody called Zed is online here.', code: 'srv.chat.whisper_nobody', args: { name: 'Zed' } } });
  assert.deepEqual(serverLine(msg('srv.chat.rate')), { channel: 'server', text: 'You are sending messages too quickly.', code: 'srv.chat.rate' });
  assert.deepEqual(operatorLine('Back at 9.'), { channel: 'server', text: 'Back at 9.' });
  assert.deepEqual(coded('note', msg('srv.helper.revived', { name: 'Ann', gold: 20 })),
    { note: 'You revived Ann: 20 gold.', noteCode: 'srv.helper.revived', noteArgs: { name: 'Ann', gold: 20 } });
});

const luaPath = ROOT + LUA_OUT;
test('the generated copies (client Lua, page) match the tables: run `npx tsx tools/gen-l10n.ts`',
  existsSync(luaPath) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  assert.equal(readFileSync(luaPath, 'utf8') === luaTables(), true, `${LUA_OUT} is stale`);
  for (const p of PAGE_OUTS) {
    if (!existsSync(ROOT + p.split('/')[0]!)) continue; // that whole tree is not here; a file gone from it is a failure
    assert.equal(readFileSync(ROOT + p, 'utf8') === pageScript(), true, `${p} is stale`);
  }
});

const mpDir = ROOT + 'openmw/files/data/scripts/mp/';
test('every cl.* code is used by the client Lua', existsSync(mpDir) ? {} : { skip: 'openmw/ is not part of the server image' }, () => {
  const lua = readdirSync(mpDir).filter((f) => f.endsWith('.lua') && f !== 'strings.lua')
    .map((f) => readFileSync(mpDir + f, 'utf8')).join('\n');
  // A table built by prefix ('cl.fail.' .. code over a list of codes) counts its listed suffixes.
  const prefixes = [...lua.matchAll(/'(cl\.[A-Za-z0-9_.]+\.)' \.\./g)].map((m) => m[1]!);
  const unused = Object.keys(STRINGS.en).filter((k) => k.startsWith('cl.') && !lua.includes(`'${k}'`)
    && !prefixes.some((p) => k.startsWith(p) && lua.includes(`'${k.slice(p.length)}'`)));
  assert.deepEqual(unused, [], 'dead client strings: drop them from src/l10n/en.json');
});

const indexHtml = ROOT + 'play/index.html';
test('every page.* code is used by a page', existsSync(indexHtml) ? {} : { skip: 'play/ is not part of the server image' }, () => {
  const pages = [indexHtml, ROOT + 'play/launcher.html', ROOT + 'server/web/index.html', ROOT + 'server/web/app.js',
    ROOT + 'server/web/play.html', ROOT + 'server/web/play.js'].filter(existsSync).map((f) => readFileSync(f, 'utf8')).join('\n');
  const unused = Object.keys(STRINGS.en).filter((k) => k.startsWith('page.') && !pages.includes(k));
  assert.deepEqual(unused, [], 'dead page strings: drop them from src/l10n/en.json');
});

// OT3-1063 (finding 023): a contained account (under a moderator review; since OT3-1102 no longer a new one) is
// refused a sale to a merchant, a drop, a mail or a trade. Live on release 3c a new player tried to sell
// the same scroll five times at two merchants and was told only "That cannot be moved directly." Every
// refusal of containment says why, as the trade ones already did.
test('finding 023: every containment refusal names its reason', () => {
  const keys = Object.keys(STRINGS.en).filter((k) => k.endsWith('.contained'));
  assert.ok(keys.includes('cl.container.contained') && keys.includes('cl.drop.contained') && keys.includes('cl.mail.fail.contained'));
  for (const k of keys) srcMatch(STRINGS.en[k as MsgCode]!, /\(a moderator review\)/, k);
});
