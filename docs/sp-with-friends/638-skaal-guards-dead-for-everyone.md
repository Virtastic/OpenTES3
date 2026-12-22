# 638: one player's attack on the Skaal village took its guards from everybody

- **Where:** `server/src/core/content-table.ts` (`storyRelevant`, `scriptFighters`),
  `server/tools/scan-quests.mjs` (`analysis.fights`).
- **What:** in BM_SkaalAttack each werewolf's script orders `StartCombat skaal_guard_A1` (to A4). The
  werewolves are shown per character, but the four guards are one set for the whole world, and they were
  on no list that makes a death a story death. A guard killed there counted like a cave bandit: gone for
  everybody until up to 72 game hours had passed. This is finding 626 with a script in place of a
  conversation.
- **Who else:** every fight a quest's script orders between two actors was listed from the retail data
  (25 scripts that run for a character). All their fighters were already covered, because a quest changes
  them or needs them dead, except two more sets: the guards on Mournhold's Plaza Brindisi Dorom that the
  fabricants attack in TR_MHAttack (`guard_highord_attack` and `guard_helseth_attack`, three each).
- **Severity:** medium. The next player's battle for the village, or for the plaza, had no guards.
- **Fix:** an actor that a quest's script sets on another, or another on it, dies a story death: dead for
  the character whose quest it was and their party, back for everyone else after 2 game hours.
- **Not changed:** the brawls that world scripts run (the worshippers in Ald Daedroth, the four in cell
  11,20, the centurion and the fabricant in Bamz-Amschend's Hearthfire Hall, Saprius Entius). They belong
  to no character's quest script and stay the world's.
- **Proof:** `server/test/bloodmoon-setupon.test.ts`: a wired fight between strangers and a check of every
  such fight in the retail files, read from the script texts. Both failed before. Needs a peer rebuild,
  which regenerates the tables. Not played. Plane OT3-2121.
