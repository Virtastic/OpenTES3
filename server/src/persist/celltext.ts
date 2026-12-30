// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
//
// OT3-3142 (finding 2054): the text of a room's record, made with less work. The bytes are JSON.stringify's.
//
// A room's record holds each character's own copy of each chest and body they took from
// (`containers[ref].views`, `forkCorpses[ref].views`). In a room a thousand people have looted
// that is 3 MB, and one take turned all of it into text three times: before the op, to be able to
// undo it (CellStore.snapshotCell), for world.db, and for the redo record in players.db (that one is still
// made, of the text that is there: persist/atomic.ts).
//
// Here the text of each copy is kept from the last time it was made. Whoever changes a room says so
// (CellStore.markDirty); the paths that are walked all day say WHICH copies they changed as well,
// and only those are made again. A mark that names nothing throws all kept texts of the room away:
// slow, and right. The text belongs to the copy itself, the object: one that is new, replaced or gone
// needs no word. What does is a copy changed in place, and a path that forgets it would write an old
// one, which is a thing lost or doubled. Hence the comparison with the plain text: under node:test
// every time; in a running server at every CHECK_EVERY-th write of a room, when it leaves memory and
// once a day (CellStore), and the plain one counts.
import type { CellDoc } from './cellstore';

/** One character's copy of a chest ('c', `containers`) or of a body of their own ('f', `forkCorpses`). */
export type Copy = readonly [kind: 'c' | 'f', refKey: string, charId: string];
/** For markDirty: the room changed, no character's copy did. */
export const NO_COPIES: readonly Copy[] = [];

type Views = Record<string, object>;
type Row = Record<string, unknown> & { views?: Views };

const TEST = process.env.NODE_TEST_CONTEXT !== undefined;
/** `keepFrom`: fewer copies than this in one chest are made again each time: that costs nothing, and nothing can go stale.
 *  Under node:test every copy's text is kept, and `check` compares each record with JSON.stringify's: the whole suite looks
 *  for a path that names too little. */
export const textSeam = { keepFrom: TEST ? 1 : 16, check: TEST };
/** A room's record is compared with the plain text at every so many writes. */
export const CHECK_EVERY = 50;

/** The row of a record that can hold copies. */
function copyRow(doc: CellDoc, kind: 'c' | 'f', refKey: string): Row | undefined {
  return (kind === 'c' ? doc.containers : doc.forkCorpses)?.[refKey] as Row | undefined;
}

/** The record as JSON.stringify writes it, without `taken` (it has rows of its own, OT3-508). */
export function plainText(doc: CellDoc): string {
  if (!('taken' in doc)) return JSON.stringify(doc);
  const { taken: _t, ...rest } = doc;
  return JSON.stringify(rest);
}

export class CellText {
  /** Each copy's text, by the copy itself. */
  private readonly one = new WeakMap<object, string>();
  /** All copies of one row together: true as long as they are the same objects under the same names, and none was dropped. */
  private readonly all = new WeakMap<Views, { chars: string[]; copies: object[]; text: string }>();
  /** Records of which something is kept, and how often each was written since it was last compared. */
  private readonly kept = new WeakMap<CellDoc, number>();
  /** The same for the texts taken to undo an op; a count of its own, because each op takes one and then writes. */
  private readonly undos = new WeakMap<CellDoc, number>();

  /** `copies` of `doc` changed; undefined = any may have. */
  drop(doc: CellDoc | undefined, copies: readonly Copy[] | undefined): void {
    if (!doc) return; // (Not "nothing is kept of this record": a body's row walks from one cell's record into another's, its copies and their texts with it.)
    if (copies) for (const [kind, refKey, charId] of copies) this.forget(copyRow(doc, kind, refKey)?.views, charId);
    else for (const rows of [doc.containers, doc.forkCorpses]) for (const r of Object.values(rows ?? {})) this.forget((r as Row).views);
  }
  private forget(views: Views | undefined, charId?: string): void {
    if (!views) return;
    this.all.delete(views);
    for (const own of charId === undefined ? Object.values(views) : [views[charId]]) if (own) this.one.delete(own);
  }

