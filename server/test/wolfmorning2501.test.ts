// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2501: a werewolf who dies comes back at a temple door in town, a wolf until six in the morning, and
// everybody there attacks. [rules] wolfDeathEndsNight: their own clock goes on to that morning (src/core/wolfnight.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../src/server';
import { loadConfig } from '../src/config';
import { hoursToMorning, hoursToRingsEnd } from '../src/core/wolfnight';
import type { PlayerDoc } from '../src/persist/playerstore';
import { MW } from './esmfacts';
import { TestClient, tmpDataDir } from './helpers';
import { frame, newWorld, parse } from './scriptplay';
// @ts-expect-error plain JS tool, no types
import * as esm from '../tools/esm-reader.mjs';

const { readRecords, sub, zstr } = esm as { readRecords(f: string): Iterable<{ type: string; subs: [string, Buffer][] }>; sub(r: unknown, n: string): Buffer | undefined; zstr(b?: Buffer): string };
const WOLF = { globals: { PCWerewolf: 1 }, appearance: { isWerewolf: true } } as unknown as PlayerDoc;
const at = (gameHour: number, day = 10, month = 9) => ({ gameHour, day, month, year: 427 });

test('finding 2501: from any hour of the night to a quarter past the next six, and never by day, nor for anybody else', () => {
  for (const ahead of [0, 5, 24, -240, -231.5]) for (let h = 0; h < 24; h += 0.25) {
    const own = (((h + ahead) % 24) + 24) % 24, n = hoursToMorning(WOLF, at(h), ahead);
    if (own >= 6 && own < 21) { assert.equal(n, undefined, `${own}`); continue; }
    assert.ok(n !== undefined && n > 0 && n <= 9.25, `${own}: ${n}`);
    assert.ok(Math.abs(((own + n) % 24) - 6.25) < 1e-9, `${own} + ${n}`);
  }
  assert.equal(hoursToMorning({ ...WOLF, appearance: { isWerewolf: false } } as unknown as PlayerDoc, at(23), 0), undefined, 'a man that night');
  assert.equal(hoursToMorning({ ...WOLF, globals: { pcwerewolf: -2 } } as unknown as PlayerDoc, at(23), 0), undefined, 'under the Ring of Hircine: its own hour ends it');
  assert.equal(hoursToMorning({ ...WOLF, globals: {} } as unknown as PlayerDoc, at(23), 0), undefined, 'the ring, and no lycanthrope');
  assert.equal(hoursToMorning(undefined, at(23), 0), undefined);
});

test('finding 2501: not past what counts against the player: the five hours of a report, the last day of a hired contract', () => {
  assert.equal(hoursToMorning({ ...WOLF, scripts: ['ColonyReportTimer'] }, at(23), 0), undefined);
  // Hired on the 10th of the month before (the game counts months from 0): over on the 11th of this one.
  const hired = (day: number, month: number, scripts = ['contract_calvus']): PlayerDoc => ({ ...WOLF, scripts, globals: { PCWerewolf: 1, ContractCalvusDay: day, ContractCalvusMonth: month } });
  assert.equal(hoursToMorning(hired(10, 7), at(23), 0), undefined, 'it would be over at midnight');
  assert.notEqual(hoursToMorning(hired(10, 7), at(2), 0), undefined, 'the same day still');
  assert.notEqual(hoursToMorning(hired(12, 7), at(23), 0), undefined, 'two days left');
  assert.notEqual(hoursToMorning(hired(10, 8), at(23), 0), undefined, 'hired today');
  assert.notEqual(hoursToMorning(hired(10, 7, []), at(23), 0), undefined, 'nobody is hired');
});

