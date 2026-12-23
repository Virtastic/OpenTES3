// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: the wired half of the hostile replay (hostile.ts): a real server with the retail tables, a scripted
// sim peer, and players whose client reports what quests.lua and objects.lua report and rebuilds itself from the
// Welcome and the join's syncs, as a new page does. Not a test file: hostilereplay.test.ts uses it.
import { cpSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { startServer, type RunningServer } from '../src/server';
import type { Player } from '../src/core/players';
import type { JsLike } from '../src/proto/lser';
import { TestClient, tmpDataDir } from './helpers';
import { Body, PLAIN_FN, lineGives, run, stateOf, type Did, type HPlan, type OpenMenu, type PlanStep, type Seam, type Tools } from './hostile';

type Json = Record<string, unknown>;
const PEER_PASS = 'peer-secret-1';
/** The three retail masters as the live client numbers them. */
export const RETAIL_MANIFEST = [
  { name: 'builtin.omwscripts', size: 4321, idx: 0 }, { name: 'Morrowind.esm', size: 79837557, idx: 1 },
  { name: 'Tribunal.esm', size: 4554200, idx: 2 }, { name: 'Bloodmoon.esm', size: 9631798, idx: 3 }, { name: 'mp.omwscripts', size: 1234, idx: 4 },
];
const LOOK = { race: 'dark elf', head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', isMale: true, class: 'warrior', birthsign: 'the warrior' };
export const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

const fpF = (f: { rank: number; rep: number; out: boolean }): string => `${f.rank}|${f.rep}|${f.out}`;

export class HostileWorld {
  server!: RunningServer;
  peer!: TestClient;
  dataDir = tmpDataDir();
  private deaths = 0;
  private peerKnown = false;
  /** record id -> its placed refs a quest touches (phase-refs.json), as the wire names them. */
  readonly refs = new Map<string, { cell: string; key: string; index: number; file: number }[]>();
  constructor(readonly tools: Tools, readonly tablesDir: string, readonly config: Json = {}) {
    const json = (f: string): unknown => JSON.parse(readFileSync(join(tablesDir, f), 'utf8'));
    const writers = (json('phase-ref-effects.json') as { writers?: Record<string, string[]> }).writers ?? {}, own = new Map(Object.entries(writers).map(([k, v]) => [k.toLowerCase(), v]));
    lineGives.clear();
    for (const [q, row] of Object.entries(json('phase-quests.json') as Record<string, { items?: Record<string, Record<string, number>>; raises?: Record<string, { reputation?: number }> }>)) {
      for (const i of new Set([...Object.keys(row.items ?? {}), ...Object.keys(row.raises ?? {})])) {
        const k = `${q.toLowerCase()}:${i}`, w = own.get(k)?.filter((x) => x.length > 0) ?? [];
        lineGives.set(k, { lines: w.length ? w : [`stage:${k}`], items: Object.entries(row.items?.[i] ?? {}).filter(([id]) => !/^gold_/i.test(id)).map(([id, n]) => [id.toLowerCase(), n]), reputation: row.raises?.[i]?.reputation ?? 0 });
      }
    }
    for (const [cell, m] of Object.entries(JSON.parse(readFileSync(join(tablesDir, 'phase-refs.json'), 'utf8')) as Record<string, Record<string, { id: string }>>)) {
      for (const [k, r] of Object.entries(m)) {
        const [, index, file] = k.split(':');
        if (!this.refs.has(r.id)) this.refs.set(r.id, []);
        this.refs.get(r.id)!.push({ cell, key: `c:${index}:${Number(file) + 1}`, index: Number(index), file: Number(file) + 1 });
      }
    }
  }
  /** The one placed ref of a record, when there is just one. */
  refOf(id: string): { cell: string; key: string; index: number; file: number } | undefined { const r = this.refs.get(id); return r?.length === 1 ? r[0] : undefined; }

  async start(): Promise<void> {
    const saved = process.env.OMW_PHASE_TABLES;
    process.env.OMW_PHASE_TABLES = this.tablesDir;
    this.server = await startServer({ requireGameData: false, dataDir: this.dataDir, port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS, maxPlayers: 3000 }, limits: { harness: true, maxConnsPerIp: 10_000, loginPerMinPerIp: 1_000_000, trustedProxies: ['127.0.0.1'] }, time: { scale: 0 }, login: { allowHarnessAuth: true, allowRegistration: true }, auth: { allowPasswordLogin: true, requireSso: false },
        // (the login's repair of old stuck records judges by topics heard, which this model leaves out)
        persist: { progressFlushMs: 200, stuckRepair: 'off' }, ...this.config } });
    if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
    await this.peerUp();
  }
  /** On a loaded machine the server can miss its own deadline for the peer's sign-in: once more, then. */
  async peerUp(): Promise<void> { for (let i = 0; ; i++) try { await this.peerIn(); return; } catch (e) { if (i === 3) throw e; } }
  private async peerIn(): Promise<void> {
    const c = await TestClient.connect(this.server.port);
    c.system = true;
    c.hello(RETAIL_MANIFEST);
    await c.waitJson('SessionHelloOk');
    c.sendJson({ t: this.peerKnown ? 'SessionLoginRequest' : 'SessionRegister', account: 'simpeer-world', password: PEER_PASS, serverPassword: PEER_PASS });
    c.playerId = (await c.waitJson('SessionWelcome'))['playerId'] as number;
    c.sendJson({ t: 'SessionReady' });
    this.peer = c;
    this.peerKnown = true;
    // A new game's start scripts, run once for the world: who is not there until a quest brings them.
    for (const name of ['startup', 'bmstartupscript']) {
      for (const m of (this.tools.db.scripts.get(name) ?? '').replace(/;.*$/gm, '').matchAll(/(?:"([^"]+)"|([\w' -]+?))\s*->\s*(enable|disable)/gi)) {
        for (const r of this.refs.get((m[1] ?? m[2]!).trim().toLowerCase()) ?? []) c.sendEvent('ObjectEnabled', { ref: { __refnum: { index: r.index, contentFile: r.file } }, cellKey: r.cell, enabled: m[3]!.toLowerCase() === 'enable', script: 'Startup' });
      }
    }
    await fence(c);
  }
  /** The server goes away and comes back: `crash` = without its last writes (what the disk held at that moment). */
  async restart(crash = false): Promise<void> {
    if (crash) {
      const at = tmpDataDir();
      cpSync(this.dataDir, at, { recursive: true });
      this.peer.close();
      await this.server.close();
      rmSync(this.dataDir, { recursive: true, force: true }); // /tmp is memory here, and a replay restarts a hundred times
      this.dataDir = at;
    } else {
      await this.server.flush();
      this.peer.close();
      await this.server.close();
    }
    await this.start();
  }
  async stop(): Promise<void> { this.peer?.close(); await this.server.flush(); await this.server.close(); }

  private turn: Promise<unknown> = Promise.resolve();
  /** `recordId` (the placed ref `refKey`) dies in `cell`, struck last by `killer`: the simulator walks there and says so. */
  kill(killer: Soul, recordId: string, cell: string, refKey: string): Promise<boolean> {
    const next = this.turn.then(async () => {
      const [, index, file] = /^c:(\d+):(\d+)$/.exec(refKey) ?? [];
      if (index === undefined) return false;
      const m = /^(-?\d+),(-?\d+)$/.exec(cell), grant = () => [...this.peer.inbox.events].reverse().find((e) => e.name === 'ActorAuthorityGrant' && (e.value as Json)['cellKey'] === cell);
      if (this.server.world.holderOf(cell) !== this.peer.playerId) {
        this.peer.sendCellChange(cell, m ? Number(m[1]) * 8192 + 4096 : 0, m ? Number(m[2]) * 8192 + 4096 : 0, 0);
        for (let i = 0; i < 200 && this.server.world.holderOf(cell) !== this.peer.playerId; i++) await nap(10);
        await fence(this.peer);
      }
      const g = grant();
      if (!g || this.server.world.holderOf(cell) !== this.peer.playerId) return false;
      this.peer.sendEvent('ActorDeath', { ref: { __refnum: { index: Number(index), contentFile: Number(file) + 1 } }, cellKey: cell, epoch: (g.value as Json)['epoch'] as number,
        deathNo: ++this.deaths, killedRecordId: recordId, killerPlayerId: killer.id, hitters: [killer.id] });
      await fence(this.peer);
      await nap(20);
      return true;
    });
    this.turn = next.catch(() => undefined);
    return next;
  }
}

