// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-777: the world-only DAY COUNTERS (WaitOneDay, NarisaAdus, BolsIndalen, BrynjolfrScript) bump
// a local once per game day for their "come back tomorrow" dialogue. A character's rest moves only
// that character's calendar, so on the peer's shared clock a personal rest never advanced them.
// The scanner marks them `day-counter`; [sharing] personalDayCounters (default ON since OT3-1063) takes them as
// client class, so each character's client runs them on its own calendar and files their locals.
import { tmpDir } from './tmpdirs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ContentTable } from '../src/core/content-table';
import { loadConfig } from '../src/config';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';

const GLOBALS = new Set(['day', 'month', 'year', 'dayspassed', 'gamehour']);
type Scan = { analyzeScript: (t: string, g: Set<string>) => unknown; isDayCounter: (a: unknown) => boolean };
const scanner = import('../tools/scan-quests.mjs' as string) as Promise<Scan>;
let dc: (text: string) => boolean;
test.before(async () => { const s = await scanner; dc = (text) => s.isDayCounter(s.analyzeScript(text, GLOBALS)); });

// The vanilla WaitOneDay body (Yagrum Bagarn, Synnolian Tunifus, Iulus Truptor, Kaye).
const WAIT_ONE_DAY = `Begin WaitOneDay
short currentDay
short localdaysPassed
Short NoLore
if ( currentDay != Day )
	set currentDay to Day
	set localdaysPassed to localdaysPassed + 1
endif
End`;

test('scanner: a calendar-reading script that only writes its own locals is a day counter', () => {
  assert.equal(dc(WAIT_ONE_DAY), true);
  assert.equal(dc(WAIT_ONE_DAY.replace(/\bDay\b(?= \))/, 'DaysPassed')), true);
});

test('scanner: GameHour readers, world effects and other objects are not day counters', () => {
  // HolamayanCover / the werewolf scripts: the hour, shared and visible.
  assert.equal(dc(`begin Cover\nshort open\nif ( GameHour > 6 )\nset open to 1\nendif\nend`), false);
  assert.equal(dc(WAIT_ONE_DAY.replace('endif', 'Enable\nendif')), false, 'a ref write');
  assert.equal(dc(WAIT_ONE_DAY.replace('endif', '"some door"->Lock 50\nendif')), false, 'a command on another ref');
  assert.equal(dc(WAIT_ONE_DAY.replace('endif', 'set "yagrum bagarn".busy to 1\nendif')), false, 'another object\'s local');
  assert.equal(dc(WAIT_ONE_DAY.replace('endif', 'StartScript Other\nendif')), false, 'a StartScript');
  assert.equal(dc(WAIT_ONE_DAY.replace('if ( currentDay', 'if ( OnActivate == 1 )\nendif\nif ( currentDay')), false, 'OnActivate');
  assert.equal(dc(WAIT_ONE_DAY.replace('endif', 'if ( GetJournalIndex "A1" > 10 )\nendif\nendif')), false, 'a player read');
  assert.equal(dc(`begin Lone\nshort x\nset x to 1\nend`), false, 'no calendar read');
});

const TABLE = {
  waitoneday: { run: 'world', why: ['world-only', 'day-counter'], attachedTo: ['yagrum bagarn'] },
  holamayancover: { run: 'world', why: ['world-only'], attachedTo: ['ex_holamayan_cover_01'] },
  pub_balmora_eight: { run: 'client', why: ['story-global'], attachedTo: ['publican'] },
  main: { run: 'both', why: [] },
};
function phaseDir(table: unknown = TABLE): string {
  const dir = tmpDir('pt-');
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify(table));
  return dir;
}

test('content table: off (default) keeps a day counter world class; on takes it as client', async () => {
  const off = await ContentTable.load(tmpDir('ct-'), phaseDir());
  assert.deepEqual(off.scriptClasses?.world, ['waitoneday', 'holamayancover']);
  assert.equal(off.censusClassOf('WaitOneDay'), 'world');
  assert.deepEqual([...off.dayCounterScripts], ['waitoneday']);
  const on = await ContentTable.load(tmpDir('ct-'), phaseDir(), { personalDayCounters: true });
  assert.deepEqual(on.scriptClasses?.world, ['holamayancover'], 'an hour reader stays the world\'s');
  assert.deepEqual(on.scriptClasses?.client, ['waitoneday', 'pub_balmora_eight']);
  // The census class drives [sharing] peerClientLocals: the peer's copy's shared-clock writes are dropped.
  assert.equal(on.censusClassOf('waitoneday'), 'client');
  assert.equal(on.censusClassOf('holamayancover'), 'world');
});

// OT3-1063: ON BY DEFAULT. Off, a character told "come back tomorrow" by Bols Indalen, Brynjolfr,
// Kaye or Yagrum Bagarn who sleeps a day is told it again: the counter runs on the shared clock.
test('OT3-1063: the loader turns personalDayCounters on by default', () => {
  assert.equal(loadConfig(tmpDir('omw-pdc-')).sharing.personalDayCounters, true);
});

const PEER_PASS = 'peer-secret-1';
async function boot(t: { after(fn: () => unknown): void }, personalDayCounters: boolean) {
  const prev = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = phaseDir();
  try {
    const server = await startServer({
      requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
      configOverride: { server: { password: PEER_PASS }, limits: { maxConnsPerIp: 16 }, sharing: { scriptClasses: false, personalDayCounters } },
    });
    t.after(() => server.close());
    return server;
  } finally {
    if (prev === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = prev;
  }
}
const list = (v: unknown): string[] => (Array.isArray(v) ? v : Object.values((v ?? {}) as object)) as string[];

for (const on of [false, true]) {
  test(`class table off, personalDayCounters ${on}: OwnScripts ${on ? 'adds' : 'leaves out'} the day counter`, async (t) => {
    const server = await boot(t, on);
    const a = await TestClient.connect(server.port);
    t.after(() => a.close());
    await a.joinAsNew('Alice');
    const own = (await a.waitEvent('OwnScripts', undefined, 5000)).value as { ids: unknown };
    assert.deepEqual(list(own.ids).sort(), on ? ['pub_balmora_eight', 'waitoneday'] : ['pub_balmora_eight']);
  });
}
