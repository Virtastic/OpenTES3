// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-901: WITH SCRIPT CLASSES OFF THE SIM PEER NEVER RUNS THE HEART CHAMBER'S ENDING.
// DagothDoorDetector (Morrowind.esm, the two "dagoth destroy detector" buckets in Akulakhan's
// Chamber) starts EndGame when HeartDestroyed is 1 and "GetDistance Player" < 1200. On the peer
// HeartDestroyed is the destroying character's value (quests.ts notePeerStory) and "Player" is
// the nearest avatar (transformationextensions.cpp), so any avatar by a bucket started EndGame
// there, and its SetHealth 0 killed the shared Dagoth Ur and the seven ash vampires. The default
// [sharing] peerClientScripts now names both scripts: the peer gets them as client-class and
// skips them; clients run every script as before. LorkhanHeart and DagothUrCreature2 (HitOnMe,
// the HeartDestroyed health cap) must stay on the peer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../src/config';
import { peerOnlyScriptClasses } from '../src/core/content-table';
import { tmpDataDir } from './helpers';

// The scanner's classes for the chamber's scripts (script-classes.json on retail: all client).
const TABLE = {
  world: ['startup'],
  client: ['DagothDoorDetector', 'EndGame', 'LorkhanHeart', 'DagothUrCreature2', 'DagothUrCreature1', 'Strong1'],
  both: ['ambient_bird'],
};

test('OT3-901: the default peerClientScripts names DagothDoorDetector and EndGame, and keeps strong*', (t) => {
  const cfg = loadConfig(tmpDataDir(t));
  const pats = cfg.sharing.peerClientScripts.map((p) => p.toLowerCase());
  assert.ok(pats.includes('dagothdoordetector'), `default peerClientScripts ${JSON.stringify(pats)}`);
  assert.ok(pats.includes('endgame'), `default peerClientScripts ${JSON.stringify(pats)}`);
  assert.ok(pats.includes('strong*'), 'OT3-350 is unchanged');
});

test('OT3-901: with the default list the peer skips the ending and still runs the Heart and Dagoth Ur', (t) => {
  const cfg = loadConfig(tmpDataDir(t));
  const out = peerOnlyScriptClasses(TABLE, cfg.sharing.peerClientScripts)!;
  assert.ok(out, 'the peer gets a table');
  const client = out.client.map((s) => s.toLowerCase()).sort();
  assert.deepEqual(client, ['dagothdoordetector', 'endgame', 'strong1']);
  const both = new Set(out.both.map((s) => s.toLowerCase()));
  for (const id of ['lorkhanheart', 'dagothurcreature2', 'dagothurcreature1', 'startup', 'ambient_bird']) {
    assert.ok(both.has(id), `${id} still runs on the peer`);
  }
  assert.deepEqual(out.world, []);
});

// OT3-1063 (finding 037): dreamerWorkerScript (Morrowind.esm, the three "dreamer worker" in
// Akulakhan's Chamber) says SetHealth 0 when HeartDestroyed == 1 or GetDeadCount "dagoth_ur_2" > 0.
// On the peer HeartDestroyed is the destroying character's (notePeerStory) and GetDeadCount is
// the world's tally, so one character's Heart, or anyone's kill of Dagoth Ur, killed the shared
// workers for a friend still on the way in and for every later player. Each client runs its own.
test('finding 037: the default list names dreamerWorkerScript; the peer skips it, the Heart stays', (t) => {
  const cfg = loadConfig(tmpDataDir(t));
  const pats = cfg.sharing.peerClientScripts.map((p) => p.toLowerCase());
  assert.ok(pats.includes('dreamerworkerscript'), `default peerClientScripts ${JSON.stringify(pats)}`);
  const out = peerOnlyScriptClasses({ ...TABLE, client: [...TABLE.client, 'dreamerWorkerScript'] }, cfg.sharing.peerClientScripts)!;
  assert.ok(out.client.map((s) => s.toLowerCase()).includes('dreamerworkerscript'), 'client-class on the peer: skipped');
  assert.ok(new Set(out.both.map((s) => s.toLowerCase())).has('lorkhanheart'), 'the Heart still runs on the peer');
});