/** Everything sent before this has been read, and its answers have arrived. */
export async function fence(c: TestClient): Promise<void> {
  if (c.isClosed) return;
  await new Promise<void>((res) => {
    const end = (): void => { c.ws.off('pong', end); c.ws.off('close', end); res(); };
    c.ws.on('pong', end); c.ws.on('close', end);
    c.ws.ping();
  });
}

let souls = 0;
/** One player across every page they open. */
export class Soul {
  c!: TestClient;
  id = 0;
  charId = '';
  token = '';
  body = new Body();
  said = new Body();
  oseq = 0;
  private ack = 0;
  private queue: { seq: number; name: string; body: Record<string, JsLike> }[] = [];
  cell = '';
  unknown = new Map<string, number>();
  private read = 0;
  private resumes: number[] = [];
  private readonly no = ++souls;
  constructor(readonly w: HostileWorld, readonly name: string) { for (const k in PLAIN_FN) this.body.stats.set(`fn${k}`, PLAIN_FN[k as unknown as number]!); }

  get me(): Player { return this.w.server.roster.get(this.id)!; }
  private async hello(): Promise<void> {
    // Each player from an address of their own: sign-ins are counted by address, and a resume is good only from the same one.
    const n = this.no;
    this.c = await TestClient.connect(this.w.server.port, 'omw-mp.2', '/ws', { 'x-forwarded-for': `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}` });
    this.read = 0;
    this.c.sendJson({ t: 'SessionHello', proto: 3, engineHash: 'abcdef123456', lserVersion: 0, manifest: RETAIL_MANIFEST, simulatesActors: true, outbox: 1 });
    await this.c.waitJson('SessionHelloOk', 60_000);
  }
  private async welcome(): Promise<Json> {
    const w = await this.c.waitJson('SessionWelcome', 60_000);
    this.id = w['playerId'] as number; this.token = w['sessionToken'] as string; this.charId = w['characterId'] as string;
    this.c.sendJson({ t: 'SessionReady' });
    await this.c.waitUntil(() => this.c.inbox.events.some((e) => e.name === 'RestoreDone'), 'RestoreDone', 60_000);
    return w;
  }
  async create(cell: string): Promise<void> {
    await this.hello();
    this.c.register(this.name, 'hunter22');
    await this.welcome();
    this.c.sendEvent('PlayerAppearance', { ...LOOK, name: this.name });
    this.c.sendEvent('ChargenComplete', {});
    this.go(cell);
    this.tick(true);
    await this.settle();
    this.awake();
  }
  go(cell: string): void {
    this.cell = cell;
    const m = /^(-?\d+),(-?\d+)$/.exec(cell);
    this.c.sendCellChange(cell, m ? Number(m[1]) * 8192 + 4096 : 0, m ? Number(m[2]) * 8192 + 4096 : 0, 0);
  }
  awake(): void { const p = this.me; if (p) { p.lastInputAt = Date.now(); p.lastActivityAt = p.lastInputAt; } }

