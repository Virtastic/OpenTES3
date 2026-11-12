// OT3-278 (wire F7): reports need a target that exists and each reporter has a budget across
// every target (5 per 10 min), so invented names cannot flood the queue.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

async function report(c: TestClient, name: string): Promise<string> {
  c.sendEvent('ReportPlayer', { name, reason: 'griefing' });
  const r = await c.waitEvent('SocialResult', (v) => (v as { op?: string }).op === 'ReportPlayer');
  return String((r.value as { detail: string }).detail);
}

test('invented names are refused and one reporter files at most five reports in the window', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { limits: { maxConnsPerIp: 32, loginPerMinPerIp: 120 } } });
  t.after(() => server.close());
  const names = ['Ta', 'Tb', 'Tc', 'Td', 'Te', 'Tf'];
  for (const n of names) { const x = await TestClient.connect(server.port); await x.joinAsNew(n); x.close(); await x.closed; }
  const r = await TestClient.connect(server.port); t.after(() => r.close());
  await r.joinAsNew('Reporter');
  for (let i = 0; i < 20; i++) assert.equal(await report(r, `made-up-${i}`), 'no_such_player');
  for (const n of names.slice(0, 5)) assert.equal(await report(r, n), 'ok');
  assert.equal(await report(r, 'Tf'), 'too_soon', 'the sixth target in ten minutes');
});
