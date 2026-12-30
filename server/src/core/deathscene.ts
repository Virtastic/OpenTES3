// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1430: A QUEST KILL WHOSE SCRIPT NEVER READ THE DEATH.
//
// 225 actors write a journal stage from their own OnDeath block (every Morag Tong writ, Dagoth Gares, Bolvyn Venim, the
// goblin warchiefs). The engine lets a script read OnDeath only when the death ANIMATION has ended, 2 to 4 s after the kill
// (mwmechanics/actors.cpp notifyDied). Whoever had left by then (a door, a Recall, their own death, a closed page) never got
// the stage: the original keeps the state in the save and the script reads it on return; here the character's own `dead`
// fact hides the body, and a later page mutes the death it replays (actors.lua killRecorded1).
//
// So the death is written on the character (doc.deathScenes) when it is credited to them, and struck off once their page has
// had it on screen for as long as a death is shown (WorldState.DEATH_SHOW_MS), or once a stage of that death has arrived.
// What is left is played to them when they are back in the cell: the body stands up, dies as at first, and THE SCRIPT ITSELF
// decides: its conditions (a writ asks its own journal, the crime level), its items, its globals. The server writes no stage.
//
// Characters from before: their record has the `dead` fact and the count of the kill, and a quest under way that stands below
// every stage the death writes. For them it is played once. `done` keeps it from being played again.
import { log } from '../log';

export const MAX_DEATH_SCENES = 128;
/** `at`: where the character stood, if in that very cell. `had`: their stages of the quests this death writes to, at the death. */
export interface DeathScene { cell: string; ref: string; rec: string; at?: { x: number; y: number }; had?: Record<string, number>;
  /** Finding 1553: the stage this one is played for, where the scan names none (the script writes it by a count of deaths). */
  to?: [string, number];
  /** Finding 1554: the script writes no stage. It counts, pays, promotes or moves its killer; that, reported, says it was read. */
  fx?: true; done?: true;
  /** Finding 2595 (unreaddeaths.ts): struck off unread before the mend, and opened again; never a second time. */
  again?: true }
export interface DeathSceneDoc { deathScenes?: DeathScene[]; journal?: Record<string, number>; kills?: Record<string, number> }
export interface Who { id: number; charId: string }
/** What a death's script writes: quest (lower case) -> its stages; and the records that carry the script. `asked`: the stages of
 *  other quests that lines give for the same death (Bedal Alen: TR08_Hlaalu 170, while his script notes TR08_Hlaalu_Alen_A 1 or 5). */
export interface DeathStages { quests: Map<string, Set<number>>; recs: string[]; asked?: [string, number][];
  /** quest -> the stage it must have reached for the script to write at all (0: none). */
  from?: Map<string, number> }

