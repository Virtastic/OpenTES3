// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1306: the world goes on while a story movie plays, so its character is out of harm's
// way until the movie is over. The page says one thing (MovieStart) and is silent after it (finding 734):
// whatever comes next ends the protection. The server knows which movie the story has for whom.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { Protection } from '../src/core/protection';
import { existsSync, readFileSync } from 'node:fs';
import { StoryMovies, MOVIES, MOVIE_MAX_MS, MOVIE_HOLD_MS, nightOf } from '../src/core/storymovie';
import type { PlayerDoc } from '../src/persist/playerstore';
import type { Player } from '../src/core/players';
import { TestClient, tmpDataDir } from './helpers';

const EVENING = { gameHour: 21.2, day: 3, month: 9, year: 427 };
const WOLF: Partial<PlayerDoc> = { globals: { PCWerewolf: 1 }, journal: { BM_Ceremony1: 10 } };

function rig(given: Record<string, Partial<PlayerDoc>>, over: { fighting?: number[]; down?: number[]; time?: typeof EVENING } = {}) {
  const docs = structuredClone(given);
  let now = 1_000_000, seq = 0;
  const timers = new Map<number, { at: number; fn: () => void }>();
  const setTimer = (fn: () => void, ms: number) => { timers.set(++seq, { at: now + ms, fn }); return seq; };
  const clearTimer = (t: unknown) => { timers.delete(t as number); };
  const sent: { id: number; ms: number; at: number }[] = [], pushes: number[] = [];
  const time = { ...EVENING, ...over.time };
  const protection = new Protection({ now: () => now, setTimer, clearTimer, ended: (id) => pushes.push(id) });
  const movies = new StoryMovies({
    setTimer, clearTimer, protection,
    doc: (c) => docs[c] as PlayerDoc | undefined,
    save: (c, seen) => { docs[c]!.movies = seen; },
    fighting: (p) => over.fighting?.includes(p.id) === true,
    down: (id) => over.down?.includes(id) === true,
    time: () => time,
    toPeers: (body) => sent.push({ ...body, at: now }),
    changed: () => pushes.push(0),
  });
  const player = (id: number, cellKey = '-20,22') => ({ id, name: `P${id}`, charId: `c${id}`, inWorld: true, cellKey }) as unknown as Player;
  const advance = (ms: number) => {
    const until = now + ms;
    for (;;) {
      const next = [...timers].filter(([, t]) => t.at <= until).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      timers.delete(next[0]); now = next[1].at; next[1].fn();
    }
    now = until;
  };
  return { movies, protection, player, advance, sent, pushes, docs, time, timers };
}

test('1306: hit during the movie: protected, the peers told before their hold runs out', () => {
  const r = rig({ c1: WOLF }), p = r.player(1);
  r.movies.start(p, 'bm_werewolf1.bik');
  assert.equal(r.protection.is(1), true);
  r.advance(45_000);
  assert.equal(r.protection.is(1), true);
  const gaps = r.sent.slice(1).map((s, i) => s.at - r.sent[i]!.at);
  assert.ok(gaps.length >= 3 && gaps.every((g) => g < MOVIE_HOLD_MS / 2), `said again every ${gaps.join(', ')} ms`);
  assert.ok(r.sent.every((s) => s.ms > 0 && s.ms <= MOVIE_HOLD_MS));
});

test('1306: nobody who is fighting, down, or already protected', () => {
  for (const over of [{ fighting: [1] }, { down: [1] }]) {
    const r = rig({ c1: WOLF }, over);
    r.movies.start(r.player(1), 'bm_werewolf1.bik');
    assert.equal(r.protection.is(1), false, JSON.stringify(over));
    assert.equal(r.sent.length, 0);
  }
  const r = rig({ c1: WOLF });
  r.protection.protect(1, 3000); // a friend's revive, a second ago
  r.movies.start(r.player(1), 'bm_werewolf1.bik');
  r.advance(3001);
  assert.equal(r.protection.is(1), false, 'the revive\'s own window, not a longer one');
});

test('1306: two minutes at the most, and that movie is spent', () => {
  const r = rig({ c1: WOLF }), p = r.player(1);
  r.movies.start(p, 'bm_werewolf1.bik');
  r.advance(MOVIE_MAX_MS - 1);
  assert.equal(r.protection.is(1), true);
  r.advance(2);
  assert.equal(r.protection.is(1), false);
  assert.equal(r.sent.at(-1)!.ms, 0, 'the peers are told it is over');
  assert.equal(r.timers.size, 0);
  r.movies.start(p, 'bm_werewolf1.bik');
  assert.equal(r.protection.is(1), false);
});

