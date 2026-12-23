// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1470: SOMEBODY WITH NO QUEST KILLED THE ONE YOU WERE SENT FOR, A MINUTE BEFORE YOU CAME.
// Every victim a quest of the retail game asks for (story-kills.json: the writs, the bounties, the guilds' contracts,
// the duels, the main quest's sleepers and ash vampires) that stands somewhere in the content files is struck down by a
// stranger without a quest. Then somebody whose quest wants that death comes, 5 seconds, 1 minute and 5 minutes later by the game's clock
// (30 game minutes to the real one). They must find the victim alive within seconds, and their own kill must count.
//   OMW_MWDATA=<Data Files> [OMW_KILLS_OUT=<file>] ../ci/capped.sh 4 -- node --import tsx --test test/strangerkills1470.test.ts
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpDir } from './tmpdirs';
import { isChargenCell } from '../src/core/movement';
import { fresh, type Tools } from './hostile';
import { HostileWorld, Soul, fence, nap } from './hostileworld';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const skip = MW ? false : 'no retail ESMs under play/mwdata';
const HOME = 'balmora, caius cosades\' house', lc = (s: unknown): string => String(s ?? '').toLowerCase();
type J = Record<string, unknown>;
type Ref = { index: number; file: number; key: string; cell: string };
type Kill = { quest: string; index: number; from?: number; asks?: number; fails?: boolean };
type Victim = { id: string; r: Ref; own: boolean; respawns: boolean; kill: Kill; at: number };
const victims: Victim[] = [], first: string[] = []; // `first`: the death itself begins the quest, nobody can come with it
let world: HostileWorld;
const wire = (r: Ref) => ({ __refnum: { index: r.index, contentFile: r.file } });
const evs = (u: Soul, name: string): J[] => u.c.inbox.events.filter((e) => e.name === name).map((e) => e.value as J);
/** `ms` of this process's own running time: server, simulator and players share it, and while it stands still (the shared test memory is full: 4.5 s at a
 *  time were seen) nobody could have answered. By the wall clock an answer already on its way read as none: "the kill did not count". */
const until = async (f: () => boolean, ms = 20_000): Promise<boolean> => { let left = ms, t = Date.now(); while (!f()) { if (left <= 0) return false; await nap(10); const n = Date.now(); left -= Math.min(n - t, 100); t = n; } return true; };

before(async () => {
  if (!MW) return;
  const tables = tmpDir('kills-tables-');
  const done = spawnSync('bash', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW, tables], { encoding: 'utf8', maxBuffer: 64 << 20 });
  assert.equal(done.status, 0, done.stderr.slice(0, 500));
  const tool = async <T>(name: string): Promise<T> => await import(`../tools/${name}.mjs` as string) as T;
  const { loadDialogue, answer } = await tool<{ loadDialogue: (files: string[]) => Tools['db']; answer: Tools['answer'] }>('dialogue-filter');
  const files = (await tool<{ defaultContentList: (dir: string) => string[] }>('content-args')).defaultContentList(MW);
  const fights = (await tool<{ fightsOf: (files: string[]) => Map<string, number> }>('quest-foot')).fightsOf(files), flagged = new Set<string>();
  const { readRecords, zstr, sub } = await tool<{ readRecords: (f: string) => Iterable<{ type: string }>; zstr: (b: unknown) => string; sub: (r: unknown, k: string) => Buffer | undefined }>('esm-reader');
  for (const f of files) for (const r of readRecords(f)) {
    if (r.type !== 'NPC_' && r.type !== 'CREA') continue;
    const id = lc(zstr(sub(r, 'NAME'))), flags = sub(r, 'FLAG')?.readUInt32LE(0) ?? 0;
    if (flags & (r.type === 'NPC_' ? 4 : 2)) flagged.add(id); else flagged.delete(id);
  }
  const json = (f: string): unknown => JSON.parse(readFileSync(join(tables, f), 'utf8'));
  const forked = new Set(((json('content-table.json') as { respawnQuestActors?: string[] }).respawnQuestActors ?? []).map(lc));
  const { refsById } = (await tool<{ load: (files: string[]) => { refsById: Map<string, { refKey: string; cell: string }[]> } }>('scan-quests')).load(files);
  for (const [name, kills] of Object.entries(json('story-kills.json') as Record<string, Kill[]>)) {
    const id = lc(name), kill = kills.filter((k) => k.quest && !k.fails).sort((a, b) => b.index - a.index).find((k) => (Math.max(k.from ?? 0, k.asks ?? 0) || 1) < k.index);
    for (const p of refsById.get(id) ?? []) {
      if (isChargenCell(p.cell)) continue;
      const [, index, file] = p.refKey.split(':'), r = { index: Number(index), file: Number(file) + 1, key: `c:${index}:${Number(file) + 1}`, cell: p.cell };
      if (!kill) { first.push(id); break; }
      victims.push({ id, r, own: (fights.get(id) ?? 30) < 80 && (!flagged.has(id) || forked.has(id)), respawns: flagged.has(id), kill, at: Math.max(kill.from ?? 0, kill.asks ?? 0) || 1 });
    }
  }
  world = new HostileWorld({ db: loadDialogue(files), answer }, tables, { sharing: { scriptClasses: true } });
  await world.start();
});
after(async () => { await world?.stop(); });

