# 155: A jail release into another cell after a long-read arrest was counted as a door-link miss

| | |
|---|---|
| Category | crime and jail, anti-cheat false positive |
| Severity | low: doorLinkCheck is observe-only (it is counted), but it is planned to move to enforce after the playtest |
| Who | a player arrested where the closest PrisonMarker is in another cell (for example indoors, or in Vivec with the release in Ebonheart) who reads the arrest window for over 60 s, then takes jail |
| Status | fixed, unbaked (server; OT3-1626) |
| Ticket | OT3-1063, OT3-1626 |

## What

This is the cross-cell twin of finding 153. The arrest window stamps `lastDialogueAt` only when it opens, and
the door-link check gives a conversation 60 s. The release comes 0.5 s after "Go to jail"
(JailScreen::onFrame), so after a long read it was counted as an unexplained change into a cell with no door.

## Fix

The accepted bounty drop (`sentenceAt`, from finding 153) explains ONE such change within 30 s, and that change
consumes it.

## Proof

`server/test/doorlinks.test.ts` 6/0. The new test fails on the old code, and it also checks that a second change
is still counted.
