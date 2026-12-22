// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: MANY CHARACTERS AT ONE QUEST, ANYTHING IN ANY ORDER, ON THE REAL SERVER. Four strangers stand
// in one room with the same NPCs. In each round every one of them does one thing at the same moment: a
// quest effect of theirs (show, hide, give, set down), a blow, a kill, "follow me", "wait here", a relog.
// After each round everybody must have what their own game would show them: on their record, on their
// screen, and as exactly one body on the sim peer in their phase, at the place their quest put it.
// QMP_SEEDS=1,2,3 runs other seeds, QMP_ROUNDS=14 longer ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';
import { WorldState } from '../src/core/worldstate';
import { applyViewerFacts, type CellFacts } from '../src/phase/facts';
import { itemsOf } from '../src/phase/layers';

const NPCS = [80, 81, 82, 83]; // the last two are brought in by a quest: their own scripts hide them
const HIDDEN = new Set([82, 83]);
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
interface Solo { on: boolean; dead: boolean; x?: number; items: Record<string, number>; fight: boolean; walk: boolean }
type Op = 'on' | 'off' | 'give' | 'place' | 'hit' | 'kill' | 'follow' | 'wait';

const SPOTS = [4200, 4300, 4400];
const can = (s: Solo, op: Op): boolean => {
  if (s.dead) return false;
  if (op === 'on') return !s.on;
  if (op === 'give') return true;
  if (!s.on) return false;
  if (op === 'follow') return !s.walk && !s.fight;
  if (op === 'wait') return s.walk;
  return !s.walk || op === 'off'; // set down or struck on a walk: the walk's own tests
};

