# Things that everybody shares, and scripts that go by their own memory

State of 2026-12-25, script classes on. The class behind finding [2690](2690-the-door-that-counted-clicks.md): a script counts what its own player did to a thing that everybody uses. All 1,207 scripts of the three files were gone through by machine
(what they are on, what they change, what they ask, which class they have); the 288 that change something and are not on a person were then read. **Read in the code and the game files. Nothing here was run or played.**
What single levers and machines do for the player and a friend: [machine-table.md](machine-table.md).

## Whose is it?

| thing | whose | after a restart of the simulator or the server |
|---|---|---|
| Something lying in the world, taken | each player's own | kept |
| What is in a chest, urn or barrel | each player's own copy | kept |
| A lock picked, a trap disarmed by hand | whoever did it | kept |
| What a quest script shows, hides or locks | each player's own | kept |
| The memory of a script that runs on the player's page | each player's own | kept, except what only describes a position ([187](187-relative-pose-local-filed.md)) |
| The water of a room with a lever | each player's own | as the game files have it, the lever too |
| **A plain door, open or shut** | **everybody's** | kept as somebody's hand left it |
| **What a script on the simulator moves or hides** | **everybody's** | position lost, memory lost with it; hidden stays hidden |
| **Something a player laid down** | **everybody's** | kept |
| **People: where they stand, whether they live** | everybody's, with each player's own dead on top | kept |

Only the bold rows can go wrong in the way of 2690.

## Scripts that ask a door, or turn one

| script | goes by | result |
|---|---|---|
| `bardoor1Script`, `bardoor2Script` (Barenziah's anteroom) | the count of its player's clicks | [2690](2690-the-door-that-counted-clicks.md) |
| `playScript` (the play in Mournhold) | turns the stage door once, blindly. The only script of the three files that uses a thing for its player | 2760, OT3-3700 |
| `frelenecellDoor`, `PlagueStart`, `nunciusClosetScript`, `nunciusStashScript` | the lock itself | sound: a lock opened by hand is that player's own |
| every other script on a door | the stage, or a message | nothing |

## Things the simulator moves for everybody

| thing | goes by | second visitor | leaving in the middle | after a restart |
|---|---|---|---|---|
| Nchuleftingth, the wall of the Test of Pattern | its own memory | walked through, no riddle | goes on at the next visit | shut, crank on one side: [2761](2761-one-wall-for-everybody.md) |
| Shishi, the slab over the cellar | its own memory | **finds the secret cellar open** until the next restart ([817](817-shishi-slab-shut-for-the-next-party.md) chose this over a dead skull) | goes on at the next visit | shut, the skull works; nobody is shut in, the way up ends above the slab |
| 13 bar doors ([187](187-relative-pose-local-filed.md)) | its own memory | as it stands, and it turns the right way (817) | runs to its end | shut, works |
| Akulakhan's, Arkngthand's and Dagoth Ur's doors with a crank | a turn that shuts again by itself | shut, or open for the rest of the turn | runs to its end | shut, works |
| Ghostgate, both gates | the same, and a global | the same | the same | shut, works ([2626](2626-the-ghostgate-after-a-restart.md)) |

Shishi is left as it is: what is open too early there is a trapdoor, the quests ask for the man in the cellar and not for the skull, and the slab must be away for the companion of whoever has opened it.
If it is ever to be each player's own, the way of 2761 fits, but the skull has no line that hides the slab at the next visit, so the rule does not find it.

## Asking for what another player may have taken or moved

- **What is in somebody's chest or pocket** (10 scripts: Galbedir's desk, the land deed, Sirilonwe's chest, Jeanne's and Stacey's chests, Maryn's ore, the two totem chests, Brallion, Fargoth, the hunter): each asks its player's own copy. Findings 129, 498 and 2282 are the
  exceptions there were.
- **Whether something is hidden** (11 scripts): all ask for things that a quest hides, which is each player's own.
- **Where something is** (13 scripts): their own object, or somebody whom the same script has just placed.
- **Who stands on it** (16 scripts): the player's page answers for its own player.

## Two strangers at one riddle, one leaves

The Puzzle Canal, the levers of the Clockwork City, the weather machine, the sewers, the Chamber of Song and the shrines are each player's own from the first pull to the last, so nobody takes a step out of somebody else's order. That was played on model pages
(machine-table.md) and is not repeated here. At the things in the table above a second player can press while the first one's turn still runs; the scripts take no second press during a turn.
Of the way shut for good nothing else was found: the only other place where a script opens the only way out and the picture is lost is [1450](1450-bridge-and-cave-in-shut-again-after-a-login.md).
Each of the ten lever doors of the Clockwork City has a lever on both sides (by their places in the game files), so a login on either side of one shuts nobody in; the two doors of the fabricant machine were not measured here.
