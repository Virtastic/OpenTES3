// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1086: WHAT EACH PLAYER'S BLOWS DID, ONCE A MINUTE, IN THE PRODUCTION LOG.
//
// The sim peer says how every avatar blow ended (npc.cpp, combat.cpp), each line now ending in
// the avatar's player id ('by=#<id>'):
//   [mp] avatar swing found nothing: 3 in range, "mudcrab"@180:behind by=#7
//   [mp] avatar hit roll: chance=20 skill="HandToHand"=10 ... by=#7
//   [mp] avatar blow: strength=0.6 success=0 victim="mudcrab" -> applied by=#7
// The rolls ride at debug on a real server (triage.ts: one sampled line per 2 s), so a live
// "my blows do nothing" (OT3-1079, 2026-12-01: 125 of 127 connecting blows missed) could not be
// answered from the log: who swung, how many blows reached a body, how many the dice refused,
// at what chance. This counts every line before the log's level and per-second dedupe see it,
// and says one 'combat.summary' line per player with blows in the last minute.
//
// Counted per player:
//   swings      every release ('avatar blow' line)
//   noVictim    a swing that met no body; `whiffs` names the nearest rejected body's reason from the
//               'found nothing' line (behind, angleXY, angleZ, reach, farther, los, phase, room, spared: finding 961) or
//               'none' when nothing stood within 400 u
//   outOfReach  a body met but out of reach at the release
//   victimDead  a blow on a body already dead
//   connects    a blow that reached a living body ('-> applied')
//   hits        a connect whose roll succeeded; rollFails = connects - hits
//   rolls, meanChance  the hit rolls made and their mean chance (the vanilla formula's output)
//   lagSlack    OT3-1081: swings that met their body only within the lag slack (combat.cpp
//               getHitContact: '[mp] avatar swing met <rec> within the lag slack: ...')

export interface CombatTally {
  swings: number;
  noVictim: number;
  outOfReach: number;
  victimDead: number;
  connects: number;
  hits: number;
  rolls: number;
  chanceSum: number;
  whiffs: Record<string, number>;
  lagSlack: number;
}

export interface CombatSummary {
  player: number;
  name?: string;
  swings: number;
  connects: number;
  hits: number;
  rollFails: number;
  outOfReach: number;
  victimDead: number;
  noVictim: number;
  whiffs: Record<string, number>;
  rolls: number;
  meanChance: number | null;
  lagSlack: number;
}

const BY = / by=#(\d+)\s*$/;
const ROLL = /\[mp\] avatar hit roll: chance=(-?[\d.e+-]+)/;
const BLOW = /\[mp\] avatar blow: .* -> (applied|out of reach|victim dead|no victim)/;
const NOTHING = /\[mp\] avatar swing found nothing: (.*)$/;
const SLACK = /\[mp\] avatar swing met .* within the lag slack:/;
// One rejected body in a 'found nothing' line: "rec"@<dist>:<why>
const REJECT = /@(-?\d+):(\w+)/g;

const empty = (): CombatTally => ({ swings: 0, noVictim: 0, outOfReach: 0, victimDead: 0, connects: 0, hits: 0, rolls: 0, chanceSum: 0, whiffs: {}, lagSlack: 0 });

/** The nearest rejected body's reason in a 'found nothing' line's tail, or 'none'. */
export function whiffReason(tail: string): string {
  let best: { d: number; why: string } | null = null;
  for (const m of tail.matchAll(REJECT)) {
    const d = Number(m[1]);
    if (!best || d < best.d) best = { d, why: m[2]! };
  }
  return best ? best.why : 'none';
}

export class CombatStats {
  private tallies = new Map<number, CombatTally>();

  /** Feed one peer output line (trimmed). True when it was a combat line it counted. */
  note(text: string): boolean {
    if (!text.includes('[mp] avatar ')) return false;
    const unescaped = text.replace(/\\"/g, '"');
    const by = BY.exec(unescaped);
    if (!by) return false; // a peer older than OT3-1086: no owner, nothing to count against
    const id = Number(by[1]);
    if (!(id > 0)) return false; // 0 = not mapped to a player
    const t = (): CombatTally => {
      let x = this.tallies.get(id);
      if (!x) { x = empty(); this.tallies.set(id, x); }
      return x;
    };
    let m = ROLL.exec(unescaped);
    if (m) {
      const c = Number(m[1]);
      if (Number.isFinite(c)) { const x = t(); x.rolls++; x.chanceSum += c; }
      return true;
    }
    m = BLOW.exec(unescaped);
    if (m) {
      const x = t();
      x.swings++;
      switch (m[1]) {
        case 'applied':
          x.connects++;
          if (/ success=1 /.test(unescaped)) x.hits++;
          break;
        case 'out of reach': x.outOfReach++; break;
        case 'victim dead': x.victimDead++; break;
        default: x.noVictim++;
      }
      return true;
    }
    if (SLACK.test(unescaped)) { t().lagSlack++; return true; }
    m = NOTHING.exec(unescaped.replace(BY, ''));
    if (m) {
      const x = t();
      const why = whiffReason(m[1]!);
      x.whiffs[why] = (x.whiffs[why] ?? 0) + 1;
      return true;
    }
    return false;
  }

  /** One summary per player with any swing or roll since the last drain, and a fresh slate. */
  drain(nameOf?: (id: number) => string | undefined): CombatSummary[] {
    const out: CombatSummary[] = [];
    for (const [player, x] of this.tallies) {
      if (x.swings === 0 && x.rolls === 0) continue;
      const name = nameOf?.(player);
      out.push({
        player, ...(name ? { name } : {}),
        swings: x.swings, connects: x.connects, hits: x.hits, rollFails: x.connects - x.hits,
        outOfReach: x.outOfReach, victimDead: x.victimDead, noVictim: x.noVictim, whiffs: x.whiffs,
        rolls: x.rolls, meanChance: x.rolls ? Math.round((x.chanceSum / x.rolls) * 10) / 10 : null,
        lagSlack: x.lagSlack,
      });
    }
    this.tallies.clear();
    return out;
  }
}
