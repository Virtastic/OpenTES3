// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-1063 findings 2695, 2696: WHOSE DEATH WOULD END A QUEST FOR GOOD, AND WHEN THEY RISE. In the original one loads a saved game; here is none.
// One row for each: who, on which steps, after how many game hours, where they then stand, and the stage their death had written, if it is taken back.
// The return itself is respawndead.ts (`needed`).
//
// THE RULE (decided on 25 December 2026, OT3-3715), so that the next one needs no new decision: a person whose death ends a line, for whom the original
// has no line of its own, and whom the player did not kill, rises after two game hours for the characters on that step.
//
// The form for the build of 1 January (OT3-3734, OT3-3715). ot3-jan-risen has the whole table (Krish and Satyana too): its file takes this one's place.
import type { Fact } from './facts';
import { LENT_UNTIL_HOURS } from './respawndead';

/** What a row may ask about a character. Each answer is looked up when it is asked for: rows are read every two seconds for everybody. */
export interface Tale {
  /** The stage of a quest (0: not begun). */
  at(quest: string): number;
  global(name: string): number;
  /** Dead for this character: counted, or dead in their own world. */
  dead(recordId: string): boolean;
  /** Their last death was by this character's own hand (ownHand). */
  slain(recordId: string): boolean;
}
export interface Comeback {
  who: string;
  /** Game hours from the moment the row holds. */
  hours: number;
  /** From which stage until which. */
  while(t: Tale): boolean;
  /** Where they stand then, and what else a quest had done to them: a death takes all of it. */
  post?: Fact;
  /** The stage their death wrote, and the one it goes back to. */
  undo?: { quest: string; from: number; to: number };
  /** Only if they are needed when the hours are over as well. */
  still?: true;
  /** They were on the way with this character, and are again. */
  walks?(t: Tale): boolean;
  /** The [rules] switch that takes the row out. */
  rule: 'secondTry';
}

/** Is this row's person to rise for them? */
export const rises = (row: Comeback, t: Tale): boolean => row.while(t) && !t.slain(row.who);

/** Did they kill her with their own hand and on purpose? They struck her in her last half minute, and either she was fighting them (the game's own word
 *  for an assault: whoever walks with somebody forgives three blows), or she stood in peace. A blow that goes astray hits one who walks with them, and that
 *  is no murder. Whoever does not walk with them turns on them at the first blow, in the original too: then it counts, astray or not. */
export const ownHand = (d: { struck: boolean; fightsThem: boolean; fights: boolean; walks: boolean }): boolean => d.struck && (d.fightsThem || (!d.fights && !d.walks));

/** The heading a script gives a person, in minutes of a degree. */
const minutes = (n: number): number => (n / 60) * (Math.PI / 180);

