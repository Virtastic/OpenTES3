// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2255 (finding 708): THE PAGE IS TOLD WHO WALKS WITH ITS PLAYER.
//
// "Wait here" is a line's result on the page's own copy of the NPC: it takes the Follow off that copy, and the page reports
// the change (companion.lua). A page that did not start the walk itself has no Follow there: after a login, when the server takes the
// walk up again (escort.ts, worldstate.ts rebindFollows), or when a script's order began it (scriptorders.ts: a bought
// slave). "Wait here" then changed nothing, nothing was reported, and the NPC kept following.
//
// So the leader's page is told once per session and walk (ActorWalk `walks: true`), when it can see the NPC, and told when
// that walk is over (`walks: false`): a Follow left on the copy would make the next "come along" no change either. The page
// puts the walk on its copy without claiming it (actors.lua noteWalk), and leaves one it claimed itself alone. Both messages go to
// that page only, and name the NPC by its ref: a page has one body per ref, whichever copy it stands for.
import { log } from '../log';
import { objRefToJs, parseRefKey } from '../proto/ref';
import type { JsLike } from '../proto/lser';
import type { EscortOrder } from './walkend';

export interface Walk { refKey: string; cellKey: string; escort?: EscortOrder }

export interface WalkToldDeps<P extends { id: number }> {
  online(): Iterable<P>;
  /** Everybody who walks with this session's player as theirs: private copies and shared followers. */
  walksOf(p: P): Iterable<Walk>;
  sees(p: P, cellKey: string): boolean;
  send(p: P, body: Record<string, JsLike>): void;
}

export class WalkTold<P extends { id: number }> {
  /** Session id -> refKey -> the cell it was said for. */
  private readonly said = new Map<number, Map<string, string>>();

  constructor(private readonly deps: WalkToldDeps<P>) {}

  /** The 2 s pass, after the escorts' own. */
  sweep(): void {
    const here = new Set<number>();
    for (const p of this.deps.online()) {
      here.add(p.id);
      const had = this.said.get(p.id);
      const now = new Set<string>();
      for (const w of this.deps.walksOf(p)) {
        now.add(w.refKey);
        if (this.said.get(p.id)?.has(w.refKey) || !this.deps.sees(p, w.cellKey)) continue;
        if (!this.say(p, w.refKey, w.cellKey, { walks: true, ...(w.escort ? { escort: { ...w.escort } } : {}) })) continue;
        let mine = this.said.get(p.id);
        if (!mine) this.said.set(p.id, mine = new Map());
        mine.set(w.refKey, w.cellKey);
      }
      for (const [refKey, cellKey] of had ?? []) {
        if (now.has(refKey)) continue;
        had!.delete(refKey);
        this.say(p, refKey, cellKey, { walks: false });
      }
      if (had?.size === 0) this.said.delete(p.id);
    }
    for (const id of this.said.keys()) if (!here.has(id)) this.said.delete(id);
  }

  private say(p: P, refKey: string, cellKey: string, what: Record<string, JsLike>): boolean {
    const ref = parseRefKey(refKey);
    if (!ref) return false;
    this.deps.send(p, { ...objRefToJs(ref), cellKey, epoch: 0, ...what });
    log('debug', 'actor.walk_told', { to: p.id, cellKey, key: refKey, walks: what['walks'] === true });
    return true;
  }
}
