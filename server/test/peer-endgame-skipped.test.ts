// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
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
