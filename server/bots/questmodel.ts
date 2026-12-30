// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// THE QUEST MATRIX WITHOUT AN ENGINE. Plays every plan of server/tools/quest-plans.mjs against the
// REAL server (in this process, with the retail phase tables) in minutes on the CPU, with the same
// crew and the same step player as the browser matrix (_qmcrew.mjs, s710's playStep). What stands
// in for the rest:
//   a browser   ModelClient: a real connection speaking the client's protocol. Its "engine" answers
//               a click with the line the retail data gives this character (dialogue-filter.mjs, the
//               engine's INFO order and filters) and runs that line's result script (exec below).
//   the peer    Peer: holds every cell it is granted, asks for the private fight of a peaceful
//               victim as the real one does, and reports the deaths.
//
//   npx tsx bots/questmodel.ts --data-dir <Data Files> --tables <build-tables.sh output> --out <dir>
//     [--modes "solo pair"] [--filter <regex>] [--seats 12] [--size 10] [--minutes 60] [--real-checks]
//
// WHAT A PASS HERE PROVES: the server takes, keeps and gives back every stage, global, rank and kill
// of the plan for the character that did it and for nobody else (checked after every step and again
// after a new login); the line the plan expects is the line the retail rules give a character who
// has done what the plan and its bundle say.
// WHAT IT DOES NOT: anything the engine or a client script does. No window, no Lua, no script of the
// game (a stage a script or a death writes is written here as the plan says: `asScript`; what a death's script asks besides the death is the planner's word), no walking,
// no NPC that is not where the data puts it, no fight (a blow kills), no picture. A pass here is
// never a pass of the matrix. A BLOCK here is worth reading: the server refused something, or the
// plan asks for a line the game's own rules do not give (s2073's S2073_MODEL tells a defect of the
// browser run from such a fault of the plan with it).
// How far it can be believed: of the 128 plans the kept browser run of f8a771dc played, both agree on
// 123 alone; of the other five, three blocked only in the browser (a fight or a script, which are not here).
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import * as fs from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createContext, runInContext } from 'node:vm';
import { parseArgs } from 'node:util';
import type { RunningServer } from '../src/server';
import { onLog } from '../src/log';
import { TestClient, tmpDataDir } from '../test/helpers';
import type { ManifestEntry } from '../src/proto/session';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
type Row = Record<string, unknown>;
export type Step = { act: string; stage?: number; npc?: string; cell?: string; pos?: number[]; topic?: string | null; seams?: Row[]; script?: string; follower?: string; led?: string; activate?: boolean; laid?: boolean; then?: string; oneOf?: number[]; days?: number; falls?: { npc: string; n: number }[]; follows?: boolean; beside?: string; within?: number; also?: { npc?: string; name: string; value: number }[]; spots?: Place2[]; means?: string[]; reach?: Place2 & { npc: string; touch?: boolean; takes?: boolean; strike?: { dead?: boolean; below?: number; fatigue?: boolean }; cast?: string } };
type Place2 = { cell: string; pos: number[] };
/** `quest`: the quest of a plan that is another way through it ("hh_bankfraud+100"). */
export type Plan = { id: string; quest?: string; kind: string; steps: Step[]; needs?: 'woman' | 'bribe' };
const questOf = (p: Plan): string => p.quest ?? p.id;
type Place = { refKey: string; cell: string };
type Body = { rec: string; refKey: string | null; cell: string; pos: number[] | null }; // null: beside the player (the plans name no place)

const lc = (s: unknown): string => String(s ?? '').toLowerCase();
const nap = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const CONTENT = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];
/** As the engine numbers them: builtin.omwscripts is 0, so a table key c:<n>:<f> is c:<n>:<f+1> on the wire. */
export const MANIFEST: ManifestEntry[] = ['builtin.omwscripts', ...CONTENT, 'mp.omwscripts'].map((name, idx) => ({ name, size: 1000 + idx, idx }));
export const refOf = (key: string) => { const m = /^c:(\d+):(\d+)$/.exec(key)!; return { __refnum: { index: Number(m[1]), contentFile: Number(m[2]) } }; };
export const keyOf = (ref: unknown): string | null => { const r = (ref as { __refnum?: { index: number; contentFile: number } } | undefined)?.__refnum; return r ? `c:${r.index}:${r.contentFile}` : null; };
const cellAt = (x: number, y: number): string => `${Math.floor(x / 8192)},${Math.floor(y / 8192)}`;
const OUTDOOR = /^-?\d+,-?\d+$/;
const START = { cell: '-2,-9', pos: [-12288, -69632, 77] };

// ---------------------------------------------------------------- the game data

export class Data {
  readonly at = new Map<string, Place[]>(); // actor record -> where it is placed (wire keys)
  readonly inCell = new Map<string, Body[]>();
  private readonly recs = new Map<string, string>(); // wire key -> actor record
  /** Placed dead (Ralen Hlaalo): nobody can talk to them or kill them. */
  corpse(rec: string): boolean { return this.db.npcs.get(rec)?.corpse === true; }
  /** Hidden by a script of the start until some line brings them (Arsyn Salas). */
  get hidden(): Set<string> { return this.db.hiddenAtStart; }
  recOf(refKey: string): string | undefined { return this.recs.get(refKey); }
  private readonly mayBe = new Map<string, Set<string>>();
  constructor(readonly db: Any, readonly fights: Map<string, number>, private readonly lib: { answer: Any; speakerFits: Any; decodeCond: Any; estimatedDisposition: Any; skills: string[]; attributes: string[] }, plans: Plan[]) {
    const posOf = new Map<string, number[]>();
    for (const p of plans) for (const s of p.steps) if (s.npc && s.cell && s.pos) posOf.set(`${lc(s.npc)}|${s.cell}`, s.pos);
    for (const [key, p] of db.placed as Map<string, { id: string; cell: string }>) {
      if (!p.cell || !(db.npcs.has(p.id) || db.creatures.has(p.id))) continue;
      const m = /^c:(\d+):(\d+)$/.exec(key);
      if (!m) continue;
      const refKey = `c:${m[1]}:${Number(m[2]) + 1}`;
      this.recs.set(refKey, p.id);
      (this.at.get(p.id) ?? this.at.set(p.id, []).get(p.id)!).push({ refKey, cell: p.cell });
      (this.inCell.get(p.cell) ?? this.inCell.set(p.cell, []).get(p.cell)!).push({ rec: p.id, refKey, cell: p.cell, pos: posOf.get(`${p.id}|${p.cell}`) ?? null });
    }
  }

  speaker(id: string): Any { return this.db.npcs.get(id) ?? (this.db.creatures.has(id) ? { id, creature: true } : null); }

  /** Can any line of `topic` ever be this NPC's? (the filters a character cannot change) */
  has(npc: Any, topic: string): boolean {
    let s = this.mayBe.get(npc.id);
    if (!s) {
      s = new Set();
      for (const d of this.db.dials.values()) if (d.type === 0 || d.id === 'bribe success') for (const i of d.infos.values()) if (this.lib.speakerFits(npc, i, this.db.extra.get(i.id) ?? {})) { s.add(d.id); break; } // a bribe is asked for like a topic; only a plan names it
      this.mayBe.set(npc.id, s);
    }
    return s.has(topic);
  }
  private readonly vars = new Map<string, Record<string, number>>();
  /** The locals of an actor's script, as a new character finds them. */
  declared(id: string): Record<string, number> {
    let v = this.vars.get(id);
    if (!v) this.vars.set(id, (v = Object.fromEntries([...String(this.db.scripts.get(this.db.scriptOf.get(id) ?? '') ?? '').matchAll(/^\s*(?:short|long|float)\s+(\w+)/gim)].map((m) => [lc(m[1]), 0]))));
    return v;
  }
  answer(q: Row): { info: string | null; text?: string; result?: string; dial?: string; choice?: boolean; unsure: { id: string; why: string }[] } { const from = performance.now(), a = this.lib.answer(this.db, q); this.thoughtMs += performance.now() - from; return a; }
  /** Time this process spent on the retail dialogue rules, which is nobody's wait for the server but holds it up here. */
  thoughtMs = 0;

  baseDisposition(npc: Any, c: Character): number {
    const ranks = new Map([...c.factions].filter(([, v]) => v.rank > 0).map(([f, v]) => [f, v.rank]));
    return this.lib.estimatedDisposition(npc, { race: 'dark elf', female: c.female, personality: c.stat('personality') },
      { ranks, expelled: new Set([...c.factions].filter(([, v]) => v.expelled).map(([f]) => f)), reactions: this.db.reactions, gmst: this.db.gmst });
  }

  /** A function filter's value (filter.cpp) for this character and speaker. */
  func(fn: number, npc: Any, c: Character): number {
    const { skills, attributes } = this.lib;
    if (fn >= 11 && fn <= 37) return c.stat(skills[fn - 11]!);
    if (fn >= 51 && fn <= 57) return c.stat(attributes[fn - 50]!);
    const mine = npc.faction ? c.factions.get(npc.faction) : undefined;
    switch (fn) {
      case 2: { // the next rank of the speaker's faction: 1 skills, 2 reputation, 3 both
        const f = this.db.factions.get(npc.faction), rank = mine?.rank ?? 0;
        const want = f?.ranks[rank];
        if (!f || rank >= 9 || !want) return 0;
        const s = f.skills.map((x: number) => c.stat(skills[x]!)).sort((a: number, b: number) => b - a);
        const able = f.attributes.every((x: number, i: number) => c.stat(attributes[x]!) >= (i ? want.attr2 : want.attr1))
          && (s[0] ?? 0) >= want.primary && (s[1] ?? 0) >= want.favoured && (s[2] ?? 0) >= want.favoured;
        return (able ? 1 : 0) + ((mine?.reputation ?? 0) >= want.reputation ? 2 : 0);
      }
      case 4: case 7: return 100;
      case 5: return c.reputation;
      case 6: return c.level;
      case 8: return 50;
      case 9: return 100;
      case 64: return c.stats['health'] ?? 40;
      case 10: return c.stat('strength');
      case 39: return mine?.expelled ? 1 : 0;
      case 42: return c.worn.reduce((a, id) => a + (WORTH[id] ?? 1), 0); // the player record's shirt, trousers and shoes; 0 is naked ("Cover yourself!")
      case 43: return c.crime;
      case 38: return c.female ? 1 : 0;
      case 44: return !!npc.female === c.female ? 1 : 0;
      case 45: return npc.race === 'dark elf' ? 1 : 0;
      case 46: return mine && mine.rank > 0 ? 1 : 0;
      case 47: return (mine?.rank ?? 0) - 1 - (npc.rank ?? 0);
      case 48: return 1;
      case 60: return c.globals['pcvampire'] === 1 ? 1 : 0;
      case 61: return npc.level ?? 1;
      case 63: return c.talked.has(npc.id) ? 1 : 0;
      case 67: return this.fights.get(npc.id) ?? 30;
      case 68: case 70: return 30;
      default: return 0; // no disease, no crime, calm, a clear sky
    }
  }
  readonly funcs = (npc: Any, c: Character): Row => {
    const out: Row = {};
    for (let fn = 0; fn <= 73; fn++) if (fn !== 50) out[fn] = this.func(fn, npc, c);
    return out;
  };
}

