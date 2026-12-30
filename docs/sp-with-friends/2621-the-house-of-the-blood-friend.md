# 2621: what lay on the floor of the house the Skaal give could be taken by anybody

- **Where:** `server/src/plugins/builtin/strongholds.ts` (`ownedHomeAt`, `estateHost`).
- **Seen:** not in a run; found by reading which homes the quests give (OT3-3539).
- **What:** `BM_SkaalAttack` 100 or 105 gives the player Rigmor's former house in the Skaal village. Findings [330](330-stronghold-drops-shared.md) and [2360](2360-the-factors-estate-was-everybodys-floor.md) protect what is laid down in the strongholds and in the factor's estate; this house was left out. Whoever walked in took the display home, and past a hundred things of one's own there, things went.
- **How to reproduce:** lay something down in the house; another player in the same room picks it up.
- **Who:** whoever is cured after the siege and decorates the house. **Severity:** medium (own things lost for good, late in the game).
- **Live and Christmas:** the Christmas branch has the homes of 330 and 2360 without this one; the build of 2026-12-09 (8093645c) protects no home yet (read).
- **Fix:** the house counts as a home as the estate does. With `[rules] homeThingsApart` ([2363](2363-everybodys-trophies-in-one-tower.md), off) a friend in the party who does not have the house sees the owner's things there, as in the estate.
- **As in every home:** a gift for the owner cannot be left on the floor while that switch is off; it goes by trade or outside.
- **Chests** were never at risk: each character has their own contents.
- **Left as they are:** Caius Cosades' house and the hall of Thirsk. Everybody walks through both, and a thing laid down there for a friend is ordinary play. Their chests are each character's own.
- **Proof:** `server/test/strongholddrops.test.ts`, the last case. Not run, not played. Server image only.
