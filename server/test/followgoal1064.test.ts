// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1064: A FOLLOW CAN HAVE AN END ("AiFollow player 0 x y z", AiFollowCell). Assaba-Bentus is told to follow to a
// place, and her script waits for "she has arrived", which only the engine's own rule can say. The page's claim named the player and
// no place, so on the simulator she followed for good and never arrived. Here: a copy of an NPC a quest names, and one nobody names.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { questWorld, R, settle } from './questmpworld';
import { groupWorld, until, contentRef, eventsOf, GROUP_CELL, type Body } from './partygroup';

const CELL = '10,-1', HERMIT = 777, HIRED = 778;
const SHRINE = { x: 85344, y: -3536, z: 640, duration: 0, follow: true };
const YURT = { x: -33, y: 366, z: -252, duration: 0, follow: true, cell: "zainab camp, ashkhan's yurt" };
type Row = { follow?: number; phase: string; escort?: Record<string, unknown> };

async function world(t: Parameters<typeof questWorld>[0], dataDir?: string, peerName?: string) {
  const w = await questWorld(t, { [HERMIT]: 'the hermit' }, { cell: CELL, ...(dataDir ? { dataDir, peerName } : {}),
    config: { sharing: { scriptClasses: false }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } } });
  const a = await w.join('Walker', dataDir !== undefined);
  const rows = (): Row[] => w.peer.inbox.events.filter((e) => e.name === 'WorldCellState').flatMap((e) => ((e.value as { variants?: Row[] } | undefined)?.variants ?? []));
  /** His line, and what the page then says about its copy. */
  const line = async (n: number, escort?: object): Promise<void> => {
    a.c.sendEvent('DialogueLock', { cellKey: CELL, ref: R(n), want: true }); await settle(300);
    a.c.sendEvent('DialogueLock', { cellKey: CELL, ref: R(n), want: false });
    a.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(n), follow: a.id, ...(escort ? { escort: escort as never } : {}) }); await settle(500);
  };
  return { w, a, rows, line };
}

test('finding 1064: the simulator hears where the walk ends, and the script hears that it did', async (t) => {
  const { w, a, rows, line } = await world(t);
  await line(HERMIT, SHRINE);
  const row = rows().at(-1);
  assert.equal(row?.follow, a.id, 'his copy follows this player');
  assert.deepEqual(row?.escort, SHRINE, 'to the shrine, walking behind (nobody is led)');
  const epoch = w.server.world['authority'].currentEpoch(CELL)!;
  w.peer.sendEvent('ActorAI', { cellKey: CELL, epoch, ref: R(HERMIT), vphase: row!.phase, done: true, pkg: 3 }); await settle(300);
  const done = a.c.inbox.events.filter((e) => e.name === 'ActorAI').map((e) => e.value as Body).find((e) => e['done'] === true);
  assert.equal(done?.['pkg'], 3, 'done, and what was: a Follow');
  await line(HERMIT, YURT);
  assert.deepEqual(rows().at(-1)?.escort, YURT, 'sent on into a room');
  await line(HERMIT);
  assert.equal(rows().at(-1)?.follow, a.id);
  assert.equal(rows().at(-1)?.escort, undefined, '"follow me", and no place: for good');
});

test('finding 1064: one whom no quest names (a shared follower): the same, also for the next simulator', async (t) => {
  const { w, a, line } = await world(t);
  await line(HIRED, SHRINE);
  const says = w.peer.inbox.events.filter((e) => e.name === 'ActorAI').map((e) => e.value as Body).filter((e) => e['follow'] === a.id);
  assert.deepEqual(says.at(-1)?.['escort'], SHRINE);
  await line(HIRED, { ...SHRINE, more: 'x'.repeat(50) });
  const again = w.peer.inbox.events.filter((e) => e.name === 'ActorAI').map((e) => e.value as Body).filter((e) => e['follow'] === a.id);
  assert.equal(again.length, says.length + 1);
  assert.deepEqual(again.at(-1)?.['escort'], SHRINE, 'only what was checked goes on');
  const doc = await w.server.world['cells'].get(CELL);
  assert.deepEqual(Object.values(doc.follows ?? {}).map((f) => f.followTo), [SHRINE], 'and is kept with the claim');
});