const WORTH: Record<string, number> = { exquisite_ring_01: 240 };
/** What the engine knows of its character. */
export class Character {
  journal: Record<string, number> = {};
  globals: Record<string, number> = {};
  items: Record<string, number> = {};
  /** What lines and party credit put into the pack, all in all: what a reward comes to, whatever became of it. */
  gained: Record<string, number> = {};
  dead: Record<string, number> = {};
  factions = new Map<string, { rank: number; reputation: number; expelled: boolean }>(); // rank from 1
  topics = new Set<string>();
  talked = new Set<string>();
  liked: Record<string, number> = {}; // npc -> disposition added
  locals = new Map<string, Record<string, number>>();
  stats: Record<string, number> = { personality: 30 };
  level = 1;
  worn = ['common_shirt_01', 'common_pants_01', 'common_shoes_01'];
  reputation = 0;
  crime = 0;
  female = false; // a plan that needs a woman says so (OT3-3418)
  stat(k: string): number { return this.stats[k] ?? (/^(strength|intelligence|willpower|agility|speed|endurance|personality|luck)$/.test(k) ? 40 : 5); }
}

// ---------------------------------------------------------------- the sim peer's stand-in

export class Peer {
  private epochs = new Map<string, number>();
  private deathNo = 0;
  private token = 0;
  private answers = new Map<number, (r: Row) => void>();
  /** Who lies dead for everybody. A simulator stands them up when the server asks, says so, and only then can they be killed again:
   *  a death sent before that answer is taken for the end of the life before it. */
  private readonly down = new Set<string>();
  /** Everything a real peer would have been asked and this one answered, for the report. */
  readonly did = { shared: 0, private: 0, stoodUp: 0, refused: 0 };
  constructor(readonly tc: TestClient, private readonly server: RunningServer) {
    silent(tc);
    server.world.peerHolds = (cell) => this.epochs.has(cell); // as simPeerPass has it: told anew of a cell whose phases changed
    tc.inbox.events.push = (...evs): number => { for (const e of evs) this.on(e.name, e.value as Row); return 0; };
  }
  private on(name: string, v: Row): void {
    if (name === 'ActorAuthorityGrant') this.epochs.set(String(v['cellKey']), Number(v['epoch']));
    else if (name === 'ActorAuthorityRevoke') this.epochs.delete(String(v['cellKey']));
    else if (name === 'ActorForkResult') { this.answers.get(Number(v['token']))?.(v); this.answers.delete(Number(v['token'])); }
    else if (name === 'ActorRevive') { this.did.stoodUp++; this.down.delete(keyOf(v['ref'])!); this.tc.sendEvent('ActorRevive', { ref: refOf(keyOf(v['ref'])!), cellKey: String(v['cellKey']), epoch: this.epochs.get(String(v['cellKey'])) ?? 0 }); }
  }
  /** The cell, as simPeerPass gives it to the peer when a player stands there (that pass runs only
   *  for a peer the server started itself). */
  claim(cell: string): void {
    if (this.epochs.has(cell)) return;
    const me = this.server.roster.get(this.tc.playerId);
    if (me) (this.server.world as unknown as { authorityEnter(p: unknown, c: string): void }).authorityEnter(me, cell);
  }
  /** A script of the game raised them where they fell. */
  raised(refKey: string): void { this.down.delete(refKey); }
  async holds(cell: string, ms = 15_000): Promise<number | null> {
    this.claim(cell);
    for (const until = Date.now() + ms; Date.now() < until;) { const e = this.epochs.get(cell); if (e !== undefined) return e; await nap(10); }
    return null;
  }
  /** One blow that kills, the way the peer resolves it: a peaceful victim forks into the attacker's
   *  own world first (Fight below 80), a hostile one dies for everybody. */
  async kill(who: ModelClient, b: Body, fight: number): Promise<string> {
    const epoch = await this.holds(b.cell);
    if (epoch === null) { this.did.refused++; return `the peer was never given ${b.cell}`; }
    const ref = refOf(b.refKey!);
    // A copy of their own that stands there already takes the blow, however hostile (a spriggan its script raised, finding 630).
    const me = this.server.roster.get(who.playerId);
    let vphase = fight < 80 || !me ? undefined : this.server.world.variantRouteFor(me, b.cell, b.refKey!);
    if (fight < 80) {
      const token = ++this.token;
      const said = new Promise<Row>((r) => { this.answers.set(token, r); setTimeout(() => r({ why: 'no answer' }), 10_000).unref(); });
      this.tc.sendEvent('ActorForkRequest', { cellKey: b.cell, epoch, ref, recordId: b.rec, playerId: who.playerId, hp: { c: 70, b: 100 }, token });
      const r = await said;
      if (r['land'] !== true) {
        // A party member strikes in the leader's world: the copy is filed under that world's key, not their own.
        // Finding 680: who killed them long ago and helps a friend now is no member of that fight; it is their friend's.
        const seen = [who.charId, this.server.partyPhase.worldOf(this.server.roster.get(who.playerId!)!, b.cell)];
        vphase = seen.map((c) => this.server.forks.all().find((f) => f.cellKey === b.cell && f.actors.has(b.refKey!) && c !== undefined && f.members.includes(c))?.phase).find((x) => x !== undefined)
          ?? this.server.phases.keyOf(who.charId, b.cell);
        if (r['why'] !== 'forked' && r['why'] !== 'already') { this.did.refused++; if (r['why'] === 'no answer') process.stdout.write(`${JSON.stringify({ ts: new Date().toISOString(), level: 'warn', event: 'model.no_answer', cell: b.cell, ref: b.refKey, rec: b.rec, by: who.name, epoch })}\n`); return `no private fight: ${String(r['why'])}`; }
      }
    }
    if (!vphase) {
      for (const until = Date.now() + 5_000; this.down.has(b.refKey!) && Date.now() < until;) await nap(10);
      if (this.down.has(b.refKey!)) { this.did.refused++; return 'they lie dead already'; }
      this.down.add(b.refKey!);
    }
    this.did[vphase ? 'private' : 'shared']++;
    this.tc.sendEvent('ActorDeath', { ref, cellKey: b.cell, epoch, deathNo: ++this.deathNo, killedRecordId: b.rec, ...(vphase ? { vphase } : {}), killerPlayerId: who.playerId, hitters: [who.playerId] });
    return 'struck';
  }
}
/** The movement streams are not kept: a run of an hour would hold every frame. */
const silent = (tc: TestClient): void => { for (const k of ['batches', 'actorBatches', 'stateBatches', 'inputForwards'] as const) (tc.inbox[k] as { push: () => number }).push = () => 0; };

// ---------------------------------------------------------------- a client

type JournalCond = { quest: string; cmp: string; value: number };
/** An object whose own script shows it at some stage: script and the journal that asks for. */
export type SelfShown = { script: string; when: JournalCond[] };
const holds = (have: number, c: JournalCond): boolean => ({ ge: have >= c.value, gt: have > c.value, eq: have === c.value, lt: have < c.value, le: have <= c.value }[c.cmp] ?? have !== c.value);
/** Finding 1570: with script classes on the server hides whom their own script hides, and only the page's run of that script shows them again.
 *  What the script asks beyond the journal (the hour in co_13a) is not kept here. */
export function selfShownOf(tables: string): Map<string, SelfShown[]> {
  const out = new Map<string, SelfShown[]>(), file = join(tables, 'phase-ref-effects.json');
  if (!existsSync(file)) return out;
  const stages = (JSON.parse(readFileSync(file, 'utf8')) as { stages: Record<string, { implicit?: boolean; op: string; source: string; target: string; via?: unknown[]; when?: JournalCond[]; also?: JournalCond[] }[]> }).stages;
  for (const e of Object.values(stages).flat()) if (e.implicit && e.op === 'enable' && e.when?.length && e.source.startsWith('script:') && !e.via?.length) {
    const row = { script: e.source.slice(7), when: [...e.when, ...(e.also ?? []).filter((x) => x.quest !== undefined)] };
    out.set(e.target, [...(out.get(e.target) ?? []), row]);
  }
  return out;
}
export type World = { data: Data; server: RunningServer; peer: Peer; notes: Map<string, number>; hours: () => number; selfShown: Map<string, SelfShown[]>;
  /** Where a thing a plan needs comes from, asked before the runner's own `give`: true, it is in the pack now (questthieves.ts takes it from the server). */
  fetch?: (c: ModelClient, id: string) => Promise<boolean>;
  /** How long the players waited for the server, by what for, in ms (questcrowd.ts). */
  waits?: Record<string, number[]> };

export class ModelClient {
  readonly me = new Character();
  playing: { plan: Plan; step: Step } | null = null;
  /** Whose death was played once more on this page, because they had left before its script could read it (finding 1430): stood up and dead in one moment. */
  readonly scenes = new Set<string>();
  private readonly stoodUp = new Map<string, number>();
  /** What the script of such a death puts beside them (Ranes, after Navil). */
  sceneBrings(rec: string, cell: string): void { this.brought.set(rec, cell); this.version++; }
  /** Was this one seen killing the target of a writ (their bounty rose)? Unset: nobody asks. */
  witness: 'seen' | 'unseen' | undefined;
  playerId = 0;
  charId = '';
  cell = START.cell;
  pos = START.pos;
  closed = false;
  readonly lines: string[] = [];
  private version = 0;
  private offRefs = new Map<string, Set<string>>(); // cell -> refs hidden for this character (the server's word)
  private offIds = new Set<string>();
  private brought = new Map<string, string>(); // what a line put beside the character -> where
  private deadRefs = new Set<string>();
  private readonly fell = new Map<string, number>();
  private movedTo = new Map<string, { cell: string; pos: number[] }>();
  private seen = new Set<string>(); // cells whose state has come
  private hourOffset = 0;
  private ctx: ReturnType<typeof createContext>;
  private state: Row = {};
  private seq = 0;
  /** Rolls that are the same in every run (xorshift, begun by the character's name). */
  private dice = 0;
  private roll(): number { let x = this.dice || [...this.name].reduce((a, ch) => Math.imul(a, 31) + ch.charCodeAt(0) | 0, 7) || 1; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.dice = x; return (x >>> 0) / 4294967296; }
  private talk: { npc: Any; body: Body | null; dial: string; choices: number[]; inChoice: boolean; goodbye: boolean; offered: string[] } | null = null;
  private lock: Row | null = null;
  private lockAnswer: ((v: Row) => void) | null = null;
  constructor(readonly name: string, readonly tc: TestClient, private readonly w: World) {
    silent(tc);
    this.offIds = new Set(w.data.hidden);
    tc.inbox.events.push = (...evs): number => { for (const e of evs) this.on(e.name, e.value as Row); return 0; };
    const live: Record<string, () => unknown> = {
      cell: () => this.cell, uiMode: () => (this.talk ? 'Dialogue' : 'none'), journalSynced: () => 'true', clientAuthority: () => 'true',
      pose: () => JSON.stringify({ x: this.pos[0], y: this.pos[1], z: this.pos[2] }),
      journalEngine: () => JSON.stringify(this.me.journal), topics: () => [...this.me.topics].join(','),
      factions: () => JSON.stringify(Object.fromEntries([...this.me.factions].map(([f, v]) => [f, `${v.rank}|${v.reputation}|${v.expelled}`]))),
      dialogueLock: () => JSON.stringify(this.lock), equippedIds: () => this.me.worn.join(','), selfStats: () => `${this.me.stats['health'] ?? 40}/${this.me.stats['health'] ?? 40}`, selfDivergence: () => 0,
      gameTime: () => JSON.stringify({ abs: this.w.hours() + this.hourOffset, gameHour: (this.w.hours() + this.hourOffset) % 24, month: 1, day: Math.floor((this.w.hours() + this.hourOffset) / 24) }),
      actorProbe: () => this.probe().here, actorProbeOff: () => this.probe().off, puppetedActors: () => 1,
    };
    for (const [k, get] of Object.entries(live)) Object.defineProperty(this.state, k, { get, set: () => {}, enumerable: true });
    this.ctx = createContext({ window: { __fps: 60, omw: { state: this.state } } });
  }