  /** A one-shot (outbox.lua): kept until the server's Ack, sent again to the next session. */
  one(name: string, body: Record<string, JsLike>): void {
    const b = { ...body, oseq: ++this.oseq };
    this.queue.push({ seq: this.oseq, name, body: b });
    this.c.sendEvent(name, b);
  }
  acked(): number { return Math.max(this.ack, ...this.c.inbox.json.filter((j) => j['t'] === 'Ack').map((j) => j['seq'] as number)); }
  /** Until the server has everything this page said on its disk. */
  async allAcked(): Promise<void> { await this.c.waitUntil(() => this.acked() >= this.oseq, 'the Ack', 20_000); this.trim(); }
  private trim(): void { this.ack = this.acked(); this.queue = this.queue.filter((q) => q.seq > this.ack); }
  /** What the last page still held goes to the new session. */
  resend(): number { const left = this.queue; for (const q of left) this.c.sendEvent(q.name, q.body); return left.length; }
  /** A result script ran on this page: the stages go out in the line, the rest at the next look (quests.tick). */
  act(text: string | undefined, npc: string): void {
    for (const d of run(this.w.tools, this.body, text, npc).did) this.did(d, npc);
    this.tick();
  }
  /** One effect of a line, sent as the client sends it: a stage, or somebody shown or hidden. */
  did(d: Did, npc: string): void {
    if (d.quest !== undefined) { this.wrote(d.quest, d.stage!, d.op, npc, d.raised === true); return; }
    const r = d.target ? this.w.refOf(d.target) : undefined;
    if (r) this.one('ObjectEnabled', { ref: { __refnum: { index: r.index, contentFile: r.file } }, cellKey: r.cell, enabled: d.op === 'enable' });
  }
  /** What this character's own world shows of the refs quests touch: `target` -> shown or hidden. */
  shows(): Map<string, string> {
    const out = new Map<string, string>(), facts = (this.w.server.playerStore.getCached(this.charId) as unknown as { facts?: Record<string, Record<string, { t: string }>> } | undefined)?.facts ?? {};
    for (const [id, refs] of this.w.refs) for (const r of refs) { const f = facts[r.cell]?.[r.key]; if (f) out.set(refs.length > 1 ? `${id} ${r.key}` : id, f.t); }
    return out;
  }
  wrote(quest: string, stage: number, op = 'journal', npc?: string, raised = true): void {
    if (!raised) return;
    this.said.journal.set(quest, stage);
    this.one('JournalEntry', { questId: quest, index: stage, ...(npc ? { actor: npc } : {}) });
  }
  /** What the client's looks at its own state report: only what changed since the last one. */
  tick(first = false): void {
    const b = this.body, s = this.said;
    for (const [k, v] of b.journal) if (s.journal.get(k) !== v) this.wrote(k, v);
    for (const npc of new Set([...b.menus.keys(), ...s.menus.keys()])) {
      const m = b.menus.get(npc);
      if (JSON.stringify(m) !== JSON.stringify(s.menus.get(npc))) this.one('DialogueMenu', { npc, ...(m ? { menu: { ...m } } : {}) });
    }
    const gains: JsLike[] = [];
    let moved = first;
    for (const k of new Set([...b.items.keys(), ...s.items.keys()])) {
      const d = (b.items.get(k) ?? 0) - (s.items.get(k) ?? 0);
      if (d !== 0) moved = true;
      if (d > 0) gains.push({ id: k, n: d, why: 'script' });
    }
    if (gains.length) this.one('ItemGain', { items: gains }); // where it came from (at most 16 a report)
    for (const g of gains as { id: string; n: number }[]) this.one('PlayerItemAcquired', { id: g.id, n: g.n }); // the credit itself
    for (const [k, v] of b.globals) if ((s.globals.get(k) ?? this.w.tools.db.globals.get(k) ?? 0) !== v) this.one('GlobalVarUpdate', { name: k, value: v, seq: this.oseq + 1 });
    for (const [k, f] of b.factions) if ((f.rank > 0 || f.rep !== 0 || (s.factions.get(k)?.rep ?? 0) !== 0) && (!s.factions.has(k) || fpF(s.factions.get(k)!) !== fpF(f))) this.one('FactionUpdate', { factionId: k, rank: f.rank, reputation: f.rep, expelled: f.out });
    const topics = [...b.topics].filter((t) => !s.topics.has(t));
    if (topics.length) this.one('TopicsLearned', { topics });
    const started = [...b.scripts].filter((t) => !s.scripts.has(t)), stopped = [...s.scripts].filter((t) => !b.scripts.has(t));
    if (started.length || stopped.length) this.one('GlobalScriptsUpdate', { started, stopped });
    const add = [...b.spells].filter((t) => !s.spells.has(t)), remove = [...s.spells].filter((t) => !b.spells.has(t));
    if (add.length || remove.length) this.one('PlayerSpellbook', { add, remove });
    if ((b.stats.get('bounty') ?? 0) !== (s.stats.get('bounty') ?? 0)) this.one('CrimeUpdate', { bounty: b.stats.get('bounty') ?? 0, base: s.stats.get('bounty') ?? 0 });
    if ((b.stats.get('reputation') ?? 0) !== (s.stats.get('reputation') ?? 0) || first) this.c.sendEvent('PlayerLevel', { level: 1, reputation: b.stats.get('reputation') ?? 0, progress: 0 });
    if (moved) this.c.sendEvent('PlayerInventory', { items: [...b.items].map(([id, n]) => ({ id, n })), isrc: 1 });
    this.said = b.clone();
  }
  /** Reads what the server sent since the last time into the body. */
  hear(): void {
    const ev = this.c.inbox.events, b = this.body, s = this.said;
    for (; this.read < ev.length; this.read++) {
      const e = ev[this.read]!, v = e.value as Json;
      switch (e.name) {
        case 'JournalEntry': b.journal.set(v['questId'] as string, v['index'] as number); s.journal.set(v['questId'] as string, v['index'] as number); break;
        case 'TopicsLearned': for (const t of v['topics'] as string[]) { b.topics.add(t); s.topics.add(t); } break;
        case 'GlobalVarUpdate': b.globals.set(v['name'] as string, v['value'] as number); s.globals.set(v['name'] as string, v['value'] as number); break;
        case 'AdminGive': b.give(String(v['recordId']).toLowerCase(), v['count'] as number); break; // said by the next tick, as the client does
        case 'SelfSpells': for (const t of (v['add'] ?? []) as string[]) { b.spells.add(t); s.spells.add(t); } for (const t of (v['remove'] ?? []) as string[]) { b.spells.delete(t); s.spells.delete(t); } break;
        case 'ClientScriptStart': b.scripts.add(v['script'] as string); break;
        case 'FactionUpdate': {
          const f = { rank: v['rank'] as number, rep: (v['reputation'] as number) ?? 0, out: v['expelled'] === true };
          b.factions.set(v['factionId'] as string, f); s.factions.set(v['factionId'] as string, { ...f }); break;
        }
        case 'DialogueMenus': for (const { npc, ...m } of v['menus'] as ({ npc: string } & OpenMenu)[]) { b.menus.set(npc, m); s.menus.set(npc, m); } break;
        case 'WorldKillCount': b.dead.set(String(v['refId']).toLowerCase(), v['count'] as number); break;
        default: this.unknown.set(e.name, (this.unknown.get(e.name) ?? 0) + 1);
      }
    }
  }
  async settle(): Promise<void> { await fence(this.c); this.hear(); this.tick(); await fence(this.c); this.hear(); }

