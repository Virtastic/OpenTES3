// OT3-650: mail with attachments held in escrow. The acceptance: two characters who are never
// online together pass an item by letter with no duplication or loss across a server restart,
// whatever step the crash lands on.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PlayerStore } from '../src/persist/playerstore';
import { MailStore } from '../src/persist/mailstore';
import { Mail, parseDraft, type MailConfig } from '../src/core/mail';
import { Trades, type Item, type LedgerEntry } from '../src/core/trade';
import { departures } from '../src/core/departures';
import type { Player } from '../src/core/players';
import { tmpDataDir } from './helpers';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';

type Sent = { to: string; event: string; body: Record<string, unknown> };
const CFG: MailConfig = { enabled: true, mailboxCap: 5, expiryMs: 1_000_000, sendsPerHour: 20, maxBodyChars: 200 };

function player(n: number): Player {
  return { id: n, name: `P${n}`, charId: `c${n}`, accountKey: `a${n}`, cellKey: '0,0', inWorld: true } as Player;
}

/** One server process over `dir`: the store, trades and mail wired as server.ts wires them. */
function boot(dir: string, opts: { cfg?: Partial<MailConfig>; online?: Player[]; bound?: Set<string>; clock?: { t: number }; friends?: (a: string, b: string) => boolean; charsOf?: (a: string) => string[] } = {}) {
  const store = new PlayerStore(dir, 'w1');
  const online = opts.online ?? [];
  const sent: Sent[] = [];
  const ledger: LedgerEntry[] = [];
  const clock = opts.clock ?? { t: 1_000 };
  const trades = new Trades({
    findByName: () => undefined,
    inventoryOf: (c) => store.getCached(c)?.inventory ?? [],
    setInventory: (c, inv) => store.update(c, (d) => { d.inventory = inv; }, 'now'),
    atomically: (fn) => store.batch(fn),
    setStates: (c, st) => store.update(c, (d) => { if (Object.keys(st).length) d.itemStates = st; else delete d.itemStates; }, 'now'),
    statesOf: (c) => store.getCached(c)?.itemStates,
    stolenOf: (c) => store.getCached(c)?.stolen,
    setStolen: (c, l) => store.update(c, (d) => { if (l.length) d.stolen = l; else delete d.stolen; }, 'now'),
    commitWith: (fn, rows) => store.batchWith(fn, () => rows()),
    send: (p, event, body) => sent.push({ to: p.charId, event, body }),
    ledger: (e) => ledger.push(e),
    now: () => clock.t,
    binding: { mayTrade: (_f, _t, id) => !(opts.bound ?? new Set()).has(id), handedOver: () => {} },
  });
  const mailStore = new MailStore(store.database);
  const mail = new Mail({ ...CFG, ...opts.cfg }, {
    store: mailStore, trades, db: store.database,
    characterByName: (name) => {
      const m = /^p(\d+)$/i.exec(name);
      return m ? { charId: `c${m[1]}`, key: `a${m[1]}`, name: `P${m[1]}` } : undefined;
    },
    onlineChar: (c) => online.find((p) => p.charId === c),
    refuses: (from, to) => from === 'a9' || to === 'a9',
    send: (p, event, body) => sent.push({ to: p.charId, event, body }),
    now: () => clock.t,
    ...(opts.friends ? { friends: opts.friends } : {}), ...(opts.charsOf ? { charsOf: opts.charsOf } : {}),
  });
  const ev = (p: Player, name: string, body: Record<string, string> = {}) => mail.handleEvent(p, name, new Map(Object.entries(body)));
  const result = () => sent.filter((s) => s.event === 'MailResult').at(-1)?.body;
  const inv = (c: string) => new Map((store.getCached(c)?.inventory ?? []).map((i) => [i.id.toLowerCase(), i.n]));
  return { store, mailStore, mail, trades, sent, ledger, ev, result, inv, clock };
}