export interface DeathSceneDeps<P extends Who> {
  doc(charId: string): DeathSceneDoc | undefined;
  update(charId: string, fn: (doc: DeathSceneDoc) => void): void;
  /** Is `p` (this very session) in the world, in sight of `cell`? */
  sees(p: P, cell: string): boolean;
  /** Finding 2663: has their page a window open now? */
  inMenu?(p: P): boolean;
  /** Finding 2595: for how many ms has their page said nothing? */
  silentFor?(p: P): number;
  /** Is `p` in `cell` itself, or outdoors beside it, near enough to `at` for the engine to play an animation there? */
  near(p: P, cell: string, at?: { x: number; y: number }): boolean;
  /** Is `p` so far from `spot` that the engine plays no death there? */
  tooFar?(p: P, spot: { x: number; y: number }): boolean;
  /** Where `p` stands, if in `cell` itself. */
  at(p: P, cell: string): { x: number; y: number } | undefined;
  /** Where a page that did not see it fall stands the body up: the actor's own place, by the game's files or a quest. undefined: not known, or indoors. */
  place?(charId: string, cell: string, ref: string): { x: number; y: number } | undefined;
  /** Finding 1481: does `p` look at a friend's world now, in which it is alive? Then it stood up again on their page. */
  livesThere?(p: P, cell: string, ref: string): boolean;
  stagesOf(rec: string): DeathStages | undefined;
  /** Has this session had the time to send what the last one could not? Its report may say that the death was read. */
  allSent?(p: P): boolean;
  /** Finding 1554: no stage, but something else for this one character. */
  doesMore?(rec: string): boolean;
  /** ... and is this (a global, an item, a faction, a topic) what the script on `rec` does? */
  does?(rec: string, kind: string, what: string): boolean;
  /** The refs of `cell` that are dead for this character alone, and what the script on each of them writes at its death. */
  deadIn(charId: string, cell: string): { ref: string; stages: DeathStages }[];
  finished(quest: string, index: number): boolean;
  /** Finding 1555: a counted one that a script had placed is to stand again for its character (`on`), or no longer. */
  owe?(cell: string, ref: string, on: boolean): void;
  /** ... it fell just now: kept with its row, in case the server stops before the page has counted it. undefined: that is over. */
  reading?(cell: string, ref: string, until: { g: string; n: number } | undefined): void;
  /** ... the global that proves it was counted, and what it is for this character now. */
  counter?(charId: string, rec: string): { g: string; now: number } | undefined;
  /** ... and those that stand to be placed again now, also from before a restart. */
  debts?(charId: string): { cell: string; ref: string; rec: string }[];
  /** Is it still dead for them? undefined: the fight it fell in goes on, ask again. */
  dead(charId: string, cell: string, ref: string): boolean | undefined;
  /** Stand it up and let it die on `p`'s page. false: not now. */
  play(p: P, cell: string, ref: string): boolean;
  schedule(fn: () => void, ms: number): void;
  showMs(): number;
}

const low = (j: Record<string, number> | undefined): Map<string, number> => new Map(Object.entries(j ?? {}).map(([q, i]) => [q.toLowerCase(), i]));

export class DeathScenes<P extends Who> {
  /** After the cell state, before the first try: the page is still putting its actors in place. */
  static ARRIVE_MS = 3_000;
  /** Longer for the page that was told of the death itself: it keeps the grant (mwscript OpOnDeath) and may read it on its own once the
   *  body is loaded, then says what the script did up to a second later. Played too soon, the script ran twice. */
  static OWN_READ_MS = 10_000;
  static TICK_MS = 500;
  /** Finding 2595: a page says something every 3 s at the least; after twice that its line is silent. */
  static SPEAKS_MS = 3_000;
  static SILENT_MS = 6_000;
  /** `${charId}|${cell}|${ref}` -> the session watching it now. */
  private readonly watched = new Map<string, number>();
  private readonly waiting = new Set<string>();
  /** The same key -> the last session whose page was told of it. */
  private readonly told = new Map<string, number>();
  constructor(private readonly d: DeathSceneDeps<P>) {}

  private static over(s: DeathScene): DeathScene { return { cell: s.cell, ref: s.ref, rec: s.rec, ...(s.to ? { to: s.to } : {}), ...(s.again ? { again: true as const } : {}), done: true }; }
  private stagesFor(s: DeathScene): DeathStages | undefined {
    return s.to ? { quests: new Map([[s.to[0], new Set([s.to[1]])]]), recs: [s.rec] } : this.d.stagesOf(s.rec) ?? (s.fx ? { quests: new Map(), recs: [s.rec] } : undefined);
  }

  private key(charId: string, cell: string, ref: string): string { return `${charId}|${cell}|${ref}`; }
  private rows(charId: string): DeathScene[] { return this.d.doc(charId)?.deathScenes ?? []; }
  private row(charId: string, cell: string, ref: string): DeathScene | undefined { return this.rows(charId).find((s) => s.cell === cell && s.ref === ref); }

  /** This death is `p`'s own, and their page was just told of it. `cell`: where the actor belongs; `seenIn`: where it fell. */
  onDeath(p: P, cell: string, ref: string, recordId: string, seenIn = cell): void {
    const stages = p.charId ? this.d.stagesOf(recordId.toLowerCase()) : undefined;
    const fx = !stages && !!p.charId && !DeathScenes.isSpawn(ref) && this.d.doesMore?.(recordId.toLowerCase()) === true;
    if (!stages && !fx) return;
    const s = this.scene(p.charId, cell, ref, recordId.toLowerCase(), stages ?? { quests: new Map(), recs: [] }, seenIn === cell ? this.d.at(p, cell) : undefined);
    this.file(p.charId, fx ? { ...s, fx } : s);
    if (fx) this.toRead(p.charId, cell, ref, s.rec);
    this.watch(p, cell, ref, seenIn, seenIn === cell ? s.at ?? this.d.place?.(p.charId, cell, ref) : undefined);
  }

