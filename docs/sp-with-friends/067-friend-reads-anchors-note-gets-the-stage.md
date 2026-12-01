# 067: A friend who read an object from your world, such as the Note to Amaya, got its journal stage in their own journal

| | |
|---|---|
| Category | per-character world, parties, quests (main quest A2_4; any object a quest enables or removes) |
| Severity | low-medium: a friend's journal jumps to a stage of a quest they never started, and a later stage check of theirs can read it |
| Who | a party member who stands in the anchor's world (OT3-273) and uses an object that is in the anchor's world but not in their own |
| Status | fixed, unbaked (f5ceabaa5: peer, server TS) |
| Ticket | OT3-1063 (pass 29, queue item 1: 066's lead) |

## Where

- Morrowind.esm `AmayaJournal` (on `bk_NoteToAmaya`): `if ( onactivate == 1 ) Journal "A2_4_MiloGone" 10`, with no other
  check. At startup the note is disabled; Caius's dialogue result `"bk_notetoamaya"->enable` enables it, and that
  enable is a fact owned by the anchor (OT3-676).
- `server/src/core/quests.ts` `activated` (ObjectActivated, sent by quests.lua `onActivate` before the object's script
  runs) and `scriptActivate` (ScriptActivate, for a world-class script). The journal handler (`journal`) checked only a
  bystander's kill stage (OT3-877), not where a used object came from.

## The scan (066's lead: retail scripts that write a stage with no other check)

All three ESMs dumped (1209 scripts). 150 OnDeath scripts write a journal stage. Finding 066's fix covers all of them:
an OnDeath is granted only to characters whose own world has the actor. Each of the 26 whose actor a quest enables,
disables or places (Ahnia, Ano Vando, the three Hircine aspects, Larienna Macrina, the corprus stalkers, the Dark
Brotherhood assassins, Staada, Menta Na, the writ targets and others) hits the fact check.

75 OnActivate scripts write a journal stage. Of the objects they sit on, 3 are enabled or disabled by a quest:

- `bk_ahnia` (AhniaNote): the script disables the note itself whenever the reader's own MS_ScrollSales is below 30, so
  a friend whose stage is lower never sees it. No leak.
- `Ex_DAE_Boethiah_fixed` (DaedraBoethiah2): the stage is written only at the reader's own DA_Boethiah 60 or higher.
  No leak.
- `bk_NoteToAmaya` (AmayaJournal): it writes `A2_4_MiloGone 10` with no condition. **This is the leak.**

The other 72 sit on objects every world has (shrines, standing stones, books, chests). A use there is the user's own
action, exactly as in single player.

## What goes wrong

A and B are in a party, with A as the anchor. A's Caius dialogue enabled the Note to Amaya in A's world; B's own world
has it disabled. B stands beside A, sees A's world, reads the note, and AmayaJournal runs on B's engine. B's journal
then reads A2_4_MiloGone 10 ("Milo has gone missing"), and the server stores it as B's.

## How to reproduce

1. A at A2_4 with the note enabled (Caius's line); B in A's party, in the same cell, never on A2_4.
2. B activates `bk_NoteToAmaya`.
3. B's stored journal has `A2_4_MiloGone: 10`.

## Root cause

OT3-273 shows a follower the anchor's world, and a client-class OnActivate runs on whoever uses the object. Nothing
checked whether the object was in the user's own world. Finding 066 is the same gap for OnDeath.

## Fix

`Quests.noteBorrowedUse`: an ObjectActivated or ScriptActivate on a content ref for which `WorldState.ownWorldAgrees`
is false gets logged (`quest.use_not_own_world`) and marks the next 3 s (`BORROWED_USE_MS`). A journal stage the user's
engine reports in that window is refused, and their engine is put back to their character's stage (`JournalEntry
regress`, the same as OT3-877's bystander kill stage), logged `quest.use_journal_corrected`. A peer-reported stage that
names that character is skipped the same way. A conversation's stage is never refused, and a use of an object both
worlds share clears the mark. Reading the note and its default action are untouched.

## Decision (2026-12-01, delegated)

A follower may use anything in the anchor's world, but an object their own world does not have writes no story into
their journal. This is 066's rule applied to a use. Recorded in DECISIONS-V2.

## Proof

`server/test/partyphase.test.ts` "finding 067": with A's `enabled` fact on the note and B following A, B's
ObjectActivated plus `JournalEntry A2_4_MiloGone 10` gives B `regress` to 0 and stores nothing. A's own use stores 10.
B's use of a shared object stores B's stage. The test fails on the old code (no regress arrives). partyphase,
crossleak319, scriptclasses, blessings, phaseghosts and curecauses pass, as do the 27 other test files that send
JournalEntry, ObjectActivated or ScriptActivate. Needs the peer image (server TS). No scenario was written: s1344's
setup (a party in the anchor's world) could add the note.

Scenario (pass 30, 9cc6cb594, not run): s1344 step 6. Still in the party after the Hircine hunt, A (Blades, A2_3 50 by
SEAMs) asks Caius "orders" (256041812384511341: A2_4 1, the note enabled as A's fact); both are placed in "Vivec, Milo's
Quarters" (the note's cell in Morrowind.esm); B activates `bk_NoteToAmaya` first: `quest.use_not_own_world` must name B,
and B's A2_4 must stay unset or 0, in the engine and in the stored record; A's own read then writes A2_4 10.
