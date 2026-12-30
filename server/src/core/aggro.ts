// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1077: [aggro], the sim peer's MMO-style threat table (openmw/apps/openmw/mwmp/aggro.hpp,
// mwmechanics/threat.cpp). The server only carries the tunables to the peer: one
// OPENMW_MP_AGGRO "key=value;..." string, always set, so the peer never guesses. The keys are the
// engine's (mwmp/aggro.cpp parseTunables); the bounds below are the engine's clamps, refused here
// at boot instead of clamped silently there.

export interface AggroSettings {
  /** The threat table on the peer. false = OT3-478's threat-lite rule ([simPeer] threatRule). */
  enabled: boolean;
  /** Threat per health point of weapon, hand-to-hand and projectile damage. */
  damage: number;
  /** Threat per health point of spell damage, direct and over time. */
  magic: number;
  /** Threat per health point healed on an ally the NPC fights, split over every NPC engaged. */
  heal: number;
  /** Threat per beneficial effect cast on an ally the NPC fights, split the same way. */
  buff: number;
  /** First-engagement bonus. */
  first: number;
  /** Extra first-engagement bonus inside meleeRange. */
  near: number;
  /** Every hit attempt, a miss too: the pull. */
  pull: number;
  /** A challenger inside meleeRange must exceed the current target's threat by this factor. */
  melee: number;
  /** A challenger outside meleeRange must exceed the current target's threat by this factor. */
  ranged: number;
  /** World units. */
  meleeRange: number;
  /** World units: beyond it a player's threat decays and the NPC cannot pick them. */
  leash: number;
  /** Fraction of threat lost per second while out of the leash or invisible. */
  decay: number;
  /** Seconds out of the leash or invisible before the player is dropped. */
  forget: number;
  /** An NPC whose table empties (every player left, died or went invisible) heals to full. */
  resetHeal: boolean;
  /** OT3-3409: record ids of companions no quest needs alive. While their player lies dead or is through a door the enemy
   *  goes on fighting them, as it does a summon; everybody else's is let go. Empty = nobody. */
  hirelings: string[];
}

export const AGGRO_DEFAULTS: Readonly<AggroSettings> = Object.freeze({
  enabled: true, damage: 1, magic: 1, heal: 0.5, buff: 4, first: 5, near: 5, pull: 1,
  melee: 1.1, ranged: 1.3, meleeRange: 320, leash: 4096, decay: 0.25, forget: 10, resetHeal: true, hirelings: [],
});

/** [lo, hi] per number key: the engine clamps to the same range. */
export const AGGRO_BOUNDS: Readonly<Record<Exclude<keyof AggroSettings, 'enabled' | 'resetHeal' | 'hirelings'>, readonly [number, number]>> = Object.freeze({
  damage: [0, 100], magic: [0, 100], heal: [0, 100], buff: [0, 10000], first: [0, 10000], near: [0, 10000],
  pull: [0, 10000], melee: [1, 10], ranged: [1, 10], meleeRange: [0, 8192], leash: [256, 65536], decay: [0, 10],
  forget: [0, 3600],
});

const ORDER: readonly Exclude<keyof AggroSettings, 'hirelings'>[] = ['enabled', 'damage', 'magic', 'heal', 'buff', 'first', 'near', 'pull',
  'melee', 'ranged', 'meleeRange', 'leash', 'decay', 'forget', 'resetHeal'];

/** The OPENMW_MP_AGGRO value: every key, defaults where absent; `hired` only when somebody is named. */
export function aggroSpec(a?: Partial<AggroSettings>): string {
  const v = { ...AGGRO_DEFAULTS, ...(a ?? {}) };
  return ORDER.map((k) => {
    const x = v[k];
    return `${k}=${typeof x === 'boolean' ? (x ? 1 : 0) : String(x)}`;
  }).concat(v.hirelings.length ? [`hired=${v.hirelings.join(',')}`] : []).join(';');
}