  static async join(w: World, name: string, again = false): Promise<ModelClient> {
    const c = new ModelClient(name, await TestClient.connect(w.server.port), w);
    if (again) c.playerId = (await c.tc.joinExisting(name, 'hunter22', MANIFEST))['playerId'] as number;
    else c.playerId = (await c.tc.joinAsNew(name, 'hunter22', MANIFEST)).playerId;
    for (const until = Date.now() + 15_000; !c.charId && Date.now() < until; await nap(5)) c.charId = w.server.roster.get(c.playerId)?.charId ?? '';
    c.tc.sendEvent('ChargenComplete', {}); // as every page does at each login (finding 1586: somebody still in creation is credited nothing)
    await c.go(START.cell, START.pos);
    return c;
  }

  // ---- what the server says

  private readonly syncs: Record<string, Row> = {};
  /** The scripts of the cell's hidden objects run on this page and show whoever the journal shows. */
  private showSelves(): void {
    for (const cell of this.around()) for (const k of [...(this.offRefs.get(cell) ?? [])]) {
      const rec = this.w.data.recOf(k), row = rec && this.w.selfShown.get(rec)?.find((x) => x.when.every((c) => holds(this.me.journal[lc(c.quest)] ?? 0, c))), m = /^c:(\d+):(\d+)$/.exec(k);
      if (!row || !m || !this.w.server.world.baseSelfDisabledRecord?.(rec!)) continue;
      this.offRefs.get(cell)!.delete(k);
      this.version++;
      this.tc.sendEvent('ObjectEnabled', { ref: { __refnum: { index: Number(m[1]), contentFile: Number(m[2]) } }, cellKey: cell, enabled: true, script: row.script });
    }
  }
  synced(name: string): Row | undefined { return this.syncs[name]; }
  private on(name: string, v: Row): void {
    const me = this.me;
    switch (name) {
      case 'JournalSync': this.syncs[name] = v; for (const [q, n] of Object.entries((v['quests'] ?? {}) as Record<string, number>)) me.journal[lc(q)] = n; for (const t of (v['topics'] ?? []) as string[]) me.topics.add(lc(t)); break;
      case 'GlobalVarSync': this.syncs[name] = v; break;
      case 'JournalEntry': if (v['regress'] === true || Number(v['index']) > (me.journal[lc(v['questId'])] ?? -1)) me.journal[lc(v['questId'])] = Number(v['index']); this.showSelves(); this.lines.push(`server: journal ${String(v['questId'])} ${String(v['index'])}`); break;
      case 'GlobalVarUpdate': me.globals[lc(v['name'])] = Number(v['value']); break;
      case 'FactionUpdate': me.factions.set(lc(v['factionId']), { rank: Number(v['rank']), reputation: Number(v['reputation'] ?? 0), expelled: v['expelled'] === true }); break;
      case 'TopicsLearned': for (const t of (v['topics'] ?? []) as string[]) me.topics.add(lc(t)); break;
      // What party credit hands over besides: an item of the line, and the local of the object that wrote the stage.
      case 'AdminGive': this.gain(String(v['recordId']), Number(v['count'] ?? 1)); break;
      case 'TradeApply': // global.lua MP_TradeApply: a charge, or a swap
        for (const r of (v['remove'] ?? []) as Row[]) this.addItem(String(r['id']), -Number(r['n']));
        for (const r of (v['add'] ?? []) as Row[]) this.addItem(String(r['id']), Number(r['n']));
        this.tc.sendEvent('TradeApplied', { id: v['id'], short: {} } as never);
        break;
      case 'MemberVarUpdate': { const k = keyOf(v['ref']), rec = k && this.w.data.recOf(k); if (rec) this.ownLocal(rec, lc(v['name']), Number(v['value'])); break; }
      case 'WorldKillCount': me.dead[lc(v['refId'])] = Number(v['count']); this.state['killCountOf'] = `${lc(v['refId'])}=${Number(v['count'])}`; break;
      case 'ActorDeath': { const k = keyOf(v['ref']); if (k) { if (Date.now() - (this.stoodUp.get(k) ?? 0) < 250) this.scenes.add(this.w.data.recOf(k) ?? k); if (!this.deadRefs.has(k)) this.fell.set(k, Date.now()); this.deadRefs.add(k); this.version++; } break; }
      case 'ActorRevive': { const k = keyOf(v['ref']); if (k) { if (this.deadRefs.has(k) && this.fell.has(k)) this.waited('a body before it stood again', this.fell.get(k)!); this.deadRefs.delete(k); this.version++; } break; }
      case 'ObjectEnabled': { const k = keyOf(v['ref']); if (k) { const s = this.offRefs.get(String(v['cellKey'])) ?? new Set(); if (v['enabled'] === false) s.add(k); else { s.delete(k); this.stands(k); } if (v['revive'] === true) { this.deadRefs.delete(k); this.stoodUp.set(k, Date.now()); } this.offRefs.set(String(v['cellKey']), s); this.version++; } break; }
      case 'WorldCellState': case 'CellSnapshotReplace': {
        const cell = String(v['cellKey']);
        this.offRefs.set(cell, new Set([...((v['disabled'] ?? []) as string[]), ...((v['deleted'] ?? []) as string[])]));
        for (const k of (v['enabled'] ?? []) as string[]) this.stands(k);
        const here = new Set((this.w.data.inCell.get(cell) ?? []).map((b) => b.refKey!));
        for (const k of here) this.deadRefs.delete(k);
        for (const k of (v['deaths'] ?? []) as string[]) this.deadRefs.add(k);
        this.seen.add(cell);
        this.version++;
        this.showSelves();
        break;
      }
      case 'DialogueMenus': for (const m of (v['menus'] ?? []) as Row[]) this.menus.set(lc(m['npc']), m); break;
      case 'DialogueLockResult': this.lockAnswer?.(v); break;
      case 'ChatMessage': this.lines.push(`server says: ${JSON.stringify(v).slice(0, 200)}`); break;
      default:
    }
  }

  // ---- the harness's client interface

  async eval(expr: string): Promise<unknown> {
    if (this.closed) throw new Error('Target closed');
    return runInContext(expr, this.ctx);
  }
  async waitFor(expr: string, ms = 5_000, what = expr): Promise<void> {
    for (let n = 0, until = Date.now() + Math.min(ms, 4_000); ; n++) {
      if (await this.eval(expr)) return;
      if (this.tc.isClosed && !this.closed) throw new Error(`WebSocket closed (${this.tc.closeInfo}) while waiting: ${what}`);
      if (n > 100 && Date.now() > until) throw new Error(`timeout: ${what}\n--- last logs ---\n${this.lines.slice(-12).join('\n')}`);
      await nap(5);
    }
  }
  /** A character that comes back after its page closed: its story as the server holds it, and only what this model
   *  does not send (stats, how much somebody likes it, whom it has met) from the client that left. */
  async cameBack(was: ModelClient): Promise<void> {
    for (const until = Date.now() + 5_000; !(this.syncs['JournalSync'] && this.syncs['GlobalVarSync']) && Date.now() < until;) await nap(5);
    const doc = (this.w.server.playerStore.getCached(this.charId) ?? {}) as { inventory?: { id: string; n: number }[]; factions?: Record<string, { rank: number; reputation?: number; expelled?: boolean }>; memberVars?: Record<string, Record<string, Record<string, number>>> };
    const me = this.me, { stats, level, reputation, crime, liked, talked } = was.me;
    Object.assign(me, { stats, level, reputation, crime, liked, talked });
    this.offIds = new Set(was.offIds);
    for (const [k, v] of Object.entries((this.syncs['GlobalVarSync']?.['globals'] ?? {}) as Record<string, unknown>)) me.globals[lc(k)] = Number((v as { value?: number })?.value ?? v);
    for (const i of doc.inventory ?? []) me.items[lc(i.id)] = (me.items[lc(i.id)] ?? 0) + i.n;
    for (const [f, v] of Object.entries(doc.factions ?? {})) me.factions.set(lc(f), { rank: v.rank, reputation: v.reputation ?? 0, expelled: v.expelled === true });
    for (const refs of Object.values(doc.memberVars ?? {})) for (const [k, vars] of Object.entries(refs)) { const rec = this.w.data.recOf(k); if (rec) for (const [n, v] of Object.entries(vars)) this.ownLocal(rec, lc(n), v); }
  }
  logMatches(re: RegExp): string[] { return this.lines.filter((l) => re.test(l)); }
  close(): void { this.closed = true; this.tc.close(); }

