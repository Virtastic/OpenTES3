// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// HOW A TEST PLAYS A TALK STEP OF A QUEST PLAN (tools/quest-plans.mjs), one walker for the tests that have no engine and no
// runner (questrows.test.ts; hostile.ts can take it over). (partydrops.ts plays with the browser's own runner, s710, on bots/questmodel.ts.)
// It knows what the plans take for granted since OT3-2308:
//   a menu left open (finding 436) opens in place of the greeting, and the plan goes on from the line it hangs on;
//   one the plan does not answer is declined, as s710 does;
//   a line behind a roll of Random100 (`again`) is asked for until it comes.
// Not a test file.

export interface TalkStep { expectInfo?: string; again?: boolean; mayAnswerFirst?: string[]; sameInfo?: string[]; choices?: { n: number; expectInfo: string }[] }
/** The menu a line leaves open: the line, and the stage it wrote. The next talk opens on it while the quest stands there. */
export interface OpenMenu { topic: string; info: string; quest: string; stage: number }

export interface Talker<A extends { info: string | null }> {
  /** The line that answers the step's topic, or one of its choices. */
  ask(choice?: number): A;
  /** That line was said: what it writes is written. */
  say(a: A): void;
  /** The line whose menu this speaker opens on, if one is left. */
  left(): string | undefined;
  /** The menu is declined. */
  drop(): void;
  /** Random100, for the next line. */
  roll(n: number): void;
  /** Another line than the planned one came first: may the walk go through it and ask again? */
  through(info: string): boolean;
}

/** The menu that line leaves open when it is the last thing said (cutmenu.lua M.line): it writes a stage and asks, or it asks on
 *  while an earlier question (`cur`) of that speaker's is open. */
export function menuOf(topic: string, info: string, result: string | undefined, cur?: { quest?: string; stage?: number }): OpenMenu | undefined {
  const text = String(result ?? '').replace(/;.*$/gm, '');
  const j = /^\s*journal[\s,]+"?([^",\r\n]+?)"?[\s,]+(\d+)/im.exec(text), quest = j ? j[1]!.toLowerCase() : cur?.quest, stage = j ? Number(j[2]) : cur?.stage;
  if (quest === undefined || stage === undefined || !/^\s*choice[\s,":]/im.test(text) || /^\s*goodbye\s*$/im.test(text)) return undefined;
  return { topic, info, quest, stage };
}

/** Plays the step: null, or what was heard instead of the planned line. */
export function talkStep<A extends { info: string | null }>(s: TalkStep, t: Talker<A>): string | null {
  const choices = s.choices ?? [], want = (info: string | null): boolean => info !== null && (info === s.expectInfo || s.sameInfo?.includes(info) === true);
  const answer = (from: number, on = ''): string | null => {
    for (const c of choices.slice(from)) {
      const a = t.ask(c.n);
      if (a.info !== null && a.info !== c.expectInfo && t.through(a.info)) t.say(a); // said all the same: it may write more than the plan's (ms_badpets 110: 150)
      if (a.info !== c.expectInfo) return `${on}answer ${c.n}: ${a.info ?? 'no line'}, not ${c.expectInfo}`;
      t.say(a);
    }
    return null;
  };
  const left = t.left(), at = left === undefined ? -1 : [s.expectInfo, ...choices.map((c) => c.expectInfo)].indexOf(left);
  if (at >= 0 && at < choices.length) return answer(at, 'on the menu left open, ');
  if (left !== undefined) t.drop();
  const heard: string[] = [];
  for (let i = 0; i < (s.again ? 11 : 6); i++) {
    if (s.again) t.roll(i * 10); // every tenth of the die once
    const a = t.ask();
    if (want(a.info)) { t.say(a); return answer(0); }
    heard.push(a.info ?? 'no line');
    if (a.info === null || (!s.again && (!t.through(a.info) || heard.at(-2) === a.info))) break;
    t.say(a);
  }
  return `${[...new Set(heard)].join(', ')}, not ${s.expectInfo}`;
}