let peerAt = '';
async function epochAt(cell: string): Promise<number> {
  const s = world.server, m = /^(-?\d+),(-?\d+)$/.exec(cell);
  if (s.world.holderOf(cell) !== world.peer.playerId) {
    if (peerAt === cell) { world.peer.sendCellChange(HOME, 0, 0, 0); await fence(world.peer); } // a step out and in again
    peerAt = cell;
    world.peer.sendCellChange(cell, m ? Number(m[1]) * 8192 + 4096 : 0, m ? Number(m[2]) * 8192 + 4096 : 0, 0);
    assert.ok(await until(() => s.world.holderOf(cell) === world.peer.playerId), `the peer holds ${cell}, not ${JSON.stringify([s.world.holderOf(cell), world.peer.playerId, s.roster.get(world.peer.playerId!)?.cellKey, s.roster.humansInWorld().filter((p) => p.cellKey === cell).map((p) => p.name)])}`);
    await fence(world.peer);
  }
  return ([...world.peer.inbox.events].reverse().find((e) => e.name === 'ActorAuthorityGrant' && (e.value as J)['cellKey'] === cell)!.value as J)['epoch'] as number;
}
const factOf = (u: Soul, r: Ref): string | undefined => (world.server.world.viewerFacts?.(u.charId, r.cell) as Record<string, { t: string }> | undefined)?.[r.key]?.t;
const lies = (r: Ref): boolean => (world.server.world as unknown as { cells: { getCached(c: string): { actorDeaths?: J } | undefined } }).cells.getCached(r.cell)?.actorDeaths?.[r.key] !== undefined;
/** The simulator was asked to stand it up: without that the server's books say alive and the body lies there. */
const stoodUp = (r: Ref): boolean => evs({ c: world.peer } as unknown as Soul, 'ActorRevive').some((e) => { const n = ((e['ref'] as J | undefined)?.['__refnum'] ?? e['__refnum']) as { index: number; contentFile: number } | undefined; return n?.index === r.index && n.contentFile === r.file; });
let deaths = 0;
/** `u` strikes them down as the engine has it. Did it count for `u`? */
async function strike(u: Soul, v: Victim): Promise<boolean> {
  const { r, id } = v, tally = (): number => evs(u, 'WorldKillCount').filter((e) => lc(e['refId']) === id).length;
  if (u.cell !== r.cell) u.go(r.cell);
  await fence(u.c);
  const epoch = await epochAt(r.cell), had = tally();
  let vphase: string | undefined;
  if (v.own) {
    world.peer.sendEvent('ActorForkRequest', { cellKey: r.cell, epoch, ref: wire(r), recordId: id, playerId: u.id, hp: { c: 50, b: 100 } });
    if (await until(() => factOf(u, r) === 'forked', factOf(u, r) === 'enabled' ? 300 : 3000)) vphase = world.server.phases.keyOf(u.charId, r.cell);
  }
  world.peer.sendEvent('ActorDeath', { ref: wire(r), cellKey: r.cell, epoch, deathNo: ++deaths, killedRecordId: id, killerPlayerId: u.id, hitters: [u.id],
    ...(vphase !== undefined ? { vphase } : {}), ...(v.respawns && !v.own ? { respawns: true } : {}) });
  return until(() => tally() > had, 3000);
}

for (const [when, hours, round] of [['5 seconds', 5 / 120, 0], ['1 minute', 0.5, 1], ['5 minutes', 2.5, 2]] as const) test(`finding 1470: killed by somebody without a quest, and ${when} later somebody comes whom a quest sends`, { skip }, async () => {
  const wrong: string[] = [], out: J[] = [], t = 'ABC'[round]!;
  world.server.api.world.advanceTime(80); // everybody is up again after the round before
  const butcher = new Soul(world, `Killer${t}`);
  await butcher.create(HOME);
  for (const v of victims) await strike(butcher, v);
  butcher.go(HOME); await fence(butcher.c);
  world.server.api.world.advanceTime(hours);
  world.peer.inbox.events = world.peer.inbox.events.filter((e) => e.name !== 'ActorRevive');
  // One for each victim, with the quest that asks for it, thirty at a time.
  for (let i = 0; i < victims.length; i += 30) {
    const came = await Promise.all(victims.slice(i, i + 30).map(async (v, k) => {
      const u = new Soul(world, `Sent${t}${String.fromCharCode(65 + Math.floor((i + k) / 26), 65 + (i + k) % 26)}`), b = fresh();
      b.journal.set(lc(v.kill.quest), v.at);
      await u.create(HOME); u.become(b, HOME); await fence(u.c);
      u.awake(); u.go(v.r.cell); await fence(u.c);
      const t0 = Date.now(), body = (): boolean => factOf(u, v.r) === 'dead' || (lies(v.r) && factOf(u, v.r) === undefined), dead = body();
      return { v, u, dead, up: !dead || await until(() => !body(), 20_000), ms: Date.now() - t0 };
    }));
    for (const { v, u, dead, up: risen, ms } of came) {
      let up = risen;
      if (dead && up) { await epochAt(v.r.cell); up = await until(() => stoodUp(v.r), 5_000); } // the simulator has the cell now
      const counted = up && await strike(u, v);
      out.push({ id: v.id, cell: v.r.cell, quest: v.kill.quest, own: v.own, respawns: v.respawns, dead, up, ms, counted });
      if (!up) wrong.push(`${v.id} (${v.kill.quest} ${v.at}, ${v.r.cell}) lies dead for them`);
      else if (!counted) wrong.push(`${v.id} (${v.kill.quest} ${v.at}, ${v.r.cell}): their own kill does not count (${factOf(u, v.r) ?? 'no fact'})`);
      u.c.close();
    }
  }
  butcher.c.close();
  if (process.env.OMW_KILLS_OUT) writeFileSync(`${process.env.OMW_KILLS_OUT}.${round}.json`, JSON.stringify({ first, out }, null, 1));
  assert.equal(wrong.length, 0, `${wrong.length} of ${out.length}: ${wrong.slice(0, 30).join('\n')}`);
});
