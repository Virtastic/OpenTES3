# 1757: honest players got marks for cheating over other people's creatures

- **Where:** `server/src/core/worldstate.ts` (`followClaim`, `refClaim`, `claimWithinRate`).
- **Who:** friends of somebody with a bought pet or a follower, and thieves in front of a crowd. **Severity:** medium: nothing is lost in the
  game, but the marks are what an operator will judge people by.

## The three mends

1. **The pet** (`follow_claim`). The animals Rerlas Mon sells are born following "the player". On the page of a friend who sees yours (finding
   [744](744-pet-lost-when-its-owner-joins-a-party.md)) that is the friend, and their page claims it: one mark each time the page built the animal, and the page went on
   taking it for its player's companion. A claim on a private creature of somebody else is now refused without a mark, and the page
   takes the follow off its copy. The pet stays its owner's. (Who does
   not see the animal is turned away earlier, as before.)
2. **The follower who just left** (`ref_cell`). A friend's follower goes through a door with them; whoever speaks to it, or whose page reports
   one of its script's numbers, in the moment before their page hears of it, was marked for naming the wrong place. For five
   seconds after the simulator said that somebody left a room, such a report about that room is refused without a mark.
3. **The crime with many witnesses** (`crime_claim`). The thief's page says of each witness, guards and friends' followers among them, that
   they come for the thief. Six guards see one theft: the sixth claim in a minute was a mark. The claims also used up the allowance of the
   scripts that move people, so a script's move after a theft could be refused, with a mark. Now the witnesses have their own
   allowance, as large as before, and going over it is no mark: such a claim names only the claimant. **As before:** the sixth witness in a
   minute does not come.

## What an honest page says about creatures that are not its player's

| report | when | mark before | now |
|---|---|---|---|
| "it follows me" (`ActorAI` follow) | the page builds a friend's bought pet | `follow_claim` | none |
| the same | a script orders a follow without a talk (ten scripts of the game files, the opening's and an example left out) | `follow_claim` with script classes off | none with script classes on (all ten are sent as orders); unchanged with them off |
| the same | the swimming horker of Bloodmoon, born escorting "the player" | `follow_claim` when it is not the player's own copy | **open**: one creature, one quest; not tried |
| the same | a private copy (escort, quest) | none | none |
| "it fights me" after a talk | a taunt | none | none |
| "it comes for me" after a crime | each witness | `crime_claim` from the sixth in a minute | none |
| "a script moved it" (`position`) | every page whose script moves somebody | `position_claim` from the sixth in a minute | the same, but crimes no longer count in |
| "a script walks it" (`travel`) | the same | `travel_claim` from the thirteenth in a minute | the same |
| a talk, an activation, a script's number | it has just left through a door | `ref_cell` | none for five seconds |
| the same, too many | more than 20 numbers a second, 2 talks, 4 activations | `quest_event_rate` | the same: counts the player, not the creature |
| what the NPC thinks of me, without a talk | - | none | none |
| a blow on it | - | none | none |
| something put into a friend's companion's pack | the server does not have it in the player's own pack | `unowned_put` | the same: as for any chest |
| taking, moving or deleting it as if it were an object | no page of ours sends this | `actor_ref` | the same |

A summon is not in the table: its owner's page has no claim to make, and a friend's copy of it is built without a follow. The table is
read from the code; the three mended rows are tested.

- **Not changed on purpose:** `position_claim` and `travel_claim`. More than five moves or twelve walks in a minute with no talk could come from
  a crowded quest scene; nobody has seen one. A mark of either kind alone is no proof against anybody.
- **Proof:** `server/test/petfriend1757.test.ts` on a real server; `followerreach.test.ts` and `playerleak.test.ts` still pass. Not run with an engine.
- **Needs:** server. **Ticket:** OT3-2982.
