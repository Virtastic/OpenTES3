// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 findings 1990 on: NOTHING OF ONE CHARACTER'S STORY REACHES A STRANGER, for the two kinds the model of all plans never
// makes: things a quest puts into a chest, on a body or into the world, and people it moves. Every line of the retail tables
// that does one of these (phase-ref-effects.json) is sent to the real server the way the page of A sends it, and once more the way
// the simulator reports it, without a name. Watched: B, who stands beside it; B2, who stands where the person goes; L, who comes in
// afterwards; F, A's friend in the party. For B, B2 and L nothing may change: no message about it, the same cell on entry,
// the same record, the same talk, and the thing is not to be had. A finds the person in the new place and only there.
// What no engine is here for: where a body walks, what a script decides, what a pack on a screen looks like.
//   OMW_MWDATA=<Data Files> [OMW_TABLES=<a built set>] [OMW_LEAKS_OUT=<file>] ../ci/capped.sh 4 -- npx tsx --test test/leaks1990.test.ts
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';
import type { Tools } from './hostile';
import { canonical, type Fact } from '../src/phase/facts';
import { isChargenCell } from '../src/core/movement';
import { buildEffectTables } from '../src/phase/effectcheck';
import type { JsLike } from '../src/proto/lser';
import { HostileWorld, Soul, fence, nap } from './hostileworld';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const skip = MW ? false : 'no retail ESMs under play/mwdata';
const lc = (s: unknown): string => String(s ?? '').toLowerCase();
type J = Record<string, unknown>;
type Items = { id: string; n: number }[];
/** One line of the content that changes a placed ref. `key` as the wire has it, `to` = the cell a move goes to. */
type Effect = { op: string; id: string; cell: string; index: number; file: number; key: string; script: string; stages: string[];
  item?: string; n?: number; to?: string; pos?: [number, number, number]; rotZ?: number; level?: number };
type Row = { op: string; cmd: string; args: string[]; source: string; site: string; target?: string | null };

const effects: Effect[] = [], unlisted: Effect[] = [], chargen: Effect[] = [], notPlaced = new Map<string, Set<string>>();
/** What a quest puts into the player's own pack or takes out of it, by stage. */
const rewards = new Map<string, { id: string; n: number }[]>();
const keeps = new Set<string>();
/** `script|object` a script hides while its quest has not begun, and those the simulator leaves alone. */
const hides = new Set<string>();
let gated: ReadonlySet<string> | undefined;
const holds = new Map<string, Items>(), pickable = new Set<string>();
let world: HostileWorld, A: Soul, B: Soul, B2: Soul, L: Soul, F: Soul;
const wire = (e: { index: number; file: number }) => ({ __refnum: { index: e.index, contentFile: e.file } });
const until = async (f: () => boolean, ms = 10_000): Promise<boolean> => { const end = Date.now() + ms; while (!f()) { if (Date.now() > end) return false; await nap(3); } return true; };
const evs = (c: Soul['c'], name: string): J[] => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as J);
const exterior = (cell: string): RegExpExecArray | null => /^(-?\d+),(-?\d+)$/.exec(cell);

const SOLDIERS = new Set(['bm_imperial guard', 'raccan', 'vilbia herennia']);