const scriptText = (id: string): string => {
  let text = '';
  for (const r of readRecords(join(MW!, 'Bloodmoon.esm'))) if (r.type === 'SCPT' && zstr(sub(r, 'SCHD')!.subarray(0, 32)).toLowerCase() === id) text = zstr(sub(r, 'SCTX'));
  return text;
};
test('finding 2501: the game\'s own script turns them back at that hour', { skip: !MW || !existsSync(join(MW, 'Bloodmoon.esm')) }, () => {
  const s = parse('werechangescript', scriptText('werechangescript')), w = newWorld([['pcwerewolf', 1], ['gamehour', 22]]), own = new Map<string, number>([['firstdream', 1]]);
  const wolf = (is: number): void => { for (const k of s.asks.keys()) if (k.includes('iswerewolf')) w.inputs.set(k, is); };
  for (let i = 0; i < 400 && !w.log.some((l) => /becomewerewolf/i.test(l)); i++) frame(s, own, w);
  assert.ok(w.log.some((l) => /becomewerewolf/i.test(l)), 'the night');
  wolf(1);
  for (let i = 0; i < 400; i++) frame(s, own, w);
  assert.ok(!w.log.some((l) => /undowerewolf/i.test(l)), 'a wolf all night');
  w.globals.set('gamehour', 6.25);
  for (let i = 0; i < 400 && !w.log.some((l) => /undowerewolf/i.test(l)); i++) frame(s, own, w);
  assert.ok(w.log.some((l) => /undowerewolf/i.test(l)), 'the morning');
});

// The Ring of Hircine ends by its own hour. `v`: what its script holds, as the page files it.
const RING = 'bm_ring_hircine';
const ringed = (v: Record<string, number>, globals: Record<string, number> = {}): PlayerDoc => ({ appearance: { isWerewolf: true }, globals, inventory: [{ id: RING, n: 1 }], itemVars: { [RING]: v } }) as unknown as PlayerDoc;

test('finding 2501: under the Ring of Hircine, whenever it was used: to its own hour, and there the game\'s own script lets them go; the ring can be used again', { skip: !MW || !existsSync(join(MW, 'Bloodmoon.esm')) }, () => {
  const s = parse('hircineringscript', scriptText('hircineringscript'));
  let ended = 0;
  for (let used = 0; used < 24; used += 0.5) for (const later of [0, 2.5, 5.75]) {
    const w = newWorld([['pcwerewolf', 0], ['gamehour', used]]), own = new Map<string, number>([['onpcequip', 1]]), did = (what: RegExp): number => w.log.filter((l) => what.test(l)).length;
    w.inputs.set('getbuttonpressed', 0); // "Yes"
    for (let i = 0; i < 100 && own.get('usering') !== 5; i++) frame(s, own, w);
    assert.deepEqual([own.get('usering'), did(/becomewerewolf/i)], [5, 1], `used at ${used}`);
    w.inputs.delete('getbuttonpressed');
    const died = (used + later) % 24, hours = hoursToRingsEnd(ringed(Object.fromEntries(own)), at(died), 0);
    if (used === 18) { assert.equal(hours, undefined, 'its script looks for an hour after midnight on the same day and never finds it'); continue; }
    assert.ok(hours !== undefined && hours > 0 && hours <= 6.25 - later + 1e-9, `used at ${used}, died at ${died}: ${hours}`);
    w.globals.set('gamehour', died);
    for (let i = 0; i < 40; i++) frame(s, own, w);
    assert.equal(did(/undowerewolf/i), 0, 'a wolf until then');
    w.globals.set('gamehour', (died + hours) % 24);
    for (let i = 0; i < 100 && (own.get('usering') ?? 0) !== 0; i++) frame(s, own, w);
    assert.equal(did(/undowerewolf/i), 1, `used at ${used}, died at ${died}, put to ${w.globals.get('gamehour')}`);
    own.set('onpcequip', 0); frame(s, own, w);
    own.set('onpcequip', 1); w.inputs.set('getbuttonpressed', 0);
    for (let i = 0; i < 100 && own.get('usering') !== 5; i++) frame(s, own, w);
    assert.equal(did(/becomewerewolf/i), 2, 'and once more');
    ended++;
  }
  assert.equal(ended, 47 * 3);
});