  private views(doc: CellDoc, views: Views): string {
    const chars = Object.keys(views), copies = Object.values(views);
    if (chars.length < textSeam.keepFrom || copies.some((v) => v === undefined)) return JSON.stringify(views);
    if (!this.kept.has(doc)) this.kept.set(doc, 0);
    const was = this.all.get(views);
    if (was && was.chars.length === chars.length && was.copies.every((v, i) => v === copies[i]) && was.chars.every((c, i) => c === chars[i])) return was.text;
    const parts = copies.map((v, i) => {
      let s = this.one.get(v);
      if (s === undefined) this.one.set(v, s = JSON.stringify(v));
      return `${JSON.stringify(chars[i])}:${s}`;
    });
    const text = `{${parts.join(',')}}`;
    this.all.set(views, { chars, copies, text });
    return text;
  }

  /** The record as JSON.stringify writes it. `taken`: with the pickups in it (the copy kept to undo an op). */
  make(doc: CellDoc, taken: boolean): string {
    const obj = (o: object, value: (k: string, v: unknown) => string | undefined): string => {
      let s = '{';
      for (const [k, v] of Object.entries(o)) {
        const t = value(k, v);
        if (t !== undefined) s += `${s === '{' ? '' : ','}${JSON.stringify(k)}:${t}`; // undefined: JSON.stringify leaves it out too
      }
      return `${s}}`;
    };
    const plain = (v: unknown): string | undefined => JSON.stringify(v) as string | undefined;
    const isObject = (v: unknown): v is object => v !== null && typeof v === 'object';
    const row = (r: unknown): string | undefined => {
      const views = isObject(r) ? (r as Row).views : undefined;
      return isObject(views) ? obj(r as Row, (k, v) => (k === 'views' ? this.views(doc, views) : plain(v))) : plain(r);
    };
    const text = obj(doc, (k, v) => {
      if (k === 'taken' && !taken) return undefined;
      return (k === 'containers' || k === 'forkCorpses') && isObject(v) ? obj(v, (_ref, r) => row(r)) : plain(v);
    });
    if (textSeam.check) this.check(taken ? JSON.stringify(doc) : plainText(doc), text);
    return text;
  }

  /** For world.db: now and then the plain one, and `stale` hears where they differed. */
  written(doc: CellDoc, stale: (where: string) => void): string {
    const n = this.kept.get(doc);
    if (n === undefined) return this.make(doc, false);
    this.kept.set(doc, (n + 1) % CHECK_EVERY);
    if (n + 1 < CHECK_EVERY) return this.make(doc, false);
    const where = this.stale(doc);
    if (where === undefined) return this.make(doc, false);
    stale(where);
    this.drop(doc, undefined);
    return plainText(doc);
  }

  /** Is it time to compare before a text is taken to undo an op? Every CHECK_EVERY-th time: put back after a failure, an old copy
   *  would be what the room holds, and no later comparison could tell. */
  undoDue(doc: CellDoc): boolean {
    if (!this.kept.has(doc)) return false;
    const n = (this.undos.get(doc) ?? 0) + 1;
    this.undos.set(doc, n % CHECK_EVERY);
    return n === CHECK_EVERY;
  }

  /** Is what is kept of this record still true? Undefined: nothing is kept, or it is. */
  stale(doc: CellDoc): string | undefined {
    if (!this.kept.has(doc)) return undefined;
    const plain = plainText(doc), text = this.make(doc, false);
    return plain === text ? undefined : firstDifference(plain, text);
  }

  /** Tests: a text that is not the plain one ends the run (thrown aside: a write that fails is only logged, and tried again). */
  private check(plain: string, text: string): void {
    if (plain === text) return;
    const err = new Error(`OT3-3142: a kept text is stale: ${firstDifference(plain, text)}`);
    setImmediate(() => { throw err; });
    throw err;
  }
}

/** Where two texts part, short enough for a log line. */
function firstDifference(a: string, b: string): string {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return `at ${i}: ${a.slice(Math.max(0, i - 60), i + 60)} <> ${b.slice(Math.max(0, i - 60), i + 60)}`;
}