  /** Puts a character at `b` as if they had played there: their record and their page. */
  become(b: Body, cell: string): void {
    this.hear();
    this.w.server.playerStore.update(this.charId, (doc) => {
      const d = doc as unknown as Json;
      d['journal'] = Object.fromEntries(b.journal); d['journalLog'] = [...b.journal].map(([q, i]) => ({ q, i, d: 1, m: 7, dm: 16 }));
      d['globals'] = Object.fromEntries(b.globals); d['topics'] = [...b.topics]; d['scripts'] = [...b.scripts]; d['spells'] = [...b.spells];
      d['inventory'] = [...b.items].map(([id, n]) => ({ id, n }));
      d['factions'] = Object.fromEntries([...b.factions].filter(([, f]) => f.rank > 0 || f.rep !== 0 || f.out).map(([k, f]) => [k, { rank: f.rank, reputation: f.rep, expelled: f.out }]));
      d['stats'] = { ...((d['stats'] ?? {}) as Json), reputation: b.stats.get('reputation') ?? 0 };
      d['openMenus'] = Object.fromEntries(b.menus);
      d['creditedItems'] = [...b.lines].slice(-2000);
    });
    const facts = this.w.server.phaseFacts;
    for (const [cell, m] of Object.entries((this.w.server.playerStore.getCached(this.charId) as unknown as { facts?: Record<string, Record<string, unknown>> }).facts ?? {})) for (const k of Object.keys(m)) facts.clear(this.charId, cell, k);
    for (const [id, on] of b.shown) { const r = this.w.refOf(id); if (r) facts.set(this.charId, r.cell, r.key, { t: on ? 'enabled' : 'disabled' }); }
    this.body = b.clone(); this.said = b.clone();
    if (cell !== this.cell) this.go(cell);
  }

