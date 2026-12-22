# 985: one player's round through the rival tombs left the next vampire nobody to kill for up to three days

| | |
|---|---|
| Area | vampires, quests, strangers |
| Severity | low to medium: nothing is lost for good, the wait is 24 minutes to 2.4 real hours |
| Who | the second vampire on a clan's last task (VA_VampHunter, VA_VampCountess, VA_VampAmulet) |
| Ticket | OT3-2196 |

**Where.** `server/src/core/worldstate.ts` `actorDeath`, `server/src/phase/respawndead.ts`.

**What.** Each clan's line ends with twelve vampires of the other two clans dead. They are the 43 "Berne", "Quarra" and
"Aundae vampire 1 to 5" (12, 16 and 15 places; two of them in a test cell no door leads to). Whoever killed them first
took them from everybody for 12 to 72 game hours. A quest's kill targets are promised back after 2.

**How to reproduce.** One player clears the Hleran, Serano and Alen tombs. A second one, an Aundae vampire at stage 90,
walks in half an hour later and finds corpses.

**Root cause.** The server knows these kills are a quest's: their own OnDeath counts `VampKills`, which is kept per
character (finding 632's rule). But it asked only about actors without the Respawn flag, and these carry it, as guards
and Ordinators do.

**Fix.** A respawning actor whose death a character's quest counts one by one is a quest's kill too: it stands again
after 2 game hours for everybody but the characters credited with it. For those it stays dead for vanilla's 72 hours and
then comes back, by the clock finding 497 made for such actors. Without that end the fact would have kept it dead for
good. A respawning actor that a quest only names (an Ordinator, the Gateway Inn's haunt) keeps the ordinary respawn.

**Proof.** `server/test/clanwar-reset.test.ts`: the wired case failed before and passes after; the retail case counts the 43
and finds no Ordinator among them. Not played.

Needs a server rebuild (peer image). Deaths already stored keep their old delay.