before(async () => {
  if (!MW) return;
  const tables = process.env.OMW_TABLES || tmpDir('leak-tables-');
  if (!process.env.OMW_TABLES) {
    const done = spawnSync('bash', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW, tables], { encoding: 'utf8', maxBuffer: 64 << 20 });
    assert.equal(done.status, 0, done.stderr.slice(0, 500));
  }
  const tool = async <T>(name: string): Promise<T> => await import(`../tools/${name}.mjs` as string) as T;
  const { loadDialogue, answer } = await tool<{ loadDialogue: (files: string[]) => Tools['db']; answer: Tools['answer'] }>('dialogue-filter');
  const files = (await tool<{ defaultContentList: (dir: string) => string[] }>('content-args')).defaultContentList(MW);
  const { readRecords, zstr, sub } = await tool<{ readRecords: (f: string) => Iterable<{ type: string; subs: [string, Buffer][] }>; zstr: (b: unknown) => string; sub: (r: unknown, k: string) => Buffer | undefined }>('esm-reader');
  for (const f of files) for (const r of readRecords(f)) if (['MISC', 'BOOK', 'WEAP', 'ARMO', 'CLOT', 'INGR', 'ALCH', 'APPA', 'LOCK', 'PROB', 'REPA'].includes(r.type)) pickable.add(lc(zstr(sub(r, 'NAME'))));
  else if (['NPC_', 'CREA', 'CONT'].includes(r.type)) {
    const one = new Map<string, number>();
    for (const [k, b] of r.subs) if (k === 'NPCO') { const id = lc(zstr(b.subarray(4, 36))); one.set(id, (one.get(id) ?? 0) + Math.abs(b.readInt32LE(0))); }
    holds.set(lc(zstr(sub(r, 'NAME'))), [...one].map(([id, n]) => ({ id, n })));
  }
  const json = <T>(f: string): T => JSON.parse(readFileSync(join(tables, f), 'utf8')) as T;
  for (const i of json<{ questItems: string[] }>('content-table.json').questItems) keeps.add(lc(i));
  const at = new Map<string, { cell: string; index: number; file: number }[]>();
  for (const [cell, m] of Object.entries(json<Record<string, Record<string, { id: string; home?: string }>>>('phase-refs.json'))) for (const [k, r] of Object.entries(m)) {
    if (r.home !== undefined) continue; // where it is sent, not where it stands
    const [, index, file] = k.split(':');
    at.set(r.id, [...at.get(r.id) ?? [], { cell, index: Number(index), file: Number(file) + 1 }]);
  }
  const table = json<{ stages: Record<string, Row[]>; unattributed: Row[] }>('phase-ref-effects.json');
  const seen = new Map<string, Effect>();
  const add = (stage: string | undefined, r: Row): void => {
    if (r.target === 'player') {
      if (stage && (r.op === 'additem' || r.op === 'removeitem')) {
        const n = Number(r.args[1] ?? 1);
        rewards.set(stage, [...rewards.get(stage) ?? [], { id: lc(r.args[0]), n: (r.op === 'additem' ? 1 : -1) * (Number.isFinite(n) && n > 0 ? n : 1) }]);
      }
      return;
    }
    const id = lc(r.target), op = r.op;
    if (!['move', 'aitravel', 'additem', 'removeitem', 'enable', 'disable', 'kill', 'lock', 'unlock', 'delete'].includes(op)) return;
    if (!r.target || !at.has(id)) { const w = notPlaced.get(op) ?? new Set(); w.add(id || r.site); notPlaced.set(op, w); return; }
    for (const p of at.get(id)!) {
      const e: Effect = { op, id, ...p, key: `c:${p.index}:${p.file}`, script: r.source.replace(/^script:/, ''), stages: stage ? [stage] : [] };
      if (/^info:/.test(r.source)) e.script = `@dialogue:${r.source.split(':').pop()}`;
      const num = (s: string | undefined, d = 0): number => { const n = Number(s); return Number.isFinite(n) ? n : d; };
      if (op === 'additem' || op === 'removeitem') { e.item = lc(r.args[0]); e.n = Math.max(1, num(r.args[1], 1)); }
      if (op === 'lock') e.level = num(r.args[0], 50) || 50;
      if (op === 'move' || op === 'aitravel') {
        if (r.cmd !== 'position' && r.cmd !== 'positioncell' && op === 'move') continue; // a rock's one axis (setpos, moveworld)
        e.pos = [num(r.args[0]), num(r.args[1]), num(r.args[2])]; e.rotZ = num(r.args[3]) * Math.PI / 180;
        e.to = r.cmd === 'positioncell' ? lc(r.args[4]) : exterior(p.cell) ? `${Math.floor(e.pos[0] / 8192)},${Math.floor(e.pos[1] / 8192)}` : p.cell;
        if (r.cmd === 'positioncell' && !json_cells.has(e.to)) e.to = `${Math.floor(e.pos[0] / 8192)},${Math.floor(e.pos[1] / 8192)}`; // a name of the outdoors
      }
      const k = [op, e.key, e.item, e.n, e.to, e.pos?.join(), e.level].join('|'), old = seen.get(k);
      if (old) { if (stage && !old.stages.includes(stage)) old.stages.push(stage); } else { seen.set(k, e); effects.push(e); }
    }
  };
  const json_cells = new Set(Object.keys(json<J>('ref-positions.json')).map(lc));
  for (const r of table.unattributed as (Row & { when?: { cmp: string }[] })[]) if (r.op === 'disable' && r.when?.length && r.when.every((w) => w.cmp === 'lt' || w.cmp === 'le')) hides.add(`${r.source.replace(/^script:/, '')}|${lc(r.target)}`);
  gated = buildEffectTables(table as never, json('phase-quests.json') as never).refToggles;
  for (const [stage, rows] of Object.entries(table.stages)) for (const r of rows) add(stage, r);
  for (const r of table.unattributed) add(undefined, r);
  // Dialogue lines without a named speaker (`beds` for a publican, `booze` for a soldier of Fort Frostmoth) put a thing on whoever says them.
  const db = (await tool<{ load: (files: string[]) => { refsById: Map<string, { refKey: string; cell: string }[]>; npcClass: Map<string, string> } }>('scan-quests')).load(files);
  for (const [id, cls] of db.npcClass) {
    const what: [string, number] | undefined = lc(cls) === 'publican' ? ['gold_001', 10] : SOLDIERS.has(id) ? ['potion_local_liquor_01', 1] : undefined, r = db.refsById.get(id)?.[0];
    if (!what || !r || at.has(id)) continue;
    const [, index, file] = r.refKey.split(':'), f = Number(file) + 1;
    unlisted.push({ op: 'additem', id, cell: r.cell, index: Number(index), file: f, key: `c:${index}:${f}`, script: '@dialogue:2', stages: [], item: what[0], n: what[1] });
  }
  for (let i = effects.length; i-- > 0;) if (isChargenCell(effects[i]!.cell) || isChargenCell(effects[i]!.to)) chargen.push(...effects.splice(i, 1)); // each alone there, no simulator
  effects.sort((x, y) => (x.cell < y.cell ? -1 : x.cell > y.cell ? 1 : 0));
  world = new HostileWorld({ db: loadDialogue(files), answer }, tables, { sharing: { scriptClasses: true },
    limits: { harness: true, maxConnsPerIp: 10_000, loginPerMinPerIp: 1_000_000, trustedProxies: ['127.0.0.1'], msgsPerSec: 5000, bytesPerSec: 1_000_000 } });
  await world.start();
  [A, B, B2, L, F] = ['Leaka', 'Leakb', 'Leakc', 'Leakd', 'Leakf'].map((n) => new Soul(world, n)) as [Soul, Soul, Soul, Soul, Soul];
  for (const u of [A, B, B2, L, F]) await u.create(HALL);
});
after(async () => { for (const u of [A, B, B2, L, F]) u?.c.close(); await world?.stop(); });

const HALL = 'balmora, guild of fighters', AWAY = 'pelagiad, halfway tavern';
const cells = (): { getCached(c: string): J | undefined } => (world.server.world as unknown as { cells: { getCached(c: string): J | undefined } }).cells;
const factOf = (u: Soul, e: Effect): Fact | undefined => world.server.world.viewerFacts?.(u.charId, e.cell)?.[e.key];
const ownFact = (u: Soul, e: Effect): Fact | undefined => (world.server.playerStore.getCached(u.charId) as unknown as { facts?: Record<string, Record<string, Fact>> }).facts?.[e.cell]?.[e.key];