  private scene(charId: string, cell: string, ref: string, rec: string, stages: DeathStages, at?: { x: number; y: number }): DeathScene {
    const j = low(this.d.doc(charId)?.journal);
    const had = Object.fromEntries([...stages.quests.keys()].flatMap((q) => (j.has(q) ? [[q, j.get(q)!]] : [])));
    return { cell, ref, rec, ...(at ? { at: { x: Math.round(at.x), y: Math.round(at.y) } } : {}), ...(Object.keys(had).length ? { had } : {}) };
  }

  private file(charId: string, s: DeathScene): void {
    this.d.update(charId, (doc) => {
      const l = (doc.deathScenes ?? []).filter((x) => x.cell !== s.cell || x.ref !== s.ref);
      l.push(s);
      while (l.length > MAX_DEATH_SCENES) l.splice(Math.max(0, l.findIndex((x) => x.done)), 1);
      doc.deathScenes = l;
    });
  }

  /** The watched ones whose player sees the cell from too far off: nothing falls there, so no time runs, and others may be played. */
  private readonly afar = new Set<string>();
  // Finding 2595: IN SIGHT IS WHAT THE SERVER THINKS. A silent line keeps its player in the world for up to 50 s (net/ws.ts), and the death
  // was struck off as seen by a page that had never been told of it. So the page has to be heard late enough in that time. If it falls
  // silent before, nothing is struck off: when the line speaks again the page gets the death and the order to hide the body (sendDeadHide)
  // at once, and a hidden one's script does not run, so the death is played again. If it never speaks, the scene is open at the end.
  // The body of an actor that a script placed is not hidden: the page reads that death by itself then, and the time begins anew.
  // Finding 2663: BEHIND A WINDOW NOTHING IS READ. 61 of the game's scripts do nothing while a menu is open, and the page keeps the death for them
  // until it closes (finding 2599). The death counted as seen all the same after 8 s, so it was lost with a page that went before the window did.
  /** One watch's clock, asked once a tick. */
  private clock(p: P): () => 'wait' | 'seen' | 'missed' {
    const show = this.d.showMs(), enough = show - DeathScenes.SPEAKS_MS;
    let ran = 0, heard = 0, missed = false;
    return () => {
      if (this.d.inMenu?.(p) === true) return 'wait';
      const quiet = this.d.silentFor?.(p) ?? 0;
      ran += DeathScenes.TICK_MS;
      heard = Math.max(heard, ran - quiet);
      if (heard < enough && quiet >= DeathScenes.SILENT_MS) missed = true;
      if (ran < show || (missed ? quiet >= DeathScenes.SPEAKS_MS : heard < enough)) return 'wait';
      return missed ? 'missed' : 'seen';
    };
  }
  /** The page keeps the body in sight until the script has read the death; else the scene stays owed. `spot`: where it lies. */
  private watch(p: P, cell: string, ref: string, seenIn = cell, spot?: { x: number; y: number }): void {
    const k = this.key(p.charId, cell, ref);
    this.watched.set(k, p.id);
    this.told.delete(k);
    if (this.told.size >= 4096) this.told.delete(this.told.keys().next().value!);
    this.told.set(k, p.id);
    let clock = this.clock(p);
    const again = (ms: number): void => {
      this.watched.delete(k);
      if (this.row(p.charId, cell, ref)?.done !== undefined || this.waiting.has(`${k}|${p.id}`)) return;
      this.waiting.add(`${k}|${p.id}`);
      this.d.schedule(() => this.tryPlay(p, cell, ref), ms);
    };
    const tick = (): void => {
      if (this.watched.get(k) !== p.id) return;
      this.afar.delete(k);
      if (!this.d.sees(p, seenIn)) {
        this.watched.delete(k);
        this.leftUnread(p.charId, cell, ref);
        if (this.row(p.charId, cell, ref)?.done === undefined) log('info', 'quest.death_scene_left', { charId: p.charId, cellKey: cell, refKey: ref });
        return;
      }
      if (this.d.livesThere?.(p, cell, ref) === true) { // finding 1481: played when they see their own world again
        again(4 * DeathScenes.TICK_MS);
        return;
      }
      if (spot && this.d.tooFar?.(p, spot) === true) { this.afar.add(k); this.d.schedule(tick, DeathScenes.TICK_MS); return; }
      const now = clock();
      if (now === 'wait') { this.d.schedule(tick, DeathScenes.TICK_MS); return; }
      if (now === 'missed') {
        log('info', 'quest.death_scene_unheard', { charId: p.charId, cellKey: cell, refKey: ref });
        if (DeathScenes.isSpawn(ref)) { clock = this.clock(p); this.d.schedule(tick, DeathScenes.TICK_MS); return; }
        again(DeathScenes.OWN_READ_MS); // the page may have read it after all, and says so first
        return;
      }
      this.watched.delete(k);
      const s = this.row(p.charId, cell, ref);
      if (s && !s.done) this.file(p.charId, DeathScenes.over(s));
    };
    this.d.schedule(tick, DeathScenes.TICK_MS);
  }

