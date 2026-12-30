// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 1306: the original stops the world while a movie plays; this one goes on, and an
// NPC could kill a character whose player was watching (worst: the werewolf change, outdoors at
// nightfall). So a character is protected (protection.ts, the revive's own shield, server and peer)
// while a STORY movie plays.
//
// A page cannot make itself invulnerable with it:
//   - only a movie the retail scripts play for this character at this stage (MOVIES below), each once
//     (a page closed in the middle sees the scene again, finding 734: three tries), the nightly
//     change once a night; never one a player can call up (the Ring of Hircine, the viewing ring);
//   - an honest page sends NOTHING while a movie is up (finding 734), so the first frame of any kind
//     ends the protection before it is handled: whoever is protected does nothing at all;
//   - not in a fight, and two minutes at the most.

import type { PlayerDoc } from '../persist/playerstore';
import type { Player } from './players';
import type { Protection } from './protection';
import { charGlobal, charStage, isLycanthrope } from './playerstate';
import { daysPassed } from './worldtime';
import { log } from '../log';

/** The longest protection (the retail story movies run well under it). */
export const MOVIE_MAX_MS = 120_000;
/** What a peer is told at a time, said again every MOVIE_RENEW_MS: a server that died leaves nobody
 *  untouchable for longer (and the peer's own cap is 60 s); a peer that (re)starts hears of it. */
export const MOVIE_HOLD_MS = 25_000;
const MOVIE_RENEW_MS = 10_000;
/** A story movie a page closed in the middle plays again; this often it is protected. */
const TRIES = 3;

type Clock = { gameHour: number; day: number; month: number; year: number };
/** Which night it is on the character's own clock (`rested`: their rest offset): noon to noon. */
export function nightOf(t: Clock, rested: number): number {
  return Math.floor((daysPassed(t) * 24 + t.gameHour + rested - 12) / 24);
}
const hourOf = (t: Clock, rested: number): number => (((t.gameHour + rested) % 24) + 24) % 24; // below 0: days away (finding 748)

interface Movie { when(doc: PlayerDoc, p: Player): boolean; nightly?: true }
const stage = (doc: PlayerDoc, q: string): number => Math.max(0, charStage(doc, q));
// WereChangeScript (Bloodmoon.esm) plays its movies for PCWerewolf 1; -2 is the Ring of Hircine at work.
const wolf = (doc: PlayerDoc): boolean => charGlobal(doc, 'pcwerewolf') === 1
  || (charGlobal(doc, 'pcwerewolf') === undefined && isLycanthrope(doc));
const dream = (from: string, below: number): Movie => ({ when: (d) => wolf(d) && stage(d, from) < below });
const dreamAt = (q: string, at: number): Movie => ({ when: (d) => wolf(d) && stage(d, q) === at });
/** Every movie a retail script plays for the story, and when (the scripts' own conditions, as far as
 *  the server knows them; storymovie1306.test.ts holds the list against the ESMs). */
export const MOVIES: ReadonlyMap<string, Movie> = new Map<string, Movie>([
  ['mw_cavern.bik', { when: (d, p) => p.cellKey?.toLowerCase() === 'cavern of the incarnate' && stage(d, 'a2_6_incarnate') < 50 }], // MoonAndStar
  ['mw_end.bik', { when: (d) => stage(d, 'c3_destroydagoth') >= 20 && stage(d, 'c3_destroydagoth') < 50 }], // AzuraEnd
  ['bm_werewolf1.bik', { when: wolf }], // WereChangeScript: the first change
  ['bm_werewolf2.bik', { when: wolf, nightly: true }], // every later one
  ['bm_ceremony1.bik', dream('bm_ceremony2', 10)],
  ['bm_ceremony2.bik', dreamAt('bm_ceremony2', 50)],
  ['bm_bearhunt1.bik', dream('bm_bearhunt2', 10)],
  ['bm_bearhunt2.bik', dreamAt('bm_bearhunt2', 50)],
  ['bm_frostgiant1.bik', dream('bm_frostgiant2', 10)],
  ['bm_frostgiant2.bik', dreamAt('bm_frostgiant2', 70)],
  ['bm_wereend.bik', { when: (d) => wolf(d) && stage(d, 'bm_frostgiant2') >= 100 && stage(d, 'bm_wildhunt') < 25 }],
  ['bm_endgame.bik', { when: (d) => stage(d, 'bm_wildhunt') >= 92 && stage(d, 'bm_wildhunt') < 100 }], // mazegate3Script
]);

