# 011: After a relog, a quest journal entry's %Name names the player instead of the speaker

| | |
|---|---|
| Category | persistence (relog); UI (the journal); quests |
| Severity | low: five journal texts in the masters read wrong after a relog ("I showed Control my Wizard's Staff." where single player wrote the NPC's name) |
| Who | anyone, solo or with friends, who has one of those five entries and logs in again |
| Status | open |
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

## Proof

Read from the code (`addJournalEntryAt` passes `getPlayer()`), and counted in the masters: 5
journal INFOs with a speaker escape, all `%Name`.
