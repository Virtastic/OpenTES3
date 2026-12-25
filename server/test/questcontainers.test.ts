// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063, checked and no defect: A DESK A QUEST WATCHES, AND THREE STRANGERS. Galbedir's desk asks itself for the fake soul gem
// (MG_Sabotage) and tells Ajira; six more containers of the retail game are asked the same way by their own script or by one far
// away. One desk stands in the world for all; what lies in it is each character's own (OT3-82). So nobody's gem counts for
// somebody else, nobody takes it out again, and the line that removes it removes theirs. Played on the wire, with the retail
// tables. The page's half is what these scripts read: the contents the server sends to that page.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer, type RunningServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { tmpDir } from './tmpdirs';
import { RETAIL_MANIFEST } from './hostileworld';

const MW = [process.env.OMW_MWDATA, fileURLToPath(new URL('../../play/mwdata', import.meta.url))].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const skip = MW ? false : 'no retail ESMs under play/mwdata';
const PASS = 'peer-secret-1';
type Item = { id: string; n: number };
type Body = Record<string, unknown>;
/** `holds`: what the record has in it. `puts`: what a quest has the player lay in it. `takes`: what a quest has them take. `line`: a script removes it. */
const CLASS: { what: string; id: string; cell: string; at: [number, number, number]; ref: { index: number; contentFile: number }; holds: Item[]; puts?: string; takes?: string; line?: string }[] = [
  { what: 'Galbedir\'s desk (MG_Sabotage)', id: 'de_p_desk_01_galbedir', cell: 'balmora, guild of mages', at: [-532, 56, 58], ref: { index: 390613, contentFile: 1 }, holds: [{ id: 'misc_soulgem_lesser', n: 1 }], puts: 'misc_fakesoulgem', line: 'dialogue' },
  { what: 'the deeds in the Hlaalu records (HH_ReplaceDocs)', id: 'chest_small_02_hhrd', cell: 'vivec, hlaalu records', at: [-604, 43, -303], ref: { index: 391423, contentFile: 1 }, holds: [{ id: 'bk_landdeed_hhrd', n: 1 }], puts: 'bk_landdeedfake_hhrd', takes: 'bk_landdeed_hhrd' },
  { what: 'Sirilonwe\'s chest (Chimarvamidium)', id: 'de_p_chest_02_sirilonwe', cell: 'vivec, guild of mages', at: [514, 238, -495], ref: { index: 215120, contentFile: 1 }, holds: [{ id: 'bookskill_heavy armor3', n: 1 }, { id: 'bookskill_alteration1', n: 1 }], puts: 'bookskill_heavy armor3', takes: 'bookskill_heavy armor3' },
  { what: 'Salyn Sarethi\'s chest (TG_SS_Enamor)', id: 'de_p_chest_02salynsaret', cell: 'ghostgate, tower of dusk lower level', at: [-1406, -48, -109], ref: { index: 275002, contentFile: 1 }, holds: [], puts: 'glass_dagger_enamor' },
  { what: 'Jeanne\'s chest (EB_Bone)', id: 'com_chest_02_jeanne_u', cell: 'vivec, jeanne: trader', at: [779, 150, -234], ref: { index: 338697, contentFile: 1 }, holds: [], puts: 'misc_dwarfbone_unique' },
  { what: 'Uryn Maren\'s chest (CO_6a)', id: 'com_chest_02_maryn', cell: 'raven rock, uryn maren\'s house', at: [372, 54, 22], ref: { index: 29440, contentFile: 3 }, holds: [], puts: 'ingred_raw_ebony_01' },
  { what: 'the totem\'s chest (BM_Ceremony1)', id: 'chest_clawfang_unique', cell: 'solstheim, tombs of skaalara', at: [-16, -7272, -111], ref: { index: 13953, contentFile: 3 }, holds: [{ id: 'misc_bm_clawfang_unique', n: 1 }], takes: 'misc_bm_clawfang_unique', line: 'hunter2script' },
];

