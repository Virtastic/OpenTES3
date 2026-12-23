# 1722: whoever carries an artifact and is no quest's gave it to the same character again at every return

- **Where:** `server/src/core/worldstate.ts` (`openBody`, `bodyCopy`), `server/src/server.ts` (`artifactTaken`).
- **What:** enemies no quest needs come back for everybody, their killer too. Some carry a thing there is one of. The same character could kill
  Dreveni Hlaren in Assu again and again and take a Staff of Magnus each time, every 72 hours of the game's time, in a busy place every 12.
- **How to reproduce:** kill Dreveni Hlaren, take the staff, come back when the place is full again, kill, take the next one.
- **Who:** everybody's economy and the worth of an artifact. Counted in the retail files, on such enemies: Staff of Magnus, Staff of Hasedoki, Bloodworm
  Helm, Vampiric Ring, Ice Blade of the Monarch, Adusamsi's Ring. **Severity:** medium.
- **Live:** the build of 2026-12-09 (8093645c) has it (read).
- **Root cause:** DECISIONS-V2 OT3-410 gives each character an artifact once from every source. The ledger of what a character has had from whom was
  kept for quest items alone.
- **Fix:** the ledger takes the artifacts too (`[content]` notable items and reward artifacts). Their copy of his next body is without what they have had
  from him. Everybody else finds it, and one laid back on him is theirs to fetch (finding 1721).
  A chest is the same: a character's copy of it goes after 60 days without a login, and the artifact is not in the next one either. What is laid back
  where it came from is struck from the ledger.
- **Not covered:** one-of-a-kind things that are on neither list: Warlock's Ring, Ring of the Wind, Bonebiter, the Sanguine items, and the
  rare Solstheim ingredients; an artifact that is a quest item too, in a chest. Whether they count as artifacts is the maintainer's call. What was taken before this build is not in the ledger.
- **Proof:** `server/test/leftonbody1721.test.ts`, the last three cases (the enemy and the chest fail on the code before it). Not played in a browser. Server rebuild only.
- **Ticket:** OT3-2831.
