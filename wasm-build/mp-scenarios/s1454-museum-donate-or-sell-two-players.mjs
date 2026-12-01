// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1454: THE MUSEUM OF ARTIFACTS' OTHER ARTIFACTS, DONATED OR SOLD, FOR TWO PLAYERS (OT3-1051;
// s1204 covers the Dagger of Symmachus). Torasa Aram's MuseumScript takes about thirty unique
// artifacts, each with its own topic, global (ringphynaster, staffhasedoki, ...) and the same two
// answers (pinned by server/test/s1454plan.test.ts on the retail masters):
//   - the menu offers "Sell" 1 and "Keep" 2, and "Donate" 3 only while TR_Blade == 40 (the Blade of
//     Nerevar's compensation, s1450);
//   - Sell: the artifact leaves the pack, gold arrives (9000 for the Ring of Phynaster, 30000 for
//     the Staff of Hasedoki), the display copy (<id>_x) is Enabled;
//   - Donate: the artifact leaves the pack, MuseumDonations + 1 (a per-character story global),
//     +5 disposition, the display copy is Enabled.
// The display copy, Torasa's disposition and her MuseumScript locals belong to ONE Torasa and ONE
// museum: what the run asks is that the SALE, the DONATION and the counter stay each character's.
// Round 1: A (TR_Blade 40 by the quest: hook) DONATES the Ring of Phynaster; B (no Blade) is offered
// no donation and SELLS its own ring. Round 2 swaps over the Staff of Hasedoki (A sells, B donates).
// Both end with MuseumDonations 1 (never 2 for one: the counter is not shared), both are paid only
// for their own sale (the idle one's gold unchanged after every step), the artifacts are gone from
// both packs, and a relog and players.db agree.
// THE HOOKS (SEAMS): TR_Blade 40, the artifacts (give:) and the globals their pickup scripts set
// (ringphynaster 1, staffhasedoki 1).
// RETAIL DATA (Morrowind + Tribunal) + managed peer + TEST_HOOKS. Unrun at commit time.
import { realTables } from './_phase.mjs';
import { playTwo } from './_tribplay.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;
export const START = 'Mournhold, Museum of Artifacts';
const TORASA = { npc: 'torasa aram', cell: 'mournhold, museum of artifacts', at: [1, 311, -110] };
const BLADE40 = { quest: ['tr_blade', 40], why: "the Blade of Nerevar's compensation stage: the only one that offers a donation (s1450)" };
const RING = [{ item: ['ring_phynaster_unique', 1], why: 'an artifact from elsewhere' }, { gvar: ['ringphynaster', 1], why: "the ring's pickup script" }];
const STAFF = [{ item: ['staff_hasedoki_unique', 1], why: 'an artifact from elsewhere' }, { gvar: ['staffhasedoki', 1], why: "the staff's pickup script" }];

export const DONATE_RING = { ...TORASA, talk: [['ring of phynaster', '1065281441673720930'], [3, '22001669616515827']], pre: [BLADE40, ...RING] };
export const SELL_RING = { ...TORASA, talk: [['ring of phynaster', '322616293441012248'], [1, '2686254322987123513']], pre: RING, gets: ['gold_001'] };
export const SELL_STAFF = { ...TORASA, talk: [['staff of hasedoki', '9911230473036018388'], [1, '19272243251910730688']], pre: STAFF, gets: ['gold_001'] };
export const DONATE_STAFF = { ...TORASA, talk: [['staff of hasedoki', '9911230473036018388'], [3, '216564781641718722']], pre: [BLADE40, ...STAFF] };

export default async function run(ctx) {
  await playTwo(ctx, {
    tag: 'museum', start: START,
    quests: ['tr_blade'], globals: ['museumdonations', 'ringphynaster', 'staffhasedoki'],
    rounds: [{ a: [DONATE_RING], b: [SELL_RING] }, { a: [SELL_STAFF], b: [DONATE_STAFF] }],
    expect: { a: { globals: { museumdonations: 1 } }, b: { globals: { museumdonations: 1 } } },
    what: "The museum's artifacts for two players",
    pass: 'each character donated one artifact and sold the other to the one Torasa Aram; the counter, the gold and the packs stayed their own; both relogged onto the same state',
  });
}
