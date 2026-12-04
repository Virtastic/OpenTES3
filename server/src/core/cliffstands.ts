// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1611: A WALKER STANDING AT A CLIFF THE GUARD CUT ITS LEG AT, SEEN FROM THE SERVER.
//
// The cliff guard (openmw/apps/openmw/mwmp/ledgeguard.hpp, findings 144/145) has no give-up: a
// walker whose last leg is cut the same way on every replan stands at the edge for as long as its
// target stays out of reach. That is the point at Akulakhan, but on an ordinary road it would strand
// a traveller or an escort. The peer (aipackage.cpp) says so after 20 s of standing, at most once a
// minute per walker:
//   [mp] cliff stand on peer: "dagoth_ur_2" stood 20 s at (-40,3280,-200), target 590 u, drop 3000 u, package 3
// (drop -1: no ground within 8192 u). Every such line is counted here before the log's level and
// per-second dedupe see it (opentes3_cliff_stands_total) and logged as 'peer.cliff_stand'.

export interface CliffStand {
  actor: string;
  stoodSecs: number;
  x: number;
  y: number;
  z: number;
  targetDist: number;
  drop: number;
  pkg: number;
}

const LINE = /\[mp\] cliff stand on peer: "?([^"\s]+)"? stood (\d+) s at \((-?\d+),(-?\d+),(-?\d+)\), target (-?\d+) u, drop (-?\d+) u, package (-?\d+)/;

/** The stand a peer line reports, or null when it is not one. */
export function parseCliffStand(text: string): CliffStand | null {
  if (!text.includes('cliff stand on peer')) return null;
  const m = LINE.exec(text.replace(/\\"/g, '"'));
  if (!m) return null;
  const n = (i: number): number => Number(m[i]);
  return { actor: m[1]!, stoodSecs: n(2), x: n(3), y: n(4), z: n(5), targetDist: n(6), drop: n(7), pkg: n(8) };
}

/** The AiPackageTypeId the line carries, as the metric's label. */
export function packageLabel(pkg: number): string {
  // mwmechanics/aipackagetypeid.hpp
  const names: Record<number, string> = { 0: 'wander', 1: 'travel', 2: 'escort', 3: 'follow', 4: 'activate', 5: 'combat', 6: 'pursue', 7: 'avoiddoor', 8: 'face', 9: 'breathe', 10: 'internaltravel', 11: 'cast' };
  return names[pkg] ?? 'other';
}