const seed = (s: PlayerStore, c: string, inv: Item[]) => s.batch(() => s.update(c, (d) => { d.inventory = inv; }, 'now'));
const payload = (o: unknown) => JSON.stringify(o);
/** What a FRESH process reads from disk: a crash keeps only what was committed. */
const onDisk = (dir: string, c: string): Map<string, number> => {
  const db = new DatabaseSync(join(dir, 'players.db'));
  try {
    const row = db.prepare('SELECT doc FROM players WHERE key = ?').get(c) as { doc: string } | undefined;
    const inv = row ? (JSON.parse(row.doc) as { inventory?: Item[] }).inventory ?? [] : [];
    return new Map(inv.map((i) => [i.id.toLowerCase(), i.n]));
  } finally { db.close(); }
};

test('parseDraft: gold folds into gold_001, bounds and junk are refused', () => {
  const d = parseDraft(payload({ subject: 'hi', body: 'take\u0007 these', items: [{ id: 'Iron_Dagger', n: 1 }, { id: 'iron_dagger', n: 2 }], gold: 50 }), 100);
  assert.deepEqual(d, { subject: 'hi', body: 'take these', items: [{ id: 'iron_dagger', n: 3 }, { id: 'gold_001', n: 50 }] });
  assert.equal(parseDraft('nope', 100), 'bad_payload');
  assert.equal(parseDraft(payload({ body: 'x'.repeat(101) }), 100), 'too_long');
  assert.equal(parseDraft(payload({ items: [{ id: 'a', n: 0 }] }), 100), 'bad_payload');
  assert.equal(parseDraft(payload({ gold: -1 }), 100), 'bad_payload');
  assert.equal(parseDraft(payload({ gold: 1.5 }), 100), 'bad_payload');
  assert.equal(parseDraft(payload({ items: Array.from({ length: 13 }, (_, i) => ({ id: `i${i}`, n: 1 })) }), 100), 'too_many_items');
  assert.equal(parseDraft(payload({}), 100), 'empty');
});

test('two characters never online together: a letter with an item and gold, a restart between every step', async (t) => {
  const dir = tmpDataDir(t);
  const a = player(1), b = player(2);
  // Day 1: only A is on.
  {
    const w = boot(dir, { online: [a] });
    seed(w.store, 'c1', [{ id: 'gold_001', n: 300 }, { id: 'iron_dagger', n: 2 }]);
    w.ev(a, 'MailSend', { name: 'P2', payload: payload({ subject: 'gift', body: 'for you', items: [{ id: 'iron_dagger', n: 1 }], gold: 100 }) });
    assert.equal(w.result()?.ok, true, JSON.stringify(w.result()));
    const apply = w.sent.find((s) => s.event === 'TradeApply')!.body;
    assert.deepEqual(apply.remove, [{ id: 'iron_dagger', n: 1 }, { id: 'gold_001', n: 100 }]);
    assert.equal(w.ledger.at(-1)!.reason?.startsWith('mail: send '), true);
    assert.equal(departures.outstanding(a, 'iron_dagger', Date.now()), 1, 'the redeclare check knows the dagger left');
    // CRASH right after the send: nothing flushed but the send's own commit.
  }
  assert.deepEqual([...onDisk(dir, 'c1')], [['gold_001', 200], ['iron_dagger', 1]], 'the sender lost exactly the attachments');
  // Day 2: only B is on, in a new process.
  {
    const w = boot(dir, { online: [b] });
    seed(w.store, 'c2', [{ id: 'gold_001', n: 5 }]);
    w.ev(b, 'MailList');
    const box = w.sent.find((s) => s.event === 'MailBox')!.body as { mails: { id: number; from: string; items: Item[] }[] };
    assert.equal(box.mails.length, 1);
    assert.equal(box.mails[0]!.from, 'P1');
    const id = String(box.mails[0]!.id);
    w.ev(b, 'MailCollect', { id });
    assert.equal(w.result()?.ok, true, JSON.stringify(w.result()));
    // The DUPE ATTEMPT: the same collect again (a second tab, a replay after a lost answer).
    w.ev(b, 'MailCollect', { id });
    assert.equal(w.result()?.ok, false);
    assert.equal(w.inv('c2').get('iron_dagger'), 1);
    assert.equal(w.inv('c2').get('gold_001'), 105);
    assert.equal(b.serverCredited?.get('iron_dagger'), 1, "the client's acquisition report of it is absorbed (OT3-673)");
    // CRASH right after the collect.
  }
  assert.deepEqual([...onDisk(dir, 'c2')].sort(), [['gold_001', 105], ['iron_dagger', 1]]);
  {
    const w = boot(dir, { online: [b] });
    await w.store.get('c2'); // the login's load
    const m = w.mailStore.inbox('c2')[0]!;
    assert.equal(m.escrow, undefined, 'the letter is empty on disk too');
    w.ev(b, 'MailCollect', { id: String(m.id) });
    assert.equal(w.result()?.detail, 'empty');
    assert.equal(w.inv('c2').get('iron_dagger'), 1, 'a collect after the restart credits nothing more');
    // World total of the dagger and gold: 2 daggers, 305 gold, before and after.
    const c1 = onDisk(dir, 'c1'), c2 = onDisk(dir, 'c2');
    assert.equal((c1.get('iron_dagger') ?? 0) + (c2.get('iron_dagger') ?? 0), 2);
    assert.equal((c1.get('gold_001') ?? 0) + (c2.get('gold_001') ?? 0), 305);
  }
});