/** `u` walks into `cell`: what the server says of it. */
async function enter(u: Soul, cell: string): Promise<J> {
  if (u.cell === cell) { u.go(cell === AWAY ? HALL : AWAY); await fence(u.c); }
  u.c.inbox.events.length = 0;
  u.go(cell);
  assert.ok(await until(() => evs(u.c, 'WorldCellState').some((s) => s['cellKey'] === cell)), `${u.name} was told nothing of ${cell}`);
  u.awake();
  return evs(u.c, 'WorldCellState').filter((s) => s['cellKey'] === cell).at(-1)!;
}
const has = (s: J, list: string, key: string): boolean => (Array.isArray(s[list]) ? (s[list] as string[]) : []).includes(key);
const foreign = (s: J, key: string): boolean => (s['foreign'] as J | undefined)?.[key] !== undefined;
/** Where this view has the person of `e`: 'home', 'new', both, or nowhere. */
const placeIn = (home: J, dest: J, e: Effect): string => [...(has(home, 'disabled', e.key) || has(home, 'deaths', e.key) ? [] : ['home']), ...(foreign(dest, e.key) ? ['new'] : [])].join('+') || 'nowhere';
/** A record without what changes by itself. */
const RESTLESS = new Set(['lastDoor', 'pose', 'position', 'cell', 'cellKey', 'lastSeen', 'lastSeenAt', 'playMs', 'playedMs', 'updatedAt', 'x', 'y', 'z', 'rotZ', 'anchor', 'lastCell', 'safe', 'positions', 'settlement']);
const record = (u: Soul): Record<string, string> => Object.fromEntries(Object.entries(world.server.playerStore.getCached(u.charId) as unknown as J).filter(([k]) => !RESTLESS.has(k)).map(([k, v]) => [k, canonical(v)]));
const changed = (a: Record<string, string>, b: Record<string, string>): string[] => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);
/** What of `u`'s mail speaks of this ref, or of anybody arriving, or of a thing given. */
const mail = (u: Soul, e: Effect): string[] => u.c.inbox.events.filter((m) => {
  if (m.name === 'AdminGive') return true;
  if (/^(Ghost|PlayerGhost|DialogueLockResult)/.test(m.name)) return false; // the see-through copy of whom A deals with (OT3-274), and the answer to their own talk
  const s = JSON.stringify(m.value, (_, v: unknown) => (v instanceof Map ? Object.fromEntries(v) : v)) ?? '';
  return s.includes(e.key) || new RegExp(`"index":${e.index}\\b`).test(s);
}).map((m) => m.name);
const epochs = new Map<string, number>();
/** Empties the simulator's mail; what it was told to hold is remembered. */
const peerMail = (): void => { for (const g of evs(world.peer, 'ActorAuthorityGrant')) epochs.set(g['cellKey'] as string, g['epoch'] as number); world.peer.inbox.events.length = 0; };
const holdCell = async (cell: string): Promise<number> => {
  const c = world.peer, m = exterior(cell);
  if (world.server.world.holderOf(cell) !== c.playerId) {
    c.sendCellChange(cell, m ? Number(m[1]) * 8192 + 4096 : 0, m ? Number(m[2]) * 8192 + 4096 : 0, 0);
    assert.ok(await until(() => world.server.world.holderOf(cell) === c.playerId), `the simulator holds ${cell}`);
    await fence(c);
  }
  peerMail();
  return epochs.get(cell)!;
};

const KIND: Record<string, string> = { move: 'move', additem: 'additem', removeitem: 'removeitem', kill: 'kill', lock: 'lock', unlock: 'unlock', delete: 'setdelete', aitravel: 'ai' };
function say(by: Soul['c'], e: Effect): void {
  if (e.op === 'enable' || e.op === 'disable') { by.sendEvent('ObjectEnabled', { ref: wire(e), cellKey: e.cell, enabled: e.op === 'enable', script: e.script }); return; }
  const args: Record<string, JsLike> = e.op === 'move' ? { x: e.pos![0], y: e.pos![1], z: e.pos![2], rotZ: e.rotZ ?? 0, ...(e.to !== e.cell ? { destCellKey: e.to! } : {}) }
    : e.item !== undefined ? { item: e.item, count: e.n! } : e.op === 'lock' ? { level: e.level! } : e.op === 'delete' ? { deleted: true }
    : e.op === 'aitravel' ? { package: 'travel', x: e.pos![0], y: e.pos![1], z: e.pos![2] } : {};
  by.sendEvent('ScriptEffect', { ref: wire(e), cellKey: e.cell, kind: KIND[e.op]!, args, script: e.script });
}
/** Everything the effect left behind, for whoever has it: the next line begins where a new character does. */
function undo(e: Effect): void {
  for (const u of [A, B, B2, L, F]) world.server.phaseFacts.clear(u.charId, e.cell, e.key);
  for (const c of new Set([e.cell, e.to ?? e.cell])) {
    const doc = cells().getCached(c) as { containers?: J; forkCorpses?: J; actorDeaths?: J } | undefined;
    if (doc?.containers) delete doc.containers[e.key];
    if (doc?.forkCorpses) delete doc.forkCorpses[e.key];
    if (doc) (world.server.world as unknown as { cells: { markDirty(c: string): void } }).cells.markDirty(c); // else the view prepared before is sent on
  }
}
/** What somebody did there of their own: whom they spoke to is on their record (finding 2530), and what they were refused is the server's
 *  to count until their next pack (finding 2168). Nothing else of the two may change. */
const did = new Map<Soul, { spoke?: string; refused: Set<string> }>();
const deeds = (u: Soul) => { const d = did.get(u) ?? { refused: new Set<string>() }; did.set(u, d); return d; };
function theirOwn(u: Soul, k: string, was: Record<string, string>): boolean {
  const doc = world.server.playerStore.getCached(u.charId) as unknown as { lastTalk?: { ref: string }; invSrv?: string[] }, d = deeds(u);
  if (k === 'lastTalk') return d.spoke !== undefined && doc.lastTalk?.ref === d.spoke;
  if (k !== 'invSrv') return false;
  const before = was[k] === undefined ? [] : JSON.parse(was[k]!) as string[], now = doc.invSrv ?? [];
  return before.every((id) => now.includes(id)) && now.every((id) => before.includes(id) || d.refused.has(id));
}
let op = 0;
const askedAt = new Map<Soul, number>();
const talk = async (u: Soul, e: Effect, cell: string): Promise<boolean> => {
  await nap(Math.max(0, (askedAt.get(u) ?? 0) + 520 - Date.now())); // two talks a second at most (quests.ts EVENT_RATES)
  askedAt.set(u, Date.now());
  deeds(u).spoke = e.key;
  const had = evs(u.c, 'DialogueLockResult').length;
  u.c.sendEvent('DialogueLock', { ref: wire(e), cellKey: cell, want: true });
  await until(() => evs(u.c, 'DialogueLockResult').length > had, 3000);
  const ok = evs(u.c, 'DialogueLockResult')[had]?.['granted'];
  return ok === true;
};
const hush = (u: Soul, e: Effect, cell: string): void => u.c.sendEvent('DialogueLock', { ref: wire(e), cellKey: cell, want: false });
/** Opens it; the simulator says what the files put there. What is shown to `u`. */
async function look(u: Soul, e: Effect, cell: string): Promise<Items | undefined> {
  peerMail();
  const had = evs(u.c, 'ContainerState').length;
  u.c.sendEvent('ContainerOpen', { ref: wire(e), cellKey: cell });
  let said = 0;
  await until(() => {
    const asks = evs(world.peer, 'ContainerSeedAsk');
    for (; said < asks.length; said++) world.peer.sendEvent('ContainerOpen', { ref: wire(e), cellKey: cell, contents: holds.get(e.id) ?? [], ...(asks[said]!['vphase'] !== undefined ? { vphase: asks[said]!['vphase'] as string } : {}) });
    return evs(u.c, 'ContainerState').length > had;
  }, 1500);
  return evs(u.c, 'ContainerState')[had]?.['items'] as Items | undefined;
}
async function take(u: Soul, e: Effect, cell: string, id: string, n: number): Promise<J | undefined> {
  const opId = ++op;
  u.c.sendEvent('ContainerOpRequest', { ref: wire(e), cellKey: cell, opId, op: 'take', itemId: id, n });
  await until(() => evs(u.c, 'ContainerOpResult').some((r) => r['opId'] === opId), 3000);
  const said = evs(u.c, 'ContainerOpResult').find((r) => r['opId'] === opId);
  if (said?.['ok'] === false) deeds(u).refused.add(lc(id));
  return said;
}
const countIn = (i: Items | undefined, id: string): number => (i ?? []).filter((x) => lc(x.id) === id).reduce((n, x) => n + x.n, 0);
const name = (e: Effect): string => `${e.op} ${e.id} (${e.cell}${e.to && e.to !== e.cell ? ` -> ${e.to}` : ''})${e.item ? ` ${e.item} ${e.n}` : ''} [${e.stages[0] ?? e.script}]`;