test('finding 2501: the ring\'s hour, and what it leaves alone', () => {
  const works = { usering: 5, hourcheck: 16, changetime: 0 }, past = { usering: 5, hourcheck: 2, changetime: 1 };
  assert.equal(hoursToRingsEnd(ringed(works), at(11), 0), 5.25);
  assert.equal(hoursToRingsEnd(ringed(works), at(20), -9), 5.25, 'by their own clock');
  assert.equal(hoursToRingsEnd(ringed(past), at(21), 0), 5.25, 'past midnight');
  assert.equal(hoursToRingsEnd(ringed(works), at(17), 0), undefined, 'the script is at it already');
  assert.equal(hoursToRingsEnd(ringed(past), at(3), 0), undefined);
  for (const usering of [0, 1, 2, 3, 4, 6, 7, 8, 9]) assert.equal(hoursToRingsEnd(ringed({ ...works, usering }), at(11), 0), undefined, `usering ${usering}`);
  assert.equal(hoursToRingsEnd({ ...ringed(works), appearance: { isWerewolf: false } } as unknown as PlayerDoc, at(11), 0), undefined, 'a man');
  assert.equal(hoursToRingsEnd({ ...ringed(works), inventory: [] } as unknown as PlayerDoc, at(11), 0), undefined, 'the ring is gone');
  assert.equal(hoursToRingsEnd({ ...ringed(works), scripts: ['ColonyReportTimer'] } as unknown as PlayerDoc, at(11), 0), undefined, 'a report has five hours');
  // A lycanthrope: the script makes their PCWerewolf -2 while the ring works, and 1 again after it.
  assert.equal(hoursToRingsEnd(ringed(works, { PCWerewolf: -2 }), at(11), 0), 5.25, 'it ends by day');
  assert.equal(hoursToRingsEnd(ringed(past, { PCWerewolf: -2 }), at(21), 0), undefined, 'it ends in the night, and they are the curse\'s wolf from then on');
  assert.equal(hoursToRingsEnd(ringed({ ...works, hourcheck: 22 }, { PCWerewolf: -2 }), at(17), 0), undefined);
  assert.equal(hoursToRingsEnd(ringed({ ...works, hourcheck: 20.7 }, { PCWerewolf: -2 }), at(20), 0), undefined, 'put at five to nine, they would be the curse\'s wolf in town half a minute later');
  assert.equal(hoursToRingsEnd(ringed({ ...works, hourcheck: 18.8 }, { PCWerewolf: -2 }), at(18), 0), undefined, 'two hours are too few');
  assert.equal(hoursToRingsEnd(ringed({ ...works, hourcheck: 18.5 }, { PCWerewolf: -2 }), at(18), 0), 0.75);
  assert.notEqual(hoursToRingsEnd(ringed({ ...works, hourcheck: 20.7 }), at(20), 0), undefined, 'no lycanthrope: nothing comes at nightfall');
  assert.equal(hoursToRingsEnd(ringed(works, { PCWerewolf: 1 }), at(11), 0), undefined, 'the curse came over them meanwhile');
  assert.equal(hoursToMorning(ringed(works, { PCWerewolf: 1 }), at(22), 0), undefined, '...and the morning is not theirs while the ring works');
  assert.notEqual(hoursToMorning(ringed({ usering: 0 }, { PCWerewolf: 1 }), at(22), 0), undefined, 'a ring in the pack changes nothing');
});

