# 2332: who must stay alive for my quest dies by my friend's hand, and my quest has failed

- **Where:** `storyGoesOnWith` in `server/src/core/content-table.ts` (whose death it is, finding [1180](1180-friend-lost-the-giver-my-quest-killed.md)).
- **State:** open, not mended. Ticket OT3-3381.
- **What happens:** a friend in my party kills somebody whom my quest wants healed or left alone. The death is mine as well, and the quest has failed for both. Somebody with a word to say in my quest is kept for me (1180); these have none, a spell or
  a script moves the quest on:

| who | quest | what it asks for |
|---|---|---|
| Lette | TT_CuringTouch | cure her |
| Bulfim gra-Shugarz | TT_Compassion | cure her |
| the kwama queen of Gnisis | IL_GnisisBlight | cure her |
| Assantus Hansar | TT_MinistryHeathen | let him live |
| Gureryne Selvilo | MS_Performers | play beside her |
| the bear | BM_Beasts | save it |

- **Who:** a friend in the same party, in the same place. A stranger's blow does nothing to me. **Severity:** low: the friend has to strike somebody who harms nobody, or hit them with a spell meant for others.
- **In the original:** the same blow by one's own hand ends the quest in the same way.
- **How it was found:** the server's rule asked over the retail tables (Lette and Bulfim); the others by reading the tables. Not played.
- **Why it is held:** the cure would be "a death that only ends quests badly is nobody's but the killer's". It changes the rule for every kill in a party two days before the release, for a rare mishap.