// The records outlive a rollback. A server from before finding 1064 knows `escortTo` and `escort` only, and starts an AiEscort for whatever has an x there.
test('finding 1064: what a walk with an end leaves in the records is a plain follow to an older server, and the end again after a restart of this one', async (t) => {
  const { w, a, line } = await world(t);
  for (const end of [YURT, SHRINE]) {
    for (const n of [HERMIT, HIRED]) await line(n, end);
    const waits = Object.values(w.server.playerStore.getCached(a.charId)?.escortWaits ?? {}) as unknown as Body[];
    const follows = Object.values((await w.server.world['cells'].get(CELL)).follows ?? {}) as unknown as Body[];
    assert.deepEqual([waits.length, follows.length], [1, 1]);
    assert.deepEqual([waits[0]!['escortTo'], follows[0]!['escort']], [undefined, undefined], 'nobody is led anywhere there');
    assert.deepEqual([waits[0]!['followTo'], follows[0]!['followTo']], [end, end]);
  }
  await line(HIRED, { x: 7000, y: 5000, z: 10, duration: 0 });
  assert.deepEqual(Object.values((await w.server.world['cells'].get(CELL)).follows ?? {}).map((f) => [f.escort, f.followTo]), [[{ x: 7000, y: 5000, z: 10, duration: 0 }, undefined]], 'an AiEscort as ever');
  await line(HIRED, SHRINE);
  await w.close();
  const next = await world(t, w.dataDir, 'nextpeer');
  await until(() => next.rows().some((r) => r.follow === next.a.id && r.escort !== undefined), 'the hermit walks on', 20_000);
  assert.deepEqual(next.rows().filter((r) => r.follow === next.a.id).at(-1)?.escort, SHRINE);
  const said = () => next.w.peer.inbox.events.filter((e) => e.name === 'ActorAI').map((e) => e.value as Body).filter((e) => e['follow'] === next.a.id);
  await until(() => said().length > 0, 'and so does the other one', 20_000);
  assert.deepEqual(said().at(-1)?.['escort'], SHRINE);
});

test('finding 1064: a claim that names no place anybody can stand in starts no walk there', async (t) => {
  const { w, a, line } = await world(t);
  for (const bad of [{ ...SHRINE, x: 9e9 }, { ...SHRINE, cell: 'x'.repeat(200) }, { ...SHRINE, cell: 5 }, { x: 0, y: 0, z: 0, duration: 0, follow: true }]) await line(HIRED, bad);
  assert.equal(w.peer.inbox.events.filter((e) => e.name === 'ActorAI' && (e.value as Body)['follow'] === a.id).length, 0);
});

test('finding 1064: the same from a script the page runs (AiFollow, AiFollowCell)', async (t) => {
  const w = await groupWorld(t, { sharing: { scriptClasses: true } }, { [GROUP_CELL]: { 'c:50:0': { id: 'the hermit' } } }, { 'actor-homes.json': { [GROUP_CELL]: { 'c:50:0': 1 } } });
  w.server.world.acceptScriptOrders = true;
  const f = await w.join('Avis');
  const order = (args: object) => f.c.sendEvent('ScriptEffect', { kind: 'ai', cellKey: GROUP_CELL, ref: contentRef(50), script: 'assabascript', args: { package: 'follow', target: 'player', order: true, ...args } as never });
  const goal = () => w.server.world.variants.inCell(GROUP_CELL).find((v) => v.follow === f.id)?.escortTo;
  order({ x: 7000, y: 5000, z: 10 });
  await until(() => goal() !== undefined, 'the copy follows to a place', 6000);
  assert.deepEqual(goal(), { x: 7000, y: 5000, z: 10, duration: 0, follow: true });
  order({ x: 22, y: 19, z: 5, destCellKey: "balmora, vorar helas' house" });
  await until(() => goal()?.cell !== undefined, 'and then into a room', 6000);
  assert.equal(eventsOf(f.c, 'ScriptOrderRefused').length, 0);
});

