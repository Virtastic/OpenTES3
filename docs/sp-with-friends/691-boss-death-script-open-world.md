# 691: a boss whose own death script is the reward was gone for everybody for 72 game hours

**Where:** `server/src/core/content-table.ts` (`hasDeathStory`), `server/src/server.ts` (`world.storyRelevant`),
`server/src/core/worldstate.ts` (`actorDeath`, unchanged). Plane OT3-1938.

**What a player sees.** A player puts on the Daedric amulet and is taken to Magas Volar to fight Lord Dregas Volar. If
another player killed him in the last 72 game hours (about 2.4 real hours), the room is empty. It has no door: the only
way out is his own death script, which moves the player back to Tel Fyr and gives them the Daedric Crescent. The amulet
works once, so that character never gets the Crescent. The same happened to two counted fights on Solstheim: the eight
Grahl under Castle Karstaag (`trollsdead`, `krishcount`: BM_FrostGiant1 and 2) and the ten frost atronachs in Aesliip's
Lair (`deaddaedra`: BM_Draugr 80). Whoever came next found some of them dead and could not reach the count.

**Who is affected:** the next player, or the next party, at any of these three fights. High.

**Cause.** A shared death is a story death (2 game hours, kept by its killers as their own `dead` fact) only when a quest
script names the ref, or a quest stage needs the death. These three have neither. What they are fought for is in their
own `OnDeath` script: a global it counts, or something it gives to the player or does to them. The server took them for
cave bandits. All three have Fight 90, so they are fought in the shared world and not in a private copy.

**Fix.** An actor whose client-class `OnDeath` script writes a global, or gives, teaches, ranks or moves the player, has a
story death. In retail this adds, among placed actors, these three and three Redoran councillors (Fight 30, already fought
in a private copy). A script that only arms or revives its own body does not count (mounted Rieklings, colony spriggans).

**Proof.** `server/test/deathstory691.test.ts`: failed before the change (Volar still dead for the second character after
2.5 game hours), passes after; the killer keeps both deaths; a mounted Riekling stays an open-world death.
phasefork, killtable and realfightunique tests pass. Not run in a harness.

**Still true:** a player who arrives within 2 game hours (4 real minutes) of someone else's kill waits for him to stand up
again. A player who dies in Magas Volar: finding 692.
