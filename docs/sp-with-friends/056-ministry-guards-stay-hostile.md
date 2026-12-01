# 056: The Ministry of Truth's prison guards probably stay hostile after the Temple's pass (PrisonSafe)

| | |
|---|---|
| Category | sim peer, main quest (A2_4 Mehra Milo), AI settings from a client's global script |
| Severity | medium if a run confirms it: the peaceful way into the Ministry of Truth prison (Temple rank above Adept, or the Grand Inquisitor's "proper authorization") does not make three of the four guards peaceful. The player has to fight Ervas Aradil, Fadren Dalis and Favas Nilem (Fight 90) to reach Mehra Milo. The quest is not blocked |
| Who | every player on the Temple route of A2_4, with `[sharing] scriptClasses` off (the live config) |
| Status | OPEN, read from the code, not run. Proposed fix below |
| Ticket | OT3-1063 (pass 23, queue item 3: "the Ministry of Truth and the Nerevarine trials with friends at different stages") |

## Where

- Morrowind.esm `PrisonSafe` (a global script, client class, `dialogue-started`): started by Duldrar Saren's high-rank
  Temple greeting (INFO 13857194313057721050) or by the Grand Inquisitor's "proper authorization" (INFO
  30608182281366221362). When `GetJournalIndex A2_4_MiloPrisonSafe = 100`, it runs `"<guard>"->StopCombat`,
  `->SetFight 10` and `->SetDisposition 30` on the four guards still alive, then `StopScript PrisonSafe`.
- `openmw/apps/openmw/mwscript/aiextensions.cpp` `noteAiSettingOrder`: a SetFight on a puppet becomes an order for the
  holder only through `ordersPuppet`, which needs the class table (scriptClasses on). With it off, the change is applied
  to the talker's AI-off puppets and to nothing else.
- `server/src/core/quests.ts` `sendScriptsSync`: the peer learns a character's running global scripts at its own
  sync. PrisonSafe stops itself on its first frame, so the peer almost certainly never runs it.
- The talker's own `ActorDisposition` (the `ai` part) reaches the holder only for the NPC they are talking to:
  Duldrar Saren at most, never the other three.

## What (read from the code)

The four guards are Duldrar Saren (Fight 60, Hello 100) and Ervas Aradil, Fadren Dalis and Favas Nilem (Fight 90:
they attack on sight). In vanilla PrisonSafe makes all four peaceful, and a Temple Nerevarine walks to Milo. Here, with
the class table off, the script runs on the talker's engine only: the peer's three Fight 90 guards still attack the
player.

With the class table on, the script's orders reach the peer and set the SHARED guards to Fight 10. They are then
peaceful for everyone, a friend who never earned the pass included. That is a lesser problem, but it is a
per-character question too.

## How to reproduce (to run)

1. A: Temple rank 5 or higher (faction: seam), A2_4_MiloGone 15 with Key_Ministry_Ext (quest:, give: seams). PositionCell
   into "Ministry of Truth, Prison Keep" (or the Hall of Justice side, wherever Duldrar Saren stands), with the
   peer holding it.
2. A talks to Duldrar Saren: A2_4_MiloPrisonSafe 100 (the matrix's s710 row proves this much).
3. Check the peer's AI of Ervas Aradil, Fadren Dalis and Favas Nilem (the `ai` row the holder reports, or
   `lscript`/`mwRead` GetFight on the peer). Expected in vanilla: 10. Suspected here: 90, and they attack A.
4. B, a friend outside the Temple, follows A in. Vanilla for B alone: the guards attack. Decide what is right with
   friends.

## Proposed fix

- The narrow fix, in the same shape as finding 055: a SetFight/StopCombat from a global script that a dialogue result
  started, on a puppet, becomes an order the server admits only for lines the data has (a scanner table of
  `[script, actor, setting]` from the dialogue-started scripts' text, PrisonSafe's eight lines among them). Without a
  class table this sets the shared guards, so friends benefit from one player's pass.
- The per-character fix: the guards' calm becomes the triggering character's fact (a fork of the four guards in their
  phase, as OT3-358 does for a fight). That needs a maintainer decision on what a friend without the pass should see.

Not fixed in pass 23: the run in step 3 should confirm it first.

## Also read for queue item 3 (no defect found)

- The Nerevarine trials, two players a stage apart, are s492's (OT3-855: Sul-Matuul, Nibani Maesa, Divayth Fyr's
  cure, the Incarnate) and the s710 matrix rows. Both pass with A and B a stage apart.
- `assantusScript` (TT_MinistryHeathen, client class): "Thank you" and journal 50 when Assantus Hansar is cured. It
  runs on each client against its own journal; a friend's cure is that friend's.
