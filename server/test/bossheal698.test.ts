// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 698: A LATE FRIEND HEALED ALMALEXIA. Sotha_Alma keeps her at SetHealth 3000 through her
// speech, up to TR_SothaSil 70. With the class table on each engine runs its own copy, and the server
// passes the line on to the one actor. A friend still at 50 who walks in on the fight has the whole speech
// ahead of them: five times she was whole again. OT3-902 is the same rule for story globals (Dagoth Ur's
// keep-alive); this is the journal's half: a health or magicka a script SETS on an actor someone else is
// fighting is taken only from a character at the fighter's stage of the quests that script asks about.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join as pathJoin } from 'node:path';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
import { MW, factsOf } from './esmfacts';

const PASS = 'peer-pass', CELL = '0,0';
const ALMA = { __refnum: { index: 21659, contentFile: 1 } };
const SCRIPT = `begin Sotha_Alma
if ( GetJournalIndex TR_SothaSil >= 70 )
	return
endif
if ( state == 10 )
	DisablePlayerControls
	SetHealth 3000
	SetFight 100
	Journal TR_SothaSil 70
endif
end`;
type Analysis = { journalRead?: string[] };
const analyze = async (text: string): Promise<Analysis> =>
  (await import(pathJoin(import.meta.dirname, '..', 'tools', 'scan-quests.mjs')) as { analyzeScript(t: string, g: Set<string>): Analysis }).analyzeScript(text, new Set());

test('finding 698: the scanner names the quests a script asks the stage of', async () => {
  assert.deepEqual((await analyze(SCRIPT)).journalRead, ['tr_sothasil'], 'the stage it writes is no question');
  assert.equal((await analyze('begin x\nJournal Q 10\nend')).journalRead, undefined);
});

test('finding 698 wired: only a friend at the fighter\'s stage may set the health of the boss they fight', async (t) => {
  const dataDir = tmpDataDir();
  writeFileSync(pathJoin(dataDir, 'script-classes.json'), JSON.stringify({
    sotha_alma: { run: 'client', why: ['reads-player'], attachedTo: ['almalexia_warrior'], analysis: await analyze(SCRIPT) } }));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dataDir;
  const server = await startServer({ requireGameData: false, dataDir, port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { harness: true, maxConnsPerIp: 16 }, time: { scale: 0 }, sharing: { scriptClasses: true } } });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(async () => { await server.flush(); await server.close(); });
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  peer.sendCellChange(CELL, 0, 0, 0);
  await peer.waitEvent('ActorAuthorityGrant');
  const join = async (name: string, stage: number) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const id = (await c.joinAsNew(name)).playerId as number;
    await c.waitEvent('JournalSync');
    c.sendCellChange(CELL, 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { cellKey?: string }).cellKey === CELL);
    const charId = server.roster.get(id)!.charId;
    server.playerStore.update(charId, (doc) => { (doc.journal ??= {})['TR_SothaSil'] = stage; });
    return { c, id };
  };
  const a = await join('Avis', 70), b = await join('Brannoc', 50);
  const set = (who: { c: TestClient }, value: number, stat = 'health') => who.c.sendEvent('ScriptEffect',
    { ref: ALMA, cellKey: CELL, kind: 'stat', args: { op: 'set', stat, value, order: true }, script: 'Sotha_Alma' });
  const taken = () => peer.inbox.events.filter((e) => e.name === 'ScriptOrder').map((e) => e.value as { by: number; args: { value: number } }).map((o) => [o.by, o.args.value]);
  /** What the holder is sent before a marker order of A's (their own fight is always theirs). */
  const upTo = async (marker: number) => {
    set(a, marker);
    await peer.waitUntil(() => taken().some(([by, v]) => by === a.id && v === marker), `A's ${marker}`);
    const got = taken().filter(([, v]) => v !== marker);
    peer.inbox.events.length = 0;
    return got;
  };

  set(b, 3000);
  assert.deepEqual(await upTo(2900), [[b.id, 3000]], 'nobody fights her yet: the speech holds her up as written');

  peer.sendEvent('ActorFought', { ref: ALMA, cellKey: CELL, by: a.id });
  await a.c.waitEvent('ForcedGreeting');
  set(b, 3001);
  assert.deepEqual(await upTo(2901), [], 'a late friend\'s speech made her whole in the middle of A\'s fight');

  // At the same stage as the fighter their copy tells the same story.
  server.playerStore.update(server.roster.get(b.id)!.charId, (doc) => { (doc.journal ??= {})['TR_SothaSil'] = 70; });
  set(b, 3002);
  assert.deepEqual(await upTo(2902), [[b.id, 3002]]);
});

test('finding 698 on the retail script: Sotha_Alma asks for TR_SothaSil', { skip: MW ? false : 'no retail data' }, async () => {
  const s = (await factsOf(pathJoin(MW!, 'Tribunal.esm'))).scripts.get('sotha_alma')!;
  assert.deepEqual((await analyze(s)).journalRead, ['tr_sothasil']);
});
