// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-928: a trade that ends or is refused says why in words. TradeEnd {ok: false, why} carries a
// code (trade.ts fail/cancel and its swap checks, server.ts onDown, connection.ts left/moved) and
// social.lua showed it as it came: "Trade ended: too_far". The codes are read from the server, so
// a new one fails here until social.lua's TRADE_END and en.json have words for it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { STRINGS } from '../src/l10n';

const src = (p: string): string => readFileSync(new URL(`../src/${p}`, import.meta.url), 'utf8');
const luaUrl = new URL('../../openmw/files/data/scripts/mp/social.lua', import.meta.url);
const opts = existsSync(luaUrl) ? {} : { skip: 'openmw/ is not part of the server image' };
const lua = existsSync(luaUrl) ? readFileSync(luaUrl, 'utf8') : '';
const en = STRINGS.en as Record<string, string>;

function serverCodes(): Set<string> {
  const trade = src('core/trade.ts');
  const out = new Set<string>();
  for (const m of trade.matchAll(/this\.(?:fail|cancel|end)\(p, '([a-z_]+)'\)/g)) out.add(m[1]!); // end: finding 103's cellChanged
  for (const m of trade.matchAll(/'TradeEnd', \{ ok: false, why: '([a-z_]+)' \}/g)) out.add(m[1]!);
  for (const f of ['server.ts', 'net/connection.ts']) {
    for (const m of src(f).matchAll(/trades\??\.end\([^,()]+, '([a-z_]+)'\)/g)) out.add(m[1]!);
  }
  return out;
}

test('every reason the server ends or refuses a trade with has words', opts, () => {
  const codes = serverCodes();
  for (const c of ['too_far', 'busy', 'cancelled', 'downed', 'left', 'moved', 'contained']) assert.ok(codes.has(c), `the scan sees ${c}`);
  const m = /local TRADE_END = \{\}\s*for _, code in ipairs\(\{([\s\S]*?)\}\) do/.exec(lua);
  assert.ok(m, 'TRADE_END list found');
  const listed = new Set([...m[1]!.matchAll(/'([a-z_]+)'/g)].map((x) => x[1]!));
  const missing = [...codes].filter((c) => !listed.has(c) || !en[`cl.trade.end.${c}`]);
  assert.deepEqual(missing, [], 'add the code to social.lua TRADE_END and cl.trade.end.<code> to en.json');
});

test('item reasons name the item; an unknown reason is still a sentence', opts, () => {
  const trade = src('core/trade.ts');
  assert.ok(trade.includes('`not_held:${short}`') && trade.includes('`bound:${bound.id}`'), 'the item reasons the server sends');
  srcMatch(en['cl.trade.end.not_held']!, /\{item\}/);
  srcMatch(en['cl.trade.end.bound']!, /\{item\}/);
  assert.ok(en['cl.trade.end.other']);
  assert.equal(en['cl.trade.ended'], undefined, 'the "Trade ended: {why}" line is gone');
  srcMatch(lua, /notice\(data\.ok == true and l10n\.msg\('cl\.trade\.complete'\) or tradeEndText\(data\.why, nameOf\)\)/);
});