const step = (e: Effect) => ({ ref: { index: e.index, contentFile: e.file }, pose: { x: e.pos![0], y: e.pos![1], z: e.pos![2], yaw: 0, pitch: 0, flags: 0, animVel: 0, counter: 0 } });
/** What the simulator is told of a cell it holds, and the number it gives each group that sees the same people. */
async function peerView(cell: string): Promise<{ epoch: number; rows: { ref: string; phase: string }[]; phaseRefs: Record<string, string[]>; sets: Record<string, number> }> {
  const epoch = await holdCell(cell), p = world.peer;
  p.sendEvent('ResyncRequest', { cellKey: cell });
  await until(() => evs(p, 'WorldCellState').some((s) => s['cellKey'] === cell));
  await fence(p);
  const s = evs(p, 'WorldCellState').filter((x) => x['cellKey'] === cell).at(-1)!, sets = evs(p, 'ActorPhaseSets').filter((x) => x['cellKey'] === cell).at(-1);
  return { epoch, rows: (s['variants'] ?? []) as never, phaseRefs: (s['phaseRefs'] ?? {}) as never, sets: (sets?.['sets'] ?? {}) as never };
}
const stepsSeen = (u: Soul, e: Effect): number => u.c.inbox.actorBatches.reduce((n, b) => n + b.batch.entries.filter((x) => x.ref.index === e.index && x.ref.contentFile === e.file).length, 0);

type Told = { leaks: string[]; odd: string[]; taken: number; silent: number };
/** The three strangers' world before and after `act`. */
async function watch(e: Effect, act: () => Promise<void> | void, out: Told, between?: () => Promise<void>): Promise<void> {
  const to = e.to ?? e.cell;
  if (B.cell !== e.cell) await enter(B, e.cell);
  if (B2.cell !== to) await enter(B2, to);
  const was = [canonical(await enter(L, e.cell)), to === e.cell ? '' : canonical(await enter(L, to))];
  const who = [B, B2, L], had = who.map(record);
  did.clear();
  await enter(L, HALL);
  for (const u of who) { await fence(u.c); u.c.inbox.events.length = 0; }
  await act();
  // Who comes in at that very moment...
  const now = canonical(await enter(L, e.cell));
  if (now !== was[0]) out.leaks.push(`${name(e)}: who comes in finds it changed: ${first(was[0]!, now)}`);
  if (to !== e.cell) { const there = canonical(await enter(L, to)); if (there !== was[1]) out.leaks.push(`${name(e)}: changed where they went: ${first(was[1]!, there)}`); }
  await between?.();
  await Promise.all(who.map((u) => fence(u.c)));
  for (const u of [B, B2]) { const m = mail(u, e); if (m.length) out.leaks.push(`${name(e)}: ${u === B ? 'who stood there' : 'who stood in the new place'} was told ${[...new Set(m)].join(', ')}`); }
  for (const [i, u] of who.entries()) { const c = changed(had[i]!, record(u)).filter((k) => !theirOwn(u, k, had[i]!)); if (c.length) out.leaks.push(`${name(e)}: the record of ${u.name} changed: ${c.join(', ')}`); }
}
const first = (a: string, b: string): string => { let i = 0; while (i < a.length && a[i] === b[i]) i++; return `...${a.slice(Math.max(0, i - 40), i + 60)}  /  ...${b.slice(Math.max(0, i - 40), i + 60)}`; };
const report = (n: string, out: Told, all: Effect[], extra = ''): void => {
  const quests = new Set(all.flatMap((e) => e.stages.map((s) => s.split(':')[0])));
  console.log(`# ${n}: ${all.length} lines, ${quests.size} quests, leaks ${out.leaks.length}, odd ${out.odd.length}, taken ${out.taken}, no change for A ${out.silent}${extra}`);
  if (process.env.OMW_LEAKS_OUT) writeFileSync(`${process.env.OMW_LEAKS_OUT}.${n.replace(/\W+/g, '-')}.txt`, [...out.leaks.map((l) => `LEAK ${l}`), ...out.odd.map((l) => `ODD ${l}`)].join('\n'));
};
const few = (l: string[]): string => `${l.length}:\n${l.slice(0, 25).join('\n')}`;
const fresh = (): Told => ({ leaks: [], odd: [], taken: 0, silent: 0 });
const pick = (ops: string[]): Effect[] => effects.filter((e) => ops.includes(e.op) && (!process.env.OMW_LEAKS_ONLY || e.id.includes(process.env.OMW_LEAKS_ONLY)));

