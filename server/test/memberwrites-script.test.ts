// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 131 (OT3-1595): A DIALOGUE-STARTED GLOBAL SCRIPT'S WRITE TO AN OBJECT LOCAL IN
// ANOTHER CELL. TherdonCellCheck (Mournhold, the Winged Guar) sets therdon.change on CellChanged,
// i.e. right after the player left Therdon's cell. Finding 130's member-writes rows had a writer
// CELL, so this write was refused as 'cell out of reach' and lived in the engine alone (lost at
// relog). Rows keyed "script:<id>" are honoured while that script runs for the character, or just
// stopped (it stops itself on the same frame).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const GUAR = 'mournhold, the winged guar';
const BAZAAR = 'mournhold, great bazaar';
const GODSREACH = 'mournhold, godsreach';
const THERDON = { __refnum: { index: 501, contentFile: 1 } };
const DRATHAS = { __refnum: { index: 502, contentFile: 1 } };
const TABLE = {
  'script:therdoncellcheck': { [GUAR]: { 'c:501:0': ['change'] } },
  'script:velascellcheck': { [BAZAAR]: { 'c:502:0': ['change'] } },
};
type CellState = { cellKey: string };

test('finding 131 wired: a running (or just stopped) dialogue-started global script files its cross-cell write for that character only', async (t) => {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'phase-refs.json'), '{}');
  writeFileSync(join(dir, 'phase-ref-effects.json'), '{}');
  writeFileSync(join(dir, 'phase-quests.json'), '{}');
  writeFileSync(join(dir, 'member-writes.json'), JSON.stringify(TABLE));
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({
    requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: 'peer-secret-131' }, time: { scale: 0 }, limits: { harness: true } } as never,
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const settle = () => new Promise((r) => setTimeout(r, 250));
  const join1 = async (name: string, cellKey: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(cellKey, 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as CellState).cellKey === cellKey);
    return { c, charId: server.roster.inWorld().find((p) => p.name === name)!.charId };
  };
  const own = (charId: string, cell: string, ref: string) => server.playerStore.getCached(charId)?.memberVars?.[cell]?.[ref];

  const ann = await join1('Ann', GODSREACH);
  const bob = await join1('Bob', GODSREACH);
  const rows = ann.c.inbox.events.find((e) => e.name === 'MemberWrites')?.value as { w: { from: string }[] } | undefined;
  assert.deepEqual(rows?.w.map((r) => r.from).sort(), ['script:therdoncellcheck', 'script:velascellcheck'], 'the client is told what to watch');

  // Ann's "drink away" started TherdonCellCheck; she left the Winged Guar and it set therdon.change.
  ann.c.sendEvent('GlobalScriptsUpdate', { started: ['TherdonCellCheck'] });
  await settle();
  ann.c.sendEvent('MemberVarUpdate', { ref: THERDON as never, cellKey: GUAR, name: 'change', value: 1, cross: true });
  ann.c.sendEvent('MemberVarUpdate', { ref: THERDON as never, cellKey: GUAR, name: 'other', value: 1, cross: true }); // not listed
  // Bob never started it.
  bob.c.sendEvent('MemberVarUpdate', { ref: THERDON as never, cellKey: GUAR, name: 'change', value: 1, cross: true });
  await settle();
  assert.deepEqual(own(ann.charId, GUAR, 'c:501:1'), { change: 1 }, 'filed on Ann, the listed local only');
  assert.equal(own(bob.charId, GUAR, 'c:501:1'), undefined, 'refused without the script');

  // VelasCellCheck writes and stops on the same frame: the stop may arrive first.
  ann.c.sendEvent('GlobalScriptsUpdate', { started: ['VelasCellCheck'] });
  await settle();
  ann.c.sendEvent('GlobalScriptsUpdate', { stopped: ['velascellcheck'] });
  await settle();
  ann.c.sendEvent('MemberVarUpdate', { ref: DRATHAS as never, cellKey: BAZAAR, name: 'change', value: 1, cross: true });
  await settle();
  assert.deepEqual(own(ann.charId, BAZAAR, 'c:502:1'), { change: 1 }, 'accepted inside the stop grace');
  assert.equal(own(bob.charId, BAZAAR, 'c:502:1'), undefined);
});
