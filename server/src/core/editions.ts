// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-278 (editions): the releases of Morrowind's masters this project knows, by SIZE and, where
// a public source gives it, by HASH (sizes and hashes are not game content). Used to NAME an
// edition in a refusal and in the harness preflight (wasm-build/data-edition.json carries the
// same sizes) and, OT3-643, as ownership proof: [locker] acceptKnownEditions (on by default)
// makes the locker accept every master catalogued here, so the owner of a French or German copy
// proves ownership like an English one. The world still runs the server's own data; a localized
// master is a proof, never what anybody plays on. To add an edition, see docs/DATA-RELEASE.md
// "Adding an accepted edition".
//
// Sources: the maintainer's install (sha256 and md5, docs/DATA-RELEASE.md "Collected hashes") and
// GOG's public depot manifests for the GOTY build 1.6.1820 (product 1435828767; gen-1 build
// 48337741016460508 and gen-2 build 58079389027822550 list the same bytes), which give each
// file's size and md5 per language (en-US, fr-FR, de-DE). GOG's English Tribunal.esm differs from
// the maintainer's (4565686 vs 4554200 bytes): both are genuine, so both are listed.
export interface EditionHashes { md5?: string; sha256?: string }
export interface Edition {
  name: string;
  /** The language of its text; the server's world is in its own (English) data whatever this is. */
  language: string;
  sizes: Record<string, number>;
  /** Per master (lower-case name): the hashes known for it. A master without one is named in
   *  messages but cannot be proven with. */
  hashes?: Record<string, EditionHashes>;
}

export const KNOWN_EDITIONS: readonly Edition[] = [
  { name: 'English Game of the Year (1.6.1820)', language: 'English',
    sizes: { 'morrowind.esm': 79837557, 'tribunal.esm': 4554200, 'bloodmoon.esm': 9631798 },
    hashes: {
      'morrowind.esm': { md5: '8bb62fbd41ce4563fa7961f03a5f43ee', sha256: '5c3c8c2cbd20e25901b59b3ece33d36b7ef0e3d60ad8d11828bcc61a5ead1647' },
      'tribunal.esm': { md5: '29397a80329bf998c0c1a3c522396b51', sha256: 'bc7345f1df41388401cbcca1e32e4497f04efda2de5f4418651a0b6b1798000d' },
      'bloodmoon.esm': { md5: '13f1de00f34c4df2fce9253b0356f5c5', sha256: 'bd27090d0e6ad4c1bf1abc83f1a2dac56fcc82cae7bfe8263c413fb301801357' },
    } },
  // GOG's English depot: Morrowind.esm and Bloodmoon.esm are the bytes above, Tribunal.esm is not.
  { name: 'English Game of the Year (1.6.1820, GOG)', language: 'English',
    sizes: { 'morrowind.esm': 79837557, 'tribunal.esm': 4565686, 'bloodmoon.esm': 9631798 },
    hashes: {
      'morrowind.esm': { md5: '8bb62fbd41ce4563fa7961f03a5f43ee' },
      'tribunal.esm': { md5: 'a4af4712efd0a184c2a91305f5fde672' },
      'bloodmoon.esm': { md5: '13f1de00f34c4df2fce9253b0356f5c5' },
    } },
  { name: 'French Game of the Year (1.6.1820, GOG)', language: 'French',
    sizes: { 'morrowind.esm': 80681814, 'tribunal.esm': 4697358, 'bloodmoon.esm': 10015689 },
    hashes: {
      'morrowind.esm': { md5: 'b6ca649748c4b003e9ef77151703fd8a' },
      'tribunal.esm': { md5: 'f57627c10e3eaee374fb10aa5dd85fe3' },
      'bloodmoon.esm': { md5: '2243c9facc2c972225f157e8970697f5' },
    } },
  { name: 'German Game of the Year (1.6.1820, GOG)', language: 'German',
    sizes: { 'morrowind.esm': 80640776, 'tribunal.esm': 6069165, 'bloodmoon.esm': 9797295 },
    hashes: {
      'morrowind.esm': { md5: '823a1667dd33bee74439ad75d0e187b3' },
      'tribunal.esm': { md5: 'ed9e4c9db561005555fa58478d9e5117' },
      'bloodmoon.esm': { md5: '87531567da88724077ccf38c90b80079' },
    } },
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

/** OT3-369: what a player is told when a master is refused: which file, what they gave, and the
 *  releases this server accepts (by name and size). One sentence, no hashes. `accepted` is the
 *  list the server actually accepts (Locker.acceptedEditions); every known one by default. */
export function expectedEditionText(file: string, size: number, accepted: readonly Edition[] = KNOWN_EDITIONS): string {
  // Finding 2160: "yours is the English copy; this server accepts the English copy" helped nobody. The size is right, the bytes are not.
  const like = accepted.find((e) => e.sizes[file.toLowerCase()] === size);
  if (like) return `${file}: yours has the size of the ${like.name} copy, but something in it was changed, by a mod tool, an unofficial patch or a damaged copy`;
  const want = accepted.filter((e) => e.sizes[file.toLowerCase()] !== undefined)
    .map((e) => `${e.name}, ${e.sizes[file.toLowerCase()]} bytes`);
  const yours = Number.isFinite(size) && size > 0 ? `yours is ${describeEdition(file, size)}` : 'it could not be read';
  return want.length
    ? `${file}: ${yours}; this server accepts ${want.join(' or ')} (patched to the final version)`
    : `${file}: ${yours}; this server does not list an accepted edition for it`;
}

/** OT3-643: one sentence for the upload wizard: which copies prove ownership here, and what the
 *  player gets (the server's own data, in its language, whatever theirs is). */
export function acceptedEditionsText(accepted: readonly Edition[]): string {
  const langs = [...new Set(accepted.map((e) => e.language))];
  if (!langs.length) return '';
  const list = langs.length > 1 ? `${langs.slice(0, -1).join(', ')} or ${langs[langs.length - 1]}` : langs[0]!;
  const local = langs.some((l) => l !== 'English');
  return `Any genuine ${list} Game of the Year copy proves you own the game.`
    + (local ? ' Your files are only the proof: the world and its text are in English, whatever your copy\'s language.' : '');
}
