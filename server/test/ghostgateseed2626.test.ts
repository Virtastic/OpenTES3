// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3555 finding 2626: THE SIMULATOR ENDS WHILE A GATE OF THE GHOSTGATE IS UP. The switches keep "it is moving" in a
// global of their own. The server saved it and told it to the next simulator, whose switches then waited for a gate
// that nobody was moving any more: shut for everybody, over every restart. And without any restart: the switch's own
// `state` was saved at rest, and a cell record read again in the middle of a run put that 0 into the running script.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ContentTable } from '../src/core/content-table';
import { Quests } from '../src/core/quests';
import type { Player, Roster } from '../src/core/players';
import { tmpDir } from './tmpdirs';
import { TestClient } from './helpers';
import { CELL, K, PEER_PASS, R, evs, questWorld, settle } from './questmpworld';

const MW = process.env.OMW_MWDATA ?? fileURLToPath(new URL('../../play/mwdata', import.meta.url));
const TOOL = fileURLToPath(new URL('../tools/scan-quests.mjs', import.meta.url));
const GATE = 'GG_Gate1_State', LASTING = 'a_lasting_glob'; // LASTING: used by no script in the table
const CLASSES = {
  gg_opengate1: { run: 'world', attachedTo: ['ex_gg_gateswitch_01'], analysis: { onActivate: true, globalsRead: [GATE], globalsWritten: [GATE] } },
};

test('finding 2626: which globals are only the running memory of a script on the simulator', () => {
  const ct = ContentTable.defaults();
  ct.setScriptClasses({
    ...CLASSES,
    fence: { run: 'world', analysis: { globalsRead: ['seen_only'], globalsWritten: ['read_by_a_page', 'read_by_both'] } },
    page: { run: 'client', analysis: { globalsRead: ['Read_By_A_Page'], globalsWritten: ['a_quest'] } },
    both: { run: 'both', analysis: { globalsRead: ['read_by_both'], globalsWritten: [] } },
    tally: { run: 'world', attachedTo: ['rat'], analysis: { onDeath: true, globalsRead: [], globalsWritten: ['rats_dead'] } },
  } as never);
  assert.deepEqual([...(ct.worldRunGlobals ?? [])], ['gg_gate1_state']);
  assert.deepEqual([...ct.worldRunScripts], ['gg_opengate1'], 'and the scripts whose locals go with them');
  ct.setScriptClasses({});
  assert.equal(ct.worldRunGlobals, undefined, 'no table, no rule');
  assert.equal(ct.worldRunScripts.size, 0);
});

test('finding 2626, retail: the two gates of the Ghostgate and nothing else', { skip: existsSync(join(MW, 'Tribunal.esm')) ? false : 'retail data absent' }, () => {
  const out = tmpDir('ghostgateseed-');
  execFileSync(process.execPath, [TOOL, '--out-dir', out, '--data-dir', MW], { stdio: 'ignore' });
  const ct = ContentTable.defaults();
  ct.setScriptClasses(JSON.parse(readFileSync(join(out, 'script-classes.json'), 'utf8')) as never);
  assert.deepEqual([...(ct.worldRunGlobals ?? [])].sort(), ['gg_gate1_state', 'gg_gate2_state']);
  assert.deepEqual([...ct.worldRunScripts].sort(), ['gg_opengate1', 'gg_opengate2']);
});

type World = Awaited<ReturnType<typeof questWorld>>;
const start = (t: test.TestContext, scriptClasses: boolean, more: { dataDir?: string; peerName?: string } = {}): Promise<World> =>
  questWorld(t, {}, { tables: { 'script-classes.json': CLASSES }, config: { sharing: { scriptClasses } }, ...more });
const ci = (m: Record<string, number> | undefined, name: string): number | undefined =>
  Object.entries(m ?? {}).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1];
const seed = (w: World): Record<string, number> | undefined =>
  (w.server.world as unknown as { cells: { worldShared(): { campaignGlobals?: Record<string, number> } } }).cells.worldShared().campaignGlobals;
const synced = (c: TestClient) => c.waitUntil(() => evs(c, 'GlobalVarSync').length > 0, 'the globals at the arrival'); // waitEvent would take it out
/** Everything `c` was told of a global, from the sync at its arrival and after. */
const told = (c: TestClient, name: string): number[] => [
  ...evs(c, 'GlobalVarSync').map((b) => ci(b['globals'] as Record<string, number>, name)),
  ...evs(c, 'GlobalVarUpdate').filter((b) => String(b['name']).toLowerCase() === name.toLowerCase()).map((b) => b['value'] as number),
].filter((v): v is number => v !== undefined);

test('finding 2626 wired: the simulator ends while the gate is up: the next one starts with a gate at rest', async (t) => {
  const w = await start(t, true);
  const a = await w.join('Ada');
  const own = () => w.server.playerStore.getCached(a.charId)?.globals;
  w.peer.sendEvent('GlobalVarUpdate', { name: GATE, value: 10, by: a.id });
  w.peer.sendEvent('GlobalVarUpdate', { name: LASTING, value: 4, by: a.id });
  await a.c.waitUntil(() => ci(own(), LASTING) === 4, 'an ordinary global is kept as before');
  await settle();
  assert.equal(ci(own(), GATE), undefined, 'the gate is not on the record of whoever pressed');
  assert.deepEqual(told(a.c, GATE), [], 'nor told to their page');
  assert.deepEqual([ci(seed(w), GATE), ci(seed(w), LASTING)], [undefined, 4], 'nor saved for the next simulator');

  a.c.sendEvent('GlobalVarUpdate', { name: GATE, value: 10 });
  await settle();
  assert.deepEqual([told(w.peer, GATE), ci(own(), GATE), ci(seed(w), GATE)], [[], undefined, undefined], 'a page has no say in it');

  w.peer.close();
  await settle();
  const next = await TestClient.simPeer(w.server.port, PEER_PASS, 'simpeer-second');
  t.after(() => next.close());
  await synced(next);
  assert.deepEqual([told(next, GATE), told(next, LASTING)], [[], [4]]);
});