  /** The page is gone. `polite` = the socket closes; else the link dies and the server finds out. */
  async gone(): Promise<void> { this.trim(); this.c.ws.terminate(); await this.c.closed; }
  /** A new page: nothing is left but what the Welcome and the join say. */
  async back(resume: boolean): Promise<void> {
    const was = this.body;
    await this.hello();
    // A resume draws on the budget of 60 a minute for one address; a replay redials faster than any player, and signs in then.
    const now = Date.now();
    this.resumes = this.resumes.filter((t) => now - t < 90_000);
    if (resume && this.resumes.length < 45) { this.resumes.push(now); this.c.sendJson({ t: 'SessionResume', token: this.token }); } else this.c.login(this.name, 'hunter22');
    const w = await this.welcome();
    const b = new Body(), rec = (w['playerRecord'] ?? {}) as Json;
    this.ack = ((w['flags'] as Json)['oseq'] as number | undefined) ?? 0;
    this.oseq = Math.max(this.oseq, this.ack);
    this.queue = this.queue.filter((q) => q.seq > this.ack);
    b.stats = new Map([...was.stats].filter(([k]) => k.startsWith('fn') || k.startsWith('talked') || k === 'hour'));
    b.lines = was.lines; b.disp = was.disp; b.locals = was.locals; b.dead = new Map(was.dead); // not modelled over a reload (see the report)
    for (const i of (rec['inventory'] ?? []) as { id: string; n: number }[]) b.items.set(i.id, i.n);
    for (const [k, f] of Object.entries((rec['factions'] ?? {}) as Record<string, { rank: number; reputation?: number; expelled?: boolean }>)) b.factions.set(k, { rank: f.rank, rep: f.reputation ?? 0, out: f.expelled === true });
    for (const t of (rec['spells'] ?? []) as string[]) b.spells.add(t);
    const st = (rec['stats'] ?? {}) as Json;
    if (st['reputation']) b.stats.set('reputation', st['reputation'] as number);
    if (rec['bounty']) b.stats.set('bounty', rec['bounty'] as number);
    const ev = (n: string): Json => (this.c.inbox.events.find((e) => e.name === n)?.value ?? {}) as Json;
    const obj = (v: unknown): [string, number][] => Object.entries((Array.isArray(v) ? {} : v ?? {}) as Record<string, number>);
    for (const [k, v] of obj(ev('JournalSync')['quests'])) b.journal.set(k, v);
    for (const t of (ev('JournalSync')['topics'] ?? []) as string[]) b.topics.add(t);
    for (const [k, v] of obj(ev('GlobalVarSync')['globals'])) b.globals.set(k, v);
    for (const t of (ev('GlobalScriptsSync')['running'] ?? []) as string[]) b.scripts.add(t);
    this.body = b;
    this.said = b.clone();
    this.hear();
    this.go(this.cell);
    await fence(this.c);
    this.awake();
    this.hear();
  }
}

