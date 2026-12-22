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

/** lowercased cellKey -> the dead actor's refKey -> refKey -> its pose from then on. */
export const DEATH_POSES: ReadonlyMap<string, ReadonlyMap<string, Readonly<Record<string, DeathPose>>>> = new Map([
  ['dagoth ur, facility cavern', new Map([
    ['c:258093:0', { // dagoth_ur_1
      'c:270745:0': { ...AKULA, rotZ: rad(90 + 45) },  // akula door a
      'c:270746:0': { ...AKULA, rotZ: rad(0 - 45) },   // akula door b
    }],
  ])],
]);
