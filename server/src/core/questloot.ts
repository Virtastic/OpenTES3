// OT3-337 / OT3-338: QUEST LOOT FROM A BODY, ONCE PER CHARACTER. A quest item (content-table
// questItems, derived from the data) carried by an actor (questCarriers: Sunder on Dagoth Vemyn,
// the Morag Tong writ items) is every credited character's. A private fight's corpse cannot be
// looted (the variant is gone, the original stands for others), so its members are owed the item
// at once; a shared corpse is looted from each character's own view while it lies there (the
// credited killer too, though their `dead` fact puts the ref out of their phase: worldstate.ts
// sharedCorpseOf, OT3-785), and
// whoever has not taken it by the grace is owed it then (their `dead` fact hides the body once
// the shared row resets). Once: the take and the grant both file "cell|ref|item" on the
// character (questLoot).
//
// What is owed is written on the character's doc (questLootOwed) at the death, while they are
// online and credited, and paid when it falls due and they are in the world: a co-fighter who
// disconnected before the grace ran out, or a server restart in between, used to lose the item
// for good (the actor stays dead for them, so there is no second kill).

export const MAX_QUEST_LOOT = 512; // taken/granted keys kept per character
export const MAX_QUEST_LOOT_OWED = 64; // owed bodies kept per character (oldest go first)

export interface OwedLoot { cell: string; ref: string; items: string[]; due: number; rec?: string }

export interface QuestLootDoc { questLoot?: string[]; questLootOwed?: OwedLoot[] }

export interface QuestLootDeps<P> {
  enabled(): boolean;
  graceMs(): number;
  items(recordId: string): string[];
  doc(charId: string): QuestLootDoc | undefined;
  update(charId: string, fn: (doc: QuestLootDoc) => void): void;
  /** The character's in-world, non-system player, or undefined. */
  online(charId: string): P | undefined;
  give(p: P, cellKey: string, refKey: string, item: string): void;
  /** Finding 1389: this character had the item from that actor in talk before: the body has none for them. */
  hadInTalk?(charId: string, recordId: string, item: string): boolean;
  /** ... and what they had so is not on their copy of a body that lies there for everybody either (worldstate.ts offTheBody). */
  offBody?(p: P, cellKey: string, refKey: string, item: string): void;
  /** Finding 2468: this item is only paid together with that one (the prize of Hircine's aspects with their key). */
  paidWith?(recordId: string, item: string): string | undefined;
  metric(result: 'granted' | 'owed' | 'offline' | 'had'): void;
  schedule(fn: () => void, ms: number): void;
  now(): number;
  /** OT3-758: take a private kill's body off its members' screens (the loot was just paid). */
  hideBody?(charIds: string[], cellKey: string, refKey: string): void;
}

const talkKey = (recordId: string, item: string): string => `talk|${recordId.toLowerCase()}|${item.toLowerCase()}`;

export class QuestLoot<P> {
  /** Finding 2005: charId -> when they are asked again. */
  private readonly waits = new Map<string, number>();
  constructor(private readonly d: QuestLootDeps<P>) {}

  has(charId: string, key: string): boolean {
    return (this.d.doc(charId)?.questLoot ?? []).includes(key);
  }

  /** OT3-386: has the character already taken this quest item from this ref? */
  hasTaken(charId: string, cellKey: string, refKey: string, itemId: string): boolean {
    return !!charId && this.has(charId, `${cellKey}|${refKey}|${itemId.toLowerCase()}`);
  }

  /** The character took this quest item from a container or corpse (it never depletes). */
  noteTaken(charId: string, cellKey: string, refKey: string, itemId: string): void {
    this.note(charId, `${cellKey}|${refKey}|${itemId.toLowerCase()}`);
  }

  /** Finding 1722: they laid it back where they had it from. */
  forgetTaken(charId: string, cellKey: string, refKey: string, itemId: string): void {
    const key = `${cellKey}|${refKey}|${itemId.toLowerCase()}`;
    if (charId && this.has(charId, key)) this.d.update(charId, (doc) => { doc.questLoot = (doc.questLoot ?? []).filter((k) => k !== key); });
  }

  /** Finding 1389: a line of this actor's gave them this item (`had`), or they gave it back to the same one. Asked by hadInTalk where the journal
   *  cannot say it: a stage that is written without the item too, or a thing that can go back. */
  noteTalk(charId: string, recordId: string, item: string, had: boolean): void {
    const key = talkKey(recordId, item);
    if (had) this.note(charId, key);
    else if (charId && this.has(charId, key)) this.d.update(charId, (doc) => { doc.questLoot = (doc.questLoot ?? []).filter((k) => k !== key); });
  }
  hadFrom(charId: string, recordId: string, item: string): boolean { return !!charId && this.has(charId, talkKey(recordId, item)); }

  private note(charId: string, key: string): void {
    if (!charId || this.has(charId, key)) return;
    this.d.update(charId, (doc) => {
      const l = (doc.questLoot ??= []);
      l.push(key);
      if (l.length > MAX_QUEST_LOOT) l.splice(0, l.length - MAX_QUEST_LOOT);
    });
  }