  /** The runner teaches a topic its plan needs. Somebody who only stands beside another knows what they have been told, no more. */
  untaught = false;
  /** What a plan may need that the browser runner cannot do (s710: `needs`). */
  readonly can = ['woman', 'bribe'];
  async cmd(text: string): Promise<void> {
    if (this.closed) throw new Error('Target closed');
    const at = text.indexOf(':'), op = at < 0 ? text : text.slice(0, at), arg = at < 0 ? '' : text.slice(at + 1);
    const cut = arg.lastIndexOf(':'), head = arg.slice(0, cut), tail = arg.slice(cut + 1);
    switch (op) {
      case 'bot': return this.bot(text, arg);
      case 'snapto': { const p = arg.split(',').map(Number); await this.go(OUTDOOR.test(this.cell) ? cellAt(p[0]!, p[1]!) : this.cell, p); return; }
      case 'mwscript': { const m = /^(.*?):((?:Player|"|[A-Z]).*)$/s.exec(arg); if (!m) throw new Error(`model: ${text}`); this.lines.push(`mpTestRunScript: ${lc(m[1])} id=model`); const was = { ...this.me.gained }; await this.exec(m[2]!, lc(m[1])); this.me.gained = was; return; } // what a runner puts in the pack is no gift
      case 'door': return this.go(this.cell === '-2,-9' ? '-1,-9' : '-2,-9', this.cell === '-2,-9' ? [-4000, -70000, 100] : [-12000, -70000, 100]); // out by the nearest door
      case 'quest': return this.setStage(head, Number(tail), null);
      case 'gvar': return this.setGlobal(head, Number(tail));
      case 'give': return (await this.w.fetch?.(this, lc(arg))) ? undefined : this.addItem(arg, 1);
      case 'chest': { // chest:adopt:/open/put:
        const [what, ...rest] = arg.split(':'), id = lc(rest.join(':')), s = ((this.playing?.step.seams ?? []) as Row[]).find((x) => x['k'] === 'put');
        if (what === 'adopt') this.state['chestAdopted'] = id;
        if (what !== 'put' || !this.me.items[id]) return;
        await this.addItem(id, -1);
        this.state['chestPut'] = `${id}=moved`;
        if (s && lc((s['items'] as string[]).at(-1)) === id) await this.setLocal(lc(s['npc']), lc(s['name']), 1);
        return;
      }
      case 'use': { // put on: its script sets the global
        const id = lc(arg), s = ((this.playing?.step.seams ?? []) as Row[]).find((x) => x['k'] === 'worn' && x['id'] === id);
        if (!this.me.items[id]) return;
        this.me.worn.push(id);
        return !s?.['name'] || s['drawn'] ? undefined : s['npc'] ? this.setLocal(lc(s['npc']), lc(s['name']), 1) : this.setGlobal(String(s['name']), 1);
      }
      case 'stance': { // drawn: the speaker's script sees it
        const s = ((this.playing?.step.seams ?? []) as Row[]).find((x) => x['k'] === 'worn' && x['drawn']);
        this.state['stance'] = arg;
        return s && arg === 'weapon' && this.me.worn.includes(lc(s['id'])) ? this.setLocal(lc(s['npc']), lc(s['name']), 1) : undefined;
      }
      case 'equip': this.me.worn.push(lc(head)); return this.addItem(head, 1);
      case 'faction': return this.setFaction(head, { rank: Math.max(Number(tail), this.me.factions.get(lc(head))?.rank ?? 0) });
      case 'setskill': this.me.stats[lc(head)] = Number(tail); return;
      case 'setlevel': this.me.level = Number(arg); return;
      case 'mvar': { const c2 = head.lastIndexOf(':'); this.setLocal(lc(head.slice(0, c2)), lc(head.slice(c2 + 1)), Number(tail)); return; }
      case 'rest': this.hourOffset += Number(arg); return;
      case 'topic': if (this.untaught) throw new Error(`nobody has told them about "${arg}"`); this.learn([lc(arg)]); return;
      case 'countof': this.state['countOf'] = `${arg}=${this.me.items[lc(arg)] ?? 0}`; return;
      case 'count': this.state['count'] = String(this.me.items[lc(arg)] ?? 0); return;
      case 'lscript': { const near = ((this.playing?.step.seams ?? []) as Row[]).find((x) => x['k'] === 'led' && lc(x['npc']) === lc(head)); if (near) this.setLocal(lc(head), lc(near['name']), Number(near['value'])); }
        this.state['localScript'] = JSON.stringify({ nonce: tail, present: true, scripted: true, vars: { follownow: 1, ...(this.playing?.step.led ? { [this.playing.step.led]: 1 } : {}), ...(this.me.locals.get(lc(head)) ?? {}) } }); return; // it follows as soon as it is told to
      case 'activate': { const s = this.playing?.step; if (s?.reach?.touch && lc(s.reach.npc) === lc(arg)) { if (s.reach.takes) this.addItem(lc(arg), 1); return this.asScript(); } if (s?.activate && lc(s.npc) === lc(arg) && (s.laid || this.me.dead[lc(arg)])) this.setStage(questOf(this.playing!.plan), s.stage!, null); return; } // SadriTadera: her body looked at
      case 'hitnfat': case 'hitn': {
        const r = this.playing?.step.reach; // fought down to where its script speaks, not to the death
        return r?.strike && !r.strike.dead && lc(r.npc) === lc(head) ? this.asScript() : op === 'hitn' ? this.hit(lc(head)) : undefined;
      }
      case 'castspellat': { // spell:record; the script lets them die once all it asks for are on them
        if (this.playing?.step.reach?.cast && lc(this.playing.step.reach.npc) === lc(tail)) return this.asScript();
        const rec = lc(tail), means = (this.playing?.step.means ?? []) as string[];
        this.onThem.add(`${rec}|${lc(head)}`);
        return means.length && means.every((m) => this.onThem.has(`${rec}|${lc(m)}`)) ? this.hit(rec) : undefined;
      }
      case 'topics': case 'face': case 'sethp': return;
      case 'sethpbase': this.me.stats['health'] = Number(arg); return;
      case 'bounty': this.me.crime = Number(arg); return;
      default: throw new Error(`the model has no command ${op}`);
    }
  }

  // ---- where it is, and who is there

  async go(cell: string, pos: number[]): Promise<void> {
    // What a line gave the leader comes to a friend in the same talk after a second and a half (owedgives.ts, finding 2220): nobody is at the next door by then.
    const held = (): string | undefined => this.w.server.roster.get(this.playerId)?.owedGives?.find((g) => g.held)?.id;
    for (const until = Date.now() + 5_000; held() !== undefined && Date.now() < until;) await nap(50);
    if (held() !== undefined) this.note(`an item a line gave the leader never came to the friend: ${held()}`);
    const moved = cell !== this.cell || !this.seen.has(cell);
    this.pos = pos;
    if (moved) {
      const from = Date.now();
      this.seen.delete(cell);
      this.w.peer.claim(cell);
      this.tc.sendCellChange(cell, pos[0], pos[1], pos[2]);
      for (const until = Date.now() + 5_000; !this.seen.has(cell) && Date.now() < until;) await nap(5);
      this.waited('a cell entered', from);
      if (!this.seen.has(cell)) this.note(`a cell entered whose state never came: ${cell}`);
      this.cell = cell;
      this.version++;
      this.showSelves();
    }
    this.tc.sendMove({ x: pos[0]!, y: pos[1]!, z: pos[2]! });
    const r = this.playing?.step.reach;
    if (r && r.cell === cell && !r.touch && !r.strike && !r.cast && Math.hypot(r.pos[0]! - pos[0]!, r.pos[1]! - pos[1]!) < 400) this.asScript(); // it runs on whoever comes near
  }
  private around(): string[] {
    const m = /^(-?\d+),(-?\d+)$/.exec(this.cell);
    if (!m) return [this.cell];
    const out: string[] = [];
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) out.push(`${Number(m[1]) + x},${Number(m[2]) + y}`);
    return out;
  }
  private bodies(): { here: Body[]; off: string[] } {
    const here: Body[] = [], off: string[] = [], near = new Set(this.around());
    const want = (this.playing?.plan.steps ?? []).filter((s) => s.npc && s.cell && near.has(s.cell));
    for (const c of near) for (const b of this.w.data.inCell.get(c) ?? []) {
      if (this.offRefs.get(c)?.has(b.refKey!) || this.offIds.has(b.rec)) { off.push(b.rec); continue; }
      const gone = this.movedTo.get(b.rec);
      if (gone && !near.has(gone.cell)) continue;
      here.push(b);
    }
    for (const [rec, to] of this.movedTo) if (near.has(to.cell) && !this.offIds.has(rec) && !here.some((b) => b.rec === rec)) here.push({ rec, refKey: this.w.data.at.get(rec)?.[0]?.refKey ?? null, cell: to.cell, pos: to.pos });
    for (const [rec, cell] of this.brought) if (near.has(cell) && !here.some((b) => b.rec === rec)) here.push({ rec, refKey: null, cell, pos: null });
    // A victim another death brings (Ranes Ienith at his brother's), where the plan kills it.
    for (const s of (this.playing?.step.seams ?? []) as Row[]) { const rec = lc(s['npc']); if (s['k'] === 'dead' && near.has(String(s['cell'])) && !this.w.data.at.has(rec) && !here.some((b) => b.rec === rec)) here.push({ rec, refKey: null, cell: String(s['cell']), pos: null }); }
    // Someone the plan meets here whom the content does not place here: a script brings them.
    for (const s of want) { const rec = lc(s.npc); if (!off.includes(rec) && !here.some((b) => b.rec === rec) && !this.movedTo.has(rec)) here.push({ rec, refKey: null, cell: s.cell!, pos: s.pos ?? null }); }
    return { here, off };
  }
  private cache: { key: string; here: string; off: string } | null = null;
  private probe(): { key: string; here: string; off: string } {
    const key = `${this.cell}|${this.pos.join()}|${this.version}|${this.playing?.plan.id ?? ''}|${this.playing?.step.stage ?? ''}`;
    if (this.cache?.key === key) return this.cache;
    const { here, off } = this.bodies(), rows: Record<string, Row> = {};
    for (const b of here) {
      const dead = (b.refKey !== null && this.deadRefs.has(b.refKey)) || this.w.data.corpse(b.rec), r = rows[b.rec];
      if (r && (r['dead'] !== true || dead)) { r['n'] = Number(r['n']) + 1; continue; }
      const at = b.pos ?? [this.pos[0]! + 50, this.pos[1]!, this.pos[2]!];
      rows[b.rec] = { x: at[0], y: at[1], z: at[2], dead, hp: dead ? 0 : 50, n: Number(r?.['n'] ?? 0) + 1, fight: this.calmed(b.rec, here) ? 30 : this.w.data.fights.get(b.rec) ?? 30 };
    }
    return (this.cache = { key, here: JSON.stringify(rows), off: JSON.stringify(Object.fromEntries(off.filter((x) => !rows[x]).map((x) => [x, true]))) });
  }
  /** The speaker's own script lets them talk with the companion near (spuriousScript). */
  private readonly onThem = new Set<string>();
  private calmed(rec: string, here: Body[]): boolean { const s = this.playing?.step; return !!s?.beside && lc(s.npc) === rec && here.some((x) => x.rec === lc(s.beside)); }
  private living(rec: string): Body | null {
    if (this.w.data.corpse(rec)) return null;
    const all = this.bodies().here.filter((b) => b.rec === rec);
    return all.find((b) => b.refKey !== null && !this.deadRefs.has(b.refKey) && b.cell === this.cell) ?? all.find((b) => b.refKey === null || !this.deadRefs.has(b.refKey)) ?? null;
  }
  private waited(what: string, from: number): void { (this.w.waits?.[what] ?? (this.w.waits ? (this.w.waits[what] = []) : [])).push(Date.now() - from); }
  private note(what: string): void { this.w.notes.set(what, (this.w.notes.get(what) ?? 0) + 1); }

  private async hit(rec: string): Promise<void> {
    const b = this.living(rec);
    if (!b) { this.lines.push(`mpTestHit: no victim ${rec}`); return; }
    if (!b.refKey || !this.w.data.at.get(rec)?.some((p) => p.refKey === b.refKey && p.cell === b.cell)) {
      this.note('a victim a script brings: its death is counted here, the server is not asked');
      this.me.dead[rec] = (this.me.dead[rec] ?? 0) + 1;
      this.state['killCountOf'] = `${rec}=${this.me.dead[rec]}`;
    } else {
      const from = Date.now(), had = this.me.dead[rec] ?? 0, got = await this.w.peer.kill(this, b, this.w.data.fights.get(rec) ?? 30);
      this.lines.push(`combat: ${rec} ${got}`);
      if (got !== 'struck') this.note(`a blow that did not land: ${got}`);
      for (const until = Date.now() + 3_000; (this.me.dead[rec] ?? 0) <= had && got === 'struck' && Date.now() < until;) await nap(5);
      this.waited(got === 'struck' ? 'a kill told' : 'a blow refused', from);
      if ((this.me.dead[rec] ?? 0) > had) { this.deadRefs.add(b.refKey); this.version++; }
    }
    const s = this.playing?.step;
    // What the victims' own script adds up (trollsdead), once the last of them lies.
    const sum = ((s?.seams ?? []) as Row[]).find((x) => x['k'] === 'dead' && x['counts'] && lc(x['npc']) === rec)?.['counts'] as { npc?: string; name: string; value: number } | undefined;
    if (sum && ((s!.seams ?? []) as Row[]).every((x) => x['k'] !== 'dead' || (this.me.dead[lc(x['npc'])] ?? 0) >= Number(x['n'] ?? 1))) { if (sum.npc) this.setLocal(sum.npc, sum.name, sum.value); else this.setGlobal(sum.name, sum.value); }
    const falls = s?.falls, one = falls?.find((v) => v.npc === rec);
    if (falls && one) { // its script raises it until the last death, and the last one's writes the stage
      if ((this.me.dead[rec] ?? 0) < one.n) { await this.rise(b, s!.script); this.w.peer.raised(b.refKey!); this.deadRefs.delete(b.refKey!); this.version++; } else if (falls.every((v) => (this.me.dead[v.npc] ?? 0) >= v.n)) this.asScript();
      return;
    }
    if (s?.act === 'kill' && s.then && lc(s.npc) === rec) { this.brought.set(lc(s.then), this.cell); this.version++; return; } // Navil calls Ranes in; the second death writes the stage
    if (s?.act === 'script' && s.reach?.strike?.dead && lc(s.reach.npc) === rec && (this.me.dead[rec] ?? 0) > 0) return this.asScript();
    if (s?.act !== 'kill' || lc(s.then ?? s.npc) !== rec || s.activate || !((this.me.dead[rec] ?? 0) > 0)) return;
    // One death, two endings (a Morag Tong contract: 80 when it was seen, 90 when not): nobody saw it, unless a test says who did.
    this.also();
    if (this.witness && questOf(this.playing!.plan).toLowerCase().startsWith('mt_writ')) { this.setStage(questOf(this.playing!.plan), this.witness === 'seen' ? 80 : 90, null); return; }
    const ends = s.oneOf ?? this.playing!.plan.steps.filter((x) => x.act === 'kill' && lc(x.npc) === rec && x.script === s.script).map((x) => x.stage!);
    this.setStage(questOf(this.playing!.plan), Math.max(...ends), null);
  }
  /** The victim's own script orders Resurrect (CO_10's spriggans): said to the server as the client does, which takes their death back from this character. */
  private async rise(b: Body, script?: string): Promise<void> {
    const dead = (): boolean => this.w.server.world.viewerFacts?.(this.charId, b.cell)?.[b.refKey!]?.t === 'dead';
    if (!dead()) return;
    this.tc.sendEvent('ScriptEffect', { ref: refOf(b.refKey!), cellKey: b.cell, kind: 'resurrect', args: { order: true }, ...(script ? { script } : {}) });
    for (const until = Date.now() + 3_000; dead() && Date.now() < until;) await nap(5);
    if (dead()) this.note('a Resurrect the server did not take');
  }
  /** The stage a script of the game writes: here as the plan says, by the same event. */
  /** A script put the step's speaker at one of several places (CO_9: Carnius Magius): here the second. */
  asPlaced(): void { const s = this.playing!.step, at = s.spots?.[1] ?? s.spots?.[0]; if (at && this.movedTo.get(lc(s.npc)) === undefined) { this.movedTo.set(lc(s.npc), at); this.version++; } }
  asScript(): void { const p = this.playing!; if (p.step.stage !== undefined) this.setStage(questOf(p.plan), p.step.stage, null); this.also(); }
  private also(): void { for (const x of this.playing!.step.also ?? []) if (x.npc) this.setLocal(x.npc, x.name, x.value); else this.setGlobal(x.name, x.value); }

  // ---- what the character's engine changes, and tells the server

  private setStage(quest: string, stage: number, actor: string | null): void {
    const q = lc(quest);
    if ((this.me.journal[q] ?? -1) >= stage) return; // the engine's journal only goes up
    this.me.journal[q] = stage;
    this.tc.sendEvent('JournalEntry', { questId: q, index: stage, ...(actor ? { actor } : {}) });
    this.showSelves();
  }
  private setGlobal(name: string, value: number): void {
    if (this.me.globals[lc(name)] === value) return;
    this.me.globals[lc(name)] = value;
    this.state['globalVars'] = JSON.stringify(this.me.globals);
    this.tc.sendEvent('GlobalVarUpdate', { name: lc(name), value });
  }
  private ownLocal(npc: string, name: string, value: number): void {
    const l = this.me.locals.get(npc) ?? {};
    l[name] = value;
    this.me.locals.set(npc, l);
  }
  farLocals = false; // off unless a test asks for it: a local written on somebody out of sight is told too
  private setLocal(npc: string, name: string, value: number): void {
    this.ownLocal(npc, name, value);
    // Somebody out of sight (the slaves in the pit under Savile Imayn): the page watches them where they are placed, by member-writes.json (findings 130, 640).
    const b = this.living(npc) ?? (this.farLocals ? this.w.data.at.get(npc)?.map((p) => ({ cell: p.cell, refKey: this.w.data.inCell.get(p.cell)?.find((x) => x.rec === npc)?.refKey })).find((x) => x.refKey) : undefined);
    if (b?.refKey) this.tc.sendEvent('MemberVarUpdate', { ref: refOf(b.refKey), name, value, cellKey: b.cell, script: String(this.w.data.db.scriptOf.get(npc) ?? '') });
  }
  private setFaction(id: string, to: { rank?: number; reputation?: number; expelled?: boolean }): void {
    const f = { rank: 0, reputation: 0, expelled: false, ...this.me.factions.get(lc(id)), ...to };
    this.me.factions.set(lc(id), f);
    if (f.rank > 0) this.tc.sendEvent('FactionUpdate', { factionId: lc(id), rank: f.rank, reputation: f.reputation, expelled: f.expelled });
  }
  private gain(id: string, n: number): void { this.me.gained[lc(id)] = (this.me.gained[lc(id)] ?? 0) + n; this.addItem(id, n); }
  private addItem(id: string, n: number): void {
    const had = this.me.items[lc(id)] ?? 0, now = Math.max(0, had + n);
    if (now === had) return;
    this.me.items[lc(id)] = now;
    if (n > 0) this.tc.sendEvent('ItemGain', { items: [{ id: lc(id), n, why: 'script' }] });
    this.tc.sendEvent('PlayerInventory', { items: Object.entries(this.me.items).filter(([, k]) => k > 0).map(([i, k]) => ({ id: i, n: k })), itemStates: {}, isrc: 1 });
  }
  /** A thing the server has just answered for: in the pack, said as the pack is said after every take. */
  took(id: string, n: number): void {
    this.me.items[lc(id)] = Math.max(0, (this.me.items[lc(id)] ?? 0) + n);
    this.tc.sendEvent('PlayerInventory', { items: Object.entries(this.me.items).filter(([, k]) => k > 0).map(([i, k]) => ({ id: i, n: k })), itemStates: {}, isrc: 1 });
  }
  private learn(topics: string[]): void {
    const fresh = topics.filter((t) => !this.me.topics.has(t));
    for (const t of fresh) this.me.topics.add(t);
    if (fresh.length) this.tc.sendEvent('TopicsLearned', { topics: fresh });
  }

  // ---- a result script

  private value(term: string, self: string | null): number {
    const t = term.trim().replace(/^\((.*)\)$/s, '$1').trim();
    if (/^-?[\d.]+$/.test(t)) return Number(t);
    const sum = /^(.+?)\s+([+-])\s+(.+)$/.exec(t);
    if (sum) return this.value(sum[1]!, self) + (sum[2] === '+' ? 1 : -1) * this.value(sum[3]!, self);
    const m = /^(?:"?([^">]+?)"?\s*->\s*)?([a-z_]\w*)\s*,?\s*(?:"([^"]*)"|([^\s"]+))?/i.exec(t);
    if (!m) return NaN;
    const who = m[1] ? lc(m[1]) : self, fn = lc(m[2]), a = lc(m[3] ?? m[4] ?? ''), me = this.me, npc = who ? this.w.data.speaker(who) : null;
    const fac = me.factions.get(a || lc(npc?.faction));
    switch (fn) {
      case 'getjournalindex': return me.journal[a] ?? 0;
      case 'getdeadcount': return me.dead[a] ?? 0;
      case 'getitemcount': return me.items[a] ?? 0;
      case 'getpcrank': return (fac?.rank ?? 0) - 1;
      case 'getpcfacrep': return fac?.reputation ?? 0;
      case 'pcexpelled': return fac?.expelled ? 1 : 0;
      case 'getdisposition': return npc ? this.disposition(npc) : 50;
      case 'getlevel': return me.level;
      case 'getreputation': return me.reputation;
      case 'getpccrimelevel': return me.crime;
      case 'menumode': return 1;
      case 'random': return 0;
      case 'getdisabled': return who && this.offIds.has(who) ? 1 : 0;
      default:
    }
    if (who === 'player' && /^get/.test(fn)) return me.stat(fn.slice(3));
    const own = self ? me.locals.get(self)?.[fn] : undefined;
    if (own !== undefined) return own;
    if (fn in me.globals || this.w.data.db.globals.has(fn)) return me.globals[fn] ?? this.w.data.db.globals.get(fn);
    if (!a && !m[1]) return 0; // a local nobody has set
    this.note(`a result asks ${fn}, which the model does not know: false`);
    return NaN;
  }
  private holds(cond: string, self: string | null): boolean {
    const t = cond.trim().replace(/^\((.*)\)$/s, '$1');
    const m = /^(.*?)(==|>=|<=|!=|>|<|=)(.*)$/s.exec(t);
    if (!m) return this.value(t, self) !== 0;
    const a = this.value(m[1]!, self), b = this.value(m[3]!, self);
    switch (m[2]) { case '==': case '=': return a === b; case '>=': return a >= b; case '<=': return a <= b; case '!=': return a !== b; case '>': return a > b; default: return a < b; }
  }
  private async exec(text: string, self: string | null): Promise<void> {
    const frames: { on: boolean; taken: boolean }[] = [];
    for (const raw of String(text ?? '').split(/\r?\n/)) {
      const line = raw.replace(/;.*$/, '').trim();
      if (!line) continue;
      const k = /^(if|elseif|else|endif|begin|end|return|short|long|float)\b(.*)$/i.exec(line), top = frames.at(-1);
      const outer = (n: number): boolean => frames.slice(0, n).every((f) => f.on);
      if (k) {
        const w = lc(k[1]);
        if (w === 'if') { const on = outer(frames.length) && this.holds(k[2]!, self); frames.push({ on, taken: on }); }
        else if (w === 'elseif' && top) { top.on = !top.taken && outer(frames.length - 1) && this.holds(k[2]!, self); top.taken ||= top.on; }
        else if (w === 'else' && top) { top.on = !top.taken; top.taken = true; }
        else if (w === 'endif') frames.pop();
        else if (w === 'return' && outer(frames.length)) return;
        continue;
      }
      if (outer(frames.length)) await this.run(line, self);
    }
  }
  private async run(line: string, self: string | null): Promise<void> {
    const set = /^set\s+(\S+|"[^"]+"\.\w+)\s+to\s+(.*)$/i.exec(line);
    if (set) {
      const v = this.value(set[2]!, self), dot = /^"?([^".]+)"?\.(\w+)$/.exec(set[1]!), name = lc(set[1]);
      if (Number.isNaN(v)) return;
      if (dot) this.setLocal(lc(dot[1]), lc(dot[2]), v);
      else if (this.w.data.db.globals.has(name)) this.setGlobal(name, v);
      else if (self) this.setLocal(self, name, v);
      return;
    }
    const arrow = /^(?:"([^"]+)"|([^\s"]+?))\s*->\s*(.*)$/.exec(line);
    const words = [...(arrow ? arrow[3]! : line).matchAll(/"([^"]*)"|([^\s,"]+)/g)].map((x) => x[1] ?? x[2]!);
    if (!words.length) return;
    const op = lc(words[0]).replace(/:$/, ''), a = words.slice(1), ref = arrow ? lc(arrow[1] ?? arrow[2]) : null, who = ref ?? self, me = this.me;
    const num = (i: number): number => { const v = this.value(String(a[i] ?? '0'), self); return Number.isNaN(v) ? 0 : v; };
    const fac = lc(a.find((x) => !/^-?[\d.]+$/.test(x)) ?? this.w.data.speaker(self ?? '')?.faction);
    const f = me.factions.get(fac);
    switch (op) {
      case 'journal': case 'setjournalindex': this.setStage(a[0]!, num(1), self); return;
      case 'additem': if (ref === 'player') this.gain(a[0]!, num(1)); return;
      case 'addspell': { // the speaker's own script asks for it every frame
        const s = ((this.playing?.step.seams ?? []) as Row[]).find((x) => x['k'] === 'spell' && lc(x['id']) === lc(a.join(' ')));
        if (ref === 'player' && s) this.setLocal(lc(s['npc']), lc(s['name']), 1);
        return;
      }
      case 'addsoulgem': { // the speaker's own script counts the filled gems (StrongSoulCheck), as the plan's seam says
        if (ref === 'player') this.gain(a[1]!, 1);
        const s = ((this.playing?.step.seams ?? []) as Row[]).find((x) => x['k'] === 'soul' && lc(x['id']) === lc(a[0]));
        if (s) this.setLocal(lc(s['npc']), lc(s['name']), Number(s['value']));
        return;
      }
      case 'removeitem': if (ref === 'player') { if (me.gained[lc(a[0])]) me.gained[lc(a[0])] = Math.max(0, me.gained[lc(a[0])]! - num(1)); me.worn = me.worn.filter((x) => x !== lc(a[0])); this.addItem(a[0]!, -num(1)); } return;
      case 'placeatpc': this.brought.set(lc(a[0]), this.cell); this.version++; return;
      case 'addtopic': this.learn([lc(a[0])]); return;
      case 'goodbye': if (this.talk) this.talk.goodbye = true; return;
      case 'choice': if (this.talk) { for (let i = 1; i < a.length; i += 2) this.talk.choices.push(Number(a[i])); this.talk.inChoice = this.talk.choices.length > 0; } return;
      case 'pcjoinfaction': if (!(f && f.rank > 0)) this.setFaction(fac, { rank: 1 }); return;
      case 'pcraiserank': this.setFaction(fac, { rank: Math.min(10, (f?.rank ?? 0) + 1) }); return;
      case 'pclowerrank': this.setFaction(fac, { rank: Math.max(0, (f?.rank ?? 0) - 1) }); return;
      case 'pcexpell': this.setFaction(fac, { expelled: true }); return;
      case 'pcclearexpelled': this.setFaction(fac, { expelled: false }); return;
      case 'modpcfacrep': this.setFaction(fac, { reputation: (f?.reputation ?? 0) + num(0) }); return;
      case 'setpcfacrep': this.setFaction(fac, { reputation: num(0) }); return;
      case 'moddisposition': if (who) me.liked[who] = (me.liked[who] ?? 0) + num(0); return;
      case 'setdisposition': if (who) { const n = this.w.data.speaker(who); if (n) me.liked[who] = num(0) - this.w.data.baseDisposition(n, me); } return;
      case 'modreputation': if (ref === 'player') me.reputation += num(0); return;
      case 'setreputation': if (ref === 'player') me.reputation = num(0); return;
      case 'setpccrimelevel': me.crime = num(0); return;
      case 'modpccrimelevel': me.crime = Math.max(0, me.crime + num(0)); return;
      case 'startscript': { // the game's Vampire_<Clan>_PC; other scripts are the plan's to report
        const clan = /^vampire_(aundae|berne|quarra)_pc$/.exec(lc(a[0]))?.[1];
        if (!clan) { // who it moves, hides or lays dead at once (SadriThief)
          let depth = 0;
          for (const raw of String(this.w.data.db.scripts.get(lc(a[0])) ?? '').split(/\r?\n/)) {
            const l = raw.replace(/;.*$/, '').trim();
            if (/^if\b/i.test(l)) depth++; else if (/^endif\b/i.test(l)) depth--;
            else if (!depth && /->\s*(?:position(?:cell)?|enable|disable|sethealth)\b/i.test(l)) await this.run(l, null);
          }
          return;
        }
        this.setGlobal('PCVampire', 1);
        this.setGlobal('VampClan', ['aundae', 'berne', 'quarra'].indexOf(clan) + 1);
        return;
      }
      case 'sethealth': if (who && who !== 'player' && num(0) === 0) { for (const p of this.w.data.at.get(who) ?? []) this.deadRefs.add(p.refKey); this.version++; } return;
      case 'enable': case 'disable': if (who) this.show(who, op === 'enable', self); return;
      case 'positioncell': { // the name of an outdoor cell only says outdoors: x and y say where
        const name = lc(a.slice(4).join(' ')), p = [num(0), num(1), num(2)], inside = name === this.playing?.step.cell || name === this.playing?.step.reach?.cell || [...this.w.data.at.values()].some((all) => all.some((x) => x.cell === name)), cell = inside ? name : cellAt(p[0]!, p[1]!);
        if (ref === 'player') await this.go(cell, p); else if (who) { this.movedTo.set(who, { cell, pos: p }); this.version++; } return; }
      case 'position': { // whoever is indoors, but for the player, is moved about in there
        const p = [num(0), num(1), num(2)], now = who ? this.movedTo.get(who)?.cell ?? this.w.data.at.get(who)?.[0]?.cell ?? '' : '', cell = ref === 'player' || !now || /^-?\d+,-?\d+$/.test(now) ? cellAt(p[0]!, p[1]!) : now;
        if (ref === 'player') await this.go(cell, p); else if (who) { this.movedTo.set(who, { cell, pos: p }); this.version++; } return; }
      default: {
        const st = /^(set|mod)([a-z]+)$/.exec(op);
        if (ref === 'player' && st) { me.stats[st[2]!] = st[1] === 'set' ? num(0) : me.stat(st[2]!) + num(0); return; }
        if (/^[a-z]+$/.test(op)) this.note(`not done by the model: ${op}`);
      }
    }
  }
  /** The server says so, whatever this page's own Startup hid. */
  private stands(refKey: string): void { const rec = this.w.data.recOf(refKey); if (rec) this.offIds.delete(rec); }
  private show(id: string, on: boolean, self: string | null): void {
    if (on) this.offIds.delete(id); else this.offIds.add(id);
    this.version++;
    const near = new Set(this.around());
    for (const p of this.w.data.at.get(id) ?? []) {
      if (!near.has(p.cell)) continue;
      const s = this.offRefs.get(p.cell) ?? new Set();
      if (on) s.delete(p.refKey); else s.add(p.refKey);
      this.offRefs.set(p.cell, s);
      this.tc.sendEvent('ObjectEnabled', { ref: refOf(p.refKey), cellKey: p.cell, enabled: on, script: `@dialogue:${self ?? id}` });
    }
  }

  // ---- a conversation

  /** Finding 436, the part of cutmenu.lua for a line that writes a stage and asks: the server keeps the menu, hands it to a
   *  friend it credits with the stage, and the next talk opens on it. Off unless a test asks for it, and then `bot:menu:<npc>`
   *  is that talk: `bot:talk` stays on the greeting a plan names, for the walkers that leave a menu and ask again. */
  keepsMenus = false; // tells the server of every such menu
  opensMenus = false; // and every talk with that speaker opens on it, as in the game (`bot:menu:` does it once)
  private menus = new Map<string, Row>();
  /** The menu that opens in place of this speaker's greeting, if one is left. */
  keptMenu(npc: string): Row | undefined {
    const m = this.menus.get(npc);
    return m && (!m['quest'] || (this.me.journal[lc(m['quest'])] ?? 0) === m['stage']) ? m : undefined;
  }

  disposition(npc: Any): number { return Math.max(0, Math.min(100, Math.round(this.w.data.baseDisposition(npc, this.me) + (this.me.liked[npc.id] ?? 0)))); }
  get openChoices(): number[] { return this.talk?.choices ?? []; }
  private ask(topic: string, choice?: number): ReturnType<Data['answer']> {
    const npc = this.talk!.npc, me = this.me;
    return this.w.data.answer({ npc: npc.id, topic, cell: this.talk!.body?.cell ?? this.cell, state: {
      journal: me.journal, globals: me.globals, items: me.items, dead: me.dead, choice: choice ?? -1, locals: { ...this.w.data.declared(npc.id), ...me.locals.get(npc.id), ...this.byHour(npc.id) },
      factions: Object.fromEntries([...me.factions].filter(([, v]) => v.rank > 0).map(([f, v]) => [f, v.rank - 1])),
      funcs: this.w.data.funcs(npc, me), disposition: { [npc.id]: this.disposition(npc) } } });
  }
  /** What the speaker's own script reads off the clock (sleeperScript: sleeperOn at night), once the plan moved it there. */
  private byHour(npc: string): Record<string, number> {
    const p = this.playing;
    const s = p && lc(p.step.npc) === npc ? ((p.step.seams ?? []) as Row[]).find((x) => x['k'] === 'hour') : undefined;
    const m = /^local (\w+) eq (-?\d+):/.exec(String(s?.['why'] ?? ''));
    return m ? { [m[1]!]: Number(m[2]) } : {};
  }
  /** Finding 436 (cutmenu.lua M.line): a line that writes a stage, or takes an item, and asks keeps its
   *  menu until any other line of that speaker answers it; the next talk opens on it, while the quest is
   *  still at that stage and an answer still has a line (dialoguemanagerimp.cpp reopenMenu). */
  private keepMenu(got: ReturnType<Data['answer']>): void {
    const npc = this.talk!.npc.id, text = String(got.result ?? '').replace(/;.*$/gm, ''), cur = this.menus.get(npc);
    const asks = /^\s*choice[\s,"]/im.test(text) && !/^\s*goodbye\s*$/im.test(text);
    const j = /^\s*journal[\s,]+"?([^"\s,]+)"?[\s,]+(\d+)/im.exec(text), topic = got.dial ?? this.talk!.dial, info = got.info!;
    let m: Row | undefined;
    if (asks && j) m = { topic, info, quest: lc(j[1]), stage: Number(j[2]) };
    else if (asks && (cur || /^\s*"?player"?\s*->\s*removeitem/im.test(text))) m = { topic, info, ...(cur?.['quest'] ? { quest: cur['quest'], stage: cur['stage'] } : {}) };
    if (!m && !cur) return;
    if (m) this.menus.set(npc, m); else this.menus.delete(npc);
    this.tc.sendEvent('DialogueMenu', { npc, ...(m ? { menu: m as never } : {}) });
  }
  private reopened(): Row[] | null {
    const t = this.talk!, m = this.keptMenu(t.npc.id);
    if (!m) return null;
    const topic = lc(m['topic']), info = String(m['info']);
    const values = [...String(this.w.data.db.dials.get(topic)?.infos.get(info)?.result ?? '').replace(/;.*$/gm, '').matchAll(/^\s*choice\b(.*)$/gim)].flatMap((x) => [...x[1]!.matchAll(/"[^"]*"\s*,?\s*(\d+)/g)].map((y) => Number(y[1])));
    if (!values.some((n) => this.ask(topic, n).choice)) return null;
    t.dial = topic;
    t.choices = values;
    t.inChoice = true;
    return [{ type: 'topic', topic, info, actor: t.npc.id }];
  }
  private offer(): string[] { return [...this.me.topics].filter((t) => this.w.data.has(this.talk!.npc, t) && this.ask(t).info !== null); }
  private async say(type: string, got: ReturnType<Data['answer']>, topic: string): Promise<Row[]> {
    const t = this.talk!;
    t.choices = [];
    t.inChoice = false;
    t.dial = got.dial ?? t.dial;
    for (const u of got.unsure) this.note(`a line passed over unjudged: ${u.why}`);
    if (this.keepsMenus) this.keepMenu(got);
    await this.exec(got.result ?? '', t.npc.id);
    // Topics named in the text (addTopicsFromText): the ones this speaker can answer.
    const text = lc(got.text);
    this.learn([...this.w.data.db.dials.values()].filter((d: Any) => d.type === 0 && text.includes(d.id) && !this.me.topics.has(d.id) && this.w.data.has(t.npc, d.id)).map((d: Any) => d.id as string));
    t.offered = this.offer();
    return [{ type, topic, info: got.info, actor: t.npc.id }];
  }
  /** The server takes two new conversations a second, ten at once (quests.ts RATES): no player is faster. */
  private talkBudget = { n: 10, at: Date.now() };
  private async askLock(b: Body, want: boolean): Promise<Row> {
    if (want) {
      for (const t = this.talkBudget; ; await nap(50)) {
        const now = Date.now();
        t.n = Math.min(9, t.n + (now - t.at) * 0.0018);
        t.at = now;
        if (t.n >= 1) { t.n--; break; }
      }
    }
    const p = new Promise<Row>((r) => { this.lockAnswer = r; setTimeout(() => r({ granted: false, reason: 'no answer in 10 s' }), 10_000).unref(); });
    const from = Date.now();
    this.tc.sendEvent('DialogueLock', { ref: refOf(b.refKey!), cellKey: b.cell, want });
    const v = await p;
    this.waited(want ? (v['granted'] === true ? 'talk granted' : `talk refused: ${String(v['reason'])}`) : 'talk ended', from);
    this.lockAnswer = null;
    return v;
  }
  private async hangUp(): Promise<void> {
    const b = this.talk?.body;
    this.talk = null;
    if (b && this.lock?.['granted'] === true) await this.askLock(b, false);
    this.lock = null;
  }
  private async bot(cmd: string, arg: string): Promise<void> {
    const at = arg.indexOf(':'), op = at < 0 ? arg : arg.slice(0, at), a = at < 0 ? '' : lc(arg.slice(at + 1));
    const gold0 = this.me.items['gold_001'] ?? 0;
    const done = (ok: boolean, result: string, responses: Row[] = [], more: Row = {}): void => {
      const t = this.talk, gold = this.me.items['gold_001'] ?? 0;
      this.state['bot'] = JSON.stringify({ seq: ++this.seq, cmd, ok, result, info: responses.at(-1)?.['info'] ?? '', responses, topics: t?.offered ?? [], choices: t?.choices ?? [], inChoice: t?.inChoice ?? false,
        goodbye: t?.goodbye ?? false, mode: t ? 'Dialogue' : 'none', gold, goldDelta: gold - gold0, ...(t ? { disposition: this.disposition(t.npc) } : {}), ...more });
    };
    switch (op) {
      case 'menu': // a talk that opens on the menu left with this speaker
      case 'talk': {
        if (this.talk) return done(false, 'window-open:Dialogue');
        const npc = this.w.data.speaker(a), b = this.living(a);
        if (!npc || !b) return done(false, 'no-npc');
        this.lock = null;
        this.me.globals['random100'] = Math.floor(this.roll() * 100); // Main's, every frame; no client sends it
        // The server knows an actor where the content puts it, or where the peer said it went.
        const home = b.refKey !== null && (this.w.data.at.get(a) ?? []).some((p) => p.refKey === b.refKey && p.cell === b.cell);
        if (home) {
          const v = await this.askLock(b, true);
          this.lock = { granted: v['granted'] === true, ref: a, ...(v['reason'] ? { reason: v['reason'] } : {}) };
          if (v['granted'] !== true) { this.lines.push(`the server refused the talk with ${a}: ${JSON.stringify(v)}`); return done(false, `refused by the server: ${String(v['reason'] ?? 'no reason')}`); }
        } else { this.note('a speaker a script brings or moves: the server is not asked for the talk'); this.lock = { granted: true, ref: a }; }
        this.talk = { npc, body: home ? b : null, dial: '', choices: [], inChoice: false, goodbye: false, offered: [] };
        const left = op === 'menu' || this.opensMenus ? this.reopened() : null;
        if (left) { this.me.talked.add(a); return done(true, 'ok', left, { npc: a }); }
        const got = this.ask('greeting');
        if (!got.info) { await this.hangUp(); return done(false, 'closed-again'); }
        const said = await this.say('greeting', got, 'greeting');
        this.me.talked.add(a);
        return done(true, 'ok', said, { npc: a });
      }
      case 'topics': return this.talk ? done(true, 'ok') : done(false, 'no-dialogue');
      case 'topic': {
        const t = this.talk;
        if (!t) return done(false, 'no-dialogue');
        if (t.goodbye) return done(false, 'goodbye');
        if (t.inChoice) return done(false, 'in-choice');
        if (!t.offered.includes(a)) return done(false, 'not-offered');
        const got = this.ask(a);
        return got.info ? done(true, 'ok', await this.say('topic', got, a)) : done(false, 'no-response');
      }
      case 'choice': {
        const t = this.talk;
        if (!t) return done(false, 'no-dialogue');
        if (!t.choices.includes(Number(a))) return done(false, `no-choice (open: ${t.choices.join()})`);
        const got = this.ask(t.dial, Number(a));
        t.choices = [];
        t.inChoice = false;
        return got.info ? done(true, 'ok', await this.say('choice', got, t.dial)) : done(false, 'no-response');
      }
      case 'bye': case 'close': await this.hangUp(); return done(true, 'ok');
      case 'disp': { const n = this.w.data.speaker(a); return n ? done(true, 'ok', [], { npc: a, disposition: this.disposition(n) }) : done(false, 'no-npc'); }
      default: return done(false, `the model has no bot command ${op}`);
    }
  }
}

// ---------------------------------------------------------------- a new login finds it all again

const HOURS = new Set(['gamehour', 'day', 'month', 'year', 'dayspassed', 'timescale', 'random100']);
/** What a character's new login does not give back, or gives back wrong. */
export async function relogDiff(w: World, was: ModelClient): Promise<string[]> {
  const out: string[] = [];
  await was.tc.closed;
  const c = await ModelClient.join(w, was.name, true);
  try {
    for (const until = Date.now() + 5_000; !(c.synced('JournalSync') && c.synced('GlobalVarSync')) && Date.now() < until;) await nap(10);
    const j = Object.fromEntries(Object.entries((c.synced('JournalSync')?.['quests'] ?? {}) as Record<string, number>).map(([q, n]) => [lc(q), n]));
    for (const [q, n] of Object.entries(was.me.journal)) if (j[q] !== n) out.push(`journal ${q}: played to ${n}, back at ${j[q] ?? 'nothing'}`);
    for (const [q, n] of Object.entries(j)) if (was.me.journal[q] === undefined) out.push(`journal ${q}: never played, back at ${n}`);
    const g = Object.fromEntries(Object.entries((c.synced('GlobalVarSync')?.['globals'] ?? {}) as Record<string, unknown>).map(([k, v]) => [lc(k), Number((v as { value?: number })?.value ?? v)]));
    for (const [k, v] of Object.entries(was.me.globals)) if (!HOURS.has(k) && (g[k] ?? w.data.db.globals.get(k) ?? 0) !== v) out.push(`global ${k}: ${v}, back as ${g[k] ?? 'the default'}`);
    for (const [k, n] of Object.entries(was.me.dead)) if (was.me.dead[k] !== c.me.dead[k] && c.me.dead[k] !== undefined) out.push(`kills of ${k}: ${n}, back as ${c.me.dead[k]}`);
    const doc = w.server.playerStore.getCached(was.charId) as { factions?: Record<string, { rank: number; reputation?: number; expelled?: boolean }> } | undefined;
    const kept = Object.fromEntries(Object.entries(doc?.factions ?? {}).map(([f, v]) => [lc(f), v]));
    for (const [f, v] of was.me.factions) if (v.rank > 0 && (kept[f]?.rank !== v.rank || (kept[f]?.expelled ?? false) !== v.expelled)) out.push(`faction ${f}: rank ${v.rank}${v.expelled ? ' expelled' : ''}, kept as ${JSON.stringify(kept[f] ?? null)}`);
  } finally { c.close(); }
  return out;
}

// ---------------------------------------------------------------- the run

/** `[sharing] scriptClasses` of the worlds the walks play in: on, as the game ships from Christmas 2026 (OT3-2755); OMW_SCRIPT_CLASSES=off for the other. */
export const CLASSES_ON = process.env.OMW_SCRIPT_CLASSES !== 'off';

export async function openWorld(plans: Plan[], dataDir: string, tables: string, { realChecks = false, scale = 1800, scriptClasses = CLASSES_ON, rules = {}, more = {}, libs }: { realChecks?: boolean; scale?: number; scriptClasses?: boolean; rules?: Record<string, unknown>; more?: Record<string, unknown>; libs: Any }): Promise<World & { close(): Promise<void> }> {
  const { startServer } = await import('../src/server');
  const files = CONTENT.map((f) => join(dataDir, f)).filter((f) => existsSync(f));
  const db = libs.filter.loadDialogue(files);
  const data = new Data(db, libs.foot.fightsOf(files), { answer: libs.filter.answer, speakerFits: libs.plans.speakerFits, decodeCond: libs.plans.decodeCond, estimatedDisposition: libs.plans.estimatedDisposition, skills: libs.plans.SKILLS, attributes: libs.plans.ATTRIBUTES }, plans);
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: {
    server: { password: 'model-peer', maxPlayers: 4000 }, time: { scale }, rules: { restSky: 'personal', ...rules }, sharing: { scriptClasses },
    limits: { harness: !realChecks, maxConnsPerIp: 1000, loginPerMinPerIp: 1_000_000, probationHours: 0, cellLoadsPer10s: 0 },
    ...(realChecks ? { login: { allowHarnessAuth: true } } : {}), ...more,
  } as never });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  const tc = await TestClient.connect(server.port, 'omw-mp.2', '/ws', {}, true);
  tc.system = true;
  tc.hello(MANIFEST);
  await tc.waitJson('SessionHelloOk');
  tc.sendJson({ t: 'SessionRegister', account: 'simpeer-world', password: 'model-peer', serverPassword: 'model-peer' });
  tc.playerId = (await tc.waitJson('SessionWelcome'))['playerId'] as number;
  const peer = new Peer(tc, server);
  tc.sendJson({ t: 'SessionReady' });
  peer.tc.sendCellChange(START.cell, START.pos[0], START.pos[1], START.pos[2]);
  const { absGameHours } = await import('../src/core/worldstate');
  const cells = (server.world as unknown as { cells: { worldM7(): { time: never } } }).cells;
  return { data, server, peer, notes: new Map(), selfShown: scriptClasses ? selfShownOf(tables) : new Map(), hours: () => absGameHours(cells.worldM7().time), close: async () => { tc.close(); await server.flush(); await server.close(); } };
}