async function mix(t: test.TestContext, seed0: number, rounds: number): Promise<void> {
  let seed = seed0;
  const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const w = await questWorld(t, Object.fromEntries(NPCS.map((i) => [i, `npc${i}`])),
    { tables: { 'actor-homes.json': { [CELL]: Object.fromEntries(NPCS.map((i) => [`c:${i}:0`, 1])) } },
      config: { limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 10_000 } } });
  const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(CELL);
  for (const i of HIDDEN) (doc.enabled ??= {})[K(i)] = false;
  // The simulator stands up what it is asked to.
  let seen = 0;
  const answer = setInterval(() => {
    const asked = evs(w.peer, 'ActorRevive');
    for (const b of asked.slice(seen)) if (b['vphase'] === undefined) w.peer.sendEvent('ActorRevive', { ...b, epoch: w.epoch } as never);
    seen = asked.length;
  }, 40);
  t.after(() => clearInterval(answer));

  // The bodies the simulator holds (variants.lua applyCellState and rehome): slot -> number of the body.
  const bodies = new Map<string, number>();
  let made = 0, read = 0;
  const follow = (): void => {
    for (const e of w.peer.inbox.events.slice(read)) {
      const v = e.value as Body;
      if (e.name === 'VariantRehome') {
        const from = `${v['ref']}|${v['phase']}`, b = bodies.get(from);
        if (b !== undefined) { bodies.delete(from); bodies.set(`${v['ref']}|${v['toPhase']}`, b); }
      } else if (e.name === 'WorldCellState' && v['cellKey'] === CELL) {
        const want = new Set(((v['variants'] as Body[] | undefined) ?? []).map((x) => `${x['ref']}|${x['phase']}`));
        for (const k of [...bodies.keys()]) if (!want.has(k)) bodies.delete(k);
        for (const k of want) if (!bodies.has(k)) bodies.set(k, ++made);
      }
    }
    read = w.peer.inbox.events.length;
  };
  const held = new Map<string, number>(); // who|npc -> the body they walk with or fight
  // Away while the server's 2 s pass runs, their walk goes on as a new one (finding 741) and their fight is
  // over: no body is theirs to keep until they are settled again, or strike anew.
  const back = new Set<number>(), dropped = new Set<string>();

  const names = ['Ada', 'Bo', 'Cy', 'Dee'];
  const join = async (n: string, again = false): Promise<Who> => {
    const p = await w.join(n, again);
    w.server.roster.get(p.id)!.inChargen = false; // a test character is never through its creation
    return p;
  };
  const who: Who[] = [];
  for (const n of names) who.push(await join(n));
  const solo = names.map(() => new Map<number, Solo>(NPCS.map((i) => [i, { on: !HIDDEN.has(i), dead: false, items: {}, fight: false, walk: false }])));
  const phase = (p: Who): string | undefined => w.server.world.playerPhaseKey?.(p.charId, CELL);
  let deaths = 0, gifts = 0;

  const act = async (n: number, i: number, op: Op, x: number): Promise<void> => {
    const p = who[n]!, s = solo[n]!.get(i)!, ref = R(i), script = `@dialogue:npc${i}`;
    if (op === 'on' || op === 'off') {
      p.c.sendEvent('ObjectEnabled', { ref, cellKey: CELL, enabled: op === 'on', script });
      Object.assign(s, op === 'on' ? { on: true } : { on: false, fight: false, walk: false });
    } else if (op === 'give') {
      p.c.sendEvent('ScriptEffect', { ref, cellKey: CELL, kind: 'additem', args: { item: `letter${++gifts}`, count: 1 }, script });
      s.items = { ...s.items, [`letter${gifts}`]: 1 };
    } else if (op === 'place') {
      p.c.sendEvent('ActorAI', { ref, cellKey: CELL, epoch: w.epoch, position: { x, y: 4300, z: 10, rotZ: 0 } });
      p.c.sendEvent('ScriptEffect', { ref, cellKey: CELL, kind: 'move', args: { x, y: 4300, z: 10, rotZ: 0 }, script });
      s.x = x;
    } else if (op === 'follow' || op === 'wait') {
      p.c.sendEvent('DialogueLock', { ref, cellKey: CELL, want: true });
      await settle(60);
      p.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref, ...(op === 'follow' ? { follow: p.id } : {}) });
      await settle(60);
      p.c.sendEvent('DialogueLock', { ref, cellKey: CELL, want: false });
      s.walk = op === 'follow';
    } else {
      // The simulator: the blow lands on the copy of their phase, or on the NPC only their quest shows;
      // the one everybody sees is asked for a private fight first.
      const copy = () => { const k = phase(p) ?? 'base'; return w.server.world.variants.get(CELL, K(i), k)?.state === 'live' ? k : undefined; };
      if (!copy() && !HIDDEN.has(i)) { assert.equal(await w.blow(p, i), 'forked', `${p.name}'s blow on npc${i}`); await settle(60); }
      const k = copy(), at = { ref, cellKey: CELL, epoch: w.epoch, ...(k ? { vphase: k } : {}) };
      w.peer.sendEvent('ActorHitBy', { ...at, by: p.id });
      w.peer.sendEvent('ActorAI', { ...at, combat: p.id });
      s.fight = true;
      dropped.delete(`${n}|${i}`);
      if (op === 'kill') {
        w.peer.sendEvent('ActorDeath', { ...at, deathNo: ++deaths, killedRecordId: `npc${i}`, hitters: [p.id] });
        Object.assign(s, { dead: true, fight: false });
      }
    }
  };

  const say = (x: { on: boolean; dead: boolean; x?: number | undefined; items: Record<string, number> }): string =>
    (x.dead ? 'dead' : `${x.on ? `stands at ${x.x ?? 'home'}` : 'hidden'} with ${Object.keys(x.items).sort().join('+') || 'nothing'}`);
  /** With another opponent of a private fight still standing, the death is written down when the fight ends (fork.ts). */
  const fell = (p: Who, i: number): boolean => { const k = phase(p); return k !== undefined && w.server.world.variants.get(CELL, K(i), k)?.state === 'dead'; };
  const record = (p: Who, i: number): string => {
    const facts = w.server.playerStore.getCached(p.charId)?.facts?.[CELL] as CellFacts | undefined;
    const body: Body = { enabled: [], disabled: HIDDEN.has(i) ? [K(i)] : [], deaths: [], moved: {}, locks: {}, containers: {}, doors: {} };
    applyViewerFacts(CELL, body, facts);
    return say({ on: !(body['disabled'] as string[]).includes(K(i)), dead: facts?.[K(i)]?.t === 'dead' || fell(p, i), x: (body['moved'] as Record<string, { x: number }>)[K(i)]?.x, items: itemsOf(facts?.[K(i)]) ?? {} });
  };
  /** The place the one everybody sees was last sent to: in a fight on an NPC only quests show, that one is moved. */
  const ordered = (i: number): Body | undefined => evs(w.peer, 'ActorAI').filter((b) => b['position'] && b['vphase'] === undefined && JSON.stringify(b['ref']) === JSON.stringify(R(i))).at(-1)?.['position'] as Body | undefined;
  const log: string[] = [];
  const compare = async (): Promise<void> => {
    await w.reread();
    follow();
    const state = w.peerState()!;
    const tags = (state['phaseRefs'] as Record<string, string[]> | undefined) ?? {}, rows = (state['variants'] as Body[] | undefined) ?? [];
    for (let n = 0; n < who.length; n++) {
      const p = who[n]!, k = phase(p) ?? 'base';
      for (const i of NPCS) {
        const s = solo[n]!.get(i)!, told = `seed ${seed0}, ${p.name} and npc${i} after ${log.join(' ')}`;
        assert.equal(record(p, i), say(s), `on the record: ${told}`);
        const shared = tags[K(i)] ? tags[K(i)]!.includes(k) : !(state['disabled'] as string[]).includes(K(i)) && !(state['deaths'] as string[]).includes(K(i));
        const body = bodies.get(`${K(i)}|${k}`), id = `${n}|${i}`;
        if (!(s.walk || s.fight) || s.dead || body === undefined || dropped.has(id) || back.has(n)) held.delete(id);
        else { assert.equal(body, held.get(id) ?? body, `the same body as before: ${told}`); held.set(id, body); }
        const mine = rows.filter((v) => v['ref'] === K(i) && v['phase'] === k);
        assert.equal((shared ? 1 : 0) + mine.length, s.on && !s.dead ? 1 : 0, `bodies on the simulator: ${told}`);
        // In a fight the simulator moves the one they fight itself; it stands at the place once the fight is over.
        if (s.on && !s.dead && s.x !== undefined && !s.walk && !s.fight) assert.equal((mine[0] ? mine[0]['pose'] as Body | undefined : ordered(i))?.['x'], s.x, `where it stands: ${told}`);
        if (s.walk) assert.equal(mine[0]?.['follow'], p.id, `walks with them: ${told}`);
      }
    }
  };
  for (let r = 0; r < rounds; r++) {
    const todo: (() => Promise<void>)[] = [];
    let slow = false;
    back.clear();
    for (let n = 0; n < who.length; n++) {
      if (rnd(12) === 0) {
        log.push(`${names[n]}:relog`);
        back.add(n);
        todo.push(async () => {
          who[n]!.c.close();
          await settle(250);
          who[n] = await join(names[n]!, true);
          for (const i of NPCS) { held.delete(`${n}|${i}`); if (solo[n]!.get(i)!.fight) dropped.add(`${n}|${i}`); } // nobody there: the simulator puts the copy away (their fight goes on, groupreturn689.test.ts)
        });
        continue;
      }
      const all = NPCS.flatMap((i) => (['on', 'off', 'give', 'place', 'hit', 'kill', 'follow', 'wait'] as Op[]).filter((op) => can(solo[n]!.get(i)!, op) && (op !== 'kill' || rnd(4) === 0)).map((op) => ({ i, op })));
      if (!all.length) continue;
      const { i, op } = all[rnd(all.length)]!, x = SPOTS[rnd(SPOTS.length)]!;
      if (op === 'kill') slow = true;
      log.push(`${names[n]}:${op}${i}${op === 'place' ? `@${x}` : ''}`);
      todo.push(() => act(n, i, op, x));
    }
    await Promise.all(todo.map((f) => f()));
    await settle(slow ? 700 : 400);
    // Who follows somebody that logged in again is handed over by the server's 2 s pass (finding 741). Tries, not
    // seconds: on a loaded machine this process stands still for seconds, the server in it too.
    for (let left = back.size ? 16 : 3; ; await settle(200)) {
      try { await compare(); break; } catch (e) { if (--left <= 0) throw e; }
    }
  }
}

const seeds = (process.env.QMP_SEEDS ?? '760').split(',').map(Number);
for (const s of seeds) {
  test(`four strangers, one room, anything in any order: each has their own game (seed ${s})`, async (t) => {
    const was = WorldState.REST_RISE_MS;
    WorldState.REST_RISE_MS = 150;
    t.after(() => { WorldState.REST_RISE_MS = was; });
    await mix(t, s, Number(process.env.QMP_ROUNDS ?? 10));
  });
}
