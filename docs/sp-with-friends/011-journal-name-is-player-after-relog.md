# 011: After a relog, a quest journal entry's %Name names the player instead of the speaker

| | |
|---|---|
| Category | persistence (relog); UI (the journal); quests |
| Severity | low: five journal texts in the masters read wrong after a relog ("I showed Control my Wizard's Staff." where single player wrote the NPC's name) |
| Who | anyone, solo or with friends, who has one of those five entries and logs in again |
| Status | fixed, unbaked: 30b4d73cf (branch ot3-fan-sp1063c); engine rebake and peer image rebuild |
| Ticket | OT3-1063 (found beside OT3-1088) |

## Where

- `openmw/apps/openmw/mwmp/luabindings.cpp` `addJournalEntryAt` (backlog 257): the join replay of
  every quest entry calls `Journal::addEntryAt(id, index, MWMechanics::getPlayer(), ...)`.
- `openmw/files/data/scripts/mp/quests.lua` (the JournalSync replay, `mp.addJournalEntryAt`).
- The server's journal log (`server/src/core/quests.ts`) keeps the quest, the index and the date,
  not the speaker.

## What

In single player a journal entry written from dialogue (`Journal X 10` in an INFO's result) is
built with the speaker as its actor, so `%Name` in the journal text is the NPC's name, and the
text is saved as written. Here the client rebuilds the whole journal at every join from the
server's references, with the PLAYER as the actor: `%Name` becomes the player's own name. Five
journal INFOs in the masters use it, for example "I showed %Name my Wizard's Staff.".

The live session (before the relog) shows the right name, because the engine built the entry in
the dialogue itself.

## How to reproduce

1. Reach a journal stage whose text has `%Name` (the five INFOs: `type 4` INFOs with `%name` in
   the masters).
2. Read the entry: the NPC's name.
3. Log out and in: the entry names your character.

## Proposed fix

Keep the speaker's name with the journal entry, as the topic log keeps it (OT3-505): the
JournalStage the client sends carries the speaker's name when there is one, the server stores it
in the journal log, and the replay passes it. On the engine side, `addEntryAt` gets an
`actorName` and fills `%Name` (and the other speaker escapes, `mwmp/speakerdefines.hpp`, OT3-1088)
from the NPC record with that name, the player's own escapes from the player. A wire change: server
TS, client Lua and engine C++.

## Fix (done)

- Engine: `Journal::addEntry` keeps a dialogue entry's speaker on the entry (`mActorName`, the
  name of the actor the entry was built with, unless that actor is the player). The journal window
  shows only the text of a quest entry, so nothing new is drawn. The Lua journal entry exposes
  it as `actorName`. A new `Journal::addEntryNamed(id, index, actorName, day, month, dayOfMonth)`
  rebuilds an entry with the speaker's escapes taken from the NPC record with that name
  (`speakerFacts`, shared with OT3-1088's Topics-tab rebuild), and the player's own escapes from
  the player. `mp.addJournalEntryAt` takes the name as an optional sixth argument; `day < 0` means
  dated today.
- Client Lua (`quests.lua`): `JournalEntry` carries `actor`, the speaker of this stage's own entry.
  `quests.speakerOf` matches the entry by the stage's INFO id, so a stage set by `SetJournalIndex`
  never takes another stage's speaker. The JournalSync replay passes the stored `n`, and a relayed
  `JournalEntry` (party or peer credit) passes its `actor`.
- Server (`quests.ts`): `speakerArg` accepts an NPC-like name (64 characters or fewer, no control
  characters). The journal log keeps it as `n`, and the party and peer credit relay it with the
  stage.
- Tests: server/test/journalspeaker.test.ts (the party credit carries it to the member's engine and
  log, plus the engine and Lua wiring); quests.test.ts (the log round trip across a relog, and
  speakerArg); Lua runner (speakerOf, the apply paths).

## Proof

Read from the code (`addJournalEntryAt` passes `getPlayer()`), and counted in the masters: 5
journal INFOs with a speaker escape, all `%Name`.
