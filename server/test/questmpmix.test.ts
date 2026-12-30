// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: MANY CHARACTERS AT ONE QUEST, ANYTHING IN ANY ORDER, ON THE REAL SERVER. Four characters stand
// in one room with the same NPCs. In each round every one of them does one thing at the same moment: a
// quest effect of theirs (show, hide, give, set down), a blow, a kill, "follow me", "wait here", a talk
// (the same quest at different stages, a topic, a disposition), an assassin sent for them, a relog; in the
// second test also a walk to a far cell and back, a party joined or left, and a restart of the server. After each round everybody must have what their own game
// (in a party: the leader's) would show them: on their record, on their screen (a dead one lies there only for who
// saw him fall), and as exactly one body on
// the sim peer in their phase, at the place the quest put it.
// Between the rounds, in the second test, one of four scenes: a friend joins a fight in which one lies dead already (brawl); a
// line dies in a shared fight and is back while the party changes; one friend's story calms somebody who attacks on sight
// while the others fight him; a party is joined and left while a quest kill waits for its script to read the death.
// QMP_CLASSES=off runs them without script classes; QMP_SEEDS=1,2,3 runs other seeds, QMP_ROUNDS=14 longer ones, QMP_ONLY=strangers|friends|four some of the three.
import test from 'node:test';
import assert from 'node:assert/strict';
import { CELL, K, R, evs, questWorld, settle, type Body } from './questmpworld';
import { WorldState } from '../src/core/worldstate';
import { DeathScenes } from '../src/core/deathscene';
import { applyViewerFacts, type CellFacts } from '../src/phase/facts';
import { itemsOf } from '../src/phase/layers';

const FAR = '40,40';
const CLASSES = process.env.QMP_CLASSES !== 'off'; // [sharing] scriptClasses, on as the game ships
const HOST = 90, TARGET = 80; // attacks everybody on sight (finding 1444); its own script writes a stage at its death (finding 1430)
const SHOW_MS = 900;
const NPCS = [80, 81, 82, 83]; // the last two are brought in by a quest: their own scripts hide them
const HIDDEN = new Set([82, 83]);
type World = Awaited<ReturnType<typeof questWorld>>;
type Who = Awaited<ReturnType<World['join']>>;
interface Solo { on: boolean; dead: boolean; x?: number; items: Record<string, number>; fight: boolean; walk: boolean }
interface Mind { stage: number; topics: Set<string>; likes: Map<number, number> } // what only the character knows
type Op = 'on' | 'off' | 'give' | 'place' | 'hit' | 'kill' | 'follow' | 'wait' | 'talk' | 'ambush';
interface Foe { net: number; by: number; world: number; tag: string; named: number } // the assassin a character's script placed, and whose world they saw then
interface Seen { at: number; fell: Map<number, number>; on: Map<number, boolean>; dead: Set<number>; x: Map<number, number>; hold: Map<number, boolean>; foes: Set<number> }

const SPOTS = [4200, 4300, 4400];
const can = (s: Solo, op: Op): boolean => {
  if (s.dead) return false;
  if (op === 'on') return !s.on;
  if (op === 'give') return true;
  if (!s.on) return false;
  if (op === 'talk') return !s.fight;
  if (op === 'follow') return !s.walk && !s.fight;
  if (op === 'wait') return s.walk;
  return !s.walk || op === 'off'; // set down or struck on a walk: the walk's own tests
};

