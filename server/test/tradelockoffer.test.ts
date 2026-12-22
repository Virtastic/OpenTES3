// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-930: the trade card's Lock offer locks the quantities typed. It sent only TradeConfirm, which
// locks the offer last SET (TradeOffer), so a first trade that typed 5 next to the gold and pressed
// Lock locked nothing. Executes the TRADEOFFER block; the wiring is asserted on the source.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
type Item = { id: string; n: number };
function block(): { typed(rows: unknown): Item[]; same(a: unknown, b: unknown): boolean } {
  const m = /\/\*TRADEOFFER\*\/([\s\S]*?)\/\*END TRADEOFFER\*\//.exec(html);
  assert.ok(m, 'TRADEOFFER block present');
  return new Function(`${m[1]}; return { typed: omwTradeTyped, same: omwTradeSame };`)() as ReturnType<typeof block>;
}

test('the typed offer: whole quantities above zero, in the order of the fields', opts, () => {
  const b = block();
  assert.deepEqual(b.typed([['Gold_001', '5'], ['misc_x', '0'], ['iron_dagger', '1.7'], ['y', ''], ['z', 'abc'], ['w', '-2']]),
    [{ id: 'Gold_001', n: 5 }, { id: 'iron_dagger', n: 1 }]);
  assert.deepEqual(b.typed([]), []);
  assert.deepEqual(b.typed(null), []);
});

test('the same offer: ids without case, order and zero rows ignored; any count or item differing is not', opts, () => {
  const b = block();
  assert.equal(b.same([], []), true);
  assert.equal(b.same([{ id: 'Gold_001', n: 5 }], []), false, 'typed 5 gold, nothing set: Lock must send it');
  assert.equal(b.same([{ id: 'gold_001', n: 5 }, { id: 'a', n: 1 }], [{ id: 'A', n: 1 }, { id: 'Gold_001', n: 5 }]), true);
  assert.equal(b.same([{ id: 'gold_001', n: 4 }], [{ id: 'gold_001', n: 5 }]), false);
  assert.equal(b.same([], [{ id: 'gold_001', n: 5 }]), false, 'cleared the fields: the empty offer is sent');
  assert.equal(b.same([{ id: 'a', n: 1 }], [{ id: 'a', n: 1 }, { id: 'b', n: 0 }]), true);
  assert.equal(b.same(null, undefined), true);
});

test('Lock offer sends the typed offer first when it differs from the one on the table, then locks', opts, () => {
  const at = html.indexOf("var lk = el('button','btn pri',pageT('page.trade.lock'));");
  assert.ok(at > 0);
  const onclick = html.slice(at, html.indexOf("cmd('social:TradeConfirm:'); };", at) + 40);
  const offer = onclick.indexOf("if (!omwTradeSame(typed, lst(tr.mine))) cmd('social:TradeOffer:'+JSON.stringify(typed));");
  assert.ok(offer > 0, 'the typed offer is sent when it differs');
  assert.ok(onclick.indexOf("cmd('social:TradeConfirm:')") > offer, 'and then the lock');
  assert.ok(html.includes("setB.onclick = function(){ cmd('social:TradeOffer:'+JSON.stringify(typedOffer())); };"), 'Set offer reads the same fields');
});

// Finding 1102: the trade card and the letter form stopped at the 60th stack of the pack, without a word.
test('1102: every item of the pack can be offered or sent, not only the first 60', opts, () => {
  assert.ok(html.includes('lst(tr.inv).forEach(function(i){\n          var r = el('), 'the trade card lists the whole pack');
  assert.ok(!/(?:tr\.inv|minv)[^\n]{0,120}\.slice\(0, ?60\)/.test(html), 'no list of the pack is cut');
});
