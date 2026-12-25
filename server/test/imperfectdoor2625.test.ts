// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2625: STRUCK BEFORE HE WOKE, AND THE DOOR BEHIND HIM NEVER OPENED. The Imperfect has Fight 0 until his script has
// counted eight seconds beside a player; whoever strikes first has him in a private fight. His death is then that character's alone.
// The door asks GetDeadCount "Imperfect"; as a world script it asked the sim peer, whose count is the world's, and the world had lost
// nobody. It runs on the character's own page now (tools/script-class-overrides.json), which holds the character's own count.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import { MW, ROOT } from './esmfacts';
import { TestClient, tmpDataDir } from './helpers';

const DOOR = 'sothaimperfectdoor', DOME = 'sotha sil, dome of the imperfect', HIM = 'c:21662:2', PASS = 'peer-pass';
const FILES = ['builtin.omwscripts', 'Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((name, idx) => ({ name, size: 1, idx }));
const skip = MW && existsSync(join(MW, 'Tribunal.esm')) && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files';
type Row = { run: string; why?: string[]; attachedTo?: string[]; textHash?: string; analysis?: { onActivate?: boolean; deadCounts?: string[] } };
type Scan = { scriptClasses: Record<string, Row> };
const tool = async () => await import(join(ROOT, 'server', 'tools', 'scan-quests.mjs')) as { scan(f: string[]): Scan; writeTables(d: string, t: unknown): void };
let read: Promise<Scan> | undefined;
const retail = () => read ??= (async () => {
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  return (await tool()).scan(defaultContentList(MW!));
})();
/** The tables as the scanner writes them, or with the door on the sim peer as it was. */
async function tables(asBefore: boolean): Promise<string> {
  const s = structuredClone(await retail()), dir = tmpDataDir();
  if (asBefore) Object.assign(s.scriptClasses[DOOR]!, { run: 'world', why: ['world-only', 'on-activate'] });
  (await tool()).writeTables(dir, s);
  return dir;
}

test('finding 2625: the override puts the Imperfect\'s door on the character\'s page', () => {
  const o = JSON.parse(readFileSync(new URL('../tools/script-class-overrides.json', import.meta.url), 'utf8')) as { overrides: Record<string, { run: string; textHash?: string }> };
  assert.equal(o.overrides[DOOR]?.run, 'client');
});

test('finding 2625: retail: the text it was written for, one door, and no other script on a placed thing the peer runs lets anybody through for a death', { skip }, async () => {
  const s = (await retail()).scriptClasses, row = s[DOOR]!;
  assert.deepEqual([row.run, row.why?.includes('override'), row.attachedTo], ['client', true, ['door_sotha_imp_door']]);
  const o = JSON.parse(readFileSync(new URL('../tools/script-class-overrides.json', import.meta.url), 'utf8')) as { overrides: Record<string, { textHash?: string }> };
  assert.equal(row.textHash, o.overrides[DOOR]?.textHash);
  assert.deepEqual([row.analysis?.onActivate, row.analysis?.deadCounts], [true, ['imperfect']], 'what finding 694 reads: a stranger\'s kill still leaves him standing for the next one');
  const others = Object.entries(s).filter(([, r]) => r.run !== 'client' && r.attachedTo?.length && r.analysis?.onActivate && r.analysis.deadCounts?.length).map(([id]) => id);
  assert.deepEqual(others, []);
  const dir = await tables(false);
  assert.equal((await ContentTable.load(tmpDataDir(), dir)).storyActors.has('imperfect'), false, 'awake he is fought in the shared world');
});

class World {
  epoch = 0;
  constructor(readonly server: Awaited<ReturnType<typeof startServer>>, readonly peer: TestClient, readonly t: test.TestContext) {}
  static async open(t: test.TestContext, tab: string, dataDir: string, again = false): Promise<World> {
    const saved = process.env.OMW_PHASE_TABLES;
    process.env.OMW_PHASE_TABLES = tab;
    const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PASS }, limits: { harness: true, maxConnsPerIp: 16 }, time: { scale: 0 }, sharing: { scriptClasses: true } } });
    if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
    const p = await TestClient.connect(server.port);
    const w = new World(server, p, t);
    t.after(() => w.close());
    p.system = true;
    p.hello(FILES);
    await p.waitJson('SessionHelloOk');
    p.sendJson({ t: again ? 'SessionLoginRequest' : 'SessionRegister', account: 'simpeer-world', password: PASS, serverPassword: PASS });
    await p.waitJson('SessionWelcome');
    p.sendJson({ t: 'SessionReady' });
    p.sendCellChange(DOME, 4126, 4853, 12290);
    w.epoch = ((await p.waitEvent('ActorAuthorityGrant', (v) => (v as { cellKey: string }).cellKey === DOME)).value as { epoch: number }).epoch;
    return w;
  }
  open = true;
  async close() { if (!this.open) return; this.open = false; this.peer.close(); await this.server.flush(); await this.server.close(); }
  async enter(name: string, again = false): Promise<TestClient> {
    const c = await TestClient.connect(this.server.port);
    this.t.after(() => c.close());
    if (again) await c.joinExisting(name, 'hunter22', FILES); else await c.joinAsNew(name, 'hunter22', FILES);
    c.sendEvent('ChargenComplete', {});
    c.sendCellChange(DOME, 3900, 3300, 12290);
    await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === DOME);
    return c;
  }
  id(name: string) { return this.server.roster.inWorld().find((p) => p.name === name)!.id; }
  live() { return this.server.world.variants.inCell(DOME).find((v) => v.refKey === HIM && v.state === 'live'); }
  him = { __refnum: { index: 21662, contentFile: 2 } };
  /** A blow at him while he is still peaceful: the peer asks for a private fight (forkrule.lua). */
  async strike(name: string): Promise<string> {
    this.peer.sendEvent('ActorForkRequest', { cellKey: DOME, epoch: this.epoch, ref: this.him, recordId: 'imperfect', playerId: this.id(name), hp: { c: 1950, b: 2000 } });
    await until(() => this.live() !== undefined, 'the private fight');
    return this.live()!.phase;
  }
  dies(name: string, deathNo: number, vphase?: string) {
    this.peer.sendEvent('ActorDeath', { cellKey: DOME, epoch: this.epoch, ref: this.him, deathNo, killedRecordId: 'imperfect', killerPlayerId: this.id(name), ...(vphase ? { vphase } : { hitters: [this.id(name)] }) });
  }
}
async function until(ok: () => boolean, what: string) {
  for (let i = 0; i < 100; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 50)); }
  assert.fail(`never: ${what}`);
}
type Ev = Record<string, unknown>;
const events = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Ev);
const count = (c: TestClient) => events(c, 'WorldKillCount').filter((e) => e['refId'] === 'imperfect').at(-1)?.['count'] ?? 0;
/** Where a page is told that the door's script runs. */
const door = (c: TestClient) => ['client', 'world', 'worldOnActivate'].filter((k) => events(c, 'ScriptClasses').some((e) => Array.isArray(e[k]) && (e[k] as string[]).includes(DOOR)));
/** What the door's GetDeadCount answers for this player: the page's count, or the sim peer's. */
const opens = (w: World, c: TestClient) => (door(c).includes('client') ? count(c) : count(w.peer)) !== 0;

