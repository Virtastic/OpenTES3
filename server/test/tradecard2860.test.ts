// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2860: the trade card named the other side's things by record id and said nothing of their wear,
// charge or soul. The card is told the stacks that would go, and accepting is of what it shows.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { Trades, shownLines, type Item, type States } from '../src/core/trade';
import type { ItemMax } from '../src/core/containerstates';
import type { Player } from '../src/core/players';

const MAX: Record<string, ItemMax> = { iron_dagger: { h: 400 }, ring: { ch: 100 } };
type Body = { mine: unknown[]; theirs: unknown[]; myStage: number; theirStage: number };

function table(offer: Item[], pack: Item[], states: States) {
  const players = ['A', 'B'].map((n, i) => ({ id: i + 1, name: n, charId: n, accountKey: n, cellKey: '0,0', inWorld: true } as Player));
  const [a, b] = players as [Player, Player];
  const invs: Record<string, Item[]> = { A: pack, B: [] }, st: Record<string, States> = { A: states, B: {} };
  const sent: { to: number; event: string; body: Record<string, unknown> }[] = [];
  const trades = new Trades({
    findByName: (name) => players.find((p) => p.name === name), now: () => 0, ledger: () => {},
    inventoryOf: (c) => invs[c]!, setInventory: (c, inv) => { invs[c] = inv; },
    statesOf: (c) => st[c], setStates: (c, s) => { st[c] = s; }, itemMax: (id) => MAX[id],
    send: (p, event, body) => sent.push({ to: p.id, event, body: structuredClone(body) }),
  });
  const ev = (p: Player, name: string, body: Record<string, unknown> = {}) => trades.handleEvent(p, name, new Map(Object.entries(body)) as never);
  const told = (p: Player) => sent.filter((s) => s.to === p.id && s.event === 'TradeState').at(-1)!.body as unknown as Body;
  const ended = () => sent.filter((s) => s.event === 'TradeEnd').map((s) => s.body.ok);
  ev(a, 'TradeRequest', { name: 'B' }); ev(b, 'TradeAccept', { name: 'A' });
  ev(a, 'TradeOffer', { payload: JSON.stringify(offer) });
  return { a, b, ev, told, ended, invs, st };
}
const worn = (list: Record<string, unknown>[]) => ({ worn: new Map(list.map((o, i) => [i + 1, new Map(Object.entries(o))])) });

test('both cards are told the wear, the charge and the soul of the stacks that would go', () => {
  const w = table([{ id: 'iron_dagger', n: 1 }, { id: 'ring', n: 1 }, { id: 'gem', n: 2 }, { id: 'arrow', n: 5 }],
    [{ id: 'Iron_Dagger', n: 1 }, { id: 'ring', n: 1 }, { id: 'gem', n: 3 }, { id: 'arrow', n: 9 }],
    { Iron_Dagger: [{ n: 1, condition: 12 }], ring: [{ n: 1, charge: 7 }], gem: [{ n: 1, soul: 'golden saint' }] });
  const lines = [{ id: 'iron_dagger', n: 1, st: [{ n: 1, condition: 12 }] }, { id: 'ring', n: 1, st: [{ n: 1, charge: 7 }], ch: 100 },
    { id: 'gem', n: 2, st: [{ n: 1, soul: 'golden saint' }, { n: 1 }] }, { id: 'arrow', n: 5 }];
  assert.deepEqual(w.told(w.b).theirs, lines, 'the one who gets them');
  assert.deepEqual(w.told(w.a).mine, lines, 'the one who gives them reads the same');
});

test('alike stacks are one, and an item as new carries no figures', () => {
  assert.deepEqual(shownLines([{ id: 'iron_dagger', n: 3 }], { iron_dagger: [{ n: 1, condition: 5 }, { condition: 5 }, { n: 1, own: true, condition: 9 }] }),
    [{ id: 'iron_dagger', n: 3, st: [{ n: 2, condition: 5 }, { n: 1, condition: 9 }] }]);
  assert.deepEqual(shownLines([{ id: 'ring', n: 1 }], { ring: [{ n: 1 }] }), [{ id: 'ring', n: 1 }]);
  assert.deepEqual(shownLines([{ id: 'ring', n: 1 }], undefined), [{ id: 'ring', n: 1 }]);
});

test('the copy in hand goes last: the lock shows the spare one', () => {
  const w = table([{ id: 'iron_dagger', n: 1 }], [{ id: 'iron_dagger', n: 2 }], { iron_dagger: [{ n: 1, condition: 5 }, { n: 1, condition: 300 }] });
  w.ev(w.a, 'TradeConfirm', worn([{ id: 'iron_dagger', n: 1, condition: 5 }]));
  assert.deepEqual(w.told(w.b).theirs, [{ id: 'iron_dagger', n: 1, st: [{ n: 1, condition: 300 }] }]);
  // The good one put on after the lock: what would go is the broken one. Nobody's accept counts for that.
  w.ev(w.b, 'TradeConfirm');
  w.ev(w.a, 'TradeConfirm', worn([{ id: 'iron_dagger', n: 1, condition: 300 }]));
  assert.deepEqual([w.told(w.b).theirs, w.told(w.b).myStage, w.told(w.b).theirStage], [[{ id: 'iron_dagger', n: 1, st: [{ n: 1, condition: 5 }] }], 0, 0]);
  assert.deepEqual(w.ended(), [], 'and the trade is still open');
});

