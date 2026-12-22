// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-927: every refusal social.ts answers with (SocialResult {op, ok: false, detail}) reads as a
// sentence. social.lua turns a detail into a cl.social.fail.* code through SOCIAL_FAIL /
// SOCIAL_FAIL_BY_OP, and anything it does not list fell back to "{op}: {detail}": a tester
// inviting a stranger read "InviteSend: not_friends". The codes are taken from social.ts itself
// (the SocialFailure union and every literal refusal), so a new one fails here until it has words.
// The page's status line shows the sentence social.lua rendered (socialResult.text).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { STRINGS } from '../src/l10n';

const root = new URL('../../', import.meta.url);
const luaUrl = new URL('openmw/files/data/scripts/mp/social.lua', root);
const pageUrl = new URL('play/index.html', root);
const opts = existsSync(luaUrl) && existsSync(pageUrl) ? {} : { skip: 'openmw/ and play/ are not part of the server image' };
const ts = readFileSync(new URL('../src/core/social.ts', import.meta.url), 'utf8');
const lua = existsSync(luaUrl) ? readFileSync(luaUrl, 'utf8') : '';
const html = existsSync(pageUrl) ? readFileSync(pageUrl, 'utf8') : '';
const en = STRINGS.en as Record<string, string>;

function unionCodes(): string[] {
  const m = /type SocialFailure =([\s\S]*?);/.exec(ts);
  assert.ok(m, 'SocialFailure union found');
  return [...m[1]!.matchAll(/\|\s*'([a-z_]+)'/g)].map((x) => x[1]!);
}
function literalRefusals(): { op: string; code: string }[] {
  return [...ts.matchAll(/this\.reply\(player, '([A-Za-z]+)', false, '([a-z_]+)'\)/g)].map((x) => ({ op: x[1]!, code: x[2]! }));
}
// The Lua tables: SOCIAL_FAIL's list of codes, and SOCIAL_FAIL_BY_OP's op -> code -> message code.
function luaGeneric(): Set<string> {
  const m = /local SOCIAL_FAIL = \{\}\s*for _, code in ipairs\(\{([\s\S]*?)\}\) do/.exec(lua);
  assert.ok(m, 'SOCIAL_FAIL list found');
  return new Set([...m[1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]!));
}
function luaByOp(): Map<string, string> {
  const m = /local SOCIAL_FAIL_BY_OP = \{([\s\S]*?)\n\}\n/.exec(lua);
  assert.ok(m, 'SOCIAL_FAIL_BY_OP found');
  const out = new Map<string, string>();
  for (const x of m[1]!.matchAll(/([a-z_]+) = '(cl\.social\.fail\.([A-Za-z]+)\.[a-z_]+)'/g)) out.set(`${x[3]}:${x[1]}`, x[2]!);
  return out;
}

test('every SocialFailure code has a sentence for any op', opts, () => {
  const generic = luaGeneric();
  const missing = unionCodes().filter((c) => !generic.has(c) || !en[`cl.social.fail.${c}`]);
  assert.deepEqual(missing, [], 'add the code to social.lua SOCIAL_FAIL and cl.social.fail.<code> to en.json');
});

test('every literal refusal social.ts sends has a sentence for its op', opts, () => {
  const generic = luaGeneric(), byOp = luaByOp();
  const lits = literalRefusals();
  assert.ok(lits.some((l) => l.op === 'ReportPlayer' && l.code === 'too_soon'), 'the scan sees the literal refusals');
  const missing = lits.filter(({ op, code }) => {
    const own = byOp.get(`${op}:${code}`);
    if (own) return !en[own];
    return !(generic.has(code) && en[`cl.social.fail.${code}`]);
  }).map(({ op, code }) => `${op}: ${code}`);
  assert.deepEqual(missing, []);
});

test('the first refusals a tester meets read as sentences', opts, () => {
  srcMatch(en['cl.social.fail.not_friends']!, /friend request/);
  assert.ok(luaByOp().get('ReportPlayer:too_soon'), 'ReportPlayer too_soon has its own words');
  assert.ok(luaByOp().get('ReportPlayer:no_reason'), 'ReportPlayer no_reason has its own words');
});

test('the page shows the sentence social.lua rendered, not its own table', opts, () => {
  srcMatch(lua, /mp\.set\('socialResult', json\.encode\(\{[^}]*text = \(not SOCIAL_SILENT\[data\.op\]\) and l10n\.render\(status\)/,
    'social.lua mirrors the rendered sentence');
  const m = /\/\*SOCIALTEXT\*\/([\s\S]*?)\/\*END SOCIALTEXT\*\//.exec(html);
  assert.ok(m, 'SOCIALTEXT block present');
  const said = new Function(`${m[1]}; return omwSocialText;`)() as (r: unknown) => string;
  assert.equal(said({ op: 'InviteSend', ok: false, detail: 'not_friends', text: 'You can only invite friends.' }), 'You can only invite friends.');
  assert.equal(said({ op: 'FriendRequest', ok: true, detail: 'sent', text: 'Friend request sent.' }), 'Friend request sent.');
  assert.equal(said({ op: 'SetLfg', ok: true, detail: 'on' }), '', 'a silent success says nothing');
  assert.equal(said({ op: 'X', ok: false, detail: 'nope' }), 'X: nope', 'an engine without the text still says something');
  assert.equal(said(null), '');
  assert.ok(html.includes('var said = omwSocialText(res);'), 'the socialResult watcher uses it');
  assert.ok(!html.includes('function failureText('), 'the page\'s own English table is gone');
});