test('finding 1990: a planted leak of each kind is seen', { skip }, async () => {
  const mover = pick(['move']).find((e) => e.to !== e.cell)!, gift = pick(['additem'])[0]!;
  await holdCell(mover.cell);
  await enter(A, mover.cell);
  const moved: Fact = { t: 'moved', cell: mover.to!, pos: mover.pos!, rot: [0, 0, 0] };
  const seen = async (e: Effect, act: () => void): Promise<string> => { const out = fresh(); await watch(e, act, out); undo(e); return out.leaks.join('\n'); };
  const both = await seen(mover, () => { for (const u of [A, L]) world.server.phaseFacts.set(u.charId, mover.cell, mover.key, moved); });
  assert.match(both, /who comes in finds it changed/, 'a move written for a stranger as well');
  assert.match(both, /changed where they went/);
  assert.match(both, /the record of Leakd changed: facts/);
  assert.match(await seen(mover, () => { B.me.peer.sendEvent('ObjectMove', { ref: wire(mover) as never, cellKey: mover.cell, x: 1, y: 2, z: 3, rotZ: 0, byId: 0 }); }), /who stood there was told ObjectMove/, 'a move told to a stranger');
  await holdCell(gift.cell);
  await enter(A, gift.cell);
  await enter(B, gift.cell);
  const mine = await look(B, gift, gift.cell);
  assert.match(await seen(gift, () => { const row = (cells().getCached(gift.cell) as { containers: Record<string, { items: Items; stateSeq: number }> }).containers[gift.key]!; row.items.push({ id: gift.item!, n: 1 }); row.stateSeq++; (world.server.world as unknown as { cells: { markDirty(c: string): void } }).cells.markDirty(gift.cell); }),
    /who comes in finds it changed/, `a gift in the row everybody shares (${mine?.length})`);
  assert.match(await seen(gift, () => { world.server.playerStore.update(B2.charId, (d) => { (d as unknown as { inventory: Items }).inventory.push({ id: gift.item!, n: 1 }); }); }), /the record of Leakc changed: inventory/, 'a gift in a stranger\'s record');
});

test('finding 1990: whoever a quest moves stands in the new place for its owner and in the old one for everybody else', { skip }, async () => {
  const out = fresh(), all = pick(['move']);
  let talks = 0, steps = 0, waited = 0;
  for (const e of all) {
    await holdCell(e.cell);
    // Who is hidden until a quest shows them (Startup): placed first, then shown, as the scripts do it.
    const hiddenAtHome = has(await enter(A, e.cell), 'disabled', e.key);
    if (hiddenAtHome) waited++;
    await watch(e, () => { say(A.c, e); if (hiddenAtHome) say(A.c, { ...e, op: 'enable' }); }, out, async () => {
      if (factOf(A, e) === undefined) { out.silent++; out.odd.push(`${name(e)}: A has nothing of it`); return; }
      if (e.to === e.cell) return;
      const at = placeIn(await enter(A, e.cell), await enter(A, e.to!), e);
      if (at !== 'new') out.odd.push(`${name(e)}: A finds them ${at}`);
      // Both talk, each where they have them, at the same time; and neither where they are not.
      const [mine, theirs] = await Promise.all([talk(A, e, e.to!), hiddenAtHome ? true : talk(B, e, e.cell)]);
      talks++;
      if (!mine) out.odd.push(`${name(e)}: A cannot talk to them in the new place ${JSON.stringify(evs(A.c, 'DialogueLockResult').at(-1))}`);
      if (!theirs) out.leaks.push(`${name(e)}: B cannot talk to them at home any more ${JSON.stringify(evs(B.c, 'DialogueLockResult').at(-1))}`);
      for (const [u, c] of [[A, e.to!], [B, e.cell]] as const) hush(u, e, c);
      await Promise.all([A, B, B2].map((u) => fence(u.c)));
      // The body: the copy in the new place walks and speaks for A alone...
      for (const u of [A, B, B2]) u.c.inbox.actorBatches.length = 0;
      const there = await peerView(e.to!), row = there.rows.find((r) => r.ref === e.key), id = row && Object.entries(there.sets).find(([k]) => k === row.phase)?.[1];
      if (!row || id === undefined) out.odd.push(`${name(e)}: the simulator is given no body for A (${JSON.stringify(there.rows)} ${JSON.stringify(there.sets)})`);
      else {
        world.peer.sendActorMoveBatch(there.epoch + id * 16777216, [step(e)]);
        world.peer.sendEvent('ActorSay', { ref: wire(e), cellKey: e.to!, epoch: there.epoch, vphase: row.phase, file: 'vo\\d\\m\\hlo_dm001.mp3', text: 'x', voice: true });
        if (await until(() => stepsSeen(A, e) > 0, 2000)) steps++; else out.odd.push(`${name(e)}: A does not see the copy walk`);
        await Promise.all([fence(world.peer), fence(B2.c)]);
        if (stepsSeen(B2, e) > 0) out.leaks.push(`${name(e)}: a stranger sees the copy walk`);
      }
      if (hiddenAtHome) return;
      // ... and the one at home for B, and not for A, who goes and looks.
      await enter(A, e.cell);
      const here = await peerView(e.cell), tag = here.phaseRefs[e.key], set = tag && Object.entries(here.sets).find(([k]) => k === tag.join('+') || k.split('+').sort().join() === [...tag].sort().join())?.[1];
      for (const u of [A, B]) u.c.inbox.actorBatches.length = 0;
      if (set === undefined) out.odd.push(`${name(e)}: at home the simulator is not told whose they are (${JSON.stringify(tag ?? null)} ${JSON.stringify(here.sets)})`);
      else {
        world.peer.sendActorMoveBatch(here.epoch + set * 16777216, [step(e)]);
        if (!await until(() => stepsSeen(B, e) > 0, 2000)) out.odd.push(`${name(e)}: B does not see them walk at home`);
        await fence(A.c);
        if (stepsSeen(A, e) > 0) out.odd.push(`${name(e)}: A sees them walk at home as well`);
      }
      await Promise.all([A, B, B2].map((u) => fence(u.c)));
      for (const u of [B, B2]) u.c.inbox.events = u.c.inbox.events.filter((m) => m.name !== 'DialogueLockResult');
    });
    undo(e);
  }
  report('moved', out, all, `, talks ${talks}, seen to walk ${steps}, hidden at first ${waited}`);
  assert.equal(out.leaks.length, 0, few(out.leaks));
  assert.equal(out.odd.length, 0, few(out.odd));
});

