// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// FRIENDS DIVIDE THE WORK: every plan of the quest model (questmodel.ts), but nothing a step asks for is found by whoever hands it in.
// A friend of theirs has it and hands it over, on the real server, by one road after the other: a trade; the ground; the ground with a stranger
// who takes it first and trades it on; a letter. What the server says is bound is refused on every road and stays with the friend.
//
//   npx tsx bots/questhands.ts --data-dir <Data Files> --tables <build-tables.sh output> --out <dir> [--built plans.json] [--filter <regex>] [--minutes 40]
//     [--party]   the friend is in the party (then a step may be credited to them); without it they are strangers
//     [--both]    the friend keeps one of their own
//     [--step]    (with --party) the friend stands at the same step of the quest and has given theirs away: are they credited, and what are they given?
//     [--more]    whoever hands in has one more of it than the quest asks for (theirs and the friend's)
//
// Judged after every handing over: who has it on the server's record, and that there is not one more or less of it than before. After the
// plan: the pack of the one who played it (what the engine would hold against the record), the friend's journal, the new login.
import * as fs from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { loadLibs, ModelClient, openWorld, playMode, type Plan, type World } from './questmodel';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
type Row = Record<string, unknown>;
type Hand = Any; // a ModelClient, its private parts too
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const ROADS = ['trade', 'ground', 'stranger', 'letter'] as const; // a letter goes to a friend or somebody of the party only
export type Road = (typeof ROADS)[number];

export class Hands {
  readonly faults: string[] = [];
  readonly done: Record<string, number> = {};
  readonly bound = new Map<string, number>();
  readonly ids = new Set<string>();
  private readonly two = new Set<string>();
  private op = 5000;
  private turn = 0;
  private readonly friends = new Map<string, Promise<{ friend: Hand; other: Hand }>>();
  constructor(private readonly w: World, private readonly o: { party: boolean; both: boolean; more?: boolean; step?: boolean }) {}

  /** What the server has written down of this one's pack. */
  kept(c: Hand, id: string): number { const doc = this.w.server.playerStore.getCached(c.charId) as { inventory?: { id: string; n: number }[] } | undefined; return (doc?.inventory ?? []).filter((i) => lc(i.id) === id).reduce((a, i) => a + i.n, 0); }
  private async until(ok: () => boolean, ms = 6_000): Promise<boolean> { for (const t = Date.now() + ms; !ok();) { if (Date.now() > t) return false; await nap(5); } return true; }
  /** The next event of this name; `send` comes after the ear is there. */
  private async hear(c: Hand, name: string, send: () => void, fits: (v: Row) => boolean = () => true, ms = 6_000): Promise<Row | null> {
    let got: Row | null = null;
    const was = c.ears ??= new Set<(n: string, v: Row) => void>();
    const ear = (n: string, v: Row): void => { if (!got && n === name && fits(v)) got = v; };
    was.add(ear);
    send();
    await this.until(() => got !== null, ms);
    was.delete(ear);
    return got;
  }
  wire(c: Hand): void {
    const on = c.on.bind(c);
    c.on = (name: string, v: Row): void => {
      on(name, v);
      if (name === 'TradeApply') { // the engine does what the server says, and tells it so
        for (const i of (v['remove'] ?? []) as Row[]) c.me.items[lc(i['id'])] = Math.max(0, (c.me.items[lc(i['id'])] ?? 0) - Number(i['n']));
        for (const i of (v['add'] ?? []) as Row[]) c.me.items[lc(i['id'])] = (c.me.items[lc(i['id'])] ?? 0) + Number(i['n']);
        c.tc.sendEvent('TradeApplied', { id: v['id'], short: [] });
        c.applied = (c.applied ?? 0) + 1;
        c.again = Date.now() + 3_500; // finding 1118: the pack once more, when the server listens again
        setTimeout(() => { if (!c.closed && !c.tc.isClosed && Date.now() >= c.again - 5) this.declare(c); }, 3_500);
      }
      for (const e of c.ears ?? []) e(name, v);
    };
  }
  private declare(c: Hand): void { c.tc.sendEvent('PlayerInventory', { items: Object.entries(c.me.items as Record<string, number>).filter(([, k]) => k > 0).map(([i, k]) => ({ id: i, n: k })), itemStates: {}, isrc: 1 }); }