let tables = '';
before(() => {
  if (!MW) return;
  tables = tmpDir('chest-tables-');
  const done = spawnSync('bash', [fileURLToPath(new URL('../tools/build-tables.sh', import.meta.url)), MW, tables], { encoding: 'utf8', maxBuffer: 64 << 20 });
  assert.equal(done.status, 0, done.stderr.slice(0, 500));
});
const open: (() => Promise<unknown>)[] = [];
after(async () => { for (const f of open.reverse()) await f(); });

async function boot(dataDir: string, scriptClasses: boolean): Promise<RunningServer> {
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tables;
  try {
    const s = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 32, loginPerMinPerIp: 600 }, time: { scale: 0 }, sharing: { scriptClasses } } as never });
    open.push(() => s.close());
    return s;
  } finally { if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev; }
}
/** The simulator, in the cell and with the retail files. */
async function simulator(s: RunningServer, name: string, x: typeof CLASS[number]): Promise<TestClient> {
  const c = await TestClient.connect(s.port);
  open.push(async () => c.close());
  c.system = true;
  c.hello(RETAIL_MANIFEST);
  await c.waitJson('SessionHelloOk');
  c.sendJson({ t: 'SessionRegister', account: name, password: PASS, serverPassword: PASS });
  c.playerId = (await c.waitJson('SessionWelcome'))['playerId'] as number;
  c.sendJson({ t: 'SessionReady' });
  c.sendCellChange(x.cell, ...x.at);
  await c.waitEvent('ActorAuthorityGrant', (v) => (v as Body)['cellKey'] === x.cell);
  return c;
}
let ops = 0;
/** One visitor of `x`, as its page speaks: opens it, lays in, takes out, and the line of a dialogue or script that removes. */
class Visitor {
  c!: TestClient; charId = ''; id = 0;
  constructor(readonly s: RunningServer, readonly name: string, readonly x: typeof CLASS[number]) {}
  async come(existing = false): Promise<this> {
    this.c = await TestClient.connect(this.s.port);
    if (existing) await this.c.joinExisting(this.name, 'hunter22', RETAIL_MANIFEST); else await this.c.joinAsNew(this.name, 'hunter22', RETAIL_MANIFEST);
    await this.walkIn();
    const me = this.s.roster.inWorld().find((p) => p.name === this.name)!;
    this.charId = me.charId; this.id = me.id;
    return this;
  }
  state: Body = {};
  async walkIn(): Promise<void> {
    this.c.inbox.events.length = 0;
    this.c.sendCellChange(this.x.cell, ...this.x.at);
    this.state = (await this.c.waitEvent('WorldCellState', (v) => (v as Body)['cellKey'] === this.x.cell)).value as Body;
  }
  /** What the page has in it after coming in: undefined = the server says nothing of it, the page keeps its record's contents. */
  get onEntry(): Item[] | undefined {
    const all = this.state['containers'] as Record<string, { items: Item[] }>;
    const r = all[`c:${this.x.ref.index}:${this.x.ref.contentFile}`];
    return r?.items.map(({ id, n }) => ({ id, n }));
  }
  async look(): Promise<Item[]> {
    this.c.inbox.events.length = 0;
    this.c.sendEvent('ContainerOpen', { ref: { __refnum: this.x.ref }, cellKey: this.x.cell, contents: this.x.holds });
    return ((await this.c.waitEvent('ContainerState')).value as { items: Item[] }).items.map(({ id, n }) => ({ id, n }));
  }
  async op(op: 'put' | 'take', itemId: string, script = false): Promise<boolean> {
    const opId = ++ops;
    this.c.sendEvent('ContainerOpRequest', { ref: { __refnum: this.x.ref }, cellKey: this.x.cell, opId, op, itemId, n: 1, ...(script ? { script: true } : {}) });
    return ((await this.c.waitEvent('ContainerOpResult', (v) => (v as { opId: number }).opId === opId)).value as { ok: boolean }).ok;
  }
  async lineRemoves(item: string, script: string): Promise<void> {
    this.c.sendEvent('ScriptEffect', { ref: { __refnum: this.x.ref }, cellKey: this.x.cell, kind: 'removeitem', args: { item, count: 1 }, script });
    await this.op('take', item, true); // the engine's own report of the same move
    await new Promise((r) => setTimeout(r, 700));
  }
}
const count = (l: Item[] | undefined, id: string): number => l?.find((i) => i.id === id)?.n ?? 0;