test('a gem emptied after both accepted-to-be locks is another deal; the new figures can be agreed to', () => {
  const w = table([{ id: 'gem', n: 1 }], [{ id: 'gem', n: 2 }], { gem: [{ n: 1, soul: 'golden saint' }, { n: 1 }] });
  w.ev(w.a, 'TradeConfirm'); w.ev(w.b, 'TradeConfirm'); w.ev(w.a, 'TradeConfirm');
  w.invs.A = [{ id: 'gem', n: 1 }]; w.st.A = { gem: [{ n: 1 }] };
  w.ev(w.b, 'TradeConfirm');
  assert.deepEqual([w.ended(), w.told(w.b).theirs, w.told(w.b).theirStage], [[], [{ id: 'gem', n: 1 }], 0]);
  for (const p of [w.a, w.b, w.a, w.b]) w.ev(p, 'TradeConfirm');
  assert.deepEqual([w.ended(), w.invs.B], [[true, true], [{ id: 'gem', n: 1 }]]);
});

test('a ring filling up, or a scratch on a blade, does not stop the deal; what is gone is refused in its own words', () => {
  const w = table([{ id: 'ring', n: 1 }, { id: 'iron_dagger', n: 1 }], [{ id: 'ring', n: 1 }, { id: 'iron_dagger', n: 1 }], { ring: [{ n: 1, charge: 7 }] });
  w.ev(w.a, 'TradeConfirm'); w.ev(w.b, 'TradeConfirm'); w.ev(w.a, 'TradeConfirm');
  w.st.A = { ring: [{ n: 1, charge: 40 }], iron_dagger: [{ n: 1, condition: 395 }] };
  w.ev(w.b, 'TradeConfirm');
  assert.deepEqual(w.ended(), [true, true]);
  const g = table([{ id: 'gem', n: 1 }], [{ id: 'gem', n: 1 }], { gem: [{ n: 1, soul: 'scamp' }] });
  g.ev(g.a, 'TradeConfirm'); g.ev(g.b, 'TradeConfirm'); g.ev(g.a, 'TradeConfirm');
  g.invs.A = []; g.st.A = {};
  g.ev(g.b, 'TradeConfirm');
  assert.deepEqual(g.ended(), [false, false]);
});

// ---------------------------------------------------------------- the page

const indexUrl = new URL('../../play/index.html', import.meta.url);
const opts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';

test('the page writes a line by the words it came with, and by its own pack only without them', opts, () => {
  const m = /\/\*TRADEOFFER\*\/([\s\S]*?)\/\*END TRADEOFFER\*\//.exec(html);
  assert.ok(m);
  const { name, info } = new Function(`${m[1]}; return { name: omwItemName, info: omwItemInfo };`)() as {
    name(i: unknown, known?: Record<string, string>): string; info(i: unknown): string[] };
  assert.equal(name({ id: 'iron_dagger', n: 1, name: 'Iron Dagger' }, {}), 'Iron Dagger');
  assert.equal(name({ id: 'iron_dagger', n: 2, name: 'Iron Dagger' }, { iron_dagger: 'Mine' }), '2 × Iron Dagger');
  assert.equal(name({ id: 'Iron_Dagger', n: 1 }, { iron_dagger: 'Iron Dagger' }), 'Iron Dagger');
  assert.equal(name({ id: 'mp_weapon_3', n: 1, name: 'mp_weapon_3' }, {}), 'mp_weapon_3');
  assert.deepEqual(info({ info: ['Condition: 12/400', ''] }), ['Condition: 12/400']);
  assert.deepEqual([info({ info: {} }), info({}), info(undefined)], [[], [], []], 'an empty Lua list is an object');
});

test('both columns, the question before accepting and the letters show those words', opts, () => {
  const card = html.slice(html.indexOf("if (tr && tr.phase === 'open'){"), html.indexOf("pageT('page.trade.cancel')"));
  assert.ok(card.includes('words(theirCol, i)') && card.includes('words(mineCol, g)'));
  assert.ok(card.includes('lst(tr.mine).map(full)') && card.includes('lst(tr.theirs).map(full)'), 'the question names wear and charge too');
  assert.ok(html.slice(html.indexOf("pageT('page.mail.carries'")).slice(0, 500).includes('omwItemInfo(i)'));
});
