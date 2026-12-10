// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-953: A LOCKED TRADE OUTLIVES A DROPPED CONNECTION, AND NO TRADE ENDS IN SILENCE. s463 round 4
// (rerun at 64a381c7): both sides locked, B dropped an iron dagger that was not on the table, and
// B's accept was answered no_trade -- with no trade line in the server log. What the log did show:
// world.spawn of the dagger was the first line after a 30 s gap, actor.relay_stats reported 43 s
// for its 30 s window, the sim peer's stdout from 13:30:20 and 13:30:23 ('no answer for 12 s of
// play -- connection presumed lost') arrived at 13:30:26.5, and then the peer, A and B all closed
// and resumed (player.leave_world 1, 3, 2; player.resume; new ids 4, 5). The world's event loop
// was blocked ~14 s: the drop is the first commit of the run through persist/atomic.ts
// commitTogether (the put and the drop of rounds 1 and 3 were refused before it), whose world.db
// step is synchronous FULL (an fsync) on the event loop -- on a loaded disk, seconds. Every
// client's 12 s liveness ran out, every session closed, and connection.ts ended the trade 'left'
// (silently) before the resumed sessions came back.
// Here: (1) every end is logged (trade.cancelled {id, by, why}); (2) a dropped connection that
// may resume holds its side (suspend) and the same character's next join takes it back (rejoin),
// so s463's sequence completes; the grace running out ends it 'left', told to both; (3) a slow
// commitTogether and a stalled event loop name themselves (persist.slow_commit,
// server.loop_stalled).
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { readFileSync } from 'node:fs';
import { Trades, type Item } from '../src/core/trade';
import { Atomic, SLOW_COMMIT_MS } from '../src/persist/atomic';
import { LoopWatch } from '../src/core/loopwatch';
import { onLog, type LogEntry } from '../src/log';
import type { Player } from '../src/core/players';

type Sent = { to: number; event: string; body: Record<string, unknown> };

function world() {
  let now = 1_000_000;
  let nextId = 1;
  const docs = new Map<string, Item[]>([
    ['cA', [{ id: 'gold_001', n: 50 }]],
    ['cB', [{ id: 'iron_cuirass', n: 1 }, { id: 'iron dagger', n: 3 }]],
  ]);
  const online: Player[] = [];
  const join = (name: string, charId: string): Player => {
    const p = { id: nextId++, name, charId, accountKey: `acct-${name}`, cellKey: '-2,-9', inWorld: true } as Player;
    for (let i = online.length - 1; i >= 0; i--) if (online[i]!.charId === charId) online.splice(i, 1);
    online.push(p);
    return p;
  };
  const timers: { at: number; fn: () => void; dead: boolean }[] = [];
  const sent: Sent[] = [];
  const trades = new Trades({
    findByName: (name) => online.find((p) => p.name === name),
    inventoryOf: (c) => docs.get(c) ?? [],
    setInventory: (c, inv) => docs.set(c, inv),
    send: (p, event, body) => sent.push({ to: p.id, event, body: body as Record<string, unknown> }),
    ledger: () => {},
    now: () => now,
    awayGraceMs: 30_000,
    later: (ms, fn) => { const t = { at: now + ms, fn, dead: false }; timers.push(t); return () => { t.dead = true; }; },
  });
  const ev = (p: Player, name: string, body: Record<string, string> = {}) => trades.handleEvent(p, name, new Map(Object.entries(body)));
  const advance = (ms: number) => {
    now += ms;
    for (const t of timers) if (!t.dead && t.at <= now) { t.dead = true; t.fn(); }
  };
  const to = (p: Player) => sent.filter((s) => s.to === p.id);
  return { docs, join, trades, ev, sent, to, advance };
}

function logs(fn: () => void, prefix = 'trade.'): LogEntry[] {
  const got: LogEntry[] = [];
  const off = onLog((e) => { if (e.event.startsWith(prefix)) got.push(e); });
  try { fn(); } finally { off(); }
  return got;
}
const field = (e: LogEntry, k: string): unknown => (e as unknown as Record<string, unknown>)[k];

/** B (the cuirass's holder) and A (1 gold) open a trade, offer, and both lock: s463 round 4. */
function lockedPair() {
  const w = world();
  const a = w.join('lk-a', 'cA'), b = w.join('lk-b', 'cB');
  w.ev(b, 'TradeRequest', { name: 'lk-a' });
  w.ev(a, 'TradeAccept', { name: 'lk-b' });
  w.ev(b, 'TradeOffer', { payload: JSON.stringify([{ id: 'iron_cuirass', n: 1 }]) });
  w.ev(a, 'TradeOffer', { payload: JSON.stringify([{ id: 'gold_001', n: 1 }]) });
  w.ev(b, 'TradeConfirm');
  w.ev(a, 'TradeConfirm');
  const st = w.to(b).filter((s) => s.event === 'TradeState').at(-1)!.body;
  assert.deepEqual([st.myStage, st.theirStage], [1, 1], 'both locked');
  return { w, a, b };
}