test('finding 1990: what a quest lays into a chest or on somebody is there for its owner, once, and for nobody else', { skip }, async () => {
  const out = fresh(), all = pick(['additem', 'removeitem']);
  for (const e of all) {
    await holdCell(e.cell);
    await enter(A, e.cell);
    const base = countIn(holds.get(e.id), e.item!);
    await watch(e, () => say(A.c, e), out, async () => {
      if (factOf(A, e) === undefined) { out.silent++; out.odd.push(`${name(e)}: A has nothing of it`); return; }
      const theirs = await look(B, e, e.cell);
      if (theirs !== undefined && countIn(theirs, e.item!) !== base) out.leaks.push(`${name(e)}: B is shown ${countIn(theirs, e.item!)}, the files have ${base}`);
      const mine = await look(A, e, e.cell);
      const want = Math.max(0, base + (e.op === 'additem' ? e.n! : -e.n!));
      if (mine !== undefined && countIn(mine, e.item!) !== want) out.odd.push(`${name(e)}: A is shown ${countIn(mine, e.item!)}, not ${want}`);
      if ((mine === undefined) !== (theirs === undefined)) out.odd.push(`${name(e)}: no answer to who opens it (A ${mine !== undefined}, B ${theirs !== undefined})`);
      if (e.op === 'additem') {
        const no = await take(B, e, e.cell, e.item!, base + 1);
        if (no?.['ok'] === true) out.leaks.push(`${name(e)}: B took one more than the files put there`);
        const yes = await take(A, e, e.cell, e.item!, want);
        if (yes?.['reason'] === 'locked') out.silent++; else if (yes?.['ok'] !== true) out.odd.push(`${name(e)}: A cannot take it: ${JSON.stringify(yes ?? null)}`); else out.taken++;
        await take(A, e, e.cell, e.item!, e.n!); // the echo of the line before may still be open (as above)
        const more = await take(A, e, e.cell, e.item!, 1);
        if (more?.['ok'] === true && !keeps.has(e.item!)) out.odd.push(`${name(e)}: A took it twice (the files put ${base})`); // a quest item somebody alive or a merchant has stays for everybody (OT3-386)
      } else if (want < base) {
        await take(A, e, e.cell, e.item!, e.n!); // the engine's own word of what the script did: answered yes, credited to nobody (inventory.ts echo)
        const gone = await take(A, e, e.cell, e.item!, want + 1);
        if (gone?.['ok'] === true) out.odd.push(`${name(e)}: A took what the quest had taken away`);
      }
      for (const u of [B, B2]) u.c.inbox.events = u.c.inbox.events.filter((m) => !/^Container/.test(m.name));
    });
    undo(e);
  }
  report('things', out, all);
  assert.equal(out.leaks.length, 0, few(out.leaks));
  assert.equal(out.odd.length, 0, few(out.odd));
});

test('finding 1990: whoever and whatever a quest shows, hides, kills, locks or opens: its owner\'s alone', { skip }, async () => {
  const out = fresh(), all = pick(['enable', 'disable', 'kill', 'lock', 'unlock', 'delete', 'aitravel']);
  for (const e of all) {
    await holdCell(e.cell);
    await enter(A, e.cell);
    await watch(e, () => say(A.c, e), out, async () => { await fence(A.c); if (factOf(A, e) === undefined) out.silent++; });
    undo(e);
  }
  report('shown', out, all);
  assert.equal(out.leaks.length, 0, few(out.leaks));
});

test('finding 1990: a thing lying in the world that a quest brings or takes away: a stranger can pick it up exactly when they could before', { skip }, async () => {
  const out = fresh(), all = pick(['enable', 'disable']).filter((e) => pickable.has(e.id));
  const grab = async (u: Soul, e: Effect): Promise<string> => {
    const opId = ++op;
    u.c.sendEvent('ObjectTakeRequest', { ref: wire(e), cellKey: e.cell, itemId: e.id, n: 1, opId });
    await until(() => evs(u.c, 'ObjectTakeResult').some((r) => r['opId'] === opId), 5000);
    const r = evs(u.c, 'ObjectTakeResult').find((x) => x['opId'] === opId);
    return r?.['ok'] === true ? 'ok' : String(r?.['reason'] ?? 'no answer');
  };
  let brought = 0;
  for (const e of all) {
    await holdCell(e.cell);
    for (const u of [A, B, B2]) if (u.cell !== e.cell) await enter(u, e.cell);
    const stranger = await grab(B2, e); // before
    say(A.c, e);
    await fence(A.c);
    const theirs = await grab(B, e), mine = await grab(A, e);
    if (theirs !== stranger) out.leaks.push(`${name(e)}: a stranger got ${stranger} before and ${theirs} after`);
    if ((mine === 'ok') !== (e.op === 'enable')) out.odd.push(`${name(e)}: A: ${mine}`);
    if (mine === 'ok') { out.taken++; if (theirs !== 'ok') brought++; }
    const doc = cells().getCached(e.cell) as { taken?: J } | undefined;
    if (doc?.taken) delete doc.taken[e.key];
    undo(e);
  }
  report('lying', out, all, `, brought for A alone ${brought}`);
  assert.equal(out.leaks.length, 0, few(out.leaks));
  assert.equal(out.odd.length, 0, few(out.odd));
});

test('finding 1990: the same lines from the simulator, which does not say whose they are', { skip }, async () => {
  const out = fresh(), all = pick(['move', 'additem', 'removeitem', 'enable', 'disable', 'kill', 'lock', 'unlock', 'delete']);
  let start = 0, held = 0;
  for (const e of all) {
    // What a new game hides is hidden for everybody, and the simulator says so (OT3-543, OT3-794); a script's word on another object
    // it does not even carry out (OT3-665).
    if (e.op === 'disable' && (e.script === 'bmstartupscript' || hides.has(`${e.script}|${e.id}`))) { start++; continue; }
    if ((e.op === 'enable' || e.op === 'disable') && gated?.has(`${e.script}|${e.id}`)) { held++; continue; }
    await holdCell(e.cell);
    await enter(A, e.cell);
    await watch(e, () => { say(world.peer, e); return fence(world.peer); }, out, async () => { if (ownFact(A, e) === undefined) out.silent++; });
    undo(e);
  }
  report('unnamed', out, all, `, hidden in a new game ${start}, held back by the simulator ${held}`);
  assert.equal(out.leaks.length, 0, few(out.leaks));
});

