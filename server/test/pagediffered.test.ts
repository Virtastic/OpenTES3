// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: a crate shows the page's own roll until the server's answer is there; on a slow line somebody looks at things
// they do not get (live 2026-12-22, docs/LIVE-LOG-2026-12-23.md). The server says when the two were not the same.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { logHistory } from '../src/log';
import { sameContents } from '../src/core/worldstate';
import { TestClient, tmpDataDir } from './helpers';

test('sameContents: order, spelling and split entries do not matter, numbers do', () => {
  assert.equal(sameContents([{ id: 'Gold_001', n: 3 }, { id: 'plate', n: 1 }], [{ id: 'plate', n: 1 }, { id: 'gold_001', n: 1 }, { id: 'gold_001', n: 2 }]), true);
  assert.equal(sameContents([{ id: 'gold_001', n: 3 }], [{ id: 'gold_001', n: 2 }]), false);
  assert.equal(sameContents([], [{ id: 'plate', n: 1 }]), false);
});

test('the page that showed something else than it gets is one line in the log; the one that showed the same is none', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Looker');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 0, 0, 0);
  await c.waitEvent('PlayerCellChange');
  const open = async (contents: { id: string; n: number }[]) => {
    c.sendEvent('ContainerOpen', { ref: { __refnum: { index: 4711, contentFile: 1 } }, cellKey: '0,0', contents } as never);
    return ((await c.waitEvent('ContainerState')).value as { items: { id: string; n: number }[] }).items;
  };
  const lines = () => logHistory(200, 'container.page_differed').length;
  await open([{ id: 'misc_com_plate_01', n: 1 }, { id: 'gold_001', n: 3 }]); // the first look decides
  await open([{ id: 'gold_001', n: 3 }, { id: 'misc_com_plate_01', n: 1 }]);
  assert.equal(lines(), 0);
  const got = await open([{ id: 'misc_com_basket_02', n: 1 }]);
  assert.deepEqual(got.map((i) => i.id).sort(), ['gold_001', 'misc_com_plate_01'], 'they get the server\'s');
  assert.equal(lines(), 1);
});