test("s463 round 4: both connections drop and resume (new sessions, same characters) -- the locked trade is held and completes", () => {
  const { w, a, b } = lockedPair();
  // the stall: the peer, B and A close (in the log's order); each parks a resume ticket
  const held = logs(() => { w.trades.suspend(b, 'connection_lost'); w.trades.suspend(a, 'connection_lost'); });
  assert.deepEqual(held.map((e) => [e.event, field(e, 'player')]), [['trade.suspended', 'lk-b'], ['trade.suspended', 'lk-a']]);
  assert.equal(w.trades.activeTrades(), 1, 'the trade is held, not ended');
  // the old sessions' 'left' (a late close path) is a no-op now
  w.trades.end(b, 'left');
  assert.equal(w.trades.activeTrades(), 1);
  w.advance(100);
  const a2 = w.join('lk-a', 'cA'), b2 = w.join('lk-b', 'cB');
  const back = logs(() => { w.trades.rejoin(b2); w.trades.rejoin(a2); });
  assert.deepEqual(back.map((e) => [e.event, field(e, 'player')]), [['trade.resumed', 'lk-b'], ['trade.resumed', 'lk-a']]);
  for (const p of [a2, b2]) {
    const st = w.to(p).filter((s) => s.event === 'TradeState').at(-1);
    assert.ok(st, `${p.name}'s new session is told the table`);
    assert.deepEqual([st.body.myStage, st.body.theirStage], [1, 1], 'still locked: nothing on the table changed');
  }
  // B dropped a dagger that was not on the table (the doc lost the stack); then both accept
  w.docs.set('cB', [{ id: 'iron_cuirass', n: 1 }]);
  w.ev(b2, 'TradeConfirm');
  w.ev(a2, 'TradeConfirm');
  for (const p of [a2, b2]) {
    const end = w.to(p).filter((s) => s.event === 'TradeEnd').at(-1);
    assert.equal(end?.body.ok, true, `${p.name}: the swap went through (was: TradeEnd {ok:false, why:'no_trade'})`);
  }
  assert.equal(w.docs.get('cA')!.find((i) => i.id === 'iron_cuirass')?.n, 1);
  assert.equal(w.trades.activeTrades(), 0);
});

test('while one side is away the table is held: the other cannot change or accept it', () => {
  const { w, a, b } = lockedPair();
  w.trades.suspend(b, 'connection_lost');
  const before = w.sent.length;
  const lines = logs(() => { w.ev(a, 'TradeConfirm'); w.ev(a, 'TradeOffer', { payload: JSON.stringify([{ id: 'gold_001', n: 5 }]) }); });
  assert.deepEqual(lines.map((e) => [e.event, field(e, 'what')]), [['trade.held', 'TradeConfirm'], ['trade.held', 'TradeOffer']]);
  const toB = w.sent.slice(before).filter((s) => s.to === b.id);
  assert.equal(toB.length, 0, 'nothing is sent to the closed session');
  const st = w.to(a).filter((s) => s.event === 'TradeState').at(-1)!.body;
  assert.deepEqual([st.myStage, st.theirStage, st.mine], [1, 1, [{ id: 'gold_001', n: 1 }]], 'the offer and the stages did not move');
  assert.equal(w.to(a).filter((s) => s.event === 'TradeApply').length, 0, 'no swap while B is away');
});

test("the grace runs out: the trade ends 'left', said in the log, to the one still there, and to the leaver when it comes back", () => {
  const { w, a, b } = lockedPair();
  w.trades.suspend(b, 'connection_lost');
  const lines = logs(() => w.advance(30_000));
  const c = lines.find((e) => e.event === 'trade.cancelled');
  assert.ok(c, 'trade.cancelled logged');
  assert.deepEqual([field(c, 'by'), field(c, 'why'), field(c, 'away')], ['lk-b', 'left', ['lk-b']]);
  assert.deepEqual(w.to(a).filter((s) => s.event === 'TradeEnd').at(-1)!.body, { ok: false, why: 'left' });
  assert.equal(w.trades.activeTrades(), 0);
  const b2 = w.join('lk-b', 'cB');
  w.trades.rejoin(b2);
  assert.deepEqual(w.to(b2).filter((s) => s.event === 'TradeEnd').at(-1)?.body, { ok: false, why: 'left' }, "the leaver's card is told it ended");
  w.trades.rejoin(w.join('lk-b', 'cB'));
  assert.equal(w.sent.filter((s) => s.event === 'TradeEnd' && s.body.why === 'left').length, 2, 'told once');
});

