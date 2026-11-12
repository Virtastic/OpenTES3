// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of openmw-web
// OT3-278 (editions): the releases of Morrowind's masters this project knows by SIZE (sizes are
// not game content). Used to NAME an edition in a refusal and in the harness preflight
// (wasm-build/data-edition.json carries the same numbers). To add an accepted edition, see
// docs/DATA-RELEASE.md "Adding an accepted edition".
export interface Edition { name: string; sizes: Record<string, number> }

export const KNOWN_EDITIONS: readonly Edition[] = [
  { name: 'English Game of the Year (1.6.1820: Steam, GOG, GOTY disc)',
    sizes: { 'morrowind.esm': 79837557, 'tribunal.esm': 4554200, 'bloodmoon.esm': 9631798 } },
];

/** The known edition a file of this size belongs to, if any. */
export function editionOf(file: string, size: number): Edition | undefined {
  return KNOWN_EDITIONS.find((e) => e.sizes[file.toLowerCase()] === size);
}

/** "the English GOTY edition (79837557 bytes)" or "a 79837557-byte copy". */
export function describeEdition(file: string, size: number): string {
  const e = editionOf(file, size);
  return e ? `the ${e.name} copy (${size} bytes)` : `a ${size}-byte copy (an edition this server does not know)`;
}
