// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2168: a quest thing may not be put down; when the page never hears that and is loaded anew, the thing is gone.
// The mend waits; until then docs/OPERATOR-GUIDE.md says what staff type. Those lines are run here as they stand there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { GOLD, everywhere, play, start, sum } from './everyplace';

const CUBE = 'misc_dwrv_ark_cube00';

test('finding 2168: a quest thing whose refused drop nobody heard is still theirs on a new page', { todo: 'after Christmas (OT3-3293)' }, async (t) => {
  const m = await start(t, 'Mover', { warmMoves: true, opFirst: true }, { pack: [{ id: GOLD, n: 100 }, { id: CUBE, n: 1 }], chest: [] });
  await play(t, m, `left 9; drop ${CUBE} 1; lose; back new; declare`);
  const at = (await everywhere(m, [CUBE]))[CUBE]!;
  m.c.close();
  assert.equal(sum(at), 1);
});

test('finding 2168: the lines of the operator guide show that it is missing, and give it back to somebody who is playing', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { limits: { maxConnsPerIp: 64, loginPerMinPerIp: 240 } } });
  t.after(() => server.close());
  const http = async (path: string, bearer: string, body: unknown) => (await fetch(`http://127.0.0.1:${server.port}/admin/api${path}`, {
    method: 'POST', headers: { authorization: `Bearer ${bearer}`, 'content-type': 'application/json' }, body: JSON.stringify(body) })).json() as Promise<Record<string, unknown>>;
  await server.accounts.register('boss@example.com', 'another-long-passphrase');
  await server.accounts.setDashboardRole('boss@example.com', 'owner');
  const { token } = await http('/login', '', { name: 'boss@example.com', password: 'another-long-passphrase' });
  const run = async (line: string) => { const r = await http('/command', String(token), { line }); assert.equal(r['ok'], true, String(r['message'])); return String(r['message']); };

  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Their Name');
  await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Their Name'), 'joined');
  c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 5 }] });
  await c.waitUntil(() => (server.playerStore.getCached(server.roster.inWorld()[0]!.charId)?.inventory ?? []).length > 0, 'a record');
  await server.flush();
  assert.ok((await run(`inventory "Their Name" ${CUBE}`)).includes(' 0 stack(s)'));
  await run(`restoreitem "Their Name" ${CUBE} 1 live lost when put down`);
  const give = (await c.waitEvent('AdminGive', (v) => (v as { recordId: string }).recordId === CUBE)).value as { count: number };
  assert.equal(give.count, 1);
  c.sendEvent('PlayerItemAcquired', { id: CUBE, n: 1 });
  c.sendEvent('PlayerInventory', { items: [{ id: GOLD, n: 5 }, { id: CUBE, n: 1 }] });
  await c.waitUntil(() => (server.playerStore.getCached(server.roster.inWorld()[0]!.charId)?.inventory ?? []).some((i) => i.id === CUBE), 'in the record');
  await server.flush();
  assert.ok((await run(`inventory "Their Name" ${CUBE}`)).includes(`${CUBE} x1`));
  c.close();
});