type Rules = Record<string, unknown>;
type Offset = { hours: number; clock: number; sky: number; now?: boolean };
/** A werewolf outdoors at 22:00 of the world's clock, who dies; what they are told until they stand up again. */
async function dies(t: { after(f: () => unknown): void }, rules: Rules, over: Partial<PlayerDoc> = {}, quiet = true) {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { time: { scale: 0 }, rules: { respawnDelaySeconds: 1, timeSkip: 'anyone', ...rules } as never, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const c = await TestClient.connect(server.port), friend = await TestClient.connect(server.port);
  t.after(() => { c.close(); friend.close(); });
  c.quietTurn = quiet;
  await c.joinAsNew('Ulfgar'); await friend.joinAsNew('Friend');
  await c.waitEvent('PlayerList');
  c.sendCellChange('0,0', 10, 20, 30);
  const bars = (n: number) => ({ hp: { c: n, b: 35 }, mp: { c: 30, b: 30 }, ft: { c: 100, b: 100 } });
  c.sendEvent('PlayerStatsDynamic', bars(35));
  await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === 'Ulfgar' && server.playerStore.getCached(p.charId) !== undefined), 'the record');
  const charId = server.roster.inWorld().find((p) => p.name === 'Ulfgar')!.charId;
  const time = (server.world as unknown as { cells: { worldM7(): { time: { gameHour: number } } } }).cells.worldM7().time;
  server.api.world.advanceTime(((22 - time.gameHour) + 24) % 24);
  server.playerStore.update(charId, (d) => { Object.assign(d, { globals: { ...d.globals, PCWerewolf: 1 }, appearance: { ...d.appearance, isWerewolf: true } }, over); });
  c.inbox.events.length = 0;
  c.sendEvent('PlayerStatsDynamic', bars(0));
  c.sendEvent('PlayerDeath', { n: 1 });
  await c.waitUntil(() => c.inbox.events.some((e) => e.name === 'PlayerResurrect'), 'they stand up', 6000); // left in the list: the order counts
  const names = c.inbox.events.map((e) => e.name);
  return { server, c, charId, offset: c.inbox.events.find((e) => e.name === 'TimeOffset')?.value as Offset | undefined, names, doc: server.playerStore.getCached(charId)!, hour: time.gameHour,
    friend: friend.inbox.events.filter((e) => e.name === 'TimeOffset').length };
}

test('finding 2501: on a real server: told the morning before they stand up in town; the world and the friend keep their night', async (t) => {
  const r = await dies(t, { wolfDeathEndsNight: true });
  assert.deepEqual(r.offset && [r.offset.clock, r.offset.sky, r.offset.now], [8.25, 0, true]);
  assert.ok(r.names.indexOf('TimeOffset') < r.names.indexOf('PlayerResurrect'), r.names.join(' '));
  assert.equal(r.doc.timeOffsetHours, 8.25, 'kept, over a login too');
  assert.deepEqual([r.hour, r.friend], [22, 0]);
});

test('finding 2501: with days away behind them ([rules] offlineDays) it is their own next morning, not the world\'s', async (t) => {
  const r = await dies(t, { wolfDeathEndsNight: true, offlineDays: 'own' }, { awayHours: 240, timeOffsetHours: 3 }); // their clock: 1:00, ten days back
  assert.deepEqual(r.offset && [r.offset.clock, r.offset.now], [-240 + 3 + 5.25, true]);
  assert.equal(r.doc.awayHours, 240);
});

test('finding 2501: under the Ring of Hircine they are told the ring\'s hour, not the morning', async (t) => {
  const { appearance: _, ...works } = ringed({ usering: 5, hourcheck: 0.5, changetime: 1 }); // used at half past six in the evening
  const r = await dies(t, { wolfDeathEndsNight: true }, works);
  assert.deepEqual(r.offset && [r.offset.clock, r.offset.sky, r.offset.now], [2.75, 0, true]);
  assert.ok(r.names.indexOf('TimeOffset') < r.names.indexOf('PlayerResurrect'), r.names.join(' '));
  assert.deepEqual([r.doc.itemVars?.[RING]?.['usering'], r.hour, r.friend], [5, 22, 0], 'the ring\'s own script does the rest');
  assert.equal((await dies(t, {}, works)).offset, undefined, 'off by default');
});

