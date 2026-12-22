// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-512 (module 15 gate): 1,000 randomized player trades over the real wire, against an
// in-process server. Six honest bots trade gold, partial stacks, worn, charged and soul-filled
// items, and now and then a bound item; they cancel, over-offer, re-offer after a lock, and drop
// their connection at any step, including right after the last accept (mid-escrow). Every few
// rounds, and at the end:
//   - every record's world total (all characters' docs) is what it was at the start;
//   - every stateful stack (condition, charge, soul) still exists exactly once;
//   - replaying trades.db from the start inventories gives exactly the docs (no unledgered move);
//   - each bound item (quest item, notable item with no loot window) is still its owner's, alone;
//   - each bot's engine model equals its doc, and no honest bot was refused, flagged or counted.
// The seed is printed on failure: TRADE_SEED=<n> reruns it; TRADE_COUNT sets the number.
// OT3-513: the run uses [economy] redeclareCheck = "enforce" (TRADE_REDECLARE overrides), so it
// also proves the redeclare refusal never touches an honest trader.

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';
import { moveStates, type Item, type States, type StackState } from '../src/core/trade';
import { refusals } from '../src/core/refusals';
import { itemSources } from '../src/core/itemsource';
import { metrics } from '../src/metrics';

const SEED = Number(process.env.TRADE_SEED ?? 20261115);
const TRADES = Number(process.env.TRADE_COUNT ?? 1000);
const BOTS = 6;
const REDECLARE = (process.env.TRADE_REDECLARE ?? 'enforce') as 'enforce' | 'observe' | 'off';
const CHECK_EVERY = Number(process.env.TRADE_CHECK_EVERY ?? 25); // rounds

const GOLD = 'gold_001';
const quest = (i: number) => `quest_note_${i}`;
const relic = (i: number) => `art_relic_${i}`;
const COMMON = [GOLD, 'arrow_iron', 'potion_restore', 'iron_longsword', 'misc_soulgem_grand', 'ring_charged'];

function rng(seed: number) {
  let s = seed >>> 0;
  const next = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { int: (k: number) => Math.floor(next() * k), chance: (p: number) => next() < p };
}

type Rng = ReturnType<typeof rng>;
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? v as T[] : v && typeof v === 'object' ? Object.values(v) as T[] : []);
const stateful = (st: StackState) => st.condition !== undefined || st.charge !== undefined || st.soul !== undefined;

class Bot {
  c!: TestClient;
  charId = '';
  inv = new Map<string, number>();
  states: States = {};
  reconnects = 0;
  constructor(readonly name: string, readonly i: number) {}

  items(): Item[] { return [...this.inv].filter(([, n]) => n > 0).map(([id, n]) => ({ id, n })); }

  declare(): void {
    const itemStates: Record<string, Record<string, unknown>[]> = {};
    for (const [id, b] of Object.entries(this.states)) if (b.length) itemStates[id] = b.map((x) => ({ ...x }));
    this.c.sendEvent('PlayerInventory', { items: this.items(), itemStates } as never);
  }

  apply(body: Record<string, unknown>): void {
    const remove = arr<Item>(body.remove), add = arr<Item>(body.add);
    for (const r of remove) this.inv.set(r.id, (this.inv.get(r.id) ?? 0) - r.n);
    for (const a of add) this.inv.set(a.id, (this.inv.get(a.id) ?? 0) + a.n);
    moveStates(this.states, {}, remove); // the engine removes the first stacks it finds
    const st = (body.states ?? {}) as Record<string, unknown>;
    for (const [id, b] of Object.entries(st)) this.states[id] = arr<StackState>(b).map((x) => ({ ...x }));
    for (const [id, n] of this.inv) assert.ok(n >= 0, `${this.name}: TradeApply removed ${id} it did not hold`);
  }
}

