// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-295: the dashboard's actions over HTTP on a character whose name has a space, a quote and
// a non-ASCII letter: structured {cmd, args} commands, the raw line with quoting, the World
// facts panel, /action by account key, and the Audit page's GET /audit with its outcome filter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch, srcNoMatch } from './srcassert';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir, readPlayerDoc } from './helpers';

const TOKEN = 'ot3-295-token';
const WEIRD = 'Ra\'Virr "Q" Ñamo';
const WEIRD_ID = 'c0000000000000000000ot295';

test('every dashboard action works on a name with a space, a quote and a non-ASCII letter', async (t) => {
  const dataDir = tmpDataDir();
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { admin: { dashboardToken: TOKEN }, limits: { maxConnsPerIp: 64, loginPerMinPerIp: 240 } } });
  t.after(() => server.close());
  let bearer = TOKEN;
  const http = async (path: string, body?: unknown) => {
    const r = await fetch(`http://127.0.0.1:${server.port}/admin/api${path}`, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { authorization: `Bearer ${bearer}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: r.status, body: await r.json() as Record<string, unknown> };
  };

  // A dashboard OWNER session (the shared token is a rank-1 helper; restoreitem needs 2).
  assert.equal(typeof await server.accounts.register('boss@example.com', 'another-long-passphrase'), 'object');
  await server.accounts.setDashboardRole('boss@example.com', 'owner');
  const login = await http('/login', { name: 'boss@example.com', password: 'another-long-passphrase' });
  bearer = String(login.body.token);

  // An account (made through the wire), then a second, offline character with the awkward name.
  const c = await TestClient.connect(server.port);
  await c.joinAsNew('Pleb');
  await c.waitUntil(() => server.roster.inWorld().some((p) => p.accountKey === 'pleb'), 'joined');
  const account = (await server.accounts.get('pleb'))!;
  assert.equal(typeof server.accounts.adoptCharacter(account, WEIRD_ID, WEIRD), 'object');

  const cmd = (name: string, args: string[]) => http('/command', { cmd: name, args });
  let r = await cmd('unstick', [WEIRD, 'fell through the floor']);
  assert.equal(r.body.ok, true, String(r.body.message));
  srcMatch(String(r.body.message), /^Moved Ra'Virr "Q" Ñamo to /);
  r = await cmd('restoreitem', [WEIRD, 'iron_dagger', '2', 'lost to a crash']);
  assert.equal(r.body.ok, true, String(r.body.message));
  r = await cmd('quest', ['set', WEIRD, 'a1_1_findspymaster', '10']);
  assert.equal(r.body.ok, true, String(r.body.message));
  r = await cmd('chatlog', [WEIRD, '60']);
  assert.equal(r.body.ok, true, String(r.body.message));
  // The raw box: quoted, with \" for the quotes inside.
  r = await http('/command', { line: 'unstick "Ra\'Virr \\"Q\\" Ñamo" typed by hand' });
  assert.equal(r.body.ok, true, String(r.body.message));
  r = await http('/command', { line: 'unstick "Ra\'Virr fell' });
  assert.equal(r.body.ok, false);
  srcMatch(String(r.body.message), /unterminated quote/);
  // The World facts panel.
  const facts = await http(`/facts?who=${encodeURIComponent(WEIRD)}`);
  assert.equal(facts.status, 200);
  assert.equal(facts.body.charId, WEIRD_ID);
  r = await http('/facts', { who: WEIRD, scope: 'all', reason: 'full reset' });
  assert.equal(r.body.ok, true, String(r.body.message));
  // Rename last (it changes the name everything else looks up).
  r = await cmd('rename', [WEIRD, 'Clean Name', '--', 'requested']);
  assert.equal(r.body.ok, true, String(r.body.message));

  const doc = readPlayerDoc(dataDir, WEIRD_ID)!;
  assert.equal((doc.position as { cellKey: string }).cellKey, server.config.rules.respawnCellKey);
  assert.deepEqual(doc.inventory, [{ id: 'iron_dagger', n: 2 }]);
  assert.equal((doc.journal as Record<string, number>).a1_1_findspymaster, 10);

  // Roster buttons send the ACCOUNT key: /action kick finds the online player by it.
  r = await http('/action', { kind: 'kick', target: 'pleb' });
  assert.equal(r.status, 200, String(r.body.message));
  srcMatch(String(r.body.message), /^Kicked /);

  // A refusal is not "done": ok false, outcome error.
  r = await cmd('unstick', ['Nobody Here', 'x']);
  assert.equal(r.body.ok, false);
  assert.equal(r.body.outcome, 'error');
  r = await http('/command', { cmd: 'unstick', args: 'not an array' });
  assert.equal(r.status, 400);

  // The Audit page: rows carry the name at the time, and the outcome filter works.
  const all = (await http('/audit')).body.rows as { cmd: string; targetName: string; targetKey: string; outcome: string; fields: { args: string[] } }[];
  const unstick = all.find((x) => x.cmd === 'unstick' && x.outcome === 'ok')!;
  assert.equal(unstick.targetName, WEIRD);
  assert.equal(unstick.targetKey, WEIRD_ID);
  assert.equal(unstick.fields.args[0], WEIRD);
  const errors = (await http('/audit?outcome=error')).body.rows as { outcome: string }[];
  assert.ok(errors.length >= 1 && errors.every((x) => x.outcome === 'error'));
  assert.equal((await http('/audit?outcome=nonsense')).status, 400);
  const renames = (await http('/audit?cmd=rename')).body.rows as { cmd: string }[];
  assert.deepEqual(renames.map((x) => x.cmd), ['rename']);
  c.close();
});

test('the dashboard builds no command line from strings', () => {
  const app = readFileSync(join(import.meta.dirname, '..', 'web', 'app.js'), 'utf8');
  srcNoMatch(app, /runCmd\(`/, 'a form must send {cmd, args}, not a template string');
  srcNoMatch(app, /const q = \(s\)/, 'the quoting helper is gone with the string-built lines');
  srcMatch(app, /data-act="kick" data-t="\$\{p\.account\}"/, 'roster buttons target the account key');
  srcMatch(app, /id="qEffects"/, 'the quest form offers the effects checkbox (default off)');
  srcNoMatch(app, /id="qEffects" checked/);
  srcMatch(app, /worldApi\(`\/audit\?/, 'the Audit page reads admin_audit');
});
