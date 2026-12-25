# 2147: a stranger's Invisibility on Edras Oril moved the quest of everybody near who had met his friend

- **Where:** `openmw/files/data/scripts/mp/effectfx.lua` (`concernsUs`), `actors.lua` (`effectsBeat`, `MP_ActorEffects`).
- **What the player notices:** in `MV_StrayedPilgrim` Edras Oril hides from the kagouti and does not dare to go back to his friend.
  One way out is to make him unseen. When anybody in the same cell did that, also a stranger, the journal of every other
  player there who stood between 21 and 44 said "I've cast a spell on him" (45; 27 for one who had refused him), and he spoke to
  them by himself, from wherever he stood. Whoever had only met his friend, or had just promised to kill the kagouti, had
  another road chosen for them.
- **Who:** strangers in the same cell, while both have this quest. **Severity:** low: the quest can still be finished, with the
  same reward. The live build 8093645c has it too (read: there every page runs every script).
- **Cause:** his script (`edras_oril`) runs on each player's page and asks `GetEffect` of the copy there. The simulator tells
  every page of the magic somebody is under, and not who cast it. He is the only person of the three files whose script waits for a
  player's Invisibility or Chameleon (finding 1790 lets such a spell land on him alone for that reason).
- **Fix (OT3-3262):** for him the simulator says who cast it, also after the caster has left the game. The spell goes on the page of the
  caster and of their party. Anybody else goes on seeing him, and their script asks nothing of them. A party friend's spell counts, as before.
- **Limits:** on the simulator he is one person: the kagouti lose sight of him for everybody. After a restart of the simulator in the
  minutes of the spell nobody knows who cast it, and it shows to all, as before. A caster who logs in again within the spell has to cast again.
- **Proof:** Lua runner, "finding 2147": eight checks. Three fail on the old code (the caster is named; a stranger's spell does not hide him, nor after one's own); the other five hold on both. Not played.
- **Needs:** engine rebake (client Lua) and peer image. Either half alone behaves as before.

## Looked at with it: what one carries, among friends and strangers (2026-12-23, by reading)

| question | answer |
|---|---|
| Diseases, Corprus | a player's body gives its disease to nobody (434); the page and the body roll the same (1131); caught, cured and kept by character |
| Vampires in a town | greetings and services are judged on the vampire's own page; the raised Fight, Alarm and Flee stay between the two (983) |
| The vampire's cure | Molag Bal's stages are the vampire's own (110); the two kills (`MS_VampireCure` 40) are kept for each character |
| The cure of a werewolf | the scroll's icicle and the note at Fort Frostmoth are shown by each character's own `PCWerewolf`; one page's Enable is that character's |
| A change seen in a town | only people of the shared world and of one's own story are witnesses; another player's body is none; the flag and the bounty are the wolf's own |
| A wolf's victims | a blow at a person makes a copy of him for the fight; a stranger keeps theirs |
| The hunger | ends with a kill of the wolf's own, as in the original; a friend's kill does not count |
| A friend's companion | does not attack the wolf |
| Death, day and night | the controls come back at the respawn (695); a change at nightfall or dawn during the wait at a death: nothing found that is lost |
| Levitate in Mournhold | the page forbids it; the simulator leaves its own switch alone |
| Blighted animals in a healed egg mine | sick or healthy by whoever came in last: they are one body for all. Not mended |