test('1306: skipped: the next frame of the page ends it, and the peers\' pair table is asked again', () => {
  const r = rig({ c1: WOLF }), p = r.player(1);
  r.movies.start(p, 'bm_werewolf1.bik');
  r.pushes.length = 0;
  r.movies.heard(p);
  assert.equal(r.protection.is(1), false);
  assert.equal(r.sent.at(-1)!.ms, 0);
  assert.ok(r.pushes.includes(1));
  r.movies.start(p, 'bm_werewolf1.bik');
  assert.equal(r.protection.is(1), false, 'seen: a second claim is worth nothing');
});

test('1306: the page closed in the middle: over at once, and the scene that plays again (734) is protected again, not for ever', () => {
  const r = rig({ c1: WOLF });
  for (let i = 0; i < 3; i++) {
    const p = r.player(10 + i); (p as { charId: string }).charId = 'c1';
    r.movies.start(p, 'bm_werewolf1.bik');
    assert.equal(r.protection.is(p.id), true, `time ${i + 1}`);
    r.movies.left(p.id);
    assert.equal(r.protection.is(p.id), false);
    assert.equal(r.sent.at(-1)!.ms, 0);
  }
  const p = r.player(20); (p as { charId: string }).charId = 'c1';
  r.movies.start(p, 'bm_werewolf1.bik');
  assert.equal(r.protection.is(20), false);
});

test('1306: a claim the story does not have is worth nothing', () => {
  const claims: [Partial<PlayerDoc>, string, string?][] = [
    [{}, 'bm_werewolf1.bik'], // no lycanthrope
    [{}, 'bm_werewolf2.bik'],
    [{ globals: { PCWerewolf: -2 } }, 'bm_werewolf2.bik'], // the Ring of Hircine, at will
    [{ globals: { PCWerewolf: -1 } }, 'bm_werewolf1.bik'], // cured
    [WOLF, 'mw_logo.bik'], [WOLF, 'mw_intro.bik'], [WOLF, 'constructor'], [WOLF, ''],
    [{ journal: { C3_DestroyDagoth: 10 } }, 'mw_end.bik'], [{ journal: { C3_DestroyDagoth: 50 } }, 'mw_end.bik'],
    [{ journal: { A2_6_Incarnate: 10 } }, 'mw_cavern.bik', '0,0'], [{ journal: { A2_6_Incarnate: 50 } }, 'mw_cavern.bik', 'Cavern of the Incarnate'],
    [{ journal: { BM_WildHunt: 100 } }, 'bm_endgame.bik'], [{ journal: { BM_WildHunt: 90 } }, 'bm_endgame.bik'], // 100: the viewing ring
    [{ globals: { PCWerewolf: 1 }, journal: { BM_Ceremony2: 100 } }, 'bm_ceremony2.bik'],
  ];
  for (const [doc, video, cell] of claims) {
    const r = rig({ c1: { ...doc } });
    r.movies.start(r.player(1, cell), video);
    assert.equal(r.protection.is(1), false, `${video} ${JSON.stringify(doc)}`);
    assert.equal(r.docs.c1!.movies, undefined, 'and nothing is written for it');
  }
});

test('1306: every movie the story has, at the stage it has it', () => {
  const has: [Partial<PlayerDoc>, string, string?][] = [
    [{ journal: { C3_DestroyDagoth: 20 } }, 'mw_end.bik'], [{}, 'mw_cavern.bik', 'Cavern of the Incarnate'],
    [WOLF, 'bm_werewolf1.bik'], [WOLF, 'bm_werewolf2.bik'], [{ globals: { pcwerewolf: 1 } }, 'bm_ceremony1.bik'],
    [{ globals: { PCWerewolf: 1 }, journal: { BM_Ceremony2: 50 } }, 'bm_ceremony2.bik'],
    [{ globals: { PCWerewolf: 1 }, journal: { BM_Ceremony2: 100 } }, 'bm_bearhunt1.bik'],
    [{ globals: { PCWerewolf: 1 }, journal: { BM_BearHunt2: 50 } }, 'bm_bearhunt2.bik'],
    [{ globals: { PCWerewolf: 1 }, journal: { BM_BearHunt2: 100 } }, 'bm_frostgiant1.bik'],
    [{ globals: { PCWerewolf: 1 }, journal: { BM_FrostGiant2: 70 } }, 'bm_frostgiant2.bik'],
    [{ globals: { PCWerewolf: 1 }, journal: { BM_FrostGiant2: 100 } }, 'bm_wereend.bik'],
    [{ journal: { bm_wildhunt: 92 } }, 'BM_EndGame.bik'],
  ];
  for (const [doc, video, cell] of has) {
    const r = rig({ c1: { ...doc } });
    r.movies.start(r.player(1, cell), video);
    assert.equal(r.protection.is(1), true, `${video} ${JSON.stringify(doc)}`);
  }
});

