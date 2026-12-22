// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// OT3-2475: the plan of s2140, a ghost beside a real person before and after. Pure: the browser half is
// mp-scenarios/s2140-clean-ghosts-ab.mjs, the test server/test/cleanghosts.test.ts.
import { placeNamed } from './drawup.mjs';

const street = placeNamed('seyda-street');
const outdoors = { ...street.spot, yaw: street.yaw, pitch: street.pitch };

/** Who stands where, in units ahead of the camera and to its right, all facing it. kind: ghosttest:'s. */
const row = (record, ahead = 230) => [['real', -95], ['ghost', 0], ['cham', 95]].map(([kind, right]) => ({ kind, record, ahead, right }));
const crowd = Array.from({ length: 20 }, (_, i) => ({ kind: 'ghost', record: 'ranis athrys', ahead: 260 + 110 * Math.floor(i / 5), right: 80 * (i % 5 - 2) }));

/** The views, by the hour from the start on, so the clock is only rested forward; the room last. */
export const VIEWS = [
  { name: 'day', hour: 12, weather: 'clear', pose: outdoors, people: row('ranis athrys'), what: 'noon: a real mage in a robe, the same one as a ghost, and chameleoned' },
  { name: 'twenty', hour: 12, weather: 'clear', pose: outdoors, people: crowd, what: 'noon, twenty ghosts: what they cost' },
  { name: 'fog', hour: 12, weather: 'foggy', pose: outdoors, people: row('imperial guard', 420), what: 'the same in fog, further off: an Imperial guard in armour with his weapon' },
  { name: 'night', hour: 23, weather: 'clear', pose: outdoors, dark: true, people: [...row('imperial guard'), { kind: 'real', record: 'ancestor_ghost', ahead: 300, right: 190 }],
    what: '23:00: a guard, his ghost, a chameleoned one, and to the right a ghost of the game' },
  { name: 'room', weather: null, dark: true, yaw: -176.6, pitch: 8, people: row('ranis athrys', 190),
    interior: { cell: "Seyda Neen, Arrille's Tradehouse", outsideCell: '-2,-9', outside: { x: -12415, y: -70046, z: 427 } }, what: "indoors, in Arrille's shop" },
];

/** The ghosttest: command that puts `who` before a camera at `at` (x, y, z, yaw in degrees, clockwise from north). */
export function placeCommand(who, at) {
  const a = at.yaw * Math.PI / 180;
  const x = at.x + who.ahead * Math.sin(a) + who.right * Math.cos(a), y = at.y + who.ahead * Math.cos(a) - who.right * Math.sin(a);
  return `ghosttest:${who.kind}:${x.toFixed(1)},${y.toFixed(1)},${(at.z + 10).toFixed(1)},${((at.yaw + 360) % 360 - 180).toFixed(1)}:${who.record}`;
}

/** How many people the ghostDump mirror ('g15728640=obj/75 ...') shows arrived at their fade. */
export const standing = (dump) => (String(dump ?? '').match(/\bg\d+=obj\/(?:0|75)(?= |$)/g) ?? []).length;