/** Their page is gone, and `hours` of the world later there is a new one: what it is told of their clock. */
async function reloaded(t: { after(f: () => unknown): void }, r: { server: Awaited<ReturnType<typeof startServer>>; charId: string }, page: TestClient, hours = 0): Promise<{ page: TestClient; told: Offset }> {
  page.close();
  await page.waitUntil(() => !r.server.roster.inWorld().some((p) => p.charId === r.charId), 'gone').catch(() => undefined);
  if (hours > 0) r.server.api.world.advanceTime(hours);
  const next = await TestClient.connect(r.server.port);
  t.after(() => next.close());
  next.quietTurn = true;
  await next.joinExisting('Ulfgar');
  return { page: next, told: (await next.waitEvent('TimeOffset')).value as Offset };
}

// The seconds between the death and the change back: the page of then is gone, and with it the word that nobody is to see it.
for (const ring of [false, true]) test(`finding 2501: reloaded before they have turned back${ring ? ' from the ring\'s form' : ''}: the page that comes is told as well, until they are a man again`, async (t) => {
  const { appearance: _, ...works } = ringed({ usering: 5, hourcheck: 0.5, changetime: 1 });
  const { server, c, charId, offset } = await dies(t, { wolfDeathEndsNight: true }, ring ? works : {});
  let page = c;
  const reload = async (): Promise<Offset> => {
    const next = await reloaded(t, { server, charId }, page);
    page = next.page;
    return next.told;
  };
  for (const _again of [1, 2]) {
    const told = await reload();
    assert.deepEqual([told.clock, told.now], [offset!.clock, true]);
  }
  assert.equal(server.playerStore.getCached(charId)!.wolfEnded, true, 'kept until then');
  // The script has turned them back: a whole look, as the page sends it, without the wolf.
  page.sendEvent('PlayerAppearance', { race: 'nord', head: 'b_n_nord_m_head_01', hair: 'b_n_nord_m_hair_01', class: 'warrior', name: 'Ulfgar', isMale: true });
  await page.waitUntil(() => server.playerStore.getCached(charId)!.appearance!.isWerewolf !== true, 'a man');
  const told = await reload();
  assert.deepEqual([told.clock, told.now], [offset!.clock, undefined], 'the next change has its witnesses');
  assert.equal(server.playerStore.getCached(charId)!.wolfEnded, undefined);
});

// Half an hour of the player's time is most of a day: it is night for them again, and no page has turned them back meanwhile.
for (const [name, over, hours, clock] of [
  ['the next night: to its morning', {}, 16, 8.25 + 8], // 22:15 by their own clock
  ['the ring, past the hours in which its script looks: to its next hour', (({ appearance: _, ...works }) => works)(ringed({ usering: 5, hourcheck: 0.5, changetime: 1 })), 6, 2.75 + 18],
] as [string, Partial<PlayerDoc>, number, number][]) test(`finding 2501: back only much later, the wolf still: ${name}, and only once`, async (t) => {
  const r = await dies(t, { wolfDeathEndsNight: true }, over);
  const first = await reloaded(t, r, r.c, hours);
  assert.deepEqual([first.told.clock, first.told.now], [clock, true]);
  const second = await reloaded(t, r, first.page);
  assert.deepEqual([second.told.clock, second.told.now], [clock, true]);
  assert.equal(r.server.playerStore.getCached(r.charId)!.timeOffsetHours, clock);
});

test('finding 2501: back much later and the switch is off again: nobody\'s clock is moved', async (t) => {
  const r = await dies(t, {}, { wolfEnded: true, timeOffsetHours: 1 });
  assert.equal((await reloaded(t, r, r.c)).told.clock, 1);
});

test('finding 2501: off by default, and not where their clock is the shared sky', async (t) => {
  assert.equal(loadConfig(tmpDataDir()).rules.wolfDeathEndsNight, false);
  assert.equal((await dies(t, {})).offset, undefined);
  assert.equal((await dies(t, { wolfDeathEndsNight: true, restClock: 'sky' })).offset, undefined);
});

