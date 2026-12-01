// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-952: AFTER A TRADE NOBODY STAYS BUSY. The page opened the Social panel when a trade opened
// (the card lives there) and never closed it when the trade ended: the engine stayed in
// Interface, the client kept renewing UiBusy, and every later ask to that player was refused
// 'busy' (s463, s461 on c2ab0bde). Here: the page's trade-card step (TRADECARD block, executed),
// the server's trade.refused line naming the refusing branch, and a refusal to a player who has a
// trade open keeping their card (open: true).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { Trades, ASK_COOLDOWN_MS, type Item } from '../src/core/trade';
import { BusyFlags } from '../src/core/busy';
import { onLog, type LogEntry } from '../src/log';
import type { Player } from '../src/core/players';

// ---------------------------------------------------------------- the page
const indexUrl = new URL('../../play/index.html', import.meta.url);
const pageOpts = existsSync(indexUrl) ? {} : { skip: 'play/ is not part of the server image' };
const html = existsSync(indexUrl) ? readFileSync(indexUrl, 'utf8') : '';
type Step = { act: 'prompt' | 'open' | 'close' | null; byTrade: boolean };
function cardStep(): (tro: unknown, socialOpen: boolean, byTrade: boolean) => Step {
  const m = /\/\*TRADECARD\*\/([\s\S]*?)\/\*END TRADECARD\*\//.exec(html);
  assert.ok(m, 'TRADECARD block present');
  return new Function(`${m[1]}; return omwTradeCardStep;`)() as ReturnType<typeof cardStep>;
}

/** Drives the step like the page's poll: a panel flag, the trade's own flag. */
function page(step: ReturnType<typeof cardStep>, socialOpen = false) {
  const st = { socialOpen, byTrade: false, opened: 0, closed: 0, prompts: 0 };
  const see = (tro: unknown) => {
    const r = step(tro, st.socialOpen, st.byTrade);
    st.byTrade = r.byTrade;
    if (r.act === 'prompt') st.prompts++;
    else if (r.act === 'open') { st.socialOpen = true; st.opened++; }
    else if (r.act === 'close') { st.socialOpen = false; st.closed++; }
  };
  return { st, see };
}

test('the panel a trade opened closes when the trade ends (ok or not)', pageOpts, () => {
  const step = cardStep();
  for (const end of [{ phase: 'end', ok: true }, { phase: 'end', ok: false, why: 'cancelled' }]) {
    const p = page(step);
    p.see({ phase: 'ask', from: 'Bob' });
    assert.equal(p.st.prompts, 1, 'an ask is a toast');
    assert.equal(p.st.socialOpen, false, 'an ask takes no screen');
    p.see({ phase: 'open', with: 'Bob' });
    p.see({ phase: 'open', with: 'Bob', myStage: 1 });
    assert.equal(p.st.opened, 1, 'the trade opening brings the card up once');
    p.see(end);
    assert.equal(p.st.socialOpen, false, `the trade's end (${JSON.stringify(end)}) takes the panel it opened down`);
    assert.equal(p.st.closed, 1);
  }
});

test('a panel the player had open stays; an end with no card of ours changes nothing', pageOpts, () => {
  const step = cardStep();
  const mine = page(step, true);
  mine.see({ phase: 'open', with: 'Bob' });
  mine.see({ phase: 'end', ok: true });
  assert.equal(mine.st.socialOpen, true, 'Social opened by the player before the trade is theirs');
  assert.equal(mine.st.closed, 0);
  const asker = page(step);
  asker.see({ phase: 'end', ok: false, why: 'busy' }); // a refused ask
  assert.equal(asker.st.closed, 0);
  // the panel closed by hand mid-trade is not closed again; the next trade's card opens again
  const p = page(step);
  p.see({ phase: 'open', with: 'Bob' });
  p.st.socialOpen = false; // Escape
  p.see({ phase: 'end', ok: true });
  assert.equal(p.st.closed, 0);
  p.see({ phase: 'open', with: 'Cat' });
  assert.equal(p.st.opened, 2);
  p.see({ phase: 'end', ok: true });
  assert.equal(p.st.socialOpen, false);
});

test('the page poll applies the step: prompt, open and close', pageOpts, () => {
  const at = html.indexOf('var tstep = omwTradeCardStep(tro, socialOpen, tradeOpenedSocial); tradeOpenedSocial = tstep.byTrade;');
  assert.ok(at > 0, 'the poll runs the step on each new trade mirror');
  const tail = html.slice(at, at + 600);
  assert.ok(tail.includes("if (tstep.act === 'prompt') omwPromptShow("), 'the ask toast');
  assert.ok(tail.includes("else if (tstep.act === 'open'){ sTab = 'friends'; openSocial(); }"), 'the card opens Social');
  assert.ok(tail.includes("else if (tstep.act === 'close') closeSocial(); }"), "the trade's end closes it");
});