export const COMEBACKS: readonly Comeback[] = [
  { // Only he can write CO_12 110, and the colony waits for that number (2695). The attack is over (its script writes 100 for these two deaths and then
    // ends itself), and the character has not gone over to Carnius. At 100 his death writes nothing: one second try. The post is the one the colony's
    // script gave him before the attack (Position ... 90); his first spot is from before the houses stood.
    who: 'falco galenus', hours: LENT_UNTIL_HOURS, rule: 'secondTry', still: true,
    while: (t) => t.at('co_12') === 200 && t.at('co_12a') < 5 && t.at('co_choice') !== 50 && t.global('colonyside') !== 2
      && t.dead('capiton popillius') && t.dead('cimber valerius'),
    post: { t: 'moved', cell: '-25,19', pos: [-199788.719, 160287.656, 995.345], rot: [0, 0, minutes(90)], here: true },
    undo: { quest: 'co_12', from: 200, to: 100 },
  },
  { // Nobody else speaks of the grove (40) or can heal the roots (90), and Falco and Carnius wait for 90. His own script shows him from 10 on. At 60 he
    // was on the way, and has no second line that sets out: he comes along again by himself, as Krish does.
    who: 'unel lloran', hours: LENT_UNTIL_HOURS, rule: 'secondTry', still: true,
    while: (t) => t.at('co_10') >= 10 && t.at('co_10') < 90,
    post: { t: 'enabled' },
    walks: (t) => t.at('co_10') === 60,
  },
  { // Only he asks where the house is to stand (40); after that the colony's clock builds it. The estate is spoken of after `Colony_update` 70, whose
    // script gives him this place. At 30 it is as with Unel at 60.
    who: 'aldam berendus', hours: LENT_UNTIL_HOURS, rule: 'secondTry', still: true,
    while: (t) => t.at('co_estate') >= 10 && t.at('co_estate') < 40,
    post: { t: 'moved', cell: '-25,19', pos: [-197491.906, 160314.453, 893.186], rot: [0, 0, minutes(180)] },
    walks: (t) => t.at('co_estate') === 30,
  },
  { // The main quest: only on her way to Kaushad's yurt is 47 written, he names nobody without it, and nobody speaks of her death. She stands in Tel Aruhn
    // again and has a line that sets out at 45 and 46, as often as she is asked. From 47 on nothing needs her but a shirt.
    who: 'falura llervu', hours: LENT_UNTIL_HOURS, rule: 'secondTry',
    while: (t) => t.at('b3_zainabbride') >= 20 && t.at('b3_zainabbride') < 47,
    post: { t: 'enabled' },
  },
  { // Her father gives 100 for her 70 only, and House Redoran's last two ranks ask for that 100. She can be asked again at any time.
    who: 'nartise arobar', hours: LENT_UNTIL_HOURS, rule: 'secondTry',
    while: (t) => t.at('hr_arobarkidnap') >= 10 && t.at('hr_arobarkidnap') < 70,
    post: { t: 'enabled' },
  },
  { // 144 is written when she is out of the prison, full of guards; Percius garrisons the stronghold for that alone, and no councillor is made without it.
    // At 141 she has no second line that sets out.
    who: 'frelene acques', hours: LENT_UNTIL_HOURS, rule: 'secondTry',
    while: (t) => t.at('hr_stronghold') >= 130 && t.at('hr_stronghold') < 144,
    post: { t: 'enabled' },
    walks: (t) => t.at('hr_stronghold') === 141,
  },
];

export interface StagesBackDeps {
  rows: readonly Comeback[];
  online(): Iterable<{ charId: string; system?: boolean; bot?: boolean }>;
  tale(charId: string): Tale;
  /** Dead for this character, or lying there as a body that will stand up again (finding 2539). */
  down(charId: string, who: string): boolean;
  /** The stage goes back in the record and on the page. False: their page is not ready yet. */
  undo(charId: string, row: Comeback): boolean;
}

/** The stage of a death, and the one who died lives: just back, a stop of the server came between the two steps, or they died in a friend's fight only (1288). */
export class StagesBack {
  /** The page's word that they died (the stage) and the simulator's come by two ways: only after this long is "the stage, and they live" believed. */
  static SETTLED_MS = 60_000;
  private since = new Map<string, number>();
  constructor(private deps: StagesBackDeps, private now: () => number = Date.now) {}

  /** At once: they have just been stood up. */
  undo(charId: string, row: Comeback): boolean { return this.deps.undo(charId, row); }

  /** The 2 s pass. */
  sweep(): void {
    const seen = new Set<string>();
    for (const row of this.deps.rows) {
      if (!row.undo) continue;
      for (const p of this.deps.online()) {
        if (p.system === true || p.bot === true) continue;
        const t = this.deps.tale(p.charId), key = `${p.charId} ${row.who}`;
        if (t.at(row.undo.quest) !== row.undo.from || !row.while(t) || this.deps.down(p.charId, row.who)) continue;
        seen.add(key);
        const from = this.since.get(key) ?? this.now();
        this.since.set(key, from);
        if (this.now() - from >= StagesBack.SETTLED_MS && this.deps.undo(p.charId, row)) seen.delete(key);
      }
    }
    for (const k of this.since.keys()) if (!seen.has(k)) this.since.delete(k);
  }
}