test('a commit that fails mid-transaction lands neither side and puts the pack back', (t) => {
  const dir = tmpDataDir(t);
  const a = player(1);
  const w = boot(dir, { online: [a] });
  seed(w.store, 'c1', [{ id: 'gold_001', n: 50 }]);
  // The crash between the doc write and the letter: the letter's insert throws inside the commit.
  const r = w.trades.escrowOut(a, [{ id: 'gold_001', n: 20 }], 'c2', 'P2', () => { throw new Error('disk gone'); });
  assert.deepEqual(r, { ok: false, why: 'failed' });
  assert.equal(w.inv('c1').get('gold_001'), 50, 'the pack in memory is whole again');
  assert.equal(onDisk(dir, 'c1').get('gold_001'), 50, 'and on disk');
  assert.equal(w.mailStore.inbox('c2').length, 0, 'no letter');
  assert.equal(w.sent.some((s) => s.event === 'TradeApply'), false, 'the client is told nothing');
  // The collect side: the letter is emptied by another process between the read and the commit.
  w.ev(a, 'MailSend', { name: 'P2', payload: payload({ gold: 20 }) });
  const id = w.mailStore.inbox('c2')[0]!.id;
  const b = player(2);
  seed(w.store, 'c2', []);
  const load = w.mailStore.get(id)!.escrow!;
  w.mailStore.takeEscrow(w.store.database, id, 'c2'); // the other process got there first
  const ok = w.trades.escrowIn(b, load, id, 'P1', () => w.mailStore.takeEscrow(w.store.database, id, 'c2'));
  assert.equal(ok, false);
  assert.equal(w.inv('c2').get('gold_001'), undefined, 'nothing credited');
  assert.equal(onDisk(dir, 'c2').get('gold_001'), undefined);
});