async function boot(dataDir: string): Promise<RunningServer> {
  const ids = [...COMMON];
  for (let i = 0; i < BOTS; i++) ids.push(quest(i), relic(i));
  writeFileSync(join(dataDir, 'content-table.json'), JSON.stringify({
    items: ids,
    questItems: Array.from({ length: BOTS }, (_, i) => quest(i)),
    notableItems: Array.from({ length: BOTS }, (_, i) => relic(i)),
  }));
  return startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, economy: { redeclareCheck: REDECLARE }, limits: { maxConnsPerIp: 64, probationHours: 0, msgsPerSec: 2000, msgsBurst: 10_000, loginPerMinPerIp: 10_000 } } });
}

function startInv(i: number): { inv: Item[]; states: States } {
  return {
    inv: [
      { id: GOLD, n: 2000 + 100 * i }, { id: 'arrow_iron', n: 150 + i }, { id: 'potion_restore', n: 20 },
      { id: 'iron_longsword', n: 2 }, { id: 'misc_soulgem_grand', n: 2 }, { id: 'ring_charged', n: 1 },
      { id: quest(i), n: 1 }, { id: relic(i), n: 1 },
    ],
    states: {
      iron_longsword: [{ n: 1, condition: 100 + i }, { n: 1, condition: 300 + i }],
      misc_soulgem_grand: [{ n: 1, soul: `soul_${i}` }, { n: 1 }],
      ring_charged: [{ n: 1, charge: 50 + i }],
    },
  };
}

async function enter(server: RunningServer, bot: Bot, fresh: boolean): Promise<void> {
  bot.c = await TestClient.connect(server.port);
  const w = fresh ? (await bot.c.joinAsNew(bot.name)).welcome : await bot.c.joinExisting(bot.name);
  bot.charId = String(w['characterId']);
  // A real engine re-reports this on every login; until it arrives the doc is not saved (chargen).
  bot.c.sendEvent('ChargenComplete', {});
  await bot.c.waitEvent('PlayerList');
  bot.c.sendCellChange('0,0', 0, 0, 0);
  await bot.c.waitEvent('PlayerCellChange');
}

type Ev = { name: string; value: Record<string, unknown> };
/** The next trade event on this bot's wire (consumed). */
async function nextTrade(c: TestClient, names = ['TradeState', 'TradeEnd', 'TradeApply']): Promise<Ev> {
  let got: Ev | undefined;
  await c.waitUntil(() => {
    const i = c.inbox.events.findIndex((e) => names.includes(e.name));
    if (i === -1) return false;
    const e = c.inbox.events.splice(i, 1)[0]!;
    got = { name: e.name, value: e.value as Record<string, unknown> };
    return true;
  }, `one of ${names.join('/')}`, 10_000);
  return got!;
}

