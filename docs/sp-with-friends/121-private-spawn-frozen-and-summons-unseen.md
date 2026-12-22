# 121: finding 120's own:<world> tag froze a private spawn in a phased cell and hid its summons

| | |
|---|---|
| Ticket | OT3-1585 (child of OT3-1063) |
| Where | openmw/files/data/scripts/mp/actors.lua (`actorTagId`); server/src/core/worldstate.ts (ObjectSpawnRequest, the summon's `phases`) |
| Who | friends where a client script places an actor in a PHASED cell (sleeper ambushes in quest cells, PlaceAtPC quest NPCs), and any private spawn that summons |
| Severity | high on the unbaked head (a regression from 120; it was never live) |
| Status | fixed, unbaked (engine rebake: peer Lua; server) |

## What

This is a review of finding 120 against the private-fight and fork machinery.

1. **Frozen in a phased cell.** The peer streams a tagged actor in the batch of its tag set. It
   looks the set id up in the ids the server named (ActorPhaseSets). A set it cannot find is held
   back, never sent untagged. The server never names a set holding `own:<world>`, so in any cell
   with active phases the private spawn's poses never left the peer. Its owner saw it stand still
   at the spot it was placed, while on the peer it fought them. In an unphased cell, such as the
   Dome of Serlyn, there are no sets, so the bug did not show there.
2. **Summons shown to nobody.** A summon takes its summoner's tags (OT3-805). A private spawn that
   summons gave its summon `own:<world>`. The summon was then named with `phases: ['own:<world>']`.
   The server shows a phase spawn only to viewers whose phase is one of those keys, and no viewer
   has that phase. So the summon was invisible to everyone, its owner included, and it was an
   attacker nobody could see.

## Fix

- `actorTagId` leaves the `own:` keys out of the lookup. With nothing left the actor goes in the
  untagged batch, and with phase keys left it goes in their batch. Who it is shown to is still
  only the owner's world (the server's `refPresentFor` and the ObjectPlace audience).
- On the server, a peer summon named with an `own:X` key becomes a private spawn of world X, while
  X has a live private spawn. The own key is dropped from its phases. A forged key for a world with
  no private spawn names an ordinary spawn.

## Review of 120 against fork, variants and ghosts (no conflict)

- Forks (fork.ts) cover only content refs (`c:`). A private spawn is a net ref (`n:`), so it never
  forks. The fork's peer key is the avatar's PHASE key. AvatarOwn is a separate tag in the same
  list (`applyAvatarPhase` sends both), so each leaves the other alone.
- Variants (variants.lua) are tagged with their phase. An avatar `{K, own:A}` still shares K.
- Ghosts are driven by peer engagements. A private spawn now engages only its own world's avatars,
  so no ghost of it reaches a friend (before 120, one could).
- An avatar's summons do not inherit the avatar's tags (`spawnerPhases` skips puppets), so the own
  key is not copied onto a player's summon.
- Accepted limit (from 120): a private spawn does not meet refs tagged only with a phase.

## Proof

- `server/test/privatespawn.test.ts`, "finding 121": the owner is shown the summon, the friend and
  the bystander are not, and a forged key names an ordinary spawn. It fails on the old code.
- Lua runner, "finding 121": own alone streams untagged (0), own plus a phase key streams under that
  key's set. It fails on the old code (`false`, held back).
- `s1556-serlyn-fabricants-per-world.mjs`: two clients in the Dome. B is never hit by A's fabricant,
  and each world gets one fabricant per cycle. Not run (it needs the rebake).