// Where a line removes the thing: with script classes on and off (the live setting may be either).
for (const x of CLASS) for (const classes of x.line ? [true, false] : [true]) test(`three strangers at ${x.what}: each has their own${classes ? '' : ' (script classes off)'}`, { skip }, async () => {
  const dataDir = tmpDataDir();
  let s = await boot(dataDir, classes);
  const peer = await simulator(s, 'simpeer-world', x);
  peer.sendEvent('ContainerOpen', { ref: { __refnum: x.ref }, cellKey: x.cell, contents: x.holds });
  let [a, b, c] = [await new Visitor(s, 'Avis', x).come(), await new Visitor(s, 'Brannoc', x).come(), await new Visitor(s, 'Cyra', x).come()];
  const all = (): Visitor[] => [a, b, c];
  // Two of the seven are locked in the game's files: each picks the lock for themselves (OT3-272).
  for (const v of all()) v.c.sendEvent('ObjectLock', { ref: { __refnum: x.ref }, cellKey: x.cell, hand: true });
  for (const v of all()) assert.deepEqual(await v.look(), x.holds, `${v.name}: as the game has it`);

  if (x.takes) { // A takes the quest's thing: B and C still find it, once each
    assert.equal(await a.op('take', x.takes), true);
    assert.equal(await a.op('take', x.takes), false, 'once');
    assert.deepEqual([count(await a.look(), x.takes), count(await b.look(), x.takes), count(await c.look(), x.takes)], [0, 1, 1]);
  }
  if (x.puts) {
    const had = count(await b.look(), x.puts);
    const mine = count(await a.look(), x.puts);
    assert.equal(await a.op('put', x.puts), true);
    assert.deepEqual([count(await a.look(), x.puts), count(await b.look(), x.puts), count(await c.look(), x.puts)], [mine + 1, had, had], 'A\'s deed is A\'s');
    if (had === 0) assert.equal(await b.op('take', x.puts), false, 'B finds nothing to take out');
    await Promise.all([b.op('put', x.puts), c.op('put', x.puts)]); // two at once
    for (const v of all()) assert.equal(count(await v.look(), x.puts), v === a ? mine + 1 : had + 1, `${v.name}: one more, their own`);
    if (!x.takes) { assert.equal(await c.op('take', x.puts), true, 'C takes theirs back'); assert.deepEqual([count(await a.look(), x.puts), count(await b.look(), x.puts)], [mine + 1, had + 1]); }
  }
  const thing = x.puts ?? x.takes!;
  if (x.line) { // the line that removes it, for B: B's is gone, nobody else's
    const before = [count(await a.look(), thing), count(await c.look(), thing)];
    assert.equal(count(await b.look(), thing), 1);
    await b.lineRemoves(thing, x.line);
    assert.deepEqual([count(await b.look(), thing), count(await a.look(), thing), count(await c.look(), thing)], [0, ...before]);
    await b.lineRemoves(thing, x.line); // said twice: nothing to remove, and nobody else pays
    assert.deepEqual([count(await b.look(), thing), count(await a.look(), thing), count(await c.look(), thing)], [0, ...before]);
  }
  // What each page is told on its way in is what its script counts: out and in again, and after a restart of the server.
  const now = await Promise.all(all().map(async (v) => count(await v.look(), thing)));
  for (const v of all()) { v.c.sendCellChange('elsewhere', 0, 0, 0); await v.walkIn(); }
  assert.deepEqual(all().map((v) => count(v.onEntry, thing)), now, 'on the way in');
  for (const v of all()) v.c.close();
  peer.close();
  await s.flush(); await s.close();
  s = await boot(dataDir, classes);
  await simulator(s, 'simpeer-again', x);
  [a, b, c] = [await new Visitor(s, 'Avis', x).come(true), await new Visitor(s, 'Brannoc', x).come(true), await new Visitor(s, 'Cyra', x).come(true)];
  assert.deepEqual(all().map((v) => count(v.onEntry, thing)), now, 'after a restart');
  for (const v of all()) v.c.close();
});