test('finding 1990: with a friend in the party: the friend has the person in one place, and strangers notice nothing', { skip }, async () => {
  A.c.sendEvent('PartyInvite', { name: F.name });
  assert.ok(await until(() => evs(F.c, 'PartyInviteReceived').length > 0), 'the invitation');
  F.c.sendEvent('PartyAccept', { acct: evs(F.c, 'PartyInviteReceived')[0]!['fromAcct'] as string });
  await until(() => evs(F.c, 'PartyState').length > 0, 3000); await nap(200);
  for (const [who, tell] of [[A, 'the leader'], [F, 'the friend']] as const) {
    const out = fresh(), all = pick(['move', 'additem', 'removeitem']);
    let shared = 0;
    for (const e of all) {
      await holdCell(e.cell);
      await enter(A, e.cell); await enter(F, e.cell);
      if (e.op === 'move' && e.stages[0]) { // a friend shares it who stands at the same step
        const [questId, index] = e.stages[0].split(':') as [string, string];
        for (const u of [A, F]) { u.c.sendEvent('JournalEntry', { questId, index: Number(index) }); u.awake(); await fence(u.c); }
      }
      await watch(e, () => say(who.c, e), out, async () => {
        const other = who === A ? F : A;
        if (ownFact(who, e) === undefined) { out.silent++; return; }
        if (ownFact(other, e) !== undefined) shared++;
        if (e.op !== 'move' || e.to === e.cell) return;
        if (placeIn(await enter(L, e.cell), await enter(L, e.to!), e) === 'nowhere') return; // hidden from the start: another line shows them
        for (const u of [A, F]) { const at = placeIn(await enter(u, e.cell), await enter(u, e.to!), e); if (at !== 'new' && at !== 'home') out.odd.push(`${name(e)}: ${u === A ? 'the leader' : 'the friend'} finds them ${at} after ${tell}'s line`); }
      });
      undo(e);
    }
    report(`party ${tell}`, out, all, `, the other has it too ${shared}`);
    assert.equal(out.leaks.length, 0, few(out.leaks));
    assert.equal(out.odd.length, 0, few(out.odd));
  }
});

/** `a` leads, `b` follows. */
async function party(a: Soul, b: Soul): Promise<void> {
  a.c.sendEvent('PartyInvite', { name: b.name });
  assert.ok(await until(() => evs(b.c, 'PartyInviteReceived').length > 0), 'the invitation');
  b.c.sendEvent('PartyAccept', { acct: evs(b.c, 'PartyInviteReceived')[0]!['fromAcct'] as string });
  await until(() => evs(b.c, 'PartyState').length > 0, 3000); await nap(200);
}
// By design a friend who stands at the same step of the same quest shares what it does to people and things (partyphase.ts), and whoever
// follows sees the leader's world while they are together. Everybody else in the party keeps their own story.
for (const leads of [true, false]) test(`finding 1990: a friend in the party who has not begun the quest: ${leads ? 'the leader' : 'the one who follows'} does it all, and nothing of it is the other's`, { skip }, async () => {
  const all = pick(['move', 'additem', 'removeitem', 'enable', 'disable', 'kill', 'lock', 'unlock', 'delete']), out = fresh();
  const doer = new Soul(world, leads ? 'Leakg' : 'Leaki'), friend = new Soul(world, leads ? 'Leakh' : 'Leakj');
  for (const u of [doer, friend]) await u.create(HALL);
  const places = [...new Set(all.flatMap((e) => [e.cell, e.to ?? e.cell]))].sort();
  const views = async (): Promise<Map<string, string>> => { const m = new Map<string, string>(); for (const c of places) { m.set(c, canonical(asFiles(c, await enter(friend, c)))); } return m; };
  // Whoever was shown another lock is told the one of the files again (finding 1185): that is no difference.
  const lockOf = (world.server.world as unknown as { contentLockLevel?(c: string, r: string): number | null | undefined }).contentLockLevel;
  let named = 0;
  const asFiles = (c: string, s: J): J => ({ ...s, locks: Object.fromEntries(Object.entries((s['locks'] ?? {}) as Record<string, J>).filter(([r, v]) => { const same = (Number(v['lockLevel']) || 0) === (lockOf?.(c, r) ?? 0); if (same) named++; return !same; })) });
  try {
    const was = await views();
    await enter(friend, HALL); await enter(doer, HALL);
    await (leads ? party(doer, friend) : party(friend, doer));
    // Planted: a fact written for the friend as well is seen.
    const plant = all.find((e) => e.op === 'disable')!, before = record(friend);
    world.server.phaseFacts.set(friend.charId, plant.cell, plant.key, { t: 'disabled' });
    assert.deepEqual(changed(before, record(friend)), ['facts'], 'the planted leak');
    world.server.phaseFacts.clear(friend.charId, plant.cell, plant.key);
    assert.deepEqual(changed(before, record(friend)), []);
    let done = 0, together = 0, loot = 0;
    for (const e of all) {
      if (doer.cell !== e.cell) { await holdCell(e.cell); await enter(doer, e.cell); await enter(friend, e.cell); doer.awake(); }
      const had = record(friend);
      say(doer.c, e);
      await fence(doer.c); await fence(friend.c);
      if (ownFact(doer, e) !== undefined) { done++; if (friend.cell === doer.cell) together++; } else out.silent++;
      const c = changed(had, record(friend));
      // Who stands beside a death sees it in the leader's world and gets a share of the quest's thing on the body (findings 799, 1006).
      if (e.op === 'kill' && leads && c.length === 1 && c[0] === 'questLoot') { loot++; continue; }
      if (c.length) out.leaks.push(`${name(e)}: the record of the friend changed: ${c.join(', ')}`);
    }
    // Apart again, the friend's world is what it was.
    await enter(doer, HALL);
    friend.c.sendEvent('PartyLeave', {}); await fence(friend.c); await nap(300);
    const now = await views();
    for (const [c, v] of was) if (now.get(c) !== v) out.leaks.push(`after the party, ${c}: ${first(v, now.get(c)!)}`);
    report(`not begun, ${leads ? 'the leader' : 'the follower'}`, out, all, `, facts of the doer ${done}, beside the friend ${together}, cells ${places.length}, shares of a body ${loot}, locks told again ${named}`);
    assert.ok(together > all.length / 2, `they stood together: ${together}`);
    assert.equal(out.leaks.length, 0, few(out.leaks));
  } finally {
    for (const e of all) { undo(e); world.server.phaseFacts.clear(doer.charId, e.cell, e.key); } // for whoever comes next, a world nobody has been in
    for (const u of [doer, friend]) u.c.close();
  }
});