  // Finding 1432: AN ACTOR A SCRIPT PLACED (Ranes Ienith) has no place in the data and its body goes with its owner, so there is
  // nothing to stand up. Its death is filed under its record, and while it is open the actor stays owed (WorldState.owedSpawns):
  // it is placed once more where it stood, alive, as if the killer had come back a moment before the kill.
  static spawnRef(rec: string): string { return `spawn:${rec.toLowerCase()}`; }
  static isSpawn(ref: string): boolean { return ref.startsWith('spawn:'); }
  private spawnRow(charId: string, rec: string): DeathScene | undefined {
    const ref = DeathScenes.spawnRef(rec), s = this.rows(charId).find((x) => x.ref === ref && !x.done), stages = s && this.d.stagesOf(s.rec);
    if (!s || (stages && this.asksFor(charId, stages) && !this.reached(charId, s, stages))) return s;
    this.file(charId, { cell: s.cell, ref, rec: s.rec, done: true });
    return undefined;
  }
  /** Would the script still write something now? The fourth Dark Brotherhood assassin, or Ranes without the writ, is not owed twice. */
  private asksFor(charId: string, stages: DeathStages): boolean {
    const j = low(this.d.doc(charId)?.journal);
    return [...stages.quests].some(([q, set]) => { const now = j.get(q) ?? 0; return now >= (stages.from?.get(q) ?? 0) && now < Math.max(...set); });
  }
  /** Its death is not read yet: it may be on their screen now. */
  spawnOpen(charId: string, rec: string): boolean { return this.spawnRow(charId, rec) !== undefined; }
  /** ... and they have left it. */
  spawnUnread(charId: string, rec: string): boolean {
    const s = this.spawnRow(charId, rec);
    return s !== undefined && !this.watched.has(this.key(charId, s.cell, s.ref));
  }

  /** `p`'s page wrote this stage: the oldest death still open that writes it has been read. */
  onJournal(charId: string, quest: string, index: number): void {
    const s = this.rows(charId).find((x) => !x.done && this.stagesFor(x)?.quests.get(quest.toLowerCase())?.has(index) === true);
    if (!s) return;
    this.file(charId, DeathScenes.over(s));
    this.watched.delete(this.key(charId, s.cell, s.ref));
  }

  // Finding 1554: WHICH DEATH DID THE PAGE READ? No stage tells. A page sends a global once a second, with the value it has by then, so
  // one report may stand for two deaths (`moved` 2), and one death may write two globals (a troll: trollsdead, krishcount). So each
  // death takes one step of each global its script writes, those on the screen before those left behind, the oldest first.
  private readonly unread = new Map<string, { cell: string; ref: string; rec: string; got: Set<string>; shown: boolean; at: number }[]>();
  static KEEP_MS = 30_000;
  private toRead(charId: string, cell: string, ref: string, rec: string, shown = true): void {
    const now = Date.now(), list = (this.unread.get(charId) ?? []).filter((e) => (e.cell !== cell || e.ref !== ref)
      && (now - e.at < DeathScenes.KEEP_MS || this.uncounted.has(e.ref) || this.rows(charId).some((s) => s.cell === e.cell && s.ref === e.ref && !s.done)));
    list.push({ cell, ref, rec, got: new Set(), shown, at: now });
    this.unread.set(charId, list.slice(-MAX_DEATH_SCENES));
  }
  private leftUnread(charId: string, cell: string, ref: string): void {
    for (const e of this.unread.get(charId) ?? []) if (e.cell === cell && e.ref === ref) e.shown = false;
  }