const MW = process.env.OMW_MWDATA ?? new URL('../../play/mwdata', import.meta.url).pathname;
const retail = ['Morrowind', 'Tribunal', 'Bloodmoon'].map((f) => `${MW}/${f}.esm`);
test('1306: the list is every movie the retail scripts and dialogue play, and no other', { skip: retail.every((f) => existsSync(f)) ? false : 'no retail data' }, () => {
  const plays = new Map<string, Set<string>>();
  for (const f of retail) {
    let script = '?';
    for (const line of readFileSync(f, 'latin1').split(/\r?\n/)) {
      script = /\bbegin\s+"?([\w ]+?)"?\s*(;.*)?$/i.exec(line)?.[1]?.toLowerCase() ?? script;
      for (const m of line.replace(/;.*/, '').matchAll(/playbink[\s,]+"([^"]+)"/gi)) plays.set(m[1]!.toLowerCase(), (plays.get(m[1]!.toLowerCase()) ?? new Set()).add(script));
    }
  }
  assert.deepEqual([...plays.keys()].sort(), [...MOVIES.keys()].sort());
  const ring = [...plays].filter(([, by]) => by.has('hircineringscript')).map(([m]) => m);
  assert.deepEqual(ring, [...MOVIES].filter(([, m]) => m.nightly).map(([m]) => m), 'what a player can call up is counted by the night');
});

test('1306: the nightly change: once a night, by the character\'s own clock, and only at night', () => {
  const r = rig({ c1: WOLF }), p = r.player(1);
  const plays = () => { r.movies.start(p, 'bm_werewolf2.bik'); const is = r.protection.is(1); r.movies.heard(p); return is; };
  assert.equal(plays(), true);
  assert.equal(plays(), false, 'the ring, the same night');
  Object.assign(r.time, { gameHour: 3, day: 4 });
  assert.equal(plays(), false, 'after midnight is the same night');
  Object.assign(r.time, { gameHour: 12 });
  assert.equal(plays(), false, 'by day no wolf changes of itself');
  Object.assign(r.time, { gameHour: 21 });
  assert.equal(plays(), true, 'the next night');
  assert.equal(nightOf({ ...EVENING, gameHour: 14 }, 8), nightOf({ ...EVENING, gameHour: 22 }, 0), 'eight hours of rest count');
});

test('1306: over the wire: no arrest reaches them, the friend beside them is nobody\'s concern, one ping ends it', async (t) => {
  const PASS = 'peer-secret-movie', GUARD = { __refnum: { index: 300, contentFile: 0 } };
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(t), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PASS }, limits: { maxConnsPerIp: 16 } } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PASS);
  t.after(() => peer.close());
  const enter = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    const w = (await c.joinAsNew(name)).welcome;
    c.playerId = w['playerId'] as number;
    await c.waitEvent('PlayerList');
    c.sendCellChange('0,0', 0, 0, 0);
    await c.waitEvent('PlayerCellChange', (v) => (v as { id?: number }).id === c.playerId);
    return { c, charId: String(w['characterId']) };
  };
  const a = await enter('Watcher'), b = await enter('Beside');
  const told = (id: number, over: boolean) => peer.waitEvent('AvatarProtect', (v) => (v as { id: number }).id === id && ((v as { ms: number }).ms === 0) === over);
  server.playerStore.update(a.charId, (doc) => { doc.journal = { ...doc.journal, C3_DestroyDagoth: 20 }; }, 'now');

  b.c.sendJson({ t: 'MovieStart', video: 'mw_end.bik' }); // a false claim: refused, and the session goes on
  a.c.sendJson({ t: 'MovieStart', video: 'mw_end.bik' });
  await told(a.c.playerId, false);
  assert.ok(!peer.inbox.events.some((e) => e.name === 'AvatarProtect' && (e.value as { id: number }).id === b.c.playerId));
  for (const p of [a, b]) server.roster.get(p.c.playerId!)!.bounty = 40; // finding 1864: an arrest is for somebody who owes
  peer.sendEvent('PlayerArrest', { id: a.c.playerId, guard: GUARD });
  peer.sendEvent('PlayerArrest', { id: b.c.playerId, guard: GUARD });
  await b.c.waitEvent('PlayerArrest');
  assert.ok(!a.c.inbox.events.some((e) => e.name === 'PlayerArrest'), 'arrested during the movie');

  a.c.sendJson({ t: 'SessionPing', clientTime: 1 });
  await told(a.c.playerId, true);
  peer.sendEvent('PlayerArrest', { id: a.c.playerId, guard: GUARD });
  await a.c.waitEvent('PlayerArrest');

  server.playerStore.update(b.charId, (doc) => { doc.journal = { ...doc.journal, C3_DestroyDagoth: 20 }; }, 'now');
  b.c.sendJson({ t: 'MovieStart', video: 'mw_end.bik' });
  await told(b.c.playerId, false);
  b.c.close();
  await told(b.c.playerId, true); // the page closed in the middle
});
