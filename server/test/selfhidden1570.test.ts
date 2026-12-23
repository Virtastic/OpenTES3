// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1570: WHO HIDES THE WEREWOLVES OF SKAAL VILLAGE WHEN SCRIPT CLASSES ARE ON? An object whose own script hides it until its
// quest begins was hidden on the sim peer by the peer's copy of that script, and the report became the world's row (OT3-794). With
// the class table on the peer runs no client-class script: the row is the server's own now, read from the same script condition.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { peerOnlyScriptClasses } from '../src/core/content-table';
import { MW, ROOT } from './esmfacts';
import { MANIFEST, TestClient, tmpDataDir } from './helpers';
import { frame, newWorld, parse } from './scriptplay';

const PEER_PASS = 'peer-pass', CELL = '-20,25', X = -161000, Y = 206000, FAR = '-19,25';
const settle = (ms = 200) => new Promise((r) => setTimeout(r, ms));
type Body = Record<string, unknown>;
const evs = (c: TestClient, name: string) => c.inbox.events.filter((e) => e.name === name).map((e) => e.value as Body);
const lt = (quest: string, value: number) => [{ quest, cmp: 'lt', value }];
const WOLF = 'c:1:1', OTHER = 'c:2:1', DILBORN = 'c:3:1', DOOR = 'c:4:1', SPRIG = 'c:5:1', GATE = 'c:6:1';

function tables(): string {
  const dir = tmpDataDir();
  const ops = ['disable', 'enable'];
  writeFileSync(join(dir, 'content-table.json'), JSON.stringify({}));
  writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify({
    [CELL]: { 'c:1:0': { id: 'wolf1', ops, stages: ['siege:10'] }, 'c:2:0': { id: 'wolf2', ops, stages: ['siege:10'] }, 'c:3:0': { id: 'dilborn', ops, stages: [] }, 'c:4:0': { id: 'door', ops } },
    [FAR]: { 'c:5:0': { id: 'wolf1', ops, stages: ['siege:10'] }, 'c:6:0': { id: 'door', ops } },
  }));
  const hide = (script: string, target: string, value: number, more: Body = {}) => ({ op: 'disable', implicit: true, target, source: `script:${script}`, site: `script:${script}:4`, when: lt('siege', value), ...more });
  const show = (target: string) => ({ op: 'enable', implicit: true, target, source: 'script:wolfscript', site: 'script:wolfscript:9', when: [{ quest: 'siege', cmp: 'ge', value: 10 }] });
  writeFileSync(join(dir, 'phase-ref-effects.json'), JSON.stringify({ stages: { 'siege:10': [show('wolf1'), show('wolf2')] },
    unattributed: [hide('wolfscript', 'wolf1', 10), hide('wolfscript', 'wolf2', 10), hide('dilbornscript', 'dilborn', 1, { later: true })] }));
  writeFileSync(join(dir, 'phase-quests.json'), JSON.stringify({ siege: { stages: [10, 20] } }));
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify({
    main: { run: 'client' }, startup: { run: 'world' }, bmstartupscript: { run: 'client' }, gatescript: { run: 'world' },
    wolfscript: { run: 'client', attachedTo: ['wolf1', 'wolf2'] }, dilbornscript: { run: 'client', attachedTo: ['dilborn'] },
  }));
  return dir;
}
async function start(t: test.TestContext, tab: string, dir: string, scriptClasses: boolean, files = MANIFEST) {
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = tab;
  const server = await startServer({ requireGameData: false, dataDir: dir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true, maxConnsPerIp: 16 }, time: { scale: 0 }, sharing: { scriptClasses } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  let open = true;
  const stop = async () => { if (open) { open = false; await server.flush(); await server.close(); } };
  t.after(stop);
  const peer = async (again = false) => {
    const p = await TestClient.connect(server.port);
    t.after(() => p.close());
    p.system = true;
    p.hello(files);
    await p.waitJson('SessionHelloOk');
    p.sendJson({ t: again ? 'SessionLoginRequest' : 'SessionRegister', account: 'simpeer-world', password: PEER_PASS, serverPassword: PEER_PASS });
    await p.waitJson('SessionWelcome');
    p.sendJson({ t: 'SessionReady' });
    p.sendCellChange(CELL, X, Y, 0);
    await p.waitUntil(() => evs(p, 'WorldCellState').some((v) => v['cellKey'] === CELL), 'the cell');
    await settle();
    return p;
  };
  const human = async (name: string, again = false) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    if (again) await c.joinExisting(name, 'hunter22', files); else await c.joinAsNew(name, 'hunter22', files);
    c.sendCellChange(CELL, X, Y, 0);
    await c.waitUntil(() => evs(c, 'WorldCellState').some((v) => v['cellKey'] === CELL), 'the cell');
    await settle();
    return c;
  };
  return { server, stop, peer, human };
}
/** The cell as an engine was last told it. */
const seen = (c: TestClient, cell = CELL) => {
  const s = evs(c, 'WorldCellState').filter((b) => b['cellKey'] === cell).at(-1)!;
  const keys = (k: string) => (Array.isArray(s[k]) ? [...s[k] as string[]].sort() : []);
  return { off: keys('disabled'), on: keys('enabled'), phaseRefs: (s['phaseRefs'] ?? {}) as Record<string, string[]> };
};
const refOf = (key: string) => ({ __refnum: { index: Number(key.split(':')[1]), contentFile: 1 } });
const toggle = (c: TestClient, key: string, enabled: boolean, script: string) => c.sendEvent('ObjectEnabled', { ref: refOf(key), cellKey: CELL, enabled, script });