async function mix(t: test.TestContext, seed0: number, rounds: number, friends: boolean, four = false): Promise<void> {
  const pals = four ? [0, 1, 2, 4] : [0, 1, 2]; // who may be in one party; number 3 is nobody's friend
  let seed = seed0;
  // As in the game files: the tables know that a script brings these two in, and then a body lies there for everybody in whose world
  // they are dead (finding 071). In every other run nobody but a character's own record knows it, and it is only the killers' (780).
  const TABLE = seed0 % 2 === 1;
  const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  let w!: World, seen = 0, read = 0, runs = 0, asks = 0;
  const bodies = new Map<string, number>(); // the bodies the simulator holds (variants.lua applyCellState and rehome): slot -> number of the body
  const held = new Map<string, number>(); // who|npc -> the body they walk with or fight
  const boot = async (dataDir?: string): Promise<void> => {
    w = await questWorld(t, Object.fromEntries([...NPCS, HOST].map((i) => [i, `npc${i}`])),
      { storyKills: { [`npc${TARGET}`]: [{ quest: 'mt_writ', index: 90, source: 'script:bill_mt_writ' } as { quest: string; index: number }] },
        tables: { ...(TABLE ? { 'phase-refs.json': { [CELL]: Object.fromEntries([...NPCS, HOST].map((i) => [`c:${i}:0`, { id: `npc${i}`, ops: HIDDEN.has(i) ? ['disable', 'enable'] : ['disable'] }])) } } : {}), 'script-classes.json': { bill_mt_writ: { run: 'client' } }, 'client-local-refs.json': { [CELL]: { [`c:${TARGET}:0`]: 'bill_mt_writ' } }, 'actor-homes.json': { [CELL]: Object.fromEntries(NPCS.map((i) => [`c:${i}:0`, 1])) } },
        config: { sharing: { scriptClasses: CLASSES }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 10_000 } }, ...(dataDir ? { dataDir, peerName: `simpeer-${++runs}` } : {}) });
    w.server.world.peerHolds = () => true; // the stand-in sends no anchors: without this it is told of no change of the phases (seed 1013)
    const doc = await (w.server.world as unknown as { cells: { get(k: string): Promise<{ enabled?: Record<string, boolean> }> } }).cells.get(CELL);
    for (const i of HIDDEN) (doc.enabled ??= {})[K(i)] = false;
    seen = read = asks = 0;
    w.peer.sendEvent('ActorDisposition', { ref: R(HOST), cellKey: CELL, epoch: w.epoch, ai: { fight: 100, flee: 30, alarm: 0 } });
    bodies.clear(); held.clear();
  };
  await boot();
  // The simulator stands up what it is asked to.
  let observe = (): void => {};
  const answer = setInterval(() => {
    const asked = evs(w.peer, 'ActorRevive');
    for (const b of asked.slice(seen)) if (b['vphase'] === undefined) w.peer.sendEvent('ActorRevive', { ...b, epoch: w.epoch } as never);
    seen = asked.length;
    // ...and says what lies on a body: unanswered, the server hides the body after 8 s.
    const looted = evs(w.peer, 'ContainerSeedAsk');
    for (const v of looted.slice(asks)) w.peer.sendEvent('ContainerOpen', { ...v, contents: [{ id: 'exquisite_ring_01', n: 1 }] } as never);
    asks = looted.length;
    observe();
  }, 40);
  t.after(() => clearInterval(answer));
  let made = 0;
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
  // Away while the server's 2 s pass runs, their walk goes on as a new one (finding 741) and their fight is
  // over: no body is theirs to keep until they are settled again, or strike anew.
  const back = new Set<number>(), dropped = new Set<string>();

  const names = ['Ada', 'Bo', 'Cy', 'Dee', ...(four ? ['Eli'] : [])]; // Dee is nobody's friend
  const join = async (n: string, again = false): Promise<Who> => {
    const p = await w.join(n, again);
    w.server.roster.get(p.id)!.inChargen = false; // a test character is never through its creation
    w.server.roster.get(p.id)!.lastActivityAt = Date.now(); // at the keyboard, or they share no kill
    return p;
  };
  const who: Who[] = [];
  for (const n of names) who.push(await join(n));
  const solo = names.map(() => new Map<number, Solo>(NPCS.map((i) => [i, { on: !HIDDEN.has(i), dead: false, items: {}, fight: false, walk: false }])));
  const mind = names.map((): Mind => ({ stage: 0, topics: new Set(), likes: new Map() }));
  const party: number[] = []; // who is in it, the leader first
  const afar = new Set<number>();
  let foes: Foe[] = [];
  // Who saw whom fall, ever; and who has not looked away since (another world, a cell change, a login), so that he must still lie there.
  const saw = names.map(() => new Set<number>()), looking = names.map(() => new Set<number>()), stood = names.map((_, n) => n);
  const fought = names.map(() => new Set<number>());
  /** Whose world they stand in. */
  const worldOf = (n: number): number => (party.includes(n) && !afar.has(n) && !afar.has(party[0]!) ? party[0]! : n);
  const phase = (n: number): string | undefined => w.server.world.avatarPhaseKey(w.server.roster.get(who[n]!.id)!, CELL);
  let deaths = 0, gifts = 0;
  const log: string[] = [];
  const calm = new Set<number>(); // whose own story has calmed the one who attacks on sight

  // The screens (objects.lua): what the server sent, over what their own scripts did.
  const blank = (): Seen => ({ at: 0, fell: new Map(), on: new Map(), dead: new Set(), x: new Map(), hold: new Map(), foes: new Set() });
  const screens = names.map(blank);
  const idx = (v: Body): number | undefined => (v['ref'] as { __refnum?: { index: number } } | undefined)?.__refnum?.index;
  const watch = (n: number): Seen => {
    const s = screens[n]!, all = who[n]!.c.inbox.events;
    for (const e of all.slice(s.at)) {
      const v = e.value as Body, i = idx(v);
      if ((e.name === 'WorldCellState' || e.name === 'CellSnapshotReplace') && v['cellKey'] === CELL) {
        for (const j of NPCS) {
          s.on.set(j, !((v['disabled'] ?? []) as string[]).includes(K(j)));
          if (((v['deaths'] ?? []) as string[]).includes(K(j))) s.dead.add(j); else s.dead.delete(j);
          const x = (v['moved'] as Record<string, { x: number }> | undefined)?.[K(j)]?.x;
          if (x === undefined) s.x.delete(j); else s.x.set(j, x);
          const h = (v['hold'] as Record<string, boolean> | undefined)?.[K(j)];
          if (h === undefined) s.hold.delete(j); else s.hold.set(j, h);
        }
        s.foes = new Set(((v['placed'] ?? []) as { netId: number }[]).map((o) => o.netId));
      } else if (e.name === 'ObjectPlace') s.foes.add(v['netId'] as number);
      else if (e.name === 'ObjectDelete' && v['net'] !== undefined) s.foes.delete(v['net'] as number);
      else if (i === undefined || v['cellKey'] !== CELL) continue;
      else if (e.name === 'ObjectEnabled') {
        s.on.set(i, v['enabled'] === true);
        if (v['enabled'] === true && v['revive'] === true) s.dead.delete(i); // shown alone, a body stays one (objects.lua)
        if (v['own'] === undefined) s.hold.delete(i); else s.hold.set(i, v['own'] === true);
      } else if (e.name === 'ObjectMove') s.x.set(i, v['x'] as number);
      else if (e.name === 'ActorDeath') { s.dead.add(i); if (v['mute'] === true) s.fell.delete(i); else s.fell.set(i, Date.now()); }
      else if (e.name === 'ActorRevive') s.dead.delete(i);
    }
    s.at = all.length;
    return s;
  };

  // A quest kill counts as read by its script only when the body has lain on that screen, uninterrupted, for as long as a death is shown.
  const lay = names.map(() => ({ from: 0, best: 0, done: false })), unread: string[] = [];
  const scene = (n: number) => (w.server.playerStore.getCached(who[n]!.charId) as { deathScenes?: { ref: string; done?: true }[] } | undefined)?.deathScenes?.find((s) => s.ref === K(TARGET));
  observe = () => {
    for (let n = 0; n < who.length; n++) {
      const eyes = watch(n), l = lay[n]!, fell = eyes.fell.get(TARGET), lies = eyes.on.get(TARGET) !== false && eyes.dead.has(TARGET) && fell !== undefined;
      if (!lies) { l.from = 0; if (!eyes.dead.has(TARGET)) eyes.fell.delete(TARGET); } else { l.from = Math.max(l.from || Date.now(), fell); l.best = Math.max(l.best, Date.now() - l.from); }
      if (l.done || scene(n)?.done !== true) continue;
      l.done = true;
      if (l.best < SHOW_MS / 2) unread.push(`${names[n]}'s kill counts as read after ${l.best} ms on the screen: ${log.join(' ')}`);
    }
  };

  /** Friends have an errand each (one of the same quest is credited: party-credit-rules.md), strangers the same one. */
  const quest = (n: number): string => (friends ? `errand_${names[n]}` : 'errand');
  const sent = new Map<number, number>();
  const ambush = async (n: number): Promise<void> => {
    const p = who[n]!, at = { recordId: 'db_assassin1', cellKey: CELL, x: 4100, y: 4100, z: 0, rotZ: 0, count: 1, actor: true }, tempId = 9000 + ++gifts;
    const asked = evs(w.peer, 'QuestSpawn').filter((v) => v['forId'] === p.id).length;
    p.c.sendEvent('ObjectSpawnRequest', { ...at, tempId: 1 });
    // One sent to a friend, or to themselves before they logged in again, within the last five seconds serves for this one.
    const maybe = party.includes(n) || Date.now() - (sent.get(n) ?? 0) < 6000;
    const came = await w.peer.waitUntil(() => evs(w.peer, 'QuestSpawn').filter((v) => v['forId'] === p.id).length > asked, `the assassin for ${p.name}`, maybe ? 1500 : undefined).then(() => true, (e) => { if (!maybe) throw e; return false; });
    if (!came) return;
    sent.set(n, Date.now());
    // Whose world the server sends him into: a leader who has just gone counts as there until its 2 s pass (seed 1049).
    const phase = String(evs(w.peer, 'QuestSpawn').filter((v) => v['forId'] === p.id).at(-1)!['phase']), world = who.findIndex((q) => phase.split('/')[0] === `own:${q.charId}`);
    assert.ok(world === worldOf(n) || (party[0] === world && back.has(world)), `whose world the assassin for ${p.name} is in (${names[world]}): seed ${seed0}, ${log.join(' ')}`);
    w.peer.sendEvent('ObjectSpawnRequest', { ...at, tempId, forId: p.id });
    await w.peer.waitUntil(() => evs(w.peer, 'ObjectSpawnAck').some((v) => v['tempId'] === tempId), 'its name');
    const ack = w.peer.inbox.events.find((e) => e.name === 'ObjectSpawnAck' && (e.value as Body)['tempId'] === tempId)!;
    foes.push({ net: (ack.value as Body)['netId'] as number, by: n, world, tag: phase, named: ack.seq });
  };
  const struck = new Map<number, Set<number>>();
  const act = async (n: number, i: number, op: Op, x: number): Promise<void> => {
    const p = who[n]!, s = solo[n]!.get(i)!, ref = R(i), script = `@dialogue:npc${i}`, eyes = watch(n);
    if (op === 'ambush') await ambush(n);
    else if (op === 'on' || op === 'off') {
      const on = op === 'on', holds = eyes.hold.has(i); // finding 812: held as the server says, their script changes `own` alone
      p.c.sendEvent('ObjectEnabled', { ref, cellKey: CELL, enabled: on, script, ...(holds ? { held: true } : {}) });
      if (holds) eyes.hold.set(i, on); else eyes.on.set(i, on);
      Object.assign(s, on ? { on: true } : { on: false, fight: false, walk: false });
    } else if (op === 'give') {
      p.c.sendEvent('ScriptEffect', { ref, cellKey: CELL, kind: 'additem', args: { item: `letter${++gifts}`, count: 1 }, script });
      s.items = { ...s.items, [`letter${gifts}`]: 1 };
    } else if (op === 'place') {
      p.c.sendEvent('ActorAI', { ref, cellKey: CELL, epoch: w.epoch, position: { x, y: 4300, z: 10, rotZ: 0 } });
      p.c.sendEvent('ScriptEffect', { ref, cellKey: CELL, kind: 'move', args: { x, y: 4300, z: 10, rotZ: 0 }, script });
      s.x = x;
      eyes.x.set(i, x);
    } else if (op === 'follow' || op === 'wait') {
      p.c.sendEvent('DialogueLock', { ref, cellKey: CELL, want: true });
      await settle(60);
      p.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref, ...(op === 'follow' ? { follow: p.id } : {}) });
      await settle(60);
      p.c.sendEvent('DialogueLock', { ref, cellKey: CELL, want: false });
      s.walk = op === 'follow';
    } else if (op === 'talk') {
      // Everybody's talk is their own game's: the stage, the topic and the standing are the talker's alone.
      const m = mind[n]!, from = p.c.inbox.events.length;
      p.c.sendEvent('DialogueLock', { ref, cellKey: CELL, want: true });
      await p.c.waitUntil(() => p.c.inbox.events.slice(from).some((e) => e.name === 'DialogueLockResult' && idx(e.value as Body) === i && (e.value as Body)['released'] !== true), `${p.name} is answered by npc${i}`);
      const got = p.c.inbox.events.slice(from).find((e) => e.name === 'DialogueLockResult' && (e.value as Body)['released'] !== true)!.value as Body;
      assert.equal(got['granted'], true, `npc${i} talks to ${p.name}: seed ${seed0}, ${log.join(' ')}`);
      m.stage += 10; m.topics.add(`about ${p.name} ${m.stage}`); m.likes.set(i, 40 + rnd2(20));
      p.c.sendEvent('JournalEntry', { questId: quest(n), index: m.stage, actor: `npc${i}` });
      p.c.sendEvent('TopicsLearned', { topics: [`about ${p.name} ${m.stage}`] });
      p.c.sendEvent('ActorDisposition', { ref, cellKey: CELL, epoch: 0, disposition: m.likes.get(i)!, mod: m.likes.get(i)! - 40 });
      await settle(60);
      p.c.sendEvent('DialogueLock', { ref, cellKey: CELL, want: false });
    } else {
      // The simulator: the blow lands on the copy of their phase, or on the NPC only their quest shows;
      // the one everybody sees is asked for a private fight first.
      const v = solo[worldOf(n)]!.get(i)!;
      const copy = () => { const k = phase(n) ?? 'base'; return w.server.world.variants.get(CELL, K(i), k)?.state === 'live' ? k : undefined; };
      // Whom a quest of theirs set down stands there as their own copy, which the simulator is told of a moment after a login. The one at home is
      // not in that world: the simulator has nobody to strike before.
      if (v.x !== undefined && !HIDDEN.has(i)) for (let left = 60; left > 0 && !copy(); left--) await settle(100);
      if (!copy() && !HIDDEN.has(i)) { const how = await w.blow(p, i); assert.ok(how === 'forked' || (friends && how === 'already'), `${p.name}'s blow on npc${i}: ${how}, seed ${seed0}, ${log.join(' ')}`); await settle(60); }
      // They parted from the others in the middle of the fight: it stays with whoever is in its world, and at the server's 2 s pass he
      // stands in theirs again, or the fight itself has come to theirs. Until then he is on no screen of theirs, and the simulator lands no blow: they strike him after it.
      if (!copy() && !HIDDEN.has(i) && factsOf(n)?.[K(i)]?.t === 'forked') {
        for (const end = Date.now() + 6_000; Date.now() < end && !copy() && factsOf(n)?.[K(i)]?.t === 'forked';) await settle(100);
        if (!copy()) assert.equal(await w.blow(p, i), 'forked', `${p.name}'s blow on npc${i} after the parting: seed ${seed0}, ${log.join(' ')}`);
        await settle(60);
      }
      if (!copy()) { if (!struck.has(i)) struck.set(i, new Set()); struck.get(i)!.add(n); }
      const k = copy(), at = { ref, cellKey: CELL, epoch: w.epoch, ...(k ? { vphase: k } : {}) };
      w.peer.sendEvent('ActorHitBy', { ...at, by: p.id });
      w.peer.sendEvent('ActorAI', { ...at, combat: p.id });
      v.fight = true;
      dropped.delete(`${worldOf(n)}|${i}`);
      if (op === 'kill') {
        w.peer.sendEvent('ActorDeath', { ...at, deathNo: ++deaths, killedRecordId: `npc${i}`, killerPlayerId: p.id, hitters: [p.id] });
        killed(n, i);
      }
    }
  };
  const oneFight = (q: number, n: number, i: number): boolean => {
    const [a, b] = [factsOf(q)?.[K(i)], factsOf(n)?.[K(i)]];
    return a?.t === 'forked' && b?.t === 'forked' && a.id === b.id && phase(q) === phase(n);
  };
  /** Whose NPC fell: the world's they stood in, and every friend's there for whom it stood as it stood in that world. */
  const killed = (n: number, i: number): void => {
    const lead = worldOf(n), place = solo[lead]!.get(i)!.x;
    for (let q = 0; q < who.length; q++) {
      if (!afar.has(q) && worldOf(q) === lead) { saw[q]!.add(i); looking[q]!.add(i); }
      const s = solo[q]!.get(i)!;
      // Strangers for whom only their quests show the NPC have one body as long as their stories agree: a kill they both fought for is both's.
      // So have two who part from the party in the middle of a fight, while their stories agree: they fight on side by side.
      const helped = worldOf(q) !== lead && ((HIDDEN.has(i) && s.fight && struck.get(i)?.has(q) === true) || oneFight(q, n, i));
      if (q !== lead && ((worldOf(q) !== lead && !helped) || afar.has(q) || !s.on || s.dead || s.x !== place)) continue;
      Object.assign(s, { dead: true, fight: false });
      if (helped) saw[q]!.add(i);
    }
  };
  let seed2 = seed0 ^ 0x5bd1e995;
  const rnd2 = (n: number): number => { seed2 = (seed2 * 1103515245 + 12345) & 0x7fffffff; return (seed2 >> 8) % n; };

  const say = (x: { on: boolean; dead: boolean; x?: number | undefined; items: Record<string, number> }): string =>
    (x.dead ? 'dead' : `${x.on ? `stands at ${x.x ?? 'home'}` : 'hidden'} with ${Object.keys(x.items).sort().join('+') || 'nothing'}`);
  /** With another opponent of a private fight still standing, the death is written down when the fight ends (fork.ts). */
  const fell = (n: number, i: number): boolean => { const k = phase(n); return k !== undefined && w.server.world.variants.get(CELL, K(i), k)?.state === 'dead'; };
  const factsOf = (n: number): CellFacts | undefined => w.server.playerStore.getCached(who[n]!.charId)?.facts?.[CELL] as CellFacts | undefined;
  const record = (n: number, i: number): string => {
    const facts = factsOf(n);
    const body: Body = { enabled: [], disabled: HIDDEN.has(i) ? [K(i)] : [], deaths: [], moved: {}, locks: {}, containers: {}, doors: {} };
    applyViewerFacts(CELL, body, facts);
    return say({ on: !(body['disabled'] as string[]).includes(K(i)), dead: facts?.[K(i)]?.t === 'dead' || (facts?.[K(i)] as { fell?: true } | undefined)?.fell === true || (solo[n]!.get(i)!.dead && fell(n, i)), x: (body['moved'] as Record<string, { x: number }>)[K(i)]?.x, items: itemsOf(facts?.[K(i)]) ?? {} });
  };
  /** The last things their game heard about it. */
  const lately = (n: number, i: number): string => who[n]!.c.inbox.events.filter((e) => idx(e.value as Body) === i || e.name === 'WorldCellState' || e.name === 'CellSnapshotReplace').slice(-7)
    .map((e) => { const v = e.value as Body; return `${e.name}${v['enabled'] === undefined ? '' : `=${v['enabled']}`}${Array.isArray(v['deaths']) ? `(${(v['deaths'] as string[]).includes(K(i)) ? 'dead' : ''}${((v['disabled'] ?? []) as string[]).includes(K(i)) ? 'gone' : ''})` : ''}`; }).join(' ');
  /** The place the one everybody sees was last sent to: in a fight on an NPC only quests show, that one is moved. */
  const ordered = (i: number): Body | undefined => evs(w.peer, 'ActorAI').filter((b) => b['position'] && b['vphase'] === undefined && JSON.stringify(b['ref']) === JSON.stringify(R(i))).at(-1)?.['position'] as Body | undefined;
  /** The tag this assassin stands under on the simulator now: the ask's, or the last it was told since it has the name. */
  const tagNow = (f: Foe): string => (w.peer.inbox.events.filter((e) => e.name === 'SpawnOwn' && e.seq > f.named && (e.value as Body)['netId'] === f.net).at(-1)?.value as Body | undefined)?.['own'] as string | undefined ?? f.tag;
  const compare = async (): Promise<void> => {
    await w.reread();
    follow();
    const state = w.peerState()!;
    const tags = (state['phaseRefs'] as Record<string, string[]> | undefined) ?? {}, rows = (state['variants'] as Body[] | undefined) ?? [];
    assert.deepEqual(unread, [], `seed ${seed0}`);
    const calms = (evs(w.peer, 'AvatarCalms').at(-1)?.['calms'] ?? []) as { id: number; fight: Record<string, number> }[];
    assert.deepEqual(who.map((p) => calms.find((c) => c.id === p.id)?.fight[`npc${HOST}`]), who.map((_, n) => (calm.has(n) || (party.includes(n) && party.some((m) => calm.has(m))) ? 30 : undefined)),
      `toward whom he is calm (${names.join(', ')}): seed ${seed0}, after ${log.join(' ')}`);
    for (let n = 0; n < who.length; n++) {
      const p = who[n]!, k = phase(n) ?? 'base', lead = worldOf(n), eyes = watch(n), all = log.join(' ');
      if (stood[n] !== lead || afar.has(n)) { stood[n] = lead; looking[n]!.clear(); }
      {
        const doc = w.server.playerStore.getCached(p.charId) as { journal?: Record<string, number>; topics?: string[]; dispositions?: Record<string, { d: number }> } | undefined;
        const m = mind[n]!, told = `seed ${seed0}, ${p.name} after ${all}`;
        assert.deepEqual(Object.entries(doc?.journal ?? {}).filter(([q]) => q.startsWith('errand')).map(([q, s]) => `${q.toLowerCase()} ${s}`), m.stage ? [`${quest(n)} ${m.stage}`.toLowerCase()] : [], `journal: ${told}`);
        assert.deepEqual((doc?.topics ?? []).map((x) => x.toLowerCase()).filter((x) => x.startsWith('about')).sort(), [...m.topics].map((x) => x.toLowerCase()).sort(), `topics: ${told}`);
        assert.deepEqual(NPCS.map((i) => doc?.dispositions?.[K(i)]?.d), NPCS.map((i) => m.likes.get(i)), `standing: ${told}`);
      }
      if (!afar.has(n)) for (const f of foes) {
        const own = [evs(w.peer, 'AvatarOwn').filter((v) => v['id'] === p.id).at(-1)?.['own'] ?? []].flat() as string[], there = f.by === n || worldOf(f.by) === lead || f.world === lead;
        assert.deepEqual([eyes.foes.has(f.net), w.server.world.refPresentFor(w.server.roster.get(p.id)!, CELL, `n:${f.net}`), own.includes(tagNow(f))],
          [there, there, there], // finding 2550: whoever is not shown them does not carry their tag either
           `the assassin sent for ${names[f.by]} (screen, touch, simulator): seed ${seed0}, ${p.name} after ${all}`);
      }
      for (const i of NPCS) {
        const told = `seed ${seed0}, ${p.name} and npc${i}${lead === n ? '' : ` in ${names[lead]}'s world`} after ${all}`;
        assert.equal(record(n, i), say(solo[n]!.get(i)!), `on the record: ${told}`);
        if (afar.has(n)) continue;
        const s = solo[lead]!.get(i)!, stands = s.on && !s.dead;
        if (factsOf(n)?.[K(i)]?.t === 'forked') fought[n]!.add(i);
        assert.equal(eyes.on.get(i) !== false && !eyes.dead.has(i), stands, `on the screen (${eyes.dead.has(i) ? 'dead' : eyes.on.get(i) ? 'shown' : 'hidden'}, last told ${lately(n, i)}): ${told}`);
        if (s.dead) {
          const lies = eyes.on.get(i) !== false && eyes.dead.has(i);
          // One of a fight who was elsewhere when he fell may find the body in the leader's world, and loot it (their own kill is still ahead).
          if (!saw[n]!.has(i) && !fought[n]!.has(i) && !(TABLE && HIDDEN.has(i))) assert.equal(lies, false, `a body they never saw fall (last told ${lately(n, i)}): ${told}`);
          else if (looking[n]!.has(i) && (solo[n]!.get(i)!.dead || TABLE || !HIDDEN.has(i))) assert.equal(lies, true, `the body they saw fall is gone (last told ${lately(n, i)}): ${told}`);
        }
        if (stands && s.x !== undefined && !s.walk && !s.fight) assert.equal(eyes.x.get(i), s.x, `where the screen has it: ${told}`);
        const shared = tags[K(i)] ? tags[K(i)]!.includes(k) : !(state['disabled'] as string[]).includes(K(i)) && !(state['deaths'] as string[]).includes(K(i));
        const body = bodies.get(`${K(i)}|${k}`), id = `${lead}|${i}`;
        if (lead === n) {
          if (!(s.walk || s.fight) || s.dead || body === undefined || dropped.has(id) || back.has(n)) held.delete(id);
          else { assert.equal(body, held.get(id) ?? body, `the same body as before: ${told}`); held.set(id, body); }
        }
        const mine = rows.filter((v) => v['ref'] === K(i) && v['phase'] === k);
        assert.equal((shared ? 1 : 0) + mine.length, stands ? 1 : 0, `bodies on the simulator: ${told}`);
        // In a fight (a friend's comes along when they join, finding 682) the simulator moves the one they fight itself; it
        // stands at the place once the fight is over.
        if (stands && s.x !== undefined && !s.walk && !s.fight && factsOf(lead)?.[K(i)]?.t !== 'forked') assert.equal((mine[0] ? mine[0]['pose'] as Body | undefined : ordered(i))?.['x'], s.x, `where it stands (${JSON.stringify(mine)} ${shared}, ${k}): ${told}`);
        if (s.walk) assert.equal(mine[0]?.['follow'], who[lead]!.id, `walks with them: ${told}`);
      }
    }
  };
  /** Their fights are over, or go on in another world: nobody holds a body of one until they strike anew. */
  const scatter = (...of: number[]): void => { for (const n of of) for (const i of NPCS) { held.delete(`${n}|${i}`); if (solo[n]!.get(i)!.fight) dropped.add(`${n}|${i}`); } };
  const relog = async (n: number): Promise<void> => {
    who[n]!.c.close();
    foes = foes.filter((f) => f.by !== n || f.world !== n); // no quest needs it dead: it goes with them, unless a friend's world has it too
    await settle(250);
    who[n] = await join(names[n]!, true);
    screens[n] = blank();
    looking[n]!.clear();
    scatter(n); // nobody there: the simulator puts the copy away (their fight goes on, groupreturn689.test.ts)
  };
  const restart = async (): Promise<void> => {
    for (const p of who) p.c.close();
    foes = [];
    w.peer.close();
    const dir = w.dataDir;
    await w.close();
    await boot(dir);
    for (let n = 0; n < who.length; n++) { who[n] = await join(names[n]!, true); screens[n] = blank(); looking[n]!.clear(); back.add(n); for (const i of NPCS) solo[n]!.get(i)!.fight = false; if (afar.has(n)) await go(n, FAR); }
    // Who walked with somebody takes a second or two to walk on (escort.ts resumeWaits); nobody talks to them before.
    const walks = who.flatMap((_, n) => (afar.has(n) || worldOf(n) !== n ? [] : NPCS.filter((i) => solo[n]!.get(i)!.walk).map((i) => ({ n, i }))));
    for (let left = 40; left > 0 && !walks.every(({ n, i }) => w.server.world.variants.get(CELL, K(i), phase(n) ?? 'base')?.follow !== undefined); left--) await settle(200);
  };
  const go = async (n: number, cell: string): Promise<void> => {
    const p = who[n]!;
    looking[n]!.clear();
    if (cell === CELL) screens[n] = { ...blank(), at: p.c.inbox.events.length };
    p.c.sendCellChange(cell, 4096, 4096, 0);
    await p.c.waitUntil(() => w.server.roster.get(p.id)?.cellKey === cell, `${p.name} in ${cell}`);
  };
  const meet = (n: number, first?: number): (() => Promise<void>) | undefined => {
    const of = (m: number) => w.server.roster.get(who[m]!.id)!;
    if (party.includes(n)) {
      log.push(`${names[n]}:leaves`);
      const was = [...party];
      party.splice(party.indexOf(n), 1);
      if (party.length < 2) party.length = 0;
      scatter(...was);
      return async () => { assert.equal(w.server.social.partyLeave(of(n).accountKey), 'ok'); };
    }
    const lead = party[0] ?? first ?? pals.find((m) => m !== n)!;
    if (NPCS.some((i) => solo[n]!.get(i)!.walk)) return undefined; // their own walk in the leader's world: finding 683's tests
    log.push(`${names[n]}:joins:${names[lead]}`);
    if (!party.length) party.push(lead);
    party.push(n);
    scatter(n, lead);
    return async () => {
      (w.server.social as unknown as { spamSent: Map<string, number[]> }).spamSent.clear(); // they part and meet every few seconds here
      assert.equal(w.server.social.partyInvite(of(lead), of(n).accountKey), 'ok');
      assert.equal(w.server.social.partyAccept(of(n), of(lead).accountKey), 'ok');
    };
  };
  // Who follows somebody that logged in again is handed over by the server's 2 s pass (finding 741). Tries, not
  // seconds: on a loaded machine this process stands still for seconds, the server in it too.
  const agree = async (tries: number): Promise<void> => {
    for (let left = tries; ; await settle(200)) {
      try { await compare(); break; } catch (e) { if (--left <= 0) throw e; }
    }
    log.push('|');
    // Whose fight it still is, the party settles by its own rules (fork.ts): only what the next blow may do hangs on it.
    if (friends) for (let n = 0; n < who.length; n++) for (const i of NPCS) {
      const f = factsOf(n)?.[K(i)];
      // One only this world has is fought as he is, without a copy: the server knows him as fighting (nobody can talk to him).
      const on = w.server.world.variants.get(CELL, K(i), phase(n) ?? 'base')?.fighting === true || w.server.world.combatTargetOf(K(i)) !== undefined;
      if (!afar.has(n)) solo[n]!.get(i)!.fight = !solo[n]!.get(i)!.walk && (f?.t === 'forked' || on) || (solo[n]!.get(i)!.fight && !party.includes(n));
      else solo[n]!.get(i)!.fight = f?.t === 'forked' && !solo[n]!.get(i)!.walk;
    }
  };
  let brawls = 0;
  const sizes: Record<number, number> = {};
  const scenes = { line: 0, truce: 0, unread: 0 };
  let seed3 = seed0 ^ 0x2545f491;
  const rnd3 = (n: number): number => { seed3 = (seed3 * 1103515245 + 12345) & 0x7fffffff; return (seed3 >> 8) % n; };
  /** One fights two and kills the first; a friend joins them now, or they join the friend; then the second falls, and another friend
   *  comes after the fight (findings 771 and 779). */
  const brawl = async (): Promise<void> => {
    const n = rnd3(3), [b, c] = rnd3(2) ? [(n + 1) % 3, (n + 2) % 3] : [(n + 2) % 3, (n + 1) % 3];
    if (party.length || pals.some((m) => afar.has(m) || NPCS.some((i) => solo[m]!.get(i)!.walk))) return;
    const two = NPCS.filter((i) => can(solo[n]!.get(i)!, 'hit')).slice(0, 2);
    if (two.length < 2) return;
    back.clear();
    const step = async (m: number, i: number, op: Op): Promise<void> => { log.push(`${names[m]}:${op}${i}`); await act(m, i, op, 0); };
    log.push('BRAWL');
    brawls++;
    await step(n, two[0]!, 'hit'); await step(n, two[1]!, 'hit'); await step(n, two[0]!, 'kill');
    await settle(700);
    await agree(16);
    const leads = rnd3(3) > 0;
    await (leads ? meet(b!, n) : meet(n, b))!();
    await settle(400);
    await agree(30);
    if (can(solo[worldOf(n)]!.get(two[1]!)!, 'kill')) { await step(n, two[1]!, 'kill'); await settle(700); await agree(30); }
    await meet(c!)!();
    await settle(400);
    await agree(30);
  };
  /** Nobody in a party, nobody away or walking with somebody. */
  const quiet = (): boolean => !party.length && !pals.some((m) => afar.has(m) || NPCS.some((i) => solo[m]!.get(i)!.walk));
  const order = (): [number, number, number] => { const n = rnd3(3), up = rnd3(2); return [n, (n + 1 + up) % 3, (n + 2 - up) % 3]; };
  const change = async (f: (() => Promise<void>) | undefined): Promise<void> => { if (f) await f(); };
  /** Two friends fight; one's line dies, and the third joins or one leaves before it is back, on the old session or a new one. */
  const deadLine = async (): Promise<void> => {
    const [n, b, c] = order();
    const two = NPCS.filter((i) => can(solo[n]!.get(i)!, 'hit')).slice(0, 2);
    if (!quiet() || !two.length) return;
    back.clear();
    log.push('LINE'); scenes.line++;
    await change(rnd3(2) ? meet(b, n) : meet(n, b));
    await settle(400);
    await agree(30);
    for (const i of two) if (can(solo[worldOf(n)]!.get(i)!, 'hit')) { log.push(`${names[n]}:hit${i}`); await act(n, i, 'hit', 0); }
    await settle(300);
    await agree(16);
    const lost = rnd3(2) ? n : b, resumed = rnd3(2) === 0, joins = rnd3(2) === 0 && party[0] !== lost; // only the leader asks somebody in
    log.push(`${names[lost]}:${resumed ? 'line' : 'relog'}`);
    const old = who[lost]!;
    old.c.ws.terminate();
    await settle(rnd3(3) * 150);
    const changed = change(joins ? meet(c) : meet(lost === n ? b : n));
    await settle(rnd3(3) * 200);
    foes = foes.filter((f) => f.by !== lost || f.world !== lost);
    who[lost] = await w.join(names[lost]!, true, resumed ? old.token : undefined);
    w.server.roster.get(who[lost]!.id)!.inChargen = false;
    w.server.roster.get(who[lost]!.id)!.lastActivityAt = Date.now();
    screens[lost] = blank();
    looking[lost]!.clear();
    for (const m of [n, b, c]) { back.add(m); scatter(m); }
    await changed;
    await settle(400);
    await agree(40);
    const i = two.find((x) => can(solo[worldOf(lost)]!.get(x)!, 'kill'));
    if (i !== undefined) { back.clear(); log.push(`${names[lost]}:kill${i}`); await act(lost, i, 'kill', 0); await settle(700); await agree(30); }
  };
  /** He attacks on sight and is fought by a friend and a stranger; the other friend's line calms him, for the party as it is now and
   *  for nobody else; then the party changes. Now and then the story turns him on them again. */
  const truce = async (): Promise<void> => {
    const [n, b, c] = order();
    if (!quiet()) return;
    back.clear();
    log.push('TRUCE'); scenes.truce++;
    await change(rnd3(2) ? meet(b, n) : meet(n, b));
    await settle(300);
    const at = { ref: R(HOST), cellKey: CELL }, foe = rnd3(2) ? 3 : b;
    for (const m of [b, 3]) w.peer.sendEvent('ActorHitBy', { ...at, epoch: w.epoch, by: who[m]!.id });
    w.peer.sendEvent('ActorAI', { ...at, epoch: w.epoch, combat: who[foe]!.id });
    await w.peer.waitUntil(() => w.server.world.combatTargetOf(K(HOST)) === who[foe]!.id, 'he fights');
    const p = who[n]!, from = evs(w.peer, 'ScriptOrder').length, value = calm.has(n) ? 100 : 30, spared = foe !== 3 && ![...party].some((m) => calm.has(m));
    log.push(`${names[n]}:${value === 30 ? 'calms' : 'angers'}, he fights ${names[foe]}`);
    p.c.sendEvent('DialogueLock', { ...at, want: true, forced: true, rid: `npc${HOST}` });
    await settle(80);
    p.c.sendEvent('ActorDisposition', { ...at, epoch: 0, disposition: 40, mod: 0, ai: { fight: value, flee: 30, alarm: 0 } });
    if (value === 30) calm.add(n); else calm.delete(n);
    await settle(80);
    p.c.sendEvent('DialogueLock', { ...at, want: false });
    await settle(300);
    await agree(16);
    const told = evs(w.peer, 'ScriptOrder').slice(from).filter((o) => o['kind'] === 'combat').map((o) => o['by']);
    if (value === 30 && spared) assert.ok(told.includes(who[foe]!.id), `he lets go of the friend he fights: seed ${seed0}, ${log.join(' ')}`);
    assert.equal(told.includes(who[3]!.id), false, `and not of the stranger: seed ${seed0}, ${log.join(' ')}`);
    w.peer.sendEvent('ActorAI', { ...at, epoch: w.epoch, combat: false });
    await change(rnd3(2) ? meet(c) : meet(rnd3(2) ? n : b));
    await settle(300);
    await agree(30);
  };
  /** A quest kill, and within the time its death takes, and while it is played again, parties are joined and left, and the place too. */
  const unreadDeath = async (): Promise<void> => {
    const [n, b] = order(), s = solo[n]!.get(TARGET)!;
    if (!quiet() || !can(s, 'hit') || s.x !== undefined) return;
    back.clear();
    log.push('UNREAD'); scenes.unread++;
    if (rnd3(2)) { await change(rnd3(2) ? meet(b, n) : meet(n, b)); await settle(400); await agree(30); }
    if (!can(solo[worldOf(n)]!.get(TARGET)!, 'kill')) return;
    log.push(`${names[n]}:kill${TARGET}`);
    await act(n, TARGET, 'kill', 0);
    for (let k = 1 + rnd3(4); k > 0; k--) {
      await settle(60 + rnd3(6) * 150);
      if (rnd3(3) === 0) {
        const home = afar.has(n);
        log.push(`${names[n]}:${home ? 'returns' : 'away'}`);
        if (home) afar.delete(n); else afar.add(n);
        await go(n, home ? CELL : FAR);
      } else await change(party.includes(n) ? meet(n) : rnd3(2) ? meet(b, n) : meet(n, b));
      for (const m of [n, b]) { back.add(m); scatter(m); }
    }
    if (afar.has(n)) { await settle(250); log.push(`${names[n]}:returns`); afar.delete(n); await go(n, CELL); } // nobody is out and in again within one 0.1 s look of the server's
    await settle(600);
    await agree(30);
  };
  /** In their own world, or where the leader has him dead too, a kill still unread is played until it is read. */
  const settled = async (): Promise<void> => {
    const open = (): string[] => names.filter((_, n) => scene(n) && scene(n)!.done !== true && !afar.has(n) && solo[worldOf(n)]!.get(TARGET)!.dead);
    for (let left = 60; left > 0 && open().length; left--) await settle(200);
    assert.deepEqual(open(), [], `whose kill is never played to its end: seed ${seed0}, ${log.join(' ')}`);
    assert.deepEqual(unread, [], `seed ${seed0}`);
  };
  if (friends) for (const k of [0, 1]) await [brawl, unreadDeath, deadLine, truce][(seed0 + k) % 4]!();
  for (let r = 0; r < rounds; r++) {
    const todo: (() => Promise<void>)[] = [];
    let slow = false, moved = false;
    back.clear();
    const busy = new Set<number>(), gone = new Set<number>(); // whose party changes in this round; who comes or goes
    if (friends) {
      if (rnd(8) === 0) { log.push('RESTART'); await restart(); moved = true; }
      if (rnd(four && party.length < 3 ? 2 : 3) === 0) {
        // Of four, whoever is not in the party comes more often than somebody leaves it: they are three and four most of the time.
        const out = pals.filter((m) => !party.includes(m)), n = four && out.length && rnd(4) ? out[rnd(out.length)]! : pals[rnd(pals.length)]!, was = [...party], f = afar.has(n) ? undefined : meet(n);
        if (f) { moved = true; todo.push(f); for (const m of new Set([...was, ...party])) busy.add(m); }
      }
    }
    for (let n = 0; n < who.length; n++) {
      if (rnd(12) === 0 && !busy.has(n) && !afar.has(n)) {
        log.push(`${names[n]}:relog`);
        back.add(n);
        if (party.includes(n)) for (const m of party) { back.add(m); busy.add(m); scatter(m); }
        todo.push(() => relog(n));
        gone.add(n);
        continue;
      }
      if (friends && (afar.has(n) ? rnd(2) === 0 : rnd(9) === 0 && !NPCS.some((i) => solo[n]!.get(i)!.walk))) {
        const home = afar.has(n);
        log.push(`${names[n]}:${home ? 'returns' : 'away'}`);
        if (home) afar.delete(n); else afar.add(n);
        moved = true;
        for (const m of party.includes(n) ? party : [n]) { busy.add(m); scatter(m); back.add(m); }
        if (!home) for (const i of NPCS) solo[n]!.get(i)!.fight = false;
        todo.push(() => go(n, home ? CELL : FAR));
        gone.add(n);
      }
    }
    const taken = new Set<number>();
    for (let n = 0; n < who.length; n++) {
      if (afar.has(n) || gone.has(n)) continue;
      const lead = worldOf(n);
      const ops: Op[] = ['on', 'off', 'give', 'place', 'hit', 'kill', 'follow', 'wait', 'talk'];
      const all = NPCS.flatMap((i) => ops.filter((op) => {
        const s = solo[n]!.get(i)!, v = solo[lead]!.get(i)!;
        if (op === 'hit' || op === 'kill') { if (!can(v, op) || busy.has(n)) return false; } else if (op === 'talk') { if (!can(v, op)) return false; } else if (!can(s, op)) return false;
        if (party.length && party.includes(n) && (op === 'follow' || op === 'wait') && lead !== n) return false;
        // Whose world they see is on its way. (Somebody set down in that very moment stands right on the record and on the simulator,
        // whose poses move the one on the screen; the picture of the new world, made just before, does not name the place.)
        if (busy.has(n) && (op === 'follow' || op === 'wait' || op === 'talk' || op === 'place')) return false;
        if (lead !== n && v.fight && op !== 'hit' && op !== 'kill') return false; // a script of theirs at the NPC the party fights
        return op !== 'kill' || rnd(4) === 0;
      }).map((op) => ({ i, op })));
      if (!all.length) continue;
      const { i, op } = !busy.has(n) && !foes.some((f) => f.by === n || (party.includes(n) && party.includes(f.by))) && rnd(8) === 0 ? { i: 0, op: 'ambush' as const } : all[rnd(all.length)]!, x = SPOTS[rnd(SPOTS.length)]!;
      if (op === 'kill') slow = true;
      if (party.includes(n) && op !== 'ambush') { if (taken.has(i)) continue; taken.add(i); } // one friend at a time at one NPC
      log.push(`${names[n]}:${op}${i || ''}${op === 'place' ? `@${x}` : ''}`);
      todo.push(() => act(n, i, op, x));
    }
    await Promise.all(todo.map((f) => f()));
    await settle(slow ? 700 : 400);
    await agree(back.size || moved ? 30 : 16);
    sizes[party.length] = (sizes[party.length] ?? 0) + 1;
    if (friends && rnd3(3) === 0) await [brawl, deadLine, truce, unreadDeath][rnd3(4)]!();
  }
  await settled();
  if (friends) t.diagnostic(`scenes: brawl ${brawls} ${JSON.stringify(scenes)}, rounds by size of the party ${JSON.stringify(sizes)}`);
}

const seeds = (process.env.QMP_SEEDS ?? '760').split(',').map(Number), only = process.env.QMP_ONLY;
const KINDS = ['strangers', 'friends', 'four'];
for (const s of seeds) for (const kind of KINDS) {
  if (only ? !only.split(',').includes(kind) : kind === 'four') continue;
  const friends = kind !== 'strangers', four = kind === 'four';
  test(`${friends ? `${four ? 'four' : 'three'} friends and a stranger, parties, talks, walks away and a restart` : 'four strangers, one room'}, anything in any order: each has their own game (seed ${s})`, async (t) => {
    const was = WorldState.REST_RISE_MS;
    WorldState.REST_RISE_MS = 150;
    const shown = [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS] as const;
    [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS] = [SHOW_MS, 150, 150, 90];
    t.after(() => { WorldState.REST_RISE_MS = was; [WorldState.DEATH_SHOW_MS, DeathScenes.ARRIVE_MS, DeathScenes.OWN_READ_MS, DeathScenes.TICK_MS] = shown; });
    await mix(t, s, Number(process.env.QMP_ROUNDS ?? 10), friends, four);
  });
}
