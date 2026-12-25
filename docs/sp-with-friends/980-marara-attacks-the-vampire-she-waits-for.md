# 980: Marara attacks the vampire who comes to talk to her

| | |
|---|---|
| Area | quests (VA_VampMarara), vampires, combat on the sim peer |
| Severity | medium: the one quest that needs a vampire to talk to a hostile vampire starts with her attack |
| Who | every vampire who enters the Drethan tomb, alone or with friends |
| Ticket | OT3-2132 |

**Where.** `mararaScript` (Morrowind.esm); `openmw/apps/openmw/mwmp/clanlair.hpp`,
`openmw/apps/openmw/mwmechanics/combat.cpp isAggressive`.

**What.** Marara has Fight 90. Her script sets Fight 30 when `PCVampire` is 1, so in single player any vampire can walk
up to her. She asks to be freed of her unlife, finds the visitor "worthy enough", and only then the fight starts
(journal 20, 30, 100, or 40 for a refusal). Here she attacked the vampire at the door. The journal could only jump from
the rumour (10) to her death (100), and the refusal could not be given at all.

**How to reproduce.** Be a vampire of any clan and enter Drethan Ancestral Tomb: Marara draws and attacks.

**Root cause.** The sim peer decides who an NPC attacks. With `[sharing] scriptClasses` off her script runs on the peer,
where `PCVampire` is always 0. With it on, the script runs on the player's client, and its calm is kept as that client's
own view (finding 188), so the peer's Marara still has Fight 90. OT3-1454 had solved the same thing for the three clan
lairs, but only for their three scripts.

**Fix.** On the peer she spares an avatar that carries any clan's Specials. The script that makes a vampire gives them
and sets `PCVampire` in the same run, and the cure takes both. A fight that has begun stands, so her "Let us begin,
then" still works. Everybody who is not a vampire is attacked as before.

`mertaScript` and `irarakScript` look the same and are not: for a Berne vampire both set Fight 30 and one frame later
Fight 90 again, because they then read "Vampire Aundae Specials". Unchanged.

**Proof.** clanlair.test.ts compiles the header with the host compiler and runs it. Its new checks failed before
and pass after. The C++ syntax gate is clean. Not run in the engine; s2049 plays it (unrun).

Needs a peer rebuild.