type Timer = unknown;
/** PlayerDoc.movies: movie -> the night (0 for a story movie) and how often it was protected there. */
export type SeenMovies = Record<string, { at: number; n: number }>;
export interface StoryMovieDeps {
  setTimer(fn: () => void, ms: number): Timer;
  clearTimer(t: Timer): void;
  protection: Protection;
  doc(charId: string): PlayerDoc | undefined;
  save(charId: string, seen: SeenMovies): void;
  /** Struck or was struck a moment ago. */
  fighting(p: Player): boolean;
  /** Downed, or lying dead for the respawn wait. */
  down(id: number): boolean;
  time(): Clock;
  /** The hours of rest the character's clock is ahead of the world's. */
  rested?(doc: PlayerDoc): number;
  toPeers(body: { id: number; ms: number }): void;
  /** Somebody became untouchable: push the peers' PvpPairs table. */
  changed(): void;
}
interface Showing { charId: string; video: string; at: number; renew?: Timer; end: Timer }

export class StoryMovies {
  private readonly showing = new Map<number, Showing>();
  constructor(private readonly d: StoryMovieDeps) {}

  /** The page: a script started this movie. */
  start(p: Player, said: string): void {
    if (p.system === true || !p.inWorld) return;
    const video = said.toLowerCase();
    const why = this.refusal(p, video);
    if (typeof why === 'string') { log('info', 'movie.unprotected', { id: p.id, video: MOVIES.has(video) ? video : '?', why }); return; }
    this.note(p.charId, video, why.at, why.n + 1);
    this.d.protection.protect(p.id, MOVIE_MAX_MS);
    const s: Showing = { charId: p.charId, video, at: why.at, end: this.d.setTimer(() => this.end(p.id, 'too_long'), MOVIE_MAX_MS) };
    this.showing.set(p.id, s);
    this.tellPeers(p.id, s);
    this.d.changed();
    log('info', 'movie.protected', { id: p.id, video });
  }

  private refusal(p: Player, video: string): string | { at: number; n: number } {
    const movie = MOVIES.get(video);
    const doc = this.d.doc(p.charId);
    if (!movie || !doc) return 'no_story_movie';
    if (!movie.when(doc, p)) return 'not_their_stage';
    let at = 0;
    if (movie.nightly) {
      const t = this.d.time(), rested = this.d.rested?.(doc) ?? 0, h = hourOf(t, rested);
      if (h >= 7 && h < 20) return 'not_at_night'; // the script changes from 21:00 to 6:00; the two clocks may differ a little
      at = nightOf(t, rested);
    }
    const seen = doc.movies?.[video];
    const n = seen?.at === at ? seen.n : 0;
    if (n >= TRIES) return 'seen';
    if (this.d.down(p.id)) return 'down';
    if (this.d.fighting(p)) return 'fighting';
    if (this.d.protection.is(p.id)) return 'protected';
    return { at, n };
  }

  private note(charId: string, video: string, at: number, n: number): void {
    this.d.save(charId, { ...this.d.doc(charId)?.movies, [video]: { at, n } });
  }

  private tellPeers(id: number, s: Showing): void {
    if (!this.d.protection.is(id)) { this.end(id, 'lifted'); return; } // staff
    this.d.toPeers({ id, ms: MOVIE_HOLD_MS });
    s.renew = this.d.setTimer(() => this.tellPeers(id, s), MOVIE_RENEW_MS);
  }

  /** Any frame of this page, before it is handled: the movie is over (or never was one). */
  heard(p: Player): void { if (this.showing.size > 0) this.end(p.id, 'over'); }
  /** The page is gone: the scene plays again at the next login (finding 734). */
  left(id: number): void { this.end(id, 'left'); }

  private end(id: number, why: 'over' | 'left' | 'too_long' | 'lifted'): void {
    const s = this.showing.get(id);
    if (!s) return;
    this.showing.delete(id);
    this.d.clearTimer(s.end);
    if (s.renew !== undefined) this.d.clearTimer(s.renew);
    if (why !== 'left') this.note(s.charId, s.video, s.at, TRIES); // seen
    this.d.protection.lift(id, true);
    this.d.toPeers({ id, ms: 0 });
    log('info', 'movie.over', { id, video: s.video, why });
  }
}