export async function loadLibs(): Promise<Any> {
  const mp = (f: string): Promise<Any> => import(pathToFileURL(join(import.meta.dirname, '..', '..', 'wasm-build', 'mp-scenarios', f)).href);
  const tool = (f: string): Promise<Any> => import(pathToFileURL(join(import.meta.dirname, '..', 'tools', f)).href);
  process.env.QUEST_KEEPALIVE = '0'; // nobody can hurt it (read when s710 is loaded)
  return { filter: await tool('dialogue-filter.mjs'), plans: await tool('quest-plans.mjs'), foot: await tool('quest-foot.mjs'), crew: await mp('_qmcrew.mjs'), fast: await mp('_qmfast.mjs'), s710: await mp('s710-quest-matrix.mjs'), s2073: await mp('s2073-quest-matrix-fast.mjs') };
}

/** Play `plans` in one mode; the result files are the fast matrix's own. */
export async function playMode(w: World, libs: Any, o: { plans: Plan[]; cells: Row; foot: Row; mode: string; dir: string; seats: number; size: number; minutes: number; log: (s: string) => void; label?: string; onStep?: (c: ModelClient, plan: Plan, step: Step) => void | Promise<void> }): Promise<{ crew: Any; relogs: string[] }> {
  Object.assign(libs.s710.PACE, { states: false, move: 0, snap: 0, seam: 0, global: 10, poll: 10 });
  const text: string[] = [];
  const stop = onLog((e) => { const l = JSON.stringify(e); text.push(l); if (process.env.QM_TRACE && l.includes(process.env.QM_TRACE)) o.log(l); });
  const checks: Promise<void>[] = [], relogs: string[] = [];
  const ctx = {
    log: o.log, sleep: (ms: number) => nap(Math.min(ms, 10)),
    serverLogSince: (mark: number) => ({ text: text.slice(mark).join('\n') + '\n', mark: text.length }),
  };
  const friends: ModelClient[] = [], player = (c: ModelClient) => w.server.roster.get(c.playerId);
  const awake = o.mode === 'party' ? setInterval(() => { for (const c of friends) { const p = c.closed ? undefined : player(c); if (p) p.lastInputAt = p.lastActivityAt = Date.now(); } }, 500) : undefined; // nobody at an empty chair is credited
  const crew = await libs.crew.runCrew(ctx, {
    together: async ([a, b]: ModelClient[]) => { // mode party: two friends, the first leads
      const p = player(a!), q = player(b!);
      if (!p || !q) throw new Error('a friend is not in the world');
      const said = [w.server.social.partyInvite(p, q.accountKey), w.server.social.partyAccept(q, p.accountKey)];
      if (said.some((x) => x !== 'ok')) throw new Error(`no party: ${said.join(', ')}`);
      friends.push(a!, b!);
    },
    plans: o.plans, cells: o.cells, foot: o.foot, mode: o.mode, seats: o.seats, size: o.size, minutes: o.minutes, dir: o.dir, freeGB: -1000, standsAgainMs: 6_000,
    launch: async (label: string) => {
      const c = await ModelClient.join(w, `${o.label ?? ''}${label}`);
      c.keepsMenus = c.opensMenus = true;
      const close = c.close.bind(c);
      c.close = () => { if (c.closed) return; close(); checks.push(relogDiff(w, c).then((d) => { for (const x of d) relogs.push(`${c.name}: ${x}`); }, (e) => { relogs.push(`${c.name}: no new login: ${String((e as Error).message)}`); })); };
      return c;
    },
    playOne: async (cx: Any, c: ModelClient, cells: Any, plan: Plan, step: Step, side: number) => {
      c.playing = { plan, step };
      c.me.female = plan.needs === 'woman';
      await o.onStep?.(c, plan, step);
      if (step.act === 'script' && !step.reach) c.asScript(); // with a `reach` the script answers when the character has gone there
      if (step.spots) c.asPlaced();
      return libs.s710.playStep(cx, c, cells, plan, step, side);
    },
  });
  await Promise.all(checks);
  clearInterval(awake);
  stop();
  return { crew, relogs };
}