  // Finding 1555: A WEREWOLF'S HUNTER, which a script placed. Its body goes, and no death can be shown again; whoever left before the
  // script had counted it finds it standing once more (WorldState.standAgain, finding 890).
  private readonly uncounted = new Map<string, { charId: string; owed?: true }>();
  spawnUncounted(ref: string): boolean { return this.uncounted.has(ref); }
  onSpawnDeath(p: P, cell: string, ref: string, recordId: string): void {
    const row: { charId: string; owed?: true } = { charId: p.charId };
    this.uncounted.set(ref, row);
    const c = this.d.counter?.(p.charId, recordId), now = Date.now(); // those on the screen before it are counted first, but for one whose count never came
    if (c) this.d.reading?.(cell, ref, { g: c.g, n: c.now + 1 + (this.unread.get(p.charId) ?? []).filter((e) => e.shown && e.ref !== ref
      && (now - e.at < DeathScenes.KEEP_MS || this.uncounted.has(e.ref)) && !e.got.has(`global:${c.g}`) && this.d.does?.(e.rec, 'global', c.g) === true).length });
    this.toRead(p.charId, cell, ref, recordId.toLowerCase());
    let clock = this.clock(p);
    const tick = (): void => {
      if (this.uncounted.get(ref) !== row) return;
      if (this.d.sees(p, cell)) {
        const now = clock();
        if (now === 'missed') clock = this.clock(p); // finding 2595
        if (now !== 'seen') this.d.schedule(tick, DeathScenes.TICK_MS); else { this.uncounted.delete(ref); this.d.reading?.(cell, ref, undefined); }
        return;
      }
      row.owed = true;
      this.leftUnread(p.charId, cell, ref);
      this.d.owe?.(cell, ref, true);
    };
    this.d.schedule(tick, DeathScenes.TICK_MS);
  }

  /** It is placed anew, and the new one's death is a new one. */
  stoodAgain(ref: string): void {
    const u = this.uncounted.get(ref);
    this.uncounted.delete(ref);
    if (u) this.unread.set(u.charId, (this.unread.get(u.charId) ?? []).filter((e) => e.ref !== ref));
  }

  /** `p`'s page reports a global that moved by `moved`, an item, a rank or a topic. */
  onEffect(charId: string, kind: string, what: string, moved = 1): void {
    for (const r of this.rows(charId)) if (r.fx && !r.done && !this.unread.get(charId)?.some((e) => e.cell === r.cell && e.ref === r.ref)) this.toRead(charId, r.cell, r.ref, r.rec, false); // the server restarted
    for (const o of this.d.debts?.(charId) ?? []) if (!this.uncounted.has(o.ref)) {
      this.uncounted.set(o.ref, { charId, owed: true });
      this.toRead(charId, o.cell, o.ref, o.rec, false);
    }
    const all = this.unread.get(charId) ?? [], key = `${kind}:${what.toLowerCase()}`;
    for (const e of [...all.filter((x) => x.shown), ...all.filter((x) => !x.shown)]) {
      if (moved <= 0) return;
      if (e.got.has(key) || this.d.does?.(e.rec, kind, what) !== true) continue;
      e.got.add(key);
      moved--;
      const s = this.row(charId, e.cell, e.ref), u = this.uncounted.get(e.ref);
      if (s?.fx && !s.done) {
        this.file(charId, DeathScenes.over(s));
        this.watched.delete(this.key(charId, s.cell, s.ref));
      }
      if (u?.charId === charId) {
        this.uncounted.delete(e.ref);
        if (u.owed) this.d.owe?.(e.cell, e.ref, false); // the last session's report, sent by this one
      }
    }
  }

