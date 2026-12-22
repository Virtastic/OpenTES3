// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 130 (OT3-1594): A CLIENT SCRIPT'S WRITE TO AN OBJECT LOCAL IN ANOTHER CELL.
// sirilonweChest (Vivec's Mages Guild) sets Edwinna Elbert's bookInBox (Ald-ruhn's guild). The
// write was refused as 'cell out of reach', so it lived in the engine alone: lost at relog, and the
// older bookInBox 0 MG_StealBook's dialogue had filed replayed over it at Ald-ruhn's guild, so the
// chest ending of MG_ReturnBook could never come. member-writes.json lists exactly these writes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { ContentTable } from '../src/core/content-table';
import { TestClient, tmpDataDir } from './helpers';

const VIVEC = 'vivec, guild of mages';
const ALDRUHN = 'ald-ruhn, guild of mages';
const EDWINNA = { __refnum: { index: 84443, contentFile: 1 } };
const SKEY = 'c:84443:0'; // the scanner's key space (Morrowind.esm = 0)
const EKEY = 'c:84443:1'; // the world's (the server remaps the tables)
const TABLE = { [VIVEC]: { [ALDRUHN]: { [SKEY]: ['bookinbox'] } } };
type CellState = { cellKey: string; memberVars?: Record<string, Record<string, number>> };
type View = { full?: boolean; members?: Record<string, Record<string, Record<string, number>>> };

test('finding 130: content table -- member-writes rows, the allow check, and the login restore set', async () => {
  const t = await ContentTable.load(tmpDataDir());
  assert.equal(t.memberWriteAllowed(VIVEC, ALDRUHN, SKEY, 'bookInBox'), false, 'no table: nothing allowed');
  t.setMemberWrites({ ...TABLE, 'x': { 'x': { 'c:1:0': ['same'] } } } as never);
  assert.equal(t.memberWriteAllowed(VIVEC, ALDRUHN, SKEY, 'bookInBox'), true);
  assert.equal(t.memberWriteAllowed('balmora', ALDRUHN, SKEY, 'bookinbox'), false, 'another writer cell');
  assert.equal(t.memberWriteAllowed(VIVEC, ALDRUHN, SKEY, 'nolore'), false, 'another local');
  assert.equal(t.memberWriteAllowed('x', 'x', 'c:1:0', 'same'), false, 'a same-cell row is not a cross-cell write');
  assert.deepEqual(t.memberWriteList, [{ from: VIVEC, cellKey: ALDRUHN, refKey: SKEY, vars: ['bookinbox'] }]);
  assert.deepEqual([...(t.memberRestoreOf(SKEY) ?? [])], ['bookinbox']);
  t.setMemberReads({ [ALDRUHN]: { [SKEY]: ['nolore'] } });
  assert.deepEqual([...(t.memberRestoreOf(SKEY) ?? [])].sort(), ['bookinbox', 'nolore'], 'member-reads plus member-writes');
});

test('finding 130 wired: the listed cross-cell write is filed for the writer alone, wins over the older value, and is restored at login', async (t) => {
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
    configOverride: { server: { password: 'peer-secret-130' }, time: { scale: 0 }, limits: { harness: true } } as never,
  });
  if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  t.after(() => server.close());
  const settle = () => new Promise((r) => setTimeout(r, 250));
  const join1 = async (name: string, cellKey: string, existing = false) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    if (existing) await c.joinExisting(name); else await c.joinAsNew(name);
    c.sendCellChange(cellKey, 0, 0, 0);
    await c.waitEvent('WorldCellState', (v) => (v as CellState).cellKey === cellKey);
    return { c, charId: server.roster.inWorld().find((p) => p.name === name)!.charId };
  };
  const own = (charId: string) => server.playerStore.getCached(charId)?.memberVars?.[ALDRUHN]?.[EKEY];

  const ann = await join1('Ann', VIVEC);
  const bob = await join1('Bob', 'balmora');
  const rows = ann.c.inbox.events.find((e) => e.name === 'MemberWrites')?.value as { w: unknown[] } | undefined;
  assert.deepEqual(rows?.w, [{ from: VIVEC, cellKey: ALDRUHN, ref: EKEY, vars: ['bookinbox'] }], 'the client is told what to watch');
  // MG_StealBook's dialogue had filed bookInBox 0 for Ann.
  server.playerStore.update(ann.charId, (d) => { d.memberVars = { [ALDRUHN]: { [EKEY]: { bookinbox: 0 } } }; });
  // Ann puts the book in Sirilonwe's chest: the chest's script sets Edwinna's bookInBox from Vivec.
  ann.c.sendEvent('MemberVarUpdate', { ref: EDWINNA as never, cellKey: ALDRUHN, name: 'bookinbox', value: 1, cross: true });
  ann.c.sendEvent('MemberVarUpdate', { ref: EDWINNA as never, cellKey: ALDRUHN, name: 'nolore', value: 1 }); // not listed
  bob.c.sendEvent('MemberVarUpdate', { ref: EDWINNA as never, cellKey: ALDRUHN, name: 'bookinbox', value: 7 }); // not the writer cell
  await settle();
  assert.deepEqual(own(ann.charId), { bookinbox: 1 }, 'filed on Ann, the listed local only');
  assert.equal(own(bob.charId), undefined, 'a write from outside the writer cell is still refused');

  // Ann walks into Ald-ruhn's guild: the cell replays her newer value, not the old 0.
  ann.c.inbox.events.length = 0;
  ann.c.sendCellChange(ALDRUHN, 0, 0, 0);
  const st = (await ann.c.waitEvent('WorldCellState', (v) => (v as CellState).cellKey === ALDRUHN)).value as CellState;
  assert.equal(st.memberVars?.[EKEY]?.bookinbox, 1, JSON.stringify(st.memberVars));
  bob.c.inbox.events.length = 0;
  bob.c.sendCellChange(ALDRUHN, 0, 0, 0);
  const sb = (await bob.c.waitEvent('WorldCellState', (v) => (v as CellState).cellKey === ALDRUHN)).value as CellState;
  assert.equal(sb.memberVars?.[EKEY]?.bookinbox, undefined, 'never another character\'s value');

  // Relog in Vivec: the login restore (finding 117's full view) carries it.
  ann.c.sendCellChange(VIVEC, 0, 0, 0);
  await ann.c.waitEvent('WorldCellState', (v) => (v as CellState).cellKey === VIVEC);
  ann.c.close();
  await bob.c.waitUntil(() => !server.roster.inWorld().some((p) => p.name === 'Ann'), 'Ann left');
  const back = await join1('Ann', VIVEC, true);
  await back.c.waitUntil(() => back.c.inbox.events.some((e) => e.name === 'PhaseView' && (e.value as View).full === true), 'Ann\'s view');
  const full = back.c.inbox.events.find((e) => e.name === 'PhaseView' && (e.value as View).full === true)!.value as View;
  assert.deepEqual(full.members, { [ALDRUHN]: { [EKEY]: { bookinbox: 1 } } });
});