test('only what the server-held pack covers; bound and quest items are refused', (t) => {
  const dir = tmpDataDir(t);
  const a = player(1);
  const w = boot(dir, { online: [a], bound: new Set(['bk_a1_1_caiuspackage']) });
  seed(w.store, 'c1', [{ id: 'gold_001', n: 10 }, { id: 'bk_a1_1_caiuspackage', n: 1 }]);
  w.ev(a, 'MailSend', { name: 'P2', payload: payload({ gold: 11 }) });
  assert.equal(w.result()?.detail, 'not_held:gold_001');
  w.ev(a, 'MailSend', { name: 'P2', payload: payload({ items: [{ id: 'bk_a1_1_caiuspackage', n: 1 }] }) });
  assert.equal(w.result()?.detail, 'bound:bk_a1_1_caiuspackage');
  w.ev(a, 'MailSend', { name: 'P1', payload: payload({ body: 'me' }) });
  assert.equal(w.result()?.detail, 'self');
  w.ev(a, 'MailSend', { name: 'P9', payload: payload({ body: 'hi' }) });
  assert.equal(w.result()?.detail, 'no_such_player', 'a block is not announced');
  w.ev(a, 'MailSend', { name: 'nobody', payload: payload({ body: 'hi' }) });
  assert.equal(w.result()?.detail, 'no_such_player');
  assert.equal(w.inv('c1').get('gold_001'), 10);
  assert.equal(w.mailStore.inbox('c2').length, 0);
});

test('a doc that cannot be written now (a character in creation) fails the whole send: no letter without its doc', (t) => {
  const dir = tmpDataDir(t);
  const a = player(1);
  const w = boot(dir, { online: [a] });
  seed(w.store, 'c1', [{ id: 'gold_001', n: 30 }]);
  w.store.suppressSaves('c1');
  w.ev(a, 'MailSend', { name: 'P2', payload: payload({ gold: 10 }) });
  assert.equal(w.result()?.detail, 'failed');
  assert.equal(w.mailStore.inbox('c2').length, 0);
  assert.equal(w.inv('c1').get('gold_001'), 30);
  assert.equal(onDisk(dir, 'c1').get('gold_001'), 30);
});

test('mailbox cap and send rate; text-only letters; delete only an empty letter', (t) => {
  const dir = tmpDataDir(t);
  const a = player(1), b = player(2);
  const w = boot(dir, { online: [a, b], cfg: { mailboxCap: 2, sendsPerHour: 3 } });
  seed(w.store, 'c1', [{ id: 'gold_001', n: 10 }]);
  w.ev(a, 'MailSend', { name: 'P2', payload: payload({ body: 'one' }) });
  w.ev(a, 'MailSend', { name: 'P2', payload: payload({ body: 'two', gold: 1 }) });
  assert.equal(w.result()?.ok, true);
  assert.equal(w.sent.filter((s) => s.to === 'c2' && s.event === 'MailBox').length, 2, 'an online recipient hears of each letter');
  w.ev(a, 'MailSend', { name: 'P2', payload: payload({ body: 'three', gold: 1 }) });
  assert.equal(w.result()?.detail, 'mailbox_full');
  assert.equal(w.inv('c1').get('gold_001'), 9, 'a refused letter takes nothing');
  const [withGold, plain] = w.mailStore.inbox('c2');
  w.ev(b, 'MailDelete', { id: String(withGold!.id) });
  assert.equal(w.result()?.detail, 'has_items', 'a letter holding items is not thrown away');
  w.ev(b, 'MailDelete', { id: String(plain!.id) });
  assert.equal(w.result()?.ok, true);
  w.ev(a, 'MailSend', { name: 'P3', payload: payload({ body: 'x' }) });
  w.ev(a, 'MailSend', { name: 'P3', payload: payload({ body: 'y' }) });
  assert.equal(w.result()?.detail, 'rate');
});