test('finding 1570: a fresh world with script classes on: the simulator and everybody meet them hidden; one whose hide waits for more stands', async (t) => {
  const w = await start(t, tables(), tmpDataDir(), true);
  assert.equal((await w.server.world.staffRefState(CELL, WOLF)).enabled, undefined, 'read before any engine has named its files: not keyed yet');
  const peer = await w.peer();
  assert.equal((await w.server.world.staffRefState(CELL, 'c:1:0')).enabled, undefined, 'and nothing filed under the scanner\'s keys');
  assert.deepEqual(seen(peer).off, [WOLF, OTHER], 'the simulator is told to hide the wolves, and not Dilborn');
  const a = await w.human('Ann');
  assert.deepEqual(seen(a).off, [WOLF, OTHER]);
  assert.deepEqual(seen(a, FAR).off, [SPRIG], 'the neighbour cells too');
  // Hidden for everybody by the staff's own command they stay: nothing leaked here.
  assert.deepEqual(await w.server.world.staffClearRef(CELL, WOLF, 'staff'), { wasDead: false, wasDisabled: false });
  assert.equal((await w.server.world.staffRefState(CELL, WOLF)).enabled, false);
});

test('finding 1570: a cell stored with the switch off, without the rows, has them when it is on; what somebody stored wins; and off again', async (t) => {
  const tab = tables(), dir = tmpDataDir();
  let w = await start(t, tab, dir, false);
  let peer = await w.peer();
  assert.deepEqual(seen(peer).off, [], 'off: the peer\'s own script reports it');
  toggle(peer, OTHER, false, 'wolfScript');
  await settle();
  w.server.world.setSharedEnabled(CELL, DOOR, false);
  w.server.world.setSharedEnabled(FAR, GATE, false); // a stored cell without the wolf's row
  w.server.world.setSharedEnabled(CELL, WOLF, true);
  await settle();
  await w.stop();
  w = await start(t, tab, dir, true);
  peer = await w.peer(true);
  assert.deepEqual([seen(peer).off, seen(peer).on], [[OTHER, DOOR], [WOLF]], 'a stored row is never written over');
  const a = await w.human('Ann');
  assert.deepEqual(seen(a, FAR).off, [SPRIG, GATE], 'the row nobody had filed is there, beside the stored one');
  w.server.world.setSharedEnabled(FAR, GATE, true); // the cell is stored again
  await settle();
  await w.stop();
  w = await start(t, tab, dir, false);
  peer = await w.peer(true);
  assert.deepEqual([seen(peer).off, seen(peer).on], [[OTHER, DOOR], [WOLF]], 'off again: as it was');
  assert.equal((await w.server.world.staffRefState(FAR, SPRIG)).enabled, false, 'a row stored meanwhile is the one the simulator would file');
  await w.stop();
});

