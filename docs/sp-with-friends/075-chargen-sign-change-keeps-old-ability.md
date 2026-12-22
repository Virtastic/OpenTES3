# 075: A birthsign or race changed during character creation kept the old one's ability

- **Where:** `server/src/core/playerstate.ts` `spellRemovable` (the OT3-322 protected-spell rule),
  OT3-1509.
- **What:** the review in the Census and Excise Office (or going back a step) lets a new player
  change race or birthsign; the engine then takes the old choice's abilities out of the spellbook
  and the client declares that removal. Abilities are protected spells: a bare removal is refused,
  kept in the record and handed back to the client (`SelfSpells` quiet). So the character kept the
  first sign's ability next to the new one's (or the first race's), on the client and on the
  peer's avatar, for good.
- **Evidence:** live log 2026-12-03 10:20 UTC: `state.cure_refused` kind `spell_protected`,
  spell `elfborn ability` (The Apprentice), with the player in the census office during creation.
- **How to reproduce:** new character, pick The Apprentice on the boat, change to another sign at
  the census office review; the magic menu shows both signs' abilities.
- **Who is affected / severity (medium):** every new player who changes sign or race at the
  review; the wrong stats (an extra Fortify Maximum Magicka and Weakness to Magicka here) stay.
- **Root cause:** the protected-spell rule had no exception for character creation, where any race
  and sign is the player's to pick.
- **Fix (unbaked, peer/server only):** while `player.inChargen` an ability or curse removal stands;
  the transformation spells (vampirism, lycanthropy, corprus) never do. Characters created before
  the fix keep the extra ability (no data migration; a staff fix per report).
- **Proof:** `server/test/chargenabilityswap.test.ts` (the creation case fails on the old code;
  outside creation a bare removal is still refused). curecauses + curecheck 47/0, tsc clean.