  /** These characters now hold `dead` for this actor (phase/fork.ts onDead). */
  onDead(charIds: string[], cellKey: string, refKey: string, recordId: string | undefined, how: 'fork' | 'shared',
    opts: { hide?: boolean } = {}): void {
    if (!this.d.enabled() || !recordId) return;
    const items = this.d.items(recordId);
    if (items.length === 0) return;
    const wait = how === 'fork' ? 0 : Math.max(0, this.d.graceMs());
    const due = this.d.now() + wait;
    for (const c of new Set(charIds)) {
      if (!c) continue;
      // Finding 1389: a body everybody shares lies there with what the simulator's copy of them never gave away: not for who had it in talk,
      // from now on and not only when it is paid.
      const p = how === 'shared' ? this.d.online(c) : undefined;
      if (p) for (const i of items) if (!this.has(c, `${cellKey}|${refKey}|${i}`) && this.d.hadInTalk?.(c, recordId, i) === true) this.d.offBody?.(p, cellKey, refKey, i);
      this.d.update(c, (doc) => {
        const owed = (doc.questLootOwed ??= []);
        const at = owed.findIndex((o) => o.cell === cellKey && o.ref === refKey);
        if (at >= 0) owed.splice(at, 1);
        owed.push({ cell: cellKey, ref: refKey, items: [...items], due, rec: recordId.toLowerCase() });
        if (owed.length > MAX_QUEST_LOOT_OWED) owed.splice(0, owed.length - MAX_QUEST_LOOT_OWED);
      });
      this.d.metric('owed');
    }
    const pay = (): void => { for (const c of new Set(charIds)) this.settle(c); };
    if (wait === 0) pay();
    else this.d.schedule(pay, wait);
    // OT3-758: a private fight's corpse is nobody's to loot (the copy is gone, the original stands
    // for everyone else: a take is refused absent_in_phase), and its quest loot is in the pack
    // now. Left lying (OT3-269 keeps a fork's corpse until the next load of the cell) it invited
    // a take the server refused with "That is not here in the story you are in"; gone at once (a
    // take in the first seconds after the kill met the refusal too: OT3-758's acceptance), it
    // reads as vanilla's looted body cleared away.
    // OT3-807: not for a script kill paid at its capture (hide: false): the body is still the scene
    // (Dandras's deathbed: the hide reached A before his ForceGreeting, which returns early on a
    // disabled actor, so TR_DBHunt 100 was never written).
    if (how === 'fork' && opts.hide !== false) this.d.hideBody?.([...new Set(charIds)].filter(Boolean), cellKey, refKey);
  }

  /** Pay what is due to this character, if they are in the world. Called when a grace runs out
   *  and when the character joins (a restart dropped the timer, or they were away). */
  settle(charId: string): void {
    this.payDue(charId);
    this.askAgain(charId);
  }

  /** Finding 2005: WHAT IS NOT DUE YET IS ASKED FOR AGAIN WHEN IT IS. The timer that wakes a payment can be a millisecond ahead of
   *  the clock (one kill in six); whoever was asked in that moment was skipped until their next join, and so was
   *  whoever joined before the grace was over after a restart had taken the timer. */
  private askAgain(charId: string): void {
    const owed = this.d.doc(charId)?.questLootOwed;
    if (!owed?.length || !this.d.online(charId)) return; // away: the join asks
    const next = Math.min(...owed.map((o) => o.due)), set = this.waits.get(charId);
    if (set !== undefined && set <= next) return;
    this.waits.set(charId, next);
    this.d.schedule(() => {
      if (this.waits.get(charId) === next) this.waits.delete(charId);
      this.settle(charId);
    }, Math.min(3_600_000, Math.max(1, next - this.d.now()))); // at most an hour: a clock set back a year is no timer's length
  }

  private payDue(charId: string): void {
    const owed = this.d.doc(charId)?.questLootOwed;
    if (!owed?.length) return;
    const now = this.d.now();
    const due = owed.filter((o) => o.due <= now);
    if (due.length === 0) return;
    const p = this.d.online(charId);
    if (!p) { this.d.metric('offline'); return; } // kept: paid at their next join
    for (const o of due) {
      // Finding 2468: who had the key before (from the body, or paid by an earlier version, when a take of the prize was not noted) is
      // paid no prize for it.
      const before = new Set(o.items.filter((i) => this.has(charId, `${o.cell}|${o.ref}|${i}`)));
      for (const item of o.items) {
        const key = `${o.cell}|${o.ref}|${item}`;
        if (this.has(charId, key)) continue; // looted it themselves, or already given
        const lead = o.rec === undefined ? undefined : this.d.paidWith?.(o.rec, item);
        if (lead !== undefined && before.has(lead)) continue;
        this.note(charId, key);
        if (o.rec !== undefined && this.d.hadInTalk?.(charId, o.rec, item) === true) { this.d.metric('had'); continue; } // finding 1389
        this.d.give(p, o.cell, o.ref, item);
        this.d.metric('granted');
      }
    }
    this.d.update(charId, (doc) => {
      doc.questLootOwed = (doc.questLootOwed ?? []).filter((o) => o.due > now);
      if (doc.questLootOwed.length === 0) delete doc.questLootOwed;
    });
  }
}