test('expiry sends the items back to the sender as a letter; the sender collects them', (t) => {
  const dir = tmpDataDir(t);
  const a = player(1), b = player(2);
  const clock = { t: 1_000 };
  const w = boot(dir, { online: [a], clock });
  seed(w.store, 'c1', [{ id: 'gold_001', n: 100 }]);
  w.ev(a, 'MailSend', { name: 'P2', payload: payload({ body: 'no answer', gold: 40 }) });
  w.ev(a, 'MailSend', { name: 'P2', payload: payload({ body: 'just words' }) });
  clock.t += CFG.expiryMs + 1;
  w.mail.sweep();
  assert.equal(w.mailStore.inbox('c2').length, 0, "the recipient's box is empty: the words deleted, the gold sent back");
  const back = w.mailStore.inbox('c1');
  assert.equal(back.length, 1);
  assert.equal(back[0]!.returned, true);
  assert.equal(back[0]!.expiresAt, undefined, 'a returned letter never expires again');
  assert.ok(w.sent.some((s) => s.to === 'c1' && s.event === 'MailBox'), 'the online sender hears of it');
  clock.t += 10 * CFG.expiryMs;
  w.mail.sweep();
  assert.equal(w.mailStore.inbox('c1').length, 1, 'still there');
  w.ev(a, 'MailCollect', { id: String(back[0]!.id) });
  assert.equal(w.inv('c1').get('gold_001'), 100);
  // A recipient may send one back unopened, once.
  w.ev(a, 'MailSend', { name: 'P2', payload: payload({ gold: 5 }) });
  const id = String(w.mailStore.inbox('c2')[0]!.id);
  w.ev(b, 'MailReturn', { id });
  assert.equal(w.result()?.ok, true);
  w.ev(b, 'MailReturn', { id });
  assert.equal(w.result()?.ok, false);
  w.ev(b, 'MailCollect', { id });
  assert.equal(w.result()?.ok, false, 'the recipient can no longer take what they sent back');
});

test('item states and stolen marks travel inside the letter', (t) => {
  const dir = tmpDataDir(t);
  const a = player(1), b = player(2);
  const w = boot(dir, { online: [a, b] });
  w.store.batch(() => w.store.update('c1', (d) => {
    d.inventory = [{ id: 'iron_longsword', n: 2 }];
    d.itemStates = { iron_longsword: [{ n: 1, condition: 37 }, { n: 1 }] };
    d.stolen = [{ item: 'iron_longsword', owner: 'fargoth', count: 1 }];
  }, 'now'));
  seed(w.store, 'c2', []);
  w.ev(a, 'MailSend', { name: 'P2', payload: payload({ items: [{ id: 'iron_longsword', n: 1 }] }) });
  const m = w.mailStore.inbox('c2')[0]!;
  assert.deepEqual(m.escrow?.states, { iron_longsword: [{ n: 1, condition: 37 }] });
  assert.equal(m.escrow?.stolen?.[0]?.owner, 'fargoth');
  assert.deepEqual(w.store.getCached('c1')!.itemStates, { iron_longsword: [{ n: 1 }] });
  assert.equal(w.store.getCached('c1')!.stolen, undefined);
  w.ev(b, 'MailCollect', { id: String(m.id) });
  assert.equal(w.store.getCached('c2')!.itemStates?.['iron_longsword']?.[0]?.condition, 37, 'not a repair');
  assert.equal(w.store.getCached('c2')!.stolen?.[0]?.owner, 'fargoth', 'not a laundry');
  const apply = w.sent.filter((s) => s.to === 'c2' && s.event === 'TradeApply').at(-1)!.body;
  assert.deepEqual(apply.add, [{ id: 'iron_longsword', n: 1 }]);
  assert.ok(apply.states && apply.stolen);
});

test('393: a letter carries the spare copy with its own wear, not that of the one in hand', (t) => {
  const a = player(1), w = boot(tmpDataDir(t), { online: [a] });
  w.store.batch(() => w.store.update('c1', (d) => {
    d.inventory = [{ id: 'iron_longsword', n: 2 }];
    d.itemStates = { iron_longsword: [{ n: 1, condition: 37 }, { n: 1, condition: 800 }] };
  }, 'now'));
  const worn = new Map([[1, new Map<string, unknown>([['id', 'iron_longsword'], ['n', 1], ['condition', 37]])]]);
  w.mail.handleEvent(a, 'MailSend', new Map<string, unknown>([['name', 'P2'], ['worn', worn],
    ['payload', payload({ items: [{ id: 'iron_longsword', n: 1 }] })]]) as never);
  assert.deepEqual(w.mailStore.inbox('c2')[0]!.escrow?.states, { iron_longsword: [{ n: 1, condition: 800 }] });
  assert.deepEqual(w.store.getCached('c1')!.itemStates, { iron_longsword: [{ n: 1, condition: 37 }] });
});