  private playing(c: Hand): { quest: string; stage: number } | null { const p = c.playing; return p?.step.stage === undefined ? null : { quest: lc(p.plan.quest ?? p.plan.id), stage: p.step.stage as number }; }
  /** For 2.5 s after a trade the server does not listen to what these pages declare. */
  private async heard(...who: Hand[]): Promise<void> { for (const x of who) { await this.until(() => (this.w.server.roster.get(x.playerId)?.tradeHoldUntil ?? 0) <= Date.now(), 25_000); this.declare(x); } }
  /** When all is played: every pack as the page holds it, and nothing in a friend's journal that is not their own. */
  async end(): Promise<void> {
    for (const [name, f] of this.friends) {
      const { friend, other } = await f;
      await this.heard(friend, other);
      for (const s of this.steps) if (s.c.name === name) this.judge(s.c);
      for (const x of [friend, other]) {
        const doc = this.w.server.playerStore.getCached(x.charId) as { inventory?: { id: string; n: number }[] } | undefined, page = Object.entries(x.me.items as Record<string, number>).filter(([, n]) => n > 0);
        await this.until(() => page.every(([id, n]) => this.kept(x, id) === n));
        for (const [id, n] of page) if (this.kept(x, id) !== n) this.faults.push(`end ${x.name}: ${id} page ${n} record ${this.kept(x, id)}`);
        for (const i of doc?.inventory ?? []) if (this.ids.has(lc(i.id)) && !x.me.items[lc(i.id)]) this.faults.push(`end ${x.name}: ${i.id} x${i.n} on the record only`);
        const j = Object.entries(x.me.journal as Record<string, number>);
        if (j.length && !this.o.step) this.credits.push(`${name} -> ${x.name}: ${j.map(([q, n]) => `${q} ${n}`).join(', ')}`);
      }
    }
  }
  readonly credits: string[] = [];
  /** `friend quest stage` -> what the server said about handing the step on. */
  readonly why = new Map<string, string[]>();

  async company(c: Hand): Promise<{ friend: Hand; other: Hand }> {
    let f = this.friends.get(c.name);
    if (!f) this.friends.set(c.name, f = (async () => {
      const friend: Hand = await ModelClient.join(this.w, `${c.name}f`), other: Hand = await ModelClient.join(this.w, `${c.name}s`);
      for (const x of [c, friend, other]) {
        this.wire(x);
        const accounts = this.w.server.accounts;
        accounts.nameCharacter((await accounts.get(this.w.server.roster.get(x.playerId)!.accountKey))!, x.charId, this.w.server.roster.get(x.playerId)!.name); // made in character creation: a letter finds them
      }
      if (this.o.party) {
        const acct = (x: Hand): string => this.w.server.roster.get(x.playerId)!.accountKey;
        await this.hear(c, 'SocialResult', () => c.tc.sendEvent('PartyInvite', { acct: acct(friend) }));
        const r = await this.hear(friend, 'SocialResult', () => friend.tc.sendEvent('PartyAccept', { acct: acct(c) }));
        if (r?.['ok'] !== true) this.faults.push(`${c.name}: no party: ${JSON.stringify(r)}`);
      }
      return { friend, other };
    })());
    return f;
  }