test(`${TRADES} randomized trades over the wire: no duplication, no loss, bound items never move (seed ${SEED})`, async (t) => {
  const dataDir = tmpDataDir();
  const server = await boot(dataDir);
  t.after(() => server.close());
  const r = rng(SEED);
  const bots = Array.from({ length: BOTS }, (_, i) => new Bot(`Trader${i}`, i));
  t.after(() => { for (const b of bots) b.c?.close(); });
  const start = new Map<string, Item[]>();
  for (const b of bots) {
    await enter(server, b, true);
    const s = startInv(b.i);
    for (const it of s.inv) b.inv.set(it.id, it.n);
    b.states = structuredClone(s.states);
    // OT3-968: the starting souls are on the record already (no client declares a soul into it).
    server.playerStore.update(b.charId, (d) => { d.itemStates = structuredClone(s.states); });
    b.declare();
    start.set(b.charId, s.inv);
  }
  await new Promise((res) => setTimeout(res, 200));
  const trace: string[] = []; // the last trades, printed with a failure
  const note = (line: string) => { trace.push(line); if (trace.length > 12) trace.shift(); };
  const fail = (msg: string) => `${msg} (TRADE_SEED=${SEED})\n  last trades:\n    ${trace.join('\n    ')}`;

  const stats = { done: 0, cancelled: 0, refusedBound: 0, refusedShort: 0, dropped: 0, midEscrow: 0, relocked: 0, resumed: 0 };

  const reconnect = async (b: Bot): Promise<void> => {
    b.c.close();
    await b.c.closed;
    b.reconnects++;
    stats.dropped++;
    await new Promise((res) => setTimeout(res, 20));
    await enter(server, b, false);
    // A fresh engine is restored from the server's doc (global.lua restoreTick).
    await server.flush();
    const doc = readPlayerDoc(dataDir, b.charId) as { inventory?: Item[]; itemStates?: States };
    b.inv = new Map();
    for (const it of doc.inventory ?? []) b.inv.set(it.id, (b.inv.get(it.id) ?? 0) + it.n);
    b.states = structuredClone(doc.itemStates ?? {});
    b.declare();
  };

  // An offer: up to three random lines from what the bot holds; sometimes a bound item, or
  // more than it holds (both refused by the server, after which the bot closes the window).
  const pick = (r: Rng, b: Bot): { items: Item[]; expect?: 'bound' | 'not_held' } => {
    if (r.chance(0.04)) return { items: [{ id: r.chance(0.5) ? quest(b.i) : relic(b.i), n: 1 }], expect: 'bound' };
    const held = b.items().filter((it) => it.id !== quest(b.i) && it.id !== relic(b.i));
    if (r.chance(0.04) && held.length) { const it = held[r.int(held.length)]!; return { items: [{ id: it.id, n: it.n + 1 }], expect: 'not_held' }; }
    const lines = r.int(4);
    const out = new Map<string, number>();
    for (let k = 0; k < lines && held.length; k++) {
      const it = held[r.int(held.length)]!;
      if (!out.has(it.id)) out.set(it.id, 1 + r.int(it.n));
    }
    return { items: [...out].map(([id, n]) => ({ id, n })) };
  };

  const settle = async (b: Bot, ev: Ev): Promise<'done' | 'ended'> => {
    // After the last accept: TradeApply then TradeEnd ok, or TradeEnd not ok.
    let e = ev;
    if (e.name === 'TradeState') e = await nextTrade(b.c, ['TradeApply', 'TradeEnd']);
    if (e.name === 'TradeApply') {
      b.apply(e.value);
      // OT3-673: a real engine reports every count increase 0.25 s later, the apply's adds included
      // (identity.lua PlayerItemAcquired). Taken as a credit it doubled the item at the next logout.
      for (const a of arr<Item>(e.value.add)) b.c.sendEvent('PlayerItemAcquired', { id: a.id, n: a.n });
      b.c.sendEvent('TradeApplied', { id: e.value.id as number, short: [] }); // global.lua MP_TradeApply
      const end = await nextTrade(b.c, ['TradeEnd']);
      assert.equal(end.value.ok, true, fail(`${b.name}: an applied trade must end ok`));
      return 'done';
    }
    return 'ended';
  };

  // Finding 652: what a swap handed over is not passed on before both engines answered it. The two answers come on
  // two sockets, so on a busy machine a bot offered its new sword 7 ms before the other's answer was read: refused.
  const answered = async (...both: Bot[]): Promise<void> => {
    const locked = () => both.some((b) => {
      const p = server.roster.findByName(b.name);
      return p !== undefined && [...b.inv.keys()].some((id) => (server.world.tradeLock?.(p, id) ?? 0) > 0);
    });
    for (let k = 0; locked(); k++) { assert.ok(k < 2_000, fail('both engines answered the swap')); await new Promise((res) => setTimeout(res, 2)); }
  };

  // Each trade draws from its own stream, so a seed replays the same trades however the
  // concurrent pairs interleave on the wire.
  const tradeOnce = async (a: Bot, b: Bot, r: Rng): Promise<void> => {
    a.c.inbox.events.length = 0; b.c.inbox.events.length = 0;
    a.c.sendEvent('TradeRequest', { name: b.name });
    await b.c.waitEvent('TradeAsk', (v) => (v as { fromName: string }).fromName === a.name, 10_000);
    b.c.sendEvent('TradeAccept', { name: a.name });
    assert.equal((await nextTrade(a.c)).name, 'TradeState', fail('trade opens'));
    assert.equal((await nextTrade(b.c)).name, 'TradeState', fail('trade opens'));
    // The script: offers, maybe a re-offer after a lock (re-opens the deal), then four accepts.
    type Step = { who: Bot; kind: 'offer' | 'confirm' };
    const steps: Step[] = [{ who: a, kind: 'offer' }, { who: b, kind: 'offer' },
      { who: a, kind: 'confirm' }, { who: b, kind: 'confirm' }];
    if (r.chance(0.1)) { steps.push({ who: r.chance(0.5) ? a : b, kind: 'offer' }, { who: a, kind: 'confirm' }, { who: b, kind: 'confirm' }); stats.relocked++; }
    steps.push({ who: a, kind: 'confirm' }, { who: b, kind: 'confirm' });
    const roll = r.int(100);
    const cutAt = roll < 6 ? r.int(steps.length + 1) : -1; // 6%: a connection drops (steps.length = after the last accept)
    const cancelAt = roll >= 6 && roll < 12 ? r.int(steps.length) : -1; // 6%: a window closed
    const other = (x: Bot) => (x === a ? b : a);
    note(`${a.name}->${b.name} steps ${steps.map((x) => x.who.name.slice(-1) + x.kind[0]).join(' ')} cut ${cutAt} cancel ${cancelAt}`);

    // Returns true when the trade was held for the dropped side and is open again (carry on).
    const cut = async (who: Bot): Promise<boolean> => {
      // After the last accept the other side hears the swap (TradeApply). Before it, OT3-953: a
      // dropped connection holds the dropped side's seat (trade.ts suspend), and its rejoin
      // gives it back: both sides are told the table again (TradeState) and the trade goes on.
      const o = other(who);
      const drop = reconnect(who);
      const first = await nextTrade(o.c, ['TradeApply', 'TradeEnd', 'TradeState']);
      await drop;
      if (first.name === 'TradeState') {
        assert.equal((await nextTrade(who.c, ['TradeState', 'TradeEnd'])).name, 'TradeState', fail(`${who.name}: rejoined and was not given its trade back`));
        note(`  ${who.name} dropped and rejoined; the trade was held and goes on`);
        stats.resumed++;
        return true;
      }
      const res = await settle(o, first);
      note(`  ${who.name} dropped and rejoined; ${o.name} saw ${res}`);
      if (res === 'done') { stats.done++; await answered(o, who); }
      return false;
    };
    for (let k = 0; k < steps.length; k++) {
      if (k === cutAt && !(await cut(r.chance(0.5) ? a : b))) return;
      if (k === cancelAt) {
        steps[k]!.who.c.sendEvent('TradeCancel', {});
        for (const x of [a, b]) assert.equal((await nextTrade(x.c, ['TradeEnd'])).value.ok, false);
        stats.cancelled++;
        return;
      }
      const s = steps[k]!;
      if (s.kind === 'offer') {
        const o = pick(r, s.who);
        note(`  ${s.who.name} offers ${JSON.stringify(o.items)}${o.expect ? ' (expect ' + o.expect + ')' : ''}`);
        s.who.c.sendEvent('TradeOffer', { payload: JSON.stringify(o.items) });
        const e = await nextTrade(s.who.c);
        if (o.expect) {
          assert.equal(e.name, 'TradeEnd', fail(`${s.who.name}: a ${o.expect} offer ${JSON.stringify(o.items)} must be refused`));
          srcMatch(String(e.value.why), new RegExp(`^${o.expect}:`), fail('refusal reason'));
          if (o.expect === 'bound') stats.refusedBound++; else stats.refusedShort++;
          s.who.c.sendEvent('TradeCancel', {}); // the window closes
          for (const x of [a, b]) {
            const end = await nextTrade(x.c, ['TradeEnd']);
            assert.equal(end.value.ok, false);
          }
          return;
        }
        assert.equal(e.name, 'TradeState', fail(`${s.who.name}: an honest offer ${JSON.stringify(o.items)} was refused: ${JSON.stringify(e.value)}`));
        await nextTrade(other(s.who).c, ['TradeState']);
      } else {
        s.who.c.sendEvent('TradeConfirm', {});
        const last = k === steps.length - 1;
        if (last && cutAt === steps.length) { stats.midEscrow++; await cut(s.who); return; } // mid-escrow: gone right after the last accept
        const e = await nextTrade(s.who.c);
        if (last) {
          const ra = await settle(s.who, e);
          const rb = await settle(other(s.who), await nextTrade(other(s.who).c));
          assert.equal(ra, rb, fail('both sides agree on the outcome'));
          assert.equal(ra, 'done', fail('a fully accepted honest trade completes'));
          stats.done++;
          await answered(a, b);
          return;
        }
        assert.equal(e.name, 'TradeState', fail(`confirm ${k} answered ${e.name} ${JSON.stringify(e.value)}`));
        await nextTrade(other(s.who).c, ['TradeState']);
      }
    }
  };

  const check = async (label: string): Promise<void> => {
    await server.flush();
    const docs = new Map(bots.map((b) => [b.charId, readPlayerDoc(dataDir, b.charId) as { inventory?: Item[]; itemStates?: States }]));
    const total = new Map<string, number>();
    const startTotal = new Map<string, number>();
    for (const inv of start.values()) for (const it of inv) startTotal.set(it.id, (startTotal.get(it.id) ?? 0) + it.n);
    for (const d of docs.values()) for (const it of d.inventory ?? []) total.set(it.id, (total.get(it.id) ?? 0) + it.n);
    // Where the docs and the engines part (printed with a total that moved).
    const drift = bots.map((b) => {
      const d = new Map<string, number>();
      for (const it of docs.get(b.charId)!.inventory ?? []) d.set(it.id, (d.get(it.id) ?? 0) + it.n);
      const diff = [...new Set([...d.keys(), ...b.inv.keys()])].filter((id) => (d.get(id) ?? 0) !== (b.inv.get(id) ?? 0))
        .map((id) => `${id} doc ${d.get(id) ?? 0} engine ${b.inv.get(id) ?? 0}`);
      return diff.length ? `${b.name}: ${diff.join(', ')}` : '';
    }).filter(Boolean).join('; ');
    for (const id of new Set([...startTotal.keys(), ...total.keys()])) {
      assert.equal(total.get(id) ?? 0, startTotal.get(id) ?? 0, fail(`${label}: world total of ${id} [${drift}]`));
    }
    // Stateful stacks: each (record, condition/charge/soul) exactly as many as at the start.
    const sig = (id: string, s: StackState) => `${id}|${s.condition ?? ''}|${s.charge ?? ''}|${s.soul ?? ''}`;
    const want = new Map<string, number>(), have = new Map<string, number>();
    for (const b of bots) for (const [id, bk] of Object.entries(startInv(b.i).states)) for (const s of bk) if (stateful(s)) want.set(sig(id, s), (want.get(sig(id, s)) ?? 0) + (s.n ?? 1));
    for (const d of docs.values()) for (const [id, bk] of Object.entries(d.itemStates ?? {})) for (const s of bk) if (stateful(s)) have.set(sig(id, s), (have.get(sig(id, s)) ?? 0) + (s.n ?? 1));
    for (const k of new Set([...want.keys(), ...have.keys()])) assert.equal(have.get(k) ?? 0, want.get(k) ?? 0, fail(`${label}: stateful stack ${k}`));
    // Bound items: with their owner, and nowhere else.
    for (const b of bots) {
      for (const [ownerI, d] of [...docs].map(([c, d]) => [bots.find((x) => x.charId === c)!.i, d] as const)) {
        for (const id of [quest(b.i), relic(b.i)]) {
          const n = (d.inventory ?? []).filter((it) => it.id === id).reduce((s, it) => s + it.n, 0);
          assert.equal(n, ownerI === b.i ? 1 : 0, fail(`${label}: bound ${id} in Trader${ownerI}'s doc`));
        }
      }
    }
  };

  const t0 = Date.now();
  let attempts = 0, round = 0;
  while (attempts < TRADES) {
    const order = [...bots];
    for (let k = order.length - 1; k > 0; k--) { const j = r.int(k + 1); [order[k], order[j]] = [order[j]!, order[k]!]; }
    const pairs: [Bot, Bot][] = [];
    for (let k = 0; k + 1 < order.length && attempts + pairs.length < TRADES; k += 2) pairs.push([order[k]!, order[k + 1]!]);
    attempts += pairs.length;
    const base = attempts - pairs.length;
    await Promise.all(pairs.map(([a, b], k) => tradeOnce(a, b, rng(SEED * 7919 + base + k))));
    // Honest engines declare their pack now and then (held while an apply is in flight).
    for (const b of bots) if (r.chance(0.3)) b.declare();
    if (++round % CHECK_EVERY === 0) await check(`after round ${round}`);
  }
  await new Promise((res) => setTimeout(res, 100));
  await check('at the end');

  // The ledger replays to the docs: no move happened outside a ledgered trade.
  await server.flush();
  const replay = new Map<string, Map<string, number>>();
  for (const [c, inv] of start) replay.set(c, new Map(inv.map((it) => [it.id, it.n])));
  const db = new DatabaseSync(join(dataDir, 'trades.db'));
  const rows = (db.prepare('SELECT doc FROM trades ORDER BY rowid').all() as { doc: string }[]).map((x) => JSON.parse(x.doc) as
    { a: { char: string; gave: Item[] }; b: { char: string; gave: Item[] } });
  db.close();
  for (const e of rows) {
    for (const [from, to] of [[e.a, e.b], [e.b, e.a]] as const) {
      for (const it of from.gave) {
        const f = replay.get(from.char)!, g = replay.get(to.char)!;
        f.set(it.id, (f.get(it.id) ?? 0) - it.n);
        g.set(it.id, (g.get(it.id) ?? 0) + it.n);
      }
    }
  }
  assert.equal(rows.length, stats.done, fail('one ledger row per completed trade'));
  for (const b of bots) {
    const doc = readPlayerDoc(dataDir, b.charId) as { inventory?: Item[]; itemStates?: States };
    const d = new Map<string, number>();
    for (const it of doc.inventory ?? []) d.set(it.id, (d.get(it.id) ?? 0) + it.n);
    for (const id of new Set([...d.keys(), ...replay.get(b.charId)!.keys(), ...b.inv.keys()])) {
      assert.equal(d.get(id) ?? 0, replay.get(b.charId)!.get(id) ?? 0, fail(`${b.name}: ${id} doc vs ledger replay`));
      assert.equal(b.inv.get(id) ?? 0, d.get(id) ?? 0, fail(`${b.name}: ${id} engine vs doc`));
    }
    // No honest bot was refused, flagged, held back, or counted as unexplained.
    const acct = server.roster.findByName(b.name)!.accountKey;
    assert.deepEqual(refusals.recent(acct), [], fail(`${b.name}: refusals`));
    assert.deepEqual(refusals.flags(acct), [], fail(`${b.name}: flags`));
    assert.equal(itemSources.tally(b.charId)?.unexplained ?? 0, 0, fail(`${b.name}: unexplained item gains`));
  }
  assert.equal(metrics.tradeShort.get() ?? 0, 0, fail('no apply reported a shortfall'));
  for (const basis of ['none', 'client_credit', 'gold_hint', 'gold_fell']) {
    assert.equal(metrics.itemRedeclared.get({ mode: REDECLARE, basis }) ?? 0, 0, fail(`an honest trader counted as a redeclare (${basis})`));
  }
  t.diagnostic(`seed ${SEED}: ${attempts} trades in ${Date.now() - t0} ms ${JSON.stringify(stats)}`);
  assert.ok(stats.done > TRADES * 0.6, fail(`most trades complete (${stats.done})`));
  if (TRADES >= 1000) {
    assert.ok(stats.dropped >= 20 && stats.midEscrow >= 1 && stats.cancelled >= 20 && stats.refusedBound >= 10 && stats.relocked >= 30 && stats.resumed >= 10,
      fail(`every path exercised ${JSON.stringify(stats)}`));
  }
});