test('finding 1570: one whose quest has begun has them, before and after the switch; the stranger beside them does not', async (t) => {
  const tab = tables(), dir = tmpDataDir();
  let w = await start(t, tab, dir, false);
  let peer = await w.peer();
  let a = await w.human('Ann'), b = await w.human('Bea');
  a.sendEvent('JournalEntry', { questId: 'siege', index: 10 });
  await settle();
  for (const k of [WOLF, OTHER]) toggle(a, k, true, 'wolfscript');
  await settle(400);
  const factOf = (name: string) => w.server.playerStore.getCached(w.server.roster.inWorld().find((p) => p.name === name)!.charId)?.facts?.[CELL] ?? {};
  assert.deepEqual([factOf('Ann')[WOLF]?.t, factOf('Bea')[WOLF]?.t], ['enabled', undefined]);
  await w.stop();
  for (const on of [true, false]) {
    w = await start(t, tab, dir, on);
    peer = await w.peer(true);
    a = await w.human('Ann', true); b = await w.human('Bea', true);
    await settle(2500); // the phases of the cell are counted on the peer's tick
    const at = `switch ${on ? 'on' : 'off again'}`;
    assert.ok(seen(a).on.includes(WOLF) && !seen(a).off.includes(WOLF), `${at}: the wolves stand for Ann`);
    if (on) {
      assert.ok(seen(b).off.includes(WOLF) && !seen(b).on.includes(WOLF), `${at}: and not for Bea`);
      peer.sendEvent('ResyncRequest', { cellKey: CELL }); // as the simulator does for each cell it has loaded (finding 1412)
      await settle();
      const tags = seen(peer).phaseRefs[WOLF];
      assert.ok(tags && tags.length === 1 && tags[0] !== 'base', `${at}: the simulator keeps them for Ann's world only: ${JSON.stringify(tags)}`);
    }
    if (on) { // and Bea reaches the stage while the switch is on
      b.sendEvent('JournalEntry', { questId: 'siege', index: 10 });
      for (const k of [WOLF, OTHER]) toggle(b, k, true, 'wolfscript');
      await settle(400);
      assert.equal(factOf('Bea')[WOLF]?.t, 'enabled');
    }
    await w.stop();
  }
});

test('finding 1570: the world\'s new game (BMStartUpScript) runs on the simulator with the switch on, and only there as the world\'s', async (t) => {
  const w = await start(t, tables(), tmpDataDir(), true);
  const peer = await w.peer(), a = await w.human('Ann');
  const lists = (c: TestClient, k: string) => evs(c, 'ScriptClasses').flatMap((b) => (Array.isArray(b[k]) ? b[k] as string[] : []));
  assert.ok(evs(peer, 'ScriptStart').some((b) => b['script'] === 'bmstartupscript'), 'it is told to run it');
  assert.ok(lists(peer, 'world').includes('bmstartupscript') && !lists(peer, 'client').includes('bmstartupscript'), 'and does');
  assert.ok(lists(peer, 'client').includes('wolfscript'), 'nothing else moves');
  assert.ok(lists(a, 'client').includes('bmstartupscript') && !lists(a, 'world').includes('bmstartupscript'), 'a page: as before');
  toggle(peer, DOOR, false, 'BMStartUpScript');
  await settle();
  assert.equal((await w.server.world.staffRefState(CELL, DOOR)).enabled, false, 'its hide is the world\'s');
});