test('finding 1990: a thing handed to somebody no table lists (any soldier of the fort, any publican): their row, not a stranger\'s', { skip }, async () => {
  const out = fresh();
  assert.ok(unlisted.length >= 5, `found ${unlisted.length}`);
  for (const e of unlisted) {
    await holdCell(e.cell);
    await enter(A, e.cell);
    const base = countIn(holds.get(e.id), e.item!);
    await look(L.cell === e.cell ? L : (await enter(L, e.cell), L), e, e.cell); // seeded before: the row is there for all four
    await enter(L, HALL);
    await watch(e, async () => {
      await look(A, e, e.cell);
      for (const u of [B, B2]) u.c.inbox.events = u.c.inbox.events.filter((m) => !/^Container/.test(m.name));
      say(A.c, e);
      A.c.sendEvent('ContainerOpRequest', { ref: wire(e), cellKey: e.cell, opId: ++op, op: 'put', itemId: e.item!, n: e.n!, script: true });
      await fence(A.c);
      const r = evs(A.c, 'ContainerOpResult').find((x) => x['opId'] === op);
      if (r?.['ok'] !== true) out.odd.push(`${name(e)}: the engine's own report was answered ${JSON.stringify(r ?? null)}`);
    }, out, async () => {
      const theirs = await look(B, e, e.cell), mine = await look(A, e, e.cell);
      if (countIn(theirs, e.item!) !== base) out.leaks.push(`${name(e)}: B is shown ${countIn(theirs, e.item!)}, the files have ${base}`);
      if (countIn(mine, e.item!) !== base + e.n!) out.odd.push(`${name(e)}: A is shown ${countIn(mine, e.item!)}`);
      for (const u of [B, B2]) u.c.inbox.events = u.c.inbox.events.filter((m) => !/^Container/.test(m.name));
    });
    undo(e);
  }
  report('unlisted', out, unlisted);
  assert.equal(out.leaks.length, 0, few(out.leaks));
  assert.equal(out.odd.length, 0, few(out.odd));
});

test('finding 1990: what a quest gives into the pack or takes out of it: nobody else is given or loses anything', { skip }, async () => {
  const out = fresh(), who = [B, L], stages = [...rewards].sort(([a], [b]) => (a.split(':')[0]! < b.split(':')[0]! ? -1 : a.split(':')[0]! > b.split(':')[0]! ? 1 : Number(a.split(':')[1]) - Number(b.split(':')[1])));
  for (const u of [A, B]) await enter(u, HALL);
  await enter(L, AWAY);
  const had = who.map(record), invOf = (u: Soul): Items => (world.server.playerStore.getCached(u.charId) as unknown as { inventory?: Items }).inventory ?? [];
  const mine = new Map(invOf(A).map((i) => [i.id, i.n])), bag = (): Items => [...mine].filter(([, n]) => n > 0).map(([id, n]) => ({ id, n }));
  const declare = (): void => { A.c.sendEvent('PlayerInventory', { items: bag(), isrc: 1 } as never); };
  let gave = 0, gone = 0;
  for (const [stage, rows] of stages) {
    const [questId, index] = stage.split(':') as [string, string];
    for (const u of who) u.c.inbox.events.length = 0;
    for (const r of rows) if (r.n < 0) mine.set(r.id, (mine.get(r.id) ?? 0) - r.n); // what is handed in was there before
    declare();
    A.c.sendEvent('JournalEntry', { questId, index: Number(index) });
    for (const r of rows) { mine.set(r.id, Math.max(0, (mine.get(r.id) ?? 0) + r.n)); if (r.n > 0) A.c.sendEvent('PlayerItemAcquired', { id: r.id, n: r.n, script: true }); }
    declare();
    await fence(A.c);
    for (const r of rows) if (r.n < 0) gone++; else if (countIn(invOf(A), r.id) > 0) gave++;
    for (const u of who) {
      await fence(u.c);
      const told = u.c.inbox.events.filter((m) => /AdminGive|Journal|Inventory|ItemState/.test(m.name)).map((m) => m.name);
      if (told.length) out.leaks.push(`${stage}: ${u.name} was told ${[...new Set(told)].join(', ')}`);
    }
    for (const r of rows) if (r.id !== 'gold_001') mine.delete(r.id); // the pack stays small
  }
  for (const [i, u] of who.entries()) { const c = changed(had[i]!, record(u)); if (c.length) out.leaks.push(`the record of ${u.name}: ${c.join(', ')}`); }
  out.taken = gave;
  report('rewards', out, stages.map(([s]) => ({ stages: [s] }) as Effect), `, ${gone} handed in`);
  assert.ok(gave > 500, `A's pack got ${gave}`);
  assert.equal(out.leaks.length, 0, few(out.leaks));
});
test('finding 1990: all of it at once, an hour later, after a crash; and then B does the same and has their own', { skip }, async () => {
  const all = pick(['move', 'additem', 'removeitem', 'enable', 'disable', 'lock', 'unlock']), out = fresh();
  const places = [...new Set(all.flatMap((e) => [e.cell, e.to ?? e.cell]))].sort();
  A.c.sendEvent('PartyLeave', {}); F.c.sendEvent('PartyLeave', {});
  await fence(A.c);
  // Two who have no journal yet: whoever has every stage behind them is given, on their return, what a stage did and they missed.
  const one = new Soul(world, 'Leakm'), two = new Soul(world, 'Leakn');
  for (const u of [one, two]) await u.create(HALL);
  const views = async (u: Soul): Promise<Map<string, string>> => { const m = new Map<string, string>(); for (const c of places) m.set(c, canonical(await enter(u, c))); return m; };
  const compare = (when: string, a: Map<string, string>, b: Map<string, string>): void => { for (const [c, v] of a) if (b.get(c) !== v) out.leaks.push(`${when}: ${c}: ${first(v, b.get(c)!)}`); };
  const was = await views(L), had = record(L), hadB = record(two);
  const doAll = async (u: Soul): Promise<number> => { let n = 0; for (const e of all) { if (u.cell !== e.cell) await enter(u, e.cell); say(u.c, e); await fence(u.c); if (ownFact(u, e)) n++; } return n; };
  const nA = await doAll(one);
  compare('at once', was, await views(L));
  (world.server.api as unknown as { world: { advanceTime(h: number): void } }).world.advanceTime(1);
  compare('an hour later', was, await views(L));
  for (const [u, h] of [[L, had], [two, hadB]] as const) { const c = changed(h, record(u)); if (c.length) out.leaks.push(`the record of ${u.name}: ${c.join(', ')}`); }
  const factsOf = (u: Soul): string => canonical((world.server.playerStore.getCached(u.charId) as unknown as J)['facts']);
  const mineA = factsOf(one);
  await world.server.flush();
  await world.restart(true);
  for (const u of [one, two, L]) await u.back(false);
  compare('after a crash', was, await views(L));
  assert.equal(factsOf(one), mineA, 'what A had is what A has');
  const nB = await doAll(two);
  if (nB !== nA) out.odd.push(`B has ${nB} of their own, A ${nA}`);
  if (factsOf(one) !== mineA) out.leaks.push('A\'s facts changed when B did the same');
  compare('after B did it too', was, await views(L));
  report('at once', out, all, `, facts of A ${nA}, of B ${nB}, cells ${places.length}`);
  assert.equal(out.leaks.length, 0, few(out.leaks));
  assert.equal(out.odd.length, 0, few(out.odd));
});
