// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2245: what one bot of bots/swarm.ts did, and whether that is what the server holds for it afterwards: nothing
// lost, nothing twice, nothing of a stranger's. Pure bookkeeping (test/swarmledger.test.ts); the bench fills it.

/** What a fresh login gives the character back. */
export interface Held { journal: Record<string, number>; log: { q: string; i: number }[]; globals: Record<string, number>; kills: Record<string, number>; gold: number | undefined }

/** Names the bench made up, so that anything of the kind can be told from the game's own. */
export const GLOBAL_PREFIX = 'swarm_', FOE_PREFIX = 'swarm_foe_';

export class Ledger {
  /** The party: who may hand this character a quest stage or a kill. */
  mates: Ledger[] = [];
  private readonly base = new Map<string, number>();
  private readonly baseLog = new Map<string, number>();
  private readonly best = new Map<string, number>();
  private readonly wrote = new Map<string, number>();
  /** What each quest stood at before its last write. */
  private readonly before = new Map<string, number>();
  private readonly globals = new Map<string, number>();
  private readonly foes = new Set<string>();
  private readonly counted = new Map<string, number>();
  /** Undefined: a trade was cut off by the crash, so only the party's sum is known. */
  gold: number | undefined;
  /** What was wrong already while it happened. */
  readonly faults: string[] = [];
  constructor(readonly name: string, gold: number) { this.gold = gold; }

  /** The journal the character came with. */
  start(journal: Record<string, number>, log: { q: string; i: number }[]): void {
    for (const [q, i] of Object.entries(journal)) this.base.set(q.toLowerCase(), i);
    for (const e of log) { const k = key(e.q, e.i); this.baseLog.set(k, (this.baseLog.get(k) ?? 0) + 1); }
  }
  write(q: string, i: number): void {
    this.before.set(q.toLowerCase(), this.want(q) ?? 0);
    this.wrote.set(key(q, i), (this.wrote.get(key(q, i)) ?? 0) + 1);
    this.raise(q, i);
  }
  global(name: string, value: number): void { this.globals.set(name.toLowerCase(), value); }
  fight(foe: string): void { this.foes.add(foe.toLowerCase()); }
  /** The server sent this character a stage it did not write itself. */
  heardStage(q: string, i: number): void {
    if (this.wrote.has(key(q, i)) || this.want(q) === i) return;
    if (this.fromParty(q, i)) this.raise(q, i);
    else this.faults.push(`STRANGER ${this.name}: was sent ${q} ${i}, which nobody in the party wrote`);
  }
  /** The server refused what this character wrote and said where the quest stands (JournalEntry `regress`, 0: never begun): as before that write, or a stage is lost. */
  takenBack(q: string, i: number): void {
    const n = q.toLowerCase(), had = this.before.get(n);
    if (had === undefined || i < had) { this.faults.push(`LOST ${this.name}: ${n} was taken back to ${i}, had ${this.want(q) ?? 'nothing'}`); return; }
    if (i > 0) this.best.set(n, i); else this.best.delete(n);
  }
  heardGlobal(name: string, value: number): void {
    const n = name.toLowerCase();
    if (n.startsWith(GLOBAL_PREFIX) && !this.globals.has(n)) this.faults.push(`STRANGER ${this.name}: was sent the global ${n} = ${value}`);
  }
  heardKill(foe: string, count: number): void {
    const f = foe.toLowerCase();
    if (!f.startsWith(FOE_PREFIX)) return;
    const n = (this.counted.get(f) ?? 0) + 1;
    this.counted.set(f, n);
    if (count > 1) this.faults.push(`DOUBLED ${this.name}: ${f} counts as ${count} kills`);
    if (!this.fought(f)) this.faults.push(`STRANGER ${this.name}: was given the kill of ${f}`);
  }
  get killsHeard(): number { return this.counted.size; }

  /** `deaths`: the foes that did die (the peer said so). `lateDeaths`: too close to a crash to have been written. */
  check(held: Held, deaths: ReadonlySet<string>, lateDeaths: ReadonlySet<string> = new Set()): string[] {
    const out = [...this.faults], who = this.name;
    const journal = new Map(Object.entries(held.journal).map(([q, i]) => [q.toLowerCase(), i]));
    for (const q of new Set([...this.base.keys(), ...this.best.keys()])) {
      const want = this.want(q)!, have = journal.get(q);
      if (have === undefined || have < want) out.push(`LOST ${who}: journal ${q} is ${have ?? 'missing'}, wrote or was given ${want}`);
    }
    for (const [q, have] of journal) if (have > (this.want(q) ?? -1) && !this.fromParty(q, have)) out.push(`STRANGER ${who}: journal ${q} is ${have}, had ${this.want(q) ?? 'nothing'}`);
    const log = new Map<string, number>();
    for (const e of held.log) log.set(key(e.q, e.i), (log.get(key(e.q, e.i)) ?? 0) + 1);
    for (const [k, n] of log) {
      const may = (this.baseLog.get(k) ?? 0) + Math.max(this.wrote.get(k) ?? 0, this.mates.some((m) => m.wrote.has(k)) ? 1 : 0);
      if (n > Math.max(1, may)) out.push(`DOUBLED ${who}: ${n} entries of ${k} in the journal, expected ${may}`);
    }
    const globals = new Map(Object.entries(held.globals).map(([n, v]) => [n.toLowerCase(), v]));
    for (const [n, v] of this.globals) if (globals.get(n) !== v) out.push(`LOST ${who}: global ${n} is ${globals.get(n) ?? 'missing'}, set ${v}`);
    for (const n of globals.keys()) if (n.startsWith(GLOBAL_PREFIX) && !this.globals.has(n)) out.push(`STRANGER ${who}: holds the global ${n}`);
    const kills = new Map(Object.entries(held.kills).map(([f, n]) => [f.toLowerCase(), n]));
    for (const f of this.foes) if (deaths.has(f) && !lateDeaths.has(f) && !kills.has(f)) out.push(`LOST ${who}: the kill of ${f} (${this.counted.has(f) ? 'it was counted when it happened' : 'it was never counted'})`);
    for (const [f, n] of kills) {
      if (!f.startsWith(FOE_PREFIX)) continue;
      if (n > 1) out.push(`DOUBLED ${who}: ${f} counts as ${n} kills`);
      if (!this.fought(f)) out.push(`STRANGER ${who}: holds the kill of ${f}`);
    }
    if (this.gold !== undefined && held.gold !== this.gold) out.push(`GOLD ${who}: the record has ${held.gold ?? 'none'}, the purse ${this.gold}`);
    return [...new Set(out)];
  }

  private want(q: string): number | undefined {
    const a = this.base.get(q.toLowerCase()), b = this.best.get(q.toLowerCase());
    return a === undefined ? b : b === undefined ? a : Math.max(a, b);
  }
  private raise(q: string, i: number): void { if (i > (this.best.get(q.toLowerCase()) ?? -1)) this.best.set(q.toLowerCase(), i); }
  private fromParty(q: string, i: number): boolean { return this.mates.some((m) => m.wrote.has(key(q, i))); }
  private fought(f: string): boolean { return this.foes.has(f) || this.mates.some((m) => m.foes.has(f)); }
}
const key = (q: string, i: number): string => `${q.toLowerCase()}:${i}`;