  async trade(a: Hand, b: Hand, id: string, n: number): Promise<string> {
    const at = [a.applied ?? 0, b.applied ?? 0], name = (x: Hand): string => this.w.server.roster.get(x.playerId)!.name;
    if (!await this.hear(b, 'TradeAsk', () => a.tc.sendEvent('TradeRequest', { name: name(b) }))) return 'no TradeAsk';
    if (!await this.hear(a, 'TradeState', () => b.tc.sendEvent('TradeAccept', { name: name(a) }))) return 'no trade opened';
    let why = '';
    const ear = (nm: string, v: Row): void => { if (/Trade(Error|Refused|Fail|Result|Notice|End)/.test(nm)) why ||= `${nm} ${JSON.stringify(v)}`; };
    (a.ears ??= new Set()).add(ear);
    const shown = await this.hear(b, 'TradeState', () => a.tc.sendEvent('TradeOffer', { payload: JSON.stringify([{ id, n }]) }), (v) => JSON.stringify(v).includes(JSON.stringify(id)), 1_500);
    if (!shown) { a.tc.sendEvent('TradeCancel', {}); a.ears.delete(ear); await nap(50); return why || 'the offer was not shown'; }
    for (const x of [a, b, a, b]) { x.tc.sendEvent('TradeConfirm', {}); await nap(25); }
    const ok = await this.until(() => (a.applied ?? 0) > at[0]! && (b.applied ?? 0) > at[1]!);
    a.ears.delete(ear);
    return ok ? '' : why || 'the trade never closed';
  }
  async lay(a: Hand, id: string, n: number): Promise<number | string> {
    const tempId = ++this.op, said = async (): Promise<Row | null> => {
      let got: Row | null = null;
      const ear = (nm: string, v: Row): void => { if ((nm === 'ObjectSpawnAck' || nm === 'ObjectSpawnRefused') && v['tempId'] === tempId) got = v; };
      (a.ears ??= new Set()).add(ear);
      a.tc.sendEvent('ObjectSpawnRequest', { tempId, recordId: id, cellKey: a.cell, x: a.pos[0], y: a.pos[1], z: a.pos[2], rotZ: 0, count: n, fromInventory: true });
      await this.until(() => got !== null);
      a.ears.delete(ear);
      return got;
    };
    const r = await said();
    if (typeof r?.['netId'] !== 'number') return JSON.stringify(r);
    a.me.items[id] -= n;
    this.declare(a);
    return r['netId'] as number;
  }
  async lift(b: Hand, net: number, id: string, n: number): Promise<string> {
    const opId = ++this.op, r = await this.hear(b, 'ObjectTakeResult', () => b.tc.sendEvent('ObjectTakeRequest', { opId, cellKey: b.cell, net, itemId: id, n }), (v) => v['opId'] === opId);
    if (r?.['ok'] !== true) return JSON.stringify(r);
    b.me.items[id] = (b.me.items[id] ?? 0) + n;
    this.declare(b);
    return '';
  }
  async letter(a: Hand, b: Hand, id: string, n: number): Promise<string> {
    const at = [a.applied ?? 0, b.applied ?? 0], name = this.w.server.roster.get(b.playerId)!.name;
    const r = await this.hear(a, 'MailResult', () => a.tc.sendEvent('MailSend', { name, payload: JSON.stringify({ subject: 'yours', body: 'here', items: [{ id, n }], gold: 0 }) }));
    if (r?.['ok'] !== true) return JSON.stringify(r);
    await this.until(() => (a.applied ?? 0) > at[0]!);
    const box = await this.hear(b, 'MailBox', () => b.tc.sendEvent('MailList', {}), (v) => ((v['mails'] ?? []) as Row[]).some((m) => JSON.stringify(m).includes(JSON.stringify(id))));
    const m = ((box?.['mails'] ?? []) as Row[]).find((x) => JSON.stringify(x).includes(JSON.stringify(id)));
    if (!m) return 'the letter never came';
    b.tc.sendEvent('MailCollect', { id: String(m['id']) });
    return await this.until(() => (b.applied ?? 0) > at[1]!) ? '' : 'the letter was not emptied';
  }