async function main(): Promise<void> {
  const { values: v } = parseArgs({ options: { 'data-dir': { type: 'string' }, tables: { type: 'string' }, out: { type: 'string' }, plans: { type: 'string' }, foot: { type: 'string' }, modes: { type: 'string', default: 'solo pair' }, filter: { type: 'string' }, seats: { type: 'string', default: '12' }, size: { type: 'string', default: '10' }, minutes: { type: 'string', default: '60' }, 'real-checks': { type: 'boolean' } } });
  if (!v['data-dir'] || !v.tables || !v.out) throw new Error('questmodel: --data-dir <Data Files> --tables <build-tables.sh output> --out <dir>');
  const out = v.out, say = (s: string): void => { process.stderr.write(s + '\n'); };
  const write = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((s: string, ...r: never[]) => (typeof s === 'string' && s.startsWith('{"ts"') ? true : write(s, ...r))) as typeof process.stdout.write;
  mkdirSync(out, { recursive: true });
  const libs = await loadLibs(), files = CONTENT.map((f) => join(v['data-dir']!, f)).filter((f) => existsSync(f));
  const built = v.plans ? JSON.parse(readFileSync(v.plans, 'utf8')) : libs.plans.buildPlans(files, {});
  const foot = v.foot ? JSON.parse(readFileSync(v.foot, 'utf8')) : libs.foot.footprints(built.plans, files);
  const re = v.filter ? new RegExp(v.filter, 'i') : null;
  const plans = (built.plans as Plan[]).filter((p) => !re || re.test(p.id));
  const w = await openWorld(built.plans, v['data-dir'], v.tables, { realChecks: v['real-checks'] === true, libs });
  try {
    for (const mode of v.modes!.split(/\s+/)) {
      const t0 = Date.now();
      const r = await playMode(w, libs, { plans, cells: built.cells, foot, mode, dir: out, seats: Number(v.seats), size: Number(v.size), minutes: Number(v.minutes), log: say, label: `${mode[0]}${readdirSync(out).length}` });
      const rep = libs.fast.report(plans, libs.fast.readResults(out, mode, { ...fs, join }), { mode: `${mode} (questmodel: the server only, no engine)` });
      writeFileSync(join(out, `model-${mode}.md`), rep.text);
      const lines = [`MODEL ${mode}: ${JSON.stringify(rep.totals)}; leaks ${r.crew.leaks.length}; new logins that differ ${r.relogs.length}; ${r.crew.played} attempts in ${Math.round((Date.now() - t0) / 1000)} s`,
        ...r.crew.leaks.map((l: string) => `LEAK ${l}`), ...r.relogs.map((l) => `RELOG ${l}`), ...r.crew.failed.map((l: string) => `RUNNER ${l}`)];
      writeFileSync(join(out, `model-${mode}.txt`), lines.join('\n') + '\n');
      say(lines.join('\n'));
    }
    say(`peer ${JSON.stringify(w.peer.did)}\nnotes ${JSON.stringify([...w.notes].sort((a, b) => b[1] - a[1]), null, 1)}`);
  } finally { await w.close(); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then(() => process.exit(0), (e) => { process.stderr.write(`${String((e as Error).stack ?? e)}\n`); process.exit(1); });
