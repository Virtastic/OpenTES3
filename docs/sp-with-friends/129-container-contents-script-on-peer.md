# 129: Container scripts that count their own contents ran on the peer's shared row

| | |
|---|---|
| Ticket | OT3-1593 (child of OT3-1063) |
| Where | server/tools/scan-quests.mjs (`readsOwnContents`, classifyScripts why `container-view`) |
| Who | every character doing HH_ReplaceDocs (Hlaalu) or MG_ReturnBook (Mages Guild) |
| Severity | medium: the honest end of a Hlaalu quest never came; HH_RentCollector waits on it |
| Status | fixed, unbaked (peer: phase tables) |

## What

Pass 56's lead (1): world-class scripts on placed objects that read per-character state. Two
scripts sit on a container and count its own contents with `GetItemCount`:

- **landDeedChest** (Vivec, Hlaalu Records): it sets `"Odral Helvi".replacedDocs` to 1 while the
  chest holds `bk_landdeedfake_hhrd`. Odral's "I will take your word ..." ending (HH_ReplaceDocs
  100) needs `replacedDocs == 1`.
- **sirilonweChest** (Vivec, Guild of Mages): it sets `"edwinna elbert".bookInBox` while the chest
  holds `BookSkill_Heavy Armor3`. Edwinna's "The book has been returned?" (MG_ReturnBook 100) needs
  `bookInBox == 1`.

Both were world class, so they ran on the sim peer. Every chest is looted from the character's own
copy (OT3-82 `containerView`): a put or a take lands on that copy, and the peer keeps only the
shared row. The peer therefore saw only the content default:

- Odral's chest never showed the fake deed, so `replacedDocs` stayed 0, and the put-it-back ending
  never came for anyone.
- Sirilonwe's chest always showed the book the content places there, so the peer kept
  `bookInBox = 1` whatever any character had done.

## How to reproduce (before the fix)

Take HH_ReplaceDocs 10 from Odral, swap the deeds in the Hlaalu Records chest, and answer "Yes, I
have." to Odral. No ending matches, and the quest stays at 10.

## Fix

A scanner rule: a script that is carried only by CONT records and counts its own contents (a
`GetItemCount` line with no `ref->`) is client class (`why: container-view`). The character's client
holds its own copy of the chest, because the cell state carries the view. Retail diff: exactly
landdeedchest and sirilonwechest go from world to client. member-reads.json gains Odral's
`replaceddocs`, because the chest reads it across objects.

## Limit (finding 130)

The write lands on another object in another cell (Odral is in Caldera, Edwinna in Ald-ruhn). Such
a cross-cell write was never filed for the character: see finding 130.

## Proof

questscan.test.ts "finding 129" fails on the old scanner. A creature's own ammo count
(replenishammo) and a chest counting another ref stay world class. Needs a peer rebuild (tables).
Scenario s1559 (pass 59, with finding 130) plays the MG_ReturnBook chest ending; unrun.

Finding 130 (OT3-1594) completes MG_ReturnBook: Edwinna's `bookInBox`, set from Vivec, is now filed and wins over the StealBook 0 (see 130).