/** The simulator hides these with the switch off, by a script that hides at every entry; each character's page does the same and
 *  files it as theirs, so the simulator's copy is in nobody's world with the switch on either. */
const HIDDEN_BY_EVERY_PAGE = new Set(['skeleton champ_sandas00', 'skeleton champ_sandas10', 'ring of azura', 'misc_dwrv_weather2', 'act_bm_steam_01', 'act_bm_steam_02',
  'act_bm_steam_03', 'act_bm_steam_04', 'act_bm_steam_05', 'act_bm_steam_06']);
const skip = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files';
type Scan = { scriptClasses: Record<string, { run: string; attachedTo?: string[] }>; refs: Record<string, Record<string, { id: string }>>; refEffects: object; quests: object };
type Masters = { s: Scan; db: { scripts: Map<string, string>; globals: Map<string, number> } };
const RETAIL = ['builtin.omwscripts', 'Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((name, idx) => ({ name, size: 1, idx }));
let read: Promise<Masters> | undefined;
const retail = (): Promise<Masters> => read ??= (async () => {
  const sq = await import(join(ROOT, 'server', 'tools', 'scan-quests.mjs')) as { scan(f: string[]): Scan; load(f: string[]): Masters['db'] };
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  const list = defaultContentList(MW!);
  return { s: sq.scan(list), db: sq.load(list) };
})();
async function retailTables(): Promise<string> {
  const { s } = await retail(), tab = tmpDataDir();
  mkdirSync(tab, { recursive: true });
  for (const [f, v] of [['content-table.json', {}], ['phase-refs.json', s.refs], ['phase-ref-effects.json', s.refEffects], ['phase-quests.json', s.quests], ['script-classes.json', s.scriptClasses]] as const) writeFileSync(join(tab, f), JSON.stringify(v));
  return tab;
}

test('finding 1570: retail, s723: the seven wolves of the siege are hidden before anybody has begun, and for a stranger after a friend has', { skip }, async (t) => {
  const w = await start(t, await retailTables(), tmpDataDir(), true, RETAIL); // the simulator names all four files, as in the game
  const wolves = Object.entries((await retail()).s.refs[CELL]!).filter(([, r]) => /^bm_werewolf_skaal1[a-g]3$/i.test(r.id)).map(([k]) => k.replace(/:2$/, ':3'));
  assert.equal(wolves.length, 7);
  const peer = await w.peer(), b = await w.human('Bea');
  const inCell = (keys: string[]) => wolves.filter((k) => keys.includes(k)).length;
  assert.deepEqual([inCell(seen(peer).off), inCell(seen(b).off)], [7, 7], 'nobody has begun: hidden on the simulator and for the stranger');
  const a = await TestClient.connect(w.server.port);
  t.after(() => a.close());
  await a.joinAsNew('Ann', 'hunter22', RETAIL);
  a.sendCellChange('40,40', 40 * 8192 + 4096, 40 * 8192 + 4096, 0);
  a.sendEvent('JournalEntry', { questId: 'bm_skaalattack', index: 10 }); // in the hall, before coming out
  await settle(2500);
  const told = async () => { peer.sendEvent('ResyncRequest', { cellKey: CELL }); b.sendEvent('ResyncRequest', { cellKey: CELL }); await settle(500); };
  await told();
  assert.equal(inCell(seen(b).off), 7, 'the friend is at stage 10 elsewhere: still hidden for the stranger');
  assert.ok(wolves.every((k) => !(seen(peer).phaseRefs[k] ?? []).includes('base')), 'and in no world the stranger is in');
  a.sendCellChange(CELL, X, Y, 0);
  await a.waitUntil(() => evs(a, 'WorldCellState').some((v) => v['cellKey'] === CELL), 'the village');
  await settle(2500);
  await told();
  assert.equal(inCell(seen(a).off), 0, 'the friend meets all seven');
  assert.equal(inCell(seen(b).off), 7, 'the stranger beside them none');
  const mine = evs(peer, 'AvatarPhase');
  const phaseOf = (name: string) => mine.filter((e) => e['id'] === w.server.roster.inWorld().find((p) => p.name === name)!.id).at(-1)?.['phase'];
  for (const k of wolves) assert.deepEqual(seen(peer).phaseRefs[k], [phaseOf('Ann')], `${k}: on the simulator in the friend's world alone`);
  assert.notEqual(phaseOf('Bea'), phaseOf('Ann'));
});

test('finding 1570: retail, record by record: what the simulator hides in a new game with the switch off is hidden with it on, and nothing more', { skip }, async (t) => {
  const { buildEffectTables } = await import('../src/phase/effectcheck');
  const { DEFAULT_PEER_CLIENT_SCRIPTS } = await import('../src/config');
  const { s, db } = await retail();
  const eff = buildEffectTables(s.refEffects as never, s.quests as never);
  const by = (run: string) => Object.entries(s.scriptClasses).filter(([, c]) => c.run === run).map(([id]) => id);
  // The peer's own table with the switch off, and each script it runs whose hide it does not skip, played in a new game.
  const off = peerOnlyScriptClasses({ world: by('world'), client: by('client'), both: by('both') }, DEFAULT_PEER_CLIENT_SCRIPTS, eff.selfToggles, eff.refToggles, eff.baseSelfDisablers)!;
  const gated = new Set(off.selfGates), runs = new Set(off.both), hiddenOff = new Set<string>(), world = new Set(by('world'));
  for (const [id, c] of Object.entries(s.scriptClasses)) {
    if (!runs.has(id) || world.has(id) || !c.attachedTo?.length || gated.has(id)) continue;
    const script = parse(id, db.scripts.get(id) ?? ''), w = newWorld([...db.globals].map(([k, v]) => [k.toLowerCase(), Number(v)] as [string, number])), own = new Map<string, number>();
    for (const [k] of script.asks) {
      if (/getdistance/.test(k)) w.inputs.set(k.replace(/"/g, ''), 9999); else if (/gethealth/.test(k)) w.inputs.set(k.replace(/"/g, ''), 100);
    }
    for (let i = 0; i < 40; i++) frame(script, own, w);
    if (w.shown.get('self') === false) for (const o of c.attachedTo) hiddenOff.add(o.toLowerCase());
  }
  const tab = await retailTables();
  const w = await start(t, tab, tmpDataDir(), true);
  w.server.world.adoptContentList(RETAIL);
  const wrong: string[] = [], met = new Set<string>();
  let refs = 0;
  for (const [cell, rows] of Object.entries(s.refs)) for (const [key, row] of Object.entries(rows) as [string, { id: string; home?: string }][]) {
    if (row.home) continue;
    const id = row.id.toLowerCase(), [, index, file] = key.split(':');
    const on = (await w.server.world.staffRefState(cell, `c:${index}:${Number(file) + 1}`)).enabled === false;
    if (on) { refs++; met.add(id); }
    if (on !== hiddenOff.has(id) && !HIDDEN_BY_EVERY_PAGE.has(id)) wrong.push(`${id} in ${cell}: off ${hiddenOff.has(id) ? 'hidden' : 'stands'}, on ${on ? 'hidden' : 'stands'}`);
  }
  console.log(`# ${met.size} records, ${refs} refs hidden`);
  assert.equal(wrong.length, 0, wrong.slice(0, 20).join('\n'));
  assert.ok(met.size >= 130, `${met.size} records`);
  for (const id of ['bm_werewolf_skaal1a3', 'hels_assassin1', 'rat_plague', 'almalexia']) assert.ok(met.has(id), id);
  assert.ok(!met.has('dilborn') && !met.has('centurion_shock_baladas'), 'a hide that waits for more is no new game\'s');
});
