// OT3-178: a bound item cannot leave its owner by trade; a notable loot window is party-only and 2 h.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Binding, LOOT_WINDOW_MS } from '../src/core/binding';
import { Trades } from '../src/core/trade';
import type { Player } from '../src/core/players';

test('quest items never trade; notable loot trades within the party for 2 h, then binds', () => {
  let now = 0;
  const b = new Binding(new Set(['puzzle_box']), new Set(['umbra_sword']), () => now);
  assert.equal(b.isBound('Puzzle_Box'), true);
  assert.equal(b.isBound('umbra_sword'), true);
  assert.equal(b.isBound('iron_dagger'), false);
  assert.equal(b.mayTrade('c1', 'c2', 'puzzle_box'), false);
  assert.equal(b.mayTrade('c1', 'c2', 'iron_dagger'), true);
  assert.equal(b.mayTrade('c1', 'c2', 'umbra_sword'), false, 'not looted in a window: bound');
  b.noteLoot('c1', 'Umbra_Sword', ['c2']);
  assert.equal(b.mayTrade('c1', 'c2', 'umbra_sword'), true);
  assert.equal(b.mayTrade('c1', 'c3', 'umbra_sword'), false, 'not in the party at the drop');
  b.handedOver('c1', 'c2', 'umbra_sword');
  assert.equal(b.mayTrade('c2', 'c1', 'umbra_sword'), true, 'the window travels with the item');
  now = LOOT_WINDOW_MS + 1;
  assert.equal(b.mayTrade('c1', 'c2', 'umbra_sword'), false);
  assert.equal(b.mayTrade('c2', 'c1', 'umbra_sword'), false);
});

test('OT3-445: a quest-reward artifact binds at once, looted or given', () => {
  const b = new Binding(new Set(), new Set(['katana_goldbrand_unique', 'sunder']), () => 0, undefined,
    new Set(['katana_goldbrand_unique', 'bm_ring_hircine']));
  assert.equal(b.isBound('BM_Ring_Hircine'), true, 'bound even when it is not in the notable list');
  b.noteLoot('c1', 'katana_goldbrand_unique', ['c2']);
  b.noteLoot('c1', 'sunder', ['c2']);
  assert.equal(b.mayTrade('c1', 'c2', 'katana_goldbrand_unique'), false, 'no loot window for a reward artifact');
  assert.equal(b.mayTrade('c1', 'c2', 'bm_ring_hircine'), false);
  assert.equal(b.mayTrade('c1', 'c2', 'sunder'), true, 'a placed notable keeps its 2 h party window');
});

test('a trade offer with a bound item is refused before anything locks', () => {
  const players = [1, 2].map((i) => ({ id: i, name: `P${i}`, charId: `c${i}`, accountKey: `a${i}`, cellKey: '0,0', inWorld: true } as Player));
  const sent: { event: string; body: Record<string, unknown> }[] = [];
  const trades = new Trades({
    findByName: (n) => players.find((p) => p.name === n),
    inventoryOf: () => [{ id: 'puzzle_box', n: 1 }],
    setInventory: () => {},
    send: (_p, event, body) => sent.push({ event, body }),
    ledger: () => {},
    binding: new Binding(new Set(['puzzle_box']), new Set()),
    now: () => 0,
  });
  trades.handleEvent(players[0]!, 'TradeRequest', new Map([['name', 'P2']]));
  trades.handleEvent(players[1]!, 'TradeAccept', new Map([['name', 'P1']]));
  trades.handleEvent(players[0]!, 'TradeOffer', new Map([['payload', '[{"id":"puzzle_box","n":1}]']]));
  const end = sent.filter((x) => x.event === 'TradeEnd').at(-1)!;
  assert.equal(end.body.why, 'bound:puzzle_box');
  assert.equal(end.body.open, true, 'OT3-941: refused inside a trade that stays open');
});

test('finding 2232: the hide a werewolf wears is neither traded nor sent with a letter', () => {
  const b = new Binding(new Set(), new Set(), () => 0);
  assert.equal(b.mayTrade('c1', 'c2', 'WerewolfRobe'), false);
  assert.equal(b.mayTrade('c1', 'c2', 'common_robe_01'), true, 'any other robe is');
  assert.equal(b.isBound('werewolfrobe'), false, 'and the engine takes it off at dawn as before');
});

test('economy fix 9: an open loot window survives a restart (a new Binding over the same store)', () => {
  const docs = new Map<string, import('../src/core/binding').LootWindows>();
  const store = { get: (c: string) => docs.get(c), set: (c: string, w: import('../src/core/binding').LootWindows) => { docs.set(c, w); } };
  let now = 1000;
  const first = new Binding(new Set(), new Set(['sunder']), () => now, store);
  first.noteLoot('c1', 'Sunder', ['c2']);
  const rebooted = new Binding(new Set(), new Set(['sunder']), () => now, store);
  assert.equal(rebooted.mayTrade('c1', 'c2', 'sunder'), true, 'the window came back from the doc');
  rebooted.handedOver('c1', 'c2', 'sunder');
  assert.equal(new Binding(new Set(), new Set(['sunder']), () => now, store).mayTrade('c2', 'c1', 'sunder'), true);
  now += 3 * 60 * 60 * 1000;
  assert.equal(new Binding(new Set(), new Set(['sunder']), () => now, store).mayTrade('c1', 'c2', 'sunder'), false, 'and still expires');
});