test('finding 2501: an older page, which would turn them back before the whole town, keeps its night', async (t) => {
  assert.equal((await dies(t, { wolfDeathEndsNight: true }, {}, false)).offset, undefined);
});

// What the town makes of it. The engine is not compiled here: the rule is (quietturn.hpp), inside setWerewolf's own order, which the next test holds.
const APP = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'openmw', 'apps', 'openmw'), RULE = join(APP, 'mwmp', 'quietturn.hpp');
const CXX = process.env.CXX ?? 'c++', noCxx = spawnSync(CXX, ['--version']).status !== 0;
const DRIVER = `#include "quietturn.hpp"
#include <cstdio>
using namespace std::chrono_literals;
struct Town { // a guard who raises alarms sees every change
    MWMP::QuietTurn mTurn; int mKnown = 0, mBounty = 0;
    void setWerewolf(bool wolf, MWMP::QuietTurn::Clock::time_point now) { if (mTurn.take(wolf, now)) return; mKnown = 1; mBounty += 1000; }
};
int main() {
    const auto t0 = MWMP::QuietTurn::Clock::now(); int bad = 0;
    const auto is = [&](const char* what, const Town& t, int known, int bounty) { if (t.mKnown != known || t.mBounty != bounty) { ++bad; std::printf("%s: known %d, bounty %d\\n", what, t.mKnown, t.mBounty); } };
    { Town t; t.mTurn.announce(t0); t.setWerewolf(false, t0 + 6s); is("the morning after a death", t, 0, 0); t.setWerewolf(true, t0 + 9s); is("the next change", t, 1, 1000); }
    { Town t; t.setWerewolf(false, t0); is("any other morning", t, 1, 1000); }
    { Town t; t.mTurn.announce(t0); t.setWerewolf(true, t0 + 6s); is("into the wolf", t, 1, 1000); t.setWerewolf(false, t0 + 7s); is("and back", t, 1, 2000); }
    { Town t; t.mTurn.announce(t0); t.setWerewolf(false, t0 + 121s); is("two minutes later", t, 1, 1000); }
    std::printf("%d wrong\\n", bad); return bad;
}
`;
test('finding 2501: turned back in front of the town they are no known werewolf and carry no bounty; seen at any other time they are', { skip: !existsSync(APP) || noCxx }, () => {
  const out = mkdtempSync(join(tmpdir(), 'omw-wolf-'));
  try {
    writeFileSync(join(out, 't.cpp'), DRIVER);
    const cc = spawnSync(CXX, ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', dirname(RULE), '-o', join(out, 't'), join(out, 't.cpp')], { encoding: 'utf8' });
    assert.equal(cc.status, 0, (cc.stderr || '').slice(0, 2000));
    const run = spawnSync(join(out, 't'), [], { encoding: 'utf8', timeout: 20_000 });
    assert.equal(run.stdout, '0 wrong\n');
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('finding 2501: nothing in setWerewolf that makes a known werewolf or a bounty runs before the question is asked', { skip: !existsSync(APP) }, () => {
  const cpp = readFileSync(join(APP, 'mwmechanics', 'mechanicsmanagerimp.cpp'), 'utf8'), from = cpp.indexOf('void MechanicsManager::setWerewolf(');
  const body = cpp.slice(from, cpp.indexOf('void MechanicsManager::applyWerewolfAcrobatics(', from)), asked = body.search(/if \(MWMP::takeQuietTurn\(werewolf\)\)\s*return;/);
  assert.ok(from > 0 && asked > 0, 'asked in setWerewolf');
  for (const what of ['sPCKnownWerewolf', 'setBounty(', 'sWerewolfAlarmMessage']) assert.ok(body.indexOf(what) > asked, `${what} comes after it`);
  assert.ok(body.lastIndexOf('setWerewolfOverlay(werewolf);') < asked, 'and after everything the form itself needs');
});
