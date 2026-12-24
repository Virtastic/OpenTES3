// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// s448, part 6: "Back to sign-in" can be judged only at a gateway whose /play is the sign-in page. A server without a finished setup or
// without an owner sends /play to /admin, and finding 1832 was red on 65b8c54f for that alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { tmpDataDir } from './helpers';
import { SCEN_DIR } from './esmfacts';

const FILE = join(SCEN_DIR, 's448-second-character-own-state.mjs');
const opts = { skip: !existsSync(FILE) };
interface Plan { finishGateway(home: string, runId: string): Promise<void>; serverRules: string }

/** The [setup] table the scenario writes, as config values. */
function setupOf(rules: string): Record<string, unknown> {
  const body = /^\[setup\]\n((?:[^[\n].*\n?)*)/m.exec(rules)?.[1] ?? '';
  return Object.fromEntries(body.split('\n').filter(Boolean).map((l) => { const [k, v] = l.split(' = '); return [k!, JSON.parse(v!)]; }));
}
async function boot(t: { after(fn: () => unknown): void }, setup: Record<string, unknown>) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1', configOverride: { setup } as never });
  t.after(() => server.close());
  const home = `http://127.0.0.1:${server.port}`;
  return { home, play: async () => { const r = await fetch(`${home}/play`, { redirect: 'manual' }); await r.arrayBuffer(); return `${r.status} ${r.headers.get('location') ?? ''}`.trim(); } };
}

test('s448: with its own settings and its owner, /play is the sign-in page and no longer leads to /admin', opts, async (t) => {
  const p = await import(FILE) as Plan, setup = setupOf(p.serverRules);
  assert.equal(setup.completed, true);
  const { home, play } = await boot(t, setup);
  assert.equal(await play(), '302 /admin', 'finished, but nobody owns it: what the run of 24 December met');
  await p.finishGateway(home, 'my1b3g8c');
  assert.equal(await play(), '200');
  await assert.rejects(p.finishGateway(home, 'again'), /the gateway made no owner \(409: setup has already been completed/);
});

test('s448: an owner alone is not enough, and the scenario says so before it presses anything', opts, async (t) => {
  const p = await import(FILE) as Plan;
  const { home } = await boot(t, {});
  await assert.rejects(p.finishGateway(home, 'my1b3g8c'), /no sign-in page \(302 \/admin\)/);
});
