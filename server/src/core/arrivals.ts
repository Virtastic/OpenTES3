// OT3-147: stagger new characters stepping out of the census office.
//
// Chargen is solo (isChargenCell), but every finished character walks through the same door
// and lands on the same spot in Seyda Neen. On launch day twenty of them inside a minute stack
// on the doorstep and block it. The first arrival in a window keeps its spot; each later one
// is nudged onto a ring around it (eight slots per ring, rings 96 units apart), relative to
// where the engine actually put them, so no map coordinates are invented here.
//
// "Nobody spawns in the void": the ring is small (at most ARRIVAL_MAX_RINGS * 96 units out) and the
// target is lifted ARRIVAL_LIFT units, so a slightly higher patch of ground is still landed on from
// above; a short drop costs nothing.
//
// Finding 1585: ONLY THE DOOR INTO THE TOWN, AND ONLY WHERE THERE IS TOWN. The office has two more
// doors into the same exterior cell, both into its walled courtyard, and every new character walks
// through one of them in the middle of creation. They were nudged there too (alone in their own view,
// so there was nobody to make room for), from the thirteenth place on into the houses or over the wall. And
// five of the 24 places round the town door lie inside the office itself or on its roof. So the centre
// is the town door's own landing, a landing anywhere else is left alone and not counted, and the five
// places are not used (test/arrivals.test.ts asks the retail meshes).

import { parseExterior } from './movement';

const CENSUS_OFFICE = 'seyda neen, census and excise office';
/** Where "CharGen Exit Door" sets a character down in Seyda Neen (its DODT in Morrowind.esm). */
export const TOWN_LANDING = { x: -10198.94, y: -71534.18, z: 232 } as const;
/** How far from it the first pose of an arrival may be (the courtyard's landings are 735 and 1,140 away). */
const TOWN_LANDING_REACH = 400;
export const ARRIVAL_WINDOW_MS = 60_000;
export const ARRIVAL_RING_STEP = 96;
export const ARRIVAL_PER_RING = 8;
export const ARRIVAL_MAX_RINGS = 3;
export const ARRIVAL_LIFT = 64;
/** Of the 24 places (eight to a ring, counted from 0), those inside the census office or on its roof. */
const IN_THE_OFFICE: ReadonlySet<number> = new Set([12, 13, 19, 20, 21]);
export const ARRIVAL_PLACES: readonly number[] = Array.from({ length: ARRIVAL_PER_RING * ARRIVAL_MAX_RINGS }, (_, i) => i)
  .filter((i) => !IN_THE_OFFICE.has(i));

export interface Pose { x: number; y: number; z: number }

export class Arrivals {
  private recent: number[] = [];

  constructor(private readonly now: () => number = Date.now) {}

  /** Where to move a player who just changed cell, or null to leave them where they landed.
   *  Only the census office's door into the town counts. */
  place(from: string | undefined, to: string, landed: Pose): Pose | null {
    if (String(from ?? '').toLowerCase() !== CENSUS_OFFICE || !parseExterior(to)) return null;
    if (Math.hypot(landed.x - TOWN_LANDING.x, landed.y - TOWN_LANDING.y) > TOWN_LANDING_REACH) return null;
    const t = this.now();
    this.recent = this.recent.filter((at) => t - at < ARRIVAL_WINDOW_MS);
    const k = this.recent.length;
    this.recent.push(t);
    if (k === 0) return null;
    // The places are handed out from the inner ring outwards; past the last they start again at the
    // first, by which point the earliest arrivals have long walked off the doorstep.
    const slot = ARRIVAL_PLACES[(k - 1) % ARRIVAL_PLACES.length]!;
    const ring = Math.floor(slot / ARRIVAL_PER_RING) + 1;
    const angle = ((slot % ARRIVAL_PER_RING) + (ring - 1) * 0.5) * (2 * Math.PI / ARRIVAL_PER_RING);
    const r = ring * ARRIVAL_RING_STEP;
    return { x: TOWN_LANDING.x + r * Math.cos(angle), y: TOWN_LANDING.y + r * Math.sin(angle), z: landed.z + ARRIVAL_LIFT };
  }
}