  readonly steps: { key: string; quest: string; stage: number; c: Hand; friend: Hand; had: number; mine: Record<string, number>; theirs: Record<string, number>; got?: Record<string, number>; apart?: string }[] = [];
  /** --step: what the one who played it was given by the step that is over. */
  stepped(c: Hand): void { for (const s of this.steps) if (s.c === c && !s.got) { s.got = { ...c.me.gained }; if (c.cell !== s.friend.cell) s.apart = `the friend stayed in ${s.friend.cell}, it was done in ${c.cell}`; } }
  private readonly judged = new Set<unknown>();
  private judge(c: Hand): void {
    for (const s of this.steps) {
      if (s.c !== c || this.judged.has(s)) continue;
      this.judged.add(s);
      const diff = (a: Record<string, number>, b: Record<string, number>): string => Object.keys(a).filter((k) => !k.startsWith('gold_') && a[k]! > (b[k] ?? 0)).map((k) => `${k} x${a[k]! - (b[k] ?? 0)}`).sort().join(', ') || '-';
      const now = s.friend.me.journal[s.quest] ?? 0, mine = diff(s.got ?? c.me.gained, s.mine), theirs = diff(s.friend.me.gained, s.theirs);
      this.credits.push(`${now >= s.stage ? 'CREDITED' : 'NOT CREDITED'}${mine === theirs ? '' : ' OTHER GIFTS'} ${s.key}: ${s.had} -> ${s.stage}, friend at ${now}; given ${mine}; friend ${theirs}; ${(this.why.get(`${s.friend.name} ${s.key}`) ?? [s.had >= s.stage ? 'written before' : s.had === 0 ? 'the first word of the quest is each one\'s own' : `nothing said; the friend\'s record says ${JSON.stringify((this.w.server.playerStore.getCached(s.friend.charId) as Any)?.journal?.[s.quest])}, they are in ${String(this.w.server.roster.get(s.friend.playerId)?.cellKey)}, the other in ${String(this.w.server.roster.get(c.playerId)?.cellKey)}`]).join(', ')}${s.apart ? `; ${s.apart}` : ''}`);
    }
  }

  /** --more: also of what a line of the quest gave them, the friend has given theirs. */
  oneMore(c: Hand): void {
    if (this.o.more) for (const [id, n] of Object.entries(c.me.items as Record<string, number>)) if (n > 0 && !id.startsWith('gold_') && !this.two.has(`${c.name}|${id}`)) { this.two.add(`${c.name}|${id}`); c.addItem(id, 1); }
  }

  /** `n` of `id` come to `c` by a friend's hand. */
  async bring(c: Hand, id0: string, n: number, why: string): Promise<void> {
    const id = lc(id0);
    if (this.o.more && !this.two.has(`${c.name}|${id}`)) { this.two.add(`${c.name}|${id}`); await this.heard(c); c.addItem(id, 1); await this.until(() => this.kept(c, id) >= 1); }
    const { friend, other } = await this.company(c), roads = this.o.party ? 4 : 3, road = ROADS[this.turn++ % roads]!, where = `${why}: ${id} x${n} by ${road}`;
    for (const x of [friend, other]) await x.go(c.cell, c.pos);
    this.w.server.roster.get(friend.playerId)!.lastInputAt = Date.now(); // at the keyboard: nobody else is credited
    await this.heard(friend, other);
    if (this.o.step && this.playing(c)) {
      const { quest, stage } = this.playing(c)!, had = c.me.journal[quest] ?? 0, key = `${quest} ${stage}`;
      if (!this.steps.some((s) => s.c === c && s.key === key)) {
        this.judge(c);
        for (const [q, n] of Object.entries(c.me.journal as Record<string, number>)) friend.setStage(q, n, null);
        await nap(60);
        this.steps.push({ key, quest, stage, c, friend, had, mine: { ...c.me.gained }, theirs: { ...friend.me.gained } });
      }
    }
    if ((this.w.server.roster.get(c.playerId)?.tradeHoldUntil ?? 0) > Date.now()) await this.heard(c); // what was handed in a moment ago
    if (!await this.until(() => this.kept(c, id) === (c.me.items[id] ?? 0))) this.faults.push(`${where}: before it the page holds ${c.me.items[id] ?? 0}, the record ${this.kept(c, id)}`);
    const had = this.kept(c, id), spare = this.o.both ? n : 0;
    friend.addItem(id, n + spare);
    if (!await this.until(() => this.kept(friend, id) === friend.me.items[id])) this.faults.push(`${where}: the friend's own find is not on the record (${this.kept(friend, id)})`);
    const before = this.kept(friend, id), total = (): number => this.kept(c, id) + this.kept(friend, id) + this.kept(other, id), all = total();
    let r = '';
    if (road === 'trade') r = await this.trade(friend, c, id, n);
    else if (road === 'letter') r = await this.letter(friend, c, id, n);
    else {
      const net = await this.lay(friend, id, n);
      if (typeof net === 'string') r = net;
      else if (road === 'ground') r = await this.lift(c, net, id, n);
      else { r = await this.lift(other, net, id, n); await this.heard(other); await this.until(() => this.kept(other, id) >= n); if (!r) r = await this.trade(other, c, id, n); }
    }
    this.ids.add(id);
    const isBound = (this.w.server as Any).world.binding?.isBound?.(id) === true;
    if (r) {
      if (isBound) this.bound.set(id, (this.bound.get(id) ?? 0) + 1); else this.faults.push(`${where}: ${r}`);
      if (!await this.until(() => this.kept(friend, id) === before && this.kept(c, id) === had)) this.faults.push(`${where}: refused, and not all of it stayed: friend ${this.kept(friend, id)} of ${before}, ${this.kept(c, id)} of ${had}`);
      friend.addItem(id, -(n + spare));
      return c.addItem(id, n);
    }
    if (isBound) this.faults.push(`${where}: bound, and handed over all the same`);
    this.done[road] = (this.done[road] ?? 0) + 1;
    if (!await this.until(() => this.kept(c, id) === had + n && this.kept(friend, id) === before - n && total() === all)) this.faults.push(`${where}: ${this.kept(c, id)} (had ${had}), friend ${this.kept(friend, id)} of ${before}, all ${total()} of ${all}`);
    if (c.me.items[id] !== had + n) this.faults.push(`${where}: the page holds ${c.me.items[id]}, the record ${this.kept(c, id)}`);
  }
}

async function main(): Promise<void> {
  const { values: v } = parseArgs({ options: { 'data-dir': { type: 'string' }, tables: { type: 'string' }, out: { type: 'string' }, built: { type: 'string' }, filter: { type: 'string' }, minutes: { type: 'string', default: '40' }, seats: { type: 'string', default: '6' }, party: { type: 'boolean' }, both: { type: 'boolean' }, more: { type: 'boolean' }, step: { type: 'boolean' } } });
  if (!v['data-dir'] || !v.tables || !v.out) throw new Error('questhands: --data-dir <Data Files> --tables <build-tables.sh output> --out <dir>');
  const write = process.stdout.write.bind(process.stdout), say = (s: string): void => { write(s + '\n'); };
  fs.mkdirSync(v.out, { recursive: true });
  const log = fs.createWriteStream(join(v.out, 'server.log'));
  let said: ((e: Row) => void) | undefined;
  process.stdout.write = ((s: string, ...r: never[]) => { if (typeof s !== 'string' || !s.startsWith('{"ts"')) return write(s, ...r); if (s.includes('"quest.party_credit')) said?.(JSON.parse(s) as Row); if (/"level":"(?:warn|error)"/.test(s)) log.write(s); return true; }) as typeof process.stdout.write;
  const libs = await loadLibs(), files = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(v['data-dir']!, f));
  const built = v.built ? JSON.parse(fs.readFileSync(v.built, 'utf8')) : libs.plans.buildPlans(files, {});
  if (!v.built) fs.writeFileSync(join(v.out, 'plans.json'), JSON.stringify(built));
  const foot = libs.foot.footprints(built.plans, files), re = v.filter ? new RegExp(v.filter, 'i') : null;
  const asks = (p: Plan): boolean => p.steps.some((s) => ((s.seams ?? []) as Row[]).some((x) => x['k'] === 'item' && x['id'] !== 'gold_001'));
  const plans = (built.plans as Plan[]).filter((p) => (p as Any).class !== 'unplayable' && (re ? re.test(p.id) : asks(p)));
  const w = await openWorld(built.plans, v['data-dir'], v.tables, { libs, more: { mail: { enabled: true, mailboxCap: 400, expiryMs: 86_400_000, sendsPerHour: 1000, maxBodyChars: 1000 } } }), hands = new Hands(w, { party: v.party === true, both: v.both === true, more: v.more === true, step: v.step === true });
  said = (e) => { const k = `${String(e['to'] ?? `${String(e['from'])}f`)} ${lc(e['questId'])} ${String(e['index'])}`; hands.why.set(k, [...(hands.why.get(k) ?? []), String(e['event']).replace('quest.party_credit', '').replace(/^_/, '') || 'credited']); };
  const cmd = ModelClient.prototype.cmd as (t: string) => Promise<void>, mine = new Set<Hand>();
  ModelClient.prototype.cmd = async function (this: Hand, text: string): Promise<void> {
    const m = /^give:(?!gold_)(.+)$/i.exec(text) ?? /^mwscript:.*?:Player->AddItem,?\s*"?((?!gold_)[^",]+?)"?[\s,]+(\d+)\s*$/is.exec(text);
    if (!m) return cmd.call(this, text);
    mine.add(this);
    return hands.bring(this, m[1]!, Number(m[2] ?? 1), `${this.playing?.plan.id ?? '?'} ${this.playing?.step.stage ?? this.playing?.step.act ?? ''}`);
  };
  say(`PLANS ${plans.length}`);
  try {
    const r = await playMode(w, libs, { plans, cells: built.cells, foot, mode: 'solo', dir: v.out, seats: Number(v.seats), size: 10, minutes: Number(v.minutes), onStep: (c) => { hands.oneMore(c); hands.stepped(c); }, log: (s) => { if (/^MATRIX/.test(s)) say(s); } });
    await hands.end();
    const rep = libs.fast.report(plans, libs.fast.readResults(v.out, 'solo', { ...fs, join }), { mode: 'solo (questhands)' });
    fs.writeFileSync(join(v.out, 'report.md'), rep.text);
    say(`QUESTHANDS ${JSON.stringify(rep.totals)}; ${hands.ids.size} different things, handed over ${JSON.stringify(hands.done)}, ${hands.bound.size} bound ones refused ${[...hands.bound.values()].reduce((a, b) => a + b, 0)} times; faults ${hands.faults.length}; new logins that differ ${r.relogs.length}`);
    for (const f of [...hands.faults, ...r.crew.leaks.map((l: string) => `LEAK ${l}`), ...r.relogs.map((l) => `RELOG ${l}`), ...r.crew.failed.map((l: string) => `RUNNER ${l}`)]) say(`  ${f}`);
    for (const c of hands.credits) say(`  FRIEND ${c}`);
    say(`notes ${JSON.stringify([...w.notes].sort((a, b) => b[1] - a[1]).slice(0, 12))}`);
  } finally { await w.close(); }
}
main().then(() => process.exit(0), (e) => { process.stderr.write(`${String((e as Error).stack ?? e)}\n`); process.exit(1); });