/** The differences between two bodies that a quest or a pack shows. */
export function differ(a: Body, b: Body, tools: Tools): string[] {
  const out: string[] = [];
  const maps = (n: string, x: Map<string, number>, y: Map<string, number>, d: (k: string) => number = () => 0): void => {
    for (const k of new Set([...x.keys(), ...y.keys()])) if ((x.get(k) ?? d(k)) !== (y.get(k) ?? d(k))) out.push(`${n} ${k}: ${x.get(k) ?? '-'} / ${y.get(k) ?? '-'}`);
  };
  const sets = (n: string, x: Set<string>, y: Set<string>): void => { for (const k of new Set([...x, ...y])) if (x.has(k) !== y.has(k)) out.push(`${n} ${k}: ${x.has(k) ? 'only first' : 'only second'}`); };
  maps('journal', a.journal, b.journal, () => -1);
  maps('item', a.items, b.items);
  maps('global', a.globals, b.globals, (k) => tools.db.globals.get(k) ?? 0);
  maps('dead', a.dead, b.dead);
  const asked = (x: Body): Set<string> => new Set([...x.menus].filter(([, m]) => x.journal.get(m.quest) === m.stage).map(([npc, m]) => `${npc} ${m.info}`));
  sets('open question', asked(a), asked(b));
  sets('topic', a.topics, b.topics); sets('script', a.scripts, b.scripts); sets('spell', a.spells, b.spells);
  for (const k of new Set([...a.factions.keys(), ...b.factions.keys()])) {
    const x = a.factions.get(k), y = b.factions.get(k), z = '0|0|false';
    if ((x && (x.rank > 0 || x.rep !== 0) ? fpF(x) : z) !== (y && (y.rank > 0 || y.rep !== 0) ? fpF(y) : z)) out.push(`faction ${k}: ${x ? fpF(x) : '-'} / ${y ? fpF(y) : '-'}`);
  }
  for (const k of ['reputation', 'bounty']) if ((a.stats.get(k) ?? 0) !== (b.stats.get(k) ?? 0)) out.push(`${k}: ${a.stats.get(k) ?? 0} / ${b.stats.get(k) ?? 0}`);
  return out;
}
export type { HPlan, PlanStep, Seam };
export { stateOf };