test('off by default: every op answers disabled and nothing moves', (t) => {
  const dir = tmpDataDir(t);
  const a = player(1);
  const w = boot(dir, { online: [a], cfg: { enabled: false } });
  seed(w.store, 'c1', [{ id: 'gold_001', n: 10 }]);
  w.ev(a, 'MailSend', { name: 'P2', payload: payload({ gold: 5 }) });
  assert.deepEqual(w.result(), { op: 'Send', ok: false, detail: 'disabled' });
  assert.equal(w.inv('c1').get('gold_001'), 10);
  assert.equal(w.mail.handleEvent(a, 'TradeOffer', new Map()), false, 'not a mail event');
});

test('departures.rebuild after a crash: a mail send is a departure, a collect an arrival', () => {
  const now = Date.now();
  const d = new (departures.constructor as new () => typeof departures)();
  d.rebuild([
    { id: 0, ts: now - 1000, reason: 'mail: send 7', a: { char: 'c1', gave: [{ id: 'gold_001', n: 40 }] }, b: { char: 'mail:7', gave: [] } },
    { id: 0, ts: now - 900, reason: 'mail: send 8', a: { char: 'c2', gave: [{ id: 'iron_dagger', n: 1 }] }, b: { char: 'mail:8', gave: [] } },
    { id: 0, ts: now - 500, reason: 'mail: collect 8', a: { char: 'mail:8', gave: [{ id: 'iron_dagger', n: 1 }] }, b: { char: 'c2', gave: [] } },
  ], now);
  assert.equal(d.outstanding({ charId: 'c1' } as Player, 'gold_001', now), 40);
  assert.equal(d.outstanding({ charId: 'c2' } as Player, 'iron_dagger', now), 0, 'a returned letter collected nets it off');
});

test('erasing a character: someone else\'s items in letters to them go back, their words go', async (t) => {
  const dir = tmpDataDir(t);
  const a = player(1), b = player(2);
  const w = boot(dir, { online: [a, b] });
  seed(w.store, 'c1', [{ id: 'gold_001', n: 10 }]);
  seed(w.store, 'c2', [{ id: 'gold_001', n: 10 }]);
  w.ev(a, 'MailSend', { name: 'P2', payload: payload({ body: 'gold for you', gold: 4 }) });
  w.ev(a, 'MailSend', { name: 'P2', payload: payload({ body: 'just words' }) });
  w.ev(b, 'MailSend', { name: 'P1', payload: payload({ body: 'my secret', gold: 3 }) });
  await w.store.erase('c2');
  assert.equal(w.mailStore.inbox('c2').length, 0, 'their mailbox is gone');
  const box = w.mailStore.inbox('c1');
  const back = box.find((m) => m.returned)!, theirs = box.find((m) => !m.returned)!;
  assert.deepEqual(back.escrow?.items, [{ id: 'gold_001', n: 4 }], "A's gold came back to A");
  assert.equal(theirs.body, '', 'what the erased character wrote is gone');
  assert.equal(theirs.fromName, '(deleted)');
  assert.deepEqual(theirs.escrow?.items, [{ id: 'gold_001', n: 3 }], 'the items they sent stay the recipient\'s');
});

// Finding 320: a letter is shown on another player's page, so its subject and body follow the chat
// rules (OT3-278): no bidi overrides, isolates, zero-width spaces or C1 controls, and the subject is
// one line. The body keeps its line breaks.
test('parseDraft: bidi overrides, zero-width and C1 controls are stripped; the subject is one line', () => {
  const d = parseDraft(payload({ subject: 'gift\nFrom: Staff ‮exe.lol', body: 'line one\nline​ two\u0085⁦x⁩' }), 200);
  assert.ok(typeof d !== 'string');
  assert.equal(d.subject, 'gift From: Staff exe.lol');
  assert.equal(d.body, 'line one\nline twox');
});