const HPP = join(process.cwd(), '..', 'openmw', 'apps', 'openmw', 'mwmp');
const skip = !existsSync(HPP) ? 'openmw/ is not part of the server image' : spawnSync('g++', ['--version'], { stdio: 'ignore' }).status !== 0 ? 'no host g++' : false;
test('finding 1064: "which package?" is answered with the one that has just ended, for one run of the script', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'done-'));
  try {
    writeFileSync(join(dir, 't.cpp'), `
#include "donepackage.hpp"
#include <cstdio>
int main() {
  MWMP::DonePackage d{ 3 };
  std::printf("%d ", d.read(3, false, 7));  // on the way: what the holder says
  std::printf("%d ", d.read(-1, true, 8));  // arrived, and the holder already says "none"
  std::printf("%d ", d.read(-1, true, 8));  // the same run asks again
  std::printf("%d ", d.read(-1, true, 9));  // the next run: over, as in the original's next frame
  MWMP::DonePackage old{};
  std::printf("%d\\n", old.read(-1, true, 9)); // a holder that does not say which
}`);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', HPP, join(dir, 't.cpp'), '-o', join(dir, 't')], { stdio: ['ignore', 'pipe', 'pipe'] });
    assert.equal(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim(), '3 3 3 -1 -1');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// OT3-3620 (s2432 on d89ed4280): Huleeya's hour of standing about ended while both friends were in the room; then he began to
// follow one of them, and a second later the other's page wrote the arrival.
const AI = join(HPP, '..', 'mwscript', 'aiextensions.cpp');
test('OT3-3620: a "done" from before a walk does not end the walk', { skip }, () => {
  const dir = mkdtempSync(join(tmpdir(), 'done-'));
  try {
    writeFileSync(join(dir, 't.cpp'), `
#include "donepackage.hpp"
#include <cstdio>
// A follow script's run: "is it following, and if so, is it done?"
static int follow(MWMP::DonePackage& d, int said, bool flag, unsigned long run) {
  return d.read(said, flag, run) == 3 && d.over(flag, run);
}
static void say(int x) { std::printf("%d", x); } // one at a time: the order of a call's arguments is the compiler's
int main() {
  MWMP::DonePackage a{ 0 }; // the hour is over; the script runs on
  say(follow(a, 0, true, 1));
  a.changed(0, 3); // he follows the leader
  say(follow(a, 3, true, 2)); say(follow(a, 3, true, 3));
  std::printf(" ");
  MWMP::DonePackage b{ 0 }; // both words in one frame
  b.changed(0, 3);
  say(follow(b, 3, true, 1)); say(follow(b, 3, true, 2));
  std::printf(" ");
  MWMP::DonePackage c{ 3 }; // a real arrival, and he stands about again
  c.changed(3, 0);
  say(follow(c, 0, true, 1)); say(follow(c, 0, true, 2));
  c.changed(0, 3); // a second walk
  say(follow(c, 3, true, 3));
  std::printf(" ");
  MWMP::DonePackage e{ 1 }; // a script that asks "done?" alone, late: heard, also with the next walk begun, once
  e.changed(1, -1);
  say(e.over(true, 1)); say(e.over(true, 2));
  e.changed(-1, 1);
  say(e.over(true, 3)); say(e.over(true, 3)); say(e.over(true, 4));
}`);
    execFileSync('g++', ['-std=c++20', '-Wall', '-Wextra', '-Werror', '-I', HPP, join(dir, 't.cpp'), '-o', join(dir, 't')], { stdio: ['ignore', 'pipe', 'pipe'] });
    assert.equal(execFileSync(join(dir, 't'), { encoding: 'utf8' }).trim(), '000 00 100 11110');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
test('OT3-3620: the engine asks that rule, and tells it of every change of package', { skip }, () => {
  const ai = readFileSync(AI, 'utf8'), puppets = readFileSync(join(HPP, 'puppets.cpp'), 'utf8');
  const body = (s: string, from: string, to: string): string => { const i = s.indexOf(from); assert.ok(i >= 0, from); return s.slice(i, s.indexOf(to, i)); };
  assert.match(body(ai, 'class OpGetAiPackageDone', 'runtime.push'), /isPuppet\([\s\S]*puppetDoneAsRead\(/);
  const set = body(puppets, 'void setPuppetAiState(', '\n    }\n');
  assert.match(set, /changed\(state\.mPackage, package\)[\s\S]*state\.mPackage = package/, 'compared before it is overwritten');
  assert.match(body(puppets, 'void setPuppetDonePackage(', '\n    }\n'), /changed\(package, it->second\.mPackage\)/, 'both words in one frame: "done" is written last');
  assert.doesNotMatch(body(puppets, 'void setPuppet(', '\n    }\n'), /puppetDone\(\)\.erase/, 'the flag stays on the actor, so what it was about stays too');
});