// ---------------------------------------------------------------- the server
function world(n: number) {
  let now = 1_000_000;
  const players: Player[] = [];
  const docs = new Map<string, Item[]>();
  for (let i = 1; i <= n; i++) {
    players.push({ id: i, name: `P${i}`, charId: `c${i}`, accountKey: `a${i}`, cellKey: '0,0', inWorld: true } as Player);
    docs.set(`c${i}`, [{ id: 'gold_001', n: 500 }]);
  }
  const busy = new BusyFlags({ now: () => now, notify: () => {} });
  const combat = new Set<number>();
  const sent: { to: number; event: string; body: Record<string, unknown> }[] = [];
  const trades = new Trades({
    findByName: (name) => players.find((p) => p.name === name && p.inWorld),
    inventoryOf: (c) => docs.get(c) ?? [],
    setInventory: (c, inv) => docs.set(c, inv),
    send: (p, event, body) => sent.push({ to: p.id, event, body: body as Record<string, unknown> }),
    ledger: () => {},
    now: () => now,
    inCombat: (id) => combat.has(id),
    busy: (id) => busy.isBusy(id),
    busyWhy: (id) => busy.why(id),
  });
  const ev = (p: Player, name: string, body: Record<string, string> = {}) => trades.handleEvent(p, name, new Map(Object.entries(body)));
  return { players, busy, combat, sent, trades, ev, advance: (ms: number) => { now += ms; } };
}
function refusals(fn: () => void): Record<string, unknown>[] {
  const got: LogEntry[] = [];
  const off = onLog((e) => { if (e.event === 'trade.refused') got.push(e); });
  try { fn(); } finally { off(); }
  return got as unknown as Record<string, unknown>[];
}
const ui = (b: boolean) => new Map<string, unknown>([['busy', b]]) as never;

test('BusyFlags.why: window, hidden, arriving; empty when not busy', () => {
  const w = world(1);
  const p = w.players[0]!;
  assert.equal(w.busy.why(p.id), '');
  w.busy.handleEvent(p, 'UiBusy', ui(true));
  assert.equal(w.busy.why(p.id), 'window');
  w.busy.handleEvent(p, 'UiBusy', ui(false));
  w.busy.setHidden(p, true);
  assert.equal(w.busy.why(p.id), 'hidden');
  w.busy.setHidden(p, false);
  w.busy.loading(p);
  assert.equal(w.busy.why(p.id), 'arriving');
});

test("a 'busy' ask is logged with the branch that refused it (the player is told only 'busy')", () => {
  const w = world(4);
  const [a, b, c, d] = w.players;
  // the target sits in a window (the Social panel a trade left up: OT3-952)
  w.busy.handleEvent(b!, 'UiBusy', ui(true));
  let lines = refusals(() => w.ev(a!, 'TradeRequest', { name: 'P2' }));
  assert.equal(w.sent.at(-1)!.body.why, 'busy');
  assert.deepEqual(lines.map((l) => [l.player, l.target, l.why, l.branch]), [['P1', 'P2', 'busy', 'target_window']]);
  // throttled: the same refusal again inside the cooldown is not logged again, after it is
  lines = refusals(() => w.ev(a!, 'TradeRequest', { name: 'P2' }));
  assert.equal(lines.length, 0);
  w.advance(ASK_COOLDOWN_MS);
  lines = refusals(() => w.ev(a!, 'TradeRequest', { name: 'P2' }));
  assert.equal(lines.length, 1);
  w.busy.handleEvent(b!, 'UiBusy', ui(false));
  // combat, each side
  w.combat.add(a!.id);
  assert.equal(refusals(() => w.ev(a!, 'TradeRequest', { name: 'P2' }))[0]!.branch, 'self_combat');
  w.combat.delete(a!.id); w.combat.add(b!.id);
  assert.equal(refusals(() => w.ev(a!, 'TradeRequest', { name: 'P2' }))[0]!.branch, 'target_combat');
  w.combat.delete(b!.id);
  // an open trade, each side
  w.ev(a!, 'TradeRequest', { name: 'P2' });
  w.ev(b!, 'TradeAccept', { name: 'P1' });
  assert.equal(w.trades.activeTrades(), 1);
  assert.equal(refusals(() => w.ev(c!, 'TradeRequest', { name: 'P1' }))[0]!.branch, 'target_trading');
  assert.equal(refusals(() => w.ev(a!, 'TradeRequest', { name: 'P3' }))[0]!.branch, 'self_trading');
  // the cooldown is named too
  w.ev(d!, 'TradeRequest', { name: 'P3' });
  lines = refusals(() => w.ev(d!, 'TradeRequest', { name: 'P3' }));
  assert.deepEqual(lines.map((l) => [l.why, l.branch]), [['cooldown', 'cooldown']]);
  assert.equal(w.sent.at(-1)!.body.why, 'cooldown');
});

test('a refusal to a player who has a trade open keeps their card (open: true); one who has none is plain', () => {
  const w = world(3);
  const [a, b, c] = w.players;
  w.ev(a!, 'TradeRequest', { name: 'P2' });
  w.ev(b!, 'TradeAccept', { name: 'P1' });
  w.ev(a!, 'TradeRequest', { name: 'P3' }); // asks a third player mid-trade
  const mine = w.sent.at(-1)!;
  assert.equal(mine.to, a!.id);
  assert.equal(mine.body.why, 'busy');
  assert.equal(mine.body.open, true, 'the asker is still trading: the card must stay (a plain TradeEnd dropped it and closed Social)');
  w.ev(b!, 'TradeAccept', { name: 'P3' }); // a stray accept mid-trade
  assert.equal(w.sent.at(-1)!.body.why, 'no_request');
  assert.equal(w.sent.at(-1)!.body.open, true);
  assert.equal(w.trades.activeTrades(), 1, 'the trade is still open');
  w.ev(c!, 'TradeRequest', { name: 'P1' });
  const theirs = w.sent.at(-1)!;
  assert.equal(theirs.to, c!.id);
  assert.equal(theirs.body.why, 'busy');
  assert.equal(theirs.body.open, undefined, 'the third player has no trade: a plain refusal');
});
