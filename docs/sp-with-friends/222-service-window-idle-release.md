# 222: A service window used for more than 5 minutes was closed as an idle conversation

| | |
|---|---|
| Category | services (barter, training, spells, spellmaking, enchanting, repair), dialogue lock |
| Severity | medium: the window an honest player is using is closed under them, with a notice; nothing is lost, but the trade is interrupted |
| Who | anyone who stays at one merchant for 5 minutes: selling a big pile of loot over many offers, two friends taking turns at one trader, reading a spell list or comparing skills at a trainer |
| Status | fixed (server; OT3-1722) |
| Ticket | OT3-1722 (child of OT3-1063) |

## What happens

A conversation's lock (`quests.ts dialogueLocks`) stays alive only while quest events arrive
(`handleEvent` calls `touchDialogue`). After `DIALOGUE_IDLE_MS` (5 min) without any,
`expireIdleDialogue` releases it and sends `DialogueLockResult reason:'idle'`. The client then
shows `cl.dialogue.idle` and closes the dialogue, along with whatever service window is open over it.
A service window sends no quest event at all:
- barter traffic (`BarterDone`, `ContainerOpen` when Barter is reopened after an accepted offer,
  `ContainerOpRequest`) goes to `worldstate.ts`;
- training, spells and repair show up only as the pack's gold falling in inventory declarations.

So an active trader looked exactly like an AFK one. Vanilla has no such limit.

## Reproduce

Talk to a merchant and sell items one offer at a time for 5 minutes without choosing a new topic.
Or open the Spells window and read it for 5 minutes. The server logs
`quests.dialogue_idle_released`, and the window closes with the idle notice.

## Fix

`Quests.touchTalk(refKey, playerId)` refreshes the lock only when the player already holds it on
that NPC. Two places call it, both keyed on `player.lastTalkKey`:
- `worldstate.handleEvent` on `BarterDone`, `ContainerOpen` and `ContainerOpRequest`;
- `playerstate` whenever the pack's gold changes (a fee paid, or a sale's gold).

An AFK talker sends none of these, so OT3-168's anti-parking release still applies to them. The peer never keeps anyone talking.

Test: `server/test/servicetalk.test.ts` (fails before the fix). Server only: peer image rebuild, no engine rebake.

## Also checked this pass (no defect)

- **Bribe gold.** It goes into the NPC's inventory (`dialoguemanagerimp.cpp persuade`), not into
  the barter purse (`goldPool`), so it never reaches a friend's barter. Disposition is per talker
  (OT3-155) and bounded per conversation (OT3-446).
- **Training counter.** Morrowind has no "trained N times this level" cap. Level progress and
  per-attribute skill increases are persisted (`stats.levelProgress`, OT3-776). Training's 2 h
  advance moves only the trainer's personal clock.
- **Purse per character.** A friend's purchase never drains your purse (`merchantPurse = character`).
  Each view restocks 24 h after that character's first trade, on their personal clock. Stock
  restocks on the shared world clock (DECISIONS-V2: respawn and restock are on the world clock).