// Finding 391: a letter whose sender's character was erased, left unclaimed, went "back to its
// sender" at expiry: to_char became the erased character's id, and the items sat in a mailbox no
// one can open. The items are the recipient's (eraseCharMail), so the letter no longer expires.
test('finding 391: an unclaimed letter from an erased character never expires back to the ghost', async (t) => {
  const dir = tmpDataDir(t);
  const a = player(1), b = player(2);
  const clock = { t: 1_000 };
  const w = boot(dir, { online: [a, b], clock });
  seed(w.store, 'c1', []);
  seed(w.store, 'c2', [{ id: 'gold_001', n: 10 }]);
  w.ev(b, 'MailSend', { name: 'P1', payload: payload({ body: 'for you', gold: 3 }) });
  await w.store.erase('c2');
  clock.t += 10 * CFG.expiryMs;
  w.mail.sweep();
  assert.equal(w.mailStore.inbox('c2').length, 0, 'nothing went to the erased character');
  const box = w.mailStore.inbox('c1');
  assert.equal(box.length, 1, 'the letter is still in the recipient\'s box');
  assert.equal(box[0]!.expiresAt, undefined, 'and no longer expires');
  w.ev(a, 'MailCollect', { id: String(box[0]!.id) });
  assert.equal(w.inv('c1').get('gold_001'), 3);
});

test('finding 391: a letter already erased before the fix (from "(deleted)") is not returned at expiry', (t) => {
  const dir = tmpDataDir(t);
  const a = player(1);
  const clock = { t: 1_000 };
  const w = boot(dir, { online: [a], clock });
  seed(w.store, 'c1', []);
  seed(w.store, 'c2', [{ id: 'gold_001', n: 10 }]);
  w.ev(player(2), 'MailSend', { name: 'P1', payload: payload({ gold: 2 }) });
  w.store.database.prepare("UPDATE mail SET from_name = '(deleted)', from_char = 'gone'").run();
  clock.t += 10 * CFG.expiryMs;
  w.mail.sweep();
  const box = w.mailStore.inbox('c1');
  assert.equal(box.length, 1, 'kept by the recipient');
  assert.equal(box[0]!.expiresAt, undefined);
  assert.equal(w.mailStore.inbox('gone').length, 0);
});

// OT3-1063 finding 1792: ONE STRANGER FILLS NOBODY'S MAILBOX. Fifty letters, twenty an hour: after three hours nobody else
// could write to that character, until each letter had been thrown away by hand.
test('finding 1792: a stranger may have five letters in a mailbox, a friend as many as fit', () => {
  const one = player(1), two = player(2), three = player(3), four = player(4);
  const w = boot(tmpDataDir(), { cfg: { mailboxCap: 20 }, friends: (a, b) => [a, b].sort().join() === 'a1,a3',
    charsOf: (a) => a === 'a2' ? ['c2', 'c4'] : [`c${a.slice(1)}`] }); // P2 and P4 are two characters of one account
  four.accountKey = 'a2';
  const write = (from: Player, n: number) => { let ok = 0; for (let i = 0; i < n; i++) { w.ev(from, 'MailSend', { name: 'P1', payload: payload({ subject: `no. ${i}`, body: 'x' }) }); if (w.result()?.ok) ok++; } return ok; };
  assert.equal(write(two, 8), 5, 'a stranger');
  assert.equal(w.result()?.detail, 'mailbox_full');
  assert.equal(write(four, 2), 0, 'nor with a second character');
  assert.equal(write(three, 8), 8, 'a friend');
  const id = w.mailStore.inbox('c1', 50).find((m) => m.fromChar === 'c2')!.id;
  w.ev(one, 'MailDelete', { id: String(id) });
  assert.equal(write(four, 2), 1, 'thrown away: there is room for one again');
});