test('finding 2626 wired: a world and a character that hold the 10 already heal at the first start', async (t) => {
  // With the script classes off the rule is not in force: the server saves both, as the build before this one did with them on.
  const w = await start(t, false);
  const a = await w.join('Ada');
  for (const [name, value] of [[GATE, 10], [LASTING, 4]] as const) w.peer.sendEvent('GlobalVarUpdate', { name, value, by: a.id });
  await a.c.waitUntil(() => ci(w.server.playerStore.getCached(a.charId)?.globals, LASTING) === 4, 'saved');
  assert.deepEqual([ci(seed(w), GATE), ci(w.server.playerStore.getCached(a.charId)?.globals, GATE)], [10, 10], 'the scene: both hold it');
  a.c.close(); w.peer.close();
  await w.close();

  const w2 = await start(t, true, { dataDir: w.dataDir, peerName: 'simpeer-second' });
  assert.equal(ci(seed(w2), GATE), 10, 'the database still has it');
  await synced(w2.peer);
  const back = await w2.join('Ada', true);
  await synced(back.c);
  await settle();
  assert.deepEqual([told(w2.peer, GATE), told(w2.peer, LASTING)], [[], [4]], 'the simulator: a gate at rest, all else as saved');
  assert.deepEqual([told(back.c, GATE), told(back.c, LASTING)], [[], [4]], 'and the page of whoever pressed');
});

for (const classes of [true, false]) test(`finding 2626 wired: a cell record read again in the middle of a run, script classes ${classes ? 'on: the run goes on' : 'off: as before'}`, async (t) => {
  const w = await start(t, classes), SWITCH = 90, OTHER = 91; // two objects of the cell
  const a = await w.join('Ada');
  const cells = (w.server.world as unknown as { cells: { get(k: string): Promise<{ memberVars?: Record<string, Record<string, number>> }> } }).cells;
  // What a world from before this fix holds after one full run: both at rest.
  Object.assign((await cells.get(CELL)).memberVars ??= {}, { [K(SWITCH)]: { state: 0 }, [K(OTHER)]: { state: 0 } });
  const says = (index: number, script: string, value: number) => w.peer.sendEvent('MemberVarUpdate', { ref: R(index), cellKey: CELL, name: 'state', value, script });
  const given = async () => {
    const vars = (await w.reread())?.['memberVars'] as Record<string, Record<string, number>> | undefined;
    return [SWITCH, OTHER].map((i) => vars?.[K(i)]?.['state']);
  };
  assert.deepEqual(await given(), [0, 0], 'the scene: the record holds both');
  says(SWITCH, 'GG_OpenGate1', 20);
  says(OTHER, 'another_script', 5);
  await settle(300);
  assert.deepEqual(await given(), classes ? [undefined, 5] : [20, 5]);
  says(SWITCH, 'GG_OpenGate1', 0);
  await settle(300);
  assert.deepEqual(await given(), classes ? [undefined, 5] : [0, 5], 'nor is the 0 at the end of the run filed for the next one');
  if (classes) assert.deepEqual(evs(a.c, 'MemberVarUpdate').filter((b) => Number(b['value']) !== 5), [], 'and no page is told');
});

test('finding 2626: with several simulators each has its own gate', () => {
  type Sent = { name: string; body: Record<string, unknown> };
  const fake = (id: number, system: boolean) => {
    const sent: Sent[] = [];
    return { sent, p: { id, name: `P${id}`, accountKey: `p${id}`, charId: `c${id}`, inWorld: true, cellKey: '0,0', system,
      peer: { sendEvent: (name: string, body: Record<string, unknown>) => sent.push({ name, body }) } } as unknown as Player };
  };
  const west = fake(98, true), east = fake(99, true);
  const shared: { globals: Record<string, never>; campaignGlobals?: Record<string, number> } = { globals: {} };
  const quests = new Quests({
    roster: { get: () => undefined, inWorld: () => [west.p, east.p], humansInWorld: () => [] } as unknown as Roster,
    cells: { worldShared: () => shared, saveShared: () => {} },
    players: { getCached: () => undefined, update: () => {} },
    regressAllowed: () => false, worldPeer: () => west.p, allPeers: () => [west.p, east.p],
    storyGlobals: () => new Set(), worldRunGlobals: () => new Set([GATE.toLowerCase()]),
  } as unknown as ConstructorParameters<typeof Quests>[0]);
  for (const name of [GATE, LASTING]) quests.handleEvent(west.p, 'GlobalVarUpdate', new Map<string, unknown>([['name', name], ['value', 10]]) as never);
  assert.deepEqual(east.sent.map((e) => e.body['name']), [LASTING], 'the other hears what lasts (finding 616), not the gate');
  assert.deepEqual(west.sent, []);
  assert.deepEqual(shared.campaignGlobals, { [LASTING]: 10 });
});