test('finding 2625 wired: he falls in a private fight: the door is open for the killer and shut for a stranger, whose own kill opens it', { skip, timeout: 240_000 }, async (t) => {
  const w = await World.open(t, await tables(false), tmpDataDir());
  const a = await w.enter('Avis'), b = await w.enter('Brannoc');
  assert.deepEqual([door(a), opens(w, a)], [['client'], false], 'he lives: shut');
  w.dies('Avis', 1, await w.strike('Avis'));
  await until(() => count(a) === 1, 'the killer\'s own count');
  assert.equal(count(w.peer), 0, 'the world has lost nobody');
  assert.deepEqual([opens(w, a), opens(w, b)], [true, false]);
  w.dies('Brannoc', 2); // awake, in the shared world
  await until(() => count(b) === 1, 'the stranger\'s own count');
  assert.deepEqual([opens(w, b), count(a)], [true, 1]);
});

test('finding 2625 wired: whoever was stuck at the door on the build before gets through at the first login', { skip, timeout: 240_000 }, async (t) => {
  const dir = tmpDataDir();
  let w = await World.open(t, await tables(true), dir);
  let a = await w.enter('Avis');
  w.dies('Avis', 1, await w.strike('Avis'));
  await until(() => count(a) === 1, 'the killer\'s own count');
  assert.deepEqual([door(a), opens(w, a)], [['world', 'worldOnActivate'], false], 'the fault');
  a.close();
  await w.close();
  w = await World.open(t, await tables(false), dir, true);
  a = await w.enter('Avis', true);
  await until(() => count(a) === 1, 'the count is told at the login');
  assert.deepEqual([door(a), opens(w, a)], [['client'], true]);
});
