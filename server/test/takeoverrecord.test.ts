// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 550: THE CHARACTER OPENED ON A SECOND COMPUTER HAD NOTHING. A login over a
// session that is still open (another computer, another browser, a page reopened while the old
// socket hangs) loaded the record, then closed the old session, whose cleanup dropped the shared
// copy. The join that followed was built from an empty record: an empty journal, no topics, no
// quest globals or running scripts, no kill counts, no clock offset, a clean bounty, the base world
// instead of the character's own. What a character is sent at a join must not depend on HOW it
// joined, so each way in is compared with a plain relog, event by event.
import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { openDb } from '../src/persist/sqlite';
import { PlayerStore, readFullDoc, writeFullDoc, type PlayerDoc } from '../src/persist/playerstore';
import { TestClient, tmpDataDir } from './helpers';

const HERE = { cellKey: '-3,-2', x: -20000, y: -10000, z: 100 };
const played = (doc: PlayerDoc): PlayerDoc => ({
  ...doc,
  appearance: { race: 'dark elf', head: 'h', hair: 'x', isMale: true, class: 'warrior', name: 'Ada', birthsign: 'the lady' },
  inventory: [{ id: 'gold_001', n: 120 }, { id: 'iron dagger', n: 1 }],
  spells: ['corprus'],
  position: HERE, positions: { default: { ...HERE, at: new Date().toISOString() } },
  journal: { a2_2_6thhouse: 50, ms_fargothring: 100 }, journalLog: [{ q: 'a2_2_6thhouse', i: 50, d: 1, m: 1, dm: 16 }], journalEpoch: 'e.1',
  topics: ['latest rumors', 'balmora'], topicLog: [{ t: 'balmora', i: 'i1', a: 'caius' }],
  timeOffsetHours: 30, globals: { crimegoldturnin: 3, vampkills: 2 }, scripts: ['sleeperscript'], scriptVars: { sleeperscript: { x: 2 } },
  talkedTo: ['c:100:1'], factions: { blades: { rank: 1, reputation: 5 } }, factionReactions: { 'a|b': 2 }, bounty: 40, kills: { mudcrab: 4 },
});
/** What every returning character is owed at a join, whichever way it came in. */
const OWED = ['WorldKillCount', 'TimeOffset', 'SelfTalkedTo', 'JournalSync', 'GlobalVarSync', 'GlobalScriptsSync'];

test('every way into a character hands back the same record, a login over an open session included', async (t) => {
  const dataDir = tmpDataDir();
  let server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  const first = await TestClient.connect(server.port);
  const { welcome } = await first.joinAsNew('Ada', 'correct horse');
  const key = String(welcome['characterId']);
  first.sendEvent('ChargenComplete', { name: 'Ada' });
  first.sendCellChange(HERE.cellKey, HERE.x, HERE.y, HERE.z);
  while (!server.playerStore.getCached(key)?.position) await new Promise((r) => setTimeout(r, 20));
  first.close();
  await first.closed;
  await server.close();
  const db = openDb(join(dataDir, 'players.db'));
  const row = db.prepare('SELECT doc FROM players WHERE key = ?').get(key) as { doc: string };
  writeFullDoc(db, key, played(readFullDoc(db, key, row.doc)));
  db.close();

  server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1' });
  t.after(() => server.close());
  const enter = async (auth: (c: TestClient) => void) => {
    const c = await TestClient.connect(server.port);
    c.hello();
    await c.waitJson('SessionHelloOk');
    auth(c);
    const w = await c.waitJson('SessionWelcome');
    c.sendJson({ t: 'SessionReady' });
    await c.waitUntil(() => c.inbox.events.some((e) => e.name === 'SimReady'), 'the end of the join');
    const got = Object.fromEntries(OWED.map((n) => [n, c.inbox.events.filter((e) => e.name === n).map((e) => e.value)]));
    return { c, w, got, bounty: (w['playerRecord'] as { bounty?: number } | null)?.bounty };
  };
  const login = () => enter((c) => c.login('Ada', 'correct horse'));
  const resume = (w: Record<string, unknown>) => enter((c) => c.sendJson({ t: 'SessionResume', token: w['sessionToken'] }));

  const plain = await login();
  for (const n of OWED) assert.equal(plain.got[n]!.length, 1, `a plain relog is sent ${n}`);
  const same = (how: string, r: typeof plain) => {
    for (const n of OWED) assert.deepEqual(r.got[n], plain.got[n], `${how}: ${n}`);
    assert.equal(r.bounty, plain.bounty, `${how}: the bounty in the record`);
  };

  const second = await login(); // the second computer, the first still open
  await plain.c.waitDisconnect('SUPERSEDED');
  same('login over an open session', second);
  const third = await resume(second.w); // the redial of a link the server still thinks alive
  same('resume over an open session', third);
  third.c.close();
  await third.c.closed;
  const fourth = await resume(third.w);
  same('resume of a parked session', fourth);
  fourth.c.close();
  await fourth.c.closed;
});

test('a release never drops the copy a newer session holds, also when it was waiting for its write', async (t) => {
  const store = new PlayerStore(tmpDataDir());
  t.after(() => store.close());
  const old = {}, now = {};
  store.claim('ada', old);
  store.update('ada', (d) => { d.journal = { q: 10 }; }, 'sweep');
  const leaving = store.releaseCached('ada', old); // dirty: it waits for the write first
  store.claim('ada', now);
  await leaving;
  assert.deepEqual(store.getCached('ada')?.journal, { q: 10 }, 'the takeover landed during the write');
  await store.releaseCached('ada'); // a tool, a body that lingered after a fight
  assert.ok(store.getCached('ada'), 'somebody plays it');
  await store.releaseCached('ada', now);
  assert.equal(store.getCached('ada'), undefined, 'its own logout forgets it');
});