  /** Did a stage of this death reach them by another way (a friend's page, party credit)? */
  private reached(charId: string, s: DeathScene, stages: DeathStages): boolean {
    const j = low(this.d.doc(charId)?.journal);
    return [...stages.quests].some(([q, set]) => { const now = j.get(q); return now !== undefined && now !== s.had?.[q] && set.has(now); });
  }

  /** From before the record was kept: counted, dead for them, and a quest under way below every stage the death writes. */
  private stuck(charId: string, stages: DeathStages): string | undefined {
    const doc = this.d.doc(charId), j = low(doc?.journal), kills = low(doc?.kills);
    const under = (q: string, below: number): boolean => { const now = j.get(q); return now !== undefined && now < below && !this.d.finished(q, now); };
    const asks = [...stages.quests].some(([q, set]) => under(q, Math.min(...set))
      // A mere note of the deed (a stage of 1 to 5 in a log of its own) is never begun before: the quest it serves is.
      || (!j.has(q) && Math.min(...set) <= 5 && stages.asked?.some(([o, i]) => under(o, i)) === true));
    return asks ? stages.recs.find((r) => (kills.get(r) ?? 0) > 0) : undefined;
  }

  /** `p` was just sent the state of `cell`. */
  onArrive(p: P, cell: string): void {
    if (!p.charId) return;
    const mine = this.rows(p.charId).filter((s) => s.cell === cell && !DeathScenes.isSpawn(s.ref));
    const due = mine.filter((s) => !s.done).map((s) => s.ref);
    for (const { ref, stages } of this.d.deadIn(p.charId, cell)) {
      if (mine.some((s) => s.ref === ref)) continue;
      const rec = this.stuck(p.charId, stages);
      if (rec === undefined) continue;
      this.file(p.charId, this.scene(p.charId, cell, ref, rec, stages));
      due.push(ref);
      log('info', 'quest.death_scene_old', { charId: p.charId, cellKey: cell, refKey: ref, recordId: rec });
    }
    for (const ref of due) {
      const k = this.key(p.charId, cell, ref);
      if (this.watched.get(k) === p.id || this.waiting.has(`${k}|${p.id}`)) continue;
      this.watched.delete(k); // an earlier session's
      this.waiting.add(`${k}|${p.id}`);
      this.d.schedule(() => this.tryPlay(p, cell, ref), this.told.get(k) === p.id ? DeathScenes.OWN_READ_MS : DeathScenes.ARRIVE_MS);
    }
  }

  private tryPlay(p: P, cell: string, ref: string): void {
    const w = `${this.key(p.charId, cell, ref)}|${p.id}`, s = this.row(p.charId, cell, ref);
    if (!s || s.done || !this.d.sees(p, cell)) { this.waiting.delete(w); return; }
    const stages = this.stagesFor(s);
    const dead = this.d.dead(p.charId, cell, ref);
    if (!stages || dead === false || this.reached(p.charId, s, stages)) {
      this.waiting.delete(w);
      this.file(p.charId, DeathScenes.over(s));
      return;
    }
    // One death at a time: a second script would read journal, crime level and dead counts in the middle of the first.
    const busy = [...this.watched].some(([k, id]) => id === p.id && !this.afar.has(k));
    // The page that saw it fall still has the body there; a new one stands it at its own place.
    const own = this.d.place?.(p.charId, cell, ref), spot = this.told.get(this.key(p.charId, cell, ref)) === p.id ? s.at ?? own : own ?? s.at;
    if (dead === undefined || busy || this.d.inMenu?.(p) === true || (s.fx && this.d.allSent?.(p) === false) || !this.d.near(p, cell, spot) || !this.d.play(p, cell, ref)) { this.d.schedule(() => this.tryPlay(p, cell, ref), 4 * DeathScenes.TICK_MS); return; }
    this.waiting.delete(w);
    log('info', 'quest.death_scene_played', { charId: p.charId, cellKey: cell, refKey: ref, recordId: s.rec });
    if (s.fx) this.toRead(p.charId, cell, ref, s.rec);
    this.watch(p, cell, ref, cell, spot);
  }
}