test('a side that is away when the other cancels hears it at its rejoin; a reconnect that supersedes the old session takes the trade over', () => {
  {
    const { w, a, b } = lockedPair();
    w.trades.suspend(b, 'connection_lost');
    const lines = logs(() => w.ev(a, 'TradeCancel'));
    assert.deepEqual(lines.map((e) => [e.event, field(e, 'by'), field(e, 'why')]), [['trade.cancelled', 'lk-a', 'cancelled']]);
    const b2 = w.join('lk-b', 'cB');
    w.trades.rejoin(b2);
    assert.deepEqual(w.to(b2).filter((s) => s.event === 'TradeEnd').at(-1)?.body, { ok: false, why: 'cancelled' });
    w.advance(60_000); // the disarmed grace never fires
    assert.equal(w.sent.filter((s) => s.event === 'TradeEnd' && s.body.why === 'left').length, 0);
  }
  {
    const { w, a, b } = lockedPair();
    const b2 = w.join('lk-b', 'cB'); // the new session joins before the old one has closed
    w.trades.rejoin(b2);
    w.trades.suspend(b, 'connection_lost'); // ...then the old one closes: not its trade any more
    w.trades.end(b, 'left');
    assert.equal(w.trades.activeTrades(), 1);
    w.ev(b2, 'TradeConfirm');
    w.ev(a, 'TradeConfirm');
    assert.equal(w.to(b2).filter((s) => s.event === 'TradeEnd').at(-1)?.body.ok, true);
  }
});

test('every end of an open trade is logged with who and why (it used to be silent)', () => {
  for (const [why, how] of [['cancelled', 'button'], ['left', 'end'], ['moved', 'end'], ['downed', 'end']] as const) {
    const { w, b } = lockedPair();
    const lines = logs(() => (how === 'button' ? w.ev(b, 'TradeCancel') : w.trades.end(b, why)));
    const c = lines.filter((e) => e.event === 'trade.cancelled');
    assert.equal(c.length, 1, `${why}: one trade.cancelled`);
    assert.deepEqual([field(c[0]!, 'by'), field(c[0]!, 'why'), field(c[0]!, 'a'), field(c[0]!, 'b'), field(c[0]!, 'stages')],
      ['lk-b', why, 'lk-b', 'lk-a', [1, 1]]);
  }
  // the swap's own check failing (the giver no longer holds the offer) is said too
  const { w, a, b } = lockedPair();
  w.docs.set('cB', []);
  w.ev(b, 'TradeConfirm');
  const lines = logs(() => w.ev(a, 'TradeConfirm'));
  const c = lines.find((e) => e.event === 'trade.cancelled');
  assert.deepEqual(c && [field(c, 'by'), field(c, 'why')], ['lk-b', 'not_held:iron_cuirass']);
});

test('connection.ts: a dropped session that may resume suspends its trade; a deliberate exit ends it; a join takes it back', () => {
  const src = readFileSync(new URL('../src/net/connection.ts', import.meta.url), 'utf8');
  srcMatch(src, /const resumable = this\.player\.inWorld && !this\.leftDeliberately && this\.serverCloseCode !== 'KICKED'\s*&& !this\.ctx\.bans\.isAccountBanned\(this\.player\.accountKey\);\s*if \(resumable\) \{\s*this\.ctx\.resume\.park\(/,
    'the trade is held exactly when a resume ticket is parked');
  srcMatch(src, /if \(resumable && this\.player\.system !== true\) this\.ctx\.trades\?\.suspend\(this\.player, 'connection_lost'\);\s*else this\.ctx\.trades\?\.end\(this\.player, 'left'\);/);
  srcMatch(src, /if \(!this\.isSystem\) this\.ctx\.trades\?\.rejoin\(this\.player\);/);
});

test('persist.slow_commit: a commitTogether that holds the event loop is logged with how long', () => {
  const players = { stageKeys: () => [], applyStaged: () => true, unstage: () => {} };
  const cells = { commitWithIntent: () => undefined, deleteIntent: () => {} };
  const at = new Atomic(players as never, cells as never);
  let t = 0;
  at.clock = () => t;
  cells.commitWithIntent = () => { t += 14_000; return undefined; };
  let lines = logs(() => at.commitTogether({ players: ['cB'], cells: ['-2,-9'], why: 'item_move' }), 'persist.');
  assert.deepEqual(lines.map((e) => [e.event, field(e, 'why'), field(e, 'ms'), field(e, 'cells')]), [['persist.slow_commit', 'item_move', 14_000, ['-2,-9']]]);
  cells.commitWithIntent = () => { t += SLOW_COMMIT_MS - 1; return undefined; };
  lines = logs(() => at.commitTogether({ cells: ['-2,-9'], why: 'item_move' }), 'persist.');
  assert.equal(lines.length, 0, 'a quick commit says nothing');
});

test('server.loop_stalled: a 1 s tick that comes 13 s late is logged', () => {
  let now = 0;
  const lw = new LoopWatch(() => now, 1_000, 2_000);
  const lines: LogEntry[] = [];
  const off = onLog((e) => { if (e.event === 'server.loop_stalled') lines.push(e); });
  try {
    now += 1_000; assert.equal(lw.tick(), undefined);
    now += 2_500; assert.equal(lw.tick(), undefined, '1.5 s late is not a stall');
    now += 14_000; assert.equal(lw.tick(), 13_000);
  } finally { off(); }
  assert.deepEqual(lines.map((e) => field(e, 'lateMs')), [13_000]);
});
