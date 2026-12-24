// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 690: WHAT A DEATH LEAVES STANDING OTHERWISE.
//
// An actor's own OnDeath script may turn another object for good. The desktop save keeps that pose.
// Here only the engine that saw the death turned it: a later session starts from the content files,
// the character's `dead` fact hides the actor, and OnDeath never runs again. So whoever holds the
// death is told those poses with the cell (phase/facts.ts applyViewerFacts), on every entry.
//
// Retail has one such script (every script that turns or moves an object by name was read):
// DagothUrCreature1 swings the two akula doors of the Facility Cavern by 10 degrees a second for
// 4.5 s, the only way on to Akulakhan's Chamber. deathposes690.test.ts checks the numbers below
// against Morrowind.esm. Not sent live: the engines that see him die play the swing themselves, and
// a pose on top of it would turn the doors twice.

/** As WorldCellState.moved: absolute, yaw in radians. */
export interface DeathPose { x: number; y: number; z: number; rotZ: number }

const rad = (d: number) => (d * Math.PI) / 180;
const AKULA = { x: 4696, y: 3872, z: 14230 };

/** lowercased cellKey -> the dead actor's object number -> object number -> its pose from then on. The numbers alone: which file of
 *  the running game they are of depends on its content list (builtin.omwscripts is 0 and Morrowind.esm 1). Written out as
 *  'c:258093:0' this was never found in a real game, where he is c:258093:1. */
export const DEATH_POSES: ReadonlyMap<string, ReadonlyMap<number, Readonly<Record<number, DeathPose>>>> = new Map([
  ['dagoth ur, facility cavern', new Map([
    [258093, { // dagoth_ur_1
      270745: { ...AKULA, rotZ: rad(90 + 45) },  // akula door a
      270746: { ...AKULA, rotZ: rad(0 - 45) },   // akula door b
    }],
  ])],
]);

/** What the death of `refKey` leaves turned in its cell: [refKey, pose]. The doors are of the dead man's own file. A key does not say
 *  which file that is: a mod's object of the same number in this very cell names doors of the mod's file, which are none, and the
 *  game's own two stay as they are. A runtime actor (n:) has no number of the game's files. */
export function deathPosesOf(cellKey: string, refKey: string): Array<[string, DeathPose]> {
  const poses = DEATH_POSES.get(cellKey.toLowerCase());
  const m = poses && /^c:(\d+):(\d+)$/.exec(refKey);
  return m ? Object.entries(poses.get(Number(m[1])) ?? {}).map(([n, pose]) => [`c:${n}:${m[2]}`, pose]) : [];
}
